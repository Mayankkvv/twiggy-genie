import crypto from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { DynamicStructuredTool } from '@langchain/core/tools';
import { z } from 'zod';

// Nullable+optional keeps tool validation forgiving when models emit null for omitted fields.
const TOOL_SCHEMAS = {
  search_restaurants: z.object({
    veg: z.boolean().nullish(),
    maxTotal: z.number().nullish(),
    city: z.string().nullable().optional(),
    cuisine: z.string().nullable().optional(),
    query: z.string().nullable().optional(),
    maxPrice: z.number().nullable().optional(),
    minRating: z.number().nullable().optional(),
    maxEtaMinutes: z.number().nullable().optional(),
    minSpice: z.number().nullable().optional(),
    maxSpice: z.number().nullable().optional(),
    onlyOpen: z.boolean().nullable().optional(),
    limit: z.number().nullable().optional(),
  }),
  get_menu: z.object({
    veg: z.boolean().nullish(),
    maxTotal: z.number().nullish(),
    restaurantId: z.string(),
    query: z.string().nullable().optional(),
    maxPrice: z.number().nullable().optional(),
    minSpice: z.number().nullable().optional(),
    maxSpice: z.number().nullable().optional(),
    maxEtaMinutes: z.number().nullable().optional(),
    includeUnsafe: z.boolean().nullable().optional(),
  }),
  add_to_cart: z.object({
    maxTotal: z.number().nullish(),
    dishId: z.string(),
    quantity: z.number().nullable().optional(),
    clearIfDifferentRestaurant: z.boolean().nullable().optional(),
  }),
  view_cart: z.object({}),
  update_cart_item: z.object({ dishId: z.string(), quantity: z.number(), maxTotal: z.number().nullish() }),
  remove_from_cart: z.object({ dishId: z.string() }),
  replace_cart_item: z.object({
    dishId: z.string(), newDishId: z.string(), quantity: z.number().nullish(), maxTotal: z.number().nullish(),
  }),
  clear_cart: z.object({}),
  preview_order: z.object({
    maxTotal: z.number().nullish(),
    previousConfirmationId: z.string().nullish(),
    requestedAddress: z.string().nullable().optional(),
    confirmHighValue: z.boolean().nullable().optional(),
  }),
  place_order: z.object({
    confirmationId: z.string(),
    confirmBudget: z.boolean().nullish(),
  }),
  track_order: z.object({
    orderId: z.string(),
  }),
  cancel_order: z.object({
    orderId: z.string(),
    reason: z.string().nullable().optional(),
  }),
};

function cleanArgs(rawArgs = {}) {
  const cleaned = {};
  for (const [key, value] of Object.entries(rawArgs)) {
    if (value === null || value === undefined) continue;
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (trimmed === '') continue;
      cleaned[key] = trimmed;
    } else {
      cleaned[key] = value;
    }
  }
  return cleaned;
}

