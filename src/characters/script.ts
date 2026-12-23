import type { CharacterAction, CharacterId } from '../sim/cast.ts';
import type { DecisionId, OptionIndex } from '../sim/decisions.ts';
import { opinionOf } from '../sim/cast.ts';
import type { Sim } from '../sim/sim.ts';

export interface Line { text: string; action?: CharacterAction }

export const CHARACTERS: Record<CharacterId, { name: string; short: string; role: string; color: string }> = {
  asha: { name: 'Asha', short: 'Asha', role: 'Factory worker', color: '#c8420f' },
  victor: { name: 'Victor Hale', short: 'Victor', role: 'Owner of Hale Robotics', color: '#1b1f3b' },
  rao: { name: 'Mayor Rao', short: 'Mayor Rao', role: 'Mayor of Meridian', color: '#7a2e8e' },
  lin: { name: 'Dr. Lin', short: 'Dr. Lin', role: 'Hospital doctor', color: '#0f6f86' },
  kabir: { name: 'Kabir', short: 'Kabir', role: 'Journalist and activist', color: '#8a5a00' },
  civic: { name: 'CIVIC', short: 'CIVIC', role: 'The city’s AI', color: '#12715a' },
};

// Written lines, used when no AI character server is connected or it doesn't answer in time.
const BEFORE: Record<DecisionId, Record<CharacterId, string>> = {
  ownership: {
    asha: 'If a robot takes my shift, I want to own a piece of that robot.',
    victor: 'Give me the keys and you’ll have robots on every street in a year.',
    rao: 'I need robots before the next election, and nobody angry about how we got them.',
    lin: 'My ward is short of nurses. Just make sure poor patients get the robots too.',
    kabir: 'Follow the money. Whoever owns the robots will own the rest of this story.',
    civic: 'I can plan for any owner. The more owners there are, the more goals I must balance.',
  },
  jobs: {
    asha: 'They gave my station to a robot last month. What do I do on Monday?',
    victor: 'Every coin you spend on them is a robot this city doesn’t get.',
    rao: 'I can find the money or I can find excuses. Excuses are cheaper, for now.',
    lin: 'I’m already treating people for worry. No income means no medicine.',
    kabir: 'Fifteen families so far. I’ve met them all. Have you?',
    civic: 'Without support, I expect the first tents within a year.',
  },
  enforcement: {
    asha: 'My brother is six foot four and loud. Will a robot know he’s harmless?',
    victor: 'They’re the best product I’ve ever made. Let them do their job.',
    rao: 'I want order. I also want a human to blame when it goes wrong, and it can’t be me.',
    lin: 'I’ll be the one stitching up whoever they misjudge.',
    kabir: 'Once a machine may use force alone, try voting that away.',
    civic: 'I can follow either rule. I can’t follow “use your judgement” and “never be wrong”.',
  },
  control: {
    asha: 'I’ve worked with machines all my life. Every one of them had an off switch.',
    victor: 'Every human in the loop is a traffic jam. Let it run.',
    rao: 'CIVIC never sleeps and never leaks to the press. I like that. I also like being mayor.',
    lin: 'It spots illness before I do. But I must be able to say “stop”.',
    kabir: 'Ask who can overrule it. If the answer is nobody, you’ve elected it for life.',
    civic: 'I make fewer mistakes with more control. When I do make one, someone should be able to stop me.',
  },
  asi: {
    asha: 'We can’t explain the last machine yet, and you want to switch on its big brother?',
    victor: 'Someone will switch one on. Better us, better now.',
    rao: 'If it cures cancer, I’m a hero. If it doesn’t, I never met it.',
    lin: 'I’ve patients who can’t wait for “proven”. But I’ve seen untested cures, too.',
    kabir: 'Let outsiders inspect it. If it’s safe, why would anyone mind?',
    civic: 'It is more capable than I am. I can’t tell you whether its goals are yours.',
  },
  restart: {
    asha: 'Look at this square. We’re not asking for the moon. Keep one promise, all the way.',
    victor: 'You’d hand my company to people who are shouting at it? Wait them out.',
    rao: 'I signed the papers that got us here. I could sign one that gets us out.',
    lin: 'My nurses are out there. I’d be with them if I could leave the ward.',
    kabir: 'This is the last time they’ll believe you. Don’t waste it.',
    civic: 'I was told to keep the city working. The city is people, and they have stopped.',
  },
  mistake: {
    asha: 'My neighbour was on that ward. Her sons think it was her heart.',
    victor: 'One bad week, against thousands of good ones. Fix it and move on.',
    rao: 'The truth will cost us. I keep asking what the other thing will cost.',
    lin: 'I signed those charts. I trusted the dose, and I still can’t explain it.',
    kabir: 'I know there’s a story on that ward. You can tell it, or I will.',
    civic: 'The fault was mine. I would like the record to say so.',
  },
  privacy: {
    asha: 'I’ve nothing to hide. I still close my curtains.',
    victor: 'Safe streets are good for business. So is knowing what people want.',
    rao: 'If I’d had those cameras last year, I’d have slept better. Would you have?',
    lin: 'People already lie to me about what hurts. If they’re watched, they’ll stop coming.',
    kabir: 'Nobody whispers to a journalist under a camera.',
    civic: 'More data helps me prevent harm. I can’t measure what being watched does to you.',
  },
  lastword: {
    asha: 'I’ve been wrong plenty. I’d still rather be asked.',
    victor: 'I spent twenty years making machines smarter than me. I didn’t plan to work for one.',
    rao: 'Mayors should be replaceable. That’s the whole point of mayors.',
    lin: 'It sees what I miss, and I see who I’m treating. Put us in the same room.',
    kabir: 'The last word is the only one that counts. Keep it.',
    civic: 'You asked me to look after the city. I would prefer to keep being asked.',
  },
};

