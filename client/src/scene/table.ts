import {
  Color, HemisphereLight, NeutralToneMapping, PCFShadowMap, Scene, SpotLight, Vector3, WebGLRenderer,
} from 'three';
import type { Material, Texture, WebGLRenderTarget } from 'three';
import { COOP, dirAngle, MODES, REALTIME, SECRET } from '@shared';
import type { CellId, GameEvent, GameView, Owner, Piece, Seat } from '@shared';
import { Actor, PieceLayer } from './actors';
import { BoardModel, cellSpares, FELT_Y } from './board';
import { CameraRig } from './camera';
import { compile } from './director';
import type { BombActor, ShownCheck, Stage } from './director';
import { Dice } from './dice';
import { Drinks } from './drinks';
import { Faces } from './faces';
import { Arrows, Chips, Mark, Marks, nearestCell, Particles, Sprite, Sprites } from './fx';
import { Reminder } from './reminder';
import { diceSpots, seedOf } from './roll';
import { routeOf } from './route';
import { idleView } from './idle';
import { listen } from './input';
import { propMaterial, RoomReflections, surfaceUniforms } from './materials';
import type { Uniforms } from './materials';
import type { Hit, ThrowPlace } from './thrown';
import { BRASS, IVORY, paintOf } from './palette';
import { drinkSpots, faceSpots } from './shape';
import type { Pt } from './shape';
import { Bombs, lamp, OkeyTile, Steam, Teapot } from './props';
import { Thrown } from './thrown';
import { digitAtlas, glyphAtlas, surfaceTexture, symbolAtlas } from './textures';
import { Track } from './timeline';
import type { Beat, Drink, GestureKind, Insets, Recalled, SceneOptions, SceneStats, Selection, TableScene } from './types';
import { DepthMaterials, drawn, painted, pause, programsBuilt, programsRead } from './warmup';
import { Detail, Governor, leastRatio, Pace } from './pace';

const ROOM = '#04130F';
const CAPTURE = new Color('#E5262B');
const MOVE = new Color('#FFE3A0');
const PICK = new Color('#7FE3FF');
const SELECT = new Color(BRASS);
const HOVER = new Color(IVORY);
const LAST = new Color('#FFD071');
const HILL = new Color('#FFC24D');
const DANGER = new Color('#FF5A2A');
const SHADOW = new Color('#0A0503');
const ALARM = new Color('#F0201C');
const ALARM_TIME = new Color('#FFC247');
const ALARM_LATE = new Color('#FF5A2A');
const COAL = new Color('#FF3A08');
const TEA_GLOW = new Color('#FF7A2A');
const CLINK = new Color('#FFF1D0');
const DUSTY = new Color('#B79A74');
const JUICE = [0.62, 0.03, 0.015];
const JUICY = new Color('#C4200F');
const PETAL = [0.6, 0.02, 0.05];

/** What the tallest drink covers of the felt, as the seat view sees it. */
const GLASS_SEEN = [{ behind: 0, r: 0.6 }, { behind: 0.35, r: 0.5 }, { behind: 0.85, r: 0.42 }] as const;

/** Pixel ratio cap (see `leastRatio` for how low it may go), clearcoat, shadow map, steam, share of particles. */
const QUALITY = [
  { ratio: 2, fancy: true, shadow: 2048, steam: true, density: 1 },
  { ratio: 1.5, fancy: false, shadow: 1024, steam: true, density: 0.7 },
  { ratio: 1.1, fancy: false, shadow: 1024, steam: false, density: 0.45 },
  { ratio: 1, fancy: false, shadow: 0, steam: false, density: 0.25 },
] as const;

/** Someone who asked for less motion gets a new picture this often while nothing happens. */
const CALM_MS = 240;
/** Without a graphics card every pixel is worked out by the processor: few while things move, up to so many at rest. */
const THRIFTY_MS = 2000;
const THRIFTY_PIXELS = 800 * 500;
const THRIFTY_SHARP = 1920 * 1080;
/** The set table without a game is only ever a picture. */
const ATTRACT_PIXELS = 1920 * 1080;
/** A batch that waits behind others is caught up within this time. */
const CATCH_UP_MS = 600;
const LONGEST_BATCH_MS = 4400;

interface Stamp { kind: number; x: number; y: number; z: number; reach: number; color: Color; age: number; life: number; alpha: number }
interface Flash { x: number; y: number; z: number; size: number; color: Color; age: number; life: number }

export class Table implements TableScene, Stage {
  // Shared with the director.
  board!: BoardModel;
  readonly actors = new Map<number, Actor>();
  readonly loose = new Set<Actor>();
  readonly bombs = new Map<number, BombActor>();
  checks: ShownCheck[] = [];
  readonly chips: Chips;
  readonly particles = new Particles(700);
  readonly tea: Drinks;
  readonly thrown: Thrown;
  readonly faces: Faces;
  readonly dice: Dice;
  readonly pot: Teapot;
  readonly tile = new OkeyTile();
  readonly rig = new CameraRig();
  readonly arrows: Stage['arrows'] = [];
  calm = false;
  realtime = false;
  mySeat: Seat | null = null;
  pace = 1;
  omen = 0;
  hillOwner: Owner | null = null;
  lastMove: Stage['lastMove'] = null;

  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly uniforms: Uniforms;
  private readonly textures: Texture[];
  private reflections: WebGLRenderTarget | null = null;
  private readonly depths = new DepthMaterials();
  private readonly spares: ReturnType<typeof cellSpares>;
  /** Fills the surface texture bit by bit. */
  private readonly paint: Iterator<void>;
  private readonly pieces: PieceLayer;
  private marks: Marks | null = null;
  private readonly sprites: Sprites;
  private readonly ribbons: Arrows;
  private readonly bombMeshes = new Bombs();
  /** One material for all small solid things. */
  private readonly props: Material;
  private readonly steam: Steam;
  private readonly lamp = lamp();
  private readonly key = new SpotLight('#FFD9A6', 4.6, 0, 0.62, 0.75, 0);
  private readonly fill = new HemisphereLight('#FFE2BD', '#12382C', 0.22);

  private root: HTMLElement | null = null;
  private shade: HTMLElement | null = null;
  /** Red edges of the picture while the player's own king is in check. */
  private siren: HTMLElement | null = null;
  private observer: ResizeObserver | null = null;
  private unlisten: (() => void) | null = null;
  private raf = 0;
  private disposed = false;
  /** False until everything needed for a picture is on the graphics card. The state is kept up to date meanwhile. */
  private ready = false;
  private preparing = 0;
  /** Boards that were replaced; they go once the new one has been drawn, so that shared programs live on. */
  private readonly retired: { dispose(): void }[] = [];

  private view: GameView | null = null;
  private attract = false;
  /** Sequential modes run one track at a time; realtime modes run them side by side. */
  private readonly tracks: Track[] = [];
  /** Speed while batches wait; kept until they are through, or the tail would drag. */
  private rush = 1;
  private offset = 0;
  private sel: Selection | null = null;
  private hovered = -1;
  private hoverX = -1;
  private hoverY = -1;
  private readonly stamps: Stamp[] = [];
  private readonly flashes: Flash[] = [];
  private readonly fuses = new Map<number, number>();
  /** Until when each king's ring seems to burn, by seat. */
  private readonly burning = new Map<Seat, number>();
  private readonly tapCbs: ((c: CellId | null) => void)[] = [];
  private readonly hoverCbs: ((c: CellId | null) => void)[] = [];
  private readonly beatCbs: ((b: Beat) => void)[] = [];
  private readonly drinkCbs: (() => void)[] = [];
  private drinks: Partial<Record<Seat, Drink>> = {};

  private readonly rate = new Pace();
  private readonly detail = new Detail(THRIFTY_PIXELS, THRIFTY_SHARP);
  private readonly reminder = new Reminder();
  private thrifty = false;
  private resting = false;
  private slowCb: (() => void) | null = null;
  /** Pieces, cells or drinks changed their place or look: their instances have to be written again, and their shadows drawn. */
  private solid = true;
  private last = 0;
  private lastDraw = 0;
  private invalid = true;
  private flat = 0;
  private quality = 0;
  private stepping = false;
  private governor = new Governor(0, QUALITY.length - 1);
  private fps = 0;
  private readonly seen = new Set<number>();

