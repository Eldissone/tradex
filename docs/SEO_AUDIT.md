# Auditoria SEO, GEO e apresentação de produto — TradeX Global Trading

Data: 2026-12-09 · Ramo auditado: `main` (commit `79af8ca`) · Implementação de Quick Wins no ramo `seo/quick-wins`.

## Contexto

| Campo | Valor usado | Origem |
|---|---|---|
| Negócio | Importação China → Angola, misto B2B/B2C (MOQ, sourcing por pedido, venda à unidade) | Inferido de `README.md` e do modelo `Product` — **A VALIDAR** |
| Mercado / língua / moeda | Angola, `pt-AO`, AOA | `lang="pt-AO"` em todas as páginas; `priceAoa` |
| Domínio de produção | `https://tradeximportacoes.com` | **Validado pelo utilizador** |
| Política IA e raiz `/` | Permitir crawlers de IA (`GPTBot`, `ClaudeBot`, `PerplexityBot`, `Google-Extended`) e manter `/` → `/catalogo` com **301** | **Validado pelo utilizador** |
| Prioridade de negócio | Quick wins em `seo/quick-wins` primeiro; Estrutural e Diferenciação pendentes de aprovação | **Validado pelo utilizador** |

---

## 1. Resumo executivo

O site é 100% renderizado no cliente (HTML estático + JS que vai buscar os produtos à API). Um crawler que não executa JS (e a maioria dos crawlers de IA) recebe, em cada produto, o título genérico "Detalhes do Produto" e o H1 "Carregando informações do produto...". Não há robots.txt, sitemap, llms.txt, canonical, Open Graph nem JSON-LD em nenhuma página. Performance mobile entre 41 e 66 no Lighthouse; a home tem LCP de 12,5 s por causa de um PNG de 1,5 MB.

**3 problemas críticos**
1. **Produtos invisíveis para motores de busca e de IA:** título, descrição, H1, preço e imagens só existem depois do JS (`frontend/js/produto.js:54`). Sem SSR, sem JSON-LD `Product`/`Offer`.
2. **Sem descoberta:** `robots.txt` e `sitemap.xml` dão 404 em produção; URLs de produto são `produto?id=<cuid ou slug>` (duas URLs por produto, sem canonical).
3. **Leads perdidos e conteúdo vazio:** os formulários de sourcing da home e do catálogo mostram "Solicitação registada com sucesso!" sem enviar nada (`js/app.js:332`, `js/catalogo.js:216`); 12 de 19 produtos não têm descrição e 0 de 19 têm ficha técnica.

---

## FASE 1 — Reconhecimento

### 1.1 Stack, renderização e rotas

| Item | Resultado |
|---|---|
| Frontend | HTML + JS (módulos ES, sem framework), Vite 7 multi-página (`frontend/vite.config.js`) |
| Backend | Node 22, Express 5, Prisma 6, PostgreSQL (Supabase). API separada em `tradex-backend-bice.vercel.app` (valor de `VITE_API_URL` em `frontend/.env`) |
| Renderização | **CSR puro.** O HTML é estático; produtos, categorias, banners e FAQ chegam por `fetch` (`js/product-store.js`, `js/cms.js`) |
| Router | Não há router JS. Cada página é um `.html`; URLs limpas por rewrites em `frontend/vercel.json` (e `vercel.json` na raiz, que não tem `/privacidade` — qual dos dois a Vercel usa: **A VALIDAR**) e pelo plugin `cleanUrls` em `vite.config.js` |
| `/` | Redirect **307 temporário** para `/catalogo` (`vercel.json:5`); a home real está em `/inicio` (cópia de `index.html` emitida como `inicio.html`) |

### 1.2 Mapa de templates

