import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { HiOutlineBell, HiX } from 'react-icons/hi';
import api, { readLocationId } from '../api/axios';
import { useLocations } from './LocationContext';

const POLL_MS = 30000; // while the tab is visible
const HIDDEN_POLL_MS = 60000; // while it is in the background
const FETCH = 20; // rows looked at per poll (to spot arrivals)
const SHOWN = 5; // rows the bell shows
const LATE_MS = 2 * 60 * 1000; // an unseen order this much older than the newest seen still counts (late commits, equal times)
const SEEN_MAX = 1000; // past this the seen ids start over from the current rows (the time check keeps old ones quiet)
const SOUND_KEY = 'nclean_order_sound';
const ANNOUNCED_KEY = 'nclean_announced_orders'; // { orderId: when } shared by the open admin tabs
const ANNOUNCED_TTL = 5 * 60 * 1000;
const ANNOUNCED_MAX = 50;
const TOAST_ID = 'new-orders-alert';
const TOAST_MS = 8000;
// Shared by the open admin tabs, so only one rings at a time and an answer in any of them stops it:
const RING_KEY = 'nclean_ringing'; // { tab, until (ms), ids }: the tab ringing now (until 0: it stopped)
const RING_STOP_KEY = 'nclean_ring_stop'; // { at, ids (null: all) }: someone answered the ring for these orders
const ORDERS_CHANGED_KEY = 'nclean_orders_changed'; // a page changed an order: a ringing tab looks again now
const TAB_ID = Math.random().toString(36).slice(2); // this tab, in those messages

// The new-order ring: like a phone, "ring-ring", a pause, again, until someone answers or this long has passed.
// An order still waiting for its online payment (often a checkout the customer left) rings one round only.
const RING_MS = 60 * 1000;
const RING_CYCLE = 2.6; // s: two rings and the pause after them
const RING_ROUNDS = Math.ceil(RING_MS / 1000 / RING_CYCLE);
const RING_STARTS = [0, 0.6]; // s into a cycle: when each ring starts
const RING_LEN = 0.45; // s: one ring
const TRILL = [1046.5, 1318.5]; // Hz: the two notes a ring trills between (C6, E6), like a phone's ringer
const TRILL_STEP = 0.05; // s on each note
const RING_VOLUME = 0.16;

// What useNewOrders() gives outside the provider, or when it is turned off (no polling, no sound)
const DEFAULT_VALUE = Object.freeze({
  count: 0,
  latest: [],
  refresh: async () => {},
  soundOn: false,
  toggleSound: () => {},
  ringing: false,
  silence: () => {},
  ordersChanged: async () => {},
});

const NewOrdersContext = createContext(DEFAULT_VALUE);

/** When an order was placed, in ms (0 when unknown) */
export const orderTime = (order) => {
  const t = Date.parse(order?.createdAt || order?.created_at || '');
  return Number.isFinite(t) ? t : 0;
};

const readSoundPref = () => {
  try { return localStorage.getItem(SOUND_KEY) !== '0'; } catch { return true; }
};

const saveSoundPref = (on) => {
  try { localStorage.setItem(SOUND_KEY, on ? '1' : '0'); } catch { /* storage may be blocked */ }
};

/** The store the API client sends for this tab (admins): the tab's pick in the header, 'all' when none */
const tabScope = () => readLocationId() || 'all';

const isHidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';

/** Both lists of orders, each order once (the first list's copy), newest first */
const mergeOrders = (a = [], b = []) => {
  const byId = new Map();
  [...a, ...b].forEach((o) => { if (!byId.has(o.id)) byId.set(o.id, o); });
  return [...byId.values()].sort((x, y) => orderTime(y) - orderTime(x));
};

/**
 * Of these orders, the ones no other admin tab rang for in the last few minutes; they are marked as this tab's,
 * so only one tab rings for an order. Storage that can't be used: every order is this tab's to ring for.
 */
