'use client';
import { useEffect, useRef, useState } from 'react';
import OrderActions from './OrderActions';
import Dialog from './Dialog';
import { reviewBasket } from '../../../shared/order-review.mjs';

const fields = [['name', 'Recipient name'], ['phone', 'Phone'], ['line1', 'Street address'], ['line2', 'Address line 2 (optional)'], ['city', 'City'], ['state', 'State'], ['postalCode', 'PIN code']];
const money = paise => `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;
const formatAddress = address => [address.name, address.line1, address.line2, address.city, address.state, address.postalCode].filter(Boolean).join(', ');

function DeliveryProgress({ splits }) {
  const delivered = splits.filter(split => split.status === 'DELIVERED').length;
  if (splits.length < 2 || splits.every(split => ['PENDING_PAYMENT', 'CANCELLED'].includes(split.status))) return null;
  return <div className="delivery-progress">
    <strong>{delivered} of {splits.length} shipments delivered</strong>
    <progress aria-label="Delivered shipments" value={delivered} max={splits.length} />
    {delivered < splits.length && <small>Each supplier ships separately. You can report an issue as soon as an item arrives.</small>}
  </div>;
}

export default function Orders({ api, token, checkout, cart = [], onClose, onCreated, onRefreshBasket }) {
  const [stale, setStale] = useState(false);
  const [previousSubtotal, setPreviousSubtotal] = useState(null);
  const review = reviewBasket(cart);
  const blocked = !cart.length || cart.some(item => item.unavailable || item.quantity > item.availablePacks || item.quantity < item.minOrderQuantity);
  const [addresses, setAddresses] = useState([]);
  const [orders, setOrders] = useState([]);
  const [selected, setSelected] = useState('');
  const [editing, setEditing] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const key = useRef(null);
  async function request(path, options = {}) {
    const response = await fetch(`${api}/api/v1${path}`, { ...options, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...(options.headers || {}) } });
    const payload = await response.json();
    if (!response.ok) throw Object.assign(new Error(payload.error?.message || 'Request failed.'), { status: response.status });
    return payload.data;
  }
  async function refresh() {
    const [a, o] = await Promise.all([request('/addresses'), request('/orders')]);
    setAddresses(a); setOrders(o);
    setSelected(current => a.some(address => address._id === current) ? current : a[0]?._id || '');
  }
  useEffect(() => { refresh().catch(err => setError(err.message)).finally(() => setBusy(false)); }, []);
  async function run(action) {
    setBusy(true); setError('');
    try { await action(); } catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  async function save(event) {
    event.preventDefault(); const data = Object.fromEntries(new FormData(event.currentTarget));
    await run(async () => {
      const address = await request(editing?._id ? `/addresses/${editing._id}` : '/addresses', { method: editing?._id ? 'PUT' : 'POST', body: JSON.stringify(data) });
      setSelected(address._id); setEditing(null); await refresh();
    });
  }
  async function placeOrder() {
    await run(async () => {
      key.current ||= crypto.randomUUID();
      let order;
      try {
        order = await request('/orders', {
          method: 'POST', headers: { 'Idempotency-Key': key.current },
          body: JSON.stringify({ addressId: selected, review: review.lines })
        });
      } catch (err) {
        if (err.status === 409) {
          setStale(true);
          setPreviousSubtotal(null);
          key.current = null;
        }
        throw err;
      }
      key.current = null;
      await onCreated(order); await refresh();
    });
  }
  return <Dialog onClose={onClose} label={checkout ? 'Delivery and order review' : 'Addresses and orders'}><section className="basket order-panel">
    <button onClick={onClose} disabled={busy}>Close</button>
    <h2 id="orders-title">{checkout ? 'Delivery and order review' : 'Addresses and orders'}</h2>
    {error && !stale && <p role="alert">{error}</p>}{busy && <p role="status">Please wait…</p>}
    <h3>Delivery addresses</h3>
    {!busy && !addresses.length && <p>Add your first delivery address.</p>}
    {addresses.map(address => <div key={address._id} style={{ borderBottom: '1px solid #ccc', padding: 12 }}>
      <label><input type="radio" name="delivery" checked={selected === address._id} disabled={busy} onChange={() => { setSelected(address._id); key.current = null; }} /> {formatAddress(address)} · {address.phone}</label>
      <div><button disabled={busy} onClick={() => setEditing(address)}>Edit</button> <button disabled={busy} onClick={() => run(async () => { await request(`/addresses/${address._id}`, { method: 'DELETE' }); await refresh(); })}>Remove address</button></div>
    </div>)}
    <button disabled={busy} onClick={() => setEditing({})}>Add address</button>
    {editing && <form key={editing._id || 'new'} onSubmit={save} style={{ display: 'grid', gap: 12, padding: '20px 0' }}>
      {fields.map(([name, label]) => <label key={name}>{label} <input name={name} defaultValue={editing[name] || ''} required={name !== 'line2'} maxLength={name === 'postalCode' ? 6 : name === 'phone' ? 20 : 100} pattern={name === 'postalCode' ? '[0-9]{6}' : undefined} autoComplete={name === 'postalCode' ? 'postal-code' : undefined} /></label>)}
      <button disabled={busy}>Save address</button><button type="button" disabled={busy} onClick={() => setEditing(null)}>Cancel</button>
    </form>}
    {checkout && <section className="checkout-review">
      <h3>Review your basket</h3>
      {review.groups.map(group => <section key={group.items[0]._id}>
        <h4>{group.supplier}</h4>
        {group.items.map(item => <div className="review-line" key={item._id}>
          <div><strong>{item.name}</strong><br />{item.packLabel} · {item.quantity} × {money(Math.round(item.price * 100))}</div>
          <span>{money(item.totalPaise)}</span>
        </div>)}
        <div className="review-line"><span>Supplier subtotal</span><strong>{money(group.subtotalPaise)}</strong></div>
      </section>)}
      <div className="review-line"><strong>Products subtotal</strong><strong>{money(review.subtotalPaise)}</strong></div>
      <p>Each supplier ships separately. Shipping and taxes are excluded. This order stays unpaid and delivery is pending.</p>
      {blocked && <p role="alert">Review your basket for unavailable items or incorrect quantities before ordering.</p>}
      {!selected && !busy && <p>Select or add a delivery address to continue.</p>}
      {stale && error && <p role="alert">{error}</p>}
      {stale && <button disabled={busy} onClick={() => run(async () => {
        await onRefreshBasket();
        setPreviousSubtotal(review.subtotalPaise);
        setStale(false);
      })}>Refresh basket</button>}
      {previousSubtotal !== null && !blocked && <p role="status" className="review-update">
        {previousSubtotal === review.subtotalPaise
          ? 'Basket refreshed. Check pack sizes and quantities before ordering.'
          : <>Products subtotal changed from <strong>{money(previousSubtotal)}</strong> to <strong>{money(review.subtotalPaise)}</strong>. Review the new prices and quantities before ordering.</>}
      </p>}
      <button className="primary-btn" disabled={busy || !selected || !!editing || blocked || stale} onClick={placeOrder}>Create unpaid order</button>
    </section>}
    <h3>Order history</h3>
    {!busy && !orders.length && <p>No orders yet.</p>}
    {orders.map(order => <article key={order._id} style={{ padding: '20px 0', borderBottom: '1px solid #ccc' }}>
      <strong>Order {order._id}</strong><p>{new Date(order.createdAt).toLocaleString('en-IN')} · {order.status.replaceAll('_', ' ')}</p>
      <p>Deliver to {formatAddress(order.address)}</p>
      <DeliveryProgress splits={order.splits} />
      {order.splits.map(split => <section key={split._id}>
        <h4>{split.supplier} · {split.status.replaceAll('_', ' ')}</h4>
        {split.trackingNumber && <p>Carrier: {split.carrier} · Tracking: {split.trackingNumber}</p>}
        {split.shippedAt && <p>Shipped {new Date(split.shippedAt).toLocaleString('en-IN')}</p>}
        {split.deliveredAt && <p>Delivered {new Date(split.deliveredAt).toLocaleString('en-IN')}</p>}
        <ul>{split.items.map(item => <li key={item._id}>
          {item.name}{item.packLabel && ` · ${item.packLabel}`} × {item.quantity} — {money(item.totalPaise)}
          {item.batchId && ` · Batch ${item.batchId}`}
        </li>)}</ul>
        <p>Supplier subtotal: {money(split.subtotalPaise)}</p>
      </section>)}
      <strong>Products subtotal: {money(order.subtotalPaise)}</strong>{order.status === 'PENDING_PAYMENT' && <p>Payment pending. Delivery is not confirmed.</p>}
      <OrderActions order={order} request={request} refresh={refresh} />
    </article>)}
  </section></Dialog>;
}
