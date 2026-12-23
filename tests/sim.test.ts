import { describe, expect, it } from 'vitest';
import { DECISIONS, average, yearlyDrift, type OptionIndex, type Scores } from '../src/sim/decisions.ts';
import { END_YEAR, POPULATION, Sim, replay, runToEnd } from '../src/sim/sim.ts';

const options: OptionIndex[] = [0, 1, 2];
const finish = (a: OptionIndex, b: OptionIndex, seed = 7) => runToEnd(replay(seed, [a, b]));

describe('city simulation', () => {
  it('stops for each decision in its year and does nothing until one is chosen', () => {
    const sim = runToEnd(new Sim(7));
    expect(sim.pending?.id).toBe('ownership');
    expect(sim.year).toBe(DECISIONS[0]!.year);
    const tick = sim.tick;
    sim.step();
    expect(sim.tick).toBe(tick);
    sim.choose(0);
    expect(runToEnd(sim).pending?.id).toBe('jobs');
    expect(sim.year).toBe(DECISIONS[1]!.year);
  });

  it('gives the same city for the same seed and choices', () => {
    const state = (s: Sim) => JSON.stringify([s.scores, s.people, s.robots, s.events]);
    expect(state(finish(1, 1))).toBe(state(finish(1, 1)));
    expect(state(finish(1, 1, 8))).not.toBe(state(finish(1, 1, 7)));
  });

  it('applies the effects from the design', () => {
    const sim = replay(7, [0, 0]);
    expect(sim.scores).toEqual([62, 72, 56, 54, 62]);
  });

  it('sends the hopeful choices to utopia and the harsh ones to dystopia', () => {
    expect(finish(0, 0).direction).toBe('utopia');
    expect(finish(1, 1).direction).toBe('middle');
    expect(finish(2, 2).direction).toBe('dystopia');
  });

  it('reaches utopia and dystopia with other random cities too', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const good = finish(0, 0, seed).stats;
      const bad = finish(2, 2, seed).stats;
      expect(good.mood).toBeGreaterThan(bad.mood + 20);
      expect(good.tents).toBe(0);
      expect(bad.protesting).toBeGreaterThan(good.protesting);
    }
  });

  it('keeps every value in range and every walker on the map, whatever is chosen', () => {
    for (const a of options) for (const b of options) {
      const sim = finish(a, b);
      expect(sim.year).toBe(END_YEAR);
      expect(sim.people).toHaveLength(POPULATION);
      expect(sim.robots.length).toBeGreaterThanOrEqual(10);
      expect(sim.robots.length).toBeLessThanOrEqual(30);
      for (const n of sim.scores) { expect(n).toBeGreaterThanOrEqual(0); expect(n).toBeLessThanOrEqual(100); }
      for (const p of sim.people) for (const n of [p.mood, p.trust, p.savings]) { expect(n).toBeGreaterThanOrEqual(0); expect(n).toBeLessThanOrEqual(100); }
      for (const m of [...sim.people, ...sim.robots]) { expect(Math.abs(m.x)).toBeLessThanOrEqual(66); expect(Math.abs(m.z)).toBeLessThanOrEqual(50); }
    }
  });

  it('never lets anyone jump: each step is at most their walking speed', () => {
    const sim = replay(7, [2, 2]);
    while (!sim.done) {
      sim.step();
      for (const p of sim.people) if (!p.gone) expect(Math.hypot(p.x - p.px, p.z - p.pz)).toBeLessThanOrEqual(p.speed / 12 + 1e-6);
    }
  });

  it('only accepts character actions that are allowed right now', () => {
    const sim = runToEnd(new Sim(7));
    expect(sim.setAction('asha', 'retrain')).toBe(false);
    expect(sim.character('asha').action).toBeNull();
    expect(sim.setAction('asha', 'work')).toBe(true);
    expect(sim.setAction('victor', 'protest')).toBe(false);
  });

  it('lets people keep walking after the end without changing the result', () => {
    const sim = finish(2, 2);
    const scores = [...sim.scores];
    const events = sim.events.length;
    for (let i = 0; i < 400; i++) sim.step();
    expect(sim.scores).toEqual(scores);
    expect(sim.events).toHaveLength(events);
    expect(sim.year).toBe(END_YEAR);
  });
});

describe('scores', () => {
  it('spreads problems once a year', () => {
    const s: Scores = [50, 29, 50, 50, 50];
    expect(yearlyDrift(s)).toEqual([49, 29, 50, 49, 50]);
    expect(yearlyDrift([75, 50, 50, 50, 50])).toEqual([75, 50, 50, 50, 51]);
    expect(average([0, 100, 50, 50, 50])).toBe(50);
  });
});
