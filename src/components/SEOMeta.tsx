import { createContext, useContext, useEffect } from 'react';
import { SITE_URL } from '@/data/locations';

export interface SEOMetaProps {
  title: string;
  description: string;
  canonical?: string;
  ogImage?: string;
  ogType?: 'website' | 'article';
  jsonLd?: Record<string, any>;
}

export const SEOCollectorContext = createContext<((data: SEOMetaProps) => void) | null>(null);

/**
 * Enterprise SEO & Metadata component.
 * Collects metadata during SSR pre-rendering and dynamically manages document head tags during SPA navigation.
 */
export function SEOMeta({
  title,
  description,
  canonical = `${SITE_URL}/`,
  ogImage = `${SITE_URL}/99care-logo.png`,
  ogType = 'website',
  jsonLd
}: SEOMetaProps) {
  const collectSeo = useContext(SEOCollectorContext);
  if (collectSeo) {
    collectSeo({ title, description, canonical, ogImage, ogType, jsonLd });
  }

  useEffect(() => {
    document.title = title;

    const setMeta = (selector: string, attrName: string, attrVal: string, content: string) => {
      let el = document.querySelector<HTMLMetaElement>(selector);
      if (!el) {
        el = document.createElement('meta');
        el.setAttribute(attrName, attrVal);
        document.head.appendChild(el);
      }
      el.content = content;
    };

    // Standard Meta Tags
    setMeta('meta[name="description"]', 'name', 'description', description);
    setMeta('meta[name="robots"]', 'name', 'robots', 'index, follow');

    // OpenGraph Meta Tags
    setMeta('meta[property="og:title"]', 'property', 'og:title', title);
    setMeta('meta[property="og:description"]', 'property', 'og:description', description);
    setMeta('meta[property="og:type"]', 'property', 'og:type', ogType);
    setMeta('meta[property="og:url"]', 'property', 'og:url', canonical);
    setMeta('meta[property="og:image"]', 'property', 'og:image', ogImage);

    // Twitter Card Meta Tags
    setMeta('meta[name="twitter:card"]', 'name', 'twitter:card', 'summary_large_image');
    setMeta('meta[property="twitter:url"]', 'property', 'twitter:url', canonical);
    setMeta('meta[property="twitter:title"]', 'property', 'twitter:title', title);
    setMeta('meta[property="twitter:description"]', 'property', 'twitter:description', description);
    setMeta('meta[name="twitter:image"]', 'name', 'twitter:image', ogImage);

    // Canonical link
    let link = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!link) {
      link = document.createElement('link');
      link.rel = 'canonical';
      document.head.appendChild(link);
    }
    link.href = canonical;

    // JSON-LD Structured Data (replace existing page script cleanly)
    let script: HTMLScriptElement | null = null;
    if (jsonLd) {
      const staleDefault = document.getElementById('default-json-ld');
      if (staleDefault) staleDefault.remove();

      const existingPageLd = document.getElementById('page-json-ld') as HTMLScriptElement | null;
      if (existingPageLd) {
        existingPageLd.text = JSON.stringify(jsonLd);
      } else {
        script = document.createElement('script');
        script.type = 'application/ld+json';
        script.id = 'page-json-ld';
        script.text = JSON.stringify(jsonLd);
        document.head.appendChild(script);
      }
    }

    return () => {
      if (script && document.head.contains(script)) {
        document.head.removeChild(script);
      }
    };
  }, [title, description, canonical, ogImage, ogType, jsonLd]);

  return null;
}
