import { DEFAULT_FAQS } from '../js/default-faqs.js';

export const SITE_ORIGIN = 'https://tradeximportacoes.com';
const SITE_NAME = 'TradeX Global Trading';
const DEFAULT_OG_IMAGE = `${SITE_ORIGIN}/android-chrome-512x512.png`;

const escAttr = (v) => String(v ?? '')
  .replace(/&/g, '&amp;')
  .replace(/"/g, '&quot;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;');

const safeJsonLd = (data) => JSON.stringify(data).replace(/</g, '\\u003c');

export const PAGE_SEO = {
  index: {
    canonical: `${SITE_ORIGIN}/inicio`,
    title: 'TradeX Global Trading | China — Angola',
    description: 'TradeX Global Trading - comércio internacional entre a China e Angola com preços em Kwanzas (AOA) e entrega porta a porta.',
    ogType: 'website',
    jsonLd: () => [
      {
        '@context': 'https://schema.org',
        '@type': 'Organization',
        name: SITE_NAME,
        url: SITE_ORIGIN,
        logo: DEFAULT_OG_IMAGE,
        email: 'geral@tradeximportacoes.com',
        telephone: '+244952670034',
        address: {
          '@type': 'PostalAddress',
          addressLocality: 'Luanda',
          addressRegion: 'Kilamba',
          addressCountry: 'AO'
        },
        sameAs: ['https://www.instagram.com/tradex.importacoes?vrfl=bzB3cjUzZmt3dTEx']
      },
      {
        '@context': 'https://schema.org',
        '@type': 'WebSite',
        name: SITE_NAME,
        url: `${SITE_ORIGIN}/inicio`,
        inLanguage: 'pt-AO'
      },
      buildFaqJsonLd(DEFAULT_FAQS)
    ]
  },
  catalogo: {
    title: 'Catálogo de Produtos | TradeX Global Trading',
    description: 'Catálogo completo de equipamentos, energia solar e bens comerciais para importação da China para Angola com preços em Kwanza (AOA).',
    ogUrl: `${SITE_ORIGIN}/catalogo`,
    ogType: 'website'
  },
  produto: {
    title: 'Detalhes do Produto | TradeX Global Trading',
    description: 'Detalhes do produto, ficha técnica e cotação de importação direta da China para Angola em Kwanzas (AOA).',
    ogUrl: `${SITE_ORIGIN}/produto`,
    ogType: 'product'
  },
  rastreio: {
    canonical: `${SITE_ORIGIN}/rastreio`,
    title: 'Rastreio Detalhado de Encomendas & Cargas | TradeX Global Angola',
    description: 'Acompanhe a sua remessa marítima ou aérea da China até Luanda em tempo real. Consulte o estado e a previsão de entrega.',
    ogType: 'website'
  },
  privacidade: {
    canonical: `${SITE_ORIGIN}/privacidade`,
    title: 'Política de Privacidade | TradeX Global Angola',
    description: 'Política de Privacidade e tratamento de dados pessoais da TradeX Global Trading, Lda. em Angola.',
    ogType: 'website'
  },
  checkout: {
    noindex: true,
    title: 'Finalização Segura de Encomenda | TradeX Global Angola',
    description: 'Finalize a sua importação com segurança. Pagamento em Kwanzas e entrega porta a porta em Angola.'
  },
  cliente: {
    noindex: true,
    title: 'Painel do Cliente | TradeX Global Angola',
    description: 'Acompanhe as suas encomendas de importação China–Angola, pagamentos em Kwanzas e endereços de entrega.'
  },
  admin: {
    noindex: true,
    title: 'Painel Administrativo Backoffice | TradeX Global Angola',
    description: 'Sistema interno de gestão operacional da TradeX Global Trading.'
  },
  'redefinir-password': {
    noindex: true,
    title: 'Redefinir Palavra-passe | TradeX Global Angola',
    description: 'Escolha uma nova palavra-passe para a sua conta TradeX.'
  }
};

export function buildFaqJsonLd(faqs) {
  const active = (faqs || []).filter(f => f && f.active && f.question && f.answer);
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: active.map(f => ({
      '@type': 'Question',
      name: f.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: f.answer
      }
    }))
  };
}

