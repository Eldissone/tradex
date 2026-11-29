import { Router } from 'express';
import { z } from 'zod';
import { EVENT_TYPES, PAGES, recordEvents, forgetVisitor } from '../../application/analytics.js';
import { optionalAuth, isStaff } from '../middlewares/auth.js';
import { rateLimit } from '../middlewares/rate-limit.js';

export const analyticsRouter = Router();

const limiter = rateLimit({ windowMs: 60 * 1000, max: 90, message: 'Demasiados pedidos.' });

const productId = z.string().min(1).max(60);
const quantity = z.number().int().min(1).max(100000);

// Lista fechada de campos: o zod descarta tudo o resto
const eventsSchema = z.object({
  visitorId: z.uuid().optional(),
  events: z.array(z.object({
    type: z.enum(EVENT_TYPES),
    page: z.enum(PAGES).optional(),
    productId: productId.optional(),
    quantity: quantity.optional()
  })).max(20).default([]),
  cart: z.array(z.object({ id: productId, quantity })).max(100).optional()
});

const deviceOf = (req) => (/mobi|android|iphone|ipad/i.test(req.get('user-agent') || '') ? 'mobile' : 'desktop');

analyticsRouter.post('/events', limiter, optionalAuth, async (req, res) => {
  const data = eventsSchema.parse(req.body);
  // O uso do site pela própria equipa não conta
  if (!isStaff(req.user)) {
    // O cliente é identificado pela sessão, nunca por um ID vindo do browser
    await recordEvents({ ...data, customerId: req.user?.customer?.id || null, device: deviceOf(req) });
  }
  return res.status(204).end();
});

// Retirada do consentimento (o UUID só é conhecido pelo próprio browser)
analyticsRouter.delete('/visitor/:id', limiter, async (req, res) => {
  await forgetVisitor(z.uuid().parse(req.params.id));
  return res.status(204).end();
});