| Template | Ficheiro(s) | URL | Observação |
|---|---|---|---|
| Home | `index.html`, `js/app.js` | `/inicio` (e `/` → 307 → `/catalogo`) | Hero, carrossel de destaques, simulador, FAQ (CMS) |
| Categoria | `catalogo.html`, `js/catalogo.js` | `/catalogo?categoria=<slug>` (também `?cat=`) | Filtro no cliente; não há página própria por categoria |
| Produto | `produto.html`, `js/produto.js` | `/produto?id=<cuid>` ou `?id=<slug>` | Ambas funcionam (`produto.js:41`) → conteúdo duplicado |
| Promoções | — | **NÃO EXISTE** | Há "Promoções & Cupões" só no CMS do backoffice (`js/admin.js:1489`) |
| Loja/fornecedor | — | **NÃO EXISTE** | `Supplier` é só interno (modelo de intermediário) |
| Pesquisa | dentro de `catalogo.html` | sem URL própria | Filtra em memória; o termo não vai para a URL |
| Carrinho | gaveta em todas as páginas + `checkout.html` | `/checkout` | — |
| Outras | `rastreio`, `cliente`, `admin`, `privacidade`, `redefinir-password` | — | Só `redefinir-password` tem `noindex` |

### 1.3 Verificação por template

| Elemento | Home | Catálogo | Produto | Checkout / Cliente / Admin |
|---|---|---|---|---|
| `<title>` | Estático, genérico ("TradeX Global Trading \| China — Angola") | Estático | Estático "Detalhes do Produto"; trocado **só no cliente** (`produto.js:55`) | Estático |
| Meta description | Estática, 70 caracteres | Estática | Estática e igual para todos os produtos | Estática |
| Canonical | Não existe | Não existe | Não existe | Não existe |
| Open Graph / Twitter | Não existe | Não existe | Não existe | Não existe |
| hreflang | Não existe (um só mercado: dispensável; basta `og:locale=pt_AO`) | idem | idem | idem |
| robots meta | — | — | — | **Falta `noindex`** em checkout, cliente e admin |
| H1 | 1 ("O seu acesso ao comércio global.") | 1 no HTML, mas o slider do CMS gera **um H1 por slide** (`catalogo.js:262`) | 1, texto real só no cliente | — |
| Ordem H1–H3 | `<h3>Pedido de Importação</h3>` da gaveta do carrinho aparece **antes do H1** em todas as páginas (Lighthouse: `heading-order`) | idem | idem; logística usa `h4` sem `h3` (`produto.js:146`) | — |
| JSON-LD | Nenhum (Organization, WebSite, FAQPage em falta) | Nenhum (ItemList, BreadcrumbList) | Nenhum (Product, Offer, BreadcrumbList) | — |

**Imagens**

| Ponto | Situação |
|---|---|
| Formato | Heróis em PNG de 0,7–1,5 MB (7 ficheiros, ~7,9 MB, duplicados em `frontend/` e `frontend/public/`). Produtos: 19/19 em JPG no Supabase Storage, 29–193 KB, sem redimensionamento por ecrã |
| LCP da home | `hero-shopper.png` 1,5 MB, sem `width`/`height`, sem `fetchpriority` (`index.html:127`) |
| LCP do produto | `<img id="mainProductImg" src="">` vazio no HTML, preenchido por JS; sem `width`/`height` (`produto.html:101`) |
| Lazy loading | Cards e miniaturas com `loading="lazy"` (correcto). Slides do catálogo carregam todos de imediato (catálogo pesa 2,9 MB) |
| `alt` | Imagem principal usa o título (bom). Miniaturas usam etiquetas genéricas "Ângulo 1: Visão Principal" iguais em todos os produtos. No catálogo o `alt` repete o título do card (`image-redundant-alt`) |

**URLs, slugs, filtros, paginação**

- `slug` existe e é único na BD (`schema.prisma:148`) mas não é usado nas URLs públicas.
- O slug é **regenerado sempre que o título muda** (`products.routes.js:331`): quando passar para URLs com slug, cada edição de título parte o link.
- Categorias: `?categoria=` e `?cat=` (duas formas). Os slugs reais na BD (`machinery`, `electronics`, `negocios`, `electrodomesticos`) não coincidem com os botões fixos em `catalogo.html` (`electronica-tecnologia`, …) nem com `NAV_CATEGORIES` de reserva em `js/nav.js:5` (`solar`, `industrial`, …). A API substitui-os, mas o HTML inicial tem filtros que não existem.
- Pesquisa e ordenação não ficam na URL. Sem paginação (19 produtos: ainda não é problema).

