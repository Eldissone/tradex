// E-mail via SMTP (nodemailer). Sem servidor SMTP, o envio falha com o motivo (pode reenviar-se depois).
import nodemailer from 'nodemailer';
import { getChannels } from '../channels.js';

let transport = null;
let transportKey = null;

export async function emailConfigured() {
  return Boolean((await getChannels()).SMTP_HOST);
}

// Reaproveita a ligação enquanto a configuração não mudar
function getTransport(config) {
  const next = JSON.stringify([config.SMTP_HOST, config.SMTP_PORT, config.SMTP_USER, config.SMTP_PASS]);
  if (next !== transportKey) {
    transportKey = next;
    transport = nodemailer.createTransport({
      host: config.SMTP_HOST,
      port: config.SMTP_PORT,
      secure: config.SMTP_PORT === 465,
      auth: config.SMTP_USER ? { user: config.SMTP_USER, pass: config.SMTP_PASS } : undefined,
      // Um servidor SMTP parado não pode prender o pedido (na Vercel o envio é aguardado)
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000
    });
  }
  return transport;
}

const escapeHtml = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Testa a ligação e as credenciais sem enviar nada (estado do canal no backoffice).
// null = sem problema ou SMTP não configurado
export async function emailError() {
  const config = await getChannels();
  if (!config.SMTP_HOST) return null;
  try {
    await getTransport(config).verify();
    return null;
  } catch (err) {
    return err.message.slice(0, 300);
  }
}

// Corpo HTML simples a partir do texto (parágrafos + links)
function toHtml(text) {
  return `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#111">${
    text.split(/\n{2,}/).map(p => `<p>${escapeHtml(p).replace(/\n/g, '<br>').replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1">$1</a>')}</p>`).join('')
  }<p style="color:#666;font-size:12px">TradeX Global Trading — China ➔ Angola</p></div>`;
}

export async function sendEmail({ to, subject, text }) {
  if (!to) return { status: 'FAILED', error: 'Sem destinatário.' };
  const config = await getChannels();
  if (!config.SMTP_HOST) return { status: 'FAILED', error: 'E-mail por configurar (falta o servidor SMTP).' };
  try {
    const info = await getTransport(config).sendMail({ from: config.MAIL_FROM, replyTo: config.MAIL_REPLY_TO, to, subject, text, html: toHtml(text) });
    return { status: 'SENT', providerMessageId: info.messageId || null };
  } catch (err) {
    return { status: 'FAILED', error: err.message };
  }
}
