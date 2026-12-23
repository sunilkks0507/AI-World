import type { CharacterId } from '../sim/cast.ts';
import type { Sim } from '../sim/sim.ts';
import type { SpeakRequest, SpeakResponse } from './protocol.ts';
import type { Line } from './script.ts';

const SERVER = import.meta.env.VITE_CHARACTER_SERVER as string | undefined;

/** Ask the character server for a line. Falls back to the written one if it is off, slow or out of budget. */
export async function speak(id: CharacterId, moment: 'before' | 'after', sim: Sim, fallback: Line): Promise<Line> {
  if (!SERVER) return fallback;
  const person = id === 'civic' ? null : sim.character(id);
  const body: SpeakRequest = {
    character: id,
    moment,
    choices: sim.choices,
    mood: Math.round(person?.mood ?? 50),
    hasJob: person ? !person.displaced : true,
    allowed: sim.allowedActions(id),
  };
  try {
    const res = await fetch(`${SERVER.replace(/\/$/, '')}/speak`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) return fallback;
    const reply = (await res.json()) as SpeakResponse;
    return typeof reply.text === 'string' && reply.text ? { text: reply.text, action: reply.action } : fallback;
  } catch {
    return fallback;
  }
}
