import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { getAgentConfig, runTwiggyAgent } from '../agent/twiggyAgent.js';

const router = Router();

const chatBodySchema = z.object({
  conversationId: z.string().trim().min(1).max(100).optional(),
  message: z
    .string()
    .trim()
    .min(1, 'Message cannot be empty.')
    .max(2000, 'Message must be 2000 characters or fewer.'),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(4000),
      })
    )
    .max(20)
    .optional()
    .default([]),
});

router.get('/health', (_req, res) => {
  res.json({
    ok: true,
    ...getAgentConfig(),
  });
});

router.post('/', requireAuth, async (req, res) => {
  const data = chatBodySchema.parse(req.body || {});
  const result = await runTwiggyAgent({
    conversationId: data.conversationId,
    user: req.user,
    authToken: req.authToken,
    message: data.message,
    history: data.history,
  });
  res.json({ ok: true, ...result });
});

router.post('/stream', requireAuth, async (req, res) => {
  const data = chatBodySchema.parse(req.body || {});

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  let closed = false;
  res.on('close', () => {
    if (!res.writableEnded) {
      closed = true;
    }
  });

  const sendEvent = (event, payload) => {
    if (closed || res.writableEnded) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
  };

  try {
    await runTwiggyAgent({
      conversationId: data.conversationId,
      user: req.user,
      authToken: req.authToken,
      message: data.message,
      history: data.history,
      onEvent: sendEvent,
    });
  } catch (err) {
    sendEvent('error', {
      errorCode: err.code || 'AGENT_ERROR',
      message: err.message || 'Agent execution failed.',
    });
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
});

export default router;
