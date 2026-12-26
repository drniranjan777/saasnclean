import { ltr, named } from '../i18n';
import { askText } from '../components/AskDialog';
import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { HiOutlineSearch, HiOutlinePlus, HiOutlineTrash, HiOutlineCheckCircle, HiOutlineExclamation, HiOutlineArrowLeft } from 'react-icons/hi';
import api from '../api/axios';
import { mediaUrl } from '../api/company';
import { useAuth } from '../hooks/useAuth';
import { errMsg, label, badgeClass, loadCatalogue } from '../utils/billing';
import { can } from '../utils/roles';

const CONDITIONS = ['', 'good', 'stained', 'torn', 'faded', 'button missing', 'damaged'];

/**
 * Branch receiving: count what the partner (or customer) brought in against what was collected,
 * record differences with a reason, and get them approved. Original order and pickup counts are never changed.
 */
export default function ReceivingPage() {
  const { id } = useParams();
  return id ? <ReceivingSheet id={id} /> : <ReceivingQueue />;
}

function ReceivingQueue() {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);

  const search = async (term = q) => {
    setLoading(true);
    try {
      const res = await api.get('/admin/receiving/search', { params: term ? { q: term } : {} });
      setRows(res.data || []);
      if (term && res.data?.length === 1) navigate(`/receiving/${res.data[0].id}`);
    } catch (err) {
      toast.error(errMsg(err, 'Search failed'));
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { search(''); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="max-w-5xl">
      <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
        <div>
          <h2 className="text-2xl font-bold text-gray-800">Branch Receiving</h2>
          <p className="text-sm text-gray-500">Count the clothes that arrive at the store against the pickup. Scan a tag or type an order number, mobile or name.</p>
        </div>
      </div>
      <form onSubmit={(e) => { e.preventDefault(); search(q.trim()); }} className="flex gap-2 mb-4">
        <div className="relative flex-1">
          <HiOutlineSearch className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Order no., mobile, customer, invoice no. or garment tag"
            className="w-full pl-9 pr-3 py-2.5 border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/40" />
        </div>
        <button className="px-4 py-2.5 bg-secondary text-white rounded-lg text-sm font-medium hover:bg-secondary-dark">Search</button>
        {q && <button type="button" onClick={() => { setQ(''); search(''); }} className="px-3 py-2.5 border rounded-lg text-sm">Clear</button>}
      </form>

      <div className="bg-white rounded-xl shadow-sm overflow-hidden">
        <div className="px-4 py-2.5 border-b text-xs font-semibold text-gray-500 uppercase">{q ? 'Results' : 'Waiting to be received or approved'}</div>
        {loading ? <p className="p-6 text-center text-gray-400 text-sm">Loading…</p> : rows.length === 0 ? (
          <p className="p-6 text-center text-gray-400 text-sm">{q ? 'No orders match.' : 'Nothing is waiting. Orders appear here once the partner picks them up.'}</p>
        ) : (
          <div className="divide-y">
            {rows.map(b => (
              <Link key={b.id} to={`/receiving/${b.id}`} className="flex flex-wrap items-center gap-3 px-4 py-3 hover:bg-gray-50">
                <span className="font-semibold text-gray-800">{ltr(`#${b.orderNumber}`)}</span>
                <span className="text-sm text-gray-600">{b.customerName || '—'} · {b.customerPhone || ''}</span>
                <span className="text-xs px-2 py-0.5 rounded-full bg-gray-100 text-gray-600">{label(b.status)}</span>
                {b.verificationStatus && <span className={`text-xs px-2 py-0.5 rounded-full ${badgeClass(b.verificationStatus)}`}>{label(b.verificationStatus)}</span>}
                <span className="text-xs text-gray-400 ml-auto">{label(b.orderSource || b.orderType)} · {b.location?.name || 'No store'}</span>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function ReceivingSheet({ id }) {
  const { user } = useAuth();
  const fromBoard = useLocation().state?.from === 'board'; // opened with a card's "Receive clothes"
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [lines, setLines] = useState({});
  const [extra, setExtra] = useState([]);
  const [note, setNote] = useState('');
  const [catalogue, setCatalogue] = useState([]);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    try {
      const res = await api.get(`/admin/receiving/${id}`);
      setData(res.data);
      setLines(Object.fromEntries(res.data.items.map(i => [i.id, { receivedQuantity: i.receivedQuantity ?? i.expected, condition: i.receiveCondition || '', reason: '', note: i.receiveNote || '' }])));
    } catch (err) {
      toast.error(errMsg(err, 'Could not load the order'));
      navigate('/receiving');
    }
  };
  useEffect(() => { load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (data?.booking?.locationId) loadCatalogue(data.booking.locationId).then(setCatalogue).catch(() => {}); }, [data?.booking?.locationId]);

  const done = ['verified', 'approved', 'discrepancy'].includes(data?.booking?.verificationStatus);
  const totals = useMemo(() => {
    if (!data) return { expected: 0, received: 0, diffs: 0 };
    const expected = data.items.reduce((s, i) => s + (i.expected || 0), 0);
    const received = data.items.reduce((s, i) => s + (Number(lines[i.id]?.receivedQuantity) || 0), 0) + extra.reduce((s, x) => s + (Number(x.receivedQuantity) || 0), 0);
    const diffs = data.items.filter(i => Number(lines[i.id]?.receivedQuantity) !== i.expected).length + extra.length;
    return { expected, received, diffs };
  }, [data, lines, extra]);

  if (!data) return <p className="text-gray-400 text-center py-12">Loading…</p>;
  const { booking } = data;

  const setLine = (itemId, patch) => setLines(prev => ({ ...prev, [itemId]: { ...prev[itemId], ...patch } }));

  const submit = async () => {
    setSaving(true);
    try {
      const res = await api.post(`/admin/receiving/${id}/verify`, {
        lines: data.items.map(i => ({ bookingItemId: i.id, ...lines[i.id], receivedQuantity: Number(lines[i.id].receivedQuantity) })),
        extra: extra.map(x => ({ ...x, receivedQuantity: Number(x.receivedQuantity) })),
        note,
      });
      toast.success(res.message);
      // Counted and nothing to approve: back to the board, where the order now is
      if (fromBoard && res.data?.verificationStatus !== 'discrepancy') { navigate('/orders?stage=progress'); return; }
      await load();
      setExtra([]);
    } catch (err) {
      toast.error(errMsg(err, 'Could not save the count'));
    } finally {
      setSaving(false);
    }
  };

  const approve = async () => {
    const why = await askText({ title: 'Approve the difference?', label: 'Note (optional)', action: 'Approve' });
    if (why === null) return;
    try {
      const res = await api.post(`/admin/receiving/${id}/approve`, { note: why });
      toast.success(res.message);
      load();
    } catch (err) {
      toast.error(errMsg(err, 'Could not approve'));
    }
  };

  const lastReceived = [...(data.history || [])].reverse().find(h => h.type === 'received');

  return (
    <div className="max-w-5xl">
      <Link to={fromBoard ? '/orders?stage=pickup' : '/receiving'} className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700 mb-3"><HiOutlineArrowLeft className="w-4 h-4" />{fromBoard ? 'Orders' : 'Receiving'}</Link>
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div>
          <h2 className="text-2xl font-bold text-gray-800">Order #{booking.orderNumber}</h2>
          <p className="text-sm text-gray-500">{booking.customerName || '—'} · {booking.customerPhone || ''} · {booking.location?.name || 'No store'} · {label(booking.orderSource || booking.orderType)}</p>
        </div>
        <div className="flex flex-wrap gap-2 items-center">
          <span className="text-xs px-2 py-1 rounded-full bg-gray-100 text-gray-600">{label(booking.status)}</span>
          {booking.verificationStatus && <span className={`text-xs px-2 py-1 rounded-full ${badgeClass(booking.verificationStatus)}`}>{label(booking.verificationStatus)}</span>}
          {done && <Link to={`/billing/${booking.id}`} className="px-3 py-1.5 bg-secondary text-white rounded-lg text-sm font-medium">{can(user?.role, 'billing') ? <>Garments &amp; billing →</> : <>Garments &amp; tags →</>}</Link>}
        </div>
      </div>

      {data.pickupReport && (
        <div className="bg-blue-50 border border-blue-100 rounded-xl p-3 mb-4 text-sm text-blue-900 flex flex-wrap gap-x-4 gap-y-1">
          <span><b>Partner count at pickup:</b> {data.pickupReport.count ?? '—'} pieces</span>
          {data.pickupReport.by && <span>by {data.pickupReport.by}</span>}
          {data.pickupReport.edited && <span className="font-medium">· edited by the partner before handover</span>}
          {data.pickupReport.note && <span>“{data.pickupReport.note}”</span>}
          {data.pickupReport.photoUrl && <a href={mediaUrl(data.pickupReport.photoUrl)} target="_blank" rel="noreferrer" className="underline">Photo</a>}
        </div>
      )}

      {booking.verificationStatus === 'discrepancy' && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 mb-4 flex flex-wrap items-center gap-3">
          <HiOutlineExclamation className="w-5 h-5 text-amber-600" />
          <p className="text-sm text-amber-900 flex-1">The pieces received differ from the pickup. {data.requireApproval ? 'The branch manager or the owner must approve before the bill is finalized.' : ''}</p>
          {can(user?.role, 'receiving.approve') && <button onClick={approve} className="px-3 py-1.5 bg-amber-600 text-white rounded-lg text-sm font-medium">Approve difference</button>}
        </div>
      )}

      <div className="bg-white rounded-xl shadow-sm overflow-x-auto mb-4">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-xs text-gray-500 uppercase">
            <tr>
              <th className="text-left px-3 py-2">Garment</th>
              <th className="px-3 py-2">Ordered</th>
              <th className="px-3 py-2">Picked up</th>
              <th className="px-3 py-2 w-28">Received</th>
              <th className="px-3 py-2">Condition</th>
              <th className="text-left px-3 py-2">Reason / note</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {data.items.map(i => {
              const l = lines[i.id] || {};
              const differs = Number(l.receivedQuantity) !== i.expected;
              return (
                <tr key={i.id} className={differs ? 'bg-amber-50/60' : ''}>
                  <td className="px-3 py-2">
                    <p className="font-medium text-gray-800">{named(i.name)}</p>
                    <p className="text-xs text-gray-400">{named(data.services.find(s => s.id === i.serviceId)?.name) || ''}{i.itemNote ? ` · ${i.itemNote}` : ''}</p>
                  </td>
                  <td className="px-3 py-2 text-center">{i.quantity}</td>
                  <td className="px-3 py-2 text-center">{i.pickupQuantity ?? '—'}</td>
                  <td className="px-3 py-2">
                    {done ? <span className="block text-center font-semibold">{i.receivedQuantity}</span> : (
                      <div className="flex items-center gap-1">
                        <button type="button" onClick={() => setLine(i.id, { receivedQuantity: Math.max(0, Number(l.receivedQuantity) - 1) })} className="w-7 h-7 border rounded">−</button>
                        <input type="number" min="0" value={l.receivedQuantity} onChange={(e) => setLine(i.id, { receivedQuantity: e.target.value })} className="w-12 text-center border rounded py-1" aria-label={`${i.name} received`} />
                        <button type="button" onClick={() => setLine(i.id, { receivedQuantity: Number(l.receivedQuantity) + 1 })} className="w-7 h-7 border rounded">+</button>
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    {done ? (i.receiveCondition || '—') : (
                      <select value={l.condition} onChange={(e) => setLine(i.id, { condition: e.target.value })} className="border rounded px-2 py-1 text-sm">
                        {CONDITIONS.map(c => <option key={c} value={c}>{c ? label(c) : '—'}</option>)}
                      </select>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    {done ? <span className="text-gray-500">{i.receiveNote || ''}</span> : (
                      <input value={differs ? l.reason : l.note} onChange={(e) => setLine(i.id, differs ? { reason: e.target.value } : { note: e.target.value })}
                        placeholder={differs ? `Why ${l.receivedQuantity} instead of ${i.expected}? (required)` : 'Note (optional)'}
                        className={`w-full border rounded px-2 py-1 ${differs && (l.reason || '').trim().length < 3 ? 'border-amber-400' : ''}`} />
                    )}
                  </td>
                </tr>
              );
            })}
            {extra.map((x, idx) => (
              <tr key={`x${idx}`} className="bg-blue-50/50">
                <td className="px-3 py-2">
                  <select value={x.itemId || ''} onChange={(e) => {
                    const it = catalogue.find(c => c.id === e.target.value);
                    setExtra(prev => prev.map((p, i2) => i2 === idx ? { ...p, itemId: it?.id || null, name: it?.name || p.name } : p));
                  }} className="border rounded px-2 py-1 text-sm w-full">
                    <option value="">Extra piece (choose)…</option>
                    {catalogue.map(c => <option key={c.id} value={c.id}>{named(c.name)}</option>)}
                  </select>
                </td>
                <td className="px-3 py-2 text-center">0</td>
                <td className="px-3 py-2 text-center">0</td>
                <td className="px-3 py-2"><input type="number" min="1" value={x.receivedQuantity} onChange={(e) => setExtra(prev => prev.map((p, i2) => i2 === idx ? { ...p, receivedQuantity: e.target.value } : p))} className="w-16 text-center border rounded py-1" /></td>
                <td className="px-3 py-2">
                  <select value={x.condition || ''} onChange={(e) => setExtra(prev => prev.map((p, i2) => i2 === idx ? { ...p, condition: e.target.value } : p))} className="border rounded px-2 py-1 text-sm">
                    {CONDITIONS.map(c => <option key={c} value={c}>{c ? label(c) : '—'}</option>)}
                  </select>
                </td>
                <td className="px-3 py-2 flex gap-2">
                  <input value={x.reason} onChange={(e) => setExtra(prev => prev.map((p, i2) => i2 === idx ? { ...p, reason: e.target.value } : p))} placeholder="Why was it not on the pickup? (required)" className="flex-1 border rounded px-2 py-1" />
                  <button onClick={() => setExtra(prev => prev.filter((_, i2) => i2 !== idx))} className="text-red-500" title="Remove"><HiOutlineTrash className="w-4 h-4" /></button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {!done ? (
        <div className="bg-white rounded-xl shadow-sm p-4 flex flex-wrap items-center gap-3">
          <button onClick={() => setExtra(prev => [...prev, { itemId: null, name: '', receivedQuantity: 1, condition: '', reason: '' }])} className="inline-flex items-center gap-1 px-3 py-2 border rounded-lg text-sm"><HiOutlinePlus className="w-4 h-4" />Extra piece</button>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note for this receipt (optional)" className="flex-1 min-w-[12rem] border rounded-lg px-3 py-2 text-sm" />
          <span className="text-sm text-gray-600">Expected <b>{totals.expected}</b> · Received <b>{totals.received}</b>{totals.diffs ? <span className="text-amber-700"> · {totals.diffs} difference{totals.diffs === 1 ? '' : 's'}</span> : <span className="text-green-700"> · all match</span>}</span>
          <button disabled={saving} onClick={submit} className="inline-flex items-center gap-1 px-4 py-2 bg-secondary text-white rounded-lg text-sm font-medium disabled:opacity-50"><HiOutlineCheckCircle className="w-4 h-4" />{saving ? 'Saving…' : 'Confirm receipt'}</button>
        </div>
      ) : (
        <div className="bg-white rounded-xl shadow-sm p-4 text-sm text-gray-600">
          <p className="font-semibold text-gray-700 mb-2">History</p>
          {(data.history || []).map(h => (
            <p key={h.id}>{new Date(h.created_at || h.createdAt).toLocaleString('en-IN')} — {h.type === 'received' ? `Received ${h.itemCount} pieces${h.reason ? ` (${h.reason})` : ''}` : 'Difference approved'}{h.actor?.name ? ` by ${h.actor.name}` : ''}{h.note ? ` · ${h.note}` : ''}</p>
          ))}
          {lastReceived?.details?.lines && (
            <ul className="mt-2 list-disc pl-5">
              {lastReceived.details.lines.filter(l => l.difference !== 0).map((l, i) => <li key={i}>{named(l.name)}: expected {l.expected}, received {l.received} — {l.reason}</li>)}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