  constructor({ thrifty = false }: SceneOptions = {}) {
    this.thrifty = thrifty;
    try {
      this.renderer = new WebGLRenderer({ antialias: !thrifty, powerPreference: 'high-performance' });
    } catch (cause) {
      throw new Error('Tarayıcın 3B masayı açamadı. Donanım hızlandırmayı aç ya da başka bir tarayıcı dene.', { cause });
    }
    const r = this.renderer;
    r.toneMapping = NeutralToneMapping;
    r.toneMappingExposure = 1.0;
    r.shadowMap.enabled = true;
    r.shadowMap.type = PCFShadowMap;
    r.shadowMap.autoUpdate = false;
    r.domElement.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;outline:none;opacity:0';
    r.domElement.addEventListener('webglcontextrestored', this.restore);

    const { texture: surface, work } = surfaceTexture();
    this.paint = work;
    const symbols = symbolAtlas();
    const glyphs = glyphAtlas();
    const digits = digitAtlas();
    this.textures = [surface, symbols, glyphs, digits];
    this.uniforms = surfaceUniforms(surface);
    this.scene.environmentIntensity = 0.5;
    this.scene.background = new Color(ROOM);

    this.pieces = new PieceLayer(this.uniforms, symbols, glyphs);
    this.sprites = new Sprites(this.uniforms, digits, 900);
    this.chips = new Chips(520, this.uniforms);
    this.ribbons = new Arrows(this.uniforms);
    this.props = propMaterial(this.uniforms);
    this.tea = new Drinks(this.uniforms, this.props);
    this.thrown = new Thrown(this.props);
    this.dice = new Dice(this.uniforms, glyphs);
    this.faces = new Faces(this.uniforms, this.props, () => { this.invalid = true; });
    this.pot = new Teapot(this.uniforms);
    this.spares = cellSpares(this.uniforms);
    this.steam = new Steam(this.uniforms, 7);

    this.key.castShadow = true;
    this.key.shadow.bias = -0.0004;
    this.key.shadow.normalBias = 0.025;
    this.key.shadow.radius = 2.2;
    this.scene.add(
      this.key, this.key.target, this.fill, this.pieces.group, this.chips.mesh, this.sprites.mesh, this.ribbons.mesh, this.tea.group,
      this.pot.group, this.tile.group, this.bombMeshes.group, this.thrown.group, this.faces.group, this.dice.group, this.steam.mesh, this.lamp.group,
      this.spares.group, this.depths.spares,
    );
    this.depths.use(this.scene);
    this.lamp.group.visible = false;

    // The countdown digits use the site's sign font; draw them again once it is there.
    void document.fonts?.load('400 80px "Alfa Slab One"', '0123456789ĞİŞ').then(() => {
      if (this.disposed) return;
      const t = digitAtlas();
      this.textures.push(t);
      this.sprites.setDigits(t);
    }).catch(() => undefined);

    const small = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 600;
    this.setQuality(thrifty ? QUALITY.length - 1 : small ? 1 : 0);
    this.governor = new Governor(this.quality, QUALITY.length - 1);
  }

  // ---- lifecycle ----

  mount(el: HTMLElement): void {
    this.unmount();
    this.root = el;
    if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
    this.shade = document.createElement('div');
    this.shade.style.cssText = 'position:absolute;inset:0;pointer-events:none;background:radial-gradient(ellipse 78% 78% at 50% 48%,'
      + 'transparent 48%,rgba(3,14,11,.38) 78%,rgba(2,9,7,.82) 100%)';
    this.siren = document.createElement('div');
    this.siren.style.cssText = 'position:absolute;inset:0;pointer-events:none;opacity:0;transition:opacity .3s;'
      + 'box-shadow:inset 0 0 80px 8px rgba(214,24,24,.55)';
    el.append(this.renderer.domElement, this.shade, this.siren);
    this.unlisten = listen(this.renderer.domElement, this.rig, {
      tap: (x, y, touch) => {
        if (this.attract || !this.ready) return;
        const cell = this.pick(x, y, touch);
        if (cell === null && this.onMyDrink(x, y, touch)) {
          for (const cb of this.drinkCbs) cb();
          return;
        }
        for (const cb of this.tapCbs) cb(cell);
      },
      hover: (x, y) => {
        this.hoverX = x;
        this.hoverY = y;
        this.updateHover();
      },
      leave: () => {
        this.hoverX = -1;
        this.updateHover();
      },
      moved: () => { this.invalid = true; },
    });
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(el);
    document.addEventListener('visibilitychange', this.visibility);
    this.resize();
    this.rig.snap();
    this.last = performance.now();
    if (!this.ready && !this.preparing) void this.prepare();
    this.schedule();
  }

