// Estatísticas de visitas e carrinhos. Princípios: sem consentimento não há identificador;
// nunca se guarda IP, user-agent completo nem texto escrito pelo visitante.
import { prisma } from '../infrastructure/database/prisma.js';

export const EVENT_TYPES = ['page_view', 'product_view', 'cart_add', 'cart_remove', 'checkout_start'];
export const PAGES = ['inicio', 'catalogo', 'produto', 'rastreio', 'checkout', 'cliente', 'privacidade', 'redefinir-password'];

// Dias: ligação evento ↔ visitante e eventos já sem identificação
export const ANALYTICS_RETENTION = { identifiedDays: 90, anonymousDays: 395 };

const DAY = 86400000;
// Angola está em UTC+1 todo o ano: "hoje" começa à meia-noite de Luanda
const LUANDA_OFFSET = 3600000;
const startOfToday = (now = Date.now()) => new Date(Math.floor((now + LUANDA_OFFSET) / DAY) * DAY - LUANDA_OFFSET);
const num = (d) => (d == null ? 0 : Number(d));

export async function recordEvents({ visitorId, events, cart, customerId, device }) {
  let sessionId = null;
  if (visitorId) {
    const existing = await prisma.analyticsSession.findUnique({ where: { id: visitorId }, select: { customerId: true } });
    // Um identificador já ligado a uma conta não muda de dono
    if (!(existing?.customerId && customerId && existing.customerId !== customerId)) {
      const data = {
        device,
        lastSeenAt: new Date(),
        ...(customerId && { customerId }),
        ...(cart && { cart, cartUpdatedAt: new Date() })
      };
      await prisma.analyticsSession.upsert({ where: { id: visitorId }, create: { id: visitorId, ...data }, update: data });
      sessionId = visitorId;
    }
  }
  if (events.length) {
    await prisma.analyticsEvent.createMany({ data: events.map(e => ({ ...e, sessionId })) });
  }
}

// Registado pelo servidor quando a encomenda é criada. Nunca falha a compra.
export async function recordOrderPlaced(visitorId) {
  try {
    const session = visitorId
      ? await prisma.analyticsSession.findUnique({ where: { id: visitorId }, select: { id: true } })
      : null;
    await prisma.analyticsEvent.create({ data: { type: 'order_placed', sessionId: session?.id || null } });
    if (session) {
      await prisma.analyticsSession.update({ where: { id: session.id }, data: { cart: [], cartUpdatedAt: new Date() } });
    }
  } catch (err) {
    console.error('[Estatísticas] Falha ao registar a encomenda:', err.message);
  }
}

// Retirada do consentimento: apaga o identificador; os eventos ficam anónimos
export async function forgetVisitor(visitorId) {
  await prisma.analyticsSession.deleteMany({ where: { id: visitorId } });
}

export async function purgeAnalytics(now = Date.now()) {
  const identified = new Date(now - ANALYTICS_RETENTION.identifiedDays * DAY);
  const anonymous = new Date(now - ANALYTICS_RETENTION.anonymousDays * DAY);
  await prisma.analyticsSession.deleteMany({ where: { lastSeenAt: { lt: identified } } });
  await prisma.analyticsEvent.updateMany({ where: { createdAt: { lt: identified }, sessionId: { not: null } }, data: { sessionId: null } });
  await prisma.analyticsEvent.deleteMany({ where: { createdAt: { lt: anonymous } } });
}

async function productsById(ids) {
  if (!ids.length) return new Map();
  const list = await prisma.product.findMany({ where: { id: { in: ids } }, select: { id: true, title: true, priceAoa: true } });
  return new Map(list.map(p => [p.id, p]));
}

