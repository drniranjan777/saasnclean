import { COUNTER_NEEDED, isCounterPhone } from '../../utils/phone';
import { ask } from '../../components/AskDialog';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import api from '../../api/axios';
import { errMsg, invoiceLink, openPrintWindow } from '../../utils/billing';
import { onBeforeSignOut } from '../../utils/signOutGuard';
import { addDays, istDay, newRequestKey } from '../orders/helpers';
import {
  MAX_COPIES, MAX_GARMENTS, billFromDraft, billProblem, billTotals, draftBill, orderPayload, paise, sequencesOf, tagText, weighed,
} from './billMath';

/** Due tomorrow at 6 PM unless the staff choose something else (worked out when shown, so it is never yesterday's) */
export const defaultReady = () => ({ date: addDays(istDay(), 1), time: '18:00' });

// status: none | loading | ready | failed. holder: proves to the server that this screen has the bill
const NO_DRAFT = { status: 'none', id: null, orderNumber: null, holder: null };

/** A bill with nothing on it. billNo tells a late answer from the server which bill it was for. */
export const emptyBill = (billNo = 1, nextKey = 1) => ({
  billNo,
  nextKey,
  garments: [], // { key, itemId, name, serviceId, price, discount, color, size, remarks, priceEdited, priceUnsure, printedSeq }
  selectedKey: null,
  customer: { name: '', phone: '', userId: null, source: null },
  note: '',
  discount: { type: 'amount', value: '' }, // values as typed, so "12." can be on its way to 12.5
  payment: { method: 'cod', detail: '', advance: '' },
  ready: null, // null: the default (tomorrow, 6 PM); { date: null } is "no date"
  draft: NO_DRAFT,
  printedTags: [],
  notice: null, // { type: 'done', orderId, orderNumber } | { type: 'taken', message } | { type: 'renumbered', from, to }
  saved: null, // the order just saved: the panel shows it until the next bill starts
});

const GARMENT = { itemId: null, serviceId: null, price: 0, discount: 0, color: '', size: '', remarks: '', kg: 0, kgRate: null, priceEdited: false, priceUnsure: false, printedSeq: null };

/** Put garments at the end of the bill, with keys of their own, and select the last one */
const append = (state, garments) => {
  const added = garments.map((g, i) => ({ ...GARMENT, ...g, key: state.nextKey + i }));
  if (!added.length) return state;
  return { ...state, garments: [...state.garments, ...added], nextKey: state.nextKey + added.length, selectedKey: added[added.length - 1].key };
};

/** Every change to the bill goes through here */
export function billReducer(state, action) {
  switch (action.type) {
    case 'add': // after a saved order, the next garment starts the next bill
      return append(state.saved ? { ...state, saved: null } : state, action.garments);

    case 'copy': {
      const g = state.garments.find(x => x.key === action.key);
      if (!g) return state;
      // The copy is another piece of clothing: everything but the printed tag. At the end, so no number moves.
      return append(state, Array.from({ length: action.count || 1 }, () => ({ ...g, printedSeq: null })));
    }

    case 'update':
      return {
        ...state,
        garments: state.garments.map((g) => {
          if (g.key !== action.key) return g;
          const next = { ...g, ...action.changes };
          // A lower price can't leave a bigger discount behind
          if (paise(next.discount) > paise(next.price)) next.discount = next.price;
          return next;
        }),
      };

    case 'remove': {
      const at = state.garments.findIndex(g => g.key === action.key);
      if (at < 0) return state;
      const garments = state.garments.filter(g => g.key !== action.key);
      const selectedKey = state.selectedKey === action.key ? garments[Math.min(at, garments.length - 1)]?.key ?? null : state.selectedKey;
      return { ...state, garments, selectedKey };
    }

    case 'select':
      return state.selectedKey === action.key ? state : { ...state, selectedKey: action.key };

    case 'step': {
      if (!state.garments.length) return state;
      const at = state.garments.findIndex(g => g.key === state.selectedKey);
      const next = at < 0 ? state.garments.length - 1 : Math.max(0, Math.min(state.garments.length - 1, at + action.delta));
      return { ...state, selectedKey: state.garments[next].key };
    }

    case 'set': // customer, note, discount, payment, ready
      return { ...state, ...action.changes };

    case 'draft':
      return action.billNo === state.billNo ? { ...state, draft: { ...NO_DRAFT, ...action.draft } } : state;

    case 'printed': {
      if (action.billNo !== state.billNo) return state;
      const numbers = new Map(action.tags.map(t => [t.key, t.seq]));
      return {
        ...state,
        garments: state.garments.map(g => (numbers.has(g.key) ? { ...g, printedSeq: numbers.get(g.key) } : g)),
        printedTags: [...new Set([...state.printedTags, ...(action.printedTags || []), ...numbers.values()])].sort((a, b) => a - b),
      };
    }

    case 'draftLost': // the reserved number can't be used any more: a new one is asked for, printed tags don't count
      return { ...state, draft: NO_DRAFT, printedTags: [], garments: state.garments.map(g => (g.printedSeq ? { ...g, printedSeq: null } : g)) };

    case 'notice':
      return { ...state, notice: action.notice };

    case 'load':
      return append({ ...emptyBill(state.billNo + 1, state.nextKey), ...action.bill, garments: [], draft: { status: 'ready', ...action.draft } }, action.bill.garments);

    case 'saved':
      return { ...emptyBill(state.billNo + 1, state.nextKey), saved: action.order };

    case 'savedInfo':
      return state.saved ? { ...state, saved: { ...state.saved, ...action.changes } } : state;

    case 'reset':
      return emptyBill(state.billNo + 1, state.nextKey);

    default:
      return state;
  }
}