### 1.4 robots.txt, sitemap, llms.txt, crawlers de IA

Verificado no código e em `https://tradexglobal-blond.vercel.app`:

| Ficheiro | Resultado |
|---|---|
| `robots.txt` | Não existe no repositório; **404** em produção |
| `sitemap.xml` | Não existe (nem estático nem dinâmico); **404** |
| `llms.txt` | Não existe; **404** |
| GPTBot, ClaudeBot, PerplexityBot, Google-Extended | Não estão bloqueados (não há robots.txt), mas recebem HTML sem produtos. `GPTBot` em `/catalogo` → 200 com a grelha vazia "A carregar produtos..." |

### 1.5 Lighthouse (antes)

Como foi medido: build de produção (`vite build`) servido por `vite preview` em `localhost:4173`, dados reais da API de produção, Lighthouse 12.8.2, mobile, throttling simulado, uma passagem por página. Os números de uma máquina local são indicativos; servem para comparar antes e depois nas mesmas condições.

| Template | Performance | SEO | Acessibilidade | Best practices | LCP | CLS | TBT* | FCP | Peso |
|---|---|---|---|---|---|---|---|---|---|
| Home `/inicio` | 59 | 92 | 91 | 93 | 12,5 s | 0,027 | 0 ms | 4,4 s | 1 743 KiB |
| Catálogo `/catalogo` | 55 | 92 | 91 | 93 | 8,7 s | 0,018 | 0 ms | 8,4 s | 2 989 KiB |
| Produto `/produto?id=…` | 55 | 92 | 91 | 93 | 7,3 s | 0,068 | 0 ms | 7,0 s | 449 KiB |
| Rastreio `/rastreio` | 66 | 91 | 94 | 93 | 5,0 s | 0,057 | 0 ms | 5,0 s | 145 KiB |
| Checkout `/checkout` | 41 | 91 | 96 | 93 | 9,3 s | **0,278** | 0 ms | 9,3 s | 189 KiB |

\* **INP não é medível** num teste de navegação do Lighthouse (precisa de interacção real ou dados de campo do CrUX). O TBT é o substituto de laboratório.

Falhas comuns a todas as páginas: recursos que bloqueiam a renderização (Google Fonts e Font Awesome por `@import` em `css/styles.css:1-2`, e Font Awesome **carregado duas vezes**: `<link>` no HTML + `@import`), CSS único de 159 KB com o backoffice incluído (`unused-css-rules`), `robots-txt` inválido, contraste de cor, `label-content-name-mismatch`, `target-size`. Produto: campo de quantidade sem `label` associado.

> O SEO 91–92 do Lighthouse é enganador: verifica a página **depois** do JS e não testa conteúdo, canonical, dados estruturados nem o HTML que os crawlers sem JS recebem.

Nota lateral: o CSP do `vite preview` (`vite.config.js:52`) não autoriza `cdnjs.cloudflare.com` em `style-src`, por isso o Font Awesome é bloqueado nesse modo. A produção na Vercel não envia este CSP, mas se o replicarem no proxy (como `docs/operacao.md` sugere), os ícones partem-se.

---

## FASE 2 — Benchmark de padrões

### Apresentação de produto (padrão Shein)

| Padrão | Estado | Onde |
|---|---|---|
| Carrossel por produto (swipe, zoom, vídeo, miniaturas) | **PARCIAL**: só miniaturas com clique. Sem swipe, zoom, teclado nem vídeo | `js/produto.js:92` `renderThumbnails` |
| Troca de imagem ao escolher variante | **NÃO EXISTE**: o modelo não tem variantes | `schema.prisma:145` |
| Swatches e mini-carrossel no card | **NÃO EXISTE**: card com uma imagem | `js/catalogo.js:58` |
| Guia de tamanhos | **NÃO EXISTE** (pouco relevante para o catálogo actual de máquinas e electrodomésticos) | — |
| Reviews com fotos | **NÃO EXISTE** | — |
| "Completa o look" / relacionados | **PARCIAL**: mostra os 3 primeiros produtos do catálogo, de qualquer categoria | `js/produto.js:171` |

