'use client';
import { useEffect, useState } from 'react';
import { arrivalConditions } from '../../../shared/quality.mjs';
import { canReport, claimDeadline, claimHours, nextStep } from '../../../shared/claim-window.mjs';
import QualityDetails from './QualityDetails';
import { FilePicker, DownloadFile, encodeFile } from './Attachment';

export default function OrderActions({ order, request, refresh }) {
  const [reports, setReports] = useState([]), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const arrived = order.splits.filter(split => split.status === 'DELIVERED');
  const [now, setNow] = useState(null);
  useEffect(() => {
    if (!arrived.length) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, [order._id, arrived.length]);
  const delivered = arrived.flatMap(split => split.items);
  const [selected, setSelected] = useState('');
  const unreported = arrived.filter(split => split.items.some(line => line.batchId && !reports.some(report => report.itemId === line._id)));
  const eligible = unreported.filter(split => canReport(split.deliveredAt, now))
    .flatMap(split => split.items).filter(line => line.batchId && !reports.some(report => report.itemId === line._id));
  const item = eligible.find(item => item._id === selected) || eligible[0];
  async function load() { setReports(await request(`/orders/${order._id}/incidents`)); }
  useEffect(() => { load().catch(err => setError(err.message)); }, [order._id]);
  async function run(fn) { setBusy(true); setError(''); try { await fn(); } catch (err) { setError(err.message); } finally { setBusy(false); } }
  const types = item ? ['DAMAGED_IN_TRANSIT', 'EXPIRED_ON_ARRIVAL', ...(['PREDATOR_MITE', 'TRICHOGRAMMA_CARD'].includes(item.category) ? ['ARRIVED_DEAD'] : item.category === 'PHEROMONE_TRAP' ? ['DEFECTIVE_LURE_OR_TRAP'] : [])] : [];
  return <section>
    {error && <p role="alert">{error}</p>}
    {order.status === 'CANCELLED' && <p>Cancelled: {order.cancellationReason}</p>}
    {order.status === 'PENDING_PAYMENT' && order.payment?.state !== 'AUTHORIZED' && !order.payment?.paymentId && <button disabled={busy} onClick={() => setCancelOpen(!cancelOpen)}>Cancel unpaid order</button>}
    {cancelOpen && order.status === 'PENDING_PAYMENT' && order.payment?.state !== 'AUTHORIZED' && !order.payment?.paymentId && <form onSubmit={event => { event.preventDefault(); const reason = new FormData(event.currentTarget).get('reason'); run(async () => { await request(`/orders/${order._id}/cancel`, { method: 'POST', body: JSON.stringify({ reason }) }); setCancelOpen(false); await refresh(); }); }}>
      <label>Cancellation reason <input name="reason" required maxLength={500} /></label><button disabled={busy}>Confirm cancellation</button><button type="button" disabled={busy} onClick={() => setCancelOpen(false)}>Keep order</button>
    </form>}
    {now && unreported.map(split => {
      const deadline = claimDeadline(split.deliveredAt);
      return <p key={split._id}><strong>{split.supplier}</strong> · {deadline == null
        ? 'Delivery time unavailable. Contact support to report an issue.'
        : canReport(split.deliveredAt, now)
          ? <>Report by <time dateTime={new Date(deadline).toISOString()}>{new Date(deadline).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST</time> ({claimHours} hours after delivery, demo policy).</>
          : 'Reporting window closed. Contact support with the order and batch number.'}</p>;
    })}
    {item && <form key={item._id} onSubmit={event => {
      event.preventDefault(); const data = Object.fromEntries(new FormData(event.currentTarget));
      run(async () => {
        if (data.affectedPacks) data.affectedPacks = Number(data.affectedPacks);
        const upload = await encodeFile(data.upload);
        await request(`/orders/${order._id}/incidents`, { method: 'POST', body: JSON.stringify({ ...data, upload, itemId: item._id }) });
        await load();
      });
    }} style={{ display: 'grid', gap: 10, marginTop: 20 }}><h4>Report a delivery quality issue</h4>
      <label>Delivered item <select value={item._id} onChange={event => setSelected(event.target.value)}>{eligible.map(item => <option key={item._id} value={item._id}>{item.name} · batch {item.batchId || 'unassigned'}</option>)}</select></label>
      <label>Issue <select name="type">{types.map(type => <option key={type}>{type}</option>)}</select></label>
      {arrivalConditions[item.category] && <label>Condition on arrival (optional)
        <select name="condition">
          <option value="">Other or unsure</option>
          {arrivalConditions[item.category].map(value => <option key={value}>{value}</option>)}
        </select>
      </label>}
      {item.quantity > 0 && <label>Affected packs (optional, up to {item.quantity})
        <input name="affectedPacks" type="number" min="1" max={item.quantity} step="1" />
      </label>}
      <label>Description <textarea name="description" required maxLength={2000} /></label>
      <label>Evidence reference (optional) <input name="evidenceReference" maxLength={1000} /></label>
      <FilePicker label="Evidence file (optional)" disabled={busy} />
      <small>Only you and the review team can download this file. Leave out unrelated personal details.</small>
      <button disabled={busy}>Submit quality report</button>
      <p>One report per delivered order item. Refund or replacement requests are reviewed by the team.</p>
    </form>}
    {delivered.some(line => !line.batchId) && <p>Contact support about delivered items without a batch number.</p>}
    {reports.length > 0 && <button disabled={busy} onClick={() => run(load)}>Refresh quality reports</button>}
    {reports.map(report => <article key={report._id}><h4>{report.productName} · {report.type.replaceAll('_', ' ')}</h4><p>Batch {report.batchId} · {report.status.replaceAll('_', ' ')}</p><p>{report.description}</p><QualityDetails report={report} /><DownloadFile file={report.attachment} />{report.resolution && <p>Review: {report.resolution} · {report.outcome.replaceAll('_', ' ')}</p>}<p>{nextStep(report)}</p></article>)}
  </section>;
}
