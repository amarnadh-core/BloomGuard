import { useState } from 'react';
import { coverage, missingTitles, renewalDays } from '../../../../shared/supplier-review.mjs';

const filters = ['All suppliers', 'Pending review', 'Expiring soon', 'Expired', 'Missing files', 'Suspended'];

const expiry = value => {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : '';
};

export default function ReviewQueue({ rules, categoryNames, suppliers, busy, onReview }) {
  const [filter, setFilter] = useState(filters[0]);
  const [query, setQuery] = useState('');
  const categories = Object.keys(categoryNames);
  const names = list => list.map(key => categoryNames[key]).join(', ');
  const [category, setCategory] = useState('');
  const now = Date.now();
  const rows = suppliers.map(supplier => {
    const authorisations = supplier.authorisations.filter(doc => !category || doc.category === category);
    const summary = coverage({ ...supplier, authorisations }, now, categories);
    const flags = {
      'All suppliers': true,
      'Pending review': supplier.status === 'PENDING' || summary.pending.length > 0,
      'Expiring soon': summary.expiring.length > 0,
      'Expired': summary.expired.length > 0,
      'Missing files': summary.missing.length > 0,
      'Suspended': supplier.status === 'SUSPENDED'
    };
    return { supplier, authorisations, summary, flags };
  }).filter(({ supplier, authorisations }) => (!category || authorisations.length) &&
    [supplier.name, supplier.contactEmail, ...authorisations.map(doc => doc.reference)]
      .some(value => value?.toLowerCase().includes(query.trim().toLowerCase())));
  const visible = rows.filter(row => row.flags[filter]);

  return <section className="supplier-queue">
    <h2>Review queue</h2>
    <div className="supplier-filters">
      <label>Search by supplier, email or reference
        <input type="search" value={query} onChange={e => setQuery(e.target.value)} />
      </label>
      <label>Product category
        <select value={category} onChange={e => setCategory(e.target.value)}>
          <option value="">All categories</option>
          {categories.map(c => <option key={c} value={c}>{categoryNames[c]}</option>)}
        </select>
      </label>
    </div>
    <div className="supplier-tabs">{filters.map(label => <button key={label} type="button"
      aria-pressed={filter === label} onClick={() => setFilter(label)}>
      {label} ({rows.filter(row => row.flags[label]).length})
    </button>)}</div>
    <small>Expiring soon means category coverage ends within {renewalDays} days. Dates are in UTC.</small>
    {!busy && !visible.length && <p>No suppliers match these filters.</p>}
    {visible.map(({ supplier, authorisations, summary }) => <article key={supplier._id}>
      <header><h3>{supplier.name} · {supplier.status}</h3>
        <button type="button" disabled={busy} onClick={() => onReview({ ...supplier,
          reviewNote: supplier.reviewNote || '',
          authorisations: supplier.authorisations.map(doc => ({ ...doc, expiresAt: expiry(doc.expiresAt) }))
        })}>Review</button>
      </header>
      {supplier.contactEmail && <p>{supplier.contactEmail}</p>}
      <p>Cleared categories · {names(summary.cleared) || 'None'}</p>
      {rules.filter(rule => rule.titles.length && authorisations.some(doc => doc.category === rule._id && doc.status !== 'REJECTED'))
        .map(rule => {
          const missing = missingTitles(authorisations, rule._id, rule.titles, now);
          return missing.length > 0 && <p key={rule._id} className="supplier-warning">
            {categoryNames[rule._id]} · Needed at next approval or renewal · {missing.join(', ')}
          </p>;
        })}
      {summary.expiring.length > 0 && <p className="supplier-warning">Renew soon · {names(summary.expiring)}</p>}
      {!authorisations.length && <p>Add an authorisation to start verification.</p>}
      <ul>{authorisations.map(doc => <li key={doc._id}>
        <strong>{categoryNames[doc.category] || `Archived · ${doc.category}`}</strong> · {doc.title || 'Untitled'} · {doc.reference || 'No reference'}
        <br />{doc.status} · {Date.parse(doc.expiresAt) <= now ? 'Expired' : 'Expires'} {expiry(doc.expiresAt) || 'Date missing'}
        {!doc.attachment?.id && doc.status !== 'REJECTED' && <span className="supplier-warning"> · File missing</span>}
      </li>)}</ul>
    </article>)}
  </section>;
}
