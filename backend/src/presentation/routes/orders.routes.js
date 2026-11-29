import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../infrastructure/database/prisma.js';
import { createOrder, OrderError } from '../../application/orders.js';
import { recordOrderPlaced } from '../../application/analytics.js';
import { notifyOrderEvent, dispatch } from '../../infrastructure/notifications/index.js';
import { optionalAuth, requireAuth, requireStaff, requireAdmin, isStaff } from '../middlewares/auth.js';
import { serializeOrder, ORDER_INCLUDE, ORDER_STATUS_LABELS } from '../serializers.js';

import multer from 'multer';
import { rateLimit } from '../middlewares/rate-limit.js';
import { deleteProof } from '../../infrastructure/storage/payment-proofs.js';
import { MAX_DOCUMENT_BYTES, detectDocumentType, saveDocument, deleteDocumentFile } from '../../infrastructure/storage/order-documents.js';

export const ordersRouter = Router();

// Criação pública de encomendas: limita spam e enchimento da base de dados
const orderCreateLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 20, message: 'Demasiados pedidos a partir desta ligação. Tente novamente mais tarde.' });

const addressSchema = z.object({
  label: z.string().max(80).optional().nullable(),
  recipientName: z.string().max(120).optional().nullable(),
  phone: z.string().max(40).optional().nullable(),
  province: z.string().max(80).optional().nullable(),
  municipality: z.string().max(80).optional().nullable(),
  street: z.string().max(200).optional().nullable(),
  reference: z.string().max(200).optional().nullable()
});

const createOrderSchema = z.object({
  items: z.array(z.object({
    id: z.string().min(1),
    quantity: z.coerce.number().int().positive().max(100000)
  })).min(1, 'O pedido está vazio.'),
  customer: z.object({
    name: z.string().trim().min(1, 'O nome é obrigatório.').max(120),
    email: z.string().trim().toLowerCase().email('E-mail inválido.'),
    phone: z.string().trim().min(6, 'O telefone é obrigatório.').max(40),
    nif: z.string().trim().max(40).optional().nullable()
  }),
  addressId: z.string().optional().nullable(),
  address: addressSchema.optional().nullable(),
  shippingMode: z.enum(['sea_lcl', 'air_exp']).default('sea_lcl'),
  deliveryMethod: z.enum(['pickup', 'delivery_luanda', 'delivery_interprovincial']).default('pickup'),
  paymentMethod: z.string().default('bank_transfer'),
  // Só vem preenchido se o visitante aceitou o rastreio; um valor inválido nunca impede a compra
  analyticsId: z.uuid().optional().catch(undefined)
});

function canSeeOrder(user, order) {
  if (!user) return false;
  if (isStaff(user)) return true;
  return (user.customer && order.customerId === user.customer.id) || order.customerEmail === user.email;
}

// Criação de encomenda (cliente com sessão ou convidado)
ordersRouter.post('/', orderCreateLimiter, optionalAuth, async (req, res) => {
  const input = createOrderSchema.parse(req.body);
  try {
    const order = await createOrder(input, { customer: req.user?.customer || null, channel: 'WEB' });
    await dispatch(notifyOrderEvent(order.id, 'order_created'));
    if (!isStaff(req.user)) await recordOrderPlaced(input.analyticsId);
    return res.status(201).json({ ok: true, data: serializeOrder(order) });
  } catch (err) {
    if (err instanceof OrderError) return res.status(err.status).json({ ok: false, message: err.message });
    throw err;
  }
});

// Lista: staff vê todas; cliente vê as suas
ordersRouter.get('/', requireAuth, async (req, res) => {
  const { status, email } = req.query;
  const where = {};

  if (isStaff(req.user)) {
    if (email) where.customerEmail = String(email).toLowerCase();
  } else {
    where.OR = [
      ...(req.user.customer ? [{ customerId: req.user.customer.id }] : []),
      { customerEmail: req.user.email }
    ];
  }
  if (status && status !== 'all') where.status = String(status);

  const orders = await prisma.order.findMany({ where, include: ORDER_INCLUDE, orderBy: { createdAt: 'desc' } });
  return res.json({ ok: true, total: orders.length, data: orders.map(serializeOrder) });
});

// Detalhe (dono ou staff)
ordersRouter.get('/:number', requireAuth, async (req, res) => {
  const order = await prisma.order.findFirst({
    where: { OR: [{ number: req.params.number.trim().toUpperCase() }, { id: req.params.number }] },
    include: ORDER_INCLUDE
  });
  if (!order || !canSeeOrder(req.user, order)) {
    return res.status(404).json({ ok: false, message: 'Encomenda não encontrada.' });
  }
  return res.json({ ok: true, data: serializeOrder(order) });
});

// Actualização de estado (backoffice)
const statusSchema = z.object({
  status: z.enum(Object.keys(ORDER_STATUS_LABELS)),
  note: z.string().trim().optional(),
  responsible: z.string().trim().optional(),
  location: z.string().trim().optional(),
  notify: z.boolean().default(true)
});

