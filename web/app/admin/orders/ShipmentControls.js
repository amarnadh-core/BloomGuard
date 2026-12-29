'use client';
import { useState } from 'react';
export default function ShipmentControls({ order, request, refresh }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const next = { CONFIRMED: 'PACKED', PACKED: 'SHIPPED', SHIPPED: 'DELIVERED' };
  return <section>{error && <p role="alert">{error}</p>}
    {order.status !== 'CANCELLED' && order.payment && order.payment.state !== 'CAPTURED' ? <p>Dispatch blocked until payment or refund review is complete.</p> : ['PENDING_PAYMENT', 'CANCELLED'].includes(order.status) ? <p>{order.status === 'CANCELLED' ? 'Cancelled — fulfilment blocked.' : 'Awaiting payment confirmation — fulfilment blocked.'}</p> : order.splits.map(split => next[split.status] && <form key={split._id} onSubmit={event => {
      event.preventDefault(); const data = Object.fromEntries(new FormData(event.currentTarget)); setBusy(true); setError('');
      request(`/orders/${order._id}/splits/${split._id}`, { method: 'PUT', body: JSON.stringify({ ...data, status: next[split.status], version: order.__v }) }).then(refresh).catch(err => setError(err.message)).finally(() => setBusy(false));
    }} style={{ padding: '16px 0' }}><h4>{split.supplier} → {next[split.status]}</h4>
      {split.status === 'PACKED' && <><label>Carrier <input name="carrier" required maxLength={100} /></label><label>Tracking number <input name="trackingNumber" required maxLength={200} /></label></>}
      <button disabled={busy || split.items.some(item => !item.batchId)}>Mark {next[split.status]}</button>
      {split.items.some(item => !item.batchId) && <p>Allocated batches are required.</p>}
    </form>)}
  </section>;
}
