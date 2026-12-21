import './globals.css';
import './meadow.css';
import './workspace.css';
import AppFrame from './components/AppFrame';

export const metadata = {
  icons: { icon: { url: '/bloomguard.svg', type: 'image/svg+xml', sizes: 'any' } },
  title: 'BloomGuard | Small allies. Stronger fields.',
  description: 'Shop beneficial insects and pheromone traps from verified suppliers on BloomGuard.'
};

export default function RootLayout({ children }) {
  // Browser extensions can inject attributes such as `vc-init` before React hydrates.
  return <html lang="en"><body suppressHydrationWarning>
    <a className="skip-link" href="#main-content">Skip to content</a>
    {process.env.NEXT_PUBLIC_DEMO_MODE === '1' && <div className="announcement">Demo data only. Use fictional delivery details.</div>}
    <AppFrame>{children}</AppFrame>
  </body></html>;
}
