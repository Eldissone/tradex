import { defineConfig, loadEnv } from 'vite';
import { resolve, basename } from 'path';
import { injectSeoIntoHtml } from './seo/seo-head.js';

// URLs amigáveis: /catalogo em vez de /catalogo.html (dev e preview).
// Em produção, o servidor web deve fazer o mesmo (ver docs/operacao.md).
const PAGES = ['inicio', 'catalogo', 'produto', 'rastreio', 'checkout', 'cliente', 'admin', 'redefinir-password', 'privacidade'];
function cleanUrls() {
  const middleware = (req, res, next) => {
    const [path, query = ''] = (req.url || '').split('?');
    const suffix = query ? '?' + query : '';
    // O site abre no catálogo; a página inicial (index.html) é servida em /inicio
    if (path === '/') {
      res.statusCode = 301;
      res.setHeader('Location', '/catalogo' + suffix);
      return res.end();
    }
    const legacy = path.match(/^\/(.+)\.html$/);
    if (legacy && (legacy[1] === 'index' || PAGES.includes(legacy[1]))) {
      res.statusCode = 301;
      res.setHeader('Location', (legacy[1] === 'index' ? '/' : '/' + legacy[1]) + suffix);
      return res.end();
    }
    const clean = path.replace(/\/$/, '').slice(1);
    if (PAGES.includes(clean)) req.url = (clean === 'inicio' ? '/index' : '/' + clean) + '.html' + suffix;
    next();
  };
  return {
    name: 'clean-urls',
    configureServer(server) { server.middlewares.use(middleware); },
    configurePreviewServer(server) { server.middlewares.use(middleware); }
  };
}

// No build, a index.html é publicada também como inicio.html, porque "/" passa a ser o catálogo
function homeAlias() {
  return {
    name: 'home-alias',
    enforce: 'post',
    generateBundle(_options, bundle) {
      this.emitFile({ type: 'asset', fileName: 'inicio.html', source: bundle['index.html'].source });
    }
  };
}

// Injeta meta tags SEO, canonical, Open Graph, robots (noindex) e JSON-LD no HTML gerado
function seoHeadPlugin() {
  return {
    name: 'seo-head',
    transformIndexHtml(html, ctx) {
      const pageKey = basename(ctx.filename || 'index.html', '.html');
      return injectSeoIntoHtml(html, pageKey === 'inicio' ? 'index' : pageKey);
    }
  };
}

// Cabeçalhos de segurança da loja (preview/produção local). Em produção, replicar no proxy (ver docs/operacao.md).
const API_ORIGIN = (process.env.VITE_API_URL || 'http://localhost:3000').replace(/\/api\/v1\/?$/, '');
const SECURITY_HEADERS = {
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob: https:",
    `connect-src 'self' ${API_ORIGIN}`,
    "frame-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'"
  ].join('; '),
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()'
};
function securityHeaders() {
  return {
    name: 'security-headers',
    configurePreviewServer(server) {
      server.middlewares.use((_req, res, next) => {
        for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
        next();
      });
    }
  };
}

// Em dev e preview, encaminha /sitemap.xml para o endpoint dinâmico da API (como o rewrite na Vercel)
function sitemapProxy() {
  const attach = (server) => {
    const mode = server.config?.mode || 'development';
    const env = loadEnv(mode, __dirname, '');
    const apiBase = (env.VITE_API_URL || process.env.VITE_API_URL || 'http://localhost:3000/api/v1').replace(/\/+$/, '');
    server.middlewares.use('/sitemap.xml', async (_req, res) => {
      try {
        const upstream = await fetch(`${apiBase}/sitemap.xml`);
        const body = await upstream.text();
        res.statusCode = upstream.status;
        res.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/xml; charset=utf-8');
        res.end(body);
      } catch {
        res.statusCode = 502;
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.end('Não foi possível obter o sitemap a partir da API.');
      }
    });
  };
  return {
    name: 'sitemap-proxy',
    configureServer: attach,
    configurePreviewServer: attach
  };
}

export default defineConfig({
  plugins: [cleanUrls(), sitemapProxy(), seoHeadPlugin(), homeAlias(), securityHeaders()],
  server: { 
    port: 5174,
    host: '0.0.0.0'
  },
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        catalogo: resolve(__dirname, 'catalogo.html'),
        produto: resolve(__dirname, 'produto.html'),
        rastreio: resolve(__dirname, 'rastreio.html'),
        checkout: resolve(__dirname, 'checkout.html'),
        cliente: resolve(__dirname, 'cliente.html'),
        admin: resolve(__dirname, 'admin.html'),
        redefinirPassword: resolve(__dirname, 'redefinir-password.html'),
        privacidade: resolve(__dirname, 'privacidade.html'),
      },
    },
  },
});
