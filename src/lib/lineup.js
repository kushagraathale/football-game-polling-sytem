import { MAX_PLAYERS, POSITIONS, groupOf } from './positions.js';

/**
 * Where to draw the people who are in before teams exist. Both halves of the pitch have one
 * slot per position; everyone goes in their own position while there is room. `me` is placed
 * first so you always see yourself.
 *
 * Returns the filled slots, the open ones, and `extra`: people whose position is taken twice over.
 * Once the game is full, extras fill the gaps, because every slot is going to be used.
 */
export function pollLineup(confirmed, me) {
  const slots = ['home', 'away'].flatMap((side) => POSITIONS.map((p) => ({ side, code: p.code, player: null })));
  const queue = [...confirmed].sort((p, q) => (q.id === me) - (p.id === me));
  const free = (test) => slots.find((s) => !s.player && test(s));

  let extra = [];
  for (const player of queue) {
    const slot = free((s) => s.code === player.position);
    if (slot) slot.player = player;
    else extra.push(player);
  }
  if (confirmed.length >= MAX_PLAYERS) {
    extra = extra.filter((player) => {
      const slot = free((s) => groupOf(s.code) === groupOf(player.position)) ?? free(() => true);
      if (slot) slot.player = player;
      return !slot;
    });
  }
  return { filled: slots.filter((s) => s.player), open: slots.filter((s) => !s.player), extra };
}

/** The game to open on: the next one that hasn't finished, or else the latest one still waiting to be closed. */
export function nextGame(events, now = new Date()) {
  const open = events
    .filter((e) => e.status !== 'completed')
    .sort((e, f) => `${e.date} ${e.time}`.localeCompare(`${f.date} ${f.time}`));
  const threeHours = 3 * 60 * 60 * 1000;
  return open.find((e) => new Date(`${e.date}T${e.time}`).getTime() + threeHours > now.getTime()) ?? open.at(-1) ?? null;
}
