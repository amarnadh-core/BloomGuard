'use client';
import { useState } from 'react';
import Dialog from './Dialog';

export default function Account({ user, onSession, api }) {
  const [open, setOpen] = useState(false);
  const [register, setRegister] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event) {
    event.preventDefault(); setBusy(true); setError('');
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    try {
      const response = await fetch(`${api}/api/v1/auth/${register ? 'register' : 'login'}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(fields) });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error?.message || 'Sign in failed.');
      await onSession(payload.data);
      setRegister(false);
      setOpen(false);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  return <>
    {user?.role === 'ADMIN' && <a href="/admin">Admin dashboard</a>}
    {user ? <div className="account-summary"><span>{user.name}</span> <button onClick={() => onSession(null)}>Sign out</button></div> : <button className="account-button" onClick={() => setOpen(true)}>My account <span aria-hidden="true">↗</span></button>}
    {open && <Dialog onClose={() => setOpen(false)} label="Account access"><section className="basket account-panel"><button className="dialog-close" aria-label="Close account form" onClick={() => setOpen(false)}>×</button><p className="eyebrow">YOUR GROWING SPACE</p><h2 id="account-title">{register ? 'Create account' : 'Sign in'}</h2><form onSubmit={submit} style={{ display: 'grid', gap: 16, marginTop: 24 }}>
      {register && <label>Name <input name="name" autoComplete="name" required minLength={2} maxLength={100} /></label>}
      <label>Email <input name="email" type="email" autoComplete="email" required maxLength={254} /></label>
      <label>Password <input name="password" type="password" autoComplete={register ? 'new-password' : 'current-password'} required minLength={8} maxLength={128} /></label>
      {error && <p role="alert">{error}</p>}
      <button className="primary-btn" disabled={busy}>{busy ? 'Please wait…' : register ? 'Register' : 'Sign in'}</button>
    </form><button disabled={busy} onClick={() => { setRegister(!register); setError(''); }}>{register ? 'Already have an account? Sign in' : 'Create an account'}</button></section></Dialog>}
  </>;
}
