import './globals.css';
import './meadow.css';
import './workspace.css';
import AppFrame from './components/AppFrame';

export const metadata = {
  title: 'Nectar & Nymph | Verified biocontrol for better harvests',
  description: 'A transparent marketplace for beneficial insects and pheromone traps.'
};

export default function RootLayout({ children }) {
  // Browser extensions can inject attributes such as `vc-init` before React hydrates.
  return <html lang="en"><body suppressHydrationWarning><a className="skip-link" href="#main-content">Skip to content</a><AppFrame>{children}</AppFrame></body></html>;
}
