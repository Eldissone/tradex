// Notificações ao cliente (WhatsApp + e-mail) nos marcos da encomenda, pedidos de produto e conta.
// Nunca lança erro para quem chama: falhas ficam registadas na tabela Notification.
// Nos registos de WhatsApp, "subject" guarda o resumo (3.º parâmetro do modelo), usado no reenvio.
import { prisma } from '../database/prisma.js';
import { env } from '../../config/env.js';
import { getSetting } from '../settings.js';
import { ORDER_STATUS_LABELS } from '../../presentation/serializers.js';
import { sendWhatsAppText, sendWhatsAppTemplate, normalizePhone, whatsappConfigured } from './whatsapp.js';
import { sendEmail } from './email.js';
import { getChannels } from '../channels.js';

const WINDOW_MS = 24 * 60 * 60 * 1000;
const kz = (v) => `${Number(v || 0).toLocaleString('pt-AO')} Kz`;
const siteUrl = () => (env.PUBLIC_SITE_URL || env.CORS_ORIGIN.split(',')[0].trim()).replace(/\/$/, '');
const firstName = (name) => String(name || '').trim().split(/\s+/)[0].slice(0, 40) || 'Cliente';

// Na Vercel a função é suspensa assim que responde: o envio tem de terminar antes.
// Num servidor permanente segue em segundo plano, sem atrasar a resposta.
// Uso: await dispatch(notifyOrderEvent(...))
export function dispatch(task) {
  return process.env.VERCEL ? task : Promise.resolve();
}

// Executa as tarefas poucas de cada vez (lotes com muitas encomendas)
export async function inBatches(items, task, size = 5) {
  for (let i = 0; i < items.length; i += size) {
    await Promise.all(items.slice(i, i + size).map(task));
  }
}

async function bankLines() {
  const bank = await getSetting('bank');
  return (bank.accounts || []).map(a => `${a.bank}: ${a.iban}`).join('\n');
}

// Texto (WhatsApp e e-mail), assunto (e-mail) e resumo (modelo WhatsApp) por evento
async function buildOrderMessage(order, event, extra = {}) {
  const first = firstName(order.customerName);
  const track = `${siteUrl()}/rastreio?codigo=${encodeURIComponent(order.number)}`;

  switch (event) {
    case 'order_created':
      return {
        subject: `Encomenda ${order.number} registada`,
        summary: `Encomenda registada. Total ${kz(order.totalAoa)}. Aguardamos a transferência.`,
        text: `Olá ${first}, recebemos a sua encomenda ${order.number}.\n\nTotal a pagar: ${kz(order.totalAoa)}\n\nTransfira para:\n${await bankLines()}\n\nIndique ${order.number} no descritivo e envie o comprovativo em:\n${track}`
      };
    case 'proof_received':
      return {
        subject: `Comprovativo recebido — ${order.number}`,
        summary: 'Comprovativo recebido. A tesouraria vai validar o pagamento.',
        text: `Olá ${first}, recebemos o comprovativo da encomenda ${order.number}. A nossa tesouraria valida normalmente em até 2 horas úteis.\n\nAcompanhe aqui: ${track}`
      };
    case 'payment_approved':
      return {
        subject: `Pagamento confirmado — ${order.number}`,
        summary: 'Pagamento confirmado. Vamos avançar com a compra na China.',
        text: `Olá ${first}, o pagamento da encomenda ${order.number} foi confirmado. Vamos avançar com a compra junto do fornecedor na China.${extra.note ? `\n${extra.note}` : ''}\n\nAcompanhe aqui: ${track}`
      };
    case 'payment_declined':
      return {
        subject: `Comprovativo não validado — ${order.number}`,
        summary: `Comprovativo não validado: ${extra.reason || 'contacte-nos'}.`,
        text: `Olá ${first}, não conseguimos validar o comprovativo da encomenda ${order.number}.\nMotivo: ${extra.reason || 'não indicado'}.\n\nPode enviar um novo comprovativo em: ${track}`
      };
    case 'status_changed': {
      const label = ORDER_STATUS_LABELS[order.status] || order.status;
      const pickup = order.status === 'READY_FOR_PICKUP' ? '\n\nPode levantar no Terminal TradeX, Kilamba, Luanda.' : '';
      return {
        subject: `${order.number}: ${label}`,
        summary: `${label}.${extra.note ? ` ${extra.note}` : ''}`,
        text: `Olá ${first}, a sua encomenda ${order.number} está agora: ${label}.${extra.note ? `\n${extra.note}` : ''}${pickup}\n\nAcompanhe aqui: ${track}`
      };
    }
    case 'document_added':
      return {
        subject: `Novo documento — ${order.number}`,
        summary: `Novo documento disponível: ${extra.name}.`,
        text: `Olá ${first}, adicionámos o documento "${extra.name}" à sua encomenda ${order.number}.\n\nConsulte-o em: ${track}`
      };
    case 'manual':
      return {
        subject: `TradeX — ${order.number}`,
        summary: extra.message,
        text: `Olá ${first}, ${extra.message}\n\nEncomenda ${order.number}: ${track}`
      };
    default:
      return null;
  }
}

