import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const repoRoot = process.cwd();
const distDir = path.join(repoRoot, 'dist-public');
const ssrDir = path.join(repoRoot, 'dist-ssr');
const siteUrl = 'https://www.99care.org';

function escapeHtmlAttr(value = '') {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeHtmlText(value = '') {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeJsonLd(jsonLd) {
  return JSON.stringify(jsonLd).replace(/</g, '\\u003c');
}

function injectRouteHtml(template, route, renderedHtml, seo) {
  let doc = template;

  if (seo) {
    const titleEsc = escapeHtmlText(seo.title);
    const descAttr = escapeHtmlAttr(seo.description);
    const canonicalAttr = escapeHtmlAttr(seo.canonical || `${siteUrl}${route === '/' ? '/' : route}`);
    const ogImageAttr = escapeHtmlAttr(seo.ogImage || `${siteUrl}/99care-logo.png`);
    const ogTypeAttr = escapeHtmlAttr(seo.ogType || 'website');

    doc = doc.replace(/<title>[\s\S]*?<\/title>/i, `<title>${titleEsc}</title>`);
    doc = doc.replace(
      /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
      `<meta name="description" content="${descAttr}" />`,
    );
    doc = doc.replace(
      /<meta\s+property="og:type"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="og:type" content="${ogTypeAttr}" />`,
    );
    doc = doc.replace(
      /<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="og:url" content="${canonicalAttr}" />`,
    );
    doc = doc.replace(
      /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="og:title" content="${escapeHtmlAttr(seo.title)}" />`,
    );
    doc = doc.replace(
      /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="og:description" content="${descAttr}" />`,
    );
    doc = doc.replace(
      /<meta\s+property="og:image"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="og:image" content="${ogImageAttr}" />`,
    );
    doc = doc.replace(
      /<meta\s+property="twitter:url"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="twitter:url" content="${canonicalAttr}" />`,
    );
    doc = doc.replace(
      /<meta\s+property="twitter:title"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="twitter:title" content="${escapeHtmlAttr(seo.title)}" />`,
    );
    doc = doc.replace(
      /<meta\s+property="twitter:description"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="twitter:description" content="${descAttr}" />`,
    );
    doc = doc.replace(
      /<meta\s+name="twitter:image"\s+content="[^"]*"\s*\/?>/i,
      `<meta name="twitter:image" content="${ogImageAttr}" />`,
    );
    doc = doc.replace(
      /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i,
      `<link rel="canonical" href="${canonicalAttr}" />`,
    );

    if (seo.jsonLd) {
      const jsonLdScript = `<script id="page-json-ld" type="application/ld+json">${escapeJsonLd(seo.jsonLd)}</script>`;
      if (/<script\s+id="default-json-ld"[\s\S]*?<\/script>/i.test(doc)) {
        doc = doc.replace(/<script\s+id="default-json-ld"[\s\S]*?<\/script>/i, jsonLdScript);
      } else {
        doc = doc.replace('</head>', `  ${jsonLdScript}\n  </head>`);
      }
    }
  }

  const rootDivRegex = /<div\s+id="root"[^>]*><\/div>/i;
  doc = doc.replace(
    rootDivRegex,
    `<div id="root" data-prerendered-route="${escapeHtmlAttr(route)}">${renderedHtml}</div>`,
  );

  return doc;
}

function buildSitemapXml(routes) {
  const today = new Date().toISOString().slice(0, 10);
  const entries = routes.map((route) => {
    const loc = route === '/' ? `${siteUrl}/` : `${siteUrl}${route}`;
    const priority =
      route === '/' ? '1.0'
        : route === '/services' || route === '/appointment' ? '0.9'
        : route.startsWith('/services/') || route === '/about' || route === '/contact' || route === '/blog' ? '0.8'
        : route.startsWith('/blog/') ? '0.7'
        : '0.5';
    const changefreq = route === '/' || route === '/services' || route === '/blog' || route === '/appointment' ? 'weekly' : 'monthly';
    return `  <url>\n    <loc>${loc}</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>${changefreq}</changefreq>\n    <priority>${priority}</priority>\n  </url>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.join('\n')}\n</urlset>\n`;
}

async function run() {
  const entryCandidates = ['entry-server.js', 'entry-server.mjs', 'entry-server.cjs']
    .map((name) => path.join(ssrDir, name))
    .find((p) => fs.existsSync(p));

  if (!entryCandidates) {
    throw new Error(`SSR entry bundle not found in ${ssrDir}`);
  }

  const { render, getPublicRoutes } = await import(pathToFileURL(entryCandidates).href);
  const indexHtmlPath = path.join(distDir, 'index.html');
  const template = fs.readFileSync(indexHtmlPath, 'utf-8');

  // Preserve the blank SPA shell for private/admin/dynamic routes rewritten by vercel.json
  fs.writeFileSync(path.join(distDir, 'app-shell.html'), template, 'utf-8');

  const routes = getPublicRoutes();
  for (const route of routes) {
    const { html, seo } = render(route);
    if (!seo || !seo.title) {
      throw new Error(`Missing SEOMeta output when pre-rendering route: ${route}`);
    }
    const finalHtml = injectRouteHtml(template, route, html, seo);

    if (route === '/') {
      fs.writeFileSync(indexHtmlPath, finalHtml, 'utf-8');
    } else {
      const cleanRel = route.replace(/^\/+/, '');
      const fileOutPath = path.join(distDir, `${cleanRel}.html`);
      fs.mkdirSync(path.dirname(fileOutPath), { recursive: true });
      fs.writeFileSync(fileOutPath, finalHtml, 'utf-8');
    }
  }

  const sitemapXml = buildSitemapXml(routes);
  fs.writeFileSync(path.join(distDir, 'sitemap.xml'), sitemapXml, 'utf-8');
  fs.writeFileSync(path.join(repoRoot, 'public', 'sitemap.xml'), sitemapXml, 'utf-8');

  fs.rmSync(ssrDir, { recursive: true, force: true });
  console.log(`Pre-rendered ${routes.length} public SEO pages into dist-public/`);
}

run().catch((err) => {
  console.error('Pre-render failed:', err);
  process.exit(1);
});
