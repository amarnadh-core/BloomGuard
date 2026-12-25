'use client';
import { useEffect, useRef, useState } from 'react';
import { FilePicker, DownloadFile, encodeFile } from '../../components/Attachment';
const categories = ['PREDATOR_MITE', 'TRICHOGRAMMA_CARD', 'PHEROMONE_TRAP'];
const blankDoc = () => ({ title: '', reference: '', category: categories[0], status: 'PENDING', expiresAt: '', reviewNote: '' });
export default function Suppliers() {
  const [suppliers, setSuppliers] = useState([]), [edit, setEdit] = useState(null), [error, setError] = useState(''), [busy, setBusy] = useState(true);
  const [success, setSuccess] = useState('');
  const reviewForm = useRef(null);
  useEffect(() => { if (edit) reviewForm.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, [edit?._id]);
  async function request(path = '', options = {}) {
    const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000'}/api/v1/admin/suppliers${path}`, { ...options, headers: { Authorization: `Bearer ${localStorage.getItem('nectar-token')}`, 'Content-Type': 'application/json' } });
    const payload = await response.json(); if (!response.ok) throw new Error(payload.error?.message || 'Request failed'); return payload.data;
  }
  async function run(fn) { setBusy(true); setError(''); setSuccess(''); try { await fn(); } catch (err) { setError(err.message); } finally { setBusy(false); } }
  async function load() { setSuppliers(await request()); }
  useEffect(() => { run(load); }, []);
  async function create(event) {
    event.preventDefault(); const form = event.currentTarget, data = Object.fromEntries(new FormData(form));
    await run(async () => { await request('', { method: 'POST', body: JSON.stringify(data) }); form.reset(); await load(); });
  }
  function documentChange(index, field, value) { setEdit(current => ({ ...current, authorisations: current.authorisations.map((doc, i) => i === index ? { ...doc, [field]: value } : doc) })); }
  return <main id="main-content" style={{ maxWidth: 1000, padding: 24, margin: '30px auto' }}>
    <h1>Suppliers and authorisations</h1>
    <p>Attach a private copy to each authorisation and record your decision. Only administrators can download supplier files. Mandatory licence types still require legal review.</p>
    {error && <p role="alert">{error}</p>}{busy && <p>Please wait…</p>}
    {success && <p role="status">{success}</p>}
    <form onSubmit={create}><h2>Create supplier</h2><label>Name <input name="name" maxLength={200} required /></label> <label>Contact email {/* Temp Mail extensions may decorate email inputs before hydration. */}<input suppressHydrationWarning type="email" name="contactEmail" maxLength={254} /></label> <button disabled={busy}>Create pending supplier</button></form>
    <button disabled={busy} onClick={() => run(async () => { await load(); setEdit(null); })}>Reload</button>
    {suppliers.map(supplier => <article key={supplier._id} style={{ padding: 18, borderBottom: '1px solid #aaa' }}><h3>{supplier.name} · {supplier.status}</h3><p>{supplier.contactEmail}</p><ul>{supplier.authorisations.map(doc => <li key={doc._id}>{doc.title} · {doc.category} · {doc.status} · expires {new Date(doc.expiresAt).toISOString().slice(0, 10)}</li>)}</ul><button disabled={busy} onClick={() => setEdit({ ...supplier, reviewNote: supplier.reviewNote || '', authorisations: supplier.authorisations.map(doc => ({ ...doc, expiresAt: new Date(doc.expiresAt).toISOString().slice(0, 10) })) })}>Review</button></article>)}
    {edit && <form ref={reviewForm} onSubmit={event => { event.preventDefault(); run(async () => {
      if (edit.status === 'VERIFIED' && !edit.authorisations.some(doc => doc.status === 'APPROVED' && Date.parse(`${doc.expiresAt}T23:59:59.000Z`) > Date.now())) throw new Error('To verify this supplier, add an authorisation, complete its fields, choose APPROVED, and enter an expiry date that has not passed.');
      const bytes = edit.authorisations.reduce((sum, doc) => sum + (doc.file?.size || 0), 0);
      if (bytes > 2 * 1024 * 1024) throw new Error('Attach up to 2 MB per save. Save additional documents in a separate review.');
      const authorisations = await Promise.all(edit.authorisations.map(async ({ file, ...doc }) => ({
        ...doc, upload: await encodeFile(file), expiresAt: `${doc.expiresAt}T23:59:59.000Z`
      })));
      await request(`/${edit._id}`, { method: 'PUT', body: JSON.stringify({ ...edit, version: edit.__v, authorisations }) });
      const status = edit.status; await load(); setEdit(null); setSuccess(`Supplier review saved: ${status}.`);
    }); }} style={{ display: 'grid', gap: 16, padding: 24 }}>
      <p>To verify: add an authorisation, enter its document reference and expiry, mark it APPROVED, then choose VERIFIED for the supplier and save. Both review notes are required.</p>
      <p>The document reference is the licence or permit number. It is separate from the inventory batch number.</p>
      {error && <p role="alert">{error}</p>}
      <h2>Review {edit.name}</h2><label>Status <select value={edit.status} onChange={e => setEdit({ ...edit, status: e.target.value })}>{['PENDING', 'VERIFIED', 'SUSPENDED'].map(status => <option key={status}>{status}</option>)}</select></label>
      <label>Review note <textarea required maxLength={2000} value={edit.reviewNote} onChange={e => setEdit({ ...edit, reviewNote: e.target.value })} /></label>
      {edit.authorisations.map((doc, index) => <fieldset key={`${edit._id}-${doc._id || index}`}><legend>Authorisation {index + 1}</legend>
        <DownloadFile file={doc.attachment} />
        <FilePicker label={doc.attachment ? 'Replace document on save' : 'Supporting document (optional)'}
          disabled={busy} onChange={file => documentChange(index, 'file', file)} />
        {['title', 'reference', 'reviewNote'].map(field => <label key={field}>{{ title: 'Document title', reference: 'Authorisation document reference / permit number', reviewNote: 'Document review note' }[field]} <input required maxLength={500} value={doc[field]} onChange={e => documentChange(index, field, e.target.value)} /></label>)}
        <label>Category <select value={doc.category} onChange={e => documentChange(index, 'category', e.target.value)}>{categories.map(c => <option key={c}>{c}</option>)}</select></label>
        <label>Expiry (end of UTC day) <input type="date" required value={doc.expiresAt} onChange={e => documentChange(index, 'expiresAt', e.target.value)} /></label>
        <label>Review status <select value={doc.status} onChange={e => documentChange(index, 'status', e.target.value)}>{['PENDING', 'APPROVED', 'REJECTED'].map(status => <option key={status}>{status}</option>)}</select></label>
      </fieldset>)}
      <button type="button" disabled={busy} onClick={() => setEdit({ ...edit, authorisations: [...edit.authorisations, blankDoc()] })}>Add authorisation</button>
      <button disabled={busy}>Save review</button><button type="button" disabled={busy} onClick={() => setEdit(null)}>Cancel</button>
    </form>}
  </main>;
}
