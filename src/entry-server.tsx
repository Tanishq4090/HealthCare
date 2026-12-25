import { StrictMode } from 'react';
import { renderToString } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from 'next-themes';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AppShell, createAppQueryClient } from './App';
import { SEOCollectorContext, type SEOMetaProps } from './components/SEOMeta';
import { services } from './data/services';
import { blogs } from './data/blogs';

export function getPublicRoutes(): string[] {
  return [
    '/',
    '/about',
    '/reviews',
    '/services',
    ...services.map((s) => `/services/${s.slug}`),
    '/blog',
    ...blogs.map((b) => `/blog/${b.slug}`),
    '/contact',
    '/appointment',
    '/privacy',
    '/terms',
  ];
}

export function render(url: string): { html: string; seo: SEOMetaProps | null } {
  let collectedSeo: SEOMetaProps | null = null;
  const queryClient = createAppQueryClient();

  const html = renderToString(
    <StrictMode>
      <ErrorBoundary>
        <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false}>
          <QueryClientProvider client={queryClient}>
            <SEOCollectorContext.Provider
              value={(data) => {
                collectedSeo = data;
              }}
            >
              <StaticRouter location={url}>
                <AppShell />
              </StaticRouter>
            </SEOCollectorContext.Provider>
          </QueryClientProvider>
        </ThemeProvider>
      </ErrorBoundary>
    </StrictMode>,
  );

  return { html, seo: collectedSeo };
}
