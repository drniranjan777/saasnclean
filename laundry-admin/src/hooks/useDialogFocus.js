import { useCallback, useEffect, useRef } from 'react';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Keyboard focus for a modal dialog (role="dialog"): focus moves into it when it opens (unless a field inside took it
 * with autoFocus), Tab and Shift+Tab stay inside it while it is open, and focus goes back to what opened it when it
 * closes (if that is still on the page). active = false while another dialog is open on top of this one; when it
 * becomes true again and the focus is not inside, the dialog takes it back.
 * Put the returned ref and onKeyDown on the dialog element, with tabIndex={-1}.
 */
export function useDialogFocus(active = true) {
  const ref = useRef(null);
  // Read while rendering, before an autoFocus field inside the dialog takes the focus
  const opener = useRef(null);
  if (opener.current === null) opener.current = (typeof document !== 'undefined' && document.activeElement) || false;

  useEffect(() => {
    if (!active) return;
    const node = ref.current;
    if (node && !node.contains(document.activeElement)) node.focus({ preventScroll: true });
  }, [active]);

  useEffect(() => () => {
    const back = opener.current;
    const lost = !document.activeElement || document.activeElement === document.body;
    // Only when the focus went with the dialog (not when it has moved on, e.g. to a dialog opened on top)
    if (lost && back && back !== document.body && back.isConnected && typeof back.focus === 'function') back.focus({ preventScroll: true });
  }, []);

  const onKeyDown = useCallback((e) => {
    const node = ref.current;
    if (e.key !== 'Tab' || !node) return;
    // A dialog inside this one handles its own Tab
    if (e.target instanceof Element && e.target.closest('[role="dialog"]') !== node) return;
    const items = Array.from(node.querySelectorAll(FOCUSABLE)).filter(el => el.getClientRects().length > 0);
    if (!items.length) { e.preventDefault(); node.focus(); return; }
    const first = items[0];
    const last = items[items.length - 1];
    const at = document.activeElement;
    if (e.shiftKey && (at === first || at === node || !node.contains(at))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (at === last || !node.contains(at))) { e.preventDefault(); first.focus(); }
  }, []);

  return { ref, onKeyDown };
}
