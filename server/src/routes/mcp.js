import { withBagRules } from '../services/restrictions.js';
import { Router } from 'express';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { authenticateBearerToken, extractBearerToken } from '../middleware/auth.js';
import { createMcpServer } from '../mcp/mcpServer.js';

const router = Router();

// Authenticate every /mcp request (never trust client-supplied user IDs or profiles)
router.use(async (req, res, next) => {
  try {
    const token = extractBearerToken(req);
    if (!token) {
      return res.status(401).json({
        jsonrpc: '2.0',
        error: {
          code: -32001,
          message: 'Authorization header must be in the format: Bearer <token>',
        },
        id: req.body?.id ?? null,
      });
    }
    const account = await authenticateBearerToken(token);
    req.user = await withBagRules(account, req.get('X-Twiggy-Exclusions')?.split(','));
    req.authToken = token;
    next();
  } catch (err) {
    return res.status(err.status || 401).json({
      jsonrpc: '2.0',
      error: {
        code: -32001,
        message: err.message || 'Invalid or expired authorization token.',
      },
      id: req.body?.id ?? null,
    });
  }
});

// Stateless Streamable HTTP endpoint
router.post('/', async (req, res) => {
  const server = createMcpServer(req.user);
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  let closed = false;
  const cleanup = () => {
    if (closed) return;
    closed = true;
    transport.close().catch(() => {});
    server.close().catch(() => {});
  };

  res.on('close', cleanup);

  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    console.error('[MCP Error]', err);
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: '2.0',
        error: {
          code: -32603,
          message: err?.message || 'Internal MCP server error.',
        },
        id: req.body?.id ?? null,
      });
    }
    cleanup();
  }
});

function methodNotAllowed(_req, res) {
  res.set('Allow', 'POST').status(405).json({
    jsonrpc: '2.0',
    error: {
      code: -32000,
      message: 'Method not allowed. Use POST /mcp in stateless Streamable HTTP mode.',
    },
    id: null,
  });
}

router.get('/', methodNotAllowed);
router.delete('/', methodNotAllowed);

export default router;
