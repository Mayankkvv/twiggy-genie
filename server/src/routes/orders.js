import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import {
  cancelOrder,
  listOrders,
  placeOrder,
  previewOrder,
  trackOrder,
} from '../services/orders.js';

const router = Router();
router.use(requireAuth);

const previewSchema = z.object({
  previousConfirmationId: z.string().trim().min(1).optional(),
  maxTotal: z.number().nonnegative().optional(),
  requestedAddress: z.string().trim().optional().nullable(),
  confirmHighValue: z.boolean().optional().default(false),
});

const placeSchema = z.object({
  confirmBudget: z.boolean().optional(),
  confirmationId: z.string().trim().min(1, 'confirmationId from preview_order is required.'),
});

const cancelSchema = z.object({
  reason: z.string().trim().max(200).optional(),
});

router.post('/preview', async (req, res) => {
  const data = previewSchema.parse(req.body || {});
  const preview = await previewOrder({
    user: req.user,
    requestedAddress: data.requestedAddress || null,
    confirmHighValue: data.confirmHighValue,
    previousConfirmationId: data.previousConfirmationId,
    maxTotal: data.maxTotal,
    source: 'rest',
  });
  res.json({ ok: true, preview });
});

router.post('/', async (req, res) => {
  const data = placeSchema.parse(req.body || {});
  const order = await placeOrder({
    user: req.user,
    confirmationId: data.confirmationId,
    confirmBudget: data.confirmBudget,
    source: 'rest',
  });
  res.status(201).json({ ok: true, order });
});

router.get('/', async (req, res) => {
  const limit = req.query.limit ? Number(req.query.limit) : 15;
  const orders = await listOrders({ user: req.user, limit });
  res.json({ ok: true, orders });
});

router.get('/:orderId/stream', async (req, res) => {
  // Validate ownership & existence before opening SSE stream
  const initialOrder = await trackOrder({
    user: req.user,
    orderId: req.params.orderId,
  });

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  let closed = false;
  let lastStatus = initialOrder.status;
  let lastCountdown = initialOrder.secondsToNextStage;

  const sendEvent = (event, payload) => {
    if (closed) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
  };

  sendEvent('order_update', initialOrder);

  if (initialOrder.status === 'DELIVERED' || initialOrder.status === 'CANCELLED') {
    sendEvent('stream_end', { orderId: initialOrder.orderId, status: initialOrder.status });
    return res.end();
  }

  let tickCount = 0;
  const timer = setInterval(async () => {
    if (closed) return;
    tickCount += 1;

    try {
      const updated = await trackOrder({
        user: req.user,
        orderId: req.params.orderId,
      });

      if (
        updated.status !== lastStatus ||
        updated.secondsToNextStage !== lastCountdown
      ) {
        lastStatus = updated.status;
        lastCountdown = updated.secondsToNextStage;
        sendEvent('order_update', updated);
      } else if (tickCount % 5 === 0) {
        res.write(': keep-alive\n\n');
      }

      if (updated.status === 'DELIVERED' || updated.status === 'CANCELLED') {
        sendEvent('stream_end', { orderId: updated.orderId, status: updated.status });
        cleanup();
        res.end();
      }
    } catch (err) {
      sendEvent('stream_error', { message: err.message });
      cleanup();
      res.end();
    }
  }, 2000);

  const cleanup = () => {
    if (closed) return;
    closed = true;
    clearInterval(timer);
  };

  req.on('close', cleanup);
});

router.get('/:orderId', async (req, res) => {
  const order = await trackOrder({ user: req.user, orderId: req.params.orderId });
  res.json({ ok: true, order });
});

router.post('/:orderId/cancel', async (req, res) => {
  const data = cancelSchema.parse(req.body || {});
  const order = await cancelOrder({
    user: req.user,
    orderId: req.params.orderId,
    reason: data.reason,
    source: 'rest',
  });
  res.json({ ok: true, order });
});

export default router;
