import { describe, expect, it } from 'vitest';
import { spaceBelongsToControl } from '../../src/ui/focus';

const el = (tagName: string, isContentEditable = false) => ({ tagName, isContentEditable }) as unknown as EventTarget;

describe('spaceBelongsToControl', () => {
  it.each(['BUTTON', 'INPUT', 'SELECT', 'TEXTAREA'])('%s keeps its own Space', (t) => {
    expect(spaceBelongsToControl(el(t))).toBe(true);
  });
  it('contenteditable keeps Space', () => expect(spaceBelongsToControl(el('DIV', true))).toBe(true));
  it('svg / body do not', () => {
    expect(spaceBelongsToControl(el('svg'))).toBe(false);
    expect(spaceBelongsToControl(el('BODY'))).toBe(false);
    expect(spaceBelongsToControl(null)).toBe(false);
  });
});
