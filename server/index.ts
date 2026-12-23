import Anthropic from '@anthropic-ai/sdk';
import { createApp } from './app.ts';
import { MODEL, askModel } from './speak.ts';

const port = Number(process.env.PORT ?? 8787);
const dailyLimit = Number(process.env.DAILY_CALL_LIMIT ?? 200);
if (!Number.isInteger(dailyLimit) || dailyLimit < 0) throw new Error('DAILY_CALL_LIMIT must be a whole number, 0 or more');
const allowedOrigin = process.env.ALLOWED_ORIGIN ?? 'http://localhost:5173';

const client = new Anthropic();
createApp({ dailyLimit, allowedOrigin, ask: (r) => askModel(client, r) }).listen(port, () => {
  console.log(`Character server on http://localhost:${port} (${MODEL}, up to ${dailyLimit} calls a day)`);
});
