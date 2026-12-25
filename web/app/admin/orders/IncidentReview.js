'use client';
import { useEffect, useState } from 'react';
import QualityDetails from '../../components/QualityDetails';
import { DownloadFile } from '../../components/Attachment';
export default function IncidentReview({ request }) {
  const [reports, setReports] = useState([]), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  async function load() { setReports(await request('/incidents')); }
  useEffect(() => { load().catch(err => setError(err.message)); }, []);
  return <section><h2>Delivery quality reports</h2>{error && <p role="alert">{error}</p>}<button disabled={busy} onClick={() => load().catch(err => setError(err.message))}>Refresh reports</button>{!reports.length && <p>No quality reports.</p>}
    {reports.map(report => <article key={report._id} style={{ padding: 20, borderBottom: '1px solid #ccc' }}><h3>{report.productName} · {report.type}</h3><p>Order {report.order} · Batch {report.batchId} · {report.status}</p><p>{report.description}</p><QualityDetails report={report} /><DownloadFile file={report.attachment} /><p>Evidence reference: {report.evidenceReference || 'Not supplied'}</p>
      {report.status === 'RESOLVED' ? <p>{report.outcome}: {report.resolution}</p> : <form key={`${report._id}-${report.__v}`} onSubmit={event => {
        event.preventDefault(); const data = Object.fromEntries(new FormData(event.currentTarget)); setBusy(true); setError('');
        request(`/incidents/${report._id}`, { method: 'PUT', body: JSON.stringify({ ...data, version: report.__v }) }).then(load).catch(err => setError(err.message)).finally(() => setBusy(false));
      }} style={{ display: 'grid', gap: 10 }}><label>Status <select name="status" defaultValue="UNDER_REVIEW"><option>UNDER_REVIEW</option><option>RESOLVED</option></select></label><label>Outcome when resolving <select name="outcome"><option>REPLACEMENT_RECOMMENDED</option><option>REFUND_RECOMMENDED</option><option>REJECTED</option></select></label><label>Review / resolution note <textarea name="resolution" required maxLength={2000} defaultValue={report.resolution || ''} /></label><button disabled={busy}>Save review</button></form>}
    </article>)}<p>Recommendations record the review decision. They do not issue refunds or replacement orders.</p></section>;
}
