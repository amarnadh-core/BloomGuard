import { useState } from 'react';

export default function CategoryActions({ registry, custom, busy, request, run, onClosed }) {
  const [source, setSource] = useState('');
  const [count, setCount] = useState(null);
  const [target, setTarget] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const action = target ? 'merge' : 'retire';
  function choose(code) {
    setSource(code);
    setTarget('');
    setConfirmed(false);
    setCount(null);
    if (code) run(async () => {
      const usage = await request('/categories/' + encodeURIComponent(code) + '/usage');
      setCount(usage.count);
    });
  }
  function submit(event) {
    event.preventDefault();
    if (!confirmed || count === null || (!target && count)) return;
    run(async () => {
      const result = await request('/categories/' + encodeURIComponent(source) + '/close', {
        method: 'POST', body: JSON.stringify({ action, previous: registry[source], count,
          target, destinationName: registry[target] })
      });
      choose('');
      await onClosed(result);
    });
  }
  return <details>
    <summary>Merge or retire a category</summary>
    <form onSubmit={submit}>
      <label>Source category
        <select required disabled={busy} value={source} onChange={event => choose(event.target.value)}>
          <option value="">Select a custom category</option>
          {custom.map(code => <option key={code} value={code}>{registry[code]}</option>)}
        </select>
      </label>
      {count !== null && <>
        <p>{count} linked {count === 1 ? 'product' : 'products'}, including inactive listings. Past orders retain their original category.</p>
        <label>Destination
          <select required={count > 0} disabled={busy} value={target}
            onChange={event => { setTarget(event.target.value); setConfirmed(false); }}>
            <option value="">{count ? 'Select a destination to merge' : 'Retire without merging'}</option>
            {Object.entries(registry).filter(([code]) => code !== source)
              .map(([code, label]) => <option key={code} value={code}>{label}</option>)}
          </select>
        </label>
        {target && <p>Products move to {registry[target]}. Supplier approvals and document rules stay with their original category. Offers may disappear until the supplier qualifies.</p>}
        {(target || count === 0) && <>
          <label><input type="checkbox" checked={confirmed} disabled={busy} onChange={event => setConfirmed(event.target.checked)} />
            I understand that {registry[source]} will be archived permanently and its code reserved.</label>
          <button disabled={busy || !confirmed}>{target ? 'Merge categories' : 'Retire category'}</button>
        </>}
      </>}
    </form>
  </details>;
}
