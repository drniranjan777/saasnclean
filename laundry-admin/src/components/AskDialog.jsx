import { useEffect, useId, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { HiOutlineExclamation, HiOutlinePencilAlt, HiOutlineQuestionMarkCircle, HiOutlineTrash } from 'react-icons/hi';
import { useDialogFocus } from '../hooks/useDialogFocus';

/**
 * The panel's own questions, instead of the browser's confirm() and prompt():
 *
 *   if (!await ask({ title: 'Delete this item?', text: 'What happens then.', action: 'Delete', danger: 'delete' })) return;
 *   const reason = await askText({ title: 'Reopen pricing', label: 'Reason', required: true });   // null: cancelled
 *
 * danger: 'delete' (red, with a bin) or true (red: something is switched off or lost).
 * Then the focus starts on Cancel, so a stray Enter does nothing.
 * AskHost, once in the page (main.jsx), shows them. One question at a time: a new one cancels the one before.
 */
let show = null;
const open = (question) => new Promise((resolve) => { if (show) show({ ...question, resolve }); else resolve(question.input ? null : false); });
export const ask = (question) => open(question);
export const askText = (question) => open({ ...question, input: true });

export function AskHost() {
  const [question, setQuestion] = useState(null);
  const { pathname } = useLocation();
  const current = useRef(null);
  const next = useRef(0);

  const answer = (value) => {
    const q = current.current;
    if (!q) return;
    current.current = null;
    setQuestion(null);
    q.resolve(value ?? (q.input ? null : false));
  };
  const answerRef = useRef(answer);
  answerRef.current = answer;

  useEffect(() => {
    show = (q) => { answerRef.current(null); next.current += 1; current.current = { ...q, id: next.current }; setQuestion(current.current); };
    return () => { show = null; answerRef.current(null); };
  }, []);
  // The page behind it was left (the Back button)
  useEffect(() => () => answerRef.current(null), [pathname]);

  return question && <AskDialog key={question.id} question={question} onAnswer={answer} />;
}

function AskDialog({ question, onAnswer }) {
  const { title, text, action = 'Continue', cancel = 'Cancel', danger = false, input = false, label = 'Reason', initial = '', required = false, max = 255 } = question;
  const [value, setValue] = useState(initial);
  const { ref, onKeyDown } = useDialogFocus();
  const id = useId();
  const Icon = danger === 'delete' ? HiOutlineTrash : danger ? HiOutlineExclamation : input ? HiOutlinePencilAlt : HiOutlineQuestionMarkCircle;
  const missing = input && required && !value.trim();

  // Keys belong to this dialog alone: shortcuts of the page and Escape of a dialog below it must not hear them
  const keys = useRef(null);
  keys.current = (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); onAnswer(null); } else onKeyDown(e);
  };
  useEffect(() => {
    const listen = (e) => keys.current(e);
    window.addEventListener('keydown', listen, true);
    return () => window.removeEventListener('keydown', listen, true);
  }, []);

  const submit = (e) => { e.preventDefault(); if (!missing) onAnswer(input ? value.trim() : true); };
  const button = 'min-h-[44px] sm:min-h-[40px] px-5 py-2 rounded-lg text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed';

  return (
    <div className="ask-back fixed inset-0 z-[90] bg-slate-900/50 flex items-end sm:items-center justify-center p-4" onMouseDown={(e) => { if (e.target === e.currentTarget && !input) onAnswer(null); }}>
      <form ref={ref} role="dialog" aria-modal="true" aria-labelledby={`${id}-title`} aria-describedby={text ? `${id}-text` : undefined} tabIndex={-1} onSubmit={submit} className="ask-box bg-white rounded-2xl shadow-2xl w-full max-w-md max-h-[90vh] overflow-y-auto focus:outline-none">
        <div className="p-6 flex flex-col sm:flex-row items-center sm:items-start gap-4 text-center sm:text-start">
          <span className={`flex-shrink-0 w-12 h-12 rounded-full flex items-center justify-center ${danger ? 'bg-red-50 text-red-600' : 'bg-primary/10 text-primary'}`}>
            <Icon className="w-6 h-6" aria-hidden="true" />
          </span>
          <div className="min-w-0 w-full flex-1">
            <h2 id={`${id}-title`} className="text-lg font-semibold text-secondary break-words">{title}</h2>
            {text && <p id={`${id}-text`} className="mt-1.5 text-sm leading-relaxed text-slate-600 whitespace-pre-line break-words">{text}</p>}
            {input && (
              <label className="block mt-4 text-start">
                <span className="block text-xs font-medium text-slate-600 mb-1">{label}</span>
                <input autoFocus dir="auto" value={value} maxLength={max} required={required} onFocus={(e) => e.target.select()} onChange={(e) => setValue(e.target.value)} className="w-full px-3 py-2.5 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/40 focus:border-primary" />
              </label>
            )}
          </div>
        </div>
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-100 rounded-b-2xl flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
          <button type="button" autoFocus={danger && !input} onClick={() => onAnswer(null)} className={`${button} bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 focus-visible:ring-slate-400`}>{cancel}</button>
          <button type="submit" autoFocus={!danger && !input} disabled={missing} className={`${button} text-white ${danger ? 'bg-red-600 hover:bg-red-700 focus-visible:ring-red-500' : 'bg-primary hover:bg-primary-dark focus-visible:ring-primary'}`}>{action}</button>
        </div>
      </form>
    </div>
  );
}