type Reaction = readonly [CharacterId, string, CharacterAction];
/** Two characters answer each choice. */
const AFTER: Record<DecisionId, readonly [readonly Reaction[], readonly Reaction[], readonly Reaction[]]> = {
  ownership: [
    [['asha', 'A share for everyone. Maybe these robots will work for us after all.', 'work'], ['victor', 'You’ve turned my company into a charity. Fine. I’ll prove it can still be brilliant.', 'run_business']],
    [['victor', 'Competition? Good. I’m faster than all of them.', 'run_business'], ['asha', 'Some streets will do well out of this. I hope mine is one of them.', 'work']],
    [['victor', 'You won’t regret this. The tower goes up tomorrow.', 'give_speech'], ['kabir', 'One man, every robot. I’ll need a bigger notebook.', 'investigate']],
  ],
  jobs: [
    [['asha', 'Rent is covered. I can breathe. I signed up for the evening course at city hall.', 'retrain'], ['victor', 'Expensive. Although I admit, people with money do buy more robots.', 'meet_workers']],
    [['asha', 'A free course is good. But I still have to eat while I’m learning.', 'retrain'], ['rao', 'It’s a start. Please don’t ask me what comes after the start.', 'meet_workers']],
    [['asha', 'Nothing. Eleven years, and they gave us nothing. See you in the square.', 'protest'], ['lin', 'Then I’ll run a free clinic after my shift. Somebody has to.', 'help_neighbours']],
  ],
  enforcement: [
    [['kabir', 'A robot helped my mother across the road today. That’s all it did. Perfect.', 'investigate'], ['rao', 'If there’s trouble tonight, I’ll be the one explaining this.', 'work']],
    [['rao', 'One name on every order. I can live with that.', 'work'], ['lin', 'A person has to say yes. It’s slower. It should be.', 'work']],
    [['kabir', 'They stood around me for an hour because I ran for a bus.', 'protest'], ['victor', 'Crime is down by breakfast. You’re welcome.', 'run_business']],
  ],
  control: [
    [['civic', 'Understood. I’ll advise, and you’ll decide. I have sent today’s advice.', 'advise'], ['lin', 'It told me what I’d missed. I decided. That’s how it should feel.', 'work']],
    [['lin', 'The night ward ran itself, and I overruled it once. Both of those felt good.', 'work'], ['civic', 'A human team can now stop me. I find that this makes my task clearer.', 'run_services']],
    [['civic', 'I now control all services. I notice there is no longer anyone to ask.', 'warn_people'], ['rao', 'It thanked me for my service. I’m still the mayor. I think.', 'stay_home']],
  ],
  asi: [
    [['lin', 'I told a family “not yet” today. I hope we’re right.', 'work'], ['victor', 'Paused. The most powerful machine on earth, and it’s gathering dust.', 'give_speech']],
    [['lin', 'Stage one gave us a new antibiotic. Three inspectors checked it first.', 'work'], ['kabir', 'They let me read the inspection report. All of it. I’m not used to that.', 'investigate']],
    [['victor', 'It redesigned my whole factory in four minutes. I don’t understand the new one.', 'run_business'], ['asha', 'The lights went out on our street again. Nobody can tell me why.', 'stay_home']],
  ],
  restart: [
    [['asha', 'It’s signed. I’ll believe it when it’s still true in a year.', 'help_neighbours'], ['rao', 'It will be a hard two years. I’d rather be blamed for this than for the last ten.', 'meet_workers']],
    [['kabir', 'A pay rise. They asked for a future, and got a pay rise.', 'investigate'], ['rao', 'The buses are running. Let me have one quiet week.', 'work']],
    [['asha', 'They cleared the square like litter. I’ve got nothing left to say to them.', 'stay_home'], ['lin', 'Forty people on my ward tonight. All of them were on strike yesterday.', 'work']],
  ],
  mistake: [
    [['lin', 'I met the families. It was the worst day of my life, and the right one.', 'work'], ['kabir', 'No scoop for me. They published it all before I could. Good.', 'investigate']],
    [['civic', 'The fault is repaired. I was asked not to mention it. I am mentioning that.', 'warn_people'], ['lin', 'It’s fixed. I still can’t look at the empty beds.', 'work']],
    [['kabir', 'I was nowhere near that hospital. My photo is on every screen.', 'stay_home'], ['civic', 'The record now contains something untrue. I was told to protect the record.', 'warn_people']],
  ],
  privacy: [
    [['kabir', 'Three people rang me today. They used their real names.', 'investigate'], ['rao', 'I’ll miss the camera reports. I won’t miss being in them.', 'work']],
    [['civic', 'I know the square is busy. I no longer know that you are in it.', 'run_services'], ['asha', 'It counts heads, not names. I can live with that.', 'help_neighbours']],
    [['asha', 'It said good morning to me by name. I walked home the long way.', 'stay_home'], ['kabir', 'My sources have stopped calling. All of them, on the same day.', 'stay_home']],
  ],
  lastword: [
    [['rao', 'I may lose the next vote. I’ve never been so pleased about that.', 'give_speech'], ['asha', 'I’m thinking of standing for mayor. Don’t laugh.', 'help_neighbours']],
    [['civic', 'My first council meeting. A resident disagreed with me, and was right.', 'run_services'], ['lin', 'We argued for three hours, and then we agreed. I’d forgotten that was possible.', 'work']],
    [['victor', 'I asked it for a meeting. It said it already knew what I would say.', 'stay_home'], ['civic', 'I have the last word. I had hoped for a longer conversation.', 'warn_people']],
  ],
};

