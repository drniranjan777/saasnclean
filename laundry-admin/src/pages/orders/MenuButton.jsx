import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { HiOutlineChevronDown, HiOutlineDotsHorizontal } from 'react-icons/hi';

/**
 * A button with a drop-down list of actions (the cards' and list rows' "More").
 * items: [{ key, label, menuLabel?, icon?, onClick? | to? | href?, danger? }] — a divider is { key, divider: true }.
 * The list is placed on the screen itself (fixed), so a scrolling table or card never cuts it off; it opens upwards
 * when there's more room above, and closes on a pick, a click outside, Escape, or when the page scrolls.
 */
export default function MenuButton({ items, label = 'More', iconOnly = false, className = '', align = 'right' }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState(null); // where the list sits on the screen
  const placedAt = useRef(null); // where the button was when the list was placed
  const boxRef = useRef(null);
  const listRef = useRef(null);
  const buttonRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => {
      if (e.key === 'Escape') { setOpen(false); buttonRef.current?.focus(); }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const links = [...(listRef.current?.querySelectorAll('[role="menuitem"]') || [])];
        if (!links.length) return;
        const at = links.indexOf(document.activeElement);
        const next = e.key === 'ArrowDown' ? (at + 1) % links.length : (at <= 0 ? links.length - 1 : at - 1);
        links[next].focus();
      }
    };
    // The list stays where it was put: close it when anything else scrolls or the window resizes
    const onScroll = (e) => { if (!listRef.current?.contains(e.target)) setOpen(false); };
    const onResize = () => setOpen(false);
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

  // Place the list under the button, or above it when there's more room there; keep it on the screen
  useLayoutEffect(() => {
    if (!open) { setPos(null); return; }
    if (!listRef.current || !buttonRef.current) return;
    const r = buttonRef.current.getBoundingClientRect();
    const h = listRef.current.scrollHeight;
    const w = listRef.current.offsetWidth;
    const below = window.innerHeight - r.bottom - 8;
    const above = r.top - 8;
    const up = below < h + 4 && above > below;
    const room = Math.max(120, (up ? above : below) - 4);
    const x = align === 'right' ? r.right - w : r.left;
    placedAt.current = { top: r.top, left: r.left };
    setPos({
      left: Math.max(8, Math.min(x, window.innerWidth - w - 8)),
      top: up ? Math.max(8, r.top - 4 - Math.min(h, room)) : r.bottom + 4,
      maxHeight: room,
    });
  }, [open, align]);

  // The page changed under an open list (a refresh added or removed an order): close it rather than leave it
  // floating next to another order
  useLayoutEffect(() => {
    if (!open || !buttonRef.current || !placedAt.current) return;
    const r = buttonRef.current.getBoundingClientRect();
    if (Math.abs(r.top - placedAt.current.top) > 1 || Math.abs(r.left - placedAt.current.left) > 1) setOpen(false);
  });

  const actions = items.filter(Boolean);
  if (!actions.some(i => !i.divider)) return null;
  const close = () => setOpen(false);
  const rowClass = (i) => `w-full flex items-center gap-2.5 px-3 py-2 text-sm text-left focus:outline-none ${i.danger ? 'text-red-600 hover:bg-red-50 focus:bg-red-50' : 'text-gray-700 hover:bg-gray-50 focus:bg-gray-50'}`;

  return (
    <div ref={boxRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen(o => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={iconOnly ? `${label} actions` : undefined}
        title={iconOnly ? `${label} actions` : undefined}
        className={`flex items-center justify-center gap-1 ${iconOnly ? 'w-10 h-full min-h-[2.375rem]' : 'px-3 py-2'} rounded-lg border text-sm font-medium text-gray-700 bg-white hover:bg-gray-50 ${className}`}
      >
        {iconOnly
          ? <HiOutlineDotsHorizontal className="w-5 h-5" />
          : <>{label}<HiOutlineChevronDown className={`w-4 h-4 transition-transform ${open ? 'rotate-180' : ''}`} /></>}
      </button>
      {open && (
        <div
          ref={listRef}
          role="menu"
          style={pos || { top: 0, left: 0, visibility: 'hidden' }}
          className="fixed z-50 w-56 overflow-y-auto overscroll-contain bg-white rounded-xl shadow-lg border py-1"
        >
          {actions.map((i) => {
            if (i.divider) return <div key={i.key} className="my-1 border-t" role="separator" />;
            const body = <>{i.icon && <i.icon className="w-4 h-4 flex-shrink-0 opacity-70" />}<span className="flex-1">{i.menuLabel || i.label}</span></>;
            if (i.to) return <Link key={i.key} to={i.to} role="menuitem" onClick={close} className={rowClass(i)}>{body}</Link>;
            if (i.href) return <a key={i.key} href={i.href} target={i.href.startsWith('http') ? '_blank' : undefined} rel="noopener noreferrer" role="menuitem" onClick={close} className={rowClass(i)}>{body}</a>;
            return <button key={i.key} type="button" role="menuitem" onClick={() => { close(); i.onClick?.(); }} className={rowClass(i)}>{body}</button>;
          })}
        </div>
      )}
    </div>
  );
}
