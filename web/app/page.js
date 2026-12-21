'use client';

import { useEffect, useState } from 'react';
import Account from './components/Account';
import Orders from './components/Orders';
import Catalogue from './components/Catalogue';
import Brand, { Arrow } from './components/Brand';

import Dialog from './components/Dialog';

function Meadow() {
  const [paused, setPaused] = useState(false);
  return <div className={paused ? 'meadow' : 'meadow moving'}>
    <button className="motion-toggle" onClick={() => setPaused(value => !value)}>
      <span aria-hidden="true">{paused ? '▶' : 'Ⅱ'}</span> {paused ? 'Play' : 'Pause'} animation
    </button>
  </div>;
}

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';
const crops = ['Tomato', 'Chilli', 'Brinjal', 'Cucumber', 'Cotton', 'Mango'];
const pests = ['Two-spotted spider mite', 'Fruit borer', 'Aphid', 'Fruit fly', 'Whitefly'];
const environments = ['Open field', 'Polyhouse', 'Greenhouse'];
function Basket({ items, onClose, onChange, onCheckout }) {
  const total = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  return <Dialog onClose={onClose} label="Shopping basket"><aside className="basket"><div className="basket-head"><div><div className="eyebrow">YOUR BASKET</div><h2>{items.length} line item{items.length === 1 ? '' : 's'}</h2></div><button className="close-btn" aria-label="Close basket" onClick={onClose}>×</button></div>{items.length === 0 ? <div className="empty-basket"><p>Your basket is empty.</p><button className="primary-btn" onClick={onClose}>Continue shopping</button></div> : <><div className="basket-items">{items.map((item) => <div className="basket-item" key={item._id}><div><strong>{item.name}</strong><span>{item.supplier} · {item.packLabel}</span>{item.unavailable && <p role="alert">Offer unavailable — remove this item.</p>}<button aria-label={`Remove ${item.name} from basket`} onClick={() => onChange(item._id, 0)}>Remove</button></div><div className="quantity"><button aria-label={`Decrease packs of ${item.name}`} onClick={() => onChange(item._id, item.quantity <= item.minOrderQuantity ? 0 : item.quantity - 1)}>-</button><span>{item.quantity}</span><button aria-label={`Increase packs of ${item.name}`} onClick={() => onChange(item._id, item.quantity + 1)}>+</button></div><b>₹{(item.price * item.quantity).toLocaleString('en-IN')}</b></div>)}</div><div className="basket-total"><span>Total</span><strong>₹{total.toLocaleString('en-IN')}</strong></div><button className="primary-btn checkout-btn" disabled={items.some(item => item.unavailable)} onClick={onCheckout}>Continue to checkout <span>→</span></button></>}</aside></Dialog>;
}

