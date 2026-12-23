import type { CharacterAction, CharacterId, Sim } from '../sim/sim.ts';

export type Moment = 'before' | 'after' | 'end';
export interface Line { text: string; action?: CharacterAction }

export const CHARACTERS: Record<CharacterId, { name: string; role: string; color: string }> = {
  asha: { name: 'Asha', role: 'Factory worker', color: '#ff6b35' },
  victor: { name: 'Victor Hale', role: 'Robot company owner', color: '#1b1f3b' },
};

// Written lines, used when no AI character server is connected or it doesn't answer in time.
const BEFORE: Record<CharacterId, readonly [string, string]> = {
  asha: [
    'I’ve built machines here for eleven years. If a robot takes my shift, I want to own a piece of that robot.',
    'They gave my station to a robot last month. I’m not asking for pity. I’m asking what I do on Monday.',
  ],
  victor: [
    'Give me the keys and you’ll have robots on every street in a year. Committees don’t build things.',
    'I’m sorry for the families, truly. But every coin you spend on them is a robot this city doesn’t get.',
  ],
};

const AFTER: Record<CharacterId, readonly (readonly [Line, Line, Line])[]> = {
  asha: [
    [
      { text: 'A share for everyone. I didn’t think they would do it. Maybe these robots work for us after all.', action: 'work' },
      { text: 'Some streets will do well out of this. I hope mine is one of them.', action: 'work' },
      { text: 'So one man owns everything I helped build. I’ll keep my head down, for now.', action: 'work' },
    ],
    [
      { text: 'Rent is covered. I can breathe. I signed up for the evening course at the hall.', action: 'retrain' },
      { text: 'A free course is good. But I still have to eat while I’m learning.', action: 'retrain' },
      { text: 'Nothing. Eleven years, and they gave us nothing. See you in the square.', action: 'protest' },
    ],
  ],
  victor: [
    [
      { text: 'You’ve turned my company into a charity. Fine. I’ll prove it can still be brilliant.', action: 'run_business' },
      { text: 'Competition? Good. I’m faster than all of them.', action: 'run_business' },
      { text: 'You won’t regret this. The tower goes up tomorrow.', action: 'give_speech' },
    ],
    [
      { text: 'Expensive. Although I admit, people with money do buy more robots.', action: 'meet_workers' },
      { text: 'A sensible middle. Train them, and I may even hire a few.', action: 'run_business' },
      { text: 'A hard choice, and the right one. Do increase security at the gate, though.', action: 'stay_home' },
    ],
  ],
};

export function writtenLine(id: CharacterId, moment: Exclude<Moment, 'end'>, sim: Sim): Line {
  if (moment === 'before') return { text: BEFORE[id][sim.choices.length === 0 ? 0 : 1] };
  const n = sim.choices.length - 1;
  return AFTER[id][n]![sim.choices[n]!];
}

/** What became of each main character, worked out from where the simulation left them. */
export function fate(id: CharacterId, sim: Sim): string {
  if (id === 'victor') {
    if (sim.ownership === 2) {
      return sim.stats.protesting >= 8
        ? 'Victor watches the crowd in the square from the top of his tower. He no longer walks to work.'
        : 'Victor runs the whole city’s robots from his tower, and expects to be thanked for it.';
    }
    return sim.ownership === 0
      ? 'Victor now runs the factory for the citizens’ fund. He complains daily, and has never missed a day.'
      : 'Victor’s firm is one of several. He is winning, but he has to keep trying.';
  }
  const asha = sim.character('asha');
  if (asha.job === 'business') return 'Asha finished her course and opened a small repair shop. Half her customers are robots.';
  if (asha.tent !== null) return 'Asha lost her savings and lives in a tent by the square. She still speaks at every protest.';
  if (asha.protesting) return 'Asha never found new work. She leads the protest in the square most days.';
  if (asha.displaced) return 'Asha is still looking for work. The course didn’t lead to a job, and she is living carefully.';
  return 'Asha still has her place at the factory.';
}
