import { useId } from 'react';

/**
 * Service illustrations for the order cards: small, self-drawn SVGs in a soft 3D look (gradients, a floor shadow).
 * No image files, so they load with the page and stay sharp at any size.
 *
 *   laundry      stack of colourful folded shirts
 *   dry_cleaning navy blazer on a hanger
 *   ironing      teal steam iron on folded purple cloth
 *   wash_fold    teal basket with folded clothes (also bulk pickups)
 *   mixed        a folded stack and a blazer together (several services on one order)
 */

// A service's code picks its picture; other services go by their name or icon key (ServicesPage free text)
const CODE_ART = {
  LAUNDRY: 'laundry', WASH: 'laundry', WASH_IRON: 'laundry',
  DRY_CLEAN: 'dry_cleaning', DRY_CLEANING: 'dry_cleaning',
  IRON: 'ironing', IRONING: 'ironing', STEAM_IRON: 'ironing', PRESS: 'ironing',
  WASH_FOLD: 'wash_fold', FOLD: 'wash_fold',
};
// Checked in this order: "Wash & Fold" is a basket and "Wash & Iron" a stack of shirts (as in the design), so the
// fold and wash words win over iron
const TEXT_ART = [
  [/dry[\s_-]?clean/i, 'dry_cleaning'],
  [/fold|basket/i, 'wash_fold'],
  [/wash|laundry/i, 'laundry'],
  [/iron|press|steam/i, 'ironing'],
];
const byText = (text) => TEXT_ART.find(([re]) => re.test(text || ''))?.[1] || '';

/** Which picture an order gets, from its services (id, name, code, icon) and booking type */
export function serviceArtKey({ services, bookingType } = {}) {
  const list = Array.isArray(services) ? services.filter(Boolean) : [];
  if (list.length > 1) {
    // Several lines of one kind (e.g. two laundry services) still get that kind's picture
    const keys = new Set(list.map(s => serviceArtKey({ services: [s] })));
    return keys.size === 1 ? [...keys][0] : 'mixed';
  }
  if (list.length === 1) {
    const s = list[0];
    return CODE_ART[String(s.code || '').toUpperCase()] || byText(s.name) || byText(s.icon) || 'laundry';
  }
  return bookingType === 'bulk_pickup' ? 'wash_fold' : 'laundry';
}

/** The gradients every picture uses (ids made unique per picture, so many cards can share a page) */
function Defs({ id }) {
  const v = (name, stops) => (
    <linearGradient id={`${id}-${name}`} x1="0" y1="0" x2="0" y2="1">
      {stops.map(([at, color]) => <stop key={at} offset={at} stopColor={color} />)}
    </linearGradient>
  );
  return (
    <defs>
      {v('blue', [['0', '#dbeafe'], ['0.45', '#7cb5fb'], ['1', '#2f6fe0']])}
      {v('yellow', [['0', '#fef9c3'], ['0.45', '#fcd34d'], ['1', '#f0a30a']])}
      {v('pink', [['0', '#fce7f3'], ['0.45', '#f59ac6'], ['1', '#de3f8a']])}
      {v('purple', [['0', '#f3e8ff'], ['0.45', '#c9a2f8'], ['1', '#9046e8']])}
      {v('lilac', [['0', '#f5f3ff'], ['0.5', '#d8ccfd'], ['1', '#a68bf6']])}
      {v('navy', [['0', '#2a4a9a'], ['0.5', '#1b3375'], ['1', '#0d1d48']])}
      {v('lapel', [['0', '#3557b0'], ['1', '#1a2f6b']])}
      {v('wood', [['0', '#fbbf5a'], ['1', '#d9800b']])}
      {v('teal', [['0', '#a7f3e4'], ['0.45', '#2fd2bd'], ['1', '#0b8f80']])}
      {v('tealDark', [['0', '#3fdcc7'], ['1', '#0a7468']])}
      {v('steel', [['0', '#f8fafc'], ['1', '#a3b1c4']])}
      <radialGradient id={`${id}-shadow`} cx="0.5" cy="0.5" r="0.5">
        <stop offset="0" stopColor="#0f172a" stopOpacity="0.18" />
        <stop offset="1" stopColor="#0f172a" stopOpacity="0" />
      </radialGradient>
    </defs>
  );
}

const Shadow = ({ id, cx = 48, cy = 74, rx = 38, ry = 5 }) => <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill={`url(#${id}-shadow)`} />;

