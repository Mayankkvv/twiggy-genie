const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
export const TOKEN_KEY = 'twiggy_genie_token';

export class ApiError extends Error {
  constructor(status, code, message, details = null) {
    super(message || 'Request failed');
    this.status = status;
    this.code = code || 'REQUEST_ERROR';
    this.details = details;
  }
}

export function getStoredToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function setStoredToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

export async function apiRequest(path, { method = 'GET', body, token, signal } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const auth = token ?? getStoredToken();
  if (auth) headers.Authorization = `Bearer ${auth}`;

  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal,
  });

  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { message: text || 'Invalid server response' };
  }

  if (!res.ok) {
    throw new ApiError(
      res.status,
      data?.errorCode || `HTTP_${res.status}`,
      data?.message || `Request failed (${res.status})`,
      data?.details || null
    );
  }

  return data;
}

async function consumeSseResponse(res, onEvent) {
  if (!res.ok) {
    const text = await res.text();
    let parsed = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = null;
    }
    throw new ApiError(
      res.status,
      parsed?.errorCode || `HTTP_${res.status}`,
      parsed?.message || `Stream failed (${res.status})`
    );
  }

  if (!res.body) return;
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    // Normalize CRLF just in case
    buffer = buffer.replace(/\r\n/g, '\n');

    let sepIdx;
    while ((sepIdx = buffer.indexOf('\n\n')) !== -1) {
      const rawBlock = buffer.slice(0, sepIdx);
      buffer = buffer.slice(sepIdx + 2);

      let eventName = 'message';
      const dataLines = [];

      for (const line of rawBlock.split('\n')) {
        if (!line || line.startsWith(':')) continue;
        if (line.startsWith('event:')) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).trim());
        }
      }

      if (dataLines.length === 0) continue;
      const joined = dataLines.join('\n');
      let payload = joined;
      try {
        payload = JSON.parse(joined);
      } catch {
        // leave raw text
      }
      onEvent?.(eventName, payload);
    }
  }
}

export async function streamChat({ message, history = [], conversationId, token, signal, onEvent }) {
  const auth = token ?? getStoredToken();
  const res = await fetch(`${API_BASE}/api/chat/stream`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(auth ? { Authorization: `Bearer ${auth}` } : {}),
    },
    body: JSON.stringify({ message, history, conversationId }),
    signal,
  });
  await consumeSseResponse(res, onEvent);
}

export async function streamOrder({ orderId, token, signal, onEvent }) {
  const auth = token ?? getStoredToken();
  const res = await fetch(`${API_BASE}/api/orders/${encodeURIComponent(orderId)}/stream`, {
    method: 'GET',
    headers: {
      Accept: 'text/event-stream',
      ...(auth ? { Authorization: `Bearer ${auth}` } : {}),
    },
    signal,
  });
  await consumeSseResponse(res, onEvent);
}

export function formatINR(amount) {
  const num = Number(amount || 0);
  return `₹${num.toLocaleString('en-IN')}`;
}
