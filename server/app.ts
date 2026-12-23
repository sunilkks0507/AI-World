import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { SpeakResponse } from '../src/characters/protocol.ts';
import { RequestSchema, type SpeakInput } from './speak.ts';

export interface AppOptions {
  /** Most AI calls allowed per UTC day, for all visitors together. */
  dailyLimit: number;
  allowedOrigin: string;
  ask: (r: SpeakInput) => Promise<SpeakResponse>;
  now?: () => Date;
}

const MAX_BODY = 4_096;

async function readBody(req: IncomingMessage): Promise<string | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/** A tiny server with one job: hold the AI key and speak for the characters, within a daily limit. */
export function createApp({ dailyLimit, allowedOrigin, ask, now = () => new Date() }: AppOptions): Server {
  let day = '';
  let used = 0;
  return createServer(async (req, res) => {
    const send = (status: number, body: unknown) => {
      res.writeHead(status, {
        'content-type': 'application/json',
        'access-control-allow-origin': allowedOrigin,
        'access-control-allow-headers': 'content-type',
        'access-control-allow-methods': 'POST, OPTIONS',
      });
      res.end(status === 204 ? undefined : JSON.stringify(body));
    };
    try {
      if (req.method === 'OPTIONS') return send(204, null);
      if (req.method !== 'POST' || req.url !== '/speak') return send(404, { error: 'not found' });
      const body = await readBody(req);
      if (body === null) return send(413, { error: 'too large' });
      let json: unknown;
      try { json = JSON.parse(body); } catch { return send(400, { error: 'not valid JSON' }); }
      const parsed = RequestSchema.safeParse(json);
      if (!parsed.success) return send(400, { error: 'unexpected request' });

      const today = now().toISOString().slice(0, 10);
      if (today !== day) { day = today; used = 0; }
      if (used >= dailyLimit) return send(429, { error: 'daily limit reached' });
      used++;
      try {
        send(200, await ask(parsed.data));
      } catch (error) {
        console.error('Character reply failed:', error instanceof Error ? error.message : error);
        send(502, { error: 'no reply' });
      }
    } catch (error) {
      console.error(error);
      if (!res.headersSent) send(500, { error: 'server error' });
    }
  });
}