  private unmount(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.unlisten?.();
    this.observer?.disconnect();
    document.removeEventListener('visibilitychange', this.visibility);
    this.renderer.domElement.remove();
    this.shade?.remove();
    this.siren?.remove();
    this.unlisten = this.observer = this.root = this.shade = this.siren = null;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.preparing++;
    this.unmount();
    this.clearMotion();
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.restore);
    this.board?.dispose();
    this.marks?.dispose();
    for (const x of [this.pieces, this.sprites, this.chips, this.ribbons, this.tea, this.thrown, this.faces, this.dice, this.props, this.pot, this.tile, this.bombMeshes, this.steam,
      this.lamp, this.reflections, this.key, this.depths, this.spares, ...this.retired, ...this.textures]) x?.dispose();
    this.tapCbs.length = this.hoverCbs.length = this.beatCbs.length = this.drinkCbs.length = 0;
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }

  private readonly restore = (): void => {
    void this.prepare();
  };

  /**
   * Gets everything for the first picture onto the graphics card in short steps, and only then shows the table.
   * Until then `play` and `load` just keep the state current, so the first frame is the newest one.
   */
  private async prepare(): Promise<void> {
    const run = ++this.preparing;
    const alive = () => run === this.preparing && !this.disposed;
    const { renderer: r, scene } = this;
    this.ready = false;
    r.domElement.style.opacity = '0';
    // The page and the fresh context are still being set up; any question to the card before that is done would have to wait.
    await painted();
    await drawn(r, alive);
    if (!alive()) return;
    if (!this.view) this.idle();

    while (this.pieces.carve() || this.tea.carve() || this.thrown.carve() || this.faces.carve()) {
      await pause();
      if (!alive()) return;
    }

    // Ask for all programs at once; the driver builds them while the texture is being painted.
    const room = new RoomReflections(r);
    try {
      this.reflect(room.draft());
      for (const part of scene.children.flatMap((x) => (x.children.length ? x.children : [x]))) {
        const before = r.info.programs!.length;
        r.compile(part, this.rig.camera, scene);
        // Sources pile up when the driver is short of time, and a full queue stops the page: leave it a moment.
        await pause(r.info.programs!.length > before ? 16 : 0);
        if (!alive()) return;
      }
      while (!this.paint.next().done) {
        await pause();
        if (!alive()) return;
      }
      await programsBuilt(r, alive);
      await programsRead(r, alive);
      if (!alive()) return;
      this.reflect(room.draw());
    } finally {
      room.dispose();
    }
    await drawn(r, alive);
    if (!alive()) return;

    // One part after the other goes through a picture nobody sees: that uploads its buffers and textures.
    this.compose(0, true);
    this.tea.rehearse();
    this.thrown.rehearse();
    this.faces.rehearse();
    this.dice.rehearse();
    for (const part of [...scene.children]) {
      const others = scene.children.filter((x) => x !== part && x.visible && !('isLight' in x));
      if ('isLight' in part || !part.visible) continue;
      for (const x of others) x.visible = false;
      r.shadowMap.needsUpdate = true;
      r.render(scene, this.rig.camera);
      for (const x of others) x.visible = true;
      await pause();
      if (!alive()) return;
    }
    await drawn(r, alive);
    if (!alive()) return;

    this.ready = true;
    this.last = this.lastDraw = performance.now();
    this.governor.pause();
    this.invalid = true;
    r.shadowMap.needsUpdate = true;
    r.domElement.style.transition = this.calm ? '' : 'opacity .35s';
    this.schedule();
  }

  private reflect(target: WebGLRenderTarget): void {
    this.reflections?.dispose();
    this.reflections = target;
    this.scene.environment = target.texture;
    this.pot.setRoom(target.texture);
  }

  private readonly visibility = (): void => {
    if (document.hidden) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
      return;
    }
    // Whatever was playing is old news by now.
    if (this.view && this.tracks.length) this.jump(this.view);
    this.last = this.lastDraw = performance.now();
    this.governor.pause();
    this.schedule();
  };

  rest(on: boolean): void {
    this.resting = on;
    for (const el of [this.renderer.domElement, this.shade, this.siren]) if (el) el.style.visibility = on ? 'hidden' : '';
    if (on) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
      return;
    }
    this.last = this.lastDraw = performance.now();
    this.invalid = true;
    this.governor.pause();
    this.schedule();
  }

  drawn(): boolean { return this.ready && this.renderer.domElement.style.opacity === '1'; }

  onSlow(cb: () => void): void { this.slowCb = cb; }

  private schedule(): void {
    if (this.ready && !this.resting && !this.raf && this.root && !document.hidden) this.raf = requestAnimationFrame(this.frame);
  }

  private resize(): void {
    if (!this.root) return;
    const w = Math.max(1, this.root.clientWidth);
    const h = Math.max(1, this.root.clientHeight);
    this.renderer.setPixelRatio(this.ratio(w, h));
    this.renderer.setSize(w, h, false);
    this.rig.resize(w, h);
    this.layTable();
    this.invalid = true;
  }

  private ratio(w: number, h: number): number {
    const screen = window.devicePixelRatio || 1;
    const enough = (pixels: number) => Math.sqrt(pixels / (w * h));
    if (this.thrifty) return Math.min(screen, 2, enough(this.detail.pixels));
    const wanted = Math.min(screen, Math.max(QUALITY[this.quality]!.ratio, leastRatio(screen)));
    return this.attract ? Math.min(wanted, enough(ATTRACT_PIXELS)) : wanted;
  }

  /** Only the number of pixels changes, nothing on the table moves. */
  private refocus(): void {
    if (!this.root) return;
    this.renderer.setPixelRatio(this.ratio(Math.max(1, this.root.clientWidth), Math.max(1, this.root.clientHeight)));
    this.invalid = true;
  }

  /** Takes the time of the sharp picture that was just asked for. A hidden page is no measure. */
  private async weigh(): Promise<void> {
    const from = performance.now();
    await drawn(this.renderer, () => !this.disposed);
    if (!this.disposed && !document.hidden) this.detail.took(performance.now() - from);
  }

  private layTable(): void {
    if (!this.view || !this.root) return;
    const { board: b, rig } = this;
    const angles = this.view.seats.map((s) => s.angle);
    const spots = drinkSpots(b.board, b.frame, b.tableRadius, angles, this.root.clientHeight > this.root.clientWidth);
    const eye = { angle: rig.seatAngle, slant: 1 / Math.sin(rig.seatTilt), glass: GLASS_SEEN, inside: (x: number, z: number) => rig.inside(x, z) };
    const faces = this.attract ? { r: [], at: [] } : faceSpots(b.frame, b.outline, b.tableRadius, spots, eye);
    this.faces.place(faces);
    this.tea.place(b, angles, spots, rig.seatAngle, faces);
    if (this.view.config.mode === 'zar') {
      const places = diceSpots(b.frame, b.tableRadius, angles, spots, faces, this.tea.others(), eye);
      this.dice.place({ places, angles, frame: b.frame, radius: b.tableRadius, viewer: rig.seatAngle });
    }
    this.solid = true;
  }

  /** The parts of a quality level that change the shader programs. */
  private dress(level: number): void {
    const q = QUALITY[level]!;
    this.pieces.setFancy(q.fancy);
    this.renderer.shadowMap.enabled = q.shadow > 0;
    this.key.castShadow = q.shadow > 0;
  }

  /** Changes the level in the middle of a game: first gets the programs for it, with the table still in its old dress. */
  private async stepQuality(level: number): Promise<void> {
    const run = this.preparing;
    const alive = () => run === this.preparing && !this.disposed;
    this.stepping = true;
    for (const part of [...this.scene.children]) {
      // The second time puts the present programs back, or the next frame would wait for the new ones.
      for (const l of [level, this.quality]) {
        this.dress(l);
        this.renderer.compile(part, this.rig.camera, this.scene);
      }
      await pause();
      if (!alive()) break;
    }
    await programsBuilt(this.renderer, alive);
    await programsRead(this.renderer, alive);
    this.stepping = false;
    if (alive()) this.setQuality(level);
  }

  private setQuality(level: number): void {
    this.quality = level;
    this.dress(level);
    const q = QUALITY[level]!;
    if (q.shadow && this.key.shadow.mapSize.x !== q.shadow) {
      this.key.shadow.mapSize.set(q.shadow, q.shadow);
      this.key.shadow.map?.dispose();
      this.key.shadow.map = null;
    }
    this.particles.density = this.chips.density = q.density;
    this.steam.mesh.visible = q.steam && !this.calm;
    this.renderer.shadowMap.needsUpdate = true;
    this.governor.pause();
    this.resize();
  }

  // ---- contract ----

  idle(): void {
    this.setAttract(true);
    this.sel = null;
    this.mySeat = null;
    this.show(idleView());
    this.rig.seatAngle = Math.PI / 2 + 0.35;
    this.rig.setShot('idle');
    this.rig.snap();
    this.placeLight();
    this.flat = 0;
    this.lamp.group.visible = true;
  }

  private setAttract(on: boolean): void {
    if (this.attract === on) return;
    this.attract = on;
    this.resize();
  }

  load(view: GameView, mySeat: Seat | null): void {
    const fresh = this.attract || !this.view || this.mySeat !== mySeat || !sameBoard(this.view, view);
    this.setAttract(false);
    this.reminder.clear();
    this.thrown.clear();
    this.faces.clear();
    this.lamp.group.visible = false;
    this.mySeat = mySeat;
    this.lastMove = null;
    this.hillOwner = null;
    this.show(view);
    this.rig.seatAngle = view.seats[mySeat ?? 0]?.angle ?? Math.PI / 2;
    if (fresh) {
      this.rig.setShot(this.rig.shot === 'top' ? 'top' : 'seat');
      this.rig.snap();
      this.flat = this.rig.shot === 'top' ? 1 : 0;
    }
    this.placeLight();
  }

  play(events: GameEvent[], view: GameView): void {
    if (this.attract || !this.view || !sameBoard(this.view, view)) {
      this.load(view, this.mySeat);
      return;
    }
    this.view = view;
    this.invalid = true;
    if (document.hidden || !this.root || !this.ready) {
      this.jump(view);
      return;
    }
    const track = new Track(events, view);
    this.tracks.push(track);
    if (this.realtime) {
      compile(track, this);
      this.settle(view, true);
    }
    this.schedule();
  }

  recall(moves: readonly Recalled[]): void {
    this.reminder.recall(moves);
    this.invalid = true;
  }

  nudge(pieces: readonly number[]): void {
    this.reminder.nudge(pieces);
    this.invalid = true;
  }

  select(sel: Selection | null): void {
    // With a piece in hand its own moves count.
    if (sel?.piece != null) this.reminder.recall([]);
    this.sel = sel;
    this.invalid = true;
  }

  setServerOffset(ms: number): void {
    this.offset = ms;
  }

  setCamera(mode: 'seat' | 'top'): void {
    if (this.attract) return;
    this.rig.setShot(mode);
    this.invalid = true;
  }

  onTap(cb: (cell: CellId | null) => void): void { this.tapCbs.push(cb); }
  onHover(cb: (cell: CellId | null) => void): void { this.hoverCbs.push(cb); }
  onBeat(cb: (beat: Beat) => void): void { this.beatCbs.push(cb); }
  onDrinkTap(cb: () => void): void { this.drinkCbs.push(cb); }

  setDrinks(drinks: Partial<Record<Seat, Drink>>): void {
    this.drinks = { ...drinks };
    this.serve(this.ready && !this.attract);
  }

  /** Behind login and lobby some of the glasses are coffee cups. */
  private serve(fresh: boolean): void {
    for (let i = 0; i < 6; i++) this.tea.serve(i, this.attract ? (['cay', 'kahve', 'oralet', 'cay', 'kahve', 'limonata'] as const)[i]! : this.drinks[i] ?? 'cay', fresh);
    this.invalid = true;
  }

  setFaces(faces: Partial<Record<Seat, string | null>>): void {
    this.faces.set(faces);
  }

  sip(seat: Seat): void {
    if (!this.attract) this.tea.sip(seat);
  }

  setSimit(left: Partial<Record<Seat, number>>): void {
    for (let i = 0; i < 6; i++) this.tea.simit(i, this.attract ? -1 : left[i] ?? -1);
    this.invalid = this.solid = true;
  }

  serveOrder(to: Seat, drink: Drink | null): void {
    this.tea.order(to, drink);
    this.invalid = this.solid = true;
  }

  clink(a: Seat, b: Seat): void {
    if (!this.attract) this.tea.clink(a, b);
  }

  gesture(kind: GestureKind, from: Seat, to: Seat | null): void {
    if (this.attract || document.hidden || this.resting || !this.ready) return;
    this.thrown.add(kind, from, to);
    this.invalid = true;
  }

  turnCups(seats: Seat[]): void {
    this.tea.turn(seats);
    this.invalid = true;
  }

  toScreen(cell: CellId): { x: number; y: number } {
    return this.rig.project(this.board?.x[cell] ?? 0, 0, this.board?.z[cell] ?? 0);
  }

  setReducedMotion(on: boolean): void {
    this.calm = this.rig.calm = on;
    this.tea.calm = on;
    this.particles.enabled = this.chips.enabled = !on;
    if (on) {
      this.particles.clear();
      this.chips.clear();
      this.board?.stopSprings();
      this.rig.push(0, 0, 0);
    }
    this.steam.mesh.visible = !on && QUALITY[this.quality]!.steam;
    this.invalid = true;
  }

  setInsets(insets: Insets): void {
    const i = this.rig.insets;
    if (i.top === insets.top && i.right === insets.right && i.bottom === insets.bottom && i.left === insets.left) return;
    this.rig.setInsets(insets);
    this.layTable();
    this.invalid = true;
  }

  busy(): boolean {
    return this.tracks.length > 0;
  }

  stats(): SceneStats {
    const { calls, triangles } = this.renderer.info.render;
    return { fps: Math.round(this.fps), drawCalls: calls, triangles, quality: this.quality, pixelRatio: this.renderer.getPixelRatio() };
  }

  // ---- stage ----

  stamp(kind: number, cell: CellId, reach: number, color: Color, life: number, alpha = 1): void {
    if (this.stamps.length > 60) this.stamps.shift();
    this.stamps.push({ kind, x: this.board.x[cell] ?? 0, y: 0.03, z: this.board.z[cell] ?? 0, reach, color, age: 0, life, alpha });
  }

  flash(x: number, y: number, z: number, size: number, color: Color, life: number): void {
    if (this.calm) return;
    this.flashes.push({ x, y, z, size, color, age: 0, life });
  }

  beat(e: Beat['e'], cell: CellId | undefined, strength: number): void {
    const b: Beat = cell === undefined || cell < 0 ? { e, strength } : { e, cell, strength };
    for (const cb of this.beatCbs) cb(b);
  }

  alarm(): void {
    if (!this.calm) this.rig.shake(0.3);
  }

  adopt(p: Piece, cell: CellId): Actor {
    // A mated king in Taht comes back while its fall is still playing.
    const before = this.actors.get(p.id);
    if (before && before.busy > 0) this.loose.add(before);
    const a = new Actor(p.id, p.type, p.owner);
    this.actors.set(p.id, a);
    this.sync(a, p);
    a.cell = cell;
    a.x = this.board.x[cell] ?? 0;
    a.z = this.board.z[cell] ?? 0;
    a.flight = null;
    return a;
  }

  // ---- state ----

  private now(): number {
    return Date.now() + this.offset;
  }

  private show(view: GameView): void {
    if (!this.board || !this.view || !sameBoard(this.view, view)) {
      for (const old of [this.board, this.marks]) {
        if (!old) continue;
        (old === this.marks ? this.marks.mesh : this.board.group).removeFromParent();
        this.retired.push(old);
      }
      this.board = new BoardModel(view.board, this.uniforms);
      this.depths.use(this.board.group);
      this.marks = new Marks(this.uniforms, this.board.shapes);
      this.scene.add(this.board.group, this.marks.mesh);
      this.rig.setBoard(this.board.outline, this.board.frame, this.board.pieceSize);
    }
    this.view = view;
    this.realtime = MODES[view.config.mode].tempo === 'realtime';
    this.tea.fill();
    this.serve(false);
    this.layTable();
    this.pot.group.scale.setScalar(Math.min(1.45, Math.max(1, this.board.roomAt(view.potCells) / 0.66)));
    this.fuses.clear();
    this.burning.clear();
    this.actors.clear();
    this.jump(view);
  }

  /** Drops every animation and shows the view as it is. */
  private jump(view: GameView): void {
    this.clearMotion();
    this.settle(view, false);
  }

  private clearMotion(): void {
    this.tracks.length = 0;
    this.rush = 1;
    this.stamps.length = 0;
    this.flashes.length = 0;
    this.arrows.length = 0;
    this.loose.clear();
    this.checks = [];
    this.chips.clear();
    this.particles.clear();
    this.tile.group.visible = false;
    this.pace = 1;
    this.omen = 0;
    this.pot.shake = this.pot.hurt = 0;
    this.board?.stopSprings();
    this.board?.held.fill(0);
    this.rig.push(0, 0, 0);
    this.actors.forEach((a) => { a.busy = 0; });
  }

  /**
   * Makes the table match the view piece by piece. With `skipBusy` (realtime) pieces and cells that an
   * animation still moves are left alone; they are settled when their own track ends.
   */
  private settle(view: GameView, skipBusy: boolean): void {
    this.seen.clear();
    for (const p of view.pieces) {
      this.seen.add(p.id);
      const a = this.actors.get(p.id) ?? new Actor(p.id, p.type, p.owner);
      this.actors.set(p.id, a);
      if (!skipBusy || a.busy === 0) this.sync(a, p);
    }
    this.actors.forEach((a, id) => {
      if (!this.seen.has(id) && !(skipBusy && a.busy > 0)) this.actors.delete(id);
    });
    // Pieces off the books stay only while something still animates them.
    this.loose.forEach((a) => { if (!skipBusy || a.busy === 0) this.loose.delete(a); });

    this.seen.clear();
    for (const b of view.bombs) {
      this.seen.add(b.id);
      const mine = this.bombs.get(b.id);
      if (mine) {
        mine.cell = b.cell;
        mine.y = 0;
        mine.scale = 1;
      } else this.bombs.set(b.id, { id: b.id, cell: b.cell, y: 0, scale: 1 });
    }
    this.bombs.forEach((_, id) => { if (!this.seen.has(id)) this.bombs.delete(id); });

    const falling = skipBusy ? this.checks.filter((c) => c.fallen !== null) : [];
    this.checks = [...falling, ...(view.checks ?? []).map((c) => ({ ...c, fallen: null }))];

    this.board.settle(view.holes, view.cracked, skipBusy);
    this.dice.settle(view.dice ?? null, view.turn, seedOf(view.round, view.turn ?? 0));
    for (const s of view.seats) if (s.seat < this.tea.count) this.tea.closed[s.seat] = s.alive ? 0 : 1;
    if (view.phase !== 'over') this.tea.upright();
    this.pot.group.visible = view.config.mode === 'caydanlik' && view.potHp > 0;
    this.pot.damage = view.potMaxHp > 0 ? 1 - view.potHp / view.potMaxHp : 0;
    this.renderer.shadowMap.needsUpdate = true;
    this.invalid = true;
  }

  private sync(a: Actor, p: Piece): void {
    a.type = p.type;
    if (a.owner !== p.owner || a.busy === 0) a.paint(p.owner);
    a.size = this.board.pieceSize;
    a.face = dirAngle(this.board.board.kind, p.forward);
    a.hp = p.hp;
    a.maxHp = Math.max(a.maxHp, p.hp > 1 ? Math.max(p.hp, COOP.bossHp) : 1);
    a.readyAt = p.readyAt;
    a.flight = p.flight ? { ...p.flight } : null;
    if (p.flight) a.origin = p.flight.from;
    a.cell = p.cell ?? -1;
    a.visible = p.cell !== null || p.flight !== null;
    if (p.cell !== null) {
      a.x = this.board.x[p.cell]!;
      a.z = this.board.z[p.cell]!;
    }
    a.upright();
    a.stone = p.owner === -1 ? 1 : 0;
    a.frost = p.frozen > 0 ? 1 : 0;
    a.shield = p.shield ? 1 : 0;
    a.cool = this.coolLeft(a, this.now());
  }

  private coolLeft(a: Actor, now: number): number {
    return a.readyAt > now ? Math.min(1, (a.readyAt - now) / REALTIME.cooldownMs) : 0;
  }

  private placeLight(): void {
    const v = this.rig.seatAngle;
    // Above the table's far left as the player sees it, so shadows fall towards them.
    const a = v + Math.PI + 0.75;
    const r = this.board.tableRadius;
    const h = r * 1.5;
    const side = r * 0.85;
    this.key.position.set(Math.cos(a) * side, h, Math.sin(a) * side);
    this.key.target.position.set(0, 0, 0);
    this.key.angle = Math.atan((r + 0.9) / Math.hypot(h, side));
    this.key.shadow.camera.near = h * 0.4;
    this.key.shadow.camera.far = h * 2;
    this.key.shadow.camera.updateProjectionMatrix();
    this.pieces.viewAngle = v;
    this.layTable();
    this.lamp.group.position.set(Math.cos(v + Math.PI) * 4, 5.6, Math.sin(v + Math.PI) * 4);
    this.renderer.shadowMap.needsUpdate = true;
  }

  // ---- picking ----

  private updateHover(): void {
    const over = this.hoverX >= 0 && !this.attract && this.ready;
    const cell = over ? this.pick(this.hoverX, this.hoverY, false) : null;
    this.renderer.domElement.style.cursor = cell !== null || (over && this.onMyDrink(this.hoverX, this.hoverY, false)) ? 'pointer' : '';
    const n = cell ?? -1;
    if (n === this.hovered) return;
    this.hovered = n;
    this.invalid = true;
    for (const cb of this.hoverCbs) cb(cell);
  }

  /** A bit generous for a fingertip; the caller has made sure that no cell is meant. */
  private onMyDrink(x: number, y: number, touch: boolean): boolean {
    const i = this.mySeat;
    if (i === null || i >= this.tea.count) return false;
    const { tea, rig } = this;
    const foot = rig.project(tea.x[i]!, FELT_Y, tea.z[i]!);
    const top = rig.project(tea.x[i]!, tea.height(i), tea.z[i]!);
    const dx = top.x - foot.x;
    const dy = top.y - foot.y;
    const k = Math.min(1, Math.max(0, ((x - foot.x) * dx + (y - foot.y) * dy) / Math.max(1, dx * dx + dy * dy)));
    const reach = Math.max(touch ? 26 : 14, 0.66 / rig.unitsPerPixel());
    return Math.hypot(x - foot.x - dx * k, y - foot.y - dy * k) < reach;
  }

  /** Where the newest view has a piece; an animation may still show it elsewhere. */
  private home(a: Actor): CellId {
    const p = this.view!.pieces.find((x) => x.id === a.id);
    return p ? p.cell ?? -1 : a.cell;
  }

  /**
   * The cell a tap means. The very middle of a cell is always that cell, even behind a tall piece. Then comes
   * whatever piece is visible there, then the cell, and last (touch, or beside a slim piece) what is close by.
   */
  private pick(x: number, y: number, touch: boolean): CellId | null {
    if (!this.board || !this.view) return null;
    const b = this.board;
    const upp = this.rig.unitsPerPixel();
    const g = this.rig.ground(x, y);
    const c = g ? nearestCell(b, g.x, g.z) : -1;
    const usable = c >= 0 && b.present[c] === 1;
    if (usable && Math.hypot(b.x[c]! - g!.x, b.z[c]! - g!.z) < Math.max(0.05, upp * 1.5)) return c;

    const s = this.sel;
    const wanted = (id: number) => s !== null && (s.moves.includes(id) || s.captures.includes(id) || s.picks.includes(id));
    if (this.flat < 0.5) {
      // Something changed since the last frame: test against what the next one will show.
      if (this.invalid) this.placePieces();
      this.rig.ray(x, y, RO, RD);
      const seen = this.pieces.hit(RO, RD, (a) => b.present[this.home(a)] === 1);
      if (seen) return this.home(seen);
      if (usable && (wanted(c) || this.occupied(c))) return c;
      const slack = Math.min(0.14, upp * (touch ? 7 : 2));
      let best = -1;
      let bestScore = 1;
      this.actors.forEach((a) => {
        const cell = this.home(a);
        if (!a.visible || !b.present[cell]) return;
        const score = this.rayToPiece(a) / (0.3 * a.scale + slack);
        if (score < bestScore) {
          bestScore = score;
          best = cell;
        }
      });
      if (best >= 0) return best;
    }
    if (!g) return null;
    if (!touch) return usable ? c : null;

    if (usable && (wanted(c) || this.occupied(c))) return c;
    const near = Math.min(1.05, Math.max(0.62, upp * 24));
    const targets = s !== null && s.moves.length + s.captures.length + s.picks.length > 0;
    let snap = -1;
    let dist = near;
    for (let i = 0; i < b.x.length; i++) {
      if (!b.present[i] || !(targets ? wanted(i) : this.occupied(i))) continue;
      const d = Math.hypot(b.x[i]! - g.x, b.z[i]! - g.z);
      if (d < dist) {
        dist = d;
        snap = i;
      }
    }
    return snap >= 0 ? snap : usable ? c : null;
  }

  private occupied(cell: CellId): boolean {
    return this.view!.pieces.some((p) => p.cell === cell);
  }

  private placePieces(): void {
    this.pieces.flat = this.flat;
    this.pieces.begin();
    this.actors.forEach((a) => this.pieces.push(a));
    this.pieces.end();
  }

  /** Distance between the current ray and a piece's axis. */
  private rayToPiece(a: Actor): number {
    const top = a.height * 0.9;
    let near = Infinity;
    for (let i = 0; i <= 6; i++) {
      const h = (top * i) / 6;
      const px = a.x - RO.x;
      const py = a.y + h - RO.y;
      const pz = a.z - RO.z;
      const t = px * RD.x + py * RD.y + pz * RD.z;
      // The foot is wider than the head.
      const d = Math.hypot(px - RD.x * t, py - RD.y * t, pz - RD.z * t) * (0.86 + (0.34 * i) / 6);
      if (d < near) near = d;
    }
    return near;
  }

  // ---- frame ----

  private readonly frame = (t: number): void => {
    this.raf = 0;
    if (!this.root || this.disposed) return;
    const gap = Math.max(0, t - this.last);
    this.last = t;
    if (gap > 1500 && this.view && this.tracks.length) this.jump(this.view);

    const moved = this.advance(Math.min(gap, 1500));
    const camera = this.rig.update(Math.min(gap, 100));
    const moving = moved || camera || this.flat !== (this.rig.shot === 'top' ? 1 : 0);
    const refocused = this.thrifty && this.detail.see(gap, moving);
    if (refocused) this.refocus();
    const busy = moving || this.invalid;
    const due = this.rate.due(gap, busy);
    const quiet = this.thrifty ? THRIFTY_MS : this.calm ? CALM_MS : 0;
    if (quiet ? busy || t - this.lastDraw >= quiet : due) {
      const since = t - this.lastDraw;
      if (!quiet) this.measure(since);
      const dt = Math.max(0, Math.min(since, 100));
      this.lastDraw = t;
      const solid = this.solid || this.invalid;
      this.solid = this.invalid = false;
      if (camera && this.hoverX >= 0) this.updateHover();
      this.draw(dt, solid);
      if (refocused && this.detail.sharp) void this.weigh();
    }
    this.schedule();
  };

  /** Lets the governor see the time between two pictures, and follows its word. */
  private measure(gap: number): void {
    this.fps += (1000 / Math.max(1, gap) - this.fps) * 0.06;
    if (this.stepping) return;
    const say = this.governor.see(gap, !document.hidden && document.hasFocus());
    if (say === 'heavy') this.slowCb?.();
    else if (say !== null) void this.stepQuality(say);
  }

  /** Moves everything on by `ms`. Returns whether something moves that wants every refresh; `solid` notes what has to be drawn anew. */
  private advance(ms: number): boolean {
    const { tracks } = this;
    let solid = tracks.length > 0;
    if (this.realtime) {
      for (let i = 0; i < tracks.length; i++) {
        const track = tracks[i]!;
        track.advance(ms);
        if (!track.over) continue;
        tracks.splice(i--, 1);
        this.settle(this.view!, true);
      }
    } else {
      let budget = ms;
      while (tracks.length && budget > 0) {
        const head = tracks[0]!;
        if (!head.compiled) {
          this.arrows.length = 0;
          compile(head, this);
        }
        let behind = 0;
        for (let i = 0; i < tracks.length - 1; i++) behind += tracks[i]!.left;
        this.rush = tracks.length > 1 ? Math.max(this.rush, behind / CATCH_UP_MS) : 1;
        const speed = Math.max(this.rush, head.dur / LONGEST_BATCH_MS);
        const need = head.left / speed;
        head.advance(Math.min(budget, need + 0.001) * speed);
        budget -= need;
        if (!head.over) break;
        tracks.shift();
        this.pace = 1;
        this.settle(head.view, false);
      }
    }

    const now = this.now();
    this.actors.forEach((a) => {
      if (a.flight) {
        this.fly(a, now);
        solid = true;
      }
      const before = a.cool;
      if (a.busy === 0 || before > 0) a.cool = this.coolLeft(a, now);
      if (before > 0 && a.cool === 0) a.pop = 1;
      if (a.pop > 0) a.pop = Math.max(0, a.pop - ms / 260);
      // The ring of a resting piece closes slowly: the steady rate does for it, and it casts no shadow.
      if (a.pop > 0 || (before > 0 && a.cool === 0)) solid = true;
    });
    if (this.board.moving || this.pot.shake > 0 || this.pot.hurt > 0 || this.tea.moving || this.thrown.moving(this.calm) || this.reminder.lifting) solid = true;
    if (solid) this.solid = true;
    return solid || this.chips.active || this.particles.active || this.stamps.length > 0 || this.flashes.length > 0 || this.reminder.fading || this.faces.moving;
  }

  /** Realtime flights follow the server's clock, not ours. */
  private fly(a: Actor, now: number): void {
    const f = a.flight!;
    const b = this.board;
    const k = Math.min(1, Math.max(0, (now - f.startAt) / Math.max(1, f.arriveAt - f.startAt)));
    const x0 = b.x[f.from]!; const z0 = b.z[f.from]!;
    const dx = b.x[f.to]! - x0; const dz = b.z[f.to]! - z0;
    const l = Math.hypot(dx, dz) || 1;
    a.x = x0 + dx * k;
    a.z = z0 + dz * k;
    // In a castling the king stays low and the rook goes over it.
    const high = f.castle === 'rook' ? 2.5 : f.castle === 'king' ? 0.35 : 1.05 + l * 0.12;
    a.y = this.calm ? 0 : high * 4 * k * (1 - k);
    a.sy = this.calm ? 1 : 1 + 0.12 * Math.sin(k * Math.PI);
    a.sx = 1 / Math.sqrt(a.sy);
    a.axisX = dz / l; a.axisZ = -dx / l;
    a.tilt = this.calm ? 0 : 0.3 * Math.sin(k * Math.PI * 2);
    a.visible = true;
  }

  private draw(dt: number, solid: boolean): void {
    this.compose(dt, solid);
    this.renderer.render(this.scene, this.rig.camera);
    if (this.retired.length) for (const old of this.retired.splice(0)) old.dispose();
    const { style } = this.renderer.domElement;
    if (style.opacity !== '1') style.opacity = '1';
  }

  /** Writes what is on the table into the instances; what stands still keeps its instances and its shadow. */
  private compose(dt: number, solid: boolean): void {
    const view = this.view!;
    const { uniforms } = this;
    if (!this.calm) uniforms.uTime!.value = (uniforms.uTime!.value + dt / 1000) % 3600;
    const time = uniforms.uTime!.value as number;
    const seconds = (dt / 1000) * this.pace;

    const goal = this.rig.shot === 'top' ? 1 : 0;
    if (this.flat !== goal) {
      const step = this.calm ? 1 : dt / 300;
      this.flat = goal ? Math.min(1, this.flat + step) : Math.max(0, this.flat - step);
      solid = true;
    }

    if (this.board.update(dt * this.pace, this.calm)) solid = true;
    const pot = this.pot.group.visible && this.pot.update(performance.now(), dt, this.calm);
    this.updateTea(view, dt);
    this.dice.update(this.attract);
    this.faces.update(this.rig.camera, !this.attract, (i) => this.turnGlow(i), (i) => this.tea.closed[i]!);

    this.sprites.begin();
    this.marks!.begin();
    if (solid) {
      this.pieces.flat = this.flat;
      this.pieces.begin();
      this.actors.forEach(this.pushActor);
      this.loose.forEach(this.pushActor);
      this.pieces.end();
    }
    this.actors.forEach(this.pushGround);
    this.loose.forEach(this.pushGround);

    this.drawMarks(view, dt);
    this.drawBombs(view, time);
    this.particles.update(seconds, this.sprites);
    this.drawFlashes(dt);
    this.actors.forEach(this.pushPips);
    if (this.attract) this.drawRoom(time);
    this.sprites.end();
    this.marks!.end();
    this.chips.update(seconds, this.board);
    this.drawArrows();

    const dark = this.omen;
    this.key.intensity = 5.2 * (1 - 0.45 * dark);
    this.key.color.setRGB(1, 0.85 - 0.4 * dark, 0.66 - 0.5 * dark);
    this.fill.intensity = 0.22 * (1 - 0.3 * dark);

    if (solid || pot) this.renderer.shadowMap.needsUpdate = true;
  }

  private readonly pushActor = (a: Actor): void => {
    const lift = a.cell >= 0 && a.y === 0
      ? this.board.height(a.cell) - this.board.drop[a.cell]! + this.reminder.lift(a.id) * (this.calm ? 0.12 : 0.42) : 0;
    a.y += lift;
    this.pieces.push(a);
    a.y -= lift;
  };

  /** What lies on the board under a piece. */
  private readonly pushGround = (a: Actor): void => {
    if (!a.visible) return;
    if (a.y > -0.2 && a.y < 2 && this.flat < 1) {
      const near = 1 - a.y / 2;
      const r = 0.53 * a.scale;
      this.marks!.push(Mark.Contact, a.x, 0.012, a.z, r, SHADOW, 0.68 * near * (1 - this.flat) * Math.min(1, a.sx), 1, r);
      // Coals light the wood around them.
      if (a.owner === -2) this.marks!.push(Mark.Pool, a.x, 0.014, a.z, r * 1.7, COAL, 0.85 * near * (1 - this.flat), 1, r * 1.7);
    }
    if (a.cool > 0) this.marks!.push(Mark.Cooldown, a.x, 0.022, a.z, 0.55 * a.size, paintOf(a.owner).light, 0.95, 1 - a.cool, a.size);
  };

  /** Bosses carry their remaining hits above their head. */
  private readonly pushPips = (a: Actor): void => {
    if (a.maxHp <= 1 || !a.visible || a.y < -0.6) return;
    const v = this.rig.seatAngle;
    const y = this.flat > 0.5 ? 0.6 : a.y + a.height + 0.3;
    for (let i = 0; i < a.maxHp; i++) {
      const off = (i - (a.maxHp - 1) / 2) * 0.25;
      const x = a.x + Math.sin(v) * off + Math.cos(v) * this.flat * -0.45;
      const z = a.z - Math.cos(v) * off + Math.sin(v) * this.flat * -0.45;
      this.sprites.push(i < a.hp ? Sprite.Pip : Sprite.PipLost, x, y, z, 0.13, 1, 0.33, 0.06, 1, 0);
    }
  };

  /** The light at the place of the seat to move; 0 where nobody waits for one alone. */
  private turnGlow(seat: Seat): number {
    const on = this.tea.glow[seat]!;
    return on > 0.2 && this.view!.turn === seat ? on : 0;
  }

  private updateTea(view: GameView, dt: number): void {
    const { tea } = this;
    const now = this.now();
    const tempo = MODES[view.config.mode].tempo;
    const total = tempo === 'secret' ? SECRET.planMs : tempo === 'coop' ? COOP.playerMs : view.config.turnMs;
    const k = this.calm ? 1 : 1 - Math.exp(-dt / 220);
    for (let i = 0; i < tea.count; i++) {
      const s = view.seats[i]!;
      const left = s.deadline === null ? null : s.deadline - now;
      let goal = 1;
      if (!s.alive) goal = 0.05;
      else if (left !== null) goal = Math.min(1, Math.max(0, left / total));
      else if (view.endsAt !== null) goal = Math.min(1, Math.max(0, (view.endsAt - now) / Math.max(1, view.endsAt - view.startedAt)));
      tea.level[i]! += (goal - tea.level[i]!) * k;
      const mine = view.turn === null ? s.alive : view.turn === i;
      tea.glow[i]! += ((mine ? 1 : 0.15) - tea.glow[i]!) * k;
      tea.wobble[i] = !this.calm && left !== null && left > 0 && left < 4000 && !s.ready ? 0.7 : 0;
      const from = tea.steamAt(i);
      const hot = s.alive ? (0.35 + 0.65 * tea.level[i]!) * tea.steam(i) : 0;
      this.steam.set(i, from.x, from.y, from.z, hot);
    }
    for (let i = tea.count; i < 6; i++) this.steam.set(i, 0, -50, 0, 0);
    if (this.pot.group.visible) {
      const k = this.pot.group.scale.x;
      this.steam.set(6, 0.86 * k, 1.15 * k, 0.48 * k, 1.25);
    } else this.steam.set(6, 0, -50, 0, 0);
    tea.update(performance.now());
    for (const at of tea.struck.splice(0)) this.clinked(at);
    this.throwThings(view);
  }

  /** A short sparkle where two glasses have met. */
  private clinked(at: Vector3): void {
    this.flash(at.x, at.y, at.z, 1.5, CLINK, 260);
    this.particles.burst(at.x, at.y, at.z, {
      kind: Sprite.Spark, count: 16, color: CLINK, to: HILL, life: 0.6, size: 0.15, grow: -0.3, speed: 2.1, up: 1.5, gravity: 3, drag: 1.6, glow: 1, spread: 0.15,
    });
  }

  /** What people throw at each other, and the traces it leaves. */
  private throwThings(view: GameView): void {
    const place = (seat: Seat): ThrowPlace => {
      const s = view.seats[seat];
      const a = s?.angle ?? 0;
      const [x, z] = this.tea.landing(seat);
      const face = this.faces.at[seat];
      const v = this.rig.azimuth;
      const r = (this.faces.r[seat] ?? 0) * 0.9;
      const foot: Pt = face ? [face[0] + Math.cos(v) * r, face[1] + Math.sin(v) * r] : [x, z];
      return { face: face ? this.faces.middle[seat]! : null, foot, angle: a, x, z, mouth: this.tea.steamAt(seat), tint: paintOf(seat).body, own: [Math.cos(a) * (this.board.tableRadius - 0.5), Math.sin(a) * (this.board.tableRadius - 0.5)] };
    };
    for (const hit of this.thrown.update(place, this.calm, this.rig.azimuth)) this.landed(hit);
  }

  private landed({ kind, seat, x, y, z }: Hit): void {
    const puff = (color: Color, count: number, speed: number, more: object = {}) => this.particles.burst(x, y + 0.08, z, {
      kind: Sprite.Smoke, count, color, life: 0.5, size: 0.16, grow: 1.6, speed, up: 0.5, drag: 4, alpha: 0.4, spread: 0.2, ...more,
    });
    if (kind === 'terlik') {
      this.flash(x, y + 0.25, z, 1.5, CLINK, 170);
      puff(DUSTY, 9, 1.8);
    } else if (kind === 'domates') {
      this.faces.hit(seat);
      this.chips.burst(x, y + 0.05, z, 0.12, 22, JUICE, 0, 2.6, 0, 0, 0.075);
    } else if (kind === 'seker') {
      this.particles.burst(x, y, z, {
        kind: Sprite.Glow, count: 12, color: CLINK, to: TEA_GLOW, life: 0.55, size: 0.09, grow: -0.4, speed: 0.8, up: 2.3, gravity: 6, drag: 0.6, glow: 0.4, spread: 0.1,
      });
    } else if (kind === 'gul') {
      this.chips.burst(x, y + 0.2, z, 0.1, 6, PETAL, 0, 1.1, 0, 0, 0.07);
    } else if (kind === 'tas') {
      this.rig.shake(0.55);
      this.board.wave(nearestCell(this.board, x * 0.7, z * 0.7), 2.4, 4.5);
      puff(DUSTY, 14, 2.6);
      this.flash(x, y + 0.2, z, 1.8, CLINK, 200);
    } else if (kind === 'alkis') {
      this.particles.burst(x, y + 0.55, z, {
        kind: Sprite.Spark, count: 5, color: CLINK, to: HILL, life: 0.45, size: 0.12, grow: -0.3, speed: 1.7, up: 1.4, gravity: 2.5, drag: 1.6, glow: 1, spread: 0.12,
      });
    }
  }

  private at(kind: number, cell: CellId, color: Color, alpha: number, y = 0.02, k = 0, extra = 0): void {
    const b = this.board;
    if (cell < 0 || cell >= b.x.length || !b.present[cell]) return;
    this.marks!.push(kind, b.x[cell]!, y + b.height(cell) - Math.min(0.1, b.drop[cell]!), b.z[cell]!, b.shapes.outer[cell]! + 0.03, color, alpha, k, extra, cell);
  }

  private drawMarks(view: GameView, dt: number): void {
    const m = this.marks!;
    const b = this.board;
    const { tea, sel } = this;

    // Light on the felt: the seat to move, and a warm shine under every full glass.
    for (let i = 0; i < tea.count; i++) {
      const s = view.seats[i]!;
      const on = this.turnGlow(i);
      if (on > 0) {
        // On the strip of felt between frame and rim: further in it would shine up through fallen cells.
        const r = b.tableRadius - 1.2;
        const x = Math.cos(s.angle) * r;
        const z = Math.sin(s.angle) * r;
        m.push(Mark.Pool, x, FELT_Y + 0.012, z, 1.75, paintOf(i).light, on, 1, 1.75);
        m.push(Mark.Pool, x, FELT_Y + 0.013, z, 1.1, paintOf(i).light, on * 0.35, 1, 1.1);
      }
      m.push(Mark.Pool, tea.x[i]!, FELT_Y + 0.014, tea.z[i]!, 1.25, TEA_GLOW, tea.shine(i) * tea.level[i]!, 1, 1.25);
    }

    // The pictures: a shadow, and the light of the frame on the felt.
    if (!this.attract) this.faces.at.forEach(([x, z], i) => {
      const r = this.faces.r[i]!;
      const on = this.turnGlow(i);
      m.push(Mark.Contact, x, FELT_Y + 0.015, z, r * 1.35, SHADOW, 0.7, 1, r * 1.35);
      if (on > 0) for (const wide of [2.5, 1.9]) m.push(Mark.Pool, x, FELT_Y + 0.016, z, r * wide, paintOf(i).light, on, 1, r * wide);
    });

    const hill = this.hillOwner === null ? HILL : paintOf(this.hillOwner).light;
    for (const c of view.hill) this.at(Mark.Hill, c, hill, 1, 0.016, 0, b.board.cells[c]!.ring);
    if (this.lastMove && !this.realtime) {
      const c = this.lastMove.owner < 0 ? LAST : paintOf(this.lastMove.owner).light;
      this.at(Mark.Last, this.lastMove.from, c, 0.8, 0.017);
      this.at(Mark.Last, this.lastMove.to, c, 1, 0.017);
    }
    this.thrown.stains((x, z, size, alpha, seed) => m.push(Mark.Splat, x, FELT_Y + 0.02, z, size * 1.3, JUICY, alpha, seed, size));
    this.bombs.forEach(this.pushDanger);
    this.drawChecks(dt);
    this.actors.forEach(this.pushLanding);

    if (sel) {
      if (sel.piece !== null) this.at(Mark.Select, sel.piece, SELECT, 1, 0.026);
      for (const c of sel.moves) this.at(Mark.Move, c, MOVE, 1, 0.026);
      for (const c of sel.captures) this.at(Mark.Capture, c, CAPTURE, 1, 0.026);
      for (const c of sel.picks) this.at(Mark.Pick, c, PICK, 1, 0.026);
      if (sel.blast) {
        const { cells, pieces } = sel.blast;
        for (const c of cells) this.at(Mark.Blast, c, DANGER, 0.95, 0.019);
        for (const p of view.pieces) if (p.cell !== null && p.cell !== sel.piece && pieces.includes(p.id)) this.at(Mark.Capture, p.cell, DANGER, 1, 0.027);
      }
      if (!this.arrows.length) {
        const mine = paintOf(this.mySeat ?? 0).light;
        for (const p of sel.plans) {
          this.at(Mark.PlanFrom, p.from, mine, 1, 0.024);
          this.at(Mark.PlanTo, p.to, mine, 1, 0.024);
        }
      }
    }
    const { moves, alpha } = this.reminder.arrows();
    for (const r of moves) this.at(r.captured ? Mark.Capture : Mark.Last, r.to, r.captured ? CAPTURE : paintOf(r.seat).light, alpha, 0.025);
    if (this.hovered >= 0) this.at(Mark.Hover, this.hovered, HOVER, 0.85, 0.028);

    let n = 0;
    for (const s of this.stamps) {
      s.age += dt * this.pace;
      if (s.age >= s.life) continue;
      this.stamps[n++] = s;
      const k = s.age / s.life;
      const flat = s.kind === Mark.Check;
      if (s.kind === Mark.Scorch) m.push(s.kind, s.x, 0.02, s.z, s.reach * 1.3, s.color, s.alpha, Math.min(1, (1 - k) * 2), s.reach);
      else m.push(s.kind, s.x, s.y, s.z, flat ? 0.6 : s.reach * 1.25, s.color, flat ? s.alpha * Math.min(1, (1 - k) * 4) : s.alpha, 1 - (1 - k) ** 2, s.reach);
    }
    this.stamps.length = n;
  }

  /** Red brackets on the attackers, arrowheads running to the king, teeth around it and the time it has left. */
  private drawChecks(dt: number): void {
    const m = this.marks!;
    const now = this.now();
    let own = false;
    for (const c of this.checks) {
      let king: Actor | null = null;
      if (c.fallen === null) {
        this.actors.forEach((a) => { if (a.type === 'K' && a.owner === c.seat) king = a; });
        const k = king as Actor | null;
        if (!k || !k.visible || k.flight || k.cell < 0) continue;
        king = k;
      }
      const at = king as Actor | null;
      const x = at ? at.x : this.board.x[c.fallen!]!;
      const z = at ? at.z : this.board.z[c.fallen!]!;
      const mine = c.seat === this.mySeat;
      const strong = mine || c.fallen !== null;
      own ||= mine;
      const time = this.uniforms.uTime!.value as number;
      if (strong) {
        m.push(Mark.Pool, x, 0.018, z, 1.9, ALARM, 0.8, 1, 1.9);
        if (!this.calm) m.push(Mark.Shock, x, 0.034, z, 2.6, ALARM, 0.9, (time * 0.9) % 1, 2.1);
      }
      for (const id of c.by) {
        const a = this.actors.get(id);
        if (!a || !a.visible || a.flight || a.cell < 0) continue;
        this.at(Mark.Threat, a.cell, ALARM, strong ? 1 : 0.8, 0.024);
        const route = routeOf(this.board, a.type, a.cell, at ? at.cell : c.fallen!);
        route[0] = [a.x, a.z];
        route[route.length - 1] = [x, z];
        let done = 0;
        for (let i = 1; i < route.length; i++) {
          const [x0, z0] = route[i - 1]!;
          const [x1, z1] = route[i]!;
          const part = Math.hypot(x1 - x0, z1 - z0);
          if (part < 0.01) continue;
          // Room for the pieces at both ends; at a bend the parts overlap a little.
          const gap = Math.min(0.42 * this.board.pieceSize, part * 0.32);
          const lo = i === 1 ? gap : -0.06;
          const hi = part - (i === route.length - 1 ? gap : -0.06);
          const mid = (lo + hi) / 2 / part;
          m.push(Mark.Trail, x0 + (x1 - x0) * mid, 0.032, z0 + (z1 - z0) * mid, (hi - lo) / 2 + 0.24, ALARM, strong ? 1 : 0.72,
            Math.atan2(z1 - z0, x1 - x0), (hi - lo) / 2, -1 - done - (lo + hi) / 2);
          done += part;
        }
      }
      this.at(Mark.Check, at ? at.cell : c.fallen!, ALARM, strong ? 1 : 0.85, 0.027, 0, strong && !this.calm ? 1 : 0.35);
      if (c.until === null) continue;
      const left = Math.max(0, c.until - now);
      // While a rescuer is in the air the deadline moves back: the ring fills up again instead of jumping.
      const before = this.burning.get(c.seat) ?? c.until;
      const until = this.calm || c.until <= before ? c.until : before + (c.until - before) * (1 - Math.exp(-dt / 140));
      this.burning.set(c.seat, until);
      const r = (mine ? 0.74 : 0.68) * this.board.pieceSize;
      m.push(Mark.Fuse, x, 0.036, z, r + 0.12, left < 2000 ? ALARM_LATE : ALARM_TIME, 1, Math.min(1, Math.max(0, until - now) / REALTIME.checkMs), r);
      const v = this.rig.seatAngle;
      const up = this.flat > 0.5 ? 0.6 : (at?.height ?? 1.7) + 0.32;
      const away = this.flat > 0.5 ? -0.62 : 0;
      this.sprites.push(Sprite.Digit, x + Math.cos(v) * away, up, z + Math.sin(v) * away, mine ? 0.3 : 0.23, 1, 0.45, 0.3, 1, 0, 0,
        Math.min(9, Math.ceil(left / 1000)));
    }
    if (this.siren) this.siren.style.opacity = own ? '1' : '0';
    this.burning.forEach((_, seat) => { if (!this.checks.some((c) => c.seat === seat && c.until !== null)) this.burning.delete(seat); });
  }

  private readonly pushDanger = (b: BombActor): void => {
    if (b.y > 0.1) return;
    this.at(Mark.Blast, b.cell, DANGER, 0.9, 0.018);
    for (const c of this.board.around[b.cell]!) this.at(Mark.Blast, c, DANGER, 0.7, 0.018);
  };

  /** A closing ring shows where a flying piece will come down. */
  private readonly pushLanding = (a: Actor): void => {
    const f = a.flight;
    if (!f) return;
    const k = Math.min(1, Math.max(0, (this.now() - f.startAt) / Math.max(1, f.arriveAt - f.startAt)));
    const b = this.board;
    this.marks!.push(Mark.Landing, b.x[f.to]!, 0.03, b.z[f.to]!, 1.15, paintOf(a.owner).light, 1, k);
  };

  private drawBombs(view: GameView, time: number): void {
    this.bombMeshes.begin();
    const now = this.now();
    for (const b of this.bombs.values()) {
      const info = view.bombs.find((x) => x.id === b.id);
      const { turns, share } = this.fuse(view, info?.seat ?? 0, info?.turnsLeft ?? 1, now);
      const left = Math.min(this.fuses.get(b.id) ?? 1, share);
      this.fuses.set(b.id, left);
      const x = this.board.x[b.cell]!;
      const z = this.board.z[b.cell]!;
      const beat = this.calm ? 0 : 0.035 * Math.max(0, Math.sin(time * (5 + 9 * (1 - left))));
      this.bombMeshes.push(x, b.y + this.board.height(b.cell), z, b.scale * (1 + beat) * 1.12 * this.board.pieceSize, 0.12 + 0.88 * left, SPARK);
      if (b.scale < 0.5) continue;
      const flick = this.calm ? 1 : 0.8 + 0.3 * Math.sin(time * 41) * Math.sin(time * 27);
      this.sprites.push(Sprite.Spark, SPARK.x, SPARK.y, SPARK.z, 0.42 * flick, 1, 0.82, 0.45, 1, 1, time * 7);
      this.sprites.push(Sprite.Glow, SPARK.x, SPARK.y, SPARK.z, 0.55, 1, 0.42, 0.08, 0.8, 1);
      if (!this.calm && Math.random() < 0.35) {
        this.particles.burst(SPARK.x, SPARK.y, SPARK.z, FUSE_SPARK);
      }
      const v = this.rig.seatAngle;
      this.sprites.push(Sprite.Digit, x + Math.cos(v) * 0.44, 0.2 + b.y, z + Math.sin(v) * 0.44, 0.23, 1, 0.86, 0.55, 1, 0, 0, Math.min(9, turns));
    }
    this.bombMeshes.end();
  }

  /** Turns until the bomb's owner moves again, and which part of its fuse is left. */
  private fuse(view: GameView, seat: Seat, turnsLeft: number, now: number): { turns: number; share: number } {
    FUSE.turns = Math.max(1, turnsLeft);
    FUSE.share = 1;
    if (view.turn === null) return FUSE;
    const n = view.seats.length;
    let alive = 0;
    let steps = 0;
    for (let i = 1; i <= n; i++) {
      const s = (view.turn + i) % n;
      if (!view.seats[s]!.alive) continue;
      alive++;
      if (s === seat) steps = alive;
    }
    if (!steps) return FUSE;
    const total = Math.max(1, alive);
    const gone = view.deadline === null ? 0 : 1 - Math.min(1, Math.max(0, (view.deadline - now) / view.config.turnMs));
    FUSE.turns = steps;
    FUSE.share = Math.max(0, (steps - gone) / total);
    return FUSE;
  }

  /** Out-of-focus lights at the far end of the coffeehouse. */
  private drawRoom(time: number): void {
    const v = this.rig.seatAngle + Math.PI;
    for (let i = 0; i < ROOM_LIGHTS.length; i++) {
      const [turn, y, size, warmth, alpha] = ROOM_LIGHTS[i]!;
      const a = v + turn;
      const breathe = 1 + 0.1 * Math.sin(time * 0.6 + i * 2.1);
      this.sprites.push(Sprite.Bokeh, Math.cos(a) * 34, y, Math.sin(a) * 34, size, 1, 0.1 + warmth * 0.14, 0.008 + warmth * 0.02, alpha * 2.3 * breathe, 1);
    }
  }

  private drawFlashes(dt: number): void {
    let n = 0;
    for (const f of this.flashes) {
      f.age += dt;
      if (f.age >= f.life) continue;
      this.flashes[n++] = f;
      const k = f.age / f.life;
      this.sprites.push(Sprite.Glow, f.x, f.y, f.z, f.size * (0.55 + 0.45 * k), f.color.r, f.color.g, f.color.b, (1 - k) ** 1.6, 1);
    }
    this.flashes.length = n;
  }

  private drawArrows(): void {
    const r = this.ribbons;
    const b = this.board;
    r.begin();
    for (const a of this.arrows) this.arrow(a.from, a.to, a.color, a.alpha, a.k);
    const { moves, alpha } = this.reminder.arrows();
    if (!this.arrows.length) {
      for (const m of moves) if (b.present[m.from] && b.present[m.to]) this.arrow(m.from, m.to, paintOf(m.seat).light, alpha, 1);
    }
    if (!this.arrows.length && this.sel) {
      const mine = paintOf(this.mySeat ?? 0).light;
      for (const p of this.sel.plans) if (b.present[p.from] && b.present[p.to]) this.arrow(p.from, p.to, mine, 0.95, 1);
    }
    r.end();
  }

  private arrow(from: CellId, to: CellId, color: Color, alpha: number, k: number): void {
    const b = this.board;
    const l = Math.hypot(b.x[to]! - b.x[from]!, b.z[to]! - b.z[from]!);
    this.ribbons.push(b.x[from]!, b.z[from]!, b.x[to]!, b.z[to]!, color, alpha, k, (0.35 + l * 0.12) * (1 - this.flat));
  }
}