### Promoções e conversão (padrão AliExpress)

| Padrão | Estado | Onde |
|---|---|---|
| Flash deals com contagem e preço riscado | **NÃO EXISTE**: não há preço anterior nem data de fim | — |
| Cupões | **PARCIAL**: configuráveis no CMS, mas **não aplicados** no checkout nem na API | `js/admin.js:1489`, `js/cms.js:72` |
| Bundles | **NÃO EXISTE** | — |
| Badge de desconto em % | **NÃO EXISTE**. O campo `badge` é texto livre e os 19 produtos têm "Qualidade Certificada" | `js/app.js:54` |
| Prova social (unidades vendidas, rating, nº de reviews) | **NÃO EXISTE**. As vendas existem em `OrderItem`, mas não são expostas | — |
| Estimativa de entrega | **PARCIAL**: prazos marítimo/aéreo no produto (`produto.js:142`) e no checkout. Sem data concreta | `js/produto.js:142`, `js/checkout.js` |
| Barra "faltam X para portes grátis" | **NÃO EXISTE**: não há limiar de portes grátis na configuração. Só `immediateAvailable` + `chargeShipping=false` por produto | `js/app.js:294` |

### Dinâmicas B2B (padrão Alibaba)

| Padrão | Estado | Onde |
|---|---|---|
| Preço por escalões de quantidade | **NÃO EXISTE** | — |
| Pedido mínimo (MOQ) | **EXISTE**, mas como texto livre interpretado por regex | `js/cart.js:11` `getMoq`, `js/catalogo.js:72` |
| Pedido de cotação (RFQ) | **PARCIAL**: o modal "Efetuar Pedido" envia para `/product-requests` (`js/product-request.js`), mas os formulários de sourcing da home e do catálogo **simulam o envio** | `js/app.js:332`, `js/catalogo.js:216` |
| Contacto com o fornecedor | **PARCIAL** (por desenho): WhatsApp da TradeX; o fornecedor chinês não é exposto | `produto.html` (botão flutuante) |
| Selos de verificação | **PARCIAL**: texto fixo "Fornecedor validado e inspecionado" igual para todos; sem dado por produto | `produto.html:121` |
| Tabela de especificações técnicas | **EXISTE** no template, mas **0 de 19 produtos têm dados**: a secção aparece com o título e a tabela vazia | `produto.html:168`, `js/produto.js:129` |

---

## FASE 3 — Tabela de problemas

Prioridade = SEO×0,4 + Conversão×0,4 + (6−Esforço)×0,2. Ordenada por prioridade; empates por menor esforço.

