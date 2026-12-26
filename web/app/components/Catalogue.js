'use client';
import { useMemo, useState } from 'react';
import { filterCatalogue, parseFilters } from '../../../shared/catalogue.mjs';
import ProductImage from './ProductImage';
import { categoryNames } from '../../../shared/supplier-review.mjs';
import { Arrow, LeafMark } from './Brand';
const blank = { q: '', category: '', supplier: '', pest: '', minPrice: '', maxPrice: '', inStock: 'false', sort: 'name' };

function ProductCard({ product, onAdd }) {
  const [selected, setSelected] = useState('');
  const offer = product.offers.find(item => item._id === selected) || product.offers[0];
  const label = product.categoryName || categoryNames[product.category] || product.category;
  return <article className="product-card">
    <a className={`product-art ${product.category.toLowerCase()}`} href={`/products/${product._id}`} aria-label={`View ${product.name}`}><span className="product-category">{label}</span><ProductImage product={product} /><span className="art-index">BIOLOGICAL ESSENTIALS</span><span className="art-link" aria-hidden="true">↗</span></a>
    <div className="product-copy"><div className="product-meta"><span className={`availability ${offer.availablePacks < offer.minOrderQuantity ? 'unavailable' : ''}`}><span className="status-dot" />{offer.availablePacks < offer.minOrderQuantity ? 'Out of stock' : 'In stock'}</span><span>{product.offers.length} offer{product.offers.length === 1 ? '' : 's'}</span></div><h3><a href={`/products/${product._id}`}>{product.name}</a></h3><p className="product-target">For {product.targetPests.join(' · ') || 'details, see product specifications'}</p>
      <label className="offer-selector">Supplier offer <select value={offer._id} onChange={e => setSelected(e.target.value)}>{product.offers.map(item => <option key={item._id} value={item._id}>{item.supplier} · ₹{item.price} · {item.packLabel}</option>)}</select></label>
      <div className="pack-facts"><span>{offer.unitsPerPack} {product.outputUnit} / pack</span><span>Min. {offer.minOrderQuantity} pack{offer.minOrderQuantity === 1 ? '' : 's'}</span></div>
      <div className="product-price-row"><div className="product-price">₹{offer.price.toLocaleString('en-IN')}<small>per pack</small></div><button className="add-btn" disabled={offer.availablePacks < offer.minOrderQuantity} onClick={() => onAdd(offer, product)} aria-label={`Add ${product.name} from ${offer.supplier}`}>+</button></div>
      <a className="product-details-link" href={`/products/${product._id}`}>Details & compare offers <Arrow direction="diagonal" /></a>
    </div>
  </article>;
}
export default function Catalogue({ products, loading, error, onRetry, onAdd }) {
  const categories = useMemo(() => {
    const names = new Map(Object.entries(categoryNames));
    for (const product of products) names.set(product.category, product.categoryName || names.get(product.category) || product.category);
    return [['', 'All essentials'], ...names];
  }, [products]);
  const [filters, setFilters] = useState(blank), [filtersOpen, setFiltersOpen] = useState(false);
  const suppliers = useMemo(() => [...new Map(products.flatMap(p => p.offers.map(o => [o.supplierId, o.supplier]))).entries()].sort((a, b) => a[1].localeCompare(b[1])), [products]);
  const pests = useMemo(() => [...new Set(products.flatMap(p => p.targetPests))].sort(), [products]);
  const results = useMemo(() => { try { return { data: filterCatalogue(products, parseFilters(filters, categories.map(([key]) => key))), error: '' }; } catch (err) { return { data: [], error: err.message }; } }, [products, filters, categories]);
  const change = (key, value) => setFilters(current => ({ ...current, [key]: value }));
  const activeFilters = ['supplier', 'pest', 'minPrice', 'maxPrice'].filter(key => filters[key]).length + (filters.inStock === 'true' ? 1 : 0);
  return <section id="shop" className="shop-section" data-reveal>
    <div className="section-heading"><div><div className="eyebrow">THE COLLECTION / BIOLOGICAL ESSENTIALS</div><h2>Good things.<br /><i>Small packages.</i></h2></div><p>Meet the little allies that make a difference.<br />Compare verified suppliers, packs and prices<br className="desktop-break" /> to find what works for your field.</p></div>
    <div className="category-tabs" aria-label="Filter by product category">{categories.map(([id, label], index) => <button aria-pressed={filters.category === id} key={id} className={filters.category === id ? 'active' : ''} onClick={() => change('category', id)}><span>0{index + 1}</span>{label}{filters.category === id && <span aria-hidden="true">↗</span>}</button>)}</div>
    <div className="catalogue-toolbar"><label className="catalogue-search"><span aria-hidden="true">⌕</span><input id="catalogue-search" aria-label="Search products, pests or suppliers" placeholder="Search products, pests or suppliers…" type="search" maxLength={200} value={filters.q} onChange={e => change('q', e.target.value)} /></label><button className="filter-toggle" aria-expanded={filtersOpen} aria-controls="catalogue-filters" onClick={() => setFiltersOpen(!filtersOpen)}>Filters {activeFilters ? `(${activeFilters})` : ''} <span aria-hidden="true">☷</span></button><label className="sort-label">Sort by<select value={filters.sort} onChange={e => change('sort', e.target.value)}><option value="name">Product name</option><option value="price-asc">Lowest pack price</option><option value="price-desc">Highest pack price</option></select></label></div>
    <div className="catalogue-layout"><aside id="catalogue-filters" className={`catalogue-filters ${filtersOpen ? 'is-open' : ''}`} aria-label="Catalogue filters"><div className="filter-heading"><h3>Refine your search</h3><button onClick={() => setFilters(blank)}>Reset</button></div>
      <label>Supplier<select value={filters.supplier} onChange={e => change('supplier', e.target.value)}><option value="">All suppliers</option>{suppliers.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
      <label>Target pest<select value={filters.pest} onChange={e => change('pest', e.target.value)}><option value="">All pests</option>{pests.map(p => <option key={p}>{p}</option>)}</select></label>
      <fieldset className="price-filter"><legend>Pack price / ₹</legend><label><span className="sr-only">Minimum pack price</span><input placeholder="Min" type="number" min="0" max="1000000" step="0.01" value={filters.minPrice} onChange={e => change('minPrice', e.target.value)} /></label><span aria-hidden="true">—</span><label><span className="sr-only">Maximum pack price</span><input placeholder="Max" type="number" min="0" max="1000000" step="0.01" value={filters.maxPrice} onChange={e => change('maxPrice', e.target.value)} /></label></fieldset>
      <label className="checkbox-label"><input type="checkbox" checked={filters.inStock === 'true'} onChange={e => change('inStock', String(e.target.checked))} /><span>In-stock offers only<small>Enough stock for the minimum order</small></span></label>
      <button className="refresh-link" onClick={onRetry} disabled={loading}>Refresh availability <span aria-hidden="true">↻</span></button>
      <div className="filter-note"><LeafMark /><strong>Consider the whole pack.</strong><p>Pack sizes vary between suppliers. Compare units per pack alongside the price.</p></div>
    </aside>
    <div className="catalogue-results" aria-busy={loading}>
      <div className="results-line"><p role="status">{loading ? 'Finding the little things…' : `${results.data.length} product${results.data.length === 1 ? '' : 's'} in this collection`}</p><span>CURATED WITH CARE</span></div>
      {error && <div className="notice error-notice" role="alert"><strong>We couldn't load the collection.</strong><p>{error}</p><button onClick={onRetry}>Try again ↗</button></div>}
      {results.error && <p className="notice error-notice" role="alert">{results.error}</p>}
      {loading && !products.length && <div className="product-grid">{[1, 2, 3].map(i => <div className="skeleton-card" key={i} aria-hidden="true"><div /><span /><span /></div>)}</div>}
      {!loading && !error && !results.error && !results.data.length && <div className="empty-state"><LeafMark /><h3>{products.length ? 'A little room to explore.' : 'The collection is taking root.'}</h3><p>{products.length ? 'No offers match these filters. Try a broader search.' : 'Published products will appear here when a supplier offer is ready.'}</p><button onClick={() => setFilters(blank)}>Clear filters <Arrow /></button></div>}
      <div className="product-grid">{results.data.map(product => <ProductCard key={product._id} product={product} onAdd={onAdd} />)}</div>
    </div></div>
  </section>;
}
