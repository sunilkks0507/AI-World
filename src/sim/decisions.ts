export const SCORE_NAMES = ['Trust', 'Equality', 'Freedom', 'Safety', 'Wellbeing'] as const;
export type Scores = [number, number, number, number, number];
export type OptionIndex = 0 | 1 | 2;

export interface DecisionOption {
  title: string;
  promise: string;
  cost: string;
  effects: Scores;
  /** Shown in the event feed right after choosing. */
  result: string;
}

export interface Decision {
  id: 'ownership' | 'jobs';
  year: number;
  question: string;
  context: string;
  options: readonly [DecisionOption, DecisionOption, DecisionOption];
}

// Effect order: trust, equality, freedom, safety, wellbeing. Values come from the design document.
export const DECISIONS: readonly Decision[] = [
  {
    id: 'ownership',
    year: 1,
    question: 'Who owns the robots?',
    context: 'AGI has arrived. The factory can now build robots that do almost any job. Whoever owns them owns what they earn.',
    options: [
      {
        title: 'Everyone, through a citizens’ fund',
        promise: 'Every resident gets a share of what the robots earn.',
        cost: 'Slower to build, and the city carries the risk.',
        effects: [6, 12, 2, 0, 4],
        result: 'The city set up a citizens’ fund. Every resident now gets a robot dividend.',
      },
      {
        title: 'Many companies, taxed',
        promise: 'Competition brings useful robots quickly.',
        cost: 'Some streets gain much more than others.',
        effects: [0, -2, 4, 0, 4],
        result: 'Robot workshops opened across the district, and the city taxes them.',
      },
      {
        title: 'One company, Hale Robotics',
        promise: 'The fastest rollout, with one firm answering for it.',
        cost: 'One owner keeps nearly all the money and power.',
        effects: [-8, -14, -4, 2, 2],
        result: 'Hale Robotics now owns every robot in the city.',
      },
    ],
  },
  {
    id: 'jobs',
    year: 3,
    question: 'What happens to people who lose their jobs?',
    context: 'Robots have started replacing people at the factory. Families are living off their savings.',
    options: [
      {
        title: 'Basic income and retraining',
        promise: 'Nobody falls below a safe income while they learn something new.',
        cost: 'The most expensive choice for the city.',
        effects: [6, 10, 4, 4, 8],
        result: 'The city pays a basic income, and the community hall teaches new skills.',
      },
      {
        title: 'Retraining only',
        promise: 'Free courses for anyone who wants new work.',
        cost: 'Some people run out of money before they finish.',
        effects: [0, 0, 0, 0, 2],
        result: 'Free courses opened at the community hall, with no income while people study.',
      },
      {
        title: 'No support',
        promise: 'Costs nothing, and leaves people to find their own way.',
        cost: 'Many will have nothing to live on.',
        effects: [-8, -12, 0, -8, -10],
        result: 'The city decided not to help people who lose their jobs.',
      },
    ],
  },
];

export const clampScore = (n: number) => Math.max(0, Math.min(100, n));
export const average = (s: Scores) => s.reduce((a, b) => a + b, 0) / s.length;

/** Problems spread: low scores pull others down once a year. */
export function yearlyDrift(s: Scores): Scores {
  let [trust, equality, freedom, safety, wellbeing] = s;
  const lowTrust = trust < 30;
  const highTrust = trust > 70;
  if (equality < 30) { trust -= 1; safety -= 1; }
  if (freedom < 30) trust -= 1;
  if (lowTrust) wellbeing -= 1;
  if (highTrust) wellbeing += 1;
  return [trust, equality, freedom, safety, wellbeing].map(clampScore) as Scores;
}

export type Direction = 'utopia' | 'middle' | 'dystopia';

/**
 * Where the city is heading after this short version. Two decisions can only move the scores
 * part of the way, so these limits are closer to the middle than the full game's endings.
 */
export function direction(s: Scores): Direction {
  const a = average(s);
  return a >= 57 ? 'utopia' : a <= 43 ? 'dystopia' : 'middle';
}
