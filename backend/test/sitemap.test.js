import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSitemapXml } from '../src/presentation/routes/sitemap.routes.js';

test('gera sitemap XML válido com páginas estáticas, categorias e produtos', () => {
  const xml = buildSitemapXml({
    siteUrl: 'https://tradeximportacoes.com/',
    categories: [{ slug: 'solar' }, { slug: 'machinery' }],
    products: [
      { id: 'prod_1', slug: 'painel-solar', updatedAt: new Date('2026-12-01T10:00:00.000Z') },
      { id: 'prod&2', slug: 'gerador', updatedAt: '2026-12-02T12:00:00.000Z' }
    ]
  });

  assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8"\?>/);
  assert.match(xml, /<loc>https:\/\/tradeximportacoes\.com\/catalogo<\/loc>/);
  assert.match(xml, /<loc>https:\/\/tradeximportacoes\.com\/inicio<\/loc>/);
  assert.match(xml, /<loc>https:\/\/tradeximportacoes\.com\/catalogo\?categoria=solar<\/loc>/);
  assert.match(xml, /<loc>https:\/\/tradeximportacoes\.com\/produto\?id=prod_1<\/loc>/);
  assert.match(xml, /<lastmod>2026-12-01T10:00:00\.000Z<\/lastmod>/);
  assert.match(xml, /<loc>https:\/\/tradeximportacoes\.com\/produto\?id=prod%262<\/loc>/);
});
