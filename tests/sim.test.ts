import { describe, expect, it } from 'vitest';
import { DECISIONS, RESTART, average, direction, tally, yearlyDrift, type OptionIndex, type Scores } from '../src/sim/decisions.ts';
import { ACTIONS, CAST } from '../src/sim/cast.ts';
import { END_YEAR, POPULATION, STEP_SPEED, Sim, replay, runToEnd } from '../src/sim/sim.ts';
import { fate, reactions, screenFor } from '../src/characters/script.ts';

const parse = (s: string) => [...s].map(Number) as OptionIndex[];
const finish = (choices: string, seed = 7) => runToEnd(replay(seed, parse(choices)));

/** Every possible run, as scores only. */
const every: { choices: OptionIndex[]; end: string; restart: OptionIndex | null }[] = [];
(function walk(choices: OptionIndex[]) {
  const { ledger, open } = tally(choices);
  if (open) for (const o of [0, 1, 2] as const) walk([...choices, o]);
  else every.push({ choices, end: direction(ledger.scores), restart: ledger.pick('restart') });
})([]);

describe('the decisions', () => {
  it('has eight, in the years from the design, plus one way back', () => {
    expect(DECISIONS.map((d) => d.year)).toEqual([1, 3, 5, 8, 10, 13, 16, 19]);
    expect(RESTART.year).toBe(12);
  });

  it('spreads problems once a year', () => {
    const s: Scores = [50, 29, 50, 50, 50];
    expect(yearlyDrift(s)).toEqual([49, 29, 50, 49, 50]);
    expect(yearlyDrift([75, 50, 50, 50, 50])).toEqual([75, 50, 50, 50, 51]);
    expect(average([0, 100, 50, 50, 50])).toBe(50);
  });

  it('counts a rich but unfree city as no utopia', () => {
    expect(direction([90, 90, 40, 90, 90])).toBe('middle');
    expect(direction([70, 70, 10, 70, 70])).toBe('dystopia');
  });

  it('reaches utopia with A or B every time, and dystopia with C every time', () => {
    const end = (s: string) => every.find((r) => r.choices.join('') === s)!.end;
    expect(end('00000000')).toBe('utopia');
    expect(end('11111111')).toBe('utopia');
    expect(end('222222222')).toBe('dystopia');
  });

  it('never lets one choice decide the ending', () => {
    for (const d of DECISIONS) for (const o of [0, 1, 2] as const) {
      const ends = new Set(every.filter((r) => tally(r.choices).ledger.pick(d.id) === o).map((r) => r.end));
      expect(ends.size).toBeGreaterThan(1);
    }
  });

  it('gives the worst start exactly one way back, and only if the promise is kept', () => {
    const worst = every.filter((r) => r.choices.slice(0, 5).join('') === '22222');
    const saved = worst.filter((r) => r.end !== 'dystopia');
    expect(saved).toHaveLength(8);
    for (const r of saved) {
      expect(r.restart).toBe(0);
      expect(r.choices.slice(6)).not.toContain(2);
    }
  });

  it('offers the way back only to a city in trouble', () => {
    expect(tally(parse('00000')).open?.id).toBe('mistake');
    expect(tally(parse('22222')).open?.id).toBe('restart');
  });
});