/** Was the bill on screen saved, or taken over, on another screen? Then nothing more can be done with it here. */
export const isElsewhere = (notice) => ['done', 'taken'].includes(notice?.type);

/** Machine code of an answer about a draft: DRAFT_DONE | DRAFT_OPEN | DRAFT_TAKEN | DRAFT_GONE */
const draftCode = (err) => err?.errors?.find?.(e => e?.code)?.code || null;

/** Told to every list of held bills on screen: also the one of a billing page opened since the bill was left */
export const HELD_CHANGED = 'pos-held-changed';
const heldChanged = () => window.dispatchEvent(new Event(HELD_CHANGED));

const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/** No answer at all (no connection, a timeout), so it is worth trying again */
const unanswered = (err) => !err?.errors && /network error|timeout/i.test(err?.message || '');

/** The number of the order an answer is about */
const numberOf = (res) => res.data?.booking?.orderNumber;

/** Wait for a promise, but not longer than ms (a slow answer must not hold up the counter) */
const within = (promise, ms) => Promise.race([promise, pause(ms)]);

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * The bill being made at the counter: its garments, customer, discount, payment and due date, the order number
 * reserved for it (so tags can be printed before payment), and what can be done with it. All changes go through
 * billReducer. One step that talks to the server runs at a time (`busy`), which also keeps a double click from
 * billing twice; meanwhile the bill can't be changed.
 *
 * config, services, priceFor: from useCatalogue. serviceId: the service open in the catalogue (kept with a held bill).
 * onServiceChange(id): a resumed bill's service. config is null until prices, GST and round-off are known.
 */
