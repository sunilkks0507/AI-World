import type { CharacterAction, CharacterId } from '../sim/cast.ts';

/** What the browser sends to the character server. Plain facts only; the server writes the prompt. */
export interface SpeakRequest {
  character: CharacterId;
  moment: 'before' | 'after';
  /** Options picked so far, in order. The server works out the decisions and scores from these. */
  choices: number[];
  mood: number;
  hasJob: boolean;
  allowed: CharacterAction[];
}

export interface SpeakResponse {
  text: string;
  action: CharacterAction;
}