const claimAnnouncements = (orders) => {
  const now = Date.now();
  let announced = {};
  try {
    const raw = JSON.parse(localStorage.getItem(ANNOUNCED_KEY) || '{}');
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      Object.entries(raw).forEach(([id, at]) => {
        if (typeof at === 'number' && now - at < ANNOUNCED_TTL && at - now < ANNOUNCED_TTL) announced[id] = at;
      });
    }
  } catch { announced = {}; }

  const mine = orders.filter(o => !Object.prototype.hasOwnProperty.call(announced, String(o.id)));
  if (!mine.length) return mine;
  mine.forEach((o) => { announced[String(o.id)] = now; });
  const kept = Object.entries(announced).sort((a, b) => b[1] - a[1]).slice(0, ANNOUNCED_MAX);
  try { localStorage.setItem(ANNOUNCED_KEY, JSON.stringify(Object.fromEntries(kept))); } catch { /* storage may be blocked */ }
  return mine;
};

const readJson = (key) => {
  try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; }
};
const writeJson = (key, value) => {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage may be blocked */ }
};

/** Do these answered order ids (null: all) cover every order in `ids`? */
const covers = (answered, ids) => !answered || [...ids].every(id => answered.includes(id));

/** One ring into `out` at t0: a fast trill between two notes (a soft sine with a little triangle for an edge) */
const scheduleRingBurst = (ctx, out, t0, nodes) => {
  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, t0);
  env.gain.exponentialRampToValueAtTime(1, t0 + 0.015);
  env.gain.setValueAtTime(1, t0 + RING_LEN - 0.05);
  env.gain.exponentialRampToValueAtTime(0.0001, t0 + RING_LEN);
  env.connect(out);
  [['sine', 1], ['triangle', 0.35]].forEach(([type, level]) => {
    const osc = ctx.createOscillator();
    const mix = ctx.createGain();
    osc.type = type;
    const steps = Math.ceil(RING_LEN / TRILL_STEP);
    for (let i = 0; i < steps; i += 1) osc.frequency.setValueAtTime(TRILL[i % 2], t0 + i * TRILL_STEP);
    mix.gain.value = level;
    osc.connect(mix);
    mix.connect(env);
    osc.start(t0);
    osc.stop(t0 + RING_LEN + 0.02);
    nodes.push(osc);
  });
};

/**
 * `cycles` rounds of "ring-ring" and a pause, all put on the audio clock now (so a background tab, whose timers the
 * browser slows down, still rings on time). Returns what stopRingSound needs, and when the last ring ends.
 */
const scheduleRing = (ctx, cycles) => {
  const master = ctx.createGain();
  master.gain.value = RING_VOLUME;
  master.connect(ctx.destination);
  const nodes = [];
  const start = ctx.currentTime + 0.03;
  for (let c = 0; c < cycles; c += 1) {
    RING_STARTS.forEach((offset) => scheduleRingBurst(ctx, master, start + c * RING_CYCLE + offset, nodes));
  }
  const last = RING_STARTS[RING_STARTS.length - 1];
  return { ctx, master, nodes, endsAt: start + (cycles - 1) * RING_CYCLE + last + RING_LEN };
};

/** Fade a ring out quickly (no click) and stop what's left of it */
const stopRingSound = (ring) => {
  if (!ring) return;
  try {
    const now = ring.ctx.currentTime;
    const g = ring.master.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(0, now + 0.06);
    ring.nodes.forEach((osc) => { try { osc.stop(now + 0.08); } catch { /* already stopped */ } });
    setTimeout(() => { try { ring.master.disconnect(); } catch { /* ignore */ } }, 300);
  } catch { /* audio must never break the panel */ }
};

/**
 * New orders for the store picked in the header: app orders the store has not scheduled a pickup for yet (pending
 * payment, or confirmed online orders). Gives the count and the latest few, refreshed every 30 s while the tab is
 * visible (every 60 s in the background), right away when it becomes visible again and when the store changes.
 * Orders that arrive after the first look at a store pop a toast in every admin tab that sees them (a tab in the
 * background holds it for when the admin comes back) and, if sound is on, ring like a phone, from one tab at a time.
 * The ring goes on until someone answers it in any admin tab (opens the order, the toast or the bell, closes the
 * toast, turns the sound off), this tab switches store, the orders stop being new (e.g. accepted), or RING_MS has
 * passed. While it rings every admin tab's bell shakes, and a visible tab keeps its toast up.
 * Pages call refresh() to look again, and ordersChanged() after they change an order.
 */
