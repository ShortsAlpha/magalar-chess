import { BufferGeometry, Group, InstancedMesh, Mesh, RawShaderMaterial } from 'three';
import type { Object3D, WebGLRenderer } from 'three';

/*
 * The first picture needs some twenty shader programs. Asked for one by one while drawing, they stop the page for
 * seconds. Here they are all requested up front, the driver builds them side by side, and the page goes on meanwhile.
 */

const turns = new MessageChannel();
const waiting: (() => void)[] = [];
turns.port1.onmessage = () => waiting.shift()?.();

/** Gives the page a turn. Without a time it goes through a message, because browsers stretch short timers. */
export const pause = (ms = 0): Promise<void> => new Promise((done) => {
  if (ms) {
    setTimeout(done, ms);
    return;
  }
  waiting.push(done);
  turns.port2.postMessage(0);
});

/** Lets the browser paint first: its own painting shares the graphics card with us. A hidden page paints nothing. */
export const painted = (): Promise<void> => new Promise((done) => {
  setTimeout(done, 120);
  requestAnimationFrame(() => requestAnimationFrame(() => done()));
});

/** Waits for programs that were requested, without holding up the page. Gives up waiting after a while; drawing still works then. */
export async function programsBuilt(renderer: WebGLRenderer, alive: () => boolean): Promise<void> {
  const ready = (p: unknown) => (p as { isReady(): boolean }).isReady();
  for (let waited = 0; alive() && waited < 20_000 && !renderer.info.programs!.every(ready); waited += 20) await pause(20);
}

/** Reads the uniforms of every new program, a few at a time. A browser that cannot build side by side does it here. */
export async function programsRead(renderer: WebGLRenderer, alive: () => boolean): Promise<void> {
  let from = performance.now();
  for (const p of [...renderer.info.programs!]) {
    if (!alive()) return;
    p.getUniforms();
    p.getAttributes();
    if (performance.now() - from < 12) continue;
    await pause();
    from = performance.now();
  }
}

/** Waits until the graphics card has really done what it was given so far. */
export async function drawn(renderer: WebGLRenderer, alive: () => boolean): Promise<void> {
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  if (!fence) return;
  gl.flush();
  for (let waited = 0, ms = 1; alive() && waited < 5000; waited += ms, ms = Math.min(16, ms * 2)) {
    if (gl.clientWaitSync(fence, 0, 0) !== gl.TIMEOUT_EXPIRED) break;
    await pause(ms);
  }
  gl.deleteSync(fence);
}

/**
 * What casts shadows is drawn with these two. The renderer's own depth material exists in several variants, which it
 * only asks for in the middle of a frame.
 */
export class DepthMaterials {
  private readonly solid = depth(false);
  private readonly instanced = depth(true);
  /** Never drawn; part of the scene so that both programs are requested with all the others. */
  readonly spares = new Group();

  constructor() {
    this.spares.visible = false;
    this.spares.add(new Mesh(new BufferGeometry(), this.solid), new Mesh(new BufferGeometry(), this.instanced));
  }

  use(root: Object3D): void {
    root.traverse((o) => {
      if (o instanceof Mesh && o.castShadow) o.customDepthMaterial = o instanceof InstancedMesh ? this.instanced : this.solid;
    });
  }

  dispose(): void {
    this.solid.dispose();
    this.instanced.dispose();
  }
}

/** Only the depth counts, so there is nothing to colour. */
const depth = (instanced: boolean) => new RawShaderMaterial({
  vertexShader: /* glsl */`
precision highp float;
uniform mat4 projectionMatrix; uniform mat4 modelViewMatrix;
attribute vec3 position;${instanced ? ' attribute mat4 instanceMatrix;' : ''}
void main() { gl_Position = projectionMatrix * (modelViewMatrix * ${instanced ? '(instanceMatrix * vec4(position, 1.0))' : 'vec4(position, 1.0)'}); }`,
  fragmentShader: 'precision mediump float; void main() { gl_FragColor = vec4(1.0); }',
});