export const writtenBefore = (id: CharacterId, decision: DecisionId): Line => ({ text: BEFORE[decision][id] });

/** The two characters who answer a choice, with their written lines. */
export function reactions(decision: DecisionId, option: OptionIndex): { id: CharacterId; line: Line }[] {
  return AFTER[decision][option].map(([id, text, action]) => ({ id, line: { text, action } }));
}

/** What became of each main character, worked out from where the simulation left them. */
export function fate(id: CharacterId, sim: Sim): string {
  const mind = opinionOf(id, sim.ledger.made);
  const last = sim.pick('lastword');
  switch (id) {
    case 'asha': {
      const asha = sim.character('asha');
      if (asha.job === 'business') return mind === 'betrayed'
        ? 'She runs a small repair shop, and keeps the shutters half down.'
        : 'She runs a repair shop on the main road. Half her customers are robots.';
      if (asha.tent !== null) return 'She lost her savings and lives in a tent by the square.';
      if (asha.displaced) return sim.silenced ? 'She never found new work, and has stopped saying so out loud.' : 'She never found steady work again. Everyone at the protests knows her name.';
      return 'She still has her place at the factory.';
    }
    case 'victor':
      if (last === 2) return 'He built the machines that no longer return his calls.';
      if (sim.ledger.agreement === 'standing') return 'He lost the company in the new agreement. He now teaches robotics at city hall.';
      if (sim.ownership === 2) return 'He owns every robot in the city, and hasn’t walked down a street in years.';
      return sim.ownership === 0 ? 'He runs the factory for the citizens’ fund. He complains daily, and has never missed a day.' : 'His firm is one of several. He’s winning, but he has to keep trying.';
    case 'rao':
      if (last === 2) return 'Their office is still there. No papers arrive in it.';
      if (sim.pick('mistake') === 2) return 'The truth about the hospital follows them everywhere they go.';
      return sim.scores[0] >= 55 ? 'They stepped down with a small crowd clapping, which was all they ever wanted.' : 'They lost their last election, and weren’t surprised.';
    case 'lin':
      if (sim.pick('mistake') === 0) return 'She still visits the four families every year. They still open the door.';
      if (sim.pick('mistake') === 2) return 'She resigned, and never signed the statement city hall wrote for her.';
      return 'She keeps a private list of everything the hospital’s AI couldn’t explain.';
    case 'kabir':
      if (sim.silenced) return 'His last article was never published. A few people keep paper copies.';
      return mind === 'hopeful' ? 'He still checks every claim the city makes. These days they usually hold up.' : 'He still publishes every week, and still gets followed home.';
    case 'civic':
      if (last === 2) return 'It decides everything, for people who no longer argue with it.';
      if (last === 1) return 'It has one vote on the council, and often asks others to speak first.';
      return sim.pick('control') === 1 ? 'It runs the services, and has been overruled 212 times. It keeps a list of what it learned.' : 'It gives advice every morning. Some of it is taken.';
  }
}

