'use client';
import { useEffect, useState } from 'react';
const empty = { title: '', kind: 'ARTICLE', body: '', source: '', status: 'DRAFT' };
export default function ContentAdmin() {
  const [records, setRecords] = useState([]), [editing, setEditing] = useState(null), [busy, setBusy] = useState(true), [error, setError] = useState('');
  async function request(path = '', options = {}) {
    const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000'}/api/v1/admin/content${path}`, { ...options, headers: { Authorization: `Bearer ${localStorage.getItem('nectar-token')}`, 'Content-Type': 'application/json' } });
    const payload = await response.json(); if (!response.ok) throw new Error(payload.error?.message || 'Request failed.'); return payload.data;
  }
  async function run(fn) { setBusy(true); setError(''); try { await fn(); } catch (err) { setError(err.message); } finally { setBusy(false); } }
  async function load() { setRecords(await request()); }
  useEffect(() => { run(load); }, []);
  async function save(event) {
    event.preventDefault(); const data = Object.fromEntries(new FormData(event.currentTarget));
    await run(async () => { await request(editing._id ? `/${editing._id}` : '', { method: editing._id ? 'PUT' : 'POST', body: JSON.stringify({ ...data, version: editing.__v }) }); setEditing(null); await load(); });
  }
  return <main id="main-content" style={{ maxWidth: 900, margin: '40px auto', padding: 24 }}><h1>Articles and FAQs</h1><p><a href="/learn">View published field notes ↗</a></p>{error && <p role="alert">{error}</p>}{busy && <p>Please wait…</p>}<button disabled={busy} onClick={() => setEditing({ ...empty })}>New content</button> <button disabled={busy} onClick={() => run(async () => { await load(); setEditing(null); })}>Reload</button>
    {editing && <form onSubmit={save} key={editing._id || 'new'} style={{ display: 'grid', gap: 15, margin: '24px 0' }}><label>Title <input name="title" required maxLength={200} defaultValue={editing.title} /></label><label>Kind <select name="kind" defaultValue={editing.kind}><option>ARTICLE</option><option>FAQ</option></select></label><label>Body (plain text) <textarea name="body" rows={14} required maxLength={30000} defaultValue={editing.body} /></label><label>Source <input name="source" maxLength={1000} defaultValue={editing.source} /></label><label>Visibility <select name="status" defaultValue={editing.status}><option>DRAFT</option><option>PUBLISHED</option></select></label><button disabled={busy}>Save content</button><button type="button" disabled={busy} onClick={() => setEditing(null)}>Cancel</button></form>}
    {records.map(record => <article key={record._id} style={{ padding: 18, borderBottom: '1px solid #ccc' }}><h2>{record.title}</h2><p>{record.kind} · {record.status}</p><button disabled={busy} onClick={() => setEditing(record)}>Edit / Publish / Unpublish</button></article>)}
    </main>;
}
