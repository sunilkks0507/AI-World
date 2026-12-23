import type { Sim } from '../sim/sim.ts';
import type { Spot } from '../view/stage.ts';

export interface Stop { spot: Spot; title: string; text: string }

/** The closing tour: five places, described from where the simulation left them. */
export function tourStops(sim: Sim): Stop[] {
  const s = sim.stats;
  const [, equality, freedom, , wellbeing] = sim.scores;
  const owner = sim.ownership ?? 0;
  const control = sim.pick('control') ?? 0;
  const last = sim.pick('lastword') ?? 0;
  const out = s.newWork + s.displaced;
  return [
    {
      spot: [40, -16, 62], title: 'The factory',
      text: [`Everyone owns the robots now, and ${s.robots} of them work across the city.`, `${s.robots} robots work across the city, for a dozen competing companies.`, `One company owns all ${s.robots} robots. Its tower is the tallest thing in Meridian.`][owner]!,
    },
    {
      spot: [-20, 4, 56], title: 'Homes and shops',
      text: s.left > 20 ? `${s.left} people have left. The ones who stayed keep their shutters down.`
        : s.newWork > 30 ? `${s.newWork} people who lost jobs now run something of their own, and the pavements are busy.`
          : equality < 40 ? `${out} people lost their jobs. Some streets never recovered.` : `${out} people lost their old jobs. Most of them found a way through.`,
    },
    {
      spot: [22, 24, 44], title: 'The square',
      text: freedom < 22 ? 'Nobody meets here any more. It’s safer to go straight home.'
        : s.protesting > 10 ? `${s.protesting} people are protesting today. At least they still can.`
          : freedom > 65 ? 'People argue here every evening, loudly and without fear.' : 'People still meet here, though some look around before they speak.',
    },
    {
      spot: [-78, 6, 62], title: 'The hospital and the park',
      text: sim.pick('mistake') === 0 ? 'Four white stones stand outside the hospital. Everyone knows whose they are.'
        : sim.pick('mistake') === 2 ? 'There is no sign at the hospital of what happened here. People have stopped asking.'
          : wellbeing > 60 ? 'The ward is quiet and the park is full.' : 'The ward is busy, and few people talk about the year of the mistake.',
    },
    {
      spot: last === 2 || control === 2 ? [98, -18, 66] : [46, 30, 50], title: last === 2 || control === 2 ? 'The data centre' : 'City hall',
      text: ['People have the last word. CIVIC sends its advice every morning.', 'People and AI share one table here, and neither can decide alone.', 'Every decision is made here now. No one needs to be asked.'][last]!,
    },
  ];
}
