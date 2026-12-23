import type { Choice, DecisionId } from './decisions.ts';

/** The six main characters. CIVIC is the city's AI and has no body. */
export const CAST = ['asha', 'victor', 'rao', 'lin', 'kabir', 'civic'] as const;
export type CharacterId = (typeof CAST)[number];
/** Characters who walk around, in the order of their resident numbers. */
export const BODIES = ['asha', 'victor', 'rao', 'lin', 'kabir'] as const;
export type BodyId = (typeof BODIES)[number];

export const ACTIONS = [
  'work', 'retrain', 'help_neighbours', 'protest', 'stay_home', 'run_business', 'give_speech',
  'meet_workers', 'visit_hospital', 'investigate', 'advise', 'run_services', 'warn_people',
] as const;
export type CharacterAction = (typeof ACTIONS)[number];

type Views = Record<CharacterId, readonly [number, number, number]>;
/** How each character feels about each option, from -2 (hates it) to 2 (loves it). */
const VIEWS: Record<DecisionId, Views> = {
  ownership: { asha: [2, 0, -2], victor: [-2, 1, 2], rao: [1, 1, -1], lin: [1, 0, -1], kabir: [2, 0, -2], civic: [1, 0, 0] },
  jobs: { asha: [2, 0, -2], victor: [-1, 1, 1], rao: [1, 1, -1], lin: [2, 0, -2], kabir: [2, 0, -2], civic: [1, 0, -1] },
  enforcement: { asha: [1, 1, -2], victor: [-1, 0, 1], rao: [-1, 2, 1], lin: [1, 1, -2], kabir: [2, 0, -2], civic: [0, 1, -1] },
  control: { asha: [1, 1, -1], victor: [-1, 1, 1], rao: [0, 2, -1], lin: [-1, 2, -1], kabir: [2, 0, -2], civic: [-1, 2, 0] },
  asi: { asha: [1, 0, -1], victor: [-2, 0, 2], rao: [1, 1, -1], lin: [-1, 2, -1], kabir: [1, 1, -2], civic: [0, 2, -1] },
  restart: { asha: [2, -1, -2], victor: [-2, 1, 1], rao: [1, 1, 0], lin: [2, 0, -2], kabir: [2, -1, -2], civic: [1, 0, -1] },
  mistake: { asha: [2, -1, -2], victor: [-1, 1, 0], rao: [0, 1, -1], lin: [2, -1, -2], kabir: [2, -2, -2], civic: [2, -1, -2] },
  privacy: { asha: [1, 1, -2], victor: [-1, 0, 1], rao: [-1, 1, 1], lin: [1, 1, -1], kabir: [2, 0, -2], civic: [0, 1, -1] },
  lastword: { asha: [1, 1, -2], victor: [0, 0, -2], rao: [2, 0, -2], lin: [1, 2, -1], kabir: [2, 0, -2], civic: [0, 2, -1] },
};

const view = (id: CharacterId, c: Choice) => VIEWS[c.decision.id][id][c.option];

export type Opinion = 'hopeful' | 'unsure' | 'betrayed';

/** What a character thinks of the city by now. Recent decisions count double. */
export function opinionOf(id: CharacterId, made: readonly Choice[]): Opinion {
  const sum = made.reduce((s, c, i) => s + view(id, c) * (i >= made.length - 2 ? 2 : 1), 0);
  return sum >= 4 ? 'hopeful' : sum <= -4 ? 'betrayed' : 'unsure';
}

/** The decisions a character remembers best: the ones they felt strongly about, newest first when equal. */
export function memoriesOf(id: CharacterId, made: readonly Choice[], most = 3): Choice[] {
  return made
    .map((c, i) => ({ c, weight: Math.abs(view(id, c)) + i * 0.15 }))
    .sort((a, b) => b.weight - a.weight)
    .slice(0, most)
    .map((m) => m.c);
}
