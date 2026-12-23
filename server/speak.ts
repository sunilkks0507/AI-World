import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import { DECISIONS, SCORE_NAMES } from '../src/sim/decisions.ts';
import type { SpeakResponse } from '../src/characters/protocol.ts';

const ACTIONS = ['work', 'retrain', 'help_neighbours', 'protest', 'stay_home', 'run_business', 'give_speech', 'meet_workers'] as const;

export const RequestSchema = z.object({
  character: z.enum(['asha', 'victor']),
  moment: z.enum(['before', 'after']),
  decision: z.union([z.literal(0), z.literal(1)]),
  choices: z.array(z.number().int().min(0).max(2)).max(2),
  scores: z.array(z.number().min(0).max(100)).length(5),
  mood: z.number().min(0).max(100),
  hasJob: z.boolean(),
  allowed: z.array(z.enum(ACTIONS)).min(1).max(8),
}).refine((r) => r.choices.length === (r.moment === 'before' ? r.decision : r.decision + 1), 'choices do not match the decision');

export type SpeakInput = z.infer<typeof RequestSchema>;

const WHO = {
  asha: 'You are Asha, 38, a factory worker in Meridian who has built machines for eleven years. You want steady work and dignity, and you fear being useless. You are direct, dry and warm. You oppose Victor Hale owning everything.',
  victor: 'You are Victor Hale, 52, owner of Hale Robotics in Meridian. You want growth and influence, and you fear regulation. You are charming, impatient and certain you are right. You argue against sharing ownership or paying for support.',
} as const;

/** The prompt is built here from checked facts, so a browser can never send its own instructions. */
export function buildPrompt(r: SpeakInput): { system: string; user: string } {
  const decision = DECISIONS[r.decision]!;
  const history = r.choices.map((c, i) => `${DECISIONS[i]!.question} The city chose: ${DECISIONS[i]!.options[c]!.title}.`);
  const facts = [
    `City scores out of 100: ${SCORE_NAMES.map((n, i) => `${n} ${Math.round(r.scores[i]!)}`).join(', ')}.`,
    `Your mood is ${Math.round(r.mood)} out of 100. You ${r.hasJob ? 'have work' : 'have lost your job to a robot'}.`,
    ...history,
  ];
  const task = r.moment === 'before'
    ? `The city is about to decide: "${decision.question}" The options are: ${decision.options.map((o) => o.title).join('; ')}. Say what you want and why.`
    : `The city has just decided. React to "${decision.options[r.choices[r.decision]!]!.title}" and choose what you do next.`;
  return {
    system: `${WHO[r.character]}\n\nSpeak as this person would aloud: one or two short sentences, under 35 words, everyday language. Stay consistent with your goals and disagree when you disagree. Use only the facts you are given, and do not invent events, numbers or people. Choose one action from the allowed list.`,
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
