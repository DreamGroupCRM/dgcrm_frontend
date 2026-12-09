// Amount fields show Indian-style commas while you type (1,00,000). Each
// keystroke re-formats the value, and when React writes the re-formatted
// text back into the box the browser moves the cursor to the END — so
// changing a digit in the middle (1,0|0,000 → type 5) used to throw the
// cursor to the right and the next digit landed in the wrong place.
//
// One listener for the whole app, so every amount / number box keeps its
// cursor without per-page code:
//   - on each edit it remembers how many digits were left of the cursor;
//   - if the box's text then changes ONLY by the commas the formatter
//     added or removed, the cursor is put back after that same digit.
//   - Backspace right after a comma (or Delete right before one) skips the
//     comma and removes the digit next to it, instead of doing nothing.
// Boxes whose text is not changed by a formatter are never touched.

const strip = (s: string) => s.replace(/,/g, '');
const isTextBox = (el: EventTarget | null): el is HTMLInputElement =>
  el instanceof HTMLInputElement && ['text', 'tel', 'search', ''].includes(el.type);

/** Position in `value` just after its `count`-th non-comma character. */
export function caretAfterChars(value: string, count: number): number {
  if (count <= 0) {
    let i = 0;
    while (i < value.length && value[i] === ',') i++;
    return i;
  }
  let seen = 0;
  for (let i = 0; i < value.length; i++) {
    if (value[i] !== ',') seen++;
    if (seen === count) return i + 1;
  }
  return value.length;
}

export function installKeepNumericCaret(): void {
  if (typeof window === 'undefined') return;

  document.addEventListener('keydown', (e) => {
    const el = e.target;
    if (!isTextBox(el) || (e.key !== 'Backspace' && e.key !== 'Delete')) return;
    const { selectionStart: s, selectionEnd: end, value } = el;
    if (s == null || s !== end) return;
    if (e.key === 'Backspace' && s > 1 && value[s - 1] === ',' && /\d/.test(value[s - 2])) el.setSelectionRange(s - 1, s - 1);
    if (e.key === 'Delete' && value[s] === ',' && /\d/.test(value[s + 1] || '')) el.setSelectionRange(s + 1, s + 1);
  }, true);

  // Digits left of the cursor at the user's last edit, per box.
  const pending = new WeakMap<HTMLInputElement, { typed: string; chars: number }>();
  const restore = (el: HTMLInputElement) => {
    const p = pending.get(el);
    if (!p || document.activeElement !== el) return;
    const now = el.value;
    if (now === p.typed || strip(now) !== strip(p.typed)) return;
    const pos = caretAfterChars(now, p.chars);
    if (el.selectionStart !== pos) el.setSelectionRange(pos, pos);
  };

  document.addEventListener('input', (e) => {
    const el = e.target;
    if (!isTextBox(el) || document.activeElement !== el) return;
    const typed = el.value;
    const caret = el.selectionStart;
    if (caret == null || !/\d/.test(typed)) { pending.delete(el); return; }
    pending.set(el, { typed, chars: strip(typed.slice(0, caret)).length });
    // Fallback for a page that writes the value some other way.
    requestAnimationFrame(() => restore(el));
  }, true);

  // React writes the re-formatted text through the input's `value` setter
  // (and reads that setter when the box first renders, so this must run
  // before the app renders). Put the cursor back in the same moment, so
  // even fast typing never lands a digit in the wrong place.
  const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  if (desc?.set && desc.get && desc.configurable) {
    const { get, set } = desc;
    Object.defineProperty(HTMLInputElement.prototype, 'value', {
      configurable: true,
      enumerable: desc.enumerable,
      get() { return get.call(this); },
      set(v: string) {
        set.call(this, v);
        if (pending.has(this)) restore(this);
      },
    });
  }
}
