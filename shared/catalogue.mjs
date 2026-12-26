const sorts = ['name', 'price-asc', 'price-desc'];
import { categories } from './supplier-review.mjs';
export function parseFilters(query = {}, registered = categories) {
  const value = key => {
    const text = query[key] ?? '';
    if (typeof text !== 'string' || text.length > 200) throw Object.assign(new Error(`Invalid ${key} filter.`), { status: 400 });
    return text.trim();
  };
  const q = value('q'), category = value('category'), supplier = value('supplier'), pest = value('pest');
  const sort = value('sort') || 'name', stock = value('inStock');
  if (category && !registered.includes(category)) throw Object.assign(new Error('Invalid category.'), { status: 400 });
  if (!sorts.includes(sort) || (stock && !['true', 'false'].includes(stock))) throw Object.assign(new Error('Invalid sort or availability filter.'), { status: 400 });
  const min = value('minPrice'), max = value('maxPrice');
  const minPrice = min === '' ? null : Number(min), maxPrice = max === '' ? null : Number(max);
  if ([minPrice, maxPrice].some(n => n !== null && (!Number.isFinite(n) || n < 0 || n > 1000000)) || (minPrice !== null && maxPrice !== null && minPrice > maxPrice)) throw Object.assign(new Error('Enter valid minimum and maximum pack prices, with minimum no greater than maximum.'), { status: 400 });
  return { q, category, supplier, pest, sort, inStock: stock === 'true', minPrice, maxPrice };
}
export function filterCatalogue(products, filters) {
  const needle = filters.q.toLowerCase();
  const result = products.flatMap(product => {
    if (filters.category && product.category !== filters.category) return [];
    if (filters.pest && !(product.targetPests || []).some(pest => pest.toLowerCase() === filters.pest.toLowerCase())) return [];
    const productMatch = [product.name, product.categoryName, ...(product.targetPests || [])].join(' ').toLowerCase().includes(needle);
    const offers = product.offers.filter(offer => (!filters.supplier || String(offer.supplierId) === filters.supplier)
      && (filters.minPrice === null || offer.price >= filters.minPrice)
      && (filters.maxPrice === null || offer.price <= filters.maxPrice)
      && (!filters.inStock || offer.availablePacks >= offer.minOrderQuantity)
      && (!needle || productMatch || `${offer.supplier} ${offer.packLabel}`.toLowerCase().includes(needle)))
      .slice().sort((a, b) => a.price - b.price || String(a._id).localeCompare(String(b._id)));
    return offers.length ? [{ ...product, offers }] : [];
  });
  return result.sort((a, b) => {
    if (filters.sort === 'price-asc') return a.offers[0].price - b.offers[0].price || a.name.localeCompare(b.name);
    if (filters.sort === 'price-desc') return b.offers[0].price - a.offers[0].price || a.name.localeCompare(b.name);
    return a.name.localeCompare(b.name);
  });
}