/** One folded garment seen from the front: a rounded slab with a lit top edge and the folded-in sleeves */
function Slab({ id, tone, x, y, w, h = 12 }) {
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx={4} fill={`url(#${id}-${tone})`} />
      <rect x={x + 5} y={y + 1.6} width={w - 10} height={1.6} rx={0.8} fill="#fff" opacity="0.55" />
      <path d={`M${x + 9} ${y + 3} V${y + h - 2} M${x + w - 9} ${y + 3} V${y + h - 2}`} stroke="#000" strokeOpacity="0.1" strokeWidth="1" strokeLinecap="round" />
    </g>
  );
}

/** Stack of folded shirts, the top one showing its collar and buttons */
function Laundry({ id }) {
  return (
    <g>
      <Shadow id={id} cy={73} />
      <Slab id={id} tone="purple" x={13} y={58} w={70} />
      <Slab id={id} tone="pink" x={10} y={47} w={74} />
      <Slab id={id} tone="yellow" x={14} y={36} w={69} />
      {/* top shirt: thicker, with collar, placket, buttons and a pocket */}
      <rect x={11} y={18} width={74} height={19} rx={5} fill={`url(#${id}-blue)`} />
      <rect x={16} y={19.8} width={64} height={1.6} rx={0.8} fill="#fff" opacity="0.55" />
      <path d="M20 21 V35 M76 21 V35" stroke="#000" strokeOpacity="0.1" strokeWidth="1" strokeLinecap="round" />
      <path d="M39.5 18 Q48 23.5 56.5 18" fill="#1e4fb8" opacity="0.55" />
      <path d="M39.5 18 L48 27 L43.6 30.4 L36.6 20.2 Z" fill="#eff6ff" />
      <path d="M56.5 18 L48 27 L52.4 30.4 L59.4 20.2 Z" fill="#dbeafe" />
      <path d="M48 27.5 V37" stroke="#1e4fb8" strokeOpacity="0.45" strokeWidth="1.1" />
      <circle cx={49.6} cy={30.5} r={0.95} fill="#fff" />
      <circle cx={49.6} cy={34} r={0.95} fill="#fff" />
      <rect x={26} y={26} width={8} height={6} rx={1.2} fill="none" stroke="#1e4fb8" strokeOpacity="0.35" strokeWidth="1" />
    </g>
  );
}

/** Navy blazer on a wooden hanger, with a white shirt at the neck */
function Blazer({ id }) {
  return (
    <g>
      <Shadow id={id} cy={76} rx={28} ry={3.6} />
      {/* hook and hanger */}
      <path d="M48 14 V10.5 a3.4 3.4 0 1 0 -3.4 -3.4" fill="none" stroke="#b46a12" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M48 13 L25 23.2 Q23.2 24.2 25.4 24.6 L70.6 24.6 Q72.8 24.2 71 23.2 Z" fill={`url(#${id}-wood)`} />
      {/* jacket: body and sleeves in one outline */}
      <path
        d="M42 20 L29 24 Q22.5 26 22 33 L21 66 Q21 68.5 23.5 68.5 L28.6 68.5 L29.2 72 Q29.5 74 31.5 74 L64.5 74 Q66.5 74 66.8 72 L67.4 68.5 L72.5 68.5 Q75 68.5 75 66 L74 33 Q73.5 26 67 24 L54 20 Z"
        fill={`url(#${id}-navy)`}
      />
      <path d="M29.5 31 L30 67.5 M66.5 31 L66 67.5" stroke="#081536" strokeOpacity="0.55" strokeWidth="1.1" strokeLinecap="round" />
      <path d="M30 26.5 Q37 23.4 42 21.2 M66 26.5 Q59 23.4 54 21.2" stroke="#fff" strokeOpacity="0.18" strokeWidth="1.4" strokeLinecap="round" fill="none" />
      {/* shirt and lapels */}
      <path d="M42 20 L48 37 L54 20 Z" fill="#f8fafc" />
      <path d="M44.6 20 L48 24.4 L51.4 20 Z" fill="#cbd5e1" />
      <path d="M42 20 L48 38.5 L44.2 47 L35.8 26.4 Z" fill={`url(#${id}-lapel)`} />
      <path d="M54 20 L48 38.5 L51.8 47 L60.2 26.4 Z" fill={`url(#${id}-lapel)`} />
      <path d="M48 38.5 V74" stroke="#081536" strokeOpacity="0.6" strokeWidth="1.1" />
      <circle cx={50.2} cy={52} r={1.35} fill="#9fb0d6" />
      <circle cx={50.2} cy={60} r={1.35} fill="#9fb0d6" />
      <rect x={33.5} y={58} width={9} height={1.7} rx={0.85} fill="#081536" opacity="0.6" />
      <rect x={53.5} y={58} width={9} height={1.7} rx={0.85} fill="#081536" opacity="0.6" />
      <rect x={55} y={41} width={6.5} height={1.4} rx={0.7} fill="#081536" opacity="0.55" />
    </g>
  );
}

