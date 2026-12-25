import 'dotenv/config';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { isolatedServer } from '../../support/isolated.js';
import { score, summarize } from './score.js';

const intents = JSON.parse(await readFile(new URL('../../../data/intents.json', import.meta.url)));
const directory = new URL('../../../evals/results/', import.meta.url);
if (!process.env.GROQ_API_KEY?.trim()) throw new Error('Set GROQ_API_KEY in server/.env to run live evals.');
const limit = Number(process.argv[2] ?? intents.length);
if (!Number.isInteger(limit) || limit < 1 || limit > intents.length) throw new Error('Invalid intent count');
await mkdir(directory, { recursive: true });
const { url, close } = await isolatedServer();

async function api(path, token, body) {
  const response = await fetch(url + '/api/' + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
    body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.errorCode || 'HTTP_' + response.status);
  return data;
}

const rows = [];
try {
  for (const intent of intents.slice(0, limit)) {
    const { token } = await api('eval/token', null, { ...intent.profile, budget:500 });
    const turns = [];
    const start = performance.now();
    let error;
    try {
      let message = intent.text;
      for (let step = 0; step < 4; step++) {
        const turn = await api('chat', token, { message });
        turns.push(turn);
        if (turn.toolTrace.at(-1)?.data?.preview && /\byes\b/i.test(turn.reply)) {
          message = 'yes';
          continue;
        }
        // A shopper can select a displayed option. Do not supply hidden menu IDs or repair failed tools.
        const choice = turn.reply.match(/\bD\d{4}\b/)?.[0];
        if (step === 0 && intent.expect.confirm_before_order && choice &&
            turn.toolTrace.every(e => ['get_menu','search_restaurants'].includes(e.tool) && e.ok)) {
          const quantity = /\bfor two\b/i.test(intent.text) ? 2 : 1;
          message = 'order ' + quantity + ' ' + choice;
          continue;
        }
        break;
      }
    } catch (err) {
      error = err.message;
    }
    const ms = Math.round(performance.now() - start);
    const { cart } = await api('cart', token);
    const { orders } = await api('orders', token);
    const row = score(intent, turns, cart, orders, ms, error);
    rows.push(row);
    console.log(intent.id, row.success ? 'PASS' : row.reasons.join(', '), row.tools.join(' '), ms + 'ms');
    await writeFile(new URL('progress.tmp.json', directory), JSON.stringify(rows, null, 2));
  }
  const summary = summarize(rows);
  const file = limit === intents.length ? 'latest.json' : 'subset.json';
  await writeFile(new URL(file, directory), JSON.stringify({ summary, rows }, null, 2) + '\n');
  console.log(summary);
} finally {
  await close();
}
