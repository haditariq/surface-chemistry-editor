import { describe, it, expect } from 'vitest';
import { keyToToolChange } from '../../src/ui/Toolbar';
import type { Tool } from '../../src/ui/editorState';

const bond = (bondType: any): Tool => ({ kind: 'bond', bondType });

describe('keyToToolChange', () => {
  it('1 cycles the four single types', () => {
    let t: Tool = { kind: 'select' };
    const seen: string[] = [];
    for (let i = 0; i < 5; i++) {
      const n = keyToToolChange('1', t) as Tool;
      seen.push((n as { bondType: string }).bondType);
      t = n;
    }
    expect(seen).toEqual(['single', 'singleUp', 'singleDown', 'singleUpDown', 'single']);
  });
  it('1 starts at single from an unrelated bond', () => {
    expect(keyToToolChange('1', bond('triple'))).toEqual(bond('single'));
  });
  it('2 toggles double and doubleCisTrans', () => {
    expect(keyToToolChange('2', bond('single'))).toEqual(bond('double'));
    expect(keyToToolChange('2', bond('double'))).toEqual(bond('doubleCisTrans'));
    expect(keyToToolChange('2', bond('doubleCisTrans'))).toEqual(bond('double'));
  });
  it('0 -> any, 3 -> triple, 4 -> aromatic', () => {
    expect(keyToToolChange('0', { kind: 'select' })).toEqual(bond('any'));
    expect(keyToToolChange('3', { kind: 'select' })).toEqual(bond('triple'));
    expect(keyToToolChange('4', { kind: 'select' })).toEqual(bond('aromatic'));
  });
  it('b picks the bond tool: single from select, the current type if already bonding, the last used one otherwise', () => {
    expect(keyToToolChange('b', { kind: 'select' })).toEqual(bond('single'));
    expect(keyToToolChange('B', bond('triple'))).toEqual(bond('triple'));
    expect(keyToToolChange('b', { kind: 'text' }, 'aromatic')).toEqual(bond('aromatic'));
  });
  it('t picks the text tool', () => {
    expect(keyToToolChange('t', { kind: 'select' })).toEqual({ kind: 'text' });
    expect(keyToToolChange('T', bond('single'))).toEqual({ kind: 'text' });
  });
  it('other keys -> null', () => {
    expect(keyToToolChange('x', { kind: 'select' })).toBeNull();
  });
});