| # | Template/Página | Problema | Ficheiro(s) | Padrão de referência | Correção | SEO | Conv. | Esf. | Prioridade |
|---|---|---|---|---|---|---|---|---|---|
| 1 | Produto | 12/19 sem descrição, 0/19 com ficha técnica; secção de especificações vazia mas visível | dados na BD; `produto.html:168`, `js/produto.js:129` | Alibaba (specs) | Esconder secções vazias já; campanha de conteúdo (descrição de 150+ palavras, 6–10 specs por produto); avisos no backoffice para campos em falta | 4 | 4 | 3 | **3,8** |
| 2 | Produto | Título, descrição, H1, preço e imagem só no cliente; sem JSON-LD | `produto.html`, `js/produto.js:54` | Todos | Render no servidor: função Vercel que lê o produto na API e injecta `<title>`, meta, canonical, OG, H1, preço, imagem e JSON-LD `Product`+`Offer`+`BreadcrumbList` no `produto.html` construído | 5 | 3 | 4 | **3,6** |
| 3 | Categoria | Sem páginas de categoria indexáveis (filtro no cliente por `?categoria=`) | `catalogo.html`, `js/catalogo.js` | AliExpress/Shein | `/categoria/<slug>` renderizado no servidor com H1, texto introdutório, grelha e JSON-LD `ItemList`+`BreadcrumbList` | 5 | 3 | 4 | **3,6** |
| 4 | Global | Sem `robots.txt` nem `sitemap.xml` (404) | — | — | `frontend/public/robots.txt` estático; `/sitemap.xml` gerado pela API a partir da BD (produtos activos com `updatedAt`) e servido no domínio da loja por rewrite | 5 | 1 | 1 | **3,4** |
| 5 | Global | Sem canonical, Open Graph e Twitter Card em nenhuma página | todos os `*.html` | — | Componente `SeoHead` (fragmento partilhado) + valores por página; `og:locale=pt_AO` | 4 | 2 | 1 | **3,4** |
| 6 | Home + catálogo | Formulários de sourcing mostram sucesso **sem enviar** | `js/app.js:332`, `js/catalogo.js:216` | Alibaba (RFQ) | Enviar para `api.productRequests.create` e só mostrar sucesso com resposta OK; erro real caso contrário | 1 | 5 | 1 | **3,4** |
| 7 | Home | LCP 12,5 s: herói PNG de 1,5 MB sem dimensões | `index.html:127`, `frontend/*.png` | — | Converter heróis para WebP/AVIF (~100–200 KB), `width`/`height`, `fetchpriority="high"`, `srcset`; remover PNG duplicados | 3 | 3 | 1 | **3,4** |
| 8 | Produto | URLs `?id=` com cuid **e** slug (duplicado), sem canonical | `js/produto.js:41`, `vercel.json` | — | `/produto/<slug>` como URL canónica; **301** de `/produto?id=<cuid\|slug>` para a nova URL | 5 | 2 | 3 | **3,4** |
| 9 | Produto | Galeria sem swipe/zoom/teclado; `img src=""` sem dimensões (CLS 0,068) | `produto.html:101`, `js/produto.js:92` | Shein | `ProductCarousel` com scroll-snap nativo (sem biblioteca), zoom por clique, setas de teclado, dimensões fixas | 2 | 4 | 3 | **3,0** |
| 10 | Produto | Relacionados = 3 primeiros produtos de qualquer categoria | `js/produto.js:171` | Shein | Mesma categoria primeiro, completar com destaques; incluir no HTML do servidor (links internos) | 2 | 3 | 1 | **3,0** |
| 11 | Produto/Listagem | Sem preço anterior, desconto % nem data de fim | `schema.prisma:145` | AliExpress | Campos `compareAtPriceAoa` e `saleEndsAt`; `FlashDealBadge` com contagem; `Offer.priceValidUntil` no JSON-LD | 2 | 4 | 3 | **3,0** |
| 12 | Produto | Sem reviews nem rating | — | AliExpress/Shein | Modelo `Review` ligado a encomendas entregues (compra verificada); `AggregateRating` **só** com reviews reais | 3 | 4 | 5 | **3,0** |
| 13 | Produto | Sem preços por escalão; MOQ em texto livre | `js/cart.js:11`, `schema.prisma:152` | Alibaba | `moq` numérico + `priceTiers` (JSON `[{minQty, priceAoa}]`) calculados no servidor; `TieredPricing`; `Offer`/`AggregateOffer` no JSON-LD | 2 | 4 | 4 | **2,8** |
| 14 | Checkout/Cliente/Admin | Páginas privadas indexáveis | `checkout.html`, `cliente.html`, `admin.html` | — | `<meta name="robots" content="noindex">` + `Disallow` no robots.txt | 3 | 1 | 1 | **2,6** |
| 15 | Global (GEO) | Sem `llms.txt` nem regras explícitas para crawlers de IA | — | — | `llms.txt` com descrição do negócio, categorias, como comprar, prazos e links; robots.txt com `Allow` explícito para GPTBot, ClaudeBot, PerplexityBot, Google-Extended (decisão de negócio: **A VALIDAR**) | 3 | 1 | 1 | **2,6** |
| 16 | Home | `/` faz 307 temporário para `/catalogo`; `index.html` e `inicio.html` iguais | `vercel.json:5`, `vite.config.js` | — | Decidir a página de entrada; tornar o redirect 301 ou servir a home em `/`; canonical na `/inicio` | 3 | 1 | 1 | **2,6** |
| 17 | Home | Sem JSON-LD `Organization`, `WebSite` e `FAQPage` (FAQ vem do CMS por JS) | `index.html`, `js/app.js:349` | — | Gerar no servidor a partir do CMS; `FAQPage` só com as perguntas visíveis | 3 | 1 | 2 | **2,4** |
| 18 | Global | Font Awesome carregado 2×, Google Fonts por `@import`, CSS de 159 KB com o admin | `css/styles.css:1-2`, todos os `*.html` | — | Um só carregamento, `preconnect`, `font-display`; separar `admin.css`; ou trocar ícones FA por SVG já usados | 2 | 2 | 2 | **2,4** |
| 19 | Produto (admin) | Slug regenerado a cada mudança de título | `backend/.../products.routes.js:331` | — | Congelar o slug após publicação ou guardar slugs antigos (`ProductSlugHistory`) com 301 | 3 | 1 | 2 | **2,4** |
| 20 | Checkout | CLS 0,278 | `checkout.html`, `js/checkout.js` | — | Reservar altura para blocos injectados (resumo, morada) | 1 | 3 | 2 | **2,4** |
| 21 | Catálogo | Pesquisa e ordenação fora da URL; um H1 por slide do banner | `js/catalogo.js:262` | — | `?q=` partilhável (com `noindex` nas páginas de pesquisa); H1 só no título da página, slides com `h2`/`p` | 2 | 2 | 2 | **2,4** |
| 22 | Produto/Listagem | Prova social ausente | — | AliExpress | "X unidades encomendadas" a partir de `OrderItem` (só pedidos pagos) | 1 | 3 | 2 | **2,4** |
| 23 | Global | `h3` da gaveta do carrinho antes do H1; logística em `h4` | todos os `*.html`, `js/produto.js:146` | — | Gaveta com `<p role="heading">` ou `h2` depois do `main`; `h3` nos cartões | 2 | 1 | 1 | **2,2** |
| 24 | Produto/Catálogo | `alt` genéricos nas miniaturas e redundantes nos cards | `js/produto.js:99`, `js/catalogo.js:62` | — | `alt="<título> — <ângulo>"`; `alt=""` quando o título já está ao lado | 2 | 1 | 1 | **2,2** |
| 25 | Checkout | Sem barra de portes grátis | — | AliExpress | Só se o negócio definir um limiar (**A VALIDAR**) | 1 | 3 | 3 | **2,2** |
| 26 | Produto | Cupões configuráveis mas não aplicados | `js/admin.js:1489` | AliExpress | Validar e aplicar no servidor na criação da encomenda, ou esconder a secção até existir | 1 | 3 | 4 | **2,0** |
| 27 | Produto | Badge "Qualidade Certificada" igual nos 19 produtos | dados na BD | Alibaba (selos) | Selos só com base em dados (ex.: `supplier.verifiedAt`, inspecção registada) | 1 | 2 | 2 | **2,0** |

