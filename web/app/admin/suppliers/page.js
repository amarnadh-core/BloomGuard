'use client';
import { useEffect, useRef, useState } from 'react';
import { FilePicker, DownloadFile, encodeFile } from '../../components/Attachment';
import { categories as defaults, categoryNames as builtins, currentApproval, needsUpload } from '../../../../shared/supplier-review.mjs';
import ReviewQueue from './ReviewQueue';
import Requirements from './Requirements';
function expiryForSave(doc, prior) {
  return prior?.expiresAt?.slice(0, 10) === doc.expiresAt ? prior.expiresAt : `${doc.expiresAt}T23:59:59.999Z`;
}
const blankDoc = () => ({ title: '', reference: '', category: defaults[0], status: 'PENDING', expiresAt: '', reviewNote: '' });
export default function Suppliers() {
  const [categoryNames, setCategoryNames] = useState(builtins);
  const categories = Object.keys(categoryNames);
  const [suppliers, setSuppliers] = useState([]), [edit, setEdit] = useState(null), [error, setError] = useState(''), [busy, setBusy] = useState(true);
  const [success, setSuccess] = useState('');
  const [rules, setRules] = useState([]);
  const [settings, setSettings] = useState(false);
  const required = category => rules.find(rule => rule._id === category)?.titles || [];
  const reviewForm = useRef(null);
  useEffect(() => { if (edit) reviewForm.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, [edit?._id]);
  async function request(path = '', options = {}, resource = 'suppliers') {
    const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000'}/api/v1/admin/${resource}${path}`, { ...options, headers: { Authorization: `Bearer ${localStorage.getItem('nectar-token')}`, 'Content-Type': 'application/json' } });
    const payload = await response.json(); if (!response.ok) throw new Error(payload.error?.message || 'Request failed'); return payload.data;
  }
  async function run(fn) { setBusy(true); setError(''); setSuccess(''); try { await fn(); } catch (err) { setError(err.message); } finally { setBusy(false); } }
  async function load() {
    const [suppliers, registry, policies] = await Promise.all([request(), request('', {}, 'categories'), request('', {}, 'document-requirements')]);
    setRules(policies);
    setSuppliers(suppliers);
    setCategoryNames(registry);
  }
  useEffect(() => { run(load); }, []);
  async function create(event) {
    event.preventDefault(); const form = event.currentTarget, data = Object.fromEntries(new FormData(form));
    await run(async () => { await request('', { method: 'POST', body: JSON.stringify(data) }); form.reset(); await load(); });
  }
  function documentChange(index, field, value) { setEdit(current => ({ ...current, authorisations: current.authorisations.map((doc, i) => i === index ? { ...doc, [field]: value } : doc) })); }
  return <main id="main-content" style={{ maxWidth: 1000, padding: 24, margin: '30px auto' }}>
    <h1>Suppliers and authorisations</h1>
    <p>Attach a private copy to each authorisation and record your decision. Only administrators can download supplier files. Mandatory licence types still require legal review.</p>
    {!edit && error && <p role="alert">{error}</p>}{busy && <p>Please wait…</p>}
    {success && <p role="status">{success}</p>}
    <button disabled={busy || !!edit} onClick={() => { setSettings(!settings); setSuccess(''); setError(''); }}>
      {settings ? 'Back to suppliers' : 'Document requirements'}
    </button>
    {settings ? <Requirements names={categoryNames} rules={rules} busy={busy}
      onSave={(category, version, titles) => run(async () => {
        const saved = await request('/' + category, { method: 'PUT', body: JSON.stringify({ version, titles }) }, 'document-requirements');
        setRules(current => [...current.filter(rule => rule._id !== category), saved]);
        setSuccess(`Requirements saved for ${categoryNames[category]}.`);
      })} /> : <>
    <form onSubmit={create}><h2>Create supplier</h2><label>Name <input name="name" maxLength={200} required /></label> <label>Contact email {/* Temp Mail extensions may decorate email inputs before hydration. */}<input suppressHydrationWarning type="email" name="contactEmail" maxLength={254} /></label> <button disabled={busy}>Create pending supplier</button></form>
    <button disabled={busy} onClick={() => run(async () => { await load(); setEdit(null); })}>Reload</button>
    <ReviewQueue rules={rules} categoryNames={categoryNames} suppliers={suppliers} busy={busy} onReview={row => setEdit({ ...row,
      authorisations: row.authorisations.filter(doc => Object.hasOwn(categoryNames, doc.category))
    })} />
    {edit && <form ref={reviewForm} onSubmit={event => { event.preventDefault(); run(async () => {
      const saved = suppliers.find(supplier => supplier._id === edit._id);
      const previous = new Map(saved?.authorisations.map(doc => [doc._id, doc]));
      const prepared = edit.authorisations.map(doc => ({
        ...doc, title: doc.title.trim(), reference: doc.reference.trim(),
        expiresAt: expiryForSave(doc, previous.get(doc._id))
      }));
      if (edit.status === 'VERIFIED' && !prepared.some(doc => currentApproval(doc, Date.now()))) {
        throw new Error('Verification requires at least one current approved authorisation.');
      }

      prepared.forEach((doc, index) => {

        if (!doc.file && needsUpload(doc, previous.get(doc._id))) {
          throw new Error(`Attach a supporting file for authorisation ${index + 1} before saving.`);
        }
      });
      const bytes = edit.authorisations.reduce((sum, doc) => sum + (doc.file?.size || 0), 0);
      if (bytes > 2 * 1024 * 1024) throw new Error('Attach up to 2 MB per save. Save additional documents in a separate review.');
      const authorisations = await Promise.all(prepared.map(async ({ file, ...doc }) => ({
        ...doc, upload: await encodeFile(file)
      })));
      await request(`/${edit._id}`, { method: 'PUT', body: JSON.stringify({ ...edit, version: edit.__v, authorisations }) });
      const status = edit.status; await load(); setEdit(null); setSuccess(`Supplier review saved: ${status}.`);
    }); }} style={{ display: 'grid', gap: 16, padding: 24 }}>
      {error && <p role="alert">{error}</p>}
      <p>To verify: attach evidence for the selected category, enter its document reference and expiry, mark it APPROVED, then choose VERIFIED for the supplier and save. Both review notes are required.</p>
      <p>The document reference is the licence or permit number. It is separate from the inventory batch number.</p>
      <h2>Review {edit.name}</h2>
      {suppliers.find(row => row._id === edit._id)?.authorisations.filter(doc => !Object.hasOwn(categoryNames, doc.category))
        .map(doc => <p key={doc._id}>Archived category · {doc.category} · {doc.title} <DownloadFile file={doc.attachment} /></p>)}
      <p>New approvals and changes to the title, category, reference or expiry require a supporting file. New documents can stay pending without a file. Add a separate entry for a renewal to preserve the prior record.</p>
      <label>Status <select value={edit.status} onChange={e => setEdit({ ...edit, status: e.target.value })}>{['PENDING', 'VERIFIED', 'SUSPENDED'].map(status => <option key={status}>{status}</option>)}</select></label>
      <label>Review note <textarea required maxLength={2000} value={edit.reviewNote} onChange={e => setEdit({ ...edit, reviewNote: e.target.value })} /></label>
      {edit.authorisations.map((doc, index) => <fieldset key={`${edit._id}-${doc._id || index}`}><legend>Authorisation {index + 1}</legend>
        <DownloadFile file={doc.attachment} />
        <FilePicker label={doc.attachment ? 'Replace document on save' : 'Supporting file for approval'}
          disabled={busy} onChange={file => documentChange(index, 'file', file)} />
        {['title', 'reference', 'reviewNote'].map(field => <label key={field}>{{ title: 'Document title', reference: 'Authorisation document reference / permit number', reviewNote: 'Document review note' }[field]} <input required maxLength={500} value={doc[field]} onChange={e => documentChange(index, field, e.target.value)} /></label>)}
        <label>Category <select value={doc.category} onChange={e => documentChange(index, 'category', e.target.value)}>{categories.map(c => <option key={c} value={c}>{categoryNames[c]}</option>)}</select></label>
        {required(doc.category).length > 0 && <label>Required document type
          <select value={required(doc.category).includes(doc.title) ? doc.title : ''}
            onChange={event => documentChange(index, 'title', event.target.value)}>
            <option value="">Choose a title or enter a custom title above</option>
            {required(doc.category).map(title => <option key={title}>{title}</option>)}
          </select>
        </label>}
        <label>Expiry (end of UTC day) <input type="date" required value={doc.expiresAt} onChange={e => documentChange(index, 'expiresAt', e.target.value)} /></label>
        <label>Review status <select value={doc.status} onChange={e => documentChange(index, 'status', e.target.value)}>{['PENDING', 'APPROVED', 'REJECTED'].map(status => <option key={status}>{status}</option>)}</select></label>
      </fieldset>)}
      <button type="button" disabled={busy} onClick={() => setEdit({ ...edit, authorisations: [...edit.authorisations, blankDoc()] })}>Add authorisation</button>
      <button disabled={busy}>Save review</button><button type="button" disabled={busy} onClick={() => setEdit(null)}>Cancel</button>
    </form>}
    </>}
  </main>;
}
