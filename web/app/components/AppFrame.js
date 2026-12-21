'use client';
import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import Brand from './Brand';
const links = [['/admin', '01', 'Products'], ['/admin/offers', '02', 'Offers & inventory'], ['/admin/suppliers', '03', 'Suppliers'], ['/admin/advisory', '04', 'Advisory rules'], ['/admin/orders', '05', 'Orders & quality'], ['/admin/content', '06', 'Learning content']];
export default function AppFrame({ children }) {
  const path = usePathname();
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || !window.IntersectionObserver) return;
    const observer = new IntersectionObserver(entries => entries.forEach(entry => {
      if (entry.isIntersecting) { entry.target.animate([{ opacity: .5, transform: 'translateY(16px)' }, { opacity: 1, transform: 'translateY(0)' }], { duration: 500, easing: 'cubic-bezier(.2,.7,.2,1)' }); observer.unobserve(entry.target); }
    }), { threshold: .08 });
    document.querySelectorAll('[data-reveal]').forEach(element => observer.observe(element));
    return () => observer.disconnect();
  }, [path]);
  if (path.startsWith('/admin')) return <div className="admin-frame"><aside className="admin-sidebar"><Brand /><p className="eyebrow">WORKSPACE</p><nav aria-label="Administration">{links.map(([href, number, name]) => <a href={href} key={href} aria-current={path === href ? 'page' : undefined}><span>{number}</span>{name}<span className="nav-arrow">↗</span></a>)}</nav><div className="sidebar-note"><span className="status-dot" /> ADMINISTRATION<p>Good systems.<br />Better growing.</p><a href="/">Back to storefront ↗</a></div></aside><div className="admin-content"><header className="workspace-bar"><span>NECTAR & NYMPH <span>/</span> {links.find(([href]) => href === path)?.[2] || 'Workspace'}</span><a href="/">View store ↗</a></header>{children}</div></div>;
  if (path !== '/') return <div className="content-frame"><header className="inner-header"><Brand /><nav aria-label="Store"><a href="/#shop">The collection</a><a href="/#advisory">Find your solution</a><a href="/learn">Field notes</a></nav></header>{children}<footer className="inner-footer"><Brand /><span>Small allies. A bigger difference.</span><a href="/#shop">Explore the collection ↗</a></footer></div>;
  return children;
}
