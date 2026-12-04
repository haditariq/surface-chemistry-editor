import { describe, it, expect } from 'vitest';
import { DEFAULT_ZOOM, fitView, initialView } from '../../src/canvas/useViewport';
import type { Doc } from '../../src/model/types';

const shape = (x: number, w = 2) => ({ id: `t${x}`, templateId: 95, x, y: 0, w, h: 1 });
const doc = (...templates: Doc['templates']): Doc => ({ templates, bonds: [], labels: [] });

describe('the view', () => {
  it('opens at 100%', () => {
    expect(DEFAULT_ZOOM).toBe(1);
    expect(initialView.zoom).toBe(1);
  });

  it('fits an empty drawing at 100%, with the origin in the middle', () => {
    expect(fitView(doc(), [1000, 600])).toEqual({ zoom: 1, pan: [500, 300] });
  });

  it('does not enlarge a small drawing beyond 100%, and centres it', () => {
    const view = fitView(doc(shape(10)), [1000, 600]);
    expect(view.zoom).toBe(1);
    // 1 unit is 40 px, so x = 10 is 400 px from the origin.
    expect(view.pan[0]).toBeCloseTo(500 - 400);
    expect(view.pan[1]).toBeCloseTo(300);
  });

  it('still shrinks a large drawing until all of it is visible', () => {
    const view = fitView(doc(shape(0), shape(60)), [1000, 600]);
    expect(view.zoom).toBeLessThan(1);
    const scale = 40 * view.zoom;
    expect(view.pan[0] - scale).toBeGreaterThanOrEqual(0);
    expect(view.pan[0] + 61 * scale).toBeLessThanOrEqual(1000);
  });
});
