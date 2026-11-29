// Tarefas agendadas para ambientes sem processo permanente (a Vercel Cron envia
// "Authorization: Bearer <CRON_SECRET>").
import crypto from 'node:crypto';
import { Router } from 'express';
import { env } from '../../config/env.js';
import { runRetention } from '../middlewares/audit.js';

export const cronRouter = Router();

const digest = (v) => crypto.createHash('sha256').update(v).digest();

cronRouter.get('/retention', async (req, res) => {
  if (!env.CRON_SECRET) return res.status(404).json({ ok: false, message: 'Não encontrado.' });
  if (!crypto.timingSafeEqual(digest(req.headers.authorization || ''), digest(`Bearer ${env.CRON_SECRET}`))) {
    return res.status(401).json({ ok: false, message: 'Não autorizado.' });
  }
  const ok = await runRetention();
  return res.status(ok ? 200 : 500).json({ ok });
});
