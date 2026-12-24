import { forwardRef } from 'react';
import { TbCash, TbCheck, TbClock, TbCreditCard, TbQrcode } from 'react-icons/tb';
import { cleanAmount, money, paise } from './billMath';
import { FOCUS, INPUT, METHODS } from './billParts';

const ICONS = { cod: TbCash, upi: TbQrcode, card: TbCreditCard, wallet: TbClock };

/**
 * How the customer pays: four cards, then the one detail the method needs (a UPI / card reference, or the advance on
 * a bill paid later). The ref is the advance box, for the page to put the cursor in.
 */
const PaymentPicker = forwardRef(function PaymentPicker({ payment, totalP, onChange }, advanceRef) {
  const advanceP = paise(payment.advance);
  const tooMuch = advanceP > totalP;

  return (
    <div>
      <h3 id="pos-payment" className="font-bold text-secondary text-[13px] mb-1.5 [@media(max-height:700px)]:sr-only">Payment method</h3>
      <div role="group" aria-labelledby="pos-payment" className={`grid ${METHODS.length === 4 ? 'grid-cols-4' : 'grid-cols-3'} gap-2`}>
        {METHODS.map((m, i) => {
          const Icon = ICONS[m.value];
          const on = payment.method === m.value;
          return (
            <button
              key={m.value}
              type="button"
              aria-pressed={on}
              title={`${m.label} (Alt + ${i + 1})`}
              onClick={() => onChange({ ...payment, method: m.value })}
              className={`relative flex flex-col [@media(max-height:800px)]:flex-row items-center justify-center gap-1 [@media(max-height:800px)]:gap-1.5 h-14 [@media(max-height:800px)]:h-10 px-1 rounded-xl border text-xs min-[360px]:text-[13px] font-bold text-secondary whitespace-nowrap transition-colors ${on ? 'border-primary bg-[#E2F7F2]' : 'border-[#D9E1EC] bg-white hover:border-primary/60'} ${FOCUS}`}
            >
              <Icon className="w-5 h-5" strokeWidth={1.75} aria-hidden="true" />
              {m.label}
              {on && (
                <span aria-hidden="true" className="absolute top-1 right-1 w-4 h-4 [@media(max-height:800px)]:!-top-1.5 [@media(max-height:800px)]:!-right-1 rounded-full bg-primary text-white flex items-center justify-center">
                  <TbCheck className="w-3 h-3" strokeWidth={3} />
                </span>
              )}
            </button>
          );
        })}
      </div>

      {(payment.method === 'upi' || payment.method === 'card') && (
        <label className="mt-2 flex items-center gap-2 text-sm text-slate-600">
          Reference
          <input
            value={payment.detail}
            maxLength={100}
            onChange={(e) => onChange({ ...payment, detail: e.target.value })}
            placeholder={payment.method === 'upi' ? 'Optional, e.g. PhonePe 4821' : 'Optional, e.g. HDFC 1234'}
            className={`flex-1 min-w-0 h-9 px-2.5 text-sm ${INPUT}`}
          />
        </label>
      )}
      {payment.method === 'wallet' && (
        <div className="mt-2 text-sm text-slate-600">
          <label className="flex flex-wrap items-center gap-x-2 gap-y-1">
            Advance received now (cash)
            <span className="inline-flex items-center gap-1">
              ₹
              <input
                ref={advanceRef}
                value={payment.advance}
                inputMode="decimal"
                onChange={(e) => onChange({ ...payment, advance: cleanAmount(e.target.value) })}
                placeholder="0"
                aria-invalid={tooMuch || undefined}
                aria-describedby="pos-balance"
                className={`w-24 h-9 px-2.5 text-sm tabular-nums ${INPUT} ${tooMuch ? '!border-red-500' : ''}`}
              />
            </span>
            <span id="pos-balance" className={`ml-auto font-semibold tabular-nums ${tooMuch ? 'text-red-600' : 'text-secondary'}`}>
              {tooMuch ? 'More than the total' : `Balance ${money(totalP - advanceP)}`}
            </span>
          </label>
        </div>
      )}
    </div>
  );
});

export default PaymentPicker;
