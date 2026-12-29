'use client';
import { use, useEffect, useState } from 'react';
import Account from '../../components/Account';
import Orders from '../../components/Orders';
import OfferPurchase from '../../components/OfferPurchase';
import { ProductGallery } from '../../components/ProductImage';
const api = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';
export default function ProductDetail({ params }) {
  const { id } = use(params);
  const [product, setProduct] = useState(null), [error, setError] = useState(''), [loading, setLoading] = useState(true);
  const [session, setSession] = useState(null), [message, setMessage] = useState(''), [checkout, setCheckout] = useState(false), [cart, setCart] = useState([]);
  async function refreshCart(token = session?.token) {
    const response = await fetch(`${api}/api/v1/cart`, { headers: { Authorization: `Bearer ${token}` } });
    const payload = await response.json(); if (!response.ok) throw new Error(payload.error?.message || 'Unable to load cart.'); setCart(payload.data);
  }
  function applySavedLine(line) {
    setCart(items => items.some(item => item._id === line._id)
      ? items.map(item => item._id === line._id ? line : item)
      : [...items, line]);
  }
  async function startSession(value) {
    setSession(value); setCart([]); setCheckout(false);
    if (!value) { localStorage.removeItem('nectar-token'); return; }
    localStorage.setItem('nectar-token', value.token);
    if (value.user.role === 'CUSTOMER') try { await refreshCart(value.token); } catch (err) { setMessage(err.message); }
  }
  useEffect(() => {
    let cancelled = false;
    setLoading(true); setError(''); setProduct(null);
    fetch(`${api}/api/v1/products/${id}`).then(async response => { const payload = await response.json(); if (!response.ok) throw new Error(payload.error?.message || 'Product unavailable.'); if (!cancelled) setProduct(payload.data); }).catch(err => { if (!cancelled) setError(err.message); }).finally(() => { if (!cancelled) setLoading(false); });
    const token = localStorage.getItem('nectar-token');
    if (token) fetch(`${api}/api/v1/auth/me`, { headers: { Authorization: `Bearer ${token}` } }).then(async response => { if (!response.ok) throw new Error('Session expired'); return response.json(); }).then(payload => { if (!cancelled) startSession({ token, user: payload.data.user }); }).catch(() => localStorage.removeItem('nectar-token'));
    return () => { cancelled = true; };
  }, [id]);
  return <main id="main-content" style={{ maxWidth: 1100, margin: '40px auto', padding: 24 }}><a href="/#shop">← Catalogue and basket</a><Account user={session?.user} api={api} onSession={startSession} />
    {loading && <p role="status">Loading product…</p>}{error && <p role="alert">{error}</p>}{message && <p role="status">{message}</p>}
    {product && !error && <><section className="detail-hero"><div><div className="eyebrow">THE COLLECTION / {product.categoryName || product.category.replaceAll('_', ' ')}</div><h1>{product.name}</h1><p>Target pests: {product.targetPests.join(', ') || 'Not supplied'}</p><p>Compare packs in {product.outputUnit}. Check each supplier’s minimum order and batch dates below.</p><a className="text-link" href="/#advisory">Check crop/pest advisory ↗</a></div><ProductGallery key={product._id} product={product} /></section><h2>Compare supplier offers</h2>
      <div tabIndex={0} role="region" aria-label="Scrollable supplier comparison" style={{ overflowX: 'auto' }}><table><caption>Pack prices and availability (pack sizes can differ)</caption><thead><tr><th>Supplier</th><th>Price per pack</th><th>Units per pack</th><th>Minimum packs</th><th>Available packs</th></tr></thead><tbody>{product.offers.map(offer => <tr key={offer._id}><td>{offer.supplier}</td><td>₹{offer.price}</td><td>{offer.unitsPerPack} {product.outputUnit}</td><td>{offer.minOrderQuantity}</td><td>{offer.availablePacks}</td></tr>)}</tbody></table></div>
      {product.offers.map(offer => <article key={offer._id} style={{ padding: '24px 0', borderBottom: '1px solid #ccc' }}><h2>{offer.supplier}</h2><p>₹{offer.price} / {offer.packLabel} · {offer.unitsPerPack} {product.outputUnit} per pack</p><p>Verified supplier with current authorisation for this category. Minimum remaining shelf life: {offer.minShelfLifeDays} days.</p><ul>{offer.batches.map(batch => <li key={batch._id}>{batch.batchId} · {batch.quantityAvailable} packs · expiry (UTC): {new Date(batch.expiresAt).toISOString()}</li>)}</ul><p>Available packs already exclude batches that fail the expiry/shelf-life checks. Checkout revalidates current stock.</p>{session?.user.role !== 'ADMIN' && <OfferPurchase offer={offer} token={session?.token} onMessage={setMessage} onSaved={applySavedLine} />}</article>)}
    </>}
    {session?.user.role === 'CUSTOMER' && <section><h2>Your basket</h2><p>{cart.reduce((sum, item) => sum + item.quantity, 0)} packs · ₹{cart.reduce((sum, item) => sum + item.quantity * item.price, 0).toLocaleString('en-IN')}</p><a href="/#shop">Edit basket</a> <button disabled={!cart.length || cart.some(item => item.unavailable)} onClick={() => setCheckout(true)}>Continue to checkout</button></section>}
    {checkout && session && <Orders onRefreshBasket={() => refreshCart()} cart={cart} api={api} token={session.token} checkout={checkout === true} onClose={() => setCheckout(false)} onCreated={async (_order, enabled) => { setCheckout(enabled ? 'history' : false); setCart([]); setMessage(enabled ? 'Order saved. Continue to test payment.' : 'Unpaid order created. Payment is pending.'); }} />}
  </main>;
}
