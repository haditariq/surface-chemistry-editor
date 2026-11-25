/** Pure helpers for the label editor's formatting toolbar (Quill formats in, button state out). */

export type FormatName = 'bold' | 'italic' | 'underline' | 'script';
export interface FormatState { bold: boolean; italic: boolean; underline: boolean; sub: boolean; super: boolean }

/** Active state per button from Quill's getFormat(); a mixed selection (array value) counts as not active. */
export function formatState(f: Record<string, unknown>): FormatState {
  return {
    bold: f.bold === true,
    italic: f.italic === true,
    underline: f.underline === true,
    sub: f.script === 'sub',
    super: f.script === 'super',
  };
}

/** Value to pass to quill.format(name, …): the format turns off when it is already exactly on. */
export function toggledValue(current: Record<string, unknown>, name: FormatName, value: string | boolean): string | boolean {
  return current[name] === value ? false : value;
}

/** The toolbar sits above the label unless that leaves the canvas top and there is room below. */
export function toolbarPlacement(o: { labelTop: number; labelBottom: number; toolbarHeight: number; gap: number; top: number; bottom: number }): 'above' | 'below' {
  const fitsAbove = o.labelTop - o.gap - o.toolbarHeight >= o.top;
  const fitsBelow = o.labelBottom + o.gap + o.toolbarHeight <= o.bottom;
  return !fitsAbove && fitsBelow ? 'below' : 'above';
}

export interface FormatButton {
  /** key into FormatState for the active highlight; null for Clear */
  state: keyof FormatState | null;
  name: FormatName | null;
  value: string | boolean;
  icon: string;
  title: string;
  label: string;
}

/** Groups: B I U | x₂ x² | clear. */
export const FORMAT_BUTTONS: FormatButton[][] = [
  [
    { state: 'bold', name: 'bold', value: true, icon: 'fa-bold', label: 'Bold', title: 'Bold (Ctrl+B)' },
    { state: 'italic', name: 'italic', value: true, icon: 'fa-italic', label: 'Italic', title: 'Italic (Ctrl+I)' },
    { state: 'underline', name: 'underline', value: true, icon: 'fa-underline', label: 'Underline', title: 'Underline (Ctrl+U)' },
  ],
  [
    { state: 'sub', name: 'script', value: 'sub', icon: 'fa-subscript', label: 'Subscript', title: 'Subscript (Ctrl+,)' },
    { state: 'super', name: 'script', value: 'super', icon: 'fa-superscript', label: 'Superscript', title: 'Superscript (Ctrl+.)' },
  ],
  [
    { state: null, name: null, value: false, icon: 'fa-eraser', label: 'Clear formatting', title: 'Clear formatting' },
  ],
];

export interface Box { left: number; top: number; right: number; bottom: number }

/** One-axis shift that keeps [lo, hi] inside [min, max]; when it cannot fit, it aligns to min. */
function shift1(lo: number, hi: number, min: number, max: number): number {
  if (lo < min) return min - lo;
  if (hi > max) return Math.max(max - hi, min - lo);
  return 0;
}

/** [dx, dy] that moves the editor's box (field, toolbar and hint together) inside the canvas bounds. */
export function clampShift(box: Box, bounds: Box): [number, number] {
  return [shift1(box.left, box.right, bounds.left, bounds.right), shift1(box.top, box.bottom, bounds.top, bounds.bottom)];
}