export function renderFaqSsrHtml(faqs) {
  const active = (faqs || [])
    .filter(f => f && f.active)
    .sort((a, b) => (a.order || 0) - (b.order || 0));
  if (active.length === 0) return '';
  const defaultIdx = active.findIndex(f => f.question.toLowerCase().includes('referência'));
  const initialOpenIndex = defaultIdx !== -1 ? defaultIdx : (active.length > 2 ? 2 : 0);

  return active.map((faq, idx) => `
    <div class="faq-item ${idx === initialOpenIndex ? 'open' : ''}">
      <button type="button" class="faq-question" aria-expanded="${idx === initialOpenIndex ? 'true' : 'false'}">
        <span class="faq-question-title">${escAttr(faq.question)}</span>
        <span class="faq-action-icon" aria-hidden="true">
          <svg class="faq-icon-plus" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
            <line x1="12" y1="5" x2="12" y2="19"></line>
            <line x1="5" y1="12" x2="19" y2="12"></line>
          </svg>
          <svg class="faq-icon-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="6 9 12 15 18 9"></polyline>
          </svg>
        </span>
      </button>
      <div class="faq-answer">
        <p>${escAttr(faq.answer)}</p>
      </div>
    </div>
  `).join('');
}

export function renderSeoHeadTags(pageKey) {
  const cfg = PAGE_SEO[pageKey];
  if (!cfg) return '';

  const tags = [];
  if (cfg.noindex) {
    tags.push('<meta name="robots" content="noindex, nofollow" />');
  } else {
    tags.push('<meta name="robots" content="index, follow" />');
    if (cfg.canonical) {
      tags.push(`<link rel="canonical" href="${escAttr(cfg.canonical)}" />`);
    }
    const ogUrl = cfg.canonical || cfg.ogUrl || SITE_ORIGIN;
    tags.push(
      '<meta property="og:locale" content="pt_AO" />',
      `<meta property="og:site_name" content="${escAttr(SITE_NAME)}" />`,
      `<meta property="og:type" content="${escAttr(cfg.ogType || 'website')}" />`,
      `<meta property="og:title" content="${escAttr(cfg.title)}" />`,
      `<meta property="og:description" content="${escAttr(cfg.description)}" />`,
      `<meta property="og:url" content="${escAttr(ogUrl)}" />`,
      `<meta property="og:image" content="${escAttr(DEFAULT_OG_IMAGE)}" />`,
      '<meta name="twitter:card" content="summary_large_image" />',
      `<meta name="twitter:title" content="${escAttr(cfg.title)}" />`,
      `<meta name="twitter:description" content="${escAttr(cfg.description)}" />`,
      `<meta name="twitter:image" content="${escAttr(DEFAULT_OG_IMAGE)}" />`
    );
  }

  if (typeof cfg.jsonLd === 'function') {
    for (const schema of cfg.jsonLd()) {
      tags.push(`<script type="application/ld+json">${safeJsonLd(schema)}</script>`);
    }
  }

  return tags.join('\n  ');
}

export function injectSeoIntoHtml(html, pageKey) {
  let out = html;
  const cfg = PAGE_SEO[pageKey];
  if (!cfg) return out;

  // Ensure Google Fonts preconnect + stylesheet exist once in <head> (for pages that relied on @import)
  if (!out.includes('fonts.googleapis.com')) {
    const fontsBlock = [
      '<link rel="preconnect" href="https://fonts.googleapis.com" />',
      '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />',
      '<link href="https://fonts.googleapis.com/css2?family=Montserrat:wght@400;500;600;700&display=swap" rel="stylesheet" />'
    ].join('\n  ');
    out = out.replace('<link rel="stylesheet" href="css/styles.css"', `${fontsBlock}\n  <link rel="stylesheet" href="css/styles.css"`);
  }

  // Ensure meta description exists on public pages like privacidade.html
  if (cfg.description && !/<meta\s+name="description"/i.test(out)) {
    out = out.replace('</title>', `</title>\n  <meta name="description" content="${escAttr(cfg.description)}" />`);
  }

  // Remove any existing robots meta to avoid duplicates, then inject SeoHead tags
  out = out.replace(/\s*<meta\s+name="robots"[^>]*>\s*/gi, '\n  ');
  const headTags = renderSeoHeadTags(pageKey);
  if (headTags) {
    out = out.replace('</head>', `  ${headTags}\n</head>`);
  }

  // Pre-render visible default FAQs on the home page so FAQPage JSON-LD matches visible HTML
  if (pageKey === 'index') {
    const faqHtml = renderFaqSsrHtml(DEFAULT_FAQS);
    out = out.replace(
      /(<div class="faq-accordion" id="faqAccordionContainer">)[\s\S]*?(<\/div>)/,
      `$1\n${faqHtml}\n          $2`
    );
  }

  return out;
}
