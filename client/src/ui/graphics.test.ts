import { beforeAll, describe, expect, it, vi } from 'vitest';

let judge: typeof import('./graphics')['judge'];
let wayOut: typeof import('./graphics')['wayOut'];
beforeAll(async () => {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined });
  ({ judge, wayOut } = await import('./graphics'));
});

describe('graphics', () => {
  it.each([
    'ANGLE (NVIDIA, NVIDIA GeForce GTX 1660 Ti (0x00002182) Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)', 'Apple GPU', 'Adreno (TM) 740',
  ])('takes %s for a graphics card', (name) => expect(judge(() => name)).toBe('card'));
  it.each([
    'ANGLE (Microsoft, Microsoft Basic Render Driver (0x0000008C) Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)', 'llvmpipe (LLVM 17.0.6, 256 bits)', 'ANGLE (WARP)',
  ])('takes %s for software, even when the browser does not warn', (name) => expect(judge(() => name)).toBe('software'));
  it('believes a browser that warns, and knows when there is nothing at all', () => {
    expect(judge((strict) => (strict ? null : 'Some Renderer'))).toBe('software');
    expect(judge(() => null)).toBe('none');
  });
  it('names the settings page of the browser at hand', () => {
    const chrome = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
    expect(wayOut(chrome)).toContain('chrome://settings/system');
    expect(wayOut(`${chrome} Edg/140.0.0.0`)).toContain('edge://settings/system');
    expect(wayOut(`${chrome} OPR/120.0.0.0`)).toContain('opera://settings/system');
    expect(wayOut('Mozilla/5.0 (Windows NT 10.0; rv:140.0) Gecko/20100101 Firefox/140.0')).toContain('Performans');
  });
});