export function useBill({ storeId, config, services, priceFor, serviceId, onServiceChange }) {
  const [state, setState] = useState(() => emptyBill());
  const [busy, setBusy] = useState(null); // hold | tags | save | resume | clear

  // The state is also kept in a ref that is always current, so a key pressed right after a click sees its change,
  // and answers that arrive after the page was left still find the bill
  const current = useRef(state);
  const dispatch = useCallback((action) => {
    const next = billReducer(current.current, action);
    if (next === current.current) return;
    current.current = next;
    setState(next);
  }, []);
  const get = () => current.current;

  const props = useRef(null);
  props.current = { storeId, config, services, priceFor, serviceId, onServiceChange };

  const busyRef = useRef(null);
  const alive = useRef(true);
  const reserving = useRef(null); // { billNo, promise } while the order number is asked for
  const lastTry = useRef(null); // { billNo, signature, key, count, total } of the last order sent
  const unsure = useRef([]); // tries of this bill that got no answer: any of them may have been saved
  const autosave = useRef({ timer: null, request: null, saved: null });

  // Switching store reloads the page, and by then the API client already sends the new store. A bill belongs to the
  // store it was made in, so its requests say so themselves (this runs after the client's own header is set).
  const pinned = useMemo(() => ({
    transformRequest: [
      (data, headers) => { headers['X-Location-Id'] = storeId; return data; },
      ...[].concat(api.defaults.transformRequest || []),
    ],
  }), [storeId]);

  const readyOf = (bill) => bill.ready || defaultReady();
  const asDraft = (bill) => draftBill(bill, { ready: readyOf(bill), serviceId: props.current.serviceId });
  /** Give a reserved number back; nothing depends on it, so a failure is left to the server's own tidying */
  const release = ({ id, holder }) => { api.delete(`/admin/pos/drafts/${id}`, { ...pinned, params: { holder } }).catch(() => {}).then(heldChanged); };

  /** Run one step at a time. fn starts inside the click (a print window may only be opened there). */
  const run = async (name, fn) => {
    if (busyRef.current) {
      if (busyRef.current === 'tags' && name !== 'tags') toast('One moment, the tags are being prepared.', { id: 'pos-busy' });
      return false;
    }
    busyRef.current = name;
    setBusy(name);
    try {
      return await fn();
    } finally {
      busyRef.current = null;
      setBusy(null);
    }
  };
  /** The bill is being sent: what is on screen must stay what was sent */
  const locked = () => ['hold', 'save', 'resume', 'clear'].includes(busyRef.current);
  /** Saved or taken over on another screen: changing it here would change nothing but this screen */
  const closed = () => {
    if (!isElsewhere(get().notice)) return false;
    toast('This bill can\'t be changed here any more. Start a new bill first.', { id: 'pos-closed' });
    return true;
  };
  const edit = (action) => {
    if (locked() || closed()) return false;
    dispatch(action);
    return true;
  };

  // ---- The reserved order number ----
  /** The bill's draft, asked for once. Resolves to { id, orderNumber }; rejects when the number can't be had now. */
  const ensureDraft = () => {
    const { draft, billNo } = get();
    if (draft.id) return Promise.resolve(draft);
    if (reserving.current?.billNo === billNo) return reserving.current.promise;
    dispatch({ type: 'draft', billNo, draft: { status: 'loading' } });
    const promise = api.post('/admin/pos/drafts', { locationId: storeId }, pinned)
      .then((res) => {
        const got = res.data?.draft;
        if (!got?.id) throw new Error('No order number came back');
        if (get().billNo !== billNo) { // the bill was saved or cleared meanwhile
          release(got);
          throw new Error('The bill changed');
        }
        const ready = { status: 'ready', id: got.id, orderNumber: got.orderNumber, holder: got.holder };
        autosave.current.saved = null; // nothing of this bill is on the server yet
        dispatch({ type: 'draft', billNo, draft: ready });
        return ready;
      })
      .catch((err) => {
        if (!get().draft.id) dispatch({ type: 'draft', billNo, draft: { status: 'failed' } });
        throw err;
      })
      .finally(() => { if (reserving.current?.promise === promise) reserving.current = null; });
    reserving.current = { billNo, promise };
    return promise;
  };

  /** The server no longer has the draft: take a new number, and say so when tags were printed with the old one */
  const renewDraft = async () => {
    const { draft, printedTags } = get();
    dispatch({ type: 'draftLost' });
    const fresh = await ensureDraft();
    dispatch({ type: 'notice', notice: printedTags.length ? { type: 'renumbered', from: draft.orderNumber, to: fresh.orderNumber } : null });
    return fresh;
  };

  /** Note a bill that turned out to be saved, or taken over, on another screen; true when it was that */
  const noteElsewhere = (err) => {
    const code = draftCode(err);
    if (code === 'DRAFT_TAKEN') {
      dispatch({ type: 'notice', notice: { type: 'taken', message: errMsg(err) } });
      heldChanged(); // it is another screen's bill now, so it belongs in the list
      return true;
    }
    if (code !== 'DRAFT_DONE') return false;
    const info = err.errors.find(e => e?.code === 'DRAFT_DONE');
    // Saved by a try of this screen that got no answer, before the bill was changed? Then it is known what is on the order.
    const was = unsure.current.filter(x => x.billNo === get().billNo).pop();
    dispatch({
      type: 'notice',
      notice: { type: 'done', orderId: info.orderId || null, orderNumber: info.orderNumber || get().draft.orderNumber, sent: was ? { count: was.count, total: was.total } : null },
    });
    return true;
  };

  /** Keep the bill on the server as it is now, quietly. One at a time: an older save arriving late must not win. */
  const keepBill = async () => {
    const keep = autosave.current;
    while (keep.request) await keep.request;
    const { draft, garments, notice } = get();
    const bill = asDraft(get());
    if (busyRef.current || !alive.current || !draft.id || !garments.length || isElsewhere(notice) || same(bill, keep.saved)) return;
    keep.request = api.put(`/admin/pos/drafts/${draft.id}`, { bill, holder: draft.holder }, pinned)
      .then(() => { keep.saved = bill; })
      // Saved or taken over elsewhere is said at once; anything else is reported by hold, print and pay
      .catch((err) => { if (get().draft.id === draft.id) noteElsewhere(err); })
      .finally(() => { keep.request = null; });
  };

  /** Stop the quiet save and let one on its way finish, within reason: the server ignores it after hold and payment */
  const settleAutosave = async () => {
    clearTimeout(autosave.current.timer);
    if (autosave.current.request) await within(autosave.current.request, 4000);
  };

  /** Put the bill on hold on the server. With a lost draft it tries once more under a new number. */
  const putOnHold = async () => {
    await settleAutosave();
    let draft = await ensureDraft();
    const put = () => api.put(`/admin/pos/drafts/${draft.id}`, { bill: asDraft(get()), hold: true, holder: draft.holder }, pinned);
    try {
      await put();
    } catch (err) {
      if (draftCode(err) !== 'DRAFT_GONE') throw err;
      draft = await renewDraft();
      await put();
    }
    return draft;
  };

  // ---- Garments ----
  const roomFor = (count) => {
    if (locked()) { toast('One moment, the bill is being saved.', { id: 'pos-busy' }); return false; }
    if (closed()) return false;
    if (get().garments.length + count > MAX_GARMENTS) { toast.error(`A bill can have at most ${MAX_GARMENTS} garments`, { id: 'pos-max' }); return false; }
    return true;
  };
  const addGarments = (garments) => {
    if (!roomFor(garments.length)) return false;
    dispatch({ type: 'add', garments });
    // Asked for again here when it failed before; the bill works without a number too, so nothing is shown
    ensureDraft().catch(() => {});
    return true;
  };

  const add = (item, service, price) => addGarments([{ itemId: item.id, name: item.name, serviceId: service || null, price, priceUnsure: !props.current.config }]);
  /** Clothes priced per kg; usual: the store's own price of 1 kg */
  const addWeighed = (item, service, { kg, kgRate, pieces }, usual) => addGarments([{
    itemId: item.id, name: item.name, serviceId: service || null, ...weighed(kg, kgRate, pieces), priceEdited: paise(kgRate) !== paise(usual), priceUnsure: !props.current.config && paise(kgRate) === paise(usual),
  }]);
  const addCustom = ({ name, price, quantity }, service) => {
    const count = Math.max(1, Math.min(MAX_COPIES, parseInt(quantity, 10) || 1));
    // No catalogue price to go back to, so the price counts as set by hand
    return addGarments(Array.from({ length: count }, () => ({ name: String(name).trim().slice(0, 120), serviceId: service || null, price: Number(price), priceEdited: true })));
  };
  const copy = (key, count = 1) => {
    if (!roomFor(count)) return false;
    dispatch({ type: 'copy', key, count });
    ensureDraft().catch(() => {});
    return true;
  };
  const setPrice = (key, price) => {
    const g = get().garments.find(x => x.key === key);
    if (!g || paise(g.price) === paise(price)) return true;
    return edit({ type: 'update', key, changes: { price: Number(price), priceEdited: true, priceUnsure: false } });
  };
  const setWeight = (key, { kg, kgRate, pieces }) => {
    const g = get().garments.find(x => x.key === key);
    if (!g) return false;
    const same = paise(kgRate) === paise(g.kgRate ?? g.price);
    return edit({ type: 'update', key, changes: { ...weighed(kg, kgRate, pieces), ...(same ? {} : { priceEdited: true, priceUnsure: false }) } });
  };
  const updateGarment = (key, changes) => edit({ type: 'update', key, changes });
  /** Another service for a garment: that service's price, unless the price was set by hand */
  const setService = (key, service) => {
    const g = get().garments.find(x => x.key === key);
    if (!g) return false;
    const price = g.itemId && !g.priceEdited ? props.current.priceFor(g.itemId, service) : null;
    return edit({ type: 'update', key, changes: { serviceId: service, ...(price === null || price === undefined ? {} : { ...(g.kg ? weighed(g.kg, price) : { price }), priceUnsure: !props.current.config }) } });
  };
  const remove = (key) => edit({ type: 'remove', key });
  const select = (key) => dispatch({ type: 'select', key });
  const selectStep = (delta) => dispatch({ type: 'step', delta });
  const set = (changes) => edit({ type: 'set', changes });

  // ---- Hold, clear, resume ----
  const hold = () => run('hold', async () => {
    if (!get().garments.length) return false;
    try {
      const draft = await putOnHold();
      dispatch({ type: 'reset' });
      toast.success(`Bill #${draft.orderNumber} is on hold`);
      return true;
    } catch (err) {
      if (!noteElsewhere(err)) toast.error(`The bill could not be put on hold. ${errMsg(err, 'Please try again.')}`);
      return false;
    } finally {
      heldChanged();
    }
  });

  /** Throw the bill away (or leave one that is saved already) and start an empty one */
  const clear = () => run('clear', async () => {
    const { draft, notice } = get();
    await settleAutosave();
    if (draft.id && !isElsewhere(notice)) release(draft);
    dispatch({ type: 'reset' });
    heldChanged();
    return true;
  });

  /**
   * Bring a held bill back. A bill with garments on screen is put on hold first.
   * Returns { ok } or { ok: false, code, message }: DRAFT_OPEN means it is on another screen (ask, then takeOver).
   */
  const resume = (row, { takeOver = false } = {}) => run('resume', async () => {
    const before = get();
    let emptyDraft = null;
    if (before.garments.length && !isElsewhere(before.notice)) {
      try {
        const draft = await putOnHold();
        dispatch({ type: 'reset' });
        toast.success(`Bill #${draft.orderNumber} is on hold`);
      } catch (err) {
        noteElsewhere(err);
        return { ok: false, message: `The bill on screen could not be put on hold first. ${errMsg(err, 'Please try again.')}` };
      }
    } else if (before.draft.id && !isElsewhere(before.notice)) emptyDraft = before.draft;

    try {
      const res = await api.post(`/admin/pos/drafts/${row.id}/resume`, { takeOver }, pinned);
      const draft = res.data.draft;
      const bill = billFromDraft(draft);
      dispatch({ type: 'load', bill, draft: { id: draft.id, orderNumber: draft.orderNumber, holder: draft.holder } });
      autosave.current.saved = asDraft(get());
      if (emptyDraft) release(emptyDraft);
      if (!alive.current) { await putOnHold(); return { ok: true }; } // the page was left meanwhile: back on hold
      if (draft.bill?.serviceId) props.current.onServiceChange?.(draft.bill.serviceId);
      return { ok: true };
    } catch (err) {
      return { ok: false, code: draftCode(err), message: errMsg(err, 'The bill could not be opened') };
    } finally {
      heldChanged();
    }
  });

  // ---- Tags before payment ----
  /** Print the tags of all garments, or only those of `keys`. Called inside the click (it opens the window). */
  const printTags = ({ keys = null, size } = {}) => run('tags', async () => {
    const billNo = get().billNo;
    if (!get().garments.length) return false;
    try {
      await openPrintWindow(async () => {
        await settleAutosave();
        const print = (draft) => {
          const bill = get();
          const seqs = sequencesOf(bill.garments, bill.printedTags);
          const tags = bill.garments.map((g, i) => ({ key: g.key, seq: seqs[i] })).filter(t => !keys || keys.includes(t.key));
          const sent = asDraft(bill);
          return api.post(`/admin/pos/drafts/${draft.id}/tags/print`, {
            bill: sent, holder: draft.holder, ...(keys ? { sequences: tags.map(t => t.seq) } : {}), size: size || undefined,
          }, pinned).then((res) => {
            // Counted as printed as soon as the server has counted them, whatever happens to the window
            dispatch({ type: 'printed', billNo, tags, printedTags: res.data.draft?.printedTags });
            autosave.current.saved = sent;
            return res.data.url;
          });
        };
        const draft = await ensureDraft();
        try {
          return await print(draft);
        } catch (err) {
          if (draftCode(err) !== 'DRAFT_GONE') throw err;
          return print(await renewDraft());
        }
      });
      return true;
    } catch (err) {
      if (!noteElsewhere(err)) toast.error(errMsg(err, 'Could not open the tags'));
      return false;
    }
  });

  // ---- Pay & print ----
  const send = async () => {
    // Tag numbers on screen come from the reserved number: let a request for it finish, but don't wait for ever
    if (reserving.current) await within(reserving.current.promise.catch(() => null), 4000);
    await settleAutosave();
    const bill = get();
    const garments = bill.garments;
    const payload = orderPayload(bill, { locationId: storeId, totals: billTotals(bill, props.current.config), ready: readyOf(bill) });
    // The same bill sent again (a double press, a lost answer) keeps its key, so the server returns the first order.
    // The draft is left out of the comparison: getting a number between two tries doesn't make it another bill.
    const { draftId, draftHolder, ...content } = payload;
    const signature = JSON.stringify(content);
    if (lastTry.current?.signature !== signature) lastTry.current = { signature, key: newRequestKey(), billNo: bill.billNo, count: garments.length, total: billTotals(bill, props.current.config).total };
    const { key } = lastTry.current;
    // A changed bill is another order, unless the one before the change was saved after all: the server looks for it
    unsure.current = unsure.current.filter(was => was.billNo === bill.billNo);
    const earlierKeys = unsure.current.map(was => was.key).filter(k => k !== key);
    let res;
    try {
      res = await api.post('/admin/pos/create-order', { ...payload, idempotencyKey: key, ...(earlierKeys.length ? { earlierKeys } : {}) }, pinned);
    } catch (err) {
      if (unanswered(err) && !unsure.current.some(was => was.key === key)) unsure.current.push(lastTry.current);
      throw err;
    }
    lastTry.current = null;
    // The first try had saved it, under a number from before this one was reserved: tags printed since are of no use
    const was = draftId && numberOf(res) !== bill.draft.orderNumber ? bill.draft.orderNumber : null;
    const order = {
      ...res.data,
      count: res.data.garments?.length || garments.length,
      tagsPrinted: !was && garments.every(g => g.printedSeq),
      tagNote: was && bill.printedTags.length ? `This bill was already saved as #${numberOf(res)}. Take off the tags printed with #${was} and print the tags again.` : null,
      printNote: null,
      at: Date.now(),
    };
    if (was) release(bill.draft);
    dispatch({ type: 'saved', order });
    if (res.message === 'Order already created') toast.success('This bill was already saved');
    else toast.success(alive.current ? 'Bill saved' : `Bill saved as order #${order.booking?.orderNumber}`);
    heldChanged();
    return order;
  };

  const printNote = (text) => dispatch({ type: 'savedInfo', changes: { printNote: text } });

  const payFailed = async (err) => {
    const code = draftCode(err);
    if (noteElsewhere(err)) return;
    if (code === 'DRAFT_GONE') {
      const hadTags = get().printedTags.length > 0;
      try {
        const fresh = await renewDraft();
        toast.error(`The order number was no longer free, so this bill is now #${fresh.orderNumber}. ${hadTags ? 'Print the tags again, then' : 'Please'} press Pay & print again.`, { duration: 8000 });
      } catch { toast.error('The order number was no longer free. Press Pay & print again to save the bill under a new one.', { duration: 8000 }); }
      return;
    }
    const offline = unanswered(err);
    toast.error(offline
      ? 'No answer from the server. Check the connection and press Pay & print again: the bill is never saved twice.'
      : errMsg(err, 'The bill could not be saved'), offline ? { duration: 8000 } : undefined);
  };

  /**
   * Save the order and open its invoice. Called inside the click or key press. Returns the problem that stopped it
   * ({ field, message, key? }), null when the order was saved, false when the server refused it or it is running.
   */
  const pay = ({ paperSize } = {}) => {
    const bill = get();
    if (isElsewhere(bill.notice)) return Promise.resolve(false);
    if (busyRef.current) return run('save'); // not started: says what it is waiting for
    if (!props.current.config) return Promise.resolve({ field: 'config', message: 'The store\'s prices and GST settings are not loaded yet. Try again in a moment.' });
    const problem = billProblem(bill, { totals: billTotals(bill, props.current.config), services: props.current.services, ready: readyOf(bill), today: istDay(), phoneProblem: (phone) => (isCounterPhone(phone) ? null : COUNTER_NEEDED) });
    if (problem) return Promise.resolve(problem);
    return run('save', async () => {
      let order = null;
      let asked = false;
      const NO_INVOICE = new Error('no invoice');
      try {
        await openPrintWindow(async () => {
          asked = true;
          order = await send();
          if (!order.invoiceId) throw NO_INVOICE; // the panel offers the browser receipt instead
          return paperSize || !order.links?.invoice ? invoiceLink(order.invoiceId, { size: paperSize || undefined }) : order.links.invoice;
        });
        return null;
      } catch (err) {
        if (order) { // saved; only the print window went wrong
          if (err !== NO_INVOICE) printNote('The invoice did not open. Use Print invoice below.');
          return null;
        }
        if (asked) { await payFailed(err); return false; }
        // Pop-ups are blocked: the bill is saved all the same
        try {
          await send();
          printNote('The browser blocked the print window. Allow pop-ups for this site, then use Print invoice below.');
          return null;
        } catch (sendErr) { await payFailed(sendErr); return false; }
      } finally {
        // The page was left while the bill was being saved, and it failed: keep the bill on the server
        if (!alive.current && get().garments.length) leave.current();
      }
    });
  };

  // ---- The saved order ----
  const newBill = () => { if (get().saved && !busyRef.current) dispatch({ type: 'reset' }); };
  const printSavedInvoice = async (size) => {
    const id = get().saved?.invoiceId;
    if (!id) return;
    try {
      await openPrintWindow(() => invoiceLink(id, { size: size || undefined }));
      dispatch({ type: 'savedInfo', changes: { printNote: null } });
    } catch (err) { toast.error(errMsg(err, 'Could not open the invoice')); }
  };
  const printSavedTags = (size) => run('tags', async () => {
    const { saved, billNo } = get();
    const id = saved?.booking?.id;
    if (!id || !saved.garments?.length) return false;
    try {
      await openPrintWindow(async () => {
        const res = await api.post(`/admin/bookings/${id}/tags/print`, { size: size || undefined, reason: saved.tagsPrinted ? /* i18n-ignore */ 'Reprint from the counter' : undefined }, pinned);
        if (get().billNo === billNo) dispatch({ type: 'savedInfo', changes: { tagsPrinted: true, tagNote: null } });
        return res.data.url;
      });
      return true;
    } catch (err) { toast.error(errMsg(err, 'Could not open the tags')); return false; }
  });

  // ---- Leaving the page ----
  const leave = useRef(null);
  leave.current = async () => {
    const bill = get();
    if (['save', 'hold', 'resume', 'clear'].includes(busyRef.current) && bill.garments.length) {
      // pay() and resume() look after the bill themselves; hold is doing it already
      if (busyRef.current !== 'save' || alive.current) return;
    }
    if (isElsewhere(bill.notice)) return;
    if (!bill.garments.length) {
      if (bill.draft.id) release(bill.draft);
      return;
    }
    let problem = null;
    for (const wait of [0, 3000, 10000, 30000, 60000, 120000]) {
      if (wait) await pause(wait);
      try {
        const draft = await putOnHold();
        toast(`Bill #${draft.orderNumber} was put on hold`);
        problem = null;
      } catch (err) { problem = err; }
      if (!problem || !unanswered(problem)) break;
      if (!wait) toast('No connection. The bill you left is put on hold as soon as the server answers: keep this tab open.', { duration: 8000 });
    }
    heldChanged(); // the billing page may be open again already
    if (problem) {
      const kept = autosave.current.saved ? ' It is in the list of waiting bills as it was last saved: check it there.' : '';
      toast.error(`The bill you left could not be put on hold. ${errMsg(problem, '')}${kept}`, { duration: 10000 });
    }
  };
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      clearTimeout(autosave.current.timer);
      if (!busyRef.current || busyRef.current === 'tags') leave.current();
    };
  }, []);

  // Signing out: the bill goes on hold while there is still a session to do it with
  const signOut = useRef(null);
  signOut.current = async () => {
    if (busyRef.current) { toast('One moment, the bill is being saved.', { id: 'pos-busy' }); return false; }
    const { garments: pieces, draft, notice } = get();
    if (isElsewhere(notice)) return true;
    if (pieces.length) {
      if (await hold() || isElsewhere(get().notice)) return true;
      if (!await ask({ title: 'Sign out anyway?', text: 'The bill could not be put on hold. Changes made just now may be lost.', action: 'Sign out', danger: true })) return false;
    } else if (draft.id) {
      await within(api.delete(`/admin/pos/drafts/${draft.id}`, { ...pinned, params: { holder: draft.holder } }).catch(() => {}), 3000);
    }
    dispatch({ type: 'reset' }); // nothing left to do once the session is gone
    return true;
  };
  useEffect(() => onBeforeSignOut(() => signOut.current()), []);

  // Garments added while the store's service prices could not be loaded: priced as soon as they are there
  useEffect(() => {
    if (!config || isElsewhere(state.notice)) return;
    state.garments.filter(g => g.priceUnsure).forEach((g) => {
      const price = priceFor(g.itemId, g.serviceId);
      edit({ type: 'update', key: g.key, changes: { priceUnsure: false, ...(price === null ? {} : g.kg ? weighed(g.kg, price) : { price }) } });
    });
  }, [config, busy]);

  // Closing or reloading the tab: the browser asks first
  const unsaved = state.garments.length > 0 && !isElsewhere(state.notice);
  useEffect(() => {
    if (!unsaved) return undefined;
    const ask = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [unsaved]);

  // The bill is kept on the server while it is made (a moment after the last change), so a closed browser or a lost
  // session can't lose it, nor leave numbered garments without their bill
  useEffect(() => {
    if (!state.draft.id || !state.garments.length || isElsewhere(state.notice) || busy) return undefined;
    const keep = autosave.current;
    keep.timer = setTimeout(keepBill, 1500);
    return () => clearTimeout(keep.timer);
  }, [state.garments, state.customer, state.note, state.discount, state.payment, state.ready, state.printedTags, state.draft.id, state.notice, busy]);

  const totals = useMemo(() => billTotals(state, config), [state.garments, state.discount, config]);
  // What the lines show: each garment with its number, and the tag text once the order number is known
  const garments = useMemo(() => {
    const seqs = sequencesOf(state.garments, state.printedTags);
    return state.garments.map((g, i) => ({ ...g, seq: seqs[i], tag: state.draft.orderNumber ? tagText(state.draft.orderNumber, seqs[i]) : null }));
  }, [state.garments, state.printedTags, state.draft.orderNumber]);

  return {
    ...state,
    garments,
    totals,
    busy,
    locked: ['hold', 'save', 'resume', 'clear'].includes(busy),
    ready: readyOf(state),
    latest: get,
    actions: {
      add, addCustom, addWeighed, copy, setPrice, setWeight, updateGarment, setService, remove, select, selectStep, set,
      hold, clear, resume, printTags, pay, newBill, printSavedInvoice, printSavedTags,
      dismissNotice: () => dispatch({ type: 'notice', notice: null }),
    },
  };
}
