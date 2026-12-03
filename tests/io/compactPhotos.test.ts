import { describe, it, expect } from 'vitest';
import { compactPhotos } from '../../src/io/compactPhotos';

const svg = (photo: string) => `<svg xmlns="http://www.w3.org/2000/svg"><g><image xlink:href="data:image/png;base64,${photo}" width="9"/></g></svg>`;

describe('compactPhotos', () => {
  it('replaces every embedded photo with the smaller one', async () => {
    const two = svg('AAAA') + svg('BBBB');
    const out = await compactPhotos(two, async (b64) => `small-${b64}`);
    expect(out).toBe(svg('small-AAAA') + svg('small-BBBB'));
  });
  it('reads photos split by line breaks written as entities', async () => {
    const seen: string[] = [];
    await compactPhotos(svg('AA&#10;AA&#13;\nBB'), async (b64) => { seen.push(b64); return 'x'; });
    expect(seen).toEqual(['AAAABB']);
  });
  it('keeps a photo that is already small or cannot be read', async () => {
    const one = svg('AAAA');
    expect(await compactPhotos(one, async () => null)).toBe(one);
    expect(await compactPhotos(one, async () => { throw new Error('broken'); })).toBe(one);
  });
  it('leaves a picture without photos unchanged and does not call resize', async () => {
    const plain = '<svg><rect/></svg>';
    let calls = 0;
    expect(await compactPhotos(plain, async () => { calls += 1; return 'x'; })).toBe(plain);
    expect(calls).toBe(0);
  });
});
