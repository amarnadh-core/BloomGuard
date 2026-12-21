export function LeafMark({ className = '' }) {
  return <svg className={className} width="28" height="30" viewBox="0 0 28 30" fill="none" aria-hidden="true"><path d="M14 26V13M14 20C4 21 2 13 3 7c9 0 12 5 11 13ZM14 15C13 6 19 2 26 2c1 8-4 14-12 13Z" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}
export default function Brand() { return <a className="brand" href="/" aria-label="Nectar and Nymph home"><span className="brand-mark"><LeafMark /></span><span>Nectar <em>&</em> Nymph<small>BIOLOGICAL BY NATURE</small></span></a>; }
export function Arrow({ direction = 'right' }) { return <span aria-hidden="true" className="arrow">{direction === 'diagonal' ? '↗' : '→'}</span>; }
