'use client';
import { useEffect, useState } from 'react';
const api = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';
const empty = { name: '', category: 'PHEROMONE_TRAP', targetPests: [], outputUnit: '', active: false };
export default function Admin() {
  const [products, setProducts] = useState([]), [audit, setAudit] = useState([]), [editing, setEditing] = useState(null), [error, setError] = useState(''), [busy, setBusy] = useState(true);
  async function request(path, options = {}) {
    const response = await fetch(`${api}/api/v1/admin${path}`, { ...options, headers: { Authorization: `Bearer ${localStorage.getItem('nectar-token')}`, 'Content-Type': 'application/json' } });
    const payload = await response.json(); if (!response.ok) throw new Error(payload.error?.message || 'Request failed.'); return payload.data;
  }
  async function load() { const [p, a] = await Promise.all([request('/products'), request('/audit')]); setProducts(p); setAudit(a); }
  async function run(fn) { setBusy(true); setError(''); try { await fn(); } catch (err) { setError(err.message); } finally { setBusy(false); } }
  useEffect(() => { run(load); }, []);
  async function save(event) {
    event.preventDefault(); const data = Object.fromEntries(new FormData(event.currentTarget));
    await run(async () => {
      await request(`/products${editing._id ? '/' + editing._id : ''}`, { method: editing._id ? 'PUT' : 'POST', body: JSON.stringify({ ...data, targetPests: data.targetPests.split(',').map(p => p.trim()).filter(Boolean), active: data.active === 'on', version: editing.__v }) });
      setEditing(null); await load();
    });
  }
  const activeCount = products.filter(product => product.active).length;
  return <main id="main-content">
    <h1>Product catalogue</h1>
    {!busy && !error && <dl className="catalogue-summary">
      <div><dt>All products</dt><dd>{products.length}</dd></div>
      <div><dt>Active</dt><dd>{activeCount}</dd></div>
      <div><dt>Inactive</dt><dd>{products.length - activeCount}</dd></div>
    </dl>}
    <p>Manage product names, categories and target pests here. Active products need an eligible <a href="/admin/offers">supplier offer</a> to appear in the store.</p>
    {error && <p role="alert">{error}</p>}{busy && <p>Please wait…</p>}
    <button disabled={busy} onClick={() => setEditing({ ...empty })}>Create product</button> <button disabled={busy} onClick={() => run(async () => { await load(); setEditing(null); })}>Reload</button>
    {editing && <form key={editing._id || 'new'} onSubmit={save} style={{ display: 'grid', gap: 16, padding: 24 }}>
      <label>Product name <input name="name" required maxLength={200} defaultValue={editing.name} /></label>
      <label>Category <select name="category" defaultValue={editing.category}>{['PREDATOR_MITE', 'TRICHOGRAMMA_CARD', 'PHEROMONE_TRAP'].map(c => <option key={c}>{c}</option>)}</select></label>
      <label>Biological output unit (e.g. mites, cards or traps) <input name="outputUnit" maxLength={100} defaultValue={editing.outputUnit || ''} /></label>
      <label>Target pests (comma separated) <input name="targetPests" defaultValue={editing.targetPests.join(', ')} /></label>
      <label><input name="active" type="checkbox" defaultChecked={editing.active} /> Active product</label>
      <button disabled={busy}>Save product</button><button type="button" disabled={busy} onClick={() => setEditing(null)}>Cancel</button>
    </form>}
    {products.map(product => <article key={product._id} style={{ padding: 18, borderBottom: '1px solid #ccc' }}><h2>{product.name}</h2><p>{product.category} · {product.outputUnit || 'Output unit not set'} · {product.active ? 'Active' : 'Inactive'}</p><button disabled={busy} onClick={() => setEditing(product)}>Edit product</button></article>)}
    <h2>Latest audit entries</h2>{audit.map(entry => <details key={entry._id}><summary>{entry.createdAt} · {entry.action} · actor {entry.actor}</summary><pre style={{ overflow: 'auto' }}>{JSON.stringify({ before: entry.before, after: entry.after }, null, 2)}</pre></details>)}
  </main>;
}
