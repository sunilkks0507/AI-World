# AI World

A 3D simulated city that shows how people, robots and AI might live together after AGI arrives, for better or worse. The viewer makes the big decisions and watches the city react.

You guide the fictional city of Meridian through the 20 years after AGI: 200 residents, up to 120 robots, six main characters and eight big decisions. It ends as a utopia, a dystopia or an uneasy middle. A run takes about 20 minutes, or about five on Fast.

It is a story, not a forecast. The pressure on jobs is based on published research. The city, the scores and the characters are invented.

## Play it

You need [Node.js](https://nodejs.org) 22.18 or newer.

```sh
npm install
npm run dev
```

Then open the address it prints. Drag to look around, scroll or pinch to zoom, and click anyone to see how their life is going.

| Command | What it does |
| --- | --- |
| `npm test` | Runs the tests |
| `npm run build` | Builds the site into `dist/` |
| `npm run build:single` | Builds the whole game as one HTML file in `dist-single/` |
| `npm run server` | Starts the optional character server |

## How the story works

- Decisions come in years 1, 3, 5, 8, 10, 13, 16 and 19. Each has three options, and every option costs something.
- Five scores (trust, equality, freedom, safety and wellbeing) start at 50. Low scores drag others down every year.
- **Utopia** needs an average of 65 with no score below 50. **Dystopia** is an average of 35 or less, or any score at 10 or less.
- A city in serious trouble faces a general strike in year 12. Signing the new agreement is the one hard way back from the worst start, and it only works if every later decision keeps the promise.
- At the end you can go back to any decision and compare your cities.

## Give the characters a real AI voice

Without any setup, the six main characters use written lines. To let an AI model speak for them:

1. Copy `.env.example` to `.env`.
2. Run `ant auth login`, or set `ANTHROPIC_API_KEY` in `.env` ([ant CLI](https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart)).
3. Set `VITE_CHARACTER_SERVER=http://localhost:8787` in `.env`.
4. Run `npm run server` in one terminal and `npm run dev` in another.

This costs money. One run makes at most 72 calls: six characters before each decision and two after it, for up to nine decisions. The server stops at `DAILY_CALL_LIMIT` calls a day (200 by default) and the game goes back to written lines. The count is kept in memory, so restarting the server resets it; set a spending limit in the Claude Console too.

The key stays on the server. Never put it in a `VITE_` variable, because those are visible to everyone who opens the game.

## How it fits together

- `src/sim` is the city itself: people, robots, jobs, moods and scores. It has no graphics, and the same seed and choices always give the same city.
- `src/view` draws that city with three.js. All models are built in code, so there are no asset files or licences to manage.
- The city is made to run on a basic computer without a graphics card. `src/view/paint.ts` draws everything with one light shader, buildings are merged into a single shape, and shadows are drawn once and reused. If a computer still can't keep up, the picture gets a little softer instead of slower. The browser does need WebGL, which current browsers on ordinary laptops and PCs normally have.
- `src/ui` holds the panels, decisions and ending.
- `src/characters` holds the written lines and asks the server for live ones.
- `server` holds the AI key and the daily limit. It builds each prompt from checked facts, and characters can only pick actions the simulation allows.
