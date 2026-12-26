'use client';
import CategoryActions from './CategoryActions';
import ProductPhoto, { gallery } from './ProductPhoto';
import { encodeFile } from '../components/Attachment';
import { categoryNames } from '../../../shared/supplier-review.mjs';
import { useEffect, useState } from 'react';
const api = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';
const empty = { name: '', category: 'PHEROMONE_TRAP', targetPests: [], outputUnit: '', active: false };
export default function Admin() {
  const [registry, setRegistry] = useState(categoryNames);
  const [renameCode, setRenameCode] = useState('');
  const custom = Object.keys(registry).filter(code => !Object.hasOwn(categoryNames, code));
  const [notice, setNotice] = useState('');
  const [products, setProducts] = useState([]), [audit, setAudit] = useState([]), [editing, setEditing] = useState(null), [error, setError] = useState(''), [busy, setBusy] = useState(true);
  async function request(path, options = {}) {
    const response = await fetch(`${api}/api/v1/admin${path}`, { ...options, headers: { Authorization: `Bearer ${localStorage.getItem('nectar-token')}`, 'Content-Type': 'application/json' } });
    const payload = await response.json(); if (!response.ok) throw new Error(payload.error?.message || 'Request failed.'); return payload.data;
  }
  async function load() { const [p, a, names] = await Promise.all([request('/products'), request('/audit'), request('/categories')]); setRegistry(names); setProducts(p); setAudit(a); }
  async function run(fn) { setBusy(true); setError(''); try { await fn(); } catch (err) { setError(err.message); } finally { setBusy(false); } }
  useEffect(() => { run(load); }, []);
  function addCategory(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const name = new FormData(form).get('name');
    run(async () => {
      const saved = await request('/categories', { method: 'POST', body: JSON.stringify({ name }) });
      setRegistry(previous => ({ ...previous, [saved.code]: saved.name }));

      setNotice(`${saved.name} registered. Approve this category in Suppliers before publishing an offer.`);
      form.reset();
    });
  }
  function renameCategory(event) {
    event.preventDefault();
    const name = new FormData(event.currentTarget).get('name');
    const previous = registry[renameCode];
    setNotice('');
    run(async () => {
      const saved = await request('/categories/' + encodeURIComponent(renameCode), {
        method: 'PUT', body: JSON.stringify({ name, previous })
      });
      setRegistry(current => ({ ...current, [saved.code]: saved.name }));
      setNotice(`${previous} renamed to ${saved.name}. Product and supplier links preserved.`);
      setRenameCode('');
    });
  }
  async function save(event) {
    event.preventDefault(); const data = Object.fromEntries(new FormData(event.currentTarget));
    await run(async () => {
      data.photos = await Promise.all(gallery(editing).map(async ({ id, alt, file }) =>
        id ? { id, alt } : { alt, upload: await encodeFile(file) }));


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
    <form className="category-create" onSubmit={addCategory}>
      <label>New product category <input name="name" required minLength={2} maxLength={64} placeholder="e.g. Sticky traps" /></label>
      <button disabled={busy}>Register category</button>
      <small>Categories are shared with supplier approvals. Check the spelling before saving.</small>
    </form>
    {custom.length > 0 && <details>
      <summary>Rename a custom category</summary>
      <form className="category-create" onSubmit={renameCategory}>
        <label>Custom category <select required disabled={busy} value={renameCode} onChange={event => setRenameCode(event.target.value)}>
          <option value="">Choose category</option>
          {custom.map(code => <option key={code} value={code}>{registry[code]}</option>)}
        </select></label>
        <label>New display name <input key={renameCode} name="name" required minLength={2} maxLength={64}
          defaultValue={registry[renameCode] || ''} disabled={busy || !renameCode} /></label>
        <button disabled={busy || !renameCode}>Save name</button>
      </form>
    </details>}
    {custom.length > 0 && <CategoryActions key={JSON.stringify(registry)} registry={registry} custom={custom}
      busy={busy || !!editing} request={request} run={run} onClosed={async result => {
        setRenameCode('');
        setNotice(result.action === 'merge'
          ? `${result.name} merged into ${registry[result.target]}. Moved ${result.moved} ${result.moved === 1 ? 'product' : 'products'}.`
          : `${result.name} retired. Order history preserved.`);
        await load();
      }} />}
    {notice && <p role="status">{notice}</p>}
    <button disabled={busy} onClick={() => setEditing({ ...empty, targetPests: [] })}>Create product</button> <button disabled={busy} onClick={() => run(async () => { await load(); setEditing(null); })}>Reload</button>
    {editing && <form key={editing._id || 'new'} onSubmit={save} style={{ display: 'grid', gap: 16, padding: 24 }}>
      <label>Product name <input name="name" required maxLength={200} defaultValue={editing.name} /></label>
      <label>Category <select name="category" defaultValue={editing.category}>{Object.entries(registry).map(([code, name]) => <option key={code} value={code}>{name}</option>)}</select></label>
      <label>Output unit (e.g. mites, cards or traps) <input name="outputUnit" maxLength={100} defaultValue={editing.outputUnit || ''} /></label>
      <label>Target pests (comma separated) <input name="targetPests" defaultValue={(editing.targetPests || []).join(', ')} /></label>
      <label><input name="active" type="checkbox" defaultChecked={editing.active} /> Active product</label>
      <ProductPhoto product={editing} disabled={busy} onChange={photos => setEditing(current => ({ ...current, photos }))} />
      <button disabled={busy}>Save product</button><button type="button" disabled={busy} onClick={() => setEditing(null)}>Cancel</button>
    </form>}
    {products.map(product => <article key={product._id} style={{ padding: 18, borderBottom: '1px solid #ccc' }}><h2>{product.name}</h2><p>{registry[product.category] || product.category} · {product.outputUnit || 'Output unit not set'} · {product.active ? 'Active' : 'Inactive'}</p><button disabled={busy} onClick={() => setEditing(product)}>Edit product</button>{product.photo?.id && <small> · {gallery(product).length} {gallery(product).length === 1 ? 'photo' : 'photos'}</small>}</article>)}
    <h2>Latest audit entries</h2>{audit.map(entry => <details key={entry._id}><summary>{entry.createdAt} · {entry.action} · actor {entry.actor}</summary><pre style={{ overflow: 'auto' }}>{JSON.stringify({ before: entry.before, after: entry.after }, null, 2)}</pre></details>)}
  </main>;
}
