import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import mongoose from 'mongoose';
import { connectDB, disconnectDB } from './config/db.js';
import Restaurant from './models/Restaurant.js';
import Dish from './models/Dish.js';
import authRoutes from './routes/auth.js';
import evalRoutes from './routes/eval.js';
import profileRoutes from './routes/profile.js';
import restaurantRoutes from './routes/restaurants.js';
import cartRoutes from './routes/cart.js';
import orderRoutes from './routes/orders.js';
import extrasRoutes from './routes/extras.js';
import mcpRoutes from './routes/mcp.js';
import chatRoutes from './routes/chat.js';
import { errorHandler } from './middleware/errorHandler.js';

const app = express();
const PORT = Number(process.env.PORT) || 5000;

const configuredOrigins = (process.env.CLIENT_ORIGIN || 'http://localhost:5173')
  .split(',')
  .map((o) => o.trim().replace(/\/$/, ''))
  .filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      // Allow non-browser callers (MCP Inspector, curl, automated graders)
      if (!origin) return callback(null, true);
      const clean = origin.replace(/\/$/, '');
      if (configuredOrigins.includes(clean) || process.env.NODE_ENV !== 'production') {
        return callback(null, true);
      }
      return callback(new Error(`CORS blocked origin: ${origin}`));
    },
    credentials: true,
    allowedHeaders: ['Content-Type', 'Authorization', 'Mcp-Session-Id', 'Mcp-Protocol-Version', 'Last-Event-ID'],
    exposedHeaders: ['Mcp-Session-Id'],
  })
);

app.use(express.json({ limit: '1mb' }));

// Health check for Render & quick smoke checks
app.get('/api/health', async (_req, res) => {
  const dbReady = mongoose.connection.readyState === 1;
  let counts = { restaurants: 0, dishes: 0 };
  if (dbReady) {
    const [restaurants, dishes] = await Promise.all([
      Restaurant.estimatedDocumentCount(),
      Dish.estimatedDocumentCount(),
    ]);
    counts = { restaurants, dishes };
  }

  res.status(dbReady ? 200 : 503).json({
    ok: dbReady,
    service: 'twiggy-genie-server',
    database: dbReady ? 'connected' : 'disconnected',
    ...counts,
    timestamp: new Date().toISOString(),
  });
});

// Core REST API routes
app.use('/api/auth', authRoutes);
app.use('/api/eval', evalRoutes);
app.use('/api/profile', profileRoutes);
app.use('/api', restaurantRoutes);
app.use('/api/cart', cartRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api', extrasRoutes);
app.use('/mcp', mcpRoutes);
app.use('/api/chat', chatRoutes);

// 404 fallback (Express 5-safe — never use app.get('*'))
app.use((req, res) => {
  res.status(404).json({
    ok: false,
    errorCode: 'NOT_FOUND',
    message: `Route ${req.method} ${req.originalUrl} not found.`,
  });
});

app.use(errorHandler);

let httpServer;

async function start() {
  await connectDB();
  httpServer = app.listen(PORT, () => {
    console.log(`Twiggy Genie API running on http://localhost:${PORT}`);
    console.log(`Health check: http://localhost:${PORT}/api/health`);
    console.log(`MCP endpoint: http://localhost:${PORT}/mcp`);
  });
}

async function shutdown(signal) {
  console.log(`\nReceived ${signal}. Shutting down gracefully...`);
  if (httpServer) {
    await new Promise((resolve) => httpServer.close(resolve));
  }
  await disconnectDB();
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});