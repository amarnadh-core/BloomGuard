'use client';
import { useEffect, useState } from 'react';
import { OrderPricing, ShipmentPricing } from '../../components/ShipmentPricing';
import ShipmentControls from './ShipmentControls';
import IncidentReview from './IncidentReview';
import PaymentPanel from '../../components/PaymentPanel';
function createdLabel(value) {
  const date = value && new Date(value);
  return date && Number.isFinite(date.getTime()) ? date.toISOString() : 'Order date unavailable';
}

export default function OrderOverview() {
  const [orders, setOrders] = useState([]), [error, setError] = useState(''), [busy, setBusy] = useState(true);
  async function request(path, options = {}) {
    const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000'}/api/v1/admin${path}`, { ...options, headers: { Authorization: `Bearer ${localStorage.getItem('nectar-token')}`, 'Content-Type': 'application/json' } });
    const payload = await response.json(); if (!response.ok) throw new Error(payload.error?.message || 'Request failed.'); return payload.data;
  }
  async function load() {
    setBusy(true); setError('');
    try {
      const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000'}/api/v1/admin/orders`, { headers: { Authorization: `Bearer ${localStorage.getItem('nectar-token')}` } });
      const payload = await response.json(); if (!response.ok) throw new Error(payload.error?.message || 'Unable to load orders.'); setOrders(payload.data);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  useEffect(() => { load(); }, []);
  return <main id="main-content" style={{ maxWidth: 1000, margin: '40px auto', padding: 24 }}><h1>Order overview</h1><p>Only confirmed, batch-allocated orders can progress through packing, shipping and delivery.</p><button disabled={busy} onClick={load}>Refresh</button>{busy && <p>Loading…</p>}{error && <p role="alert">{error}</p>}{!busy && !error && !orders.length && <p>No orders yet.</p>}{orders.map(order => <article key={order._id} style={{ padding: 20, borderBottom: '1px solid #ccc' }}><h2>Order {order._id}</h2><p>{order.status} · Customer {order.owner} · {createdLabel(order.createdAt)}</p>{order.address ? <p>{order.address.name} · {order.address.phone} · {order.address.line1}, {order.address.line2}, {order.address.city}, {order.address.state}, {order.address.postalCode}</p> : <p>Address unavailable</p>}{order.splits.map(split => <section key={split._id}><h3>{split.supplier} · {split.status}</h3>{split.trackingNumber && <p>Carrier: {split.carrier} · Tracking: {split.trackingNumber}</p>}<ul>{split.items.map(item => <li key={item._id}>{item.name} × {item.quantity}{item.batchId && ` · Batch ${item.batchId}`} · ₹{(item.totalPaise / 100).toFixed(2)}</li>)}</ul><ShipmentPricing shipment={split} /></section>)}<OrderPricing order={order} /><PaymentPanel admin order={order} request={request} refresh={load} /><ShipmentControls order={order} request={request} refresh={load} /></article>)}<IncidentReview request={request} /></main>;
}
