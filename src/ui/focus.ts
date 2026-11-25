/** True when the focused element handles Space itself (a button press, typing), so pan mode must not take it. */
export function spaceBelongsToControl(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el || !el.tagName) return false;
  return ['BUTTON', 'INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName) || !!el.isContentEditable;
}
