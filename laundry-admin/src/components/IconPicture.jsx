import { useState } from 'react';
import { mediaUrl } from '../api/company';

/** An item's or category's own picture, or its icon while there is none or it can't be loaded. `box`: size and shape classes. */
export default function IconPicture({ image, Icon, box = 'w-10 h-10 rounded-xl', glyph = 'w-6 h-6' }) {
  const [broken, setBroken] = useState(null);
  const own = image && image !== broken;
  return (
    <span className={`${box} ${own ? 'bg-white border' : 'bg-primary/15 text-secondary'} flex items-center justify-center flex-shrink-0 overflow-hidden`}>
      {own ? <img src={mediaUrl(image)} alt="" loading="lazy" className="w-full h-full object-contain" onError={() => setBroken(image)} /> : Icon && <Icon className={glyph} />}
    </span>
  );
}