export function NewOrdersProvider({ enabled = true, children }) {
  // Turned off (e.g. Workshop Staff, who can't accept orders): no polling, no toast, no ring; pages still get the
  // same functions, as no-ops. The role can't change without signing in again, so this never switches mid-session.
  if (!enabled) return <NewOrdersContext.Provider value={DEFAULT_VALUE}>{children}</NewOrdersContext.Provider>;
  return <NewOrdersWatcher>{children}</NewOrdersWatcher>;
}

function NewOrdersWatcher({ children }) {
  // isManager: bound to one store (every branch role, see LocationContext)
  const { selectedId, isManager } = useLocations() || {};
  const scope = selectedId || 'all';
  const navigate = useNavigate();

  const [count, setCount] = useState(0);
  const [latest, setLatest] = useState([]);
  const [soundOn, setSoundOn] = useState(readSoundPref);
  const [ringingHere, setRingingHere] = useState(false);
  const [ringingElsewhere, setRingingElsewhere] = useState(false);

  const seq = useRef(0); // id of the newest request: only its answer is used
  const alive = useRef(false);
  const scopeRef = useRef(scope);
  const managerRef = useRef(!!isManager); // a branch user (any branch role): its store never changes in the tab
  // For the store being watched: ids already seen (null: no successful look yet), the newest order time seen, and
  // the orders seen still waiting for their online payment (they ring fully once it comes through)
  const tracker = useRef({ scope: null, seen: null, newest: 0, unpaid: new Set() });
  // { orders, plus }: what arrived while the tab was hidden, shown again (if still new) when the admin comes back
  const heldAlert = useRef(null);
  // { orders, plus }: what a toast kept up (until opened or closed) shows now
  const shownAlert = useRef(null);
  const soundRef = useRef(soundOn);
  const navRef = useRef(navigate);
  const audioRef = useRef(null);
  const onAudioState = useRef(() => {});
  // The ring playing in this tab: { ctx, master, nodes, endsAt, at, loud, ids (orders it rings for), scope }
  const ringRef = useRef(null);
  const ringTimer = useRef(null);
  const previewRef = useRef(null); // the one round played when the sound is turned on
  const stopCount = useRef(0); // goes up at every stop: a ring still waiting for the audio to start is then dropped
  // Another admin tab's ring: { until (ms), loud, ids }
  const remoteRef = useRef(null);
  const remoteTimer = useRef(null);
  const silenceRef = useRef(() => {});
  const afterRingEnds = useRef(() => {});
  // The last ordinary (8 s) toast: kept up after all if another tab starts a long ring for its orders meanwhile
  const lastAlert = useRef(null);

  navRef.current = navigate;
  managerRef.current = !!isManager;

  const getAudio = useCallback(() => {
    try {
      if (!audioRef.current || audioRef.current.state === 'closed') {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return null;
        const ctx = new Ctx();
        audioRef.current = ctx;
        try { ctx.addEventListener('statechange', () => onAudioState.current(ctx)); } catch { /* old browsers */ }
      }
      return audioRef.current;
    } catch {
      return null;
    }
  }, []);

  /** Is this tab ringing right now? */
  const isRinging = useCallback(() => {
    const ring = ringRef.current;
    if (!ring) return false;
    try { return ring.ctx.state !== 'closed' && ring.ctx.currentTime < ring.endsAt; } catch { return false; }
  }, []);

  /** Is a long ring (one that keeps toasts up) going, here or in another admin tab? */
  const ringingLoud = useCallback(() => (
    (isRinging() && ringRef.current.loud) || (!!remoteRef.current && remoteRef.current.loud && Date.now() < remoteRef.current.until)
  ), [isRinging]);

  /** Tell the other admin tabs this tab rings now, for these orders, until when */
  const shareRing = useCallback((ring) => {
    const left = Math.max(0, (ring.endsAt - ring.ctx.currentTime) * 1000);
    writeJson(RING_KEY, { tab: TAB_ID, at: ring.at, until: Date.now() + left, loud: ring.loud, ids: [...ring.ids] });
  }, []);

  const clearElsewhere = useCallback(() => {
    const had = !!remoteRef.current;
    remoteRef.current = null;
    clearTimeout(remoteTimer.current);
    setRingingElsewhere(false);
    if (had) afterRingEnds.current();
  }, []);

  /** Stop the sound in this tab (its ring and any preview). Other tabs are not told it was answered. */
  const stopRing = useCallback(() => {
    stopCount.current += 1;
    const ring = ringRef.current;
    ringRef.current = null;
    clearTimeout(ringTimer.current);
    setRingingHere(false);
    stopRingSound(ring);
    stopRingSound(previewRef.current);
    previewRef.current = null;
    // No longer ringing here: say so, unless another tab has taken over since
    if (ring && readJson(RING_KEY)?.tab === TAB_ID) writeJson(RING_KEY, { tab: TAB_ID, at: ring.at, until: 0, ids: [] });
    if (ring) afterRingEnds.current();
  }, []);

  // Audio stopped by the browser or the system mid-ring (e.g. the laptop slept): the ring is over, not paused
  onAudioState.current = (ctx) => {
    if (ctx.state !== 'running' && ringRef.current && ringRef.current.ctx === ctx) stopRing();
  };

  /**
   * Ring `rounds` rounds for these orders once audio can play (no orders: a one-off preview). A ring already going
   * here is replaced by the new one and its orders added; a short ring doesn't cut a long one short.
   */
  const playRing = useCallback((orders, rounds) => {
    try {
      // Before any click or key press the browser would refuse (and warn); skip the ring then
      if (!audioRef.current && navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
      const ctx = getAudio();
      if (!ctx) return;
      const asked = stopCount.current;
      const askedScope = scopeRef.current;
      const start = () => {
        // Answered, sound turned off or store switched while the audio was starting
        if (stopCount.current !== asked || !soundRef.current || scopeRef.current !== askedScope) return;
        if (!orders) {
          stopRingSound(previewRef.current);
          previewRef.current = scheduleRing(ctx, rounds);
          return;
        }
        const loud = rounds >= RING_ROUNDS;
        const remote = remoteRef.current && Date.now() < remoteRef.current.until ? remoteRef.current : null;
        if (!loud && remote && remote.loud) return; // a short ring doesn't cut another tab's long ring short
        const prev = isRinging() ? ringRef.current : null;
        // Taking over from a ring here or in another tab: ring for its orders too
        const ids = new Set([...(prev ? prev.ids : []), ...(remote ? remote.ids : []), ...orders.map(o => o.id)]);
        if (prev && prev.loud && !loud) { prev.ids = ids; shareRing(prev); return; }
        stopRingSound(ringRef.current);
        const ring = { ...scheduleRing(ctx, rounds), at: Date.now(), loud, ids, scope: askedScope };
        ringRef.current = ring;
        setRingingHere(true);
        clearElsewhere(); // one ring at a time: a tab that was ringing hears this and stops
        shareRing(ring);
        clearTimeout(ringTimer.current);
        // The sound is timed on the audio clock; this also ends what's left if that clock fell behind (e.g. sleep)
        ringTimer.current = setTimeout(() => {
          if (ringRef.current === ring) stopRing();
        }, Math.max(0, (ring.endsAt - ctx.currentTime) * 1000) + 300);
      };
      if (ctx.state === 'running') { start(); return; }
      const askedAt = Date.now();
      Promise.resolve(ctx.resume())
        .then(() => {
          // Only if the audio could start right away, not a stale ring at the next click
          try { if (ctx.state === 'running' && Date.now() - askedAt < 1000) start(); } catch { /* ignore */ }
        })
        .catch(() => {});
    } catch { /* audio must never break the panel */ }
  }, [clearElsewhere, getAudio, isRinging, shareRing]);

  /**
   * The toast for an alert. `sticky`: it stays up until the admin opens or closes it (while the tab is hidden, and
   * while a long ring goes on). Opening or closing it answers the ring for its orders in every admin tab.
   */
  const showToast = useCallback((alert, sticky) => {
    const { orders, plus } = alert;
    const one = !plus && orders.length === 1 ? orders[0] : null;
    const from = one?.customerName ? ` from ${one.customerName}` : '';
    let message = `${orders.length}${plus ? '+' : ''} new orders`;
    if (one) message = alert.paid?.includes(one.id) ? `Payment received: order #${one.orderNumber}${from}` : `New order #${one.orderNumber}${from}`;
    const to = one ? `/orders?q=${encodeURIComponent(one.orderNumber)}&open=${one.id}` : '/orders?tab=new';
    shownAlert.current = sticky ? alert : null;
    lastAlert.current = sticky ? null : { alert, until: Date.now() + TOAST_MS };
    const answer = (id) => {
      heldAlert.current = null;
      shownAlert.current = null;
      lastAlert.current = null;
      toast.dismiss(id);
      silenceRef.current(plus ? null : orders.map(o => o.id));
    };
    toast((t) => (
      <span className="flex items-start gap-2">
        <button type="button" className="text-left" onClick={() => { answer(t.id); navRef.current(to); }}>
          <span className="block text-sm font-medium text-gray-800">{message}</span>
          <span className="block text-xs text-primary">
            {one ? 'View order' : 'View new orders'}
            {one?.status === 'pending' && <span className="text-amber-700"> · payment pending</span>}
          </span>
        </button>
        <button
          type="button"
          onClick={() => answer(t.id)}
          aria-label="Close"
          title="Close"
          className="-mr-1 p-1 rounded text-gray-400 hover:text-gray-600 hover:bg-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
        >
          <HiX className="w-4 h-4" />
        </button>
      </span>
    ), {
      id: TOAST_ID,
      duration: sticky ? Infinity : TOAST_MS,
      // Bottom right: it can stay up a while, and up top it would cover the bell and the New Order button
      position: 'bottom-right',
      icon: <HiOutlineBell className="w-5 h-5 text-primary flex-shrink-0" />,
    });
  }, []);

  /** A toast kept up here goes away on its own now (if the tab is hidden, when the admin is back: see below) */
  const relaxToast = useCallback(() => {
    const shown = shownAlert.current;
    if (shown && !isHidden() && heldAlert.current !== shown) showToast(shown, false);
  }, [showToast]);

  /** Someone answered the ring for these orders (null: all), here or in another tab */
  const applyAnswer = useCallback((ids) => {
    // Answers add up on a kept-up toast: once all its orders are answered (and no long ring goes on) it goes
    const shown = shownAlert.current;
    if (shown) shown.answered = !ids || shown.answered === 'all' ? 'all' : new Set([...(shown.answered || []), ...ids]);
    const ring = ringRef.current;
    if (ring) {
      if (covers(ids, ring.ids)) stopRing();
      else { ids.forEach(id => ring.ids.delete(id)); shareRing(ring); }
    }
    const remote = remoteRef.current;
    if (remote) {
      if (covers(ids, remote.ids)) clearElsewhere();
      else ids.forEach(id => remote.ids.delete(id));
    }
    afterRingEnds.current();
  }, [clearElsewhere, shareRing, stopRing]);

  // A ring ended (or was answered), here or in another tab: a kept-up toast whose orders have all been answered
  // goes on its own. One nobody answered stays up as a reminder.
  afterRingEnds.current = () => {
    const shown = shownAlert.current;
    if (!shown || !shown.answered || ringingLoud()) return;
    if (shown.answered === 'all' || shown.orders.every(o => shown.answered.has(o.id))) relaxToast();
  };

  /** The admin answered the ring (for these orders; none given: all): stop it in every admin tab */
  const silence = useCallback((ids = null) => {
    const list = Array.isArray(ids) ? ids.filter(id => id != null) : null;
    applyAnswer(list);
    writeJson(RING_STOP_KEY, { at: Date.now(), ids: list });
  }, [applyAnswer]);
  silenceRef.current = silence;

  /**
   * Could this tab ring now? A tab in the background only if its audio is already running (it can't start it); a
   * visible one also once the page has had a click or key press (playRing starts the audio then).
   */
  const canRing = useCallback(() => {
    try {
      if (!soundRef.current) return false;
      if (audioRef.current && audioRef.current.state === 'running') return true;
      if (isHidden()) return false;
      return !(navigator.userActivation && !navigator.userActivation.hasBeenActive);
    } catch {
      return false;
    }
  }, []);

  /**
   * Tell the admin about orders that arrived; rows are the fresh look (newest first) and total all new orders.
   * A visible tab always shows the toast, with any orders it held while hidden or shows already that are still new
   * (none left and nothing arrived: the held toast goes). A hidden tab adds them to what it holds and shows that
   * until the admin is back. The cross-tab claim only decides which tab rings, and a tab claims orders only if it
   * can ring, so a background tab whose audio is off leaves the ring to a tab that can play it. Orders still waiting
   * for the online payment ring one round only.
   */
  const announce = useCallback((arrivedNew, rows, total, paidNow = []) => {
    const hidden = isHidden();
    const held = heldAlert.current;
    const arrived = mergeOrders(arrivedNew, paidNow);
    if (!arrived.length && (hidden || !held)) return;
    const paid = paidNow.map(o => o.id);
    // An order whose payment just came through is announced (and claimed) again, apart from its first time
    const claims = [...arrivedNew, ...paidNow.map(o => ({ id: `${o.id}:paid` }))];
    const ring = arrived.length > 0 && canRing() && claimAnnouncements(claims).length > 0;
    const loud = paid.length > 0 || arrivedNew.some(o => o.status !== 'pending');
    // Every row looked at is new and there are more: say "20+"
    const plusOf = (orders) => rows.length > 0 && orders.length >= rows.length && total > rows.length;
    if (hidden) {
      const alert = { orders: mergeOrders(arrived, held?.orders), plus: !!held?.plus || plusOf(arrived), paid: [...(held?.paid || []), ...paid] };
      heldAlert.current = alert;
      showToast(alert, true);
    } else {
      heldAlert.current = null;
      // With the orders a toast kept up already shows (so a second order makes it "2 new orders")
      const shown = shownAlert.current;
      const showing = shown ? shown.orders : [];
      const keep = new Set([...arrived, ...(held ? held.orders : []), ...showing].map(o => o.id));
      const orders = rows.filter(o => keep.has(o.id)); // the held and shown ones only if still new
      // Kept up while a long ring goes on, and a reminder already kept up here stays up (a held one goes: seen now)
      const sticky = (ring && loud) || ringingLoud() || (!!shown && shown !== held);
      const alert = { orders, plus: plusOf(orders), paid: [...(held?.paid || []), ...(shown?.paid || []), ...paid] };
      if (shown && shown.answered) alert.answered = shown.answered;
      if (orders.length) showToast(alert, sticky);
      else { shownAlert.current = null; toast.dismiss(TOAST_ID); }
    }
    if (ring) playRing(arrived, loud ? RING_ROUNDS : 1);
  }, [canRing, playRing, ringingLoud, showToast]);

  const refresh = useCallback(() => {
    const id = ++seq.current;
    const reqScope = scopeRef.current;
    return api.get('/bookings', { params: { stage: 'new', limit: FETCH, page: 1 } })
      .then((res) => {
        if (!alive.current || id !== seq.current || reqScope !== scopeRef.current) return;
        // This tab's store was switched while the request was out and the switch has not reached this provider
        // yet: the rows may be the other store's. Skipped for branch users (manager, counter staff): their scope is
        // their own store, which the tab's remembered pick (an owner's earlier pick, or none) need not match.
        if (!managerRef.current && tabScope() !== reqScope) return;
        const data = res?.data || {};
        const rows = (Array.isArray(data.bookings) ? data.bookings : [])
          .slice()
          .sort((a, b) => orderTime(b) - orderTime(a));
        const total = Number(data.total) || 0;
        setCount(total);
        setLatest(rows.slice(0, SHOWN));

        const stillNew = new Set(rows.map(o => o.id));
        // Every order the ring is for has been dealt with (accepted, cancelled…): stop it
        const ring = ringRef.current;
        if (ring && ring.scope === reqScope && ring.ids.size && ![...ring.ids].some(i => stillNew.has(i))) stopRing();
        // A toast kept up for orders that are no longer new goes
        const shown = shownAlert.current;
        if (shown && !shown.orders.some(o => stillNew.has(o.id))) {
          if (heldAlert.current === shown) heldAlert.current = null;
          shownAlert.current = null;
          toast.dismiss(TOAST_ID);
        }

        const newest = rows.reduce((max, o) => Math.max(max, orderTime(o)), 0);
        const track = tracker.current;
        let arrived = [];
        let paidNow = [];
        if (track.scope !== reqScope || !track.seen) {
          // First look at this store: only remember what is there
          tracker.current = {
            scope: reqScope,
            seen: new Set(rows.map(o => o.id)),
            newest,
            unpaid: new Set(rows.filter(o => o.status === 'pending').map(o => o.id)),
          };
        } else {
          // Seen waiting for the online payment, and now paid: a real order now (it rang one round before)
          paidNow = rows.filter(o => track.unpaid.has(o.id) && o.status !== 'pending' && o.paymentStatus === 'paid');
          paidNow.forEach(o => track.unpaid.delete(o.id));
          if (track.unpaid.size > SEEN_MAX) track.unpaid = new Set();
          rows.forEach((o) => { if (o.status === 'pending') track.unpaid.add(o.id); });
          // New: not seen before and placed no earlier than a little before the newest order seen so far (an old
          // order that only moved up into the rows looked at is not news)
          const floor = track.newest - LATE_MS;
          arrived = rows.filter(o => o.id != null && !track.seen.has(o.id) && orderTime(o) >= floor);
          if (track.seen.size + rows.length > SEEN_MAX) track.seen = new Set();
          rows.forEach(o => track.seen.add(o.id));
          if (newest > track.newest) track.newest = newest;
        }
        announce(arrived, rows, total, paidNow.filter(o => !arrived.some(a => a.id === o.id)));
      })
      .catch(() => {
        // Keep what we have; the next poll tries again. Orders held while the tab was hidden can't be checked
        // now: show them again as they were, as before
        if (!alive.current || id !== seq.current || isHidden() || !heldAlert.current) return;
        const alert = heldAlert.current;
        heldAlert.current = null;
        showToast(alert, ringingLoud());
      });
  }, [announce, ringingLoud, showToast, stopRing]);

  /** After a page changes an order: look again here, and have a ringing tab look again too (it may be answered) */
  const ordersChanged = useCallback(() => {
    writeJson(ORDERS_CHANGED_KEY, Date.now());
    return refresh();
  }, [refresh]);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; seq.current += 1; };
  }, []);

  // A store change in this tab starts over: clear, look again, and take a new baseline (never alert for the switch
  // itself; a held or kept-up alert and a ring were the other store's)
  useEffect(() => {
    scopeRef.current = scope;
    tracker.current = { scope, seen: null, newest: 0, unpaid: new Set() };
    stopRing();
    if (heldAlert.current || shownAlert.current) {
      heldAlert.current = null;
      shownAlert.current = null;
      toast.dismiss(TOAST_ID);
    }
    setCount(0);
    setLatest([]);
    refresh();
  }, [scope, refresh, stopRing]);

  // Every 30 s while the tab is visible, every 60 s in the background, and right away when it becomes visible again
  useEffect(() => {
    let timer = null;
    let stopped = false;
    const schedule = () => {
      clearTimeout(timer);
      if (stopped) return;
      timer = setTimeout(tick, isHidden() ? HIDDEN_POLL_MS : POLL_MS);
    };
    function tick() {
      refresh();
      schedule();
    }
    const onVisibility = () => {
      if (isHidden()) return; // the running timer fires as planned; the one after it waits longer
      // A toast kept up while away (nothing held, no long ring going): seen now, so it goes on its own
      if (shownAlert.current && !heldAlert.current && !ringingLoud()) showToast(shownAlert.current, false);
      // Back: look again first; that answer shows what arrived while away and is still new (see announce)
      refresh();
      schedule();
    };
    schedule();
    document.addEventListener('visibilitychange', onVisibility);
    return () => { stopped = true; clearTimeout(timer); document.removeEventListener('visibilitychange', onVisibility); };
  }, [refresh, ringingLoud, showToast]);

  // Browsers keep audio off until the user clicks or types: wake it then (while sound is on). The listeners stay, so
  // audio that the browser stops later (e.g. after sleep) is woken again by the next click.
  useEffect(() => {
    const events = ['pointerdown', 'pointerup', 'keydown'];
    function unlock() {
      if (!soundRef.current) return; // turning sound on is itself a click, and wakes it then
      try {
        const ctx = getAudio();
        if (!ctx || ctx.state === 'running') return;
        Promise.resolve(ctx.resume()).catch(() => {});
      } catch { /* audio must never break the page */ }
    }
    events.forEach(ev => document.addEventListener(ev, unlock, true));
    return () => events.forEach(ev => document.removeEventListener(ev, unlock, true));
  }, [getAudio]);

  // Another admin tab rings, stops ringing, was answered, changed an order, or turned the sound off or on
  useEffect(() => {
    const ringElsewhere = (shared) => {
      if (!shared || shared.tab === TAB_ID) return;
      if (!(Number(shared.until) > Date.now())) { clearElsewhere(); return; }
      const mine = isRinging() ? ringRef.current : null;
      if (mine) {
        // Two rings at once: a long one beats a short one, then the later one wins (ties: the larger tab id). The
        // winner says so again so every tab agrees; the other stops (its toast stays up for its orders).
        const keep = mine.loud !== !!shared.loud
          ? mine.loud
          : (mine.at !== shared.at ? mine.at > shared.at : TAB_ID > shared.tab);
        if (keep) { shareRing(mine); return; }
      }
      if (ringRef.current) stopRing();
      const ids = Array.isArray(shared.ids) ? shared.ids : [];
      remoteRef.current = { until: Number(shared.until), loud: !!shared.loud, ids: new Set(ids) };
      setRingingElsewhere(true);
      clearTimeout(remoteTimer.current);
      remoteTimer.current = setTimeout(() => {
        remoteRef.current = null;
        setRingingElsewhere(false);
        afterRingEnds.current();
      }, Math.max(0, Number(shared.until) - Date.now()) + 300);
      // An ordinary toast here for these orders, about to go: it stays up while the long ring goes on
      const last = lastAlert.current;
      if (shared.loud && !isHidden() && !shownAlert.current && last && Date.now() < last.until
        && last.alert.orders.some(o => ids.includes(o.id))) showToast(last.alert, true);
    };
    // A ring already going in another tab when this one opens
    ringElsewhere(readJson(RING_KEY));

    const onStorage = (e) => {
      // Each message is read from its own event (a later one may already be in storage)
      const parse = () => { try { return JSON.parse(e.newValue || 'null'); } catch { return null; } };
      if (e.key === RING_KEY) { ringElsewhere(parse()); return; }
      if (e.key === RING_STOP_KEY) {
        const msg = parse();
        applyAnswer(Array.isArray(msg?.ids) ? msg.ids : null);
        return;
      }
      if (e.key === ORDERS_CHANGED_KEY) {
        if (ringRef.current || shownAlert.current || remoteRef.current) refresh();
        return;
      }
      if (e.key !== SOUND_KEY) return;
      const on = e.newValue !== '0';
      soundRef.current = on;
      setSoundOn(on);
      if (!on) { stopRing(); clearElsewhere(); relaxToast(); }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [applyAnswer, clearElsewhere, isRinging, refresh, relaxToast, shareRing, showToast, stopRing]);

  // Closing the tab while it rings: the other tabs stop showing the ring
  useEffect(() => {
    const onHide = () => {
      const ring = ringRef.current;
      if (ring && readJson(RING_KEY)?.tab === TAB_ID) writeJson(RING_KEY, { tab: TAB_ID, at: ring.at, until: 0, ids: [] });
    };
    window.addEventListener('pagehide', onHide);
    return () => window.removeEventListener('pagehide', onHide);
  }, []);

  // The panel goes away (e.g. logout): the sound stops, and nothing of the alert stays on the login page
  useEffect(() => () => {
    clearTimeout(ringTimer.current);
    clearTimeout(remoteTimer.current);
    const ring = ringRef.current;
    if (ring && readJson(RING_KEY)?.tab === TAB_ID) writeJson(RING_KEY, { tab: TAB_ID, at: ring.at, until: 0, ids: [] });
    ringRef.current = null;
    previewRef.current = null;
    remoteRef.current = null;
    heldAlert.current = null;
    shownAlert.current = null;
    toast.dismiss(TOAST_ID);
    try { audioRef.current?.close?.()?.catch?.(() => {}); } catch { /* ignore */ }
    audioRef.current = null;
  }, []);

  const toggleSound = useCallback(() => {
    const next = !soundRef.current;
    soundRef.current = next;
    setSoundOn(next);
    saveSoundPref(next); // the other tabs follow (and stop ringing when it's turned off)
    if (next) playRing(null, 1); // one round to hear it, and the click lets the browser start audio
    else { stopRing(); clearElsewhere(); relaxToast(); }
  }, [clearElsewhere, playRing, relaxToast, stopRing]);

  const ringing = ringingHere || ringingElsewhere;
  const value = useMemo(
    () => ({ count, latest, refresh, soundOn, toggleSound, ringing, silence, ordersChanged }),
    [count, latest, refresh, soundOn, toggleSound, ringing, silence, ordersChanged],
  );

  return <NewOrdersContext.Provider value={value}>{children}</NewOrdersContext.Provider>;
}

export const useNewOrders = () => useContext(NewOrdersContext) || DEFAULT_VALUE;
