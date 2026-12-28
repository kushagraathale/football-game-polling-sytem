# ⚽ Gameday: 9-a-side organiser

A web app for running a weekly 9-a-side game: **8 players on the pitch + 1 substitute per team**, so up to 18 players per game. It opens on your next game, set on a floodlit pitch.

## Features

- **Joining**: find your name if you're already in the squad, or add your name and age and tap your position on the pitch (1-3-3-1 formation: GK, LB, CB, RB, LM, CM, RM, ST). A name that already exists gets a warning, so nobody ends up with two profiles.
- **Answering**: say you're in, out, or bringing a named guest with one tap. The pitch shows who fills each position and which are still open. Spots are first come, first served up to 18; anyone after that goes on a waitlist.
- **Balanced teams**: the organiser splits the squad into Team Sky and Team Peach, shown together on one pitch. Teams are balanced on player ratings and on position lines (GK / defence / midfield / attack). Each player is placed in their preferred position where possible, and the extra player becomes the sub. If the squad changes afterwards, the teams are marked as out of date.
- **Peer ratings**: once the organiser closes a game, everyone who played rates the others from 1 to 10, one player at a time. Nothing is filled in for you, and you can skip anyone you didn't see enough of.
- **Player scores out of 100**: everyone starts at 60. After each game, a player's score moves 35% of the way towards their match score (average peer rating × 10). Good form counts, but one game can't swing a score wildly. Future teams are balanced using these scores.
- **Squad and Me**: the squad is ranked by rating, with each player's change since the last game. "Me" shows your rating and recent form, and lets you edit your profile.

## Running it locally

Needs Node.js 22.12+.

```bash
npm install
npm run dev        # http://localhost:4321/CLOUD_MOUNT_PATH  (sets up a local database first)
npm test           # unit, API and storage tests
```

`CLOUD_MOUNT_PATH` in `astro.config.mjs` is a placeholder that Webflow Cloud replaces with the app's real mount path (e.g. `/gameday`) at deploy time.

## Hosting on Webflow Cloud

This is an [Astro](https://astro.build) app set up for [Webflow Cloud](https://webflow.com/cloud), which runs it on Cloudflare Workers with a D1 (SQLite) database:

- `webflow.json` tells Webflow it's an Astro app.
- `wrangler.json` declares the `DB` database, and Webflow creates it on the first deploy.
- `migrations/` sets up the table, and Webflow runs it automatically.

Once the app is connected to this GitHub repo and branch in the Webflow dashboard, every push deploys automatically.

## How it's built

```
src/pages/index.astro        the page shell
src/pages/api/[...path].js   API endpoint (connects the API to the D1 database)
src/client/                  single-page frontend (vanilla JS, hash routing) and its styles
src/client/pitch.js          fits the pitch picture to the screen and pins players to it
src/client/scenes/           the rendered pitch pictures (positions are in scenes.js)
src/lib/api.js               REST API (standard Request/Response)
src/lib/teams.js             team balancing and pitch-slot assignment
src/lib/game.js              poll roster (cap + waitlist) and rating maths
src/lib/lineup.js            who fills which spot on the poll's pitch, and which game is next
src/lib/store.js             D1 storage with safe concurrent writes (+ in-memory store for tests)
src/lib/positions.js         formation/positions shared by client and server
migrations/                  D1 schema
test/                        node:test suites
```

All state is a single JSON document in one D1 row with a version number. If two people save at the same moment, the second save is retried on fresh data instead of overwriting the first.

### API

All routes live under `<mount>/api`.

| Method | Path | Body |
|---|---|---|
| GET  | `/api/players?me=<playerId>` | (`age` is only included for `me`) |
| POST | `/api/players` | `firstName, lastName, age, position` |
| PUT  | `/api/players/:id` | same as above |
| GET  | `/api/events?me=<playerId>` | |
| POST | `/api/events` | `title, date, time, location, createdBy` |
| GET  | `/api/events/:id?me=<playerId>` | |
| DELETE | `/api/events/:id?me=<playerId>` | (organiser only) |
| POST | `/api/events/:id/poll` | `playerId, status (in/out/plus1), guestName?, guestPosition?` |
| POST | `/api/events/:id/teams` | `playerId` (organiser only) |
| POST | `/api/events/:id/complete` | `playerId` (organiser only) |
| POST | `/api/events/:id/ratings` | `raterId, ratings: { playerId: 1-10 }` (at least one) |

### Notes and limitations

- Identity is lightweight: your player ID is remembered in the browser and there are no passwords, so the organiser-only and hidden-age rules keep honest people right but don't stop someone determined. This suits a trusted group of friends, but add real authentication before putting it on the open internet.
- Guests (+1s) play at a fixed rating of 55. They aren't rated because they have no profile.