/** Teal steam iron resting on folded purple cloth */
function Iron({ id }) {
  return (
    <g>
      <Shadow id={id} cy={74} />
      <Slab id={id} tone="purple" x={11} y={60} w={74} />
      <Slab id={id} tone="lilac" x={15} y={49} w={68} />
      {/* steam */}
      <circle cx={15} cy={41} r={3.1} fill="#e2e8f0" opacity="0.9" />
      <circle cx={11.5} cy={34.5} r={2.4} fill="#e2e8f0" opacity="0.75" />
      <circle cx={17.5} cy={30.5} r={1.9} fill="#e2e8f0" opacity="0.6" />
      {/* handle */}
      <path d="M43 33 Q45 12.5 60 12 L70 12 Q78.5 12 78.5 20.5 L78.5 33 L73 33 L73 21 Q73 17.4 69.2 17.4 L61 17.4 Q50 17.6 49.2 33 Z" fill={`url(#${id}-tealDark)`} />
      {/* body and sole plate */}
      <path d="M21 49.5 Q28 36.5 46 34.5 L74.5 34.5 Q79 34.5 79 39 L79 49.5 Z" fill={`url(#${id}-teal)`} />
      <path d="M21 49.5 L78 49.5 Q79.5 49.5 79.5 51.5 L79.5 52 Q79.5 53.6 77.8 53.6 L22.5 53.6 Q19.6 53.4 21 49.5 Z" fill={`url(#${id}-steel)`} />
      <path d="M28 46 Q34 39.6 46 38" stroke="#fff" strokeOpacity="0.6" strokeWidth="1.6" strokeLinecap="round" fill="none" />
      <circle cx={63} cy={41.5} r={3.2} fill="#fff" opacity="0.85" />
      <circle cx={63} cy={41.5} r={1.2} fill="#0b8f80" />
    </g>
  );
}

/** Teal laundry basket with folded clothes on top */
function Basket({ id }) {
  const slats = [22, 31, 40, 49, 58, 67];
  return (
    <g>
      <Shadow id={id} cy={75} rx={36} />
      <g transform="rotate(-5 48 28)"><Slab id={id} tone="pink" x={23} y={21} w={48} h={11} /></g>
      <Slab id={id} tone="yellow" x={19} y={30} w={56} h={11} />
      <path d="M15 43 L81 43 L74.2 71.5 Q73.4 75 70 75 L26 75 Q22.6 75 21.8 71.5 Z" fill={`url(#${id}-teal)`} />
      {slats.map(x => <rect key={x} x={x + 2} y={50} width={5} height={18} rx={2.5} fill="#086b60" opacity="0.5" />)}
      <rect x={11} y={38} width={74} height={8} rx={4} fill={`url(#${id}-tealDark)`} />
      <rect x={15} y={39.4} width={66} height={1.5} rx={0.75} fill="#fff" opacity="0.5" />
    </g>
  );
}

/** Several services: a folded stack in front of a blazer */
function Mixed({ id }) {
  return (
    <g>
      <g transform="translate(36 2) scale(0.68)"><Blazer id={id} /></g>
      <g transform="translate(-1 25) scale(0.66)"><Laundry id={id} /></g>
    </g>
  );
}

const ART = { laundry: Laundry, dry_cleaning: Blazer, ironing: Iron, wash_fold: Basket, mixed: Mixed };

/**
 * The picture for an order's services. Decorative (the service name is written next to it), so it is hidden
 * from screen readers. Size it with className (default w-20 h-[4.2rem]).
 */
export default function ServiceArt({ services, bookingType, art, className = 'w-20 h-[4.2rem]' }) {
  const id = `sa${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const Picture = ART[art] || ART[serviceArtKey({ services, bookingType })] || Laundry;
  return (
    <svg viewBox="0 0 96 80" className={className} aria-hidden="true" focusable="false">
      <Defs id={id} />
      <Picture id={id} />
    </svg>
  );
}