function buildProductRequestMessage(request, event) {
  const first = firstName(request.name);
  const product = request.productId ? `${siteUrl()}/produto?id=${encodeURIComponent(request.productId)}` : `${siteUrl()}/catalogo`;
  const variants = {
    received: ['Recebemos o seu pedido de produto', 'Recebemos o pedido e vamos pesquisar junto dos fornecedores.'],
    IN_REVIEW: ['Estamos a pesquisar o seu produto', 'Estamos a pesquisar o produto junto dos fornecedores.'],
    AVAILABLE: ['O produto que pediu já está disponível', `O produto já está disponível: ${product}`],
    REJECTED: ['Sobre o seu pedido de produto', 'Não conseguimos disponibilizar o produto que pediu. Contacte-nos se quiser procurar uma alternativa.']
  };
  const [subject, summary] = variants[event] || [];
  if (!subject) return null;
  return { subject, summary, text: `Olá ${first}, ${summary[0].toLowerCase()}${summary.slice(1)}` };
}

async function record(data) {
  try {
    return await prisma.notification.create({ data });
  } catch (err) {
    console.error('[Notificações] Não foi possível registar:', err.message);
    return null;
  }
}

const outcome = (result) => ({
  status: result.status,
  providerMessageId: result.providerMessageId || null,
  error: result.error ? String(result.error).slice(0, 500) : null
});

// Janela de 24h do WhatsApp: o cliente escreveu-nos há menos de 24h?
async function insideWhatsAppWindow(phone) {
  const convo = await prisma.conversation.findUnique({ where: { phone }, select: { lastMessageAt: true } });
  return Boolean(convo && Date.now() - convo.lastMessageAt.getTime() < WINDOW_MS);
}

// Texto livre dentro da janela de 24h; fora dela, o modelo aprovado (nome, referência, resumo)
async function deliverWhatsApp(phone, { text, templateParams }) {
  try {
    const { WHATSAPP_TEMPLATE_ORDER_UPDATE: template } = await getChannels();
    if (!template || await insideWhatsAppWindow(phone)) {
      return await sendWhatsAppText(phone, text);
    }
    return await sendWhatsAppTemplate(phone, template, templateParams);
  } catch (err) {
    return { status: 'FAILED', error: err.message };
  }
}

async function emailChannel({ to, event, orderId = null, msg }) {
  const result = await sendEmail({ to, subject: msg.subject, text: msg.text });
  return record({ orderId, channel: 'EMAIL', recipient: to || '—', event, subject: msg.subject, body: msg.text, ...outcome(result) });
}

async function whatsappChannel({ to, event, orderId = null, msg, name, reference }) {
  const phone = normalizePhone(to);
  const result = phone
    ? await deliverWhatsApp(phone, { text: msg.text, templateParams: [firstName(name), reference, msg.summary] })
    : { status: 'FAILED', error: 'Sem número de telefone válido.' };

  const saved = await record({
    orderId, channel: 'WHATSAPP', recipient: phone || String(to || '—').slice(0, 40), event,
    subject: msg.summary, body: msg.text, ...outcome(result)
  });

  // Fica também na conversa, se existir, para a equipa ver o histórico completo
  if (phone) await mirrorToConversation(phone, msg.text, result);
  return saved;
}

async function mirrorToConversation(phone, text, result) {
  try {
    const convo = await prisma.conversation.findUnique({ where: { phone }, select: { id: true } });
    if (!convo) return;
    await prisma.conversationMessage.create({
      data: { conversationId: convo.id, direction: 'OUT', author: 'SYSTEM', text, waMessageId: result.providerMessageId || null, deliveryStatus: result.status }
    });
  } catch (err) {
    console.error('[Notificações] Não foi possível copiar para a conversa:', err.message);
  }
}

// Os dois canais são independentes: a falha de um não impede o outro
async function sendBoth(tasks) {
  const results = await Promise.allSettled(tasks);
  for (const r of results) {
    if (r.status === 'rejected') console.error('[Notificações] Falha no envio:', r.reason?.message);
  }
  return results.map(r => r.value).filter(Boolean);
}

