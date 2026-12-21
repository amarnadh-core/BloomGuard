'use client';
import { useEffect, useState } from 'react';
export default function Learn() {
  const [records, setRecords] = useState([]), [error, setError] = useState(''), [loading, setLoading] = useState(true);
  useEffect(() => {
    fetch(`${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000'}/api/v1/content`).then(async response => { const payload = await response.json(); if (!response.ok) throw new Error(payload.error?.message || 'Unable to load content.'); setRecords(payload.data); }).catch(err => setError(err.message)).finally(() => setLoading(false));
  }, []);
  return <main id="main-content">
    <header className="page-title">
      <div className="eyebrow">LEARNING CENTRE</div>
      <h1>Field <i>notes.</i></h1>
      <p>Browse growing guides and answers to common questions about biological control.</p>
    </header>
    {loading && <p role="status">Loading field notes…</p>}
    {error && <p role="alert">{error}</p>}
    {!loading && !error && !records.length && <div className="empty-state"><h2>No field notes yet</h2><a className="text-link" href="/#shop">Explore the collection →</a></div>}
    <div className="reading-list">{records.map(record => {
      const body = <><p>{record.body}</p>{record.source && <p>Source: {record.source}</p>}</>;
      return <article key={record._id}>
        <div className="eyebrow">{record.kind === 'FAQ' ? 'FREQUENTLY ASKED QUESTION' : 'GUIDE'}</div>
        {record.kind === 'FAQ' ? <details><summary>{record.title}</summary>{body}</details> : <><h2>{record.title}</h2>{body}</>}
      </article>;
    })}</div>
  </main>;
}