---

## Roadmap

### Quick wins (esforço 1–2, ramo `seo/quick-wins`)
- #4 `robots.txt` + `sitemap.xml` dinâmico
- #5 `SeoHead` com canonical, OG, Twitter
- #6 Formulários de sourcing a enviar de verdade
- #7 Heróis em WebP/AVIF com dimensões e prioridade
- #10 Relacionados da mesma categoria
- #14 `noindex` nas páginas privadas
- #15 `llms.txt` e regras de crawlers de IA
- #16 Redirect da raiz e canonical da home
- #1 (parte técnica) esconder secções vazias de especificações e descrição
- #17, #18, #23, #24 (dados estruturados da home, fontes, títulos, alt)

### Estrutural
- #2 Render no servidor do produto (`ProductJsonLd`, `SeoHead` no servidor)
- #8 URLs `/produto/<slug>` com 301 a partir de `?id=`
- #3 Páginas de categoria `/categoria/<slug>`
- #19 Slugs estáveis e histórico
- #9 `ProductCarousel`
- #20, #21 CLS do checkout, pesquisa na URL
- #1 (parte de conteúdo) preencher descrições e fichas técnicas no backoffice

### Diferenciação
- #13 `TieredPricing` + MOQ numérico (B2B)
- #11 `FlashDealBadge` + preço riscado
- #12 Reviews de compra verificada + `AggregateRating`
- #22 Prova social com dados reais
- #26 Cupões aplicados no servidor, #25 barra de portes grátis, #27 selos com dados

