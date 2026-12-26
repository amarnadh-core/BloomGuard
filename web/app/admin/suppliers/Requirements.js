import { useState } from 'react';

export default function Requirements({ names, rules, onSave, busy }) {
  const [category, setCategory] = useState(Object.keys(names)[0]);
  const selected = rules.find(rule => rule._id === category);
  return <section className="supplier-queue">
    <h2>Document requirements</h2>
    <p>Set the files needed for each new approval or renewal. Existing approvals keep their terms until renewal. These are operational rules pending legal review.</p>
    <label>Choose product category
      <select disabled={busy} value={category} onChange={event => setCategory(event.target.value)}>
        {Object.entries(names).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
      </select>
    </label>
    <RuleForm key={category + ':' + selected?.__v} name={names[category]} rule={selected}
      busy={busy} save={titles => onSave(category, selected?.__v ?? -1, titles)} />
  </section>;
}

function RuleForm({ name, rule, busy, save }) {
  const [titles, setTitles] = useState(rule?.titles || []);
  const [entry, setEntry] = useState('');
  const [error, setError] = useState('');
  const changed = JSON.stringify(titles) !== JSON.stringify(rule?.titles || []);
  function add() {
    const title = entry.trim().replace(/\s+/g, ' ');
    if (!title || titles.some(item => item.toLowerCase() === title.toLowerCase())) {
      setError('Enter a distinct document type.');
      return;
    }
    setTitles([...titles, title]);
    setEntry('');
    setError('');
  }
  return <form onSubmit={event => { event.preventDefault(); if (entry.trim()) add(); else if (changed) save(titles); }}>
    <h3>{name}</h3>
    <p>Each listed type needs an approved, unexpired file. An empty list requires one current approved authorisation of any type.</p>
    <ul>{titles.map(title => <li key={title}>{title} <button type="button" disabled={busy}
      aria-label={`Remove ${title}`} onClick={() => setTitles(titles.filter(item => item !== title))}>Remove</button></li>)}</ul>
    <div className="supplier-filters">
      <label>Document type<input maxLength={100} value={entry} disabled={busy || titles.length >= 20}
        onChange={event => setEntry(event.target.value)} /></label>
      <button type="button" disabled={busy || !entry.trim() || titles.length >= 20} onClick={add}>Add type</button>
    </div>
    {error && <p role="alert">{error}</p>}
    <button disabled={busy || !changed || !!entry.trim()}>Save requirements</button>
    {changed && <small> Unsaved changes. Switching categories discards edits.</small>}
  </form>;
}