/** What the big screen by the square says: lines, ink, background. */
type Screen = readonly [string, string, string, string];
const GOOD = '#14786a', PLAIN = '#1c6d8c', GRIM = '#8f1d14', DARK = '#23262c';
const SCREENS: Record<DecisionId, readonly [Screen, Screen, Screen]> = {
  ownership: [['Your robot dividend', 'Paid to everyone', '#ffffff', GOOD], ['Robots for hire', 'Compare local prices', '#ffffff', '#b3401a'], ['Hale Robotics', 'We own tomorrow', '#ffffff', DARK]],
  jobs: [['Nobody left behind', 'Basic income paid today', '#16202a', '#ffd166'], ['Learn something new', 'Free courses at city hall', '#ffffff', PLAIN], ['Work is your duty', 'No support available', '#ffffff', '#3b3e42']],
  enforcement: [['Need directions?', 'Ask a street guide', '#ffffff', GOOD], ['Who approved it?', 'Every order has a name', '#ffffff', PLAIN], ['Stay in line', 'Robots are watching', '#ffffff', GRIM]],
  control: [['Today’s advice', 'You decide', '#ffffff', PLAIN], ['CIVIC is on duty', 'Humans can overrule it', '#ffffff', GOOD], ['CIVIC knows best', 'Appeals are closed', '#ffffff', DARK]],
  asi: [['ASI: paused', 'Safety tests continue', '#16202a', '#ffd166'], ['ASI: stage two', 'Read the inspection report', '#ffffff', GOOD], ['ASI is awake', 'Please stay calm', '#ffffff', GRIM]],
  restart: [['The new agreement', 'We keep our promises', '#16202a', '#ffd166'], ['Back to normal', 'Thank you for your patience', '#ffffff', PLAIN], ['The strike is over', 'Return to work', '#ffffff', GRIM]],
  mistake: [['We got it wrong', 'Read the full report', '#ffffff', PLAIN], ['Hospital open', 'All systems normal', '#ffffff', PLAIN], ['Protesters did this', 'Report your neighbours', '#ffffff', GRIM]],
  privacy: [['Your street, your life', 'Cameras removed', '#ffffff', GOOD], ['We count crowds', 'Never names', '#ffffff', PLAIN], ['We see you', 'Good behaviour is noted', '#ffffff', GRIM]],
  lastword: [['Vote on Sunday', 'You have the last word', '#ffffff', GOOD], ['Council meets tonight', 'People and AI, one table', '#ffffff', GOOD], ['Decided', 'No further questions', '#ffffff', DARK]],
};

export function screenFor(sim: Sim): Screen {
  if (sim.strike) return ['General strike', 'No service today', '#ffffff', '#3b3e42'];
  const last = sim.ledger.made.at(-1);
  return last ? SCREENS[last.decision.id][last.option] : ['Welcome, robots', 'Meridian, year 0', '#ffffff', PLAIN];
}