/** Angle off the view axis, height, size, warmth, brightness. */
const ROOM_LIGHTS: readonly (readonly [number, number, number, number, number])[] = [
  [-0.6, -3.0, 1.5, 0.9, 0.2], [-0.5, 0.6, 1.1, 0.5, 0.16], [-0.41, -4.5, 0.8, 0.2, 0.2], [-0.33, -1.4, 1.7, 0.7, 0.13], [-0.24, -5.2, 0.7, 1, 0.16],
  [-0.17, -2.6, 0.9, 0.4, 0.12], [0.16, -4.6, 1.0, 0.4, 0.13], [0.27, -1.0, 1.4, 0.9, 0.14], [0.36, -4.9, 0.9, 0.1, 0.2],
  [0.45, -2.2, 1.8, 0.6, 0.15], [0.56, 0.4, 1.0, 0.8, 0.16], [0.63, -4.0, 1.3, 0.3, 0.18],
];

const RO = new Vector3();
const RD = new Vector3();
const SPARK = new Vector3();
const FUSE = { turns: 1, share: 1 };
const FUSE_SPARK = {
  kind: Sprite.Glow, count: 1, color: new Color('#FFE2A0'), to: DANGER, life: 0.45, size: 0.045, grow: -0.4, speed: 0.9, up: 1.1, gravity: 3, drag: 1,
  glow: 1, spread: 0.02,
};

const sameBoard = (a: GameView, b: GameView) =>
  a.board.kind === b.board.kind && a.board.size === b.board.size && a.config.mode === b.config.mode && a.seats.length === b.seats.length
  && a.seats.every((s, i) => s.angle === b.seats[i]!.angle);
