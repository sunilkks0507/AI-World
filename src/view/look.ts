import { Color } from 'three';
import { average, type Scores } from '../sim/decisions.ts';

/** 0 = grim, 0.5 = today, 1 = hopeful. Drives every colour and prop in the city. */
export function hopeOf(scores: Scores): number {
  const a = average(scores);
  return Math.max(0, Math.min(1, a < 50 ? 0.5 * ((a - 37) / 13) : 0.5 + 0.5 * ((a - 50) / 11)));
}

export type Tones = readonly [grim: string, today: string, hopeful: string];

export function mixTones(out: Color, tones: readonly [Color, Color, Color], hope: number): Color {
  return hope < 0.5
    ? out.copy(tones[0]).lerp(tones[1], hope * 2)
    : out.copy(tones[1]).lerp(tones[2], hope * 2 - 1);
}

export const toColors = (t: Tones): [Color, Color, Color] => [new Color(t[0]), new Color(t[1]), new Color(t[2])];

export const smooth = (from: number, to: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - from) / (to - from)));
  return t * t * (3 - 2 * t);
};
