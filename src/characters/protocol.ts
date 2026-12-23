import type { CharacterAction, CharacterId } from '../sim/sim.ts';

/** What the browser sends to the character server. Plain facts only; the server writes the prompt. */
export interface SpeakRequest {
  character: CharacterId;
  moment: 'before' | 'after';
  /** 0 = who owns the robots, 1 = what happens to people who lose their jobs. */
  decision: 0 | 1;
  /** Options picked so far, in order. */
  choices: number[];
  scores: number[];
  mood: number;
  hasJob: boolean;
  allowed: CharacterAction[];
}

export interface SpeakResponse {
  text: string;
  action: CharacterAction;
}