describe('city simulation', () => {
  it('stops for each decision and does nothing until one is chosen', () => {
    const sim = new Sim(7);
    for (const d of DECISIONS) {
      runToEnd(sim);
      expect(sim.pending?.id).toBe(d.id);
      expect(sim.year).toBe(d.year);
      const tick = sim.tick;
      sim.step();
      expect(sim.tick).toBe(tick);
      sim.choose(1);
    }
    expect(runToEnd(sim).done).toBe(true);
  });

  it('agrees with the scores worked out without the crowd', () => {
    for (const c of ['00000000', '11111111', '222222222', '222220110', '222220201', '10210102']) {
      expect(finish(c).scores).toEqual(tally(parse(c)).ledger.scores);
    }
  });

  it('gives the same city for the same seed and choices', () => {
    const state = (s: Sim) => JSON.stringify([s.scores, s.people, s.robots, s.events]);
    expect(state(finish('11111111'))).toBe(state(finish('11111111')));
    expect(state(finish('11111111', 8))).not.toBe(state(finish('11111111', 7)));
  });

  it('gives very different lives in utopia and dystopia, in other random cities too', () => {
    for (const seed of [1, 2, 3]) {
      const good = finish('00000000', seed).stats;
      const bad = finish('222222222', seed).stats;
      expect(good.mood).toBeGreaterThan(bad.mood + 30);
      expect(good.left).toBe(0);
      expect(good.tents).toBe(0);
      expect(bad.left).toBeGreaterThan(30);
    }
  });

  it('hands the robots back while the new agreement stands, and takes them again if it breaks', () => {
    const sim = replay(7, parse('222220'));
    expect(sim.ownership).toBe(0);
    expect(sim.support).toBe(0);
    while (!sim.pending) sim.step();
    sim.choose(2);
    expect(sim.ledger.agreement).toBe('broken');
    expect(sim.ownership).toBe(2);
  });

  it('empties the square when people are no longer free to speak', () => {
    const sim = finish('222222222');
    expect(sim.silenced).toBe(true);
    expect(sim.stats.protesting).toBe(0);
  });

  it('keeps every value in range and every walker on the map', () => {
    for (const c of ['00000000', '11111111', '222222222', '222220111', '20202020', '02120212']) {
      const sim = finish(c);
      expect(sim.year).toBe(END_YEAR);
      expect(sim.people).toHaveLength(POPULATION);
      expect(sim.robots.length).toBeGreaterThanOrEqual(10);
      expect(sim.robots.length).toBeLessThanOrEqual(120);
      for (const n of sim.scores) { expect(n).toBeGreaterThanOrEqual(0); expect(n).toBeLessThanOrEqual(100); }
      for (const p of sim.people) for (const n of [p.mood, p.trust, p.savings]) { expect(n).toBeGreaterThanOrEqual(0); expect(n).toBeLessThanOrEqual(100); }
      for (const m of [...sim.people, ...sim.robots]) { expect(Math.abs(m.x)).toBeLessThanOrEqual(113); expect(Math.abs(m.z)).toBeLessThanOrEqual(56); }
    }
  });

  it('never lets anyone jump: each step is at most their walking speed', () => {
    let worst = 0;
    const sim = replay(7, parse('222220111'));
    const again = new Sim(7);
    for (const c of sim.choices) {
      while (!again.pending) {
        again.step();
        for (const m of [...again.people, ...again.robots]) worst = Math.max(worst, Math.hypot(m.x - m.px, m.z - m.pz) - m.speed * STEP_SPEED);
      }
      again.choose(c);
    }
    expect(worst).toBeLessThan(1e-6);
  });

  it('lets people keep walking after the end without changing the result', () => {
    const sim = finish('222222222');
    const before = JSON.stringify([sim.scores, sim.events, sim.year]);
    for (let i = 0; i < 400; i++) sim.step();
    expect(JSON.stringify([sim.scores, sim.events, sim.year])).toBe(before);
  });
});

describe('main characters', () => {
  it('only accepts actions that are allowed right now', () => {
    const sim = runToEnd(new Sim(7));
    expect(sim.setAction('asha', 'retrain')).toBe(false);
    expect(sim.character('asha').action).toBeNull();
    expect(sim.setAction('asha', 'work')).toBe(true);
    expect(sim.setAction('victor', 'protest')).toBe(false);
    expect(sim.setAction('civic', 'run_services')).toBe(false);
  });

  it('has something to say about every choice, and an ending for everyone', () => {
    for (const d of [...DECISIONS, RESTART]) for (const o of [0, 1, 2] as const) {
      const lines = reactions(d.id, o);
      expect(lines).toHaveLength(2);
      for (const { line } of lines) { expect(line.text.length).toBeGreaterThan(10); expect(ACTIONS).toContain(line.action); }
    }
    for (const c of ['00000000', '11111111', '222222222', '222220110']) {
      const sim = finish(c);
      for (const id of CAST) expect(fate(id, sim)).toMatch(/\.$/);
      expect(screenFor(sim)[0]).toBeTruthy();
    }
  });
});
