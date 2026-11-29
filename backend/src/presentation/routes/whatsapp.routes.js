import { Router } from 'express';
import { env } from '../../config/env.js';
import { prisma } from '../../infrastructure/database/prisma.js';
import { getChannels } from '../../infrastructure/channels.js';
import { verifyWhatsAppSignature } from '../../infrastructure/notifications/whatsapp.js';
import { handleInboundMessage } from '../../application/whatsapp-conversations.js';

// Webhook da WhatsApp Business Cloud API (Meta)
export const whatsappRouter = Router();

// Verificação do endpoint (configuração na Meta)
whatsappRouter.get('/', async (req, res) => {
  const { WHATSAPP_VERIFY_TOKEN } = await getChannels();
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  if (WHATSAPP_VERIFY_TOKEN && mode === 'subscribe' && token === WHATSAPP_VERIFY_TOKEN) {
    return res.status(200).type('text/plain').send(String(challenge ?? ''));
  }
  return res.sendStatus(403);
});

// Mensagens do mesmo número são tratadas uma de cada vez (o histórico só cresce em ordem)
const queues = new Map();
function enqueue(phone, task) {
  const prev = queues.get(phone) || Promise.resolve();
  const next = prev.then(task, task).catch(err => console.error('[WhatsApp] Falha ao processar mensagem:', err));
  queues.set(phone, next);
  next.finally(() => { if (queues.get(phone) === next) queues.delete(phone); });
  return next;
}

const STATUS_MAP = { sent: 'SENT', delivered: 'DELIVERED', read: 'READ', failed: 'FAILED' };

whatsappRouter.post('/', async (req, res) => {
  const { WHATSAPP_APP_SECRET } = await getChannels();
  if (!WHATSAPP_APP_SECRET) {
    return res.status(503).json({ ok: false, message: 'Webhook WhatsApp não configurado.' });
  }
  if (!verifyWhatsAppSignature(req.rawBody, req.get('x-hub-signature-256'), WHATSAPP_APP_SECRET)) {
    return res.sendStatus(401);
  }

  const entries = Array.isArray(req.body?.entry) ? req.body.entry : [];

  // Recibos de entrega das mensagens enviadas: gravados antes de responder, porque em
  // ambiente serverless o que fica para depois da resposta pode perder-se
  const receipts = [];
  for (const st of entries.flatMap(e => e.changes || []).flatMap(c => c.value?.statuses || [])) {
    const mapped = STATUS_MAP[st.status];
    if (!mapped || !st.id) continue;
    receipts.push(prisma.conversationMessage.updateMany({ where: { waMessageId: st.id }, data: { deliveryStatus: mapped } }));
    if (mapped === 'FAILED') {
      const detail = st.errors?.[0];
      const error = detail ? `${detail.title || 'Falha na entrega'}${detail.code ? ` (código ${detail.code})` : ''}` : 'Falha na entrega';
      receipts.push(prisma.notification.updateMany({ where: { providerMessageId: st.id }, data: { status: 'FAILED', error } }));
    }
  }
  await Promise.allSettled(receipts);

  // A Meta espera 200 rapidamente; o processamento segue em segundo plano
  res.sendStatus(200);

  for (const entry of entries) {
    for (const change of entry.changes || []) {
      const value = change.value || {};
      const names = new Map((value.contacts || []).map(c => [c.wa_id, c.profile?.name]));

      for (const msg of value.messages || []) {
        const text = msg.type === 'text'
          ? msg.text?.body
          : msg.type === 'button' ? msg.button?.text
          : msg.type === 'interactive' ? (msg.interactive?.button_reply?.title || msg.interactive?.list_reply?.title)
          : `[${msg.type} recebido — o assistente só lê texto]`;
        enqueue(msg.from, () => handleInboundMessage({
          phone: msg.from,
          profileName: names.get(msg.from),
          waMessageId: msg.id,
          text
        }));
      }
    }
  }
});