export default function Home() {
  const [catalogueError, setCatalogueError] = useState('');
  const [references, setReferences] = useState([]);
  const [products, setProducts] = useState([]);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [crop, setCrop] = useState('Tomato');
  const [pest, setPest] = useState('Two-spotted spider mite');
  const [environment, setEnvironment] = useState('Polyhouse');
  const [area, setArea] = useState('1000');
  const [unit, setUnit] = useState('sq m');
  const [result, setResult] = useState(null);
  const [advisoryLoading, setAdvisoryLoading] = useState(false);
  const [cart, setCart] = useState([]);
  const [basketOpen, setBasketOpen] = useState(false);
  const [ordersOpen, setOrdersOpen] = useState(null);
  const [notice, setNotice] = useState('');
  const [session, setSession] = useState(null);
  const [cartBusy, setCartBusy] = useState(false);

  useEffect(() => {
    const token = window.localStorage.getItem('nectar-token');
    if (token) fetch(`${API_URL}/api/v1/auth/me`, { headers: { Authorization: `Bearer ${token}` } })
      .then(async response => { if (!response.ok) throw new Error('Session expired'); return response.json(); })
      .then(async payload => { await startSession({ token, user: payload.data.user }); })
      .catch(() => window.localStorage.removeItem('nectar-token'));
    let cancelled = false;
    fetch(`${API_URL}/api/v1/advisory/reference`).then(r => r.ok ? r.json() : Promise.reject()).then(payload => { if (!cancelled) setReferences(payload.data); }).catch(() => {});
    loadCatalogue();
    return () => { cancelled = true; };
  }, []);

  async function loadCatalogue() {
    setLoadingProducts(true); setCatalogueError('');
    try {
      const response = await fetch(`${API_URL}/api/v1/products`);
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error?.message || 'Catalogue unavailable.');
      setProducts(payload.data);
    } catch (error) { setProducts([]); setCatalogueError(error.message); }
    finally { setLoadingProducts(false); }
  }

  async function cartRequest(path = '', options = {}, token = session?.token) {
    const response = await fetch(`${API_URL}/api/v1/cart${path}`, { ...options, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` } });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error?.message || 'Cart request failed.');
    return payload;
  }
  async function startSession(value) {
    if (!value) { window.localStorage.removeItem('nectar-token'); setSession(null); setCart([]); setOrdersOpen(null); return; }
    window.localStorage.setItem('nectar-token', value.token);
    setSession(value);
    try { setCart(value.user.role === 'CUSTOMER' ? (await cartRequest('', {}, value.token)).data : []); }
    catch (error) { notify(error.message); }
  }

  const cartCount = cart.reduce((sum, item) => sum + item.quantity, 0);

  function notify(message) { setNotice(message); window.setTimeout(() => setNotice(''), 2200); }
  async function addToCart(product) {
    if (!session) { notify('Please sign in before adding products.'); return; }
    const current = cart.find(item => item._id === product._id);
    await changeQuantity(product._id, current ? current.quantity + 1 : product.minOrderQuantity);
  }
  async function changeQuantity(id, quantity) {
    if (cartBusy) return;
    setCartBusy(true);
    try {
      await cartRequest(`/items/${id}`, { method: 'PUT', body: JSON.stringify({ quantity }) });
      setCart((await cartRequest()).data);
    } catch (error) { notify(error.message); }
    finally { setCartBusy(false); }
  }

  async function runAdvisory(event) {
    event.preventDefault(); setAdvisoryLoading(true); setResult(null);
    try {
      const response = await fetch(`${API_URL}/api/v1/advisory/recommend`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ crop, pest, environment, area: Number(area), unit }) });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error?.message || 'Unable to calculate');
      setResult(payload);
    } catch (error) { setResult({ status: 'ERROR', explanation: error.message }); }
    finally { setAdvisoryLoading(false); }
  }

  return <main id="main-content" className="home-page">
    <div className="announcement"><span className="tiny-leaf">✳</span> A little help from nature. A lot of possibility for your field.<a href="/learn">Get to know biocontrol <span aria-hidden="true">↗</span></a></div>
    <header className="site-header"><Brand /><nav aria-label="Main navigation"><a href="#shop">The collection</a><a href="#advisory">Find your solution</a><a href="/learn">Field notes <span aria-hidden="true">↗</span></a></nav><div className="header-actions"><Account api={API_URL} user={session?.user} onSession={startSession} />{session?.user.role === 'CUSTOMER' && <button className="orders-link" onClick={() => setOrdersOpen('history')}>My orders</button>}<button className="cart-button" onClick={() => setBasketOpen(true)}>Basket <b>{cartCount}</b></button></div></header>
    <section id="top" className="hero">
      <div className="hero-copy"><div className="eyebrow"><span className="status-dot" /> BIOLOGICAL PEST CONTROL</div><h1>Small allies.<br /><i>Stronger fields.</i></h1><p>Find beneficial insects, traps and expert guidance for your crop. Compare pack sizes and prices from verified suppliers.</p><div className="hero-actions"><a className="primary-btn" href="#shop">Explore the collection <Arrow /></a><a className="text-link" href="#advisory">Find my solution <Arrow direction="diagonal" /></a></div></div>
      <Meadow />
    </section>
    <section className="principles" aria-label="How the platform helps"><div><span className="principle-number">01</span><div><strong>Know your supplier.</strong><p>Category-specific authorisation checks.</p></div></div><div><span className="principle-number">02</span><div><strong>See what you're getting.</strong><p>Clear pack sizes, prices and batch dates.</p></div></div><div><span className="principle-number">03</span><div><strong>Find advice with a source.</strong><p>Approved rules. No guessing.</p></div></div></section>
    <Catalogue products={products} loading={loadingProducts} error={catalogueError} onRetry={loadCatalogue} onAdd={addToCart} />
    <section id="advisory" className="advisory-section" data-reveal><div className="section-intro"><div className="eyebrow">A LITTLE GUIDANCE GOES A LONG WAY</div><h2>Your field.<br />A more <i>considered</i><br />solution.</h2><p>Tell us what you're growing and what you're seeing. We'll look for an approved match and explain the quantity, step by step.</p><div className="advisory-promise"><span aria-hidden="true">✳</span><p>No approved match?<br /><strong>We'll tell you. We won't guess.</strong></p></div></div>
      <form className="advisory-card" onSubmit={runAdvisory}><div className="form-heading"><span className="eyebrow">THE FIELD FINDER</span><span aria-hidden="true">↗</span></div><h3>Let's start with your crop.</h3>
        <div className="form-step"><label htmlFor="grower-crop"><span>01</span> What are you growing?</label><select id="grower-crop" value={crop} onChange={e => setCrop(e.target.value)}>{[...new Set([...crops, ...references.map(row => row.crop)])].map(x => <option key={x}>{x}</option>)}</select></div>
        <div className="form-step"><label htmlFor="grower-pest"><span>02</span> Which pest are you seeing?</label><select id="grower-pest" value={pest} onChange={e => setPest(e.target.value)}>{[...new Set([...pests, ...references.filter(row => row.crop === crop).map(row => row.pest)])].map(x => <option key={x}>{x}</option>)}</select></div>
        <div className="form-step"><label htmlFor="grower-environment"><span>03</span> Where is it growing?</label><select id="grower-environment" value={environment} onChange={e => setEnvironment(e.target.value)}>{environments.map(x => <option key={x}>{x}</option>)}</select></div>
        <div className="form-step"><label htmlFor="grower-area"><span>04</span> How much cultivated area?</label><div className="area-input"><input id="grower-area" type="number" min="1" required value={area} onChange={e => setArea(e.target.value)} /><select aria-label="Cultivated area unit" value={unit} onChange={e => setUnit(e.target.value)}><option>sq m</option><option>acre</option><option>hectare</option></select></div></div>
        <button className="primary-btn advisory-btn" disabled={advisoryLoading}>{advisoryLoading ? 'Finding an approved match…' : 'Find my recommendation'} <Arrow /></button><p className="form-footnote">Based on expert-reviewed records. Availability is checked separately.</p>
        {result && <div className={`advisory-result ${result.status === 'MATCH' ? 'match' : 'no-match'}`} role="status"><div><strong>{result.status === 'MATCH' ? 'Your approved matches' : result.status === 'NO_MATCH' ? 'No approved match just yet' : 'We couldn’t check that combination'}</strong>{result.status === 'MATCH' ? result.recommendations.map(item => <section key={`${item.ruleId}-${item.offerId}`}><h3>{item.productName}</h3><p>{item.supplier} · {item.quantity} packs</p><p>{item.explanation}</p><p>{item.calculation}</p><p>Source: {item.source} · Expert: {item.expert} · Revision {item.revision}</p><button type="button" disabled={item.availablePacks < item.quantity || cartBusy} onClick={() => { if (!session) { notify('Please sign in first.'); return; } changeQuantity(item.offerId, item.quantity); }}>Set this offer in basket to {item.quantity} packs</button></section>) : <p>{result.explanation}</p>}</div></div>}
      </form>
    </section>
    <section className="field-notes-banner" data-reveal><div className="field-note-art" aria-hidden="true"><span>✳</span><span>↗</span></div><div><div className="eyebrow">A GROWING UNDERSTANDING</div><h2>Good growing starts<br />with <i>knowing.</i></h2><p>Explore the guides and questions in our learning centre.</p><a className="primary-btn light-btn" href="/learn">Explore field notes <Arrow /></a></div><div className="banner-side-note">OBSERVE.<br />UNDERSTAND.<br />GROW.</div></section>
    <footer className="site-footer"><div><Brand /><p>Small allies. A bigger difference.</p></div><div className="footer-links"><a href="#shop">The collection</a><a href="#advisory">Find your solution</a><a href="/learn">Field notes ↗</a></div><div className="footer-bottom"><span>© Nectar & Nymph</span><span>Growing thoughtfully, together.</span><a href="#top">Back to top ↑</a></div></footer>
    {basketOpen && <Basket items={cart} onClose={() => setBasketOpen(false)} onChange={changeQuantity} onCheckout={() => { if (!session) { notify('Please sign in first.'); return; } setBasketOpen(false); setOrdersOpen('checkout'); }} />}
    {ordersOpen && session && <Orders api={API_URL} token={session.token} checkout={ordersOpen === 'checkout'} onClose={() => setOrdersOpen(null)} onCreated={async () => { setCart((await cartRequest()).data); setOrdersOpen('history'); notify('Unpaid order created. Payment is pending.'); }} />}
    {notice && <div className="toast" role="status"><span aria-hidden="true">i</span>{notice}<button aria-label="Dismiss notification" onClick={() => setNotice('')}>×</button></div>}
  </main>;
}
