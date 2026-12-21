'use client';
import { useEffect, useState } from 'react';
const empty = { price: 0, packLabel: '', unitsPerPack: null, minOrderQuantity: 1, minShelfLifeDays: 0, active: false };
export default function Offers() {
  const [offers, setOffers] = useState([]), [products, setProducts] = useState([]), [suppliers, setSuppliers] = useState([]);
  const [editing, setEditing] = useState(null), [batch, setBatch] = useState(null), [busy, setBusy] = useState(true), [error, setError] = useState('');
  async function request(path, options = {}) {
    const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000'}/api/v1/admin${path}`, { ...options, headers: { Authorization: `Bearer ${localStorage.getItem('nectar-token')}`, 'Content-Type': 'application/json' } });
    const payload = await response.json(); if (!response.ok) throw new Error(payload.error?.message || 'Request failed.'); return payload.data;
  }
  async function load() { const [o, p, s] = await Promise.all([request('/offers'), request('/products'), request('/suppliers')]); setOffers(o); setProducts(p); setSuppliers(s); }
  async function run(fn) { setBusy(true); setError(''); try { await fn(); } catch (err) { setError(err.message); } finally { setBusy(false); } }
  useEffect(() => { run(load); }, []);
  async function save(event) {
    event.preventDefault(); const data = Object.fromEntries(new FormData(event.currentTarget));
    await run(async () => {
      if (batch) await request(`/offers/${batch.offer._id}/batches${batch.value._id ? '/' + batch.value._id : ''}`, { method: batch.value._id ? 'PUT' : 'POST', body: JSON.stringify({ ...data, version: batch.offer.__v, quantityAvailable: Number(data.quantityAvailable), expiresAt: data.expiresAt + ':00Z' }) });
      else await request(`/offers${editing._id ? '/' + editing._id : ''}`, { method: editing._id ? 'PUT' : 'POST', body: JSON.stringify({ ...data, version: editing.__v, price: Number(data.price), unitsPerPack: data.unitsPerPack ? Number(data.unitsPerPack) : null, minOrderQuantity: Number(data.minOrderQuantity), minShelfLifeDays: Number(data.minShelfLifeDays), active: data.active === 'on' }) });
      setEditing(null); setBatch(null); await load();
    });
  }
  return <main id="main-content" style={{ maxWidth: 1100, padding: 24, margin: '30px auto' }}><h1>Supplier offers and inventory</h1>
    <p>Each offer belongs to one product and supplier. Multiple offers may have different pack sizes and prices. Units per pack uses the product’s biological output unit. Missing pack conversion blocks activation.</p>
    {error && <p role="alert">{error}</p>}{busy && <p>Please wait…</p>}
    <button disabled={busy} onClick={() => { setEditing({ ...empty }); setBatch(null); }}>Create offer</button> <button disabled={busy} onClick={() => run(async () => { await load(); setEditing(null); setBatch(null); })}>Reload</button>
    {(editing || batch) && <form key={batch ? `batch-${batch.value._id || batch.offer._id}` : editing._id || 'new'} onSubmit={save} style={{ display: 'grid', gap: 14, margin: '24px 0' }}>
      <h2>{batch ? 'Batch inventory' : editing._id ? 'Edit offer' : 'Create offer'}</h2>
      {batch ? <><p>{batch.offer.product?.name} — {batch.offer.supplier?.name}</p><label>Batch code <input name="batchId" required maxLength={100} defaultValue={batch.value.batchId || ''} /></label><label>Expiry (UTC) <input type="datetime-local" name="expiresAt" required defaultValue={batch.value.expiresAt ? new Date(batch.value.expiresAt).toISOString().slice(0, 16) : ''} /></label><label>Available packs <input name="quantityAvailable" type="number" min="0" max="1000000" required defaultValue={batch.value.quantityAvailable || 0} /></label></> : <>
        {editing._id ? <p>{editing.product?.name} ({editing.product?.outputUnit || 'Set output unit on product'}) — {editing.supplier?.name}</p> : <><label>Product <select name="product" required defaultValue=""><option value="" disabled>Select product</option>{products.map(p => <option key={p._id} value={p._id}>{p.name} · {p.outputUnit || 'output unit missing'}</option>)}</select></label><label>Supplier <select name="supplier" required defaultValue=""><option value="" disabled>Select supplier</option>{suppliers.map(s => <option key={s._id} value={s._id}>{s.name} · {s.status}</option>)}</select></label></>}
        <label>Price per pack (INR) <input name="price" type="number" min="0" max="1000000" step="0.01" required defaultValue={editing.price} /></label>
        <label>Pack label <input name="packLabel" required maxLength={200} defaultValue={editing.packLabel} /></label>
        <label>Biological output units per pack <input name="unitsPerPack" type="number" min="0.000000001" max="1000000000000" step="any" defaultValue={editing.unitsPerPack ?? ''} /></label>
        <label>Minimum order (packs) <input name="minOrderQuantity" type="number" min="1" max="999" required defaultValue={editing.minOrderQuantity} /></label>
        <label>Minimum remaining shelf life (days) <input name="minShelfLifeDays" type="number" min="0" max="365" required defaultValue={editing.minShelfLifeDays} /></label>
        <label><input name="active" type="checkbox" defaultChecked={editing.active} /> Active offer</label>
      </>}
      <button disabled={busy}>Save</button><button type="button" disabled={busy} onClick={() => { setEditing(null); setBatch(null); }}>Cancel</button>
    </form>}
    {offers.map(offer => <article key={offer._id} style={{ padding: 20, borderBottom: '1px solid #ccc' }}><h2>{offer.product?.name || 'Unavailable product'} — {offer.supplier?.name || 'Unavailable supplier'}</h2><p>₹{offer.price} · {offer.packLabel} · {offer.unitsPerPack ?? 'Unspecified'} {offer.product?.outputUnit}/pack · MOQ {offer.minOrderQuantity} · {offer.active ? 'Active' : 'Inactive'}</p><button disabled={busy} onClick={() => { setEditing(offer); setBatch(null); }}>Edit offer</button> <button disabled={busy} onClick={() => { setBatch({ offer, value: {} }); setEditing(null); }}>Add batch</button><ul>{offer.batches.map(value => <li key={value._id}>{value.batchId} · {value.quantityAvailable} packs · expires {new Date(value.expiresAt).toISOString()} <button disabled={busy} onClick={() => { setBatch({ offer, value }); setEditing(null); }}>Edit batch</button></li>)}</ul></article>)}
  </main>;
}
