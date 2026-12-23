export const SCORE_NAMES = ['Trust', 'Equality', 'Freedom', 'Safety', 'Wellbeing'] as const;
export type Scores = [number, number, number, number, number];
export type OptionIndex = 0 | 1 | 2;

export type DecisionId = 'ownership' | 'jobs' | 'enforcement' | 'control' | 'asi' | 'restart' | 'mistake' | 'privacy' | 'lastword';

export interface DecisionOption {
  title: string;
  promise: string;
  cost: string;
  effects: Scores;
  /** Shown in the event feed right after choosing. */
  result: string;
}

export interface Decision {
  id: DecisionId;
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
  {
    id: 'enforcement',
    year: 5,
    question: 'What may enforcement robots do?',
    context: 'Enforcement robots can now guard streets and stop crowds. They never tire, and they follow orders exactly.',
    options: [
      {
        title: 'Help only, no force',
        promise: 'They guide traffic, find lost children and call for help.',
        cost: 'When something turns violent, help arrives slower.',
        effects: [4, 0, 8, -6, 2],
        result: 'Enforcement robots became street guides. They may never use force.',
      },
      {
        title: 'Act when a human approves',
        promise: 'A named person answers for every use of force.',
        cost: 'Approval takes time, and people make mistakes too.',
        effects: [4, 0, 2, 4, 2],
        result: 'A human officer must now approve every use of force by a robot.',
      },
      {
        title: 'Act alone',
        promise: 'Crime falls almost at once.',
        cost: 'A machine decides who is a threat, and protests count.',
        effects: [-10, -4, -14, 10, -6],
        result: 'Enforcement robots may now act alone. Checkpoints went up on the main road.',
      },
    ],
  },
  {
    id: 'control',
    year: 8,
    question: 'How much does the city AI control?',
    context: 'CIVIC, the city’s AI, could run power, transport, health and policing better than any office. The question is who can stop it.',
    options: [
      {
        title: 'It only advises',
        promise: 'People make every decision, with better information.',
        cost: 'Services stay slow, and some good advice is ignored.',
        effects: [2, 0, 6, -2, -2],
        result: 'CIVIC may advise the city, but people still run every service.',
      },
      {
        title: 'It runs services, and people can overrule it',
        promise: 'Faster care, power and transport, with a human off switch.',
        cost: 'Someone has to keep watching it, every day.',
        effects: [6, 2, 0, 6, 6],
        result: 'CIVIC now runs the city’s services. A human team can overrule it at any time.',
      },
      {
        title: 'It runs everything, with no overruling',
        promise: 'No more delays, arguments or elections about buses.',
        cost: 'If it’s wrong, nobody can stop it.',
        effects: [-6, 0, -14, 4, 4],
        result: 'CIVIC now runs everything. The human control room was closed.',
      },
    ],
  },
  {
    id: 'asi',
    year: 10,
    question: 'ASI is ready. Do we switch it on?',
    context: 'The data centre has built something that outthinks every person in every field. It could cure diseases. Nobody can fully check it.',
    options: [
      {
        title: 'Pause until it is proven safe',
        promise: 'No one gambles with the whole city.',
        cost: 'People will die waiting for cures it might have found.',
        effects: [4, 0, 0, 8, -4],
        result: 'The ASI stays switched off until its makers can prove it is safe.',
      },
      {
        title: 'Release in stages, with outside inspectors',
        promise: 'New medicine and energy arrive step by step.',
        cost: 'Slower than rivals, and inspectors can miss things.',
        effects: [4, 2, 0, 4, 6],
        result: 'The ASI wakes in stages. Outside inspectors must approve each one.',
      },
      {
        title: 'Release now',
        promise: 'Every benefit, today.',
        cost: 'Every risk, today.',
        effects: [-6, -6, -2, -14, 8],
        result: 'The ASI was switched on at full power, with no outside checks.',
      },
    ],
  },
  {
    id: 'mistake',
    year: 13,
    question: 'The AI made a deadly mistake. What do we tell people?',
    context: 'A fault in the hospital’s AI gave eleven patients the wrong dose. Four died. So far only the hospital and city hall know.',
    options: [
      {
        title: 'Tell everything, and compensate families',
        promise: 'People can judge the system on the truth.',
        cost: 'A hard year of anger, claims and hearings.',
        effects: [10, 4, 2, 4, 2],
        result: 'The city published everything about the deaths and compensated the families.',
      },
      {
        title: 'Fix it quietly',
        promise: 'The fault is repaired and nobody panics.',
        cost: 'If it leaks, people will ask what else was hidden.',
        effects: [-6, -2, 0, 2, 0],
        result: 'The hospital’s AI was repaired. The families were told very little.',
      },
      {
        title: 'Cover it up and blame protesters',
        promise: 'The system keeps its good name.',
        cost: 'Innocent people take the blame, and the fault remains.',
        effects: [-14, -4, -10, -4, -4],
        result: 'City hall blamed protesters for the hospital deaths.',
      },
    ],
  },
  {
    id: 'privacy',
    year: 16,
    question: 'How much may the city watch people?',
    context: 'Every street light can now see and hear. CIVIC says that knowing more would let it prevent more harm.',
    options: [
      {
        title: 'Private by default',
        promise: 'Nobody is watched without a judge’s order.',
        cost: 'Some crimes will go unsolved.',
        effects: [6, 0, 10, -4, 2],
        result: 'Street cameras came down. Watching anyone now needs a judge’s order.',
      },
      {
        title: 'Anonymous data only',
        promise: 'The city learns about crowds, never about a person.',
        cost: 'It takes constant work to keep the data anonymous.',
        effects: [2, 2, 2, 2, 2],
        result: 'The city may count crowds, but it may not know who is in them.',
      },
      {
        title: 'Watch everyone',
        promise: 'Almost no crime goes unseen.',
        cost: 'Nothing else goes unseen either.',
        effects: [-10, -2, -14, 8, -4],
        result: 'Cameras now follow every resident, on every street.',
      },
    ],
  },
  {
    id: 'lastword',
    year: 19,
    question: 'Who has the last word?',
    context: 'The city must write its final rule: when people and AI disagree, who decides?',
    options: [
      {
        title: 'Elected humans',
        promise: 'People can always change their minds, and their leaders.',
        cost: 'Voters can be wrong, slow and short-sighted.',
        effects: [4, 2, 8, 0, 0],
        result: 'The city wrote its last rule: elected people decide.',
      },
      {
        title: 'A shared council of people and AI',
        promise: 'Big decisions need both sides to agree.',
        cost: 'Neither side is ever fully in charge.',
        effects: [4, 2, 2, 4, 6],
        result: 'A shared council of residents and AI now has the last word.',
      },
      {
        title: 'The AI alone',
        promise: 'The most capable mind decides, every time.',
        cost: 'This is the last decision people will make.',
        effects: [-8, -4, -16, 2, 2],
        result: 'The AI has the last word on everything from now on.',
      },
    ],
  },
];

