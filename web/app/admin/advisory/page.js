'use client';
import ApprovalHistory from './ApprovalHistory';
import { useEffect, useState } from 'react';
const envs = ['Open field', 'Polyhouse', 'Greenhouse'];
export default function AdvisoryAdmin() {
  const [rules, setRules] = useState([]), [products, setProducts] = useState([]), [error, setError] = useState(''), [busy, setBusy] = useState(true);
  async function request(path, options = {}) {
    const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000'}/api/v1/admin${path}`, { ...options, headers: { Authorization: `Bearer ${localStorage.getItem('nectar-token')}`, 'Content-Type': 'application/json' } });
    const payload = await response.json(); if (!response.ok) throw new Error(payload.error?.message || 'Request failed.'); return payload.data;
  }
  async function load() { const [r, p] = await Promise.all([request('/rules'), request('/products')]); setRules(r); setProducts(p); }
  async function run(fn) { setBusy(true); setError(''); try { await fn(); } catch (err) { setError(err.message); } finally { setBusy(false); } }
  useEffect(() => { run(load); }, []);
  async function create(event) {
    event.preventDefault(); const form = event.currentTarget, data = Object.fromEntries(new FormData(form));
    await run(async () => { await request('/rules', { method: 'POST', body: JSON.stringify({ ...data, outputUnitsPerSqM: Number(data.outputUnitsPerSqM), unitsPerPack: Number(data.unitsPerPack) }) }); form.reset(); await load(); });
  }
  return <main id="main-content" style={{ maxWidth: 1000, padding: 24, margin: '30px auto' }}><h1>Advisory and dosage rules</h1>
    <p>Record expert-reviewed compatibility and product-specific dosage parameters. Drafts provide no customer advice. Activate only after checking the source, reviewer and pack conversion. A new draft for the same combination creates the next revision; activation replaces the previous active revision.</p>
    {error && <p role="alert">{error}</p>}{busy && <p>Please wait…</p>}
    <form onSubmit={create} style={{ display: 'grid', gap: 15, border: '1px solid #aaa', padding: 20 }}><h2>Create draft</h2>
      {['crop', 'pest'].map(name => <label key={name}>{name} <input name={name} required maxLength={1000} /></label>)}
      <label>Environment <select name="environment">{envs.map(e => <option key={e}>{e}</option>)}</select></label>
      <label>Product <select name="product" required defaultValue=""><option value="" disabled>Select a product</option>{products.map(product => <option key={product._id} value={product._id}>{product.name} — {product.supplier}</option>)}</select></label>
      <label>Biological output unit (e.g. mites, cards or traps) <input name="outputUnit" required maxLength={1000} /></label>
      <label>Approved output units per square metre <input name="outputUnitsPerSqM" type="number" step="any" min="0.000000001" max="1000000000000" required /></label>
      <p>Use the canonical product output unit above. Pack conversion comes from each supplier offer, so one rule can calculate different quantities for different packs.</p>
      <label>Farmer-facing explanation <textarea name="explanation" required maxLength={1000} /></label>
      <label>Source / citation <input name="source" required maxLength={1000} /></label>
      <label>Qualified expert reviewer <input name="expert" required maxLength={1000} /></label>
      <button disabled={busy}>Save draft</button>
    </form><button disabled={busy} onClick={() => run(load)}>Reload</button>
    <h2>Rule history</h2>{rules.map(rule => <article key={rule._id} style={{ borderBottom: '1px solid #aaa', padding: 16 }}>
      <h3>{rule.crop} / {rule.pest} / {rule.environment} · revision {rule.revision} · {rule.status}</h3>
      <p>{rule.product?.name || 'Product unavailable'} · {rule.outputUnitsPerSqM} {rule.outputUnit}/sq m · pack conversion per supplier offer</p><p>{rule.explanation}</p><p>Source: {rule.source} · Expert: {rule.expert}</p>
      {rule.approvedAt && <p>Activated {new Date(rule.approvedAt).toISOString()} by {rule.approvedBy}</p>}
      {rule.status === 'DRAFT' && <button disabled={busy} onClick={() => run(async () => { await request(`/rules/${rule._id}/activate`, { method: 'POST' }); await load(); })}>Approve and activate</button>}
      {rule.status === 'ACTIVE' && <button disabled={busy} onClick={() => run(async () => { await request(`/rules/${rule._id}/retire`, { method: 'POST' }); await load(); })}>Retire rule</button>}
      <ApprovalHistory key={rule.updatedAt} id={rule._id} request={request} />
    </article>)}</main>;
}