---

## Riscos

1. **Render no servidor numa stack sem framework.** Proposta leve: uma função Vercel (no projecto da loja) que lê `dist/produto.html` e substitui marcadores (`<!--seo-head-->`, H1, JSON-LD) com dados da API. Sem migrar para Next/Nuxt e sem dependências pesadas. Riscos: latência extra (mitigar com `Cache-Control: s-maxage=300, stale-while-revalidate`), e a API ficar em baixo (devolver o HTML genérico com `noindex` temporário em vez de 500).
2. **Consistência de preço e stock.** Preço no HTML do servidor, no JSON-LD, no sitemap e no JS têm de vir da mesma resposta da API. Com cache de 5 min, uma alteração de preço demora até 5 min a aparecer no HTML do servidor; o JS mostra o valor novo antes. O checkout já recalcula no servidor (`README.md`), por isso não há risco de cobrar o preço errado. O modelo não tem campo de stock: `availability` no JSON-LD fica como `PreOrder`/`InStock` com base em `immediateAvailable` (**A VALIDAR** com o negócio).
3. **Mudança de URLs.** `/produto?id=…` → `/produto/<slug>` e `/catalogo?categoria=…` → `/categoria/<slug>` exigem **301** (as URLs antigas estão em e-mails, WhatsApp e partilhas). Os links das notificações e do assistente WhatsApp (`backend/src/infrastructure/notifications`, `assistant/tools.js`) têm de ser actualizados.
4. **Slugs instáveis** (#19): se as URLs com slug forem publicadas antes de congelar os slugs, cada edição de título gera 404.
5. **Domínio de produção indefinido.** Canonical, sitemap e OG com o domínio errado são piores do que nenhum. Tem de ser decidido antes da implementação.
6. **Dois `vercel.json`** (raiz e `frontend/`) com rewrites diferentes: confirmar qual está activo antes de acrescentar redirects.
7. **CSP**: ao adicionar JSON-LD inline, o `script-src 'self' 'unsafe-inline'` actual permite-o; se o CSP for endurecido, os blocos `application/ld+json` não são executados (não são afectados por `script-src`), mas o Font Awesome do cdnjs sim (ver 1.5 — **resolvido nos Quick wins** ao substituir os ícones por SVG inline).
8. **Rating e reviews**: não publicar `AggregateRating` sem reviews reais; o Google penaliza dados estruturados enganadores.

---

## FASE 4 — Implementação (Quick wins) e Lighthouse (depois)

Implementado no ramo `seo/quick-wins`:

1. **Descoberta e GEO (#4, #15):** `frontend/public/robots.txt` (allow geral + `GPTBot`, `ClaudeBot`, `PerplexityBot`, `Google-Extended`; disallow de rotas privadas), `frontend/public/llms.txt` e endpoint dinâmico `/sitemap.xml` (`backend/src/presentation/routes/sitemap.routes.js`) com rewrite em `vercel.json` e `frontend/vercel.json`.
2. **`SeoHead`, `noindex`, redirect 301 e JSON-LD da Home (#5, #14, #16, #17):** `frontend/seo/seo-head.js` integrado no build do Vite (`frontend/vite.config.js`) para gerar no HTML de saída `<link rel="canonical">` (`/inicio`, `/rastreio`, `/privacidade`), Open Graph (`og:locale="pt_AO"`), Twitter Cards, `<meta name="robots" content="noindex, nofollow">` em páginas privadas (`checkout`, `cliente`, `admin`, `redefinir-password`), JSON-LD `Organization` + `WebSite` + `FAQPage` (com as 6 FAQs padrão pré-renderizadas no HTML) e redirect permanente `301` de `/` → `/catalogo`.
3. **Formulários de sourcing (#6):** `frontend/js/sourcing-form.js` ligado a `POST /api/v1/product-requests` com suporte a descrição e imagem opcional (`backend/src/presentation/routes/product-requests.routes.js`), erro real em caso de falha e proteção em `admin-product-requests.js` quando não há imagem.
4. **Hero em WebP e remoção de duplicados (#7):** `frontend/public/hero-shopper.webp` (138 KB) e `hero-shopper-480.webp` (63 KB), `srcset`, `width`/`height`, `fetchpriority="high"`, `<link rel="preload">` e remoção dos 14 PNGs duplicados/não usados.
5. **Produto e acessibilidade (#1 técnico, #10, #24):** secções de descrição e especificações ocultas quando vazias (`produto.html`, `produto.js`), relacionados priorizando a mesma categoria, `aria-label` no input de quantidade e `alt` corrigidos nas miniaturas e cards (`catalogo.js`, `app.js`, `produto.js`).
6. **CSS, fontes e hierarquia H1–H3 (#18, #21, #23):** remoção do Font Awesome CDN (substituído por SVG inline nos ícones sociais/WhatsApp) e dos `@import` bloqueantes em `css/styles.css`, remoção de `<h3>` da gaveta do carrinho antes do `<h1>`, `<h3>` nos cartões de logística e apenas um `<h1>` no slider do catálogo.

### Comparação Lighthouse (antes vs depois — Quick wins)

Condições: `vite preview` local (`localhost:4179`), dados reais da API de produção, Lighthouse mobile, throttling simulado.

| Template | Perf. (antes → depois) | SEO (antes → depois) | A11y (antes → depois) | LCP (antes → depois) | CLS (antes → depois) | FCP (antes → depois) | Peso (antes → depois) |
|---|---|---|---|---|---|---|---|
| Home `/inicio` | 59 → **98** | 92 → **100** | 91 → **95** | 12,5 s → **2,3 s** | 0,027 → **0,001** | 4,4 s → **1,4 s** | 1 743 KiB → **218 KiB** |
| Catálogo `/catalogo` | 55 → **84** | 92 → **100** | 91 → **93** | 8,7 s → **3,7 s** | 0,018 → **0,001** | 8,4 s → **1,4 s** | 2 989 KiB → **457 KiB** |
| Produto `/produto?id=…` | 55 → **100** | 92 → **100** | 91 → **96** | 7,3 s → **1,5 s** | 0,068 → **0** | 7,0 s → **1,5 s** | 449 KiB → **68 KiB** |
| Rastreio `/rastreio` | 66 → **96** | 91 → **100** | 94 → **94** | 5,0 s → **2,2 s** | 0,057 → **0,057** | 5,0 s → **2,2 s** | 145 KiB → **145 KiB** |
| Checkout `/checkout` | 41 → **94** | 91 → **63\*** | 96 → **96** | 9,3 s → **2,3 s** | 0,278 → **0,027** | 9,3 s → **2,3 s** | 189 KiB → **149 KiB** |

\* Em `/checkout`, a descida de SEO de 91 para 63 é **intencional**: resulta da adição de `<meta name="robots" content="noindex, nofollow" />` para impedir a indexação do checkout (a auditoria `is-crawlable` do Lighthouse penaliza páginas com `noindex`).

### Verificação técnica final
- `npm run build`: passou (`vite build`, 10 entradas HTML emitidas com tags SEO e `FAQPage` pré-renderizada).
- `node --test frontend/seo/seo-head.test.js`: 3/3 testes passaram.
- `node --test backend/test/sitemap.test.js`: 1/1 teste passou.
- `npm test` (workspace `backend`): 6/7 testes passaram; 1 teste pré-existente (`usa a ferramenta de catálogo e responde com o resultado` em `backend/test/assistant.test.js`) falhou porque a base de dados ligada em `.env` não contém produtos com termo `'solar'` (sem `db:seed`).
