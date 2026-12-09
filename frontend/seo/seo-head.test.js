import test from 'node:test';
import assert from 'node:assert/strict';
import { injectSeoIntoHtml, buildFaqJsonLd } from './seo-head.js';

test('SeoHead injeta canonical, Open Graph e JSON-LD na home', () => {
  const html = '<html><head><title>Home</title><link rel="stylesheet" href="css/styles.css" /></head><body><div class="faq-accordion" id="faqAccordionContainer"></div></body></html>';
  const out = injectSeoIntoHtml(html, 'index');

  assert.match(out, /<link rel="canonical" href="https:\/\/tradeximportacoes\.com\/inicio" \/>/);
  assert.match(out, /<meta property="og:locale" content="pt_AO" \/>/);
  assert.match(out, /"@type":"Organization"/);
  assert.match(out, /"@type":"FAQPage"/);
  assert.match(out, /class="faq-item/);
});

test('SeoHead injeta noindex nas páginas privadas', () => {
  const html = '<html><head><title>Checkout</title></head><body></body></html>';
  const out = injectSeoIntoHtml(html, 'checkout');

  assert.match(out, /<meta name="robots" content="noindex, nofollow" \/>/);
  assert.doesNotMatch(out, /rel="canonical"/);
});

test('buildFaqJsonLd inclui apenas perguntas activas', () => {
  const ld = buildFaqJsonLd([
    { question: 'Q1', answer: 'A1', active: true },
    { question: 'Q2', answer: 'A2', active: false }
  ]);
  assert.equal(ld.mainEntity.length, 1);
  assert.equal(ld.mainEntity[0].name, 'Q1');
});