/** Devolve os registos criados (um por canal). */
export async function notifyOrderEvent(orderId, event, extra = {}) {
  try {
    const order = await prisma.order.findUnique({ where: { id: orderId } });
    if (!order) return [];
    const msg = await buildOrderMessage(order, event, extra);
    if (!msg) return [];
    const base = { event, orderId: order.id, msg };
    return await sendBoth([
      emailChannel({ ...base, to: order.customerEmail }),
      whatsappChannel({ ...base, to: order.customerPhone, name: order.customerName, reference: order.number })
    ]);
  } catch (err) {
    console.error(`[Notificações] Falha em ${event}:`, err.message);
    return [];
  }
}

// kind: 'received' ou o novo estado do pedido. O e-mail é opcional nestes pedidos.
export async function notifyProductRequest(request, kind) {
  try {
    const msg = buildProductRequestMessage(request, kind);
    if (!msg) return [];
    const base = { event: kind === 'received' ? 'product_request_received' : 'product_request_updated', msg };
    return await sendBoth([
      request.email ? emailChannel({ ...base, to: request.email }) : null,
      whatsappChannel({ ...base, to: request.phone, name: request.name, reference: 'o seu pedido de produto' })
    ]);
  } catch (err) {
    console.error('[Notificações] Falha no pedido de produto:', err.message);
    return [];
  }
}

export async function notifyAccountCreated({ email, firstName: name, phone }) {
  const msg = {
    subject: 'Bem-vindo à TradeX',
    summary: `A sua conta foi criada. Acompanhe as encomendas em ${siteUrl()}/cliente`,
    text: `Olá ${firstName(name)}, a sua conta TradeX foi criada.\n\nAcompanhe as suas encomendas em: ${siteUrl()}/cliente`
  };
  const base = { event: 'account_created', msg };
  return sendBoth([
    emailChannel({ ...base, to: email }),
    phone ? whatsappChannel({ ...base, to: phone, name, reference: 'a sua conta' }) : null
  ]);
}

// Avisos de segurança: só por e-mail (o telefone da conta não é verificado)
export async function notifyPasswordChanged(email) {
  const msg = {
    subject: 'Palavra-passe alterada — TradeX',
    text: `A palavra-passe da sua conta TradeX foi alterada.\n\nSe não foi você, recupere o acesso em ${siteUrl()} e contacte-nos.`
  };
  return sendBoth([emailChannel({ to: email, event: 'password_changed', msg })]);
}

export async function sendPasswordResetEmail(email, link) {
  const text = `Recebemos um pedido para redefinir a palavra-passe da sua conta TradeX.\n\nAbra este link (válido durante 1 hora):\n${link}\n\nSe não foi você, ignore este e-mail.`;
  const result = await sendEmail({ to: email, subject: 'Redefinir palavra-passe — TradeX', text });
  await record({
    channel: 'EMAIL', recipient: email, event: 'password_reset', subject: 'Redefinir palavra-passe',
    body: text.replace(link, '[link]'), ...outcome(result)
  });
  return result;
}

// O link de recuperação não fica guardado, por isso esse e-mail não se pode reenviar
export const canResend = (n) => n.status !== 'SENT' && n.event !== 'password_reset';

const resending = new Set(); // evita envios repetidos por cliques em simultâneo

/** Volta a enviar uma notificação não enviada e actualiza o mesmo registo. null = já em curso. */
export async function resendNotification(n) {
  if (resending.has(n.id)) return null;
  resending.add(n.id);
  try {
    let result;
    if (n.channel === 'EMAIL') {
      result = await sendEmail({ to: n.recipient.includes('@') ? n.recipient : null, subject: n.subject || 'TradeX', text: n.body });
    } else {
      const phone = normalizePhone(n.recipient);
      const order = n.orderId
        ? await prisma.order.findUnique({ where: { id: n.orderId }, select: { number: true, customerName: true } })
        : null;
      const name = order?.customerName || n.body.match(/^Olá ([^,]+),/)?.[1];
      const reference = order?.number || (n.event === 'account_created' ? 'a sua conta' : 'o seu pedido de produto');
      result = phone
        ? await deliverWhatsApp(phone, { text: n.body, templateParams: [firstName(name), reference, n.subject || n.body.split('\n')[0]] })
        : { status: 'FAILED', error: 'Sem número de telefone válido.' };
      if (phone && await whatsappConfigured()) await mirrorToConversation(phone, n.body, result);
    }
    return await prisma.notification.update({ where: { id: n.id }, data: outcome(result) });
  } finally {
    resending.delete(n.id);
  }
}
