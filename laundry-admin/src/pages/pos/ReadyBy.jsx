import { forwardRef, useImperativeHandle, useRef, useState } from 'react';
import { TbCalendar, TbPencil } from 'react-icons/tb';
import { addDays, dayWord, istDay, istTime, validDay } from '../orders/helpers';
import { timeLabel } from '../../utils/orderStatus';
import { FOCUS, INPUT, useFloating } from './billParts';

/** "Tomorrow, 6 PM", "Tue 23 Dec, 6 PM", "Today", "No date" */
export const readyText = (ready) => (ready?.date ? `${dayWord(ready.date)}${ready.time ? `, ${timeLabel(ready.time)}` : ''}` : 'No date');

/** Has this date (and time, when it has one) already passed, in India? */
export const isPast = (ready, now = new Date()) => {
  if (!ready?.date) return false;
  const today = istDay(now);
  return ready.date < today || (ready.date === today && Boolean(ready.time) && ready.time < istTime(now));
};

// Every half hour from 8 AM to 9 PM
const TIMES = Array.from({ length: 27 }, (_, i) => `${String(8 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);
const PRESETS = [['Today', 0], ['Tomorrow', 1], ['+2 days', 2], ['+3 days', 3]];

/** When the clothes are due: a row on the bill that opens a small date and time picker. Ref: open() */
const ReadyBy = forwardRef(function ReadyBy({ ready, onChange }, ref) {
  const [open, setOpen] = useState(false);
  useImperativeHandle(ref, () => ({ open: () => setOpen(true) }), []);
  const lastTime = useRef('18:00'); // given back when a date is chosen again after "No date"
  if (ready.time) lastTime.current = ready.time;
  const float = useFloating(open, () => setOpen(false));
  const today = istDay();
  const past = isPast(ready);
  const pickDay = (date) => onChange({ date, time: ready.date ? ready.time : lastTime.current });
  const times = ready.time && !TIMES.includes(ready.time) ? [...TIMES, ready.time].sort() : TIMES;
  const chip = (on) => `px-2.5 py-1.5 rounded-full border text-sm font-medium ${on ? 'border-primary bg-[#E2F7F2] text-primary-dark' : 'border-slate-200 text-slate-700 hover:bg-slate-50'} ${FOCUS}`;

  return (
    <>
      <button
        ref={float.buttonRef}
        type="button"
        onClick={() => setOpen(o => !o)}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={`w-full flex items-center gap-2 sm:gap-3 px-3.5 h-10 rounded-xl border bg-white text-left text-sm text-secondary ${open ? 'border-primary' : 'border-[#C9D4E2] hover:border-primary/60'} ${FOCUS}`}
      >
        <TbCalendar className="w-5 h-5 flex-shrink-0" strokeWidth={1.75} aria-hidden="true" />
        Ready by
        <span className={`ml-auto flex items-center gap-2 min-w-0 ${past ? 'text-amber-800 font-semibold' : ''}`}>
          <span className="truncate">{readyText(ready)}{past ? ' (passed)' : ''}</span>
          <TbPencil className="w-4 h-4 flex-shrink-0" strokeWidth={1.75} aria-hidden="true" />
        </span>
      </button>
      {open && (
        <div
          ref={float.panelRef}
          data-pos-float
          role="dialog"
          aria-label="Ready by"
          style={float.style}
          className="fixed z-50 w-80 max-w-[calc(100vw-1rem)] overflow-y-auto bg-white rounded-xl border border-slate-200 shadow-lg p-3.5 space-y-3"
        >
          <div className="flex flex-wrap gap-1.5">
            {PRESETS.map(([name, days]) => {
              const day = addDays(today, days);
              return <button key={name} type="button" aria-pressed={ready.date === day} onClick={() => pickDay(day)} className={chip(ready.date === day)}>{name}</button>;
            })}
            <button type="button" aria-pressed={!ready.date} onClick={() => onChange({ date: null, time: null })} className={chip(!ready.date)}>No date</button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs font-medium text-slate-600">
              Date
              <input
                type="date"
                min={today}
                value={ready.date || ''}
                onChange={(e) => { const day = validDay(e.target.value); if (day) pickDay(day); }}
                className={`mt-1 w-full h-9 px-2 text-sm ${INPUT}`}
              />
            </label>
            <label className="text-xs font-medium text-slate-600">
              Time
              <select
                value={ready.time || ''}
                disabled={!ready.date}
                onChange={(e) => onChange({ ...ready, time: e.target.value || null })}
                className={`mt-1 w-full h-9 px-2 text-sm ${INPUT} disabled:opacity-50`}
              >
                <option value="">No time</option>
                {times.map(t => <option key={t} value={t}>{timeLabel(t)}</option>)}
              </select>
            </label>
          </div>
          {past && <p role="alert" className="text-xs text-amber-800 bg-amber-50 rounded-lg px-2.5 py-2">{readyText(ready)} has already passed.</p>}
          <button
            type="button"
            onClick={() => { setOpen(false); float.buttonRef.current?.focus(); }}
            className={`w-full h-9 rounded-lg bg-primary text-white text-sm font-semibold hover:bg-primary-dark ${FOCUS}`}
          >
            Done
          </button>
        </div>
      )}
    </>
  );
});

export default ReadyBy;
