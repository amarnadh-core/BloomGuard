'use client';
import { useState } from 'react';
const api = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';
export default function OfferPurchase({ offer, token, onMessage, onSaved }) {
  const [quantity, setQuantity] = useState(offer.minOrderQuantity), [busy, setBusy] = useState(false);
  async function add(event) {
    event.preventDefault();
    if (!token) { onMessage('Sign in above before adding an offer.'); return; }
    setBusy(true);
    try {
      const response = await fetch(`${api}/api/v1/cart/items/${offer._id}`, { method: 'PUT', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ quantity: Number(quantity) }) });
      const payload = await response.json(); if (!response.ok) throw new Error(payload.error?.message || 'Unable to save cart.');
      if (window.localStorage.getItem('nectar-token') !== token) return;
      await onSaved(payload.data);
      onMessage(`Saved ${quantity} pack(s) from ${offer.supplier} in your cart.`);
    } catch (err) { onMessage(err.message); } finally { setBusy(false); }
  }
  return <form onSubmit={add}><label>Packs from {offer.supplier} <input type="number" value={quantity} min={offer.minOrderQuantity} max={Math.min(999, offer.availablePacks)} step="1" onChange={e => setQuantity(e.target.value)} required /></label><p>Products subtotal: ₹{(Number(quantity) * offer.price).toLocaleString('en-IN')}</p><button className="primary-btn" disabled={busy || offer.availablePacks < offer.minOrderQuantity}>{busy ? 'Saving…' : offer.availablePacks < offer.minOrderQuantity ? 'Out of stock' : 'Set cart quantity'}</button></form>;
}
