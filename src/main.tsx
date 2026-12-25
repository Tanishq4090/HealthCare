import { StrictMode } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import './index.css';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ThemeProvider } from 'next-themes';

const rootEl = document.getElementById('root')!;
const prerenderedRoute = rootEl.getAttribute('data-prerendered-route');
const currentPath = window.location.pathname.replace(/\/+$/, '') || '/';
const shouldHydrate = prerenderedRoute !== null && prerenderedRoute === currentPath;

const appTree = (
  <StrictMode>
    <ErrorBoundary>
      <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false}>
        <App />
      </ThemeProvider>
    </ErrorBoundary>
  </StrictMode>
);

if (shouldHydrate && rootEl.hasChildNodes()) {
  hydrateRoot(rootEl, appTree);
} else {
  createRoot(rootEl).render(appTree);
}
