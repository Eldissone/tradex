import { Router } from 'express';
import { prisma } from '../../infrastructure/database/prisma.js';
import { env } from '../../config/env.js';

const DEFAULT_SITE_URL = 'https://tradeximportacoes.com';

function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function getSiteUrl() {
  return (env.PUBLIC_SITE_URL || DEFAULT_SITE_URL).replace(/\/+$/, '');
}

export function buildSitemapXml({ siteUrl, categories = [], products = [] }) {
  const base = (siteUrl || DEFAULT_SITE_URL).replace(/\/+$/, '');
  const urls = [
    { loc: `${base}/catalogo`, changefreq: 'daily', priority: '1.0' },
    { loc: `${base}/inicio`, changefreq: 'weekly', priority: '0.9' },
    { loc: `${base}/rastreio`, changefreq: 'monthly', priority: '0.5' },
    { loc: `${base}/privacidade`, changefreq: 'yearly', priority: '0.3' }
  ];

  for (const cat of categories) {
    if (!cat?.slug) continue;
    urls.push({
      loc: `${base}/catalogo?categoria=${encodeURIComponent(cat.slug)}`,
      changefreq: 'daily',
      priority: '0.8'
    });
  }

  for (const prod of products) {
    if (!prod?.id) continue;
    const lastmod = prod.updatedAt instanceof Date
      ? prod.updatedAt.toISOString()
      : (prod.updatedAt ? new Date(prod.updatedAt).toISOString() : null);
    urls.push({
      loc: `${base}/produto?id=${encodeURIComponent(prod.id)}`,
      lastmod,
      changefreq: 'daily',
      priority: '0.9'
    });
  }

  const body = urls.map(entry => [
    '  <url>',
    `    <loc>${escapeXml(entry.loc)}</loc>`,
    entry.lastmod ? `    <lastmod>${escapeXml(entry.lastmod)}</lastmod>` : null,
    entry.changefreq ? `    <changefreq>${entry.changefreq}</changefreq>` : null,
    entry.priority ? `    <priority>${entry.priority}</priority>` : null,
    '  </url>'
  ].filter(Boolean).join('\n')).join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
}

export const sitemapRouter = Router();

sitemapRouter.get('/', async (_req, res) => {
  try {
    const [categories, products] = await Promise.all([
      prisma.category.findMany({ select: { slug: true }, orderBy: { slug: 'asc' } }),
      prisma.product.findMany({
        where: { active: true },
        select: { id: true, slug: true, updatedAt: true },
        orderBy: { updatedAt: 'desc' }
      })
    ]);

    const xml = buildSitemapXml({ siteUrl: getSiteUrl(), categories, products });
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=300');
    return res.send(xml);
  } catch (err) {
    console.error('[TradeX Sitemap] Erro ao gerar sitemap:', err.message);
    return res.status(503).type('text/plain').send('Sitemap temporariamente indisponível.');
  }
});
