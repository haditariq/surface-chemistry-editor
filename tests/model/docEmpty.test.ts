import { describe, expect, it } from 'vitest';
import { isDocEmpty } from '../../src/model/types';
import { mixedDoc } from './mixedDoc';

describe('isDocEmpty', () => {
  it('is true only with no shapes and no molecules', () => {
    expect(isDocEmpty({ templates: [], bonds: [], labels: [] })).toBe(true);
    expect(isDocEmpty({ templates: [], bonds: [], labels: [], molecules: [] })).toBe(true);
    const d = mixedDoc();
    expect(isDocEmpty(d)).toBe(false);
    expect(isDocEmpty({ ...d, templates: [], bonds: [], labels: [] })).toBe(false); // a molecule-only drawing
  });
});
