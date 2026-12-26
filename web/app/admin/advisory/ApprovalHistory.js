'use client';
import { useState } from 'react';

const labels = {
  ADVISORY_DRAFT_CREATED: 'Draft created',
  ADVISORY_ACTIVE: 'Approved and activated',
  ADVISORY_RETIRED: 'Retired'
};

export default function ApprovalHistory({ id, request }) {
  const [history, setHistory] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function toggle() {
    if (history) return setHistory(null);
    setBusy(true);
    setError('');
    try {
      setHistory(await request('/rules/' + id + '/history'));
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  return <section className="approval-history">
    <button type="button" disabled={busy} aria-expanded={!!history} onClick={toggle}>
      {busy ? 'Loading history…' : history ? 'Hide approval history' : 'View approval history'}
    </button>
    {error && <p role="alert">{error}</p>}
    {history && <ol>{history.map(row => <li key={row._id}>
      <strong>Revision {row.revision} · {row.status}</strong>
      <p>Source: {row.source || 'Not recorded'}<br />Reviewer: {row.expert || 'Not recorded'}</p>
      {row.events.length === 0 && <small>No audit entries recorded for this revision.</small>}
      <ul>{row.events.map((event, index) => <li key={index}>
        {labels[event.action]} · <time dateTime={event.at}>{new Date(event.at).toLocaleString('en-IN')}</time> · Admin {event.actor}
      </li>)}</ul>
    </li>)}</ol>}
  </section>;
}
