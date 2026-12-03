import { describe, it, expect } from 'vitest';
import { bondTypeFromV2000, bondTypeFromV3000 } from '../../src/model/bondTypes';

describe('bondTypes code mapping', () => {
  it('maps V2000 9 and 10 to dative and hydrogen', () => {
    expect(bondTypeFromV2000(9, 0)).toBe('dative');
    expect(bondTypeFromV2000(10, 0)).toBe('hydrogen');
    expect(bondTypeFromV2000(42, 0)).toBeNull();
  });
  it('returns null for unknown codes', () => {
    expect(bondTypeFromV2000(9, 1)).toBeNull();
    expect(bondTypeFromV3000(99, 7)).toBeNull();
    expect(bondTypeFromV3000(9, 0)).toBe('dative');
  });
});
