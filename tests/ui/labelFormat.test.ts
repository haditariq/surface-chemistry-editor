import { describe, expect, it } from 'vitest';
import { clampShift, FORMAT_BUTTONS, formatState, toggledValue, toolbarPlacement } from '../../src/ui/labelFormat';

describe('formatState', () => {
  it('nothing active for an empty Quill format', () => {
    expect(formatState({})).toEqual({ bold: false, italic: false, underline: false, sub: false, super: false });
  });
  it('reads bold/italic/underline and the script value', () => {
    expect(formatState({ bold: true, underline: true, script: 'sub' })).toEqual({ bold: true, italic: false, underline: true, sub: true, super: false });
    expect(formatState({ italic: true, script: 'super' })).toMatchObject({ italic: true, sub: false, super: true });
  });
  it('a mixed selection (Quill reports an array) counts as not active', () => {
    expect(formatState({ script: ['sub', 'super'] as unknown as string })).toMatchObject({ sub: false, super: false });
  });
});

describe('toggledValue', () => {
  it('turns a format on when off, off when already on', () => {
    expect(toggledValue({}, 'bold', true)).toBe(true);
    expect(toggledValue({ bold: true }, 'bold', true)).toBe(false);
  });
  it('switching script from sub to super sets super', () => {
    expect(toggledValue({ script: 'sub' }, 'script', 'super')).toBe('super');
    expect(toggledValue({ script: 'sub' }, 'script', 'sub')).toBe(false);
  });
});

describe('toolbarPlacement', () => {
  it('above the label when it fits', () => expect(toolbarPlacement({ labelTop: 120, labelBottom: 140, toolbarHeight: 42, gap: 10, top: 0, bottom: 600 })).toBe('above'));
  it('flips below when it would leave the top of the canvas', () => expect(toolbarPlacement({ labelTop: 30, labelBottom: 50, toolbarHeight: 42, gap: 10, top: 0, bottom: 600 })).toBe('below'));
  it('stays above when below would not fit either', () => expect(toolbarPlacement({ labelTop: 30, labelBottom: 580, toolbarHeight: 42, gap: 10, top: 0, bottom: 600 })).toBe('above'));
});

describe('FORMAT_BUTTONS', () => {
  it('groups B I U | x₂ x² | clear with icons and shortcut tooltips', () => {
    expect(FORMAT_BUTTONS.map((g) => g.map((b) => b.icon))).toEqual([
      ['fa-bold', 'fa-italic', 'fa-underline'], ['fa-subscript', 'fa-superscript'], ['fa-eraser'],
    ]);
    expect(FORMAT_BUTTONS.flat().map((b) => b.title)).toEqual([
      'Bold (Ctrl+B)', 'Italic (Ctrl+I)', 'Underline (Ctrl+U)', 'Subscript (Ctrl+,)', 'Superscript (Ctrl+.)', 'Clear formatting',
    ]);
  });
});

describe('clampShift', () => {
  const bounds = { left: 0, top: 0, right: 800, bottom: 600 };
  it('no shift when the editor is inside the canvas', () => {
    expect(clampShift({ left: 100, top: 100, right: 300, bottom: 180 }, bounds)).toEqual([0, 0]);
  });
  it('pushes down an editor that starts above the canvas top', () => {
    expect(clampShift({ left: 100, top: -30, right: 300, bottom: 50 }, bounds)).toEqual([0, 30]);
  });
  it('pushes up an editor that runs past the bottom', () => {
    expect(clampShift({ left: 100, top: 560, right: 300, bottom: 640 }, bounds)).toEqual([0, -40]);
  });
  it('pulls left an editor running past the right edge, and right one past the left edge', () => {
    expect(clampShift({ left: 700, top: 100, right: 900, bottom: 180 }, bounds)).toEqual([-100, 0]);
    expect(clampShift({ left: -20, top: 100, right: 180, bottom: 180 }, bounds)).toEqual([20, 0]);
  });
  it('an editor taller or wider than the canvas aligns to the top-left edge', () => {
    expect(clampShift({ left: -50, top: -50, right: 1000, bottom: 700 }, bounds)).toEqual([50, 50]);
  });
});
