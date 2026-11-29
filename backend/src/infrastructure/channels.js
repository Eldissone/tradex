// Configuração dos canais (e-mail, WhatsApp, assistente). O que for guardado no backoffice
// (tabela Setting, chave "channels") tem prioridade sobre as variáveis de ambiente.
// Palavras-passe e tokens ficam cifrados (AES-256-GCM) com uma chave derivada de JWT_SECRET,
// por isso mudar JWT_SECRET obriga a voltar a introduzi-los.
import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { prisma } from './database/prisma.js';
import { getSetting, setSetting } from './settings.js';

export const CHANNEL_FIELDS = [
  'SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'MAIL_FROM', 'MAIL_REPLY_TO',
  'WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_ACCESS_TOKEN', 'WHATSAPP_APP_SECRET', 'WHATSAPP_VERIFY_TOKEN',
  'WHATSAPP_TEMPLATE_ORDER_UPDATE', 'WHATSAPP_TEMPLATE_LANGUAGE',
  'ANTHROPIC_API_KEY'
];
export const SECRET_FIELDS = new Set(['SMTP_PASS', 'WHATSAPP_ACCESS_TOKEN', 'WHATSAPP_APP_SECRET', 'WHATSAPP_VERIFY_TOKEN', 'ANTHROPIC_API_KEY']);

const PREFIX = 'enc:v1:';
const key = () => crypto.createHash('sha256').update(`tradex:channels:${env.JWT_SECRET}`).digest();

// Sem um JWT_SECRET próprio, a chave seria pública (está no código)
export const canStoreSecrets = () => Boolean(process.env.JWT_SECRET);

function encrypt(text) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return PREFIX + [iv, cipher.getAuthTag(), data].map(b => b.toString('base64')).join(':');
}

// null = não foi possível decifrar (JWT_SECRET diferente do usado ao guardar)
function decrypt(stored) {
  try {
    const [iv, tag, data] = stored.slice(PREFIX.length).split(':').map(p => Buffer.from(p, 'base64'));
    const decipher = crypto.createDecipheriv('aes-256-gcm', key(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

async function stored() {
  return (await getSetting('channels')) || {};
}

function merge(saved) {
  const config = Object.fromEntries(CHANNEL_FIELDS.map(f => [f, env[f]]));
  // Com um servidor SMTP guardado no backoffice, as credenciais do ambiente nunca vão para ele
  if (saved.SMTP_HOST) Object.assign(config, { SMTP_PORT: 587, SMTP_USER: undefined, SMTP_PASS: undefined });
  for (const f of CHANNEL_FIELDS) {
    if (!saved[f]) continue;
    const value = SECRET_FIELDS.has(f) ? decrypt(saved[f]) : saved[f];
    if (value) config[f] = value;
  }
  config.SMTP_PORT = Number(config.SMTP_PORT) || 587;
  return config;
}

/** Configuração em vigor (lida a cada envio: várias instâncias ficam logo actualizadas). */
export async function getChannels() {
  return merge(await stored());
}

/** Para o backoffice: os segredos nunca saem da API, só se indica se existem. */
export async function describeChannels() {
  const saved = await stored();
  const config = merge(saved);
  return Object.fromEntries(CHANNEL_FIELDS.map(f => {
    const secret = SECRET_FIELDS.has(f);
    const source = saved[f] ? 'backoffice' : config[f] && process.env[f] ? 'ambiente' : null;
    return [f, {
      secret,
      source,
      set: Boolean(config[f]),
      unreadable: secret && Boolean(saved[f]) && decrypt(saved[f]) === null,
      ...(secret ? {} : { value: saved[f] ? String(saved[f]) : '', current: config[f] ? String(config[f]) : '' })
    }];
  }));
}

/**
 * values: campos a alterar. Num segredo, vazio mantém o actual; noutro campo, vazio apaga
 * (volta a valer a variável de ambiente). clear: campos a apagar.
 */
export async function saveChannels(values, clear = []) {
  const row = await prisma.setting.findUnique({ where: { key: 'channels' } });
  const saved = { ...(row?.value || {}) };
  // Mudar de servidor SMTP obriga a escrever de novo a palavra-passe: a antiga não segue para outro destino
  if (values.SMTP_HOST !== undefined && values.SMTP_HOST !== (saved.SMTP_HOST || '')) delete saved.SMTP_PASS;
  for (const f of clear) delete saved[f];
  for (const [f, value] of Object.entries(values)) {
    if (!CHANNEL_FIELDS.includes(f)) continue;
    if (value) saved[f] = SECRET_FIELDS.has(f) ? encrypt(value) : value;
    else if (!SECRET_FIELDS.has(f)) delete saved[f];
  }
  await setSetting('channels', saved);
}
