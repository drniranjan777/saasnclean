import { named } from '../../i18n';
import { memo } from 'react';
import { TbPlus, TbStar, TbStarFilled } from 'react-icons/tb';
import GarmentPicture from './garmentPicture';

/** ₹40, ₹40.50, ₹1,200 */
export const tilePrice = (n) => {
  const value = Math.round((Number(n) || 0) * 100) / 100;
  return `₹${value.toLocaleString('en-IN', { minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2 })}`;
};

/**
 * One item of the grid: a click anywhere adds one garment. The star sits beside the tile's button, not inside it (a
 * button can't hold another). Memoised: adding a garment redraws that tile only, also with hundreds of items.
 *   note     tells two items with the same name apart ("Woman")
 *   hint     key that adds it ("1"–"9", "Enter"), shown while the keyboard is in use
 *   tabStop  the grid is one stop for Tab (the arrow keys move inside it); this is the tile Tab lands on
 */
function ItemTile({ item, price, notSet = false, count = 0, note = '', hint = '', favourite = false, flash = false, tabStop = false, onAdd, onToggleFavourite, onFocusTile }) {
  const chosen = count > 0;
  const name = named(item.name);
  const FavIcon = favourite ? TbStarFilled : TbStar;
  return (
    <div className="group relative">
      <button
        type="button"
        data-tile={item.id}
        tabIndex={tabStop ? 0 : -1}
        onClick={() => onAdd(item)}
        onFocus={() => onFocusTile?.(item.id)}
        title={name}
        aria-label={`Add ${name}${note ? ` (${note})` : ''}, ${notSet ? 'Price not set' : item.perKg ? `${tilePrice(price)} per kg` : tilePrice(price)}${chosen ? `, ${count} on the bill` : ''}`}
        className={`w-full h-full min-h-[140px] flex flex-col text-left rounded-xl border px-3 pt-2 pb-2.5 transition duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 ${
          chosen ? 'border-primary bg-[#E2F7F2]' : 'border-[#D9E1EC] bg-white hover:border-primary/60 hover:shadow-md'
        } ${flash ? 'scale-[0.97] ring-2 ring-primary' : ''}`}
      >
        <GarmentPicture item={item} className="w-full h-20 px-5" />
        <span className="mt-1 w-full text-sm leading-tight font-bold text-slate-900 line-clamp-2 break-words">
          {name}{note && <span className="text-xs font-normal text-slate-600"> {note}</span>}
        </span>
        {notSet
          ? <span className="mt-auto pt-0.5 block text-xs leading-tight font-semibold text-amber-700">Price not set</span>
          : <span className="mt-auto pt-0.5 pr-9 block text-[15px] leading-tight font-bold text-slate-900 tabular-nums">{tilePrice(price)}{item.perKg && <span className="text-xs font-semibold text-slate-600"> / kg</span>}</span>}
        <span aria-hidden="true" className={`absolute right-2 bottom-2 w-7 h-7 rounded-full bg-primary text-white ${notSet ? 'hidden' : 'flex'} items-center justify-center transition-colors group-hover:bg-primary-dark`}>
          <TbPlus className="w-[18px] h-[18px]" strokeWidth={2.4} />
        </span>
        {chosen && (
          <span aria-hidden="true" className="absolute top-1.5 right-1.5 min-w-[24px] h-6 px-1.5 rounded-full bg-primary text-white text-[13px] font-bold flex items-center justify-center tabular-nums">{count}</span>
        )}
        {hint && (
          <kbd aria-hidden="true" className="absolute top-2 left-9 min-w-[20px] h-5 px-1 rounded border border-slate-300 bg-white text-slate-600 text-[11px] font-semibold flex items-center justify-center [@media(hover:none)]:hidden">{hint}</kbd>
        )}
      </button>
      <button
        type="button"
        tabIndex={tabStop ? 0 : -1}
        onClick={() => onToggleFavourite(item.id)}
        aria-pressed={favourite}
        aria-label={`${name}${note ? ` (${note})` : ''} in favourites`}
        title={favourite ? 'Remove from favourites' : 'Add to favourites'}
        className={`absolute top-0.5 left-0.5 w-8 h-8 flex items-center justify-center rounded-lg transition-opacity focus:outline-none focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-primary ${
          favourite ? 'text-primary' : 'text-slate-500 hover:text-primary opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100'
        }`}
      >
        <FavIcon className="w-[18px] h-[18px]" aria-hidden="true" />
      </button>
    </div>
  );
}

export default memo(ItemTile);
