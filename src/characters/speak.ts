import type { CharacterId, Sim } from '../sim/sim.ts';
import type { SpeakRequest, SpeakResponse } from './protocol.ts';
import { writtenLine, type Line } from './script.ts';

const SERVER = import.meta.env.VITE_CHARACTER_SERVER as string | undefined;
export const usesLiveCharacters = Boolean(SERVER);

/** Ask the character server for a line. Falls back to the written one if it is off, slow or out of budget. */
export async function speak(id: CharacterId, moment: 'before' | 'after', sim: Sim): Promise<Line> {
  const fallback = writtenLine(id, moment, sim);
  if (!SERVER) return fallback;
  const person = sim.character(id);
  const body: SpeakRequest = {
    character: id,
    moment,
    decision: (moment === 'before' ? sim.choices.length : sim.choices.length - 1) as 0 | 1,
    choices: [...sim.choices],
    scores: [...sim.scores],
    mood: Math.round(person.mood),
    hasJob: person.job !== 'none',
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
