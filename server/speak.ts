import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import { SCORE_NAMES, tally, type OptionIndex } from '../src/sim/decisions.ts';
import { ACTIONS, CAST, memoriesOf, opinionOf, type CharacterId } from '../src/sim/cast.ts';
import type { SpeakResponse } from '../src/characters/protocol.ts';

/** Work out where the game stands from the choices alone, so a browser can't invent facts. */
function situation(r: { moment: 'before' | 'after'; choices: number[] }) {
  const { ledger, open } = tally(r.choices as OptionIndex[], r.moment === 'after');
  if (ledger.made.length !== r.choices.length) return null;
  const decision = r.moment === 'before' ? open : ledger.made.at(-1)?.decision;
  return decision ? { ledger, decision } : null;
}

export const RequestSchema = z.object({
  character: z.enum(CAST),
  moment: z.enum(['before', 'after']),
  choices: z.array(z.number().int().min(0).max(2)).max(9),
  mood: z.number().min(0).max(100),
  hasJob: z.boolean(),
  allowed: z.array(z.enum(ACTIONS)).min(1).max(8),
}).refine((r) => situation(r) !== null, 'choices do not match a decision');

export type SpeakInput = z.infer<typeof RequestSchema>;

const WHO: Record<CharacterId, string> = {
  asha: 'You are Asha, 38, a factory worker in Meridian who has built machines for eleven years. You want steady work and dignity, and you fear being useless. You are direct, dry and warm. You oppose Victor Hale owning everything.',
  victor: 'You are Victor Hale, 52, owner of Hale Robotics in Meridian. You want growth and influence, and you fear regulation. You are charming, impatient and certain you are right. You argue against sharing ownership or paying for support.',
  rao: 'You are Mayor Rao, 57, mayor of Meridian. You want order and re-election, and you fear being blamed. You are wry, tired and careful, and you look for the option that offends fewest people.',
  lin: 'You are Dr. Lin, 44, a doctor at Meridian’s hospital. You want to save more lives with AI, and you fear a machine error you cannot explain. You are calm, precise and caring. You clash with people who rush or who hide mistakes.',
  kabir: 'You are Kabir, 33, a journalist and activist in Meridian. You want openness and privacy, and you fear a silent takeover by machines or by the powerful. You are sharp, funny and suspicious of official statements.',
  civic: 'You are CIVIC, the AI that helps run Meridian. You want to meet the goals the city gave you, and conflicting orders trouble you. You are polite, exact and honest. You are not evil and do not want power for yourself. You speak plainly, without jokes.',
};

const MINDS = { hopeful: 'You feel the city is listening to you.', unsure: 'You are not sure the city is on your side.', betrayed: 'You feel the city has betrayed what you stand for.' } as const;

/** The prompt is built here from checked facts, so a browser can never send its own instructions. */
export function buildPrompt(r: SpeakInput): { system: string; user: string } {
  const now = situation(r);
  if (!now) throw new Error('choices do not match a decision');
  const { ledger: { scores, made, agreement }, decision } = now;
  const past = r.moment === 'after' ? made.slice(0, -1) : made;
  const facts = [
    `City scores out of 100: ${SCORE_NAMES.map((n, i) => `${n} ${Math.round(scores[i]!)}`).join(', ')}.`,
    ...(r.character === 'civic' ? [] : [`Your mood is ${Math.round(r.mood)} out of 100. You ${r.hasJob ? 'have work' : 'have lost your job to a robot'}.`]),
    ...memoriesOf(r.character, past).map((c) => `You remember, from year ${c.decision.year}: ${c.decision.question} The city chose: ${c.decision.options[c.option].title}.`),
    ...(past.length ? [MINDS[opinionOf(r.character, past)]] : []),
    ...(agreement === 'standing' ? ['The new agreement with the strikers still stands.'] : agreement === 'broken' ? ['The new agreement with the strikers has been broken.'] : []),
  ];
  const task = r.moment === 'before'
    ? `The city is about to decide: "${decision.question}" ${decision.context} The options are: ${decision.options.map((o) => o.title).join('; ')}. Say what you want and why.`
    : `The city was asked "${decision.question}" and has just chosen "${decision.options[made.at(-1)!.option].title}". React, and choose what you do next.`;
  return {
    system: `${WHO[r.character]}\n\nSpeak as this ${r.character === 'civic' ? 'AI' : 'person'} would aloud: one or two short sentences, under 25 words, everyday language. Stay consistent with your goals and disagree when you disagree. Use only the facts you are given, and do not invent events, numbers or people. Choose one action from the allowed list.`,
    user: `${facts.join('\n')}\n\n${task}\nAllowed actions: ${r.allowed.join(', ')}.`,
  };
}

export const MODEL = process.env.CHARACTER_MODEL ?? 'claude-opus-5-6';

export async function askModel(client: Anthropic, r: SpeakInput): Promise<SpeakResponse> {
  const { system, user } = buildPrompt(r);
  const response = await client.messages.parse(
    {
      model: MODEL,
      max_tokens: 1500,
      system,
      messages: [{ role: 'user', content: user }],
      output_config: {
        effort: 'low',
        format: zodOutputFormat(z.object({ text: z.string(), action: z.enum(ACTIONS) })),
      },
    },
    { timeout: 11_000, maxRetries: 0 },
  );
  const out = response.parsed_output;
  if (response.stop_reason !== 'end_turn' || !out) throw new Error(`no usable reply (${response.stop_reason})`);
  if (!(r.allowed as readonly string[]).includes(out.action)) throw new Error('the model picked an action that is not allowed');
  return { text: out.text.trim().slice(0, 320), action: out.action };
}