ordersRouter.patch('/:number/status', requireStaff, async (req, res) => {
  const { status, note, responsible, location, notify } = statusSchema.parse(req.body);
  const order = await prisma.order.findFirst({
    where: { OR: [{ number: req.params.number.trim().toUpperCase() }, { id: req.params.number }] },
    include: { payments: true }
  });
  if (!order) {
    return res.status(404).json({ ok: false, message: 'Encomenda não encontrada.' });
  }

  const label = ORDER_STATUS_LABELS[status];
  const operator = responsible || `${req.user.customer?.firstName || ''} ${req.user.customer?.lastName || ''}`.trim() || req.user.email;

  const ops = [
    prisma.order.update({ where: { id: order.id }, data: { status } }),
    prisma.trackingEvent.create({
      data: { orderId: order.id, status, label, note: note || `Estado actualizado para ${label}.`, responsible: operator, location: location || null }
    })
  ];

  // Confirmar pagamento por esta via também aprova o pagamento pendente
  const pending = order.payments.find(p => p.status === 'PENDING' || p.status === 'REVIEW_PENDING');
  if (status === 'PAYMENT_CONFIRMED' && pending) {
    ops.push(prisma.payment.update({
      where: { id: pending.id },
      data: { status: 'APPROVED', reviewedBy: req.user.email, reviewedAt: new Date() }
    }));
  }

  await prisma.$transaction(ops);
  if (notify) {
    await dispatch(notifyOrderEvent(order.id, status === 'PAYMENT_CONFIRMED' ? 'payment_approved' : 'status_changed', { note }));
  }
  const updated = await prisma.order.findUnique({ where: { id: order.id }, include: ORDER_INCLUDE });
  return res.json({ ok: true, data: serializeOrder(updated) });
});

// Eliminação definitiva (só ADMIN): apaga pagamentos, itens, rastreio, documentos e ficheiros
ordersRouter.delete('/:number', requireAdmin, async (req, res) => {
  const order = await prisma.order.findUnique({
    where: { number: req.params.number },
    include: { documents: true, payments: { select: { proofPath: true } } }
  });
  if (!order) return res.status(404).json({ ok: false, message: 'Encomenda não encontrada.' });
  await prisma.order.delete({ where: { id: order.id } });
  await Promise.all([
    ...order.documents.map(d => deleteDocumentFile(d.path)),
    ...order.payments.map(p => deleteProof(p.proofPath))
  ]);
  return res.json({ ok: true });
});

// ---- Documentos da encomenda (staff) ----
const docUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_DOCUMENT_BYTES, files: 1, fields: 3 }
});

const serializeDocument = (d) => ({
  id: d.id, name: d.name, fileName: d.fileName, mimeType: d.mimeType, size: d.size, createdAt: d.createdAt
});

ordersRouter.get('/:number/documents', requireStaff, async (req, res) => {
  const order = await prisma.order.findUnique({
    where: { number: req.params.number },
    include: { documents: { orderBy: { createdAt: 'asc' } } }
  });
  if (!order) return res.status(404).json({ ok: false, message: 'Encomenda não encontrada.' });
  return res.json({ ok: true, data: order.documents.map(serializeDocument) });
});

ordersRouter.post('/:number/documents', requireStaff, docUpload.single('file'), async (req, res) => {
  const order = await prisma.order.findUnique({ where: { number: req.params.number }, select: { id: true } });
  if (!order) return res.status(404).json({ ok: false, message: 'Encomenda não encontrada.' });
  if (!req.file) return res.status(400).json({ ok: false, message: 'Seleccione um ficheiro.' });
  const type = detectDocumentType(req.file.buffer);
  if (!type) return res.status(400).json({ ok: false, message: 'Formato não suportado. Envie PDF, JPG ou PNG.' });

  const fileName = (req.file.originalname || `documento.${type.ext}`).slice(0, 150);
  const name = String(req.body?.name || '').trim().slice(0, 120) || fileName.replace(/\.[^.]+$/, '');
  const stored = await saveDocument(req.file.buffer, type);
  const doc = await prisma.orderDocument.create({
    data: { orderId: order.id, name, fileName, path: stored, mimeType: type.mime, size: req.file.size, uploadedById: req.user.id }
  });
  await dispatch(notifyOrderEvent(order.id, 'document_added', { name }));
  return res.status(201).json({ ok: true, data: serializeDocument(doc) });
});

ordersRouter.delete('/:number/documents/:id', requireStaff, async (req, res) => {
  const doc = await prisma.orderDocument.findFirst({ where: { id: req.params.id, order: { number: req.params.number } } });
  if (!doc) return res.status(404).json({ ok: false, message: 'Documento não encontrado.' });
  await prisma.orderDocument.delete({ where: { id: doc.id } });
  await deleteDocumentFile(doc.path);
  return res.json({ ok: true });
});
