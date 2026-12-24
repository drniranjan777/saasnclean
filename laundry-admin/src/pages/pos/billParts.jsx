// Small pieces shared by the bill side of the counter billing page.
import { PAYMENT_METHODS } from './billMath';
import { hasUpi } from '../../i18n';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { CancelButton, Dialog } from '../../components/OrderWorkflow';

export const FOCUS = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50';
export const INPUT = 'border border-[#C9D4E2] rounded-lg bg-white text-secondary placeholder:text-slate-500 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/30';

// Kept with the garment and printed on its tag, so always saved in English; shown with tServer(name)
export const GARMENT_COLORS = [
  { name: /* i18n-ignore */ 'White', swatch: '#ffffff' },
  { name: /* i18n-ignore */ 'Black', swatch: '#111827' },
  { name: /* i18n-ignore */ 'Blue', swatch: '#2563eb' },
  { name: /* i18n-ignore */ 'Red', swatch: '#dc2626' },
  { name: /* i18n-ignore */ 'Green', swatch: '#16a34a' },
  { name: /* i18n-ignore */ 'Yellow', swatch: '#facc15' },
  { name: /* i18n-ignore */ 'Pink', swatch: '#f472b6' },
  { name: /* i18n-ignore */ 'Gray', swatch: '#9ca3af' },
  { name: /* i18n-ignore */ 'Brown', swatch: '#92400e' },
  { name: /* i18n-ignore */ 'Navy', swatch: '#1e3a8a' },
  { name: /* i18n-ignore */ 'Beige', swatch: '#e7d7b8' },
  { name: /* i18n-ignore */ 'Multi', swatch: 'conic-gradient(#ef4444, #facc15, #22c55e, #3b82f6, #a855f7, #ef4444)' },
];
export const SIZES = ['S', 'M', 'L', 'XL', 'XXL'];

/** A key on the keyboard */
export function Kbd({ children, dark = false, className = '' }) {
  const tone = dark ? 'border-white/60 text-white' : 'border-slate-300 bg-white text-slate-600';
  return <kbd className={`inline-flex items-center justify-center min-w-[1.5rem] px-1.5 py-1 rounded-md border font-sans text-xs font-semibold leading-none ${tone} ${className}`}>{children}</kbd>;
}

export { countOf } from '../../i18n';

/** The ways to pay this store's counter offers */
export const METHODS = PAYMENT_METHODS.filter(m => hasUpi || m.value !== 'upi');

/** A question before something that can't be undone */
export function ConfirmDialog({ title, children, confirmLabel, danger = true, onConfirm, onClose }) {
  return (
    <Dialog
      title={title}
      onClose={onClose}
      footer={(
        <>
          <CancelButton onClick={onClose} />
          <button
            type="button"
            autoFocus
            onClick={() => { onClose(); onConfirm(); }}
            className={`px-4 py-2 rounded-lg text-sm font-semibold text-white ${danger ? 'bg-red-600 hover:bg-red-700' : 'bg-primary hover:bg-primary-dark'} ${FOCUS} focus-visible:ring-offset-2`}
          >
            {confirmLabel}
          </button>
        </>
      )}
    >
      <div className="text-sm text-slate-700 space-y-2">{children}</div>
    </Dialog>
  );
}

/**
 * Places a small panel (menu, date picker) beside its button, on the screen itself (fixed), so the scrolling bill
 * never cuts it off: under the button, or above it when there is more room there. It closes on a click outside,
 * Escape (focus goes back to the button), a scroll behind it or a resize. Put data-pos-float on the panel: the page
 * then leaves the plain keys to it. placed: it is visible, so something in it can take the focus.
 */
export function useFloating(open, onClose) {
  const buttonRef = useRef(null);
  const panelRef = useRef(null);
  const [pos, setPos] = useState(null);
  const close = useRef(onClose);
  close.current = onClose;

  useLayoutEffect(() => {
    if (!open) { setPos(null); return undefined; }
    const place = () => {
      const panel = panelRef.current;
      const button = buttonRef.current;
      if (!panel || !button) return;
      const r = button.getBoundingClientRect();
      const w = panel.offsetWidth;
      const h = panel.scrollHeight;
      const below = window.innerHeight - r.bottom - 12;
      const above = r.top - 12;
      const up = below < h && above > below;
      const room = Math.max(140, up ? above : below);
      setPos({
        left: Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8)),
        top: up ? Math.max(8, r.top - 4 - Math.min(h, room)) : r.bottom + 4,
        maxHeight: room,
      });
    };
    place();
    // What is inside may change size (the menu's list of services, the date picker's warning)
    const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place);
    if (panelRef.current) watch?.observe(panelRef.current);
    return () => watch?.disconnect();
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const inside = (el) => panelRef.current?.contains(el) || buttonRef.current?.contains(el);
    const onDown = (e) => { if (!inside(e.target)) close.current(); };
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      close.current();
      buttonRef.current?.focus();
    };
    const onScroll = (e) => { if (!panelRef.current?.contains(e.target)) close.current(); };
    const onResize = () => close.current();
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
  }, [open]);

  return { buttonRef, panelRef, placed: Boolean(pos), style: pos || { top: 0, left: 0, visibility: 'hidden' } };
}
