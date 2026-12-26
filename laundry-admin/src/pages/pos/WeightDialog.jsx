import { useState } from 'react';
import { CancelButton, Dialog, Field } from '../../components/OrderWorkflow';
import { MAX_PRICE, cleanAmount, cleanKg, isAmount, isKg, kgText, paise, piecesOf, shortMoney, weightP } from './billMath';
import { named } from '../../i18n';
import { FOCUS, INPUT } from './billParts';

/** How heavy are they? For clothes priced per kg. onSave({ kg, kgRate, pieces }): numbers; pieces is 0 when they weren't counted */
export default function WeightDialog({ name, kg: was, rate: price, pieces: counted, adding = false, onSave, onClose }) {
  const [kg, setKg] = useState(was ? String(Number(was)) : '');
  const [rate, setRate] = useState(price || price === 0 ? String(Number(price)) : '');
  const [pieces, setPieces] = useState(counted ? String(counted) : '');
  const amount = weightP(kg, rate);
  const ok = isKg(kg) && isAmount(rate) && amount <= MAX_PRICE * 100;

  const submit = (e) => {
    e.preventDefault();
    if (!ok) return;
    onSave({ kg: Number(kg), kgRate: paise(rate) / 100, pieces: piecesOf(pieces) });
    onClose();
  };
  return (
    <Dialog
      title={named(name)}
      subtitle="Billed by weight"
      onClose={onClose}
      footer={<><CancelButton onClick={onClose} /><button type="submit" form="pos-weight" disabled={!ok} className={`px-4 py-2 rounded-lg text-sm font-semibold text-white bg-primary hover:bg-primary-dark disabled:opacity-50 ${FOCUS}`}>{adding ? 'Add to bill' : 'Save'}</button></>}
    >
      <form id="pos-weight" onSubmit={submit} className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Weight (kg)">
            <input value={kg} inputMode="decimal" autoFocus placeholder="2.5" onChange={(e) => setKg(cleanKg(e.target.value))} className={`w-full h-10 px-3 text-sm tabular-nums ${INPUT}`} />
          </Field>
          <Field label="Price per kg (₹)">
            <input value={rate} inputMode="decimal" onChange={(e) => setRate(cleanAmount(e.target.value))} className={`w-full h-10 px-3 text-sm tabular-nums ${INPUT}`} />
          </Field>
          <Field label="Number of clothes (optional)">
            <input value={pieces} inputMode="numeric" placeholder="9" onChange={(e) => setPieces(e.target.value.replace(/\D/g, '').slice(0, 4))} className={`w-full h-10 px-3 text-sm tabular-nums ${INPUT}`} />
          </Field>
        </div>
        <p aria-live="polite" className="text-sm font-semibold text-secondary tabular-nums">{ok ? `${kgText(kg)} × ${shortMoney(paise(rate))} = ${shortMoney(amount)}` : 'Enter the weight, like 1.2 or 2.5.'}</p>
      </form>
    </Dialog>
  );
}
