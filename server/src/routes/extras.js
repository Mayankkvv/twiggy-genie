import { Router } from 'express';
import AuditLog from '../models/AuditLog.js';
import { ALLERGENS, CITIES, CUISINES, DIETS } from '../config/constants.js';
import { requireAuth } from '../middleware/auth.js';
import { getUserOrderMemory } from '../services/memory.js';

const router = Router();

router.get('/meta', (_req, res) => {
  res.json({
    ok: true,
    cities: CITIES,
    cuisines: CUISINES,
    diets: DIETS,
    allergens: ALLERGENS,
  });
});

router.get('/memory', requireAuth, async (req, res) => {
  const memory = await getUserOrderMemory({ user: req.user });
  res.json({ ok: true, memory });
});

router.get('/audit', requireAuth, async (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 30, 1), 100);
  const logs = await AuditLog.find({ userId: req.user._id })
    .sort({ createdAt: -1 })
    .limit(limit)
    .lean();

  const summary = {};
  for (const l of logs) {
    summary[l.eventType] = (summary[l.eventType] || 0) + 1;
  }

  res.json({ ok: true, summary, logs });
});

export default router;