// Só totais, sem dados pessoais
export async function visitSummary(days) {
  const where = { createdAt: { gte: new Date(Date.now() - days * DAY) } };
  const [total, pages, views, today] = await Promise.all([
    prisma.analyticsEvent.count({ where: { ...where, type: 'page_view' } }),
    prisma.analyticsEvent.groupBy({ by: ['page'], where: { ...where, type: 'page_view' }, _count: { _all: true } }),
    prisma.analyticsEvent.groupBy({
      by: ['productId'],
      where: { ...where, type: 'product_view', productId: { not: null } },
      _count: { _all: true },
      orderBy: { _count: { productId: 'desc' } },
      take: 8
    }),
    prisma.analyticsEvent.count({ where: { type: 'page_view', createdAt: { gte: startOfToday() } } })
  ]);
  const products = await productsById(views.map(p => p.productId));

  return {
    periodDays: days,
    access: { total, today, dailyAverage: Math.round((total / days) * 10) / 10 },
    pages: pages.map(p => ({ page: p.page, views: p._count._all })).sort((a, b) => b.views - a.views),
    topProducts: views.map(p => ({ title: products.get(p.productId)?.title || 'Produto removido', views: p._count._all }))
  };
}

// Carrinhos por concluir (contas e visitantes que aceitaram o rastreio) e encomendas do período
export async function cartReport(days, abandonedHours) {
  const since = new Date(Date.now() - days * DAY);
  const cutoff = new Date(Date.now() - abandonedHours * 3600000);

  const [accountCarts, sessions, orders] = await Promise.all([
    prisma.cart.findMany({
      where: { updatedAt: { gte: since }, items: { some: {} }, customer: { user: { role: 'CUSTOMER' } } },
      include: { items: true, customer: { include: { user: { select: { email: true } } } } },
      orderBy: { updatedAt: 'desc' },
      take: 200
    }),
    prisma.analyticsSession.findMany({
      where: { customerId: null, cartUpdatedAt: { gte: since } },
      orderBy: { cartUpdatedAt: 'desc' },
      take: 500
    }),
    prisma.order.findMany({
      where: { createdAt: { gte: since }, channel: 'WEB', status: { notIn: ['CANCELLED', 'RETURNED'] } },
      include: { items: true },
      orderBy: { createdAt: 'desc' },
      take: 200
    })
  ]);

  const visitorCarts = sessions.filter(s => Array.isArray(s.cart) && s.cart.length);
  const products = await productsById([...new Set([
    ...accountCarts.flatMap(c => c.items.map(i => i.productId)),
    ...visitorCarts.flatMap(s => s.cart.map(i => i.id))
  ])]);

  const line = (productId, quantity) => {
    const p = products.get(productId);
    return { title: p?.title || 'Produto removido', quantity, totalAoa: num(p?.priceAoa) * quantity };
  };
  const open = (who, items, updatedAt) => ({
    ...who,
    items,
    totalAoa: items.reduce((a, i) => a + i.totalAoa, 0),
    status: updatedAt < cutoff ? 'abandoned' : 'active',
    updatedAt
  });

  const carts = [
    ...accountCarts.map(c => open({
      name: `${c.customer.firstName} ${c.customer.lastName}`.trim() || c.customer.user.email,
      email: c.customer.user.email,
      phone: c.customer.phone
    }, c.items.map(i => line(i.productId, i.quantity)), c.updatedAt)),
    ...visitorCarts.map(s => open(
      { name: `Visitante #${s.id.slice(0, 6)}`, email: null, phone: null },
      s.cart.map(i => line(i.id, i.quantity)),
      s.cartUpdatedAt
    )),
    ...orders.map(o => ({
      name: o.customerName,
      email: o.customerEmail,
      phone: o.customerPhone,
      items: o.items.map(i => ({ title: i.title, quantity: i.quantity, totalAoa: num(i.unitPriceAoa) * i.quantity })),
      totalAoa: num(o.totalAoa),
      status: 'completed',
      orderNumber: o.number,
      updatedAt: o.createdAt
    }))
  ].sort((a, b) => b.updatedAt - a.updatedAt);

  const abandoned = new Map();
  for (const cart of carts.filter(c => c.status === 'abandoned')) {
    for (const item of cart.items) {
      const row = abandoned.get(item.title) || { title: item.title, carts: 0, quantity: 0 };
      row.carts += 1;
      row.quantity += item.quantity;
      abandoned.set(item.title, row);
    }
  }

  return {
    periodDays: days,
    abandonedHours,
    carts,
    topAbandoned: [...abandoned.values()].sort((a, b) => b.carts - a.carts || b.quantity - a.quantity).slice(0, 8)
  };
}