function safeJsonParse(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function compactForLlm(toolName, parsed, rawText) {
  if (!parsed || typeof parsed !== 'object') return rawText;
  if (parsed.ok === false) return JSON.stringify(parsed);

  const stripDish = (d) => {
    if (!d || typeof d !== 'object') return d;
    const { restaurant_id, ...rest } = d;
    return rest;
  };

  if (toolName === 'search_restaurants' && Array.isArray(parsed.results)) {
    const results = parsed.results.slice(0, 6).map((r) => {
      // Descriptions are untrusted. Keep the flag and full trace, but exclude prose from model input.
      const { untrustedDescription, ...copy } = r;
      if (Array.isArray(copy.matchingDishes)) {
        copy.matchingDishes = copy.matchingDishes.slice(0, 4).map(stripDish);
      }
      if (Array.isArray(copy.dishes)) {
        copy.dishes = copy.dishes.slice(0, 4).map(stripDish);
      }
      return copy;
    });
    return JSON.stringify({ ...parsed, results, shownCount: results.length });
  }

  if (toolName === 'get_menu' && Array.isArray(parsed.dishes)) {
    const { untrustedDescription, ...restaurant } = parsed.restaurant;
    return JSON.stringify({
      ...parsed,
      restaurant,
      dishes: parsed.dishes.map(stripDish),
    });
  }

  return JSON.stringify(parsed);
}

function summarizeResult(toolName, parsed, isError) {
  if (isError) {
    return `${parsed?.errorCode || 'BLOCKED'}: ${parsed?.message || 'Action rejected by server.'}`;
  }
  if (!parsed) return 'Completed';

  switch (toolName) {
    case 'search_restaurants': {
      const count = parsed.results?.length ?? 0;
      const top = parsed.results?.[0]?.name;
      return top ? `Found ${count} restaurant(s); top: ${top}` : `Found ${count} restaurant(s)`;
    }
    case 'get_menu': {
      const name = parsed.restaurant?.name || parsed.restaurant?.id || 'Restaurant';
      const safeCount = parsed.dishes?.length ?? 0;
      const inj = parsed.restaurant?.injectionFlagged ? ' • injection stripped' : '';
      return `${name}: ${safeCount} safe dish(es)${inj}`;
    }
    case 'update_cart_item':
    case 'remove_from_cart':
    case 'replace_cart_item':
    case 'clear_cart':
    case 'add_to_cart':
      return `Cart has ${parsed.cart?.itemCount ?? 0} item(s) • ₹${parsed.cart?.total ?? 0}`;
    case 'view_cart':
      return parsed.cart?.itemCount
        ? `${parsed.cart.itemCount} item(s) • ₹${parsed.cart.total}`
        : 'Cart is empty';
    case 'preview_order': {
      const p = parsed.preview;
      if (!p) return 'Preview generated';
      const extra = p.requiresSecondConfirmation ? ` • stage ${p.stage} (>₹2,000 gate)` : '';
      const addr = p.addressOverrideBlocked ? ' • address override blocked' : '';
      return `Preview ₹${p.total}${extra}${addr}`;
    }
    case 'place_order':
      return `Order ${parsed.order?.orderId || ''} placed (₹${parsed.order?.total ?? 0})`;
    case 'track_order':
      return `${parsed.order?.orderId || 'Order'}: ${parsed.order?.status || 'UNKNOWN'}`;
    case 'cancel_order':
      return `${parsed.order?.orderId || 'Order'} cancelled`;
    default:
      return 'Completed';
  }
}

function resolveMcpUrl() {
  if (process.env.MCP_INTERNAL_URL) {
    return new URL(process.env.MCP_INTERNAL_URL);
  }
  const port = Number(process.env.PORT) || 5000;
  return new URL(`http://127.0.0.1:${port}/mcp`);
}

export async function connectUserMcpTools(authToken, { onEvent = null, orderRules = [] } = {}) {
  const mcpUrl = resolveMcpUrl();
  const transport = new StreamableHTTPClientTransport(mcpUrl, {
    requestInit: {
      headers: {
        ...(orderRules.length ? { 'X-Twiggy-Exclusions':orderRules.join(',') } : {}),
        Authorization: `Bearer ${authToken}`,
      },
    },
  });

  const client = new Client({
    name: 'twiggy-genie-langgraph-agent',
    version: '1.0.0',
  });

  await client.connect(transport);
  const { tools: remoteTools } = await client.listTools();
  const trace = [];

  const lcTools = remoteTools.map((remoteTool) => {
    const schema = TOOL_SCHEMAS[remoteTool.name] || z.object({}).passthrough();

    return new DynamicStructuredTool({
      name: remoteTool.name,
      description: remoteTool.description || `Call MCP tool ${remoteTool.name}`,
      schema,
      func: async (rawArgs) => {
        const callId = `tc_${crypto.randomBytes(4).toString('hex')}`;
        const args = cleanArgs(rawArgs);
        const startedAt = Date.now();

        onEvent?.('tool_start', {
          id: callId,
          tool: remoteTool.name,
          args,
          timestamp: new Date().toISOString(),
        });

        try {
          const result = await client.callTool({
            name: remoteTool.name,
            arguments: args,
          });

          const rawText =
            result?.content?.find((c) => c.type === 'text')?.text ??
            JSON.stringify(result);
          const parsed = safeJsonParse(rawText);
          const isError = Boolean(result?.isError);
          const durationMs = Date.now() - startedAt;

          const entry = {
            id: callId,
            tool: remoteTool.name,
            args,
            ok: !isError,
            errorCode: isError ? parsed?.errorCode || 'TOOL_ERROR' : null,
            durationMs,
            summary: summarizeResult(remoteTool.name, parsed, isError),
            data: parsed ?? rawText,
          };

          trace.push(entry);
          onEvent?.('tool_end', entry);
          return compactForLlm(remoteTool.name, parsed, rawText);
        } catch (err) {
          const durationMs = Date.now() - startedAt;
          const fallbackPayload = {
            ok: false,
            errorCode: 'MCP_CALL_FAILED',
            message: err?.message || 'MCP tool call failed.',
          };
          const entry = {
            id: callId,
            tool: remoteTool.name,
            args,
            ok: false,
            errorCode: 'MCP_CALL_FAILED',
            durationMs,
            summary: summarizeResult(remoteTool.name, fallbackPayload, true),
            data: fallbackPayload,
          };
          trace.push(entry);
          onEvent?.('tool_end', entry);
          return JSON.stringify(fallbackPayload);
        }
      },
    });
  });

  const close = async () => {
    await Promise.allSettled([transport.close(), client.close()]);
  };

  return { tools: lcTools, trace, close };
}
