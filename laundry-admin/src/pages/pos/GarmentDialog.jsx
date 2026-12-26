import { useState } from 'react';
import { CancelButton, Dialog, Field } from '../../components/OrderWorkflow';
import { MAX_COPIES, cleanAmount, paise, shortMoney } from './billMath';
import { tServer, named } from '../../i18n';
import { FOCUS, GARMENT_COLORS, INPUT, SIZES } from './billParts';

const SaveButton = ({ children, disabled, form }) => (
  <button type="submit" form={form} disabled={disabled} className={`px-4 py-2 rounded-lg text-sm font-semibold text-white bg-primary hover:bg-primary-dark disabled:opacity-50 ${FOCUS}`}>{children}</button>
);

/** Colour, size, note and the discount of one garment */
export default function GarmentDialog({ garment, focus = 'color', onSave, onClose }) {
  const [color, setColor] = useState(garment.color);
  const [size, setSize] = useState(garment.size);
  const [remarks, setRemarks] = useState(garment.remarks);
  const [discount, setDiscount] = useState(garment.discount > 0 ? String(garment.discount) : '');
  const tooMuch = paise(discount) > paise(garment.price);

  const submit = (e) => {
    e.preventDefault();
    if (tooMuch) return;
    onSave({ color, size, remarks: remarks.trim(), discount: paise(discount) / 100 });
    onClose();
  };

  return (
    <Dialog
      title={named(garment.name)}
      subtitle={garment.tag ? `Tag ${garment.tag}` : undefined}
      onClose={onClose}
      footer={<><CancelButton onClick={onClose} /><SaveButton form="pos-garment" disabled={tooMuch}>Save</SaveButton></>}
    >
      <form id="pos-garment" onSubmit={submit} className="space-y-4">
        <fieldset>
          <legend className="text-xs font-medium text-gray-600 mb-1.5">Colour{color ? `: ${tServer(color)}` : ''}</legend>
          <div className="flex flex-wrap gap-2">
            {GARMENT_COLORS.map((c, i) => (
              <button
                key={c.name}
                type="button"
                title={tServer(c.name)}
                aria-label={tServer(c.name)}
                aria-pressed={color === c.name}
                autoFocus={focus === 'color' && i === 0}
                onClick={() => setColor(color === c.name ? '' : c.name)}
                style={{ background: c.swatch }}
                className={`w-8 h-8 rounded-full border ${color === c.name ? 'ring-2 ring-offset-2 ring-primary border-primary' : 'border-slate-400'} focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-secondary`}
              />
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="text-xs font-medium text-gray-600 mb-1.5">Size</legend>
          <div className="flex flex-wrap gap-1.5">
            {SIZES.map(s => (
              <button
                key={s}
                type="button"
                aria-pressed={size === s}
                onClick={() => setSize(size === s ? '' : s)}
                className={`min-w-[2.75rem] h-9 px-2.5 rounded-lg border text-sm font-semibold ${size === s ? 'border-primary bg-[#E2F7F2] text-primary-dark' : 'border-slate-300 text-slate-700 hover:bg-slate-50'} ${FOCUS}`}
              >
                {s}
              </button>
            ))}
          </div>
        </fieldset>
        <Field label="Note" hint="Printed on the tag when the store's tags show notes.">
          <input value={remarks} maxLength={255} onChange={(e) => setRemarks(e.target.value)} placeholder="Stain on collar, missing button…" className={`w-full h-10 px-3 text-sm ${INPUT}`} />
        </Field>
        <Field label="Discount on this garment (₹)">
          <input
            value={discount}
            inputMode="decimal"
            autoFocus={focus === 'discount'}
            onChange={(e) => setDiscount(cleanAmount(e.target.value))}
            placeholder="0"
            aria-invalid={tooMuch || undefined}
            className={`w-32 h-10 px-3 text-sm tabular-nums ${INPUT} ${tooMuch ? '!border-red-500' : ''}`}
          />
          {tooMuch && <span role="alert" className="block text-xs text-red-600 mt-1">At most its price, {shortMoney(paise(garment.price))}.</span>}
        </Field>
      </form>
    </Dialog>
  );
}

/** The same garment several more times */
export function AddSeveralDialog({ garment, room, onAdd, onClose }) {
  const [count, setCount] = useState('');
  const most = Math.min(MAX_COPIES, room);
  const n = Number(count);
  const ok = Number.isInteger(n) && n >= 1 && n <= most;
  return (
    <Dialog
      title={`Add several more: ${named(garment.name)}`}
      subtitle="Same price, service, colour, size and note. Each one gets its own tag."
      onClose={onClose}
      footer={<><CancelButton onClick={onClose} /><SaveButton form="pos-several" disabled={!ok}>{ok ? `Add ${n} more` : 'Add'}</SaveButton></>}
    >
      <form id="pos-several" onSubmit={(e) => { e.preventDefault(); if (ok) { onAdd(n); onClose(); } }}>
        <Field label="How many more?" hint={most > 0 ? `From 1 to ${most}` : 'This bill is full'}>
          <input value={count} inputMode="numeric" autoFocus onChange={(e) => setCount(e.target.value.replace(/\D/g, '').slice(0, 2))} className={`w-24 h-10 px-3 text-sm tabular-nums ${INPUT}`} />
        </Field>
      </form>
    </Dialog>
  );
}
