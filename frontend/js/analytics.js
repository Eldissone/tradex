// Estatísticas próprias, com consentimento (Lei n.º 22/11).
// Sem escolha: só conta o acesso à página, sem identificador. Recusa: contagens de acções, também
// sem identificador. Aceita: identificador aleatório neste browser e estado do carrinho.
import { apiBaseUrl, tokenStore } from './api.js';
import { cartStore } from './cart.js';

const CONSENT_KEY = 'tradex_consent_v1';
const VISITOR_KEY = 'tradex_visitor_v1';
const PAGES = ['catalogo', 'produto', 'rastreio', 'checkout', 'cliente', 'privacidade', 'redefinir-password'];

const read = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key, value) => {
  try {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {}
};

const consent = () => read(CONSENT_KEY); // 'accepted' | 'declined' | null

function uuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  // randomUUID só existe em contextos seguros (HTTPS / localhost)
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map(x => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function visitorId() {
  if (consent() !== 'accepted') return undefined;
  let id = read(VISITOR_KEY);
  if (!id) {
    id = uuid();
    write(VISITOR_KEY, id);
  }
  return id;
}

// Lido do cache da sessão: o uso do site pela equipa não conta, mesmo sem enviar o token
function isTeam() {
  try { return ['ADMIN', 'STAFF'].includes(JSON.parse(read('tradex_auth_user_v2'))?.role) && Boolean(tokenStore.get()); } catch { return false; }
}

function send(all, cart) {
  if (isTeam()) return;
  // Antes da escolha só segue a contagem de acessos
  const events = consent() ? all : all.filter(e => e.type === 'page_view');
  const id = visitorId();
  // A sessão só acompanha o pedido de quem aceitou (liga o percurso à conta)
  const token = id ? tokenStore.get() : null;
  if (!events.length && !(id && cart)) return;
  fetch(`${apiBaseUrl}/analytics/events`, {
    method: 'POST',
    keepalive: true,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ visitorId: id, events, cart: id ? cart : undefined })
  }).catch(() => {}); // as estatísticas nunca podem afectar a loja
}

const cartLines = () => cartStore.getItems()
  .filter(i => i.id && i.quantity > 0)
  .slice(0, 100)
  .map(i => ({ id: String(i.id), quantity: Math.floor(i.quantity) }));

const currentPage = () => {
  const name = window.location.pathname.split('/').filter(Boolean).pop()?.replace('.html', '') || '';
  return PAGES.includes(name) ? name : 'inicio';
};

let viewedProductId = null;
const productView = () => ({ type: 'product_view', productId: viewedProductId });

export function trackProductView(productId) {
  if (viewedProductId === String(productId)) return;
  viewedProductId = String(productId);
  send([productView()]);
}

const currentCart = () => (cartLines().length ? cartLines() : undefined);

// O que a página actual implica além do acesso
function pageActions() {
  const events = currentPage() === 'checkout' && cartLines().length ? [{ type: 'checkout_start' }] : [];
  if (viewedProductId) events.push(productView());
  return events;
}

function trackPage() {
  send([{ type: 'page_view', page: currentPage() }, ...pageActions()], currentCart());
}

// ---- Carrinho: compara com o estado anterior para saber o que entrou e saiu ----
const toMap = (lines) => new Map(lines.map(l => [l.id, l.quantity]));
let known = toMap(cartLines());
let sentCart = known;
let timer = null;

function flushCart() {
  if (!timer) return;
  clearTimeout(timer);
  timer = null;
  const events = [];
  for (const id of new Set([...sentCart.keys(), ...known.keys()])) {
    const delta = (known.get(id) || 0) - (sentCart.get(id) || 0);
    if (delta) events.push({ type: delta > 0 ? 'cart_add' : 'cart_remove', productId: id, quantity: Math.abs(delta) });
  }
  sentCart = known;
  if (events.length) send(events.slice(0, 20), cartLines());
}

window.addEventListener('tradex:cart-changed', (e) => {
  known = toMap(cartLines());
  // Sincronização com a conta e limpeza após a compra não são gestos do visitante
  if (e.detail?.source !== 'user' || e.detail?.reason === 'order') {
    clearTimeout(timer);
    timer = null;
    sentCart = known;
    return;
  }
  clearTimeout(timer);
  timer = setTimeout(flushCart, 800);
});
window.addEventListener('pagehide', flushCart);

// ---- Consentimento ----
function setConsent(value) {
  const previous = consent();
  write(CONSENT_KEY, value);
  if (value === 'declined') {
    const id = read(VISITOR_KEY);
    if (id) fetch(`${apiBaseUrl}/analytics/visitor/${encodeURIComponent(id)}`, { method: 'DELETE', keepalive: true }).catch(() => {});
    write(VISITOR_KEY, null);
  }
  // O acesso a esta página já foi contado: só se envia o que faltava, para não contar a dobrar
  if (!previous) send(pageActions(), currentCart());
  else if (previous === 'declined' && value === 'accepted') send([], currentCart());
}

function showBanner() {
  if (document.getElementById('consentBanner')) return;
  const box = document.createElement('div');
  box.id = 'consentBanner';
  box.className = 'consent-banner';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', 'Privacidade e estatísticas');
  box.innerHTML = `
    <p>Contamos os acessos de forma anónima. Podemos também registar o seu percurso e o que coloca no
      carrinho, para melhorar a loja? Pode recusar sem perder nenhuma funcionalidade. <a href="privacidade">Política de privacidade</a></p>
    <div class="consent-actions">
      <button type="button" class="consent-btn" data-consent="declined">Recusar</button>
      <button type="button" class="consent-btn" data-consent="accepted">Aceitar</button>
    </div>`;
  box.addEventListener('click', (e) => {
    const value = e.target.closest('[data-consent]')?.dataset.consent;
    if (!value) return;
    setConsent(value);
    box.remove();
  });
  document.body.appendChild(box);
}

// Ligação no rodapé para mudar de escolha a qualquer momento
function addFooterLinks() {
  // Sob a morada ou o copyright: um filho directo do rodapé ocuparia uma coluna própria, e a
  // linha do copyright à direita fica por baixo do botão do WhatsApp
  const anchor = document.querySelector('footer .footer-address') || document.querySelector('footer .footer-copy');
  const host = anchor?.parentElement || document.querySelector('footer') || document.querySelector('main');
  if (!host) return;
  const row = document.createElement('p');
  row.className = 'consent-footer-links';
  row.innerHTML = '<a href="privacidade">Política de privacidade</a><button type="button">Preferências de estatísticas</button>';
  row.querySelector('button').addEventListener('click', showBanner);
  if (anchor) anchor.after(row);
  else host.appendChild(row);
}

addFooterLinks();
trackPage();
if (!consent()) showBanner();
