import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextGame, pollLineup } from '../src/lib/lineup.js';

const squad = (...positions) => positions.map((position, i) => ({ id: `p${i}`, position }));

test('players take their own position, first come first served, and the rest are extra', () => {
  const { filled, open, extra } = pollLineup(squad('RB', 'RB', 'RB', 'GK'));
  assert.equal(filled.length, 3);
  assert.equal(open.length, 13);
  assert.deepEqual(extra.map((p) => p.id), ['p2']);
});

test('you always get your own position', () => {
  const { filled, extra } = pollLineup(squad('CM', 'CM', 'CM'), 'p2');
  assert.ok(filled.some((s) => s.player.id === 'p2'));
  assert.deepEqual(extra.map((p) => p.id), ['p1']);
});

test('a full game leaves no open slots and two substitutes', () => {
  const { filled, open, extra } = pollLineup(squad(...Array(18).fill('ST')));
  assert.equal(filled.length, 16);
  assert.equal(open.length, 0);
  assert.equal(extra.length, 2);
});

test('opens on the next game, keeping one that is being played', () => {
  const game = (id, date, status = 'open') => ({ id, date, time: '19:00', status });
  const events = [game('later', '2027-01-09'), game('next', '2027-01-02'), game('old', '2026-12-20'), game('done', '2027-01-01', 'completed')];
  assert.equal(nextGame(events, new Date('2026-12-28T10:00')).id, 'next');
  assert.equal(nextGame(events, new Date('2027-01-02T20:30')).id, 'next');
  assert.equal(nextGame(events, new Date('2027-01-03T10:00')).id, 'later');
  assert.equal(nextGame(events, new Date('2027-02-01T10:00')).id, 'later');
  assert.equal(nextGame([]), null);
});
