import { useState } from 'react';
import { mediaUrl } from '../../api/company';
import { clothIcon, iconKeyForName, itemIcon } from '../../components/clothIcons';
import bedsheet from '../../assets/garments/bedsheet.webp';
import blazer from '../../assets/garments/blazer.webp';
import curtain from '../../assets/garments/curtain.webp';
import dress from '../../assets/garments/dress.webp';
import jacket from '../../assets/garments/jacket.webp';
import jeans from '../../assets/garments/jeans.webp';
import kurta from '../../assets/garments/kurta.webp';
import pants from '../../assets/garments/pants.webp';
import saree from '../../assets/garments/saree.webp';
import shirt from '../../assets/garments/shirt.webp';
import shorts from '../../assets/garments/shorts.webp';
import skirt from '../../assets/garments/skirt.webp';
import sweater from '../../assets/garments/sweater.webp';
import towel from '../../assets/garments/towel.webp';
import tshirt from '../../assets/garments/tshirt.webp';

// Icon library key (components/clothIcons.js) → picture. Keys left out (pillow, shoes, hoodie…) keep their icon: a
// plain icon is better than a picture of some other garment.
const BY_ICON = {
  shirt, tshirt, polo: tshirt, kurta, sweater,
  trousers: pants, jeans, shorts, skirt,
  dress, gown: dress, frock: dress, saree,
  jacket, suit: blazer,
  bed: bedsheet, 'double-bed': bedsheet, 'single-bed': bedsheet,
  curtain, 'door-curtain': curtain, towel,
};

// Names with a garment's word in them that look like something else
const NOT_PICTURED = /petticoat|pant(y|ies)\b|under ?shirt|night|dressing gown|(track|swim|jump|wet|salwar|punjabi|patiala|ladies) ?-?suit|(denim|jeans?) ?jacket|bed ?skirt|pillow|cushion|material|unstitched|fabric/i;
const BLAZER = /blazer|tuxedo|\bcoat\s*(&|\+|and|-)?\s*pants?\b/i;
const SHORTS = /\bshorts\b|bermuda|\bhalf ?pants?\b/i;
// iconKeyForName guesses widely ("Woollen blanket" → sweater, "Dhoti" → trousers), which is fine for a small icon.
// For a picture the name has to say it.
const NAME_MUST_SAY = {
  sweater: /knit|sweater|cardigan|pullover|jumper/i,
  trousers: /pants?\b|trouser|chino/i,
  shorts: SHORTS,
  bed: /bed|sheet/i,
  towel: /towel/i,
};

/** The design's picture for an item (its chosen icon first, then its name), or null when none fits */
export function garmentPictureUrl({ icon, name } = {}) {
  const text = String(name || '');
  if (NOT_PICTURED.test(text)) return null;
  const chosen = clothIcon(icon)?.key;
  if (chosen) return chosen === 'jacket' && BLAZER.test(text) ? blazer : BY_ICON[chosen] || null;
  if (BLAZER.test(text)) return blazer;
  if (SHORTS.test(text) && !/boxer/i.test(text)) return shorts;
  const key = iconKeyForName(text);
  if (!key || (NAME_MUST_SAY[key] && !NAME_MUST_SAY[key].test(text))) return null;
  return BY_ICON[key] || null;
}

const SIZES = { sm: 40, md: 50, lg: 110 };

/**
 * A garment's picture: the item's own photo, else the design's picture of that garment, else its icon on a mint tile.
 * size: pixels (or 'sm' | 'md' | 'lg') for a square box; without it the picture fills the box its className gives.
 * Decorative: the garment's name always stands beside it.
 */
export default function GarmentPicture({ item, size, className = '' }) {
  const [broken, setBroken] = useState(null); // the photo address that failed (a new address is tried again)
  const px = SIZES[size] || Number(size) || null;
  const photo = item?.imageUrl && item.imageUrl !== broken ? item.imageUrl : null;
  const src = photo || garmentPictureUrl(item || {});
  const Icon = src ? null : itemIcon(item || {});
  return (
    <span
      aria-hidden="true"
      className={`flex items-center justify-center flex-shrink-0 ${className}`}
      style={px ? { width: px, height: px } : undefined}
    >
      {src ? (
        // multiply: white edges and photo backgrounds disappear on the mint tile of a chosen garment
        <img
          src={mediaUrl(src)}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
          onError={photo ? () => setBroken(photo) : undefined}
          className={`w-full h-full object-contain mix-blend-multiply select-none ${photo ? 'rounded-lg' : ''}`}
        />
      ) : (
        <span className={`h-full max-w-full aspect-square flex items-center justify-center bg-primary/10 text-secondary ${px && px < 70 ? 'rounded-xl' : 'rounded-2xl'}`}>
          <Icon className="w-[58%] h-[58%]" />
        </span>
      )}
    </span>
  );
}

export { GarmentPicture };
