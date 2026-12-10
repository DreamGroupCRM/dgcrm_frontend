// List pages remember which page (and how many rows per page) you were on.
//
// Opening a record (View / Edit) leaves the list page, so its state used to
// start again at page 1 when you came back with "Go Back" or after Save /
// Update. These hooks keep the value per list screen (keyed by the page's
// address, so Admin and Employee lists don't share it) in sessionStorage —
// it lasts for the browser tab and is never sent anywhere.
import { Dispatch, SetStateAction, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';

const storageKey = (path: string, name: string) => `dgcrm.list:${path}:${name}`;

function read(key: string, initial: number): number {
  try {
    const v = Number(window.sessionStorage.getItem(key));
    return Number.isFinite(v) && v >= 1 ? v : initial;
  } catch {
    return initial;
  }
}

/** A number (page / rows per page) kept for this list screen across View / Edit. */
export function useListPageState(name: string, initial: number): [number, Dispatch<SetStateAction<number>>] {
  const { pathname } = useLocation();
  const keyRef = useRef(storageKey(pathname, name));
  const [value, setValue] = useState<number>(() => read(keyRef.current, initial));
  useEffect(() => {
    try { window.sessionStorage.setItem(keyRef.current, String(value)); } catch { /* storage blocked: keep in memory */ }
  }, [value]);
  return [value, setValue];
}

/**
 * Runs `fn` when one of `deps` CHANGES — not on the first render. Used to go
 * back to page 1 when the user changes a search / filter, without throwing
 * away the remembered page every time the list screen opens or reloads.
 */
export function useOnChange(fn: () => void, deps: unknown[]): void {
  // Compared with the values seen at the last run (not a "first render"
  // flag), so React StrictMode's double effect in development is a no-op.
  const prev = useRef<unknown[]>(deps);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  useEffect(() => {
    const changed = deps.length !== prev.current.length || deps.some((d, i) => !Object.is(d, prev.current[i]));
    if (!changed) return;
    prev.current = deps;
    fnRef.current();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