/**
 * The one hard way back. It is only offered to a city in serious trouble, and signing it only
 * pays off if every later decision keeps the promise.
 */
export const RESTART: Decision = {
  id: 'restart',
  year: 12,
  question: 'The city has stopped working. What now?',
  context: 'Workers, nurses and shopkeepers are on a general strike. They offer one way out: a new agreement, with no more broken promises.',
  options: [
    {
      title: 'Sign the new agreement',
      promise: 'The robots go to a citizens’ fund, and everyone gets an income.',
      cost: 'Two hard years, and it collapses if a later choice breaks people’s trust.',
      effects: [6, 8, 6, -6, -8],
      result: 'The city signed a new agreement. Robots now belong to everyone, but the next years will be hard.',
    },
    {
      title: 'Offer small concessions',
      promise: 'People go back to work this week.',
      cost: 'Nothing underneath has changed.',
      effects: [2, 2, 0, 2, 0],
      result: 'The strike ended with a small pay rise. Little else changed.',
    },
    {
      title: 'Break the strike',
      promise: 'The streets are clear by morning.',
      cost: 'There won’t be a second offer.',
      effects: [-8, -4, -12, 4, -6],
      result: 'Robots cleared the strike overnight.',
    },
  ],
};
/** Added each time a later decision keeps the agreement, and once if one breaks it. */
export const KEPT: Scores = [6, 6, 5, 6, 7];
export const BROKEN: Scores = [-14, -6, -6, -4, -6];

export const END_YEAR = 20;
const SCHEDULE = [...DECISIONS, RESTART].sort((a, b) => a.year - b.year);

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

/** The endings from the design. A rich but unfree city is not a utopia. */
export function direction(s: Scores): Direction {
  const a = average(s);
  const low = Math.min(...s);
  return a <= 35 || low <= 10 ? 'dystopia' : a >= 65 && low >= 50 ? 'utopia' : 'middle';
}

/** Is the city in bad enough trouble for a general strike? */
export const inTrouble = (s: Scores) => average(s) <= 38 || Math.min(...s) <= 18;

export interface Choice { decision: Decision; option: OptionIndex }

/** Everything the city has decided, and the scores that follow from it. */
export class Ledger {
  scores: Scores = [50, 50, 50, 50, 50];
  readonly made: Choice[] = [];
  /** Whether the new agreement has been signed, and whether it still stands. */
  agreement: 'none' | 'standing' | 'broken' = 'none';
  private next = 0;

  pick(id: DecisionId): OptionIndex | null {
    return this.made.find((c) => c.decision.id === id)?.option ?? null;
  }

  newYear() { this.scores = yearlyDrift(this.scores); }

  /** The decision waiting in this year, if any. */
  due(year: number): Decision | null {
    let d = SCHEDULE[this.next];
    if (d === RESTART && year >= d.year && !inTrouble(this.scores)) d = SCHEDULE[++this.next];
    return d && year >= d.year ? d : null;
  }

  choose(decision: Decision, option: OptionIndex) {
    this.add(decision.options[option].effects);
    if (this.agreement === 'standing') {
      this.add(option === 2 ? BROKEN : KEPT);
      if (option === 2) this.agreement = 'broken';
    }
    if (decision === RESTART && option === 0) this.agreement = 'standing';
    this.made.push({ decision, option });
    this.next++;
  }

  private add(change: Scores) {
    this.scores = this.scores.map((s, i) => clampScore(s + change[i]!)) as Scores;
  }
}

/**
 * Work out the scores for a list of choices, without running the crowd. Stops at the
 * first open decision, or right after the last choice when `stopAfterLast` is set.
 */
export function tally(choices: readonly OptionIndex[], stopAfterLast = false): { ledger: Ledger; open: Decision | null } {
  const ledger = new Ledger();
  for (let year = 1; year <= END_YEAR; year++) {
    ledger.newYear();
    for (let d = ledger.due(year); d; d = ledger.due(year)) {
      const option = choices[ledger.made.length];
      if (option === undefined) return { ledger, open: d };
      ledger.choose(d, option);
      if (stopAfterLast && ledger.made.length === choices.length) return { ledger, open: null };
    }
  }
  return { ledger, open: null };
}
