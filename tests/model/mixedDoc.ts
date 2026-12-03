import type { Doc } from '../../src/model/types';

/** One shape t1 at (0,0) 1x1, one molecule m1 {a1 C (3,0), a2 O (4,0), bond a1-a2}, and a shape–atom bond b1. */
export function mixedDoc(): Doc {
  return {
    templates: [{ id: 't1', templateId: 2, x: 0, y: 0, w: 1, h: 1 }],
    bonds: [{ id: 'b1', type: 'single', from: { node: 't1', anchor: [0, 0] }, to: { node: 'a1', anchor: [0, 0] } }],
    labels: [],
    molecules: [{
      id: 'm1',
      atoms: [
        { id: 'a1', symbol: 'C', x: 3, y: 0, z: 0, charge: 0, src: 1, tail: '' },
        { id: 'a2', symbol: 'O', x: 4, y: 0, z: 0, charge: 0, src: 2, tail: '' },
      ],
      bonds: [{ id: 'mb1', a: 'a1', b: 'a2', code: 1, stereo: 0, src: 1, tail: '' }],
      props: [],
    }],
  };
}
