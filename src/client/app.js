import { POSITIONS, MAX_PLAYERS, DEFAULT_RATING, SUB, groupOf, positionByCode } from '../lib/positions.js';
import { nextGame, pollLineup } from '../lib/lineup.js';
import { showScene } from './pitch.js';

const app = document.getElementById('app');
const nav = document.getElementById('nav');
const sheet = document.getElementById('sheet');
const ME_KEY = 'matchday.me'; // the old app name: renaming it would sign everyone out
// The app can live under a sub-path (e.g. /gameday on a Webflow site).
const API_BASE = `${import.meta.env.BASE_URL.replace(/\/$/, '')}/api`;
const wide = window.matchMedia('(min-width: 1000px)');

let me = null;
let players = [];
let events = [];
let playerFilter = 'ALL';
let changingAnswer = false;
let rating = null; // { eventId, index, scores } while you rate a game
let joining = null; // { step, firstName, lastName, age, position, query } while you sign up
let renders = 0;

// ---- utilities -------------------------------------------------------------

const esc = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error('No connection. Check your internet and try again.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Something went wrong');
  return data;
}

function storedMe() {
  try {
    return localStorage.getItem(ME_KEY);
  } catch {
    return me?.id ?? null;
  }
}

function setStoredMe(id) {
  try {
    if (id) localStorage.setItem(ME_KEY, id);
    else localStorage.removeItem(ME_KEY);
  } catch {
    /* private mode: identity just won't persist */
  }
}

let toastTimer;
function toast(message, bad = false) {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.className = `toast${bad ? ' bad' : ''}`;
  el.hidden = false;
  // A modal sheet sits above everything else, so the toast has to live inside it while one is open.
  (sheet.open ? sheet : document.body).append(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), bad ? 5000 : 2600);
}

/** Run an async action from a button, disabling it meanwhile and showing errors as toasts. */
async function act(button, fn) {
  if (button) button.disabled = true;
  try {
    await fn();
  } catch (err) {
    toast(err.message, true);
  } finally {
    if (button?.isConnected) button.disabled = false;
  }
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const ordinal = (n) => `${n}${{ one: 'st', two: 'nd', few: 'rd', other: 'th' }[new Intl.PluralRules('en', { type: 'ordinal' }).select(n)]}`;
const initials = (name) => {
  const parts = name.split(' ');
  return `${parts[0]?.[0] ?? ''}${parts.length > 1 ? parts.at(-1)[0] : ''}`.toUpperCase() || '?';
};
const firstName = (name) => name.split(' ')[0];
const when = (e) => new Date(`${e.date}T${e.time}`);
const fmtShort = (e) => when(e).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
const fmtDay = (e) => when(e).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const fmtWeekday = (e) => when(e).toLocaleDateString(undefined, { weekday: 'long' });
const fmtTime = (e) => when(e).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const place = (e) => `${esc(e.title)}${e.location ? ` at ${esc(e.location)}` : ''}`;
const positionName = (code) => {
  const name = positionByCode[code]?.name ?? code;
  return name[0] + name.slice(1).toLowerCase();
};
const TEAM = { a: 'Sky', b: 'Peach' };

const ICONS = {
  back: '<path d="M14.5 5.5 8 12l6.5 6.5"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
};
const icon = (name) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;

const ticks = (filled, total, mine = -1) =>
  `<div class="ticks" aria-hidden="true">${Array.from({ length: total }, (_, i) => `<span class="${i === mine ? 'mine' : i < filled ? 'on' : ''}"></span>`).join('')}</div>`;

/** Fill the page and move keyboard and screen reader focus to its heading. */
function show(html, { scene = null, className = '', focus = true } = {}) {
  app.className = className;
  app.innerHTML = html;
  app.querySelector('.pill-row [aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  showScene(scene);
  if (focus && renders > 1) {
    const heading = app.querySelector('h1');
    heading?.setAttribute('tabindex', '-1');
    heading?.focus({ preventScroll: true });
  }
}

function backBar(title, subtitle, href, action = '') {
  return `
    <div class="back-bar">
      <a class="round" href="${href}" aria-label="Back">${icon('back')}</a>
      <div class="titles"><h1>${title}</h1>${subtitle ? `<p>${subtitle}</p>` : ''}</div>
      ${action}
    </div>`;
}

// ---- sheets (dialogs) --------------------------------------------------------

function openSheet(html) {
  sheet.innerHTML = html;
  if (!sheet.open) sheet.showModal();
}
const closeSheet = () => sheet.open && sheet.close();

sheet.addEventListener('click', (e) => {
  if (e.target === sheet || e.target.closest('[data-close]')) closeSheet();
});
// The toast may be inside: give it back to the page before the sheet's contents go.
sheet.addEventListener('close', () => {
  document.body.append(document.getElementById('toast'));
  sheet.innerHTML = '';
});

function confirmSheet({ title, text, yes, danger = false, run }) {
  openSheet(`
    <h2>${title}</h2>
    <p>${text}</p>
    <div class="buttons">
      <button class="btn" data-close autofocus>Not yet</button>
      <button class="btn ${danger ? 'danger' : 'primary'}" id="confirm">${yes}</button>
    </div>`);
  sheet.querySelector('#confirm').addEventListener('click', (e) =>
    act(e.currentTarget, async () => {
      await run();
      closeSheet();
    }),
  );
}

// ---- tokens on the pitch -------------------------------------------------------

function pollTokens(event) {
  const { confirmed } = event.roster;
  const { filled, open } = pollLineup(confirmed, me.id);
  const iAmOut = !confirmed.some((p) => p.id === me.id);
  const mySpot = iAmOut ? open.find((s) => s.code === me.position) : null;
  return [
    ...filled.map(({ side, code, player }) =>
      player.id === me.id
        ? `<div class="token me" data-side="${side}" data-code="${code}"><span class="dot">You</span></div>`
        : `<div class="token" data-side="${side}" data-code="${code}" title="${esc(player.name)}"><span class="dot">${esc(initials(player.name))}</span></div>`,
    ),
    ...open.map((s) =>
      s === mySpot
        ? `<div class="token open yours" data-side="${s.side}" data-code="${s.code}"><span class="dot">${s.code}</span><span class="label">Your spot</span></div>`
        : `<div class="token open" data-side="${s.side}" data-code="${s.code}" title="${positionName(s.code)} is open"><span class="dot">${s.code}</span></div>`,
    ),
  ].join('');
}

function teamTokens(teams) {
  const half = (team, side, key) =>
    POSITIONS.map(({ code }) => {
      const p = team.find((t) => t.slot === code);
      return `
        <div class="token named team-${key}${p ? '' : ' open'}${p?.id === me.id ? ' me' : ''}" data-side="${side}" data-code="${code}"${p ? ` title="${esc(p.name)}, ${positionName(code)}"` : ''}>
          <span class="dot">${p ? p.rating : code}</span>
          <span class="label">${p ? (p.id === me.id ? 'You' : esc(firstName(p.name))) : 'Open'}</span>
        </div>`;
    }).join('');
  return half(teams.a, 'home', 'a') + half(teams.b, 'away', 'b');
}

// ---- game page -------------------------------------------------------------------

function gamePills(current) {
  const open = events.filter((e) => e.status !== 'completed');
  const played = events.filter((e) => e.status === 'completed').reverse();
  const toRate = played.filter((e) => iPlayed(e) && !e.ratedBy.includes(me.id)).slice(0, 2);
  return `
    <div class="pills">
      <div class="pill-row">
        ${open.map((e) => `<a class="pill" href="#/event/${e.id}"${e.id === current ? ' aria-current="page"' : ''}>${esc(fmtShort(e))}</a>`).join('')}
        ${toRate.map((e) => `<a class="pill todo" href="#/event/${e.id}/rate">Rate ${esc(fmtDay(e))}</a>`).join('')}
        ${played.length ? `<a class="pill" href="#/played"${current === 'played' ? ' aria-current="page"' : ''}>Played</a>` : ''}
      </div>
      <a class="round" href="#/new" aria-label="New game">${icon('plus')}</a>
    </div>`;
}

const iPlayed = (event) => Boolean(event.teams) && [...event.teams.a, ...event.teams.b].some((p) => p.id === me.id);

/** The panel where you answer. Every state keeps the same shape so the pitch doesn't jump. */
function answerPanel(event) {
  const { confirmed, waitlist } = event.roster;
  const mine = event.responses.find((r) => r.playerId === me.id);
  const spot = confirmed.findIndex((p) => p.id === me.id);
  const wait = waitlist.findIndex((p) => p.id === me.id);
  const full = confirmed.length >= MAX_PLAYERS;
  const organiser = event.createdBy === me.id;
  const canMake = organiser && !wide.matches && (event.teams || confirmed.length >= 2);
  const hasTeams = Boolean(event.teams);
  const whoButton = wide.matches ? '' : '<button class="link" data-do="who">See who</button>';
  const teamsButton = (cls) =>
    hasTeams && !wide.matches // wide screens already show the teams
      ? `<a class="btn ${cls}" href="#/event/${event.id}/teams">See teams</a>`
      : canMake
        ? `<button class="btn ${cls}" data-do="make">Make teams</button>`
        : '';

  if (mine && !changingAnswer && mine.status !== 'out') {
    const guestId = `guest:${me.id}`;
    const guestIn = confirmed.findIndex((p) => p.id === guestId);
    const guest = mine.status === 'plus1';
    const title = spot >= 0 ? 'You’re in' : `You’re ${ordinal(wait + 1)} on the waitlist`;
    const line =
      spot < 0
        ? 'You’ll move up if someone drops out'
        : !guest
          ? `Spot ${spot + 1} of ${MAX_PLAYERS}`
          : guestIn >= 0
            ? `Spots ${spot + 1} and ${guestIn + 1} of ${MAX_PLAYERS}, with your guest`
            : 'Your guest is on the waitlist';
    const main = teamsButton('primary');
    return `
      <section class="panel answer">
        <div class="status">
          <span class="badge${spot < 0 ? ' waiting' : ''}">${icon('check')}</span>
          <div><h2>${title}</h2><p>${line}</p></div>
          ${whoButton}
        </div>
        ${ticks(confirmed.length, MAX_PLAYERS, spot)}
        <div class="buttons">
          ${main}
          <button class="btn" data-do="guest">${guest ? 'Edit guest' : '+ Guest'}</button>
          <button class="btn" data-do="change">Change</button>
        </div>
      </section>`;
  }

  if (mine?.status === 'out' && !changingAnswer) {
    return `
      <section class="panel answer">
        <div class="status">
          <div><h2>You’re out this time</h2><p>${confirmed.length} of ${MAX_PLAYERS} are in</p></div>
          ${whoButton}
        </div>
        ${ticks(confirmed.length, MAX_PLAYERS)}
        <div class="buttons"><button class="btn primary" data-do="in">${full ? 'Join the waitlist' : 'Actually, I’m in'}</button>${teamsButton('')}</div>
      </section>`;
  }

  return `
    <section class="panel answer">
      <div class="count"><strong>${confirmed.length}</strong><h2>of ${MAX_PLAYERS} are in</h2>${whoButton}</div>
      ${ticks(confirmed.length, MAX_PLAYERS)}
      <div class="buttons">
        <button class="btn primary" data-do="in">${full && spot < 0 ? 'Join waitlist' : 'I’m in'}</button>
        <button class="btn" data-do="out">Can’t</button>
        <button class="btn" data-do="guest">+ Guest</button>
      </div>
      ${canMake || hasTeams ? teamsButton('') : ''}
    </section>`;
}

function balanceBar({ statsA, statsB }) {
  const key = (k, stats) => `<span class="key team-${k}">${TEAM[k]} <strong>${stats.average.toFixed(1)}</strong></span>`;
  return `
    <div class="balance">
      <div class="keys">${key('a', statsA)}${key('b', statsB)}</div>
      <div class="bar" aria-hidden="true"><span class="team-a" style="flex:${statsA.average || 1}"></span><span class="team-b" style="flex:${statsB.average || 1}"></span></div>
    </div>`;
}

function myTeamLine(teams) {
  const side = teams.a.some((p) => p.id === me.id) ? 'a' : 'b';
  const mine = teams[side].find((p) => p.id === me.id);
  if (!mine) return 'You’re not in these teams';
  return mine.slot === SUB ? `You’re a substitute for ${TEAM[side]}` : `You’re ${positionName(mine.slot).toLowerCase()} for ${TEAM[side]}`;
}

function teamsLine(teams) {
  const gap = Math.abs(teams.statsA.average - teams.statsB.average).toFixed(1);
  const subs = ['a', 'b'].flatMap((k) => teams[k].filter((p) => p.slot === SUB).map((p) => `${esc(firstName(p.name))} (${TEAM[k]})`));
  return `Average ratings are ${gap} apart. ${subs.length ? `Subs: ${subs.join(', ')}.` : 'No subs yet.'}`;
}

/** What the organiser, or anyone once the game is over, can do with the teams. */
function teamsActions(event) {
  const organiser = event.createdBy === me.id;
  if (event.status === 'completed') {
    const total = [...event.teams.a, ...event.teams.b].filter((p) => !p.guest).length;
    const rated = event.ratedBy.includes(me.id);
    return `
      <p>${event.ratedBy.length} of ${total} have rated this game.</p>
      ${iPlayed(event) ? `<a class="btn ${rated ? '' : 'primary'}" href="#/event/${event.id}/rate">${rated ? 'Change my ratings' : 'Rate the players'}</a>` : ''}`;
  }
  if (event.teams?.stale) {
    return organiser
      ? '<p class="notice">The squad has changed since these teams were made.</p><button class="btn primary" data-do="make">Update the teams</button>'
      : `<p class="notice">The squad has changed since these teams were made. ${esc(firstName(event.createdByName))} can update them.</p>`;
  }
  return organiser ? '<button class="btn primary" data-do="complete">We’ve played</button>' : '';
}

const rosterRow = (p, detail) => `
  <li><span class="who">${p.id === me.id ? '<strong>You</strong>' : esc(p.name)}${p.guest ? ' <small>guest</small>' : ''}</span><span class="detail">${detail}</span></li>`;

function whoLists({ roster, createdByName }) {
  const { confirmed, waitlist, out } = roster;
  const list = (title, people, detail) =>
    people.length ? `<h3>${title} <span>${people.length}</span></h3><ul class="roster">${people.map((p) => rosterRow(p, detail(p))).join('')}</ul>` : '';
  return `
    ${confirmed.length ? list('In', confirmed, (p) => positionName(p.position)) : '<p>Nobody has answered yet.</p>'}
    ${list('Waitlist', waitlist, (p) => positionName(p.position))}
    ${list('Can’t make it', out, () => '')}
    <p class="small">Organised by ${esc(createdByName)}</p>`;
}

function teamLists(teams) {
  return ['b', 'a']
    .map((k) => {
      const stats = k === 'a' ? teams.statsA : teams.statsB;
      return `
        <h3><span class="key team-${k}">${TEAM[k]} <strong>${stats.average.toFixed(1)}</strong></span></h3>
        <ul class="roster compact">${teams[k]
          .map((p) => `<li><abbr title="${p.slot === SUB ? 'Substitute' : positionName(p.slot)}">${p.slot}</abbr><span class="who">${p.id === me.id ? '<strong>You</strong>' : esc(p.name)}${p.guest ? ' <small>guest</small>' : ''}</span><span class="detail">${p.rating}</span></li>`)
          .join('')}</ul>`;
    })
    .join('');
}

const deleteButton = (event) =>
  event.createdBy === me.id && event.status !== 'completed' ? '<button class="link danger" data-do="delete">Delete this game</button>' : '';

async function gameView(id, page, focus) {
  const run = renders;
  let event;
  try {
    event = await api(`/events/${id}?me=${me.id}`);
  } catch (err) {
    return show(`<div class="message"><h1>${esc(err.message)}</h1><a class="btn primary" href="#/">Go to the next game</a></div>`);
  }
  if (run !== renders) return; // a newer page has started since
  if (wide.matches) gameWide(event, focus);
  else if (event.teams && (page === 'teams' || event.status === 'completed')) teamsPage(event, focus);
  else {
    show(
      `<div class="top">
        ${gamePills(event.id)}
        <div class="headline"><h1>${esc(fmtWeekday(event))}, ${esc(fmtTime(event))}</h1><p>${place(event)}</p></div>
      </div>
      <div class="field">${pollTokens(event)}</div>
      ${answerPanel(event)}`,
      { scene: 'dusk', className: 'game', focus },
    );
  }
  bindGame(event);
}

function teamsPage(event, focus) {
  const done = event.status === 'completed';
  show(
    `${backBar(done ? esc(event.title) : 'Teams', `${esc(fmtShort(event))}, ${esc(fmtTime(event))}`, done ? '#/played' : `#/event/${event.id}`)}
    <div class="field">${teamTokens(event.teams)}</div>
    <section class="panel">
      <div><h2>${myTeamLine(event.teams)}</h2><p>${teamsLine(event.teams)}</p></div>
      ${balanceBar(event.teams)}
      ${teamsActions(event)}
    </section>`,
    { scene: 'above', className: 'game', focus },
  );
}

function gameWide(event, focus) {
  const { teams, roster } = event;
  const done = event.status === 'completed';
  const organiser = event.createdBy === me.id;
  const actions = teams
    ? teamsActions(event)
    : organiser
      ? roster.confirmed.length >= 2
        ? '<button class="btn primary" data-do="make">Make teams</button>'
        : '<p>You can make teams once two people are in.</p>'
      : `<p>${esc(firstName(event.createdByName))} will make the teams.</p>`;
  show(
    `<div class="column">
      ${gamePills(event.id)}
      <div class="headline"><h1>${esc(fmtWeekday(event))},<br />${esc(fmtTime(event))}</h1><p>${esc(when(event).toLocaleDateString(undefined, { day: 'numeric', month: 'long' }))}<br />${place(event)}</p></div>
      ${done ? '' : answerPanel(event)}
      <section class="panel">
        <div><h2>${teams ? myTeamLine(teams) : 'Teams'}</h2>${teams ? `<p>${teamsLine(teams)}</p>` : ''}</div>
        ${actions}
      </section>
    </div>
    <div class="field">${teams ? teamTokens(teams) : pollTokens(event)}</div>
    <section class="panel side">${teams ? teamLists(teams) : ''}${teams && !teams.stale ? '' : whoLists(event)}${deleteButton(event)}</section>`,
    { scene: teams ? 'above' : 'dusk', className: 'game wide', focus },
  );
}

function bindGame(event) {
  const refresh = () => render({ focus: false });
  const answer = async (status, extra = {}) => {
    const updated = await api(`/events/${event.id}/poll`, { method: 'POST', body: { playerId: me.id, status, ...extra } });
    changingAnswer = false;
    const isIn = updated.roster.confirmed.some((p) => p.id === me.id);
    toast(status === 'out' ? 'Got it, you’re out' : isIn ? 'You’re in' : 'You’re on the waitlist');
    await refresh();
  };

  const actions = {
    in: (button) => act(button, () => answer('in')),
    out: (button) => act(button, () => answer('out')),
    change: () => {
      changingAnswer = true;
      refresh();
    },
    guest: () => guestSheet(event, answer),
    who: () => {
      openSheet(`<div class="sheet-head"><h2>Who’s in</h2><button class="round" data-close aria-label="Close" autofocus>${icon('close')}</button></div>${whoLists(event)}${deleteButton(event)}`);
      sheet.querySelector('[data-do="delete"]')?.addEventListener('click', actions.delete);
    },
    make: (button) =>
      act(button, async () => {
        await api(`/events/${event.id}/teams`, { method: 'POST', body: { playerId: me.id } });
        toast('Teams are ready');
        const target = `#/event/${event.id}/teams`;
        if (wide.matches || location.hash === target) await refresh();
        else location.hash = target;
      }),
    complete: () =>
      confirmSheet({
        title: 'Close the game and open ratings?',
        text: 'The poll and teams lock for everyone, and the players can rate each other. This can’t be undone.',
        yes: 'Close the game',
        run: async () => {
          await api(`/events/${event.id}/complete`, { method: 'POST', body: { playerId: me.id } });
          if (iPlayed(event)) location.hash = `#/event/${event.id}/rate`;
          else await refresh();
        },
      }),
    delete: () =>
      confirmSheet({
        title: 'Delete this game?',
        text: `${esc(fmtShort(event))} disappears for everyone, along with ${plural(event.responses.length, 'answer')}. This can’t be undone.`,
        yes: 'Delete it',
        danger: true,
        run: async () => {
          await api(`/events/${event.id}?me=${me.id}`, { method: 'DELETE' });
          toast('Game deleted');
          if (location.hash === '#/') await render();
          else location.hash = '#/';
        },
      }),
  };
  app.querySelectorAll('[data-do]').forEach((b) => b.addEventListener('click', () => actions[b.dataset.do](b)));
}

function guestSheet(event, answer) {
  const mine = event.responses.find((r) => r.playerId === me.id);
  const has = mine?.status === 'plus1';
  const { open } = pollLineup(event.roster.confirmed, me.id);
  const suggested = open.find((s) => s.code !== me.position)?.code ?? me.position;
  const selected = (has && mine.guestPosition) || suggested;
  openSheet(`
    <form id="guest-form">
      <div class="sheet-head"><h2>Who’s coming with you?</h2><button type="button" class="round" data-close aria-label="Close">${icon('close')}</button></div>
      <div class="input"><label for="guest-name">Guest’s name</label><input id="guest-name" maxlength="40" placeholder="First name is enough" autocomplete="off" value="${esc(has ? mine.guestName : '')}" /></div>
      <div class="input"><label for="guest-pos">Where they play</label>
        <select id="guest-pos">${POSITIONS.map((p) => `<option value="${p.code}"${selected === p.code ? ' selected' : ''}>${positionName(p.code)}${open.some((s) => s.code === p.code) ? ' (open)' : ''}</option>`).join('')}</select>
      </div>
      <div class="buttons">
        ${has ? '<button type="button" class="btn" id="guest-remove">Remove guest</button>' : ''}
        <button class="btn primary" type="submit">${has ? 'Save' : 'We’re both in'}</button>
      </div>
    </form>`);
  sheet.querySelector('#guest-form').addEventListener('submit', (e) => {
    e.preventDefault();
    act(e.submitter, async () => {
      await answer('plus1', { guestName: sheet.querySelector('#guest-name').value, guestPosition: sheet.querySelector('#guest-pos').value });
      closeSheet();
    });
  });
  sheet.querySelector('#guest-remove')?.addEventListener('click', (e) =>
    act(e.currentTarget, async () => {
      await answer('in');
      closeSheet();
    }),
  );
}

function emptyGamesView() {
  show(
    `<div class="top">${gamePills(null)}</div>
    <div class="message"><h1>No game planned yet</h1><p>Set a date and share the link. People answer with one tap.</p><a class="btn primary" href="#/new">Plan a game</a></div>`,
  );
}

function playedView() {
  const played = events.filter((e) => e.status === 'completed').reverse();
  show(
    `<div class="top">${gamePills('played')}<div class="headline"><h1>Played</h1><p>${plural(played.length, 'game')}</p></div></div>
    <section class="panel list">
      <ul class="rows">${played
        .map((e) => {
          const state = !iPlayed(e) ? 'Didn’t play' : e.ratedBy.includes(me.id) ? 'Rated' : 'Not rated yet';
          return `<li><a class="row" href="#/event/${e.id}"><span class="who">${esc(fmtShort(e))}<small>${place(e)}</small></span><span class="detail${state === 'Not rated yet' ? ' up' : ''}">${state}</span></a></li>`;
        })
        .join('')}</ul>
    </section>`,
    { className: 'narrow' },
  );
}

function newGameView() {
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const last = events.at(-1); // most games repeat, so start from the last one
  show(
    `${backBar('New game', '', '#/')}
    <form class="panel" id="create-form" novalidate>
      <div class="input"><label for="date">Date</label><input id="date" name="date" type="date" min="${today}" required /></div>
      <div class="input"><label for="time">Kick-off</label><input id="time" name="time" type="time" value="${esc(last?.time ?? '19:00')}" required /></div>
      <div class="input"><label for="location">Where</label><input id="location" name="location" placeholder="Riverside Astro, pitch 2" maxlength="80" value="${esc(last?.location)}" /></div>
      <div class="input"><label for="title">Name</label><input id="title" name="title" value="${esc(last?.title ?? 'Weekly 9-a-side')}" maxlength="60" /></div>
      <p class="error" id="form-error" role="alert" hidden></p>
      <button class="btn primary" type="submit">Create the game</button>
    </form>`,
    { className: 'narrow' },
  );
  const form = document.getElementById('create-form');
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    submitForm(form, async () => {
      const event = await api('/events', { method: 'POST', body: { ...Object.fromEntries(new FormData(form)), createdBy: me.id } });
      toast('Game created');
      location.hash = `#/event/${event.id}`;
    });
  });
}

/** Submit a form, showing what went wrong inside it. */
async function submitForm(form, fn) {
  const button = form.querySelector('[type=submit]');
  const error = form.querySelector('#form-error');
  error.hidden = true;
  button.disabled = true;
  try {
    await fn();
  } catch (err) {
    error.textContent = err.message;
    error.hidden = false;
  } finally {
    button.disabled = false;
  }
}

// ---- rating ------------------------------------------------------------------------

async function rateView(id) {
  const run = renders;
  let event;
  try {
    event = await api(`/events/${id}?me=${me.id}`);
  } catch (err) {
    return show(`<div class="message"><h1>${esc(err.message)}</h1><a class="btn primary" href="#/">Go to the next game</a></div>`);
  }
  if (run !== renders) return;
  if (event.status !== 'completed' || !iPlayed(event)) {
    return show(
      `<div class="message"><h1>${event.status === 'completed' ? 'Only players from this game can rate it' : 'Ratings open after the game'}</h1><a class="btn primary" href="#/event/${id}">See the game</a></div>`,
    );
  }
  const mySide = event.teams.a.some((p) => p.id === me.id) ? 'a' : 'b';
  // Your own team first: you saw the most of them.
  const list = [mySide, mySide === 'a' ? 'b' : 'a'].flatMap((side) => event.teams[side].filter((p) => !p.guest && p.id !== me.id).map((p) => ({ ...p, side })));
  if (!list.length) return show(`<div class="message"><h1>Nobody else to rate</h1><a class="btn primary" href="#/event/${id}">See the game</a></div>`);
  if (rating?.eventId !== id) rating = { eventId: id, index: 0, scores: { ...(event.myRatings ?? {}) } };

  show(
    `${backBar('Rate the game', esc(fmtShort(event)), `#/event/${id}`, '<button class="btn small" id="finish">Finish</button>')}
    <div class="rate" id="rate"></div>`,
    { className: 'narrow' },
  );
  const root = document.getElementById('rate');
  let moving = false;
  const go = (index) => {
    rating.index = Math.max(0, Math.min(list.length, index));
    draw();
  };
  document.getElementById('finish').addEventListener('click', () => go(list.length));

  function drawPlayer() {
    // Built once and then updated in place, so the button you tapped keeps its focus.
    if (!root.querySelector('.numbers')) {
      root.innerHTML = `
        <div class="progress"><div id="rate-ticks"></div><div class="ends"><span id="rate-step"></span><span id="rate-count"></span></div></div>
        <div class="who-card" aria-live="polite"><div class="ends"><span id="rate-pos"></span><span class="key" id="rate-team"></span></div><h2 id="rate-name"></h2></div>
        <div class="scores">
          <div class="ends"><span>Rough day</span><span>Player of the match</span></div>
          <div class="numbers" role="group" aria-label="Rating from 1 to 10">${Array.from({ length: 10 }, (_, i) => `<button type="button" data-score="${i + 1}">${i + 1}</button>`).join('')}</div>
        </div>
        <div class="buttons"><button type="button" class="btn" id="rate-prev">Previous</button><button type="button" class="btn" id="rate-skip">Didn’t see enough</button></div>`;
      root.querySelector('.numbers').addEventListener('click', (e) => {
        const button = e.target.closest('[data-score]');
        if (!button || moving) return;
        rating.scores[list[rating.index].id] = Number(button.dataset.score);
        draw();
        moving = true; // leave the choice on screen for a moment before moving on
        const from = rating.index;
        setTimeout(() => {
          moving = false;
          if (root.isConnected && rating?.index === from) go(from + 1);
        }, 280);
      });
      root.querySelector('#rate-prev').addEventListener('click', () => go(rating.index - 1));
      root.querySelector('#rate-skip').addEventListener('click', () => {
        delete rating.scores[list[rating.index].id];
        go(rating.index + 1);
      });
    }
    const player = list[rating.index];
    const set = (sel, text) => (root.querySelector(sel).textContent = text);
    root.querySelector('#rate-ticks').innerHTML = `<div class="ticks" aria-hidden="true">${list.map((p, i) => `<span class="${i === rating.index ? 'mine' : rating.scores[p.id] ? 'on' : ''}"></span>`).join('')}</div>`;
    set('#rate-step', `Player ${rating.index + 1} of ${list.length}`);
    set('#rate-count', `${list.filter((p) => rating.scores[p.id]).length} rated`);
    set('#rate-pos', player.slot === SUB ? 'Substitute' : positionName(player.slot));
    set('#rate-team', TEAM[player.side]);
    root.querySelector('#rate-team').className = `key team-${player.side}`;
    set('#rate-name', player.name);
    root.querySelector('#rate-prev').disabled = rating.index === 0;
    root.querySelectorAll('[data-score]').forEach((b) => b.setAttribute('aria-pressed', rating.scores[player.id] === Number(b.dataset.score)));
  }

  function drawEnd() {
    const count = list.filter((p) => rating.scores[p.id]).length;
    const left = list.length - count;
    root.innerHTML = `
      <section class="panel end">
        <h2 tabindex="-1">${count === list.length ? 'Thanks, that’s everyone' : count ? 'Ready to send?' : 'You haven’t rated anyone yet'}</h2>
        <p>${count ? `You rated ${count} of ${plural(list.length, 'player')}.` : 'Go back and tap a number for the players you saw.'}${count && left ? ' Anyone you skipped keeps the average from everyone else.' : ''}</p>
        ${count ? `<button type="button" class="btn primary" id="rate-send">${event.myRatings ? 'Update my ratings' : 'Send my ratings'}</button>` : ''}
        <button type="button" class="btn" id="rate-back">Go back</button>
      </section>`;
    root.querySelector('h2').focus({ preventScroll: true });
    root.querySelector('#rate-back').addEventListener('click', () => {
      const missed = list.findIndex((p) => !rating.scores[p.id]);
      go(missed >= 0 ? missed : list.length - 1);
    });
    root.querySelector('#rate-send')?.addEventListener('click', (e) =>
      act(e.currentTarget, async () => {
        const ratings = Object.fromEntries(list.filter((p) => rating.scores[p.id]).map((p) => [p.id, rating.scores[p.id]]));
        await api(`/events/${id}/ratings`, { method: 'POST', body: { raterId: me.id, ratings } });
        rating = null;
        toast('Thanks, your ratings are in');
        location.hash = '#/';
      }),
    );
  }

  function draw() {
    const end = rating.index >= list.length;
    document.getElementById('finish').hidden = end;
    if (end) drawEnd();
    else drawPlayer();
  }
  draw();
}

// ---- squad and me --------------------------------------------------------------------

const startRating = (p) => p.baseRating ?? DEFAULT_RATING;

function lastChange(p) {
  const history = p.history ?? [];
  if (!history.length) return null;
  return history.at(-1).rating - (history.at(-2)?.rating ?? startRating(p));
}

function changeLabel(p) {
  const change = lastChange(p);
  if (change === null) return p.games ? 'Not rated yet' : 'New';
  return change > 0 ? `Up ${change}` : change < 0 ? `Down ${-change}` : 'Same';
}

const FILTERS = { ALL: 'All', GK: 'Goal', DEF: 'Defence', MID: 'Midfield', FWD: 'Attack' };

function playersView({ focus = true } = {}) {
  const shown = playerFilter === 'ALL' ? players : players.filter((p) => groupOf(p.position) === playerFilter);
  show(
    `<div class="top">
      <div class="headline"><h1>Squad</h1><p>${plural(players.length, 'player')}, ranked by rating</p></div>
      <div class="pills"><div class="pill-row" role="group" aria-label="Filter by line">
        ${Object.entries(FILTERS).map(([k, label]) => `<button type="button" class="pill" data-filter="${k}" aria-pressed="${playerFilter === k}">${label}</button>`).join('')}
      </div></div>
    </div>
    <section class="panel list">
      ${
        shown.length
          ? `<ul class="rows">${shown
              .map(
                (p) => `<li class="row${p.id === me.id ? ' me' : ''}"><span class="who">${p.id === me.id ? 'You' : esc(p.name)}<small>${positionName(p.position)}</small></span><span class="detail${lastChange(p) > 0 ? ' up' : ''}">${changeLabel(p)}</span><span class="score">${p.rating}</span></li>`,
              )
              .join('')}</ul>`
          : '<p class="none">Nobody plays here yet.</p>'
      }
    </section>`,
    { className: 'narrow', focus },
  );
  app.querySelectorAll('[data-filter]').forEach((b) =>
    b.addEventListener('click', () => {
      playerFilter = b.dataset.filter;
      playersView({ focus: false });
      app.querySelector(`[data-filter="${playerFilter}"]`).focus({ preventScroll: true });
    }),
  );
}

/** One column per game, with a mark at the rating you had after it. */
function formChart(p) {
  const STEPS = 14;
  const points = [
    { label: 'Start', rating: startRating(p) },
    ...p.history.map((h) => ({ label: new Date(`${h.date}T12:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }), rating: h.rating, match: h.matchScore })),
  ].slice(-4);
  const all = points.map((q) => q.rating);
  const span = Math.max(STEPS - 1, Math.max(...all) - Math.min(...all) + 4);
  const low = Math.round((Math.min(...all) + Math.max(...all)) / 2 - span / 2);
  return `<ol class="form" style="--columns:${points.length}">${points
    .map((q, i) => {
      const mark = Math.max(0, Math.min(STEPS - 1, Math.round(((q.rating - low) / span) * (STEPS - 1))));
      return `<li><strong>${q.rating}</strong><span class="track" aria-hidden="true">${Array.from({ length: STEPS }, (_, k) => `<i class="${STEPS - 1 - k === mark ? (i === points.length - 1 ? 'mine' : 'on') : ''}"></i>`).join('')}</span><span>${esc(q.label)}</span><small>${q.match == null ? '&nbsp;' : `rated ${(q.match / 10).toFixed(1)}`}</small></li>`;
    })
    .join('')}</ol>`;
}

function meView() {
  const change = lastChange(me);
  show(
    `<div class="hero">
      <div class="big"><span aria-label="Your rating is ${me.rating}">${me.rating}</span>${change === null ? '' : `<em class="${change > 0 ? 'up' : ''}">${changeLabel(me)}${change ? ' last game' : ' as before'}</em>`}</div>
      <div class="headline"><h1>${esc(me.name)}</h1><p>${positionName(me.position)}, ${plural(me.games, 'game')} played</p></div>
    </div>
    <div class="foot">
      <section class="panel">
        <h2>Your form</h2>
        ${me.history.length ? formChart(me) : `<p>Everyone starts at ${startRating(me)}. Your form shows here after your first rated game.</p>`}
        <p>Teammates rate you out of 10 after each game. Your score moves about a third of the way toward that.</p>
      </section>
      <div class="buttons"><a class="btn light" href="#/me/edit">Edit profile</a><button class="btn solid" id="switch">Not you?</button></div>
    </div>`,
    { className: 'narrow' },
  );
  document.getElementById('switch').addEventListener('click', () => {
    setStoredMe(null);
    me = null;
    joining = null;
    render();
  });
}

const nameFields = (p) => `
  <div class="input"><label for="first">First name</label><input id="first" name="firstName" autocomplete="given-name" maxlength="30" value="${esc(p.firstName)}" required /></div>
  <div class="input"><label for="last">Last name</label><input id="last" name="lastName" autocomplete="family-name" maxlength="30" value="${esc(p.lastName)}" required /></div>
  <div class="input"><label for="age">Age <small>Hidden from the squad</small></label><input id="age" name="age" type="number" min="8" max="90" inputmode="numeric" value="${esc(p.age)}" required /></div>`;

function editView() {
  show(
    `${backBar('Edit profile', '', '#/me')}
    <form class="panel" id="edit-form" novalidate>
      ${nameFields(me)}
      <div class="input"><label for="position">Where you play</label><select id="position" name="position">${POSITIONS.map((p) => `<option value="${p.code}"${p.code === me.position ? ' selected' : ''}>${positionName(p.code)}</option>`).join('')}</select></div>
      <p class="error" id="form-error" role="alert" hidden></p>
      <button class="btn primary" type="submit">Save changes</button>
    </form>`,
    { className: 'narrow' },
  );
  const form = document.getElementById('edit-form');
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    submitForm(form, async () => {
      const fields = Object.fromEntries(new FormData(form));
      await api(`/players/${me.id}`, { method: 'PUT', body: { ...fields, age: Number(fields.age) } });
      toast('Profile saved');
      location.hash = '#/me';
    });
  });
}

// ---- joining ---------------------------------------------------------------------------

function signIn(id) {
  setStoredMe(id);
  joining = null;
  // Someone who opened a link to a game should land on that game.
  if (location.hash.startsWith('#/event/') || location.hash === '#/' || !location.hash) render();
  else location.hash = '#/';
}

function joinView() {
  joining ??= { step: players.length ? 'who' : 'name', query: '', firstName: '', lastName: '', age: '', position: null };
  ({ who: joinWho, name: joinName, position: joinPosition })[joining.step]();
}

function joinStep(step) {
  joining.step = step;
  joinView();
}

function joinWho() {
  show(
    `<div class="top">
      <div class="headline"><h1>Who’s playing?</h1><p>Find your name if you’re already in the squad.</p></div>
      <div class="input"><label for="query">Your name</label><input id="query" type="search" autocomplete="off" value="${esc(joining.query)}" /></div>
    </div>
    <ul class="people" id="people"></ul>
    <button class="btn primary large" id="new">I’m new here</button>`,
    { className: 'narrow join' },
  );
  const people = document.getElementById('people');
  const draw = () => {
    const q = joining.query.trim().toLowerCase();
    const found = players.filter((p) => p.name.toLowerCase().includes(q)).sort((p, r) => p.name.localeCompare(r.name));
    people.innerHTML = found.length
      ? found.map((p) => `<li><button type="button" data-id="${p.id}"><span class="dot">${esc(initials(p.name))}</span><span class="who">${esc(p.name)}</span><span class="detail">${positionName(p.position)}</span></button></li>`).join('')
      : '<li class="none">Nobody by that name yet.</li>';
  };
  draw();
  document.getElementById('query').addEventListener('input', (e) => {
    joining.query = e.target.value;
    draw();
  });
  people.addEventListener('click', (e) => {
    const button = e.target.closest('[data-id]');
    if (button) signIn(button.dataset.id);
  });
  document.getElementById('new').addEventListener('click', () => joinStep('name'));
}

function joinName() {
  show(
    `${players.length ? `<div class="back-bar"><button class="round" id="back" aria-label="Back">${icon('back')}</button><div class="titles"><h1>What’s your name?</h1><p>Step 1 of 2</p></div></div>` : '<div class="headline"><h1>What’s your name?</h1><p>You’re the first one here.</p></div>'}
    <form class="panel" id="name-form" novalidate>
      ${nameFields(joining)}
      <p class="error" id="form-error" role="alert" hidden></p>
      <button class="btn primary" type="submit">Next</button>
      <button class="btn" type="button" id="thats-me" hidden>That’s me, sign me in</button>
    </form>`,
    { className: 'narrow' },
  );
  const form = document.getElementById('name-form');
  let warned = null;
  document.getElementById('back')?.addEventListener('click', () => joinStep('who'));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    submitForm(form, async () => {
      const fields = Object.fromEntries([...new FormData(form)].map(([k, v]) => [k, v.trim().replace(/\s+/g, ' ')]));
      Object.assign(joining, fields);
      if (!fields.firstName) throw new Error('Add your first name');
      if (!fields.lastName) throw new Error('Add your last name');
      const age = Number(fields.age);
      if (!fields.age || !Number.isInteger(age) || age < 8 || age > 90) throw new Error('Age must be a whole number between 8 and 90');
      const name = `${fields.firstName} ${fields.lastName}`;
      const twin = players.find((p) => p.name.toLowerCase() === name.toLowerCase());
      const thatsMe = document.getElementById('thats-me');
      thatsMe.hidden = !twin;
      if (twin && warned !== name) {
        warned = name;
        thatsMe.onclick = () => signIn(twin.id);
        throw new Error(`${twin.name} is already in the squad. If that’s someone else, tap Next again.`);
      }
      joinStep('position');
    });
  });
}

function joinPosition() {
  show(
    `<div class="back-bar"><button class="round" id="back" aria-label="Back">${icon('back')}</button><div class="titles"><h1>Where do you play?</h1><p>Step 2 of 2</p></div></div>
    <div class="field" role="group" aria-label="Positions">
      ${POSITIONS.map((p) => `<button type="button" class="token pick named" data-side="full" data-code="${p.code}" aria-pressed="${p.code === joining.position}"><span class="dot">${p.code}</span><span class="label">${positionName(p.code)}</span></button>`).join('')}
    </div>
    <form class="panel" id="position-form">
      <div><h2 id="picked"></h2><p>Teams are built around this. You can change it any time.</p></div>
      <p class="error" id="form-error" role="alert" hidden></p>
      <button class="btn primary" type="submit">Join the squad</button>
    </form>`,
    { scene: 'above', className: 'game' },
  );
  const form = document.getElementById('position-form');
  const draw = () => {
    app.querySelectorAll('.pick').forEach((b) => b.setAttribute('aria-pressed', b.dataset.code === joining.position));
    document.getElementById('picked').textContent = joining.position ? positionName(joining.position) : 'Tap your position';
    form.querySelector('[type=submit]').disabled = !joining.position;
  };
  draw();
  app.querySelectorAll('.pick').forEach((b) =>
    b.addEventListener('click', () => {
      joining.position = b.dataset.code;
      draw();
    }),
  );
  document.getElementById('back').addEventListener('click', () => joinStep('name'));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    submitForm(form, async () => {
      const { firstName: first, lastName, age, position } = joining;
      const player = await api('/players', { method: 'POST', body: { firstName: first, lastName, age: Number(age), position } });
      toast(`Welcome, ${player.firstName}`);
      signIn(player.id);
    });
  });
}

// ---- router ----------------------------------------------------------------------------

async function render({ focus = true } = {}) {
  const run = ++renders;
  const route = location.hash.replace(/^#/, '') || '/';
  const id = storedMe();
  try {
    const [allPlayers, allEvents] = await Promise.all([api(`/players${id ? `?me=${id}` : ''}`), id ? api(`/events?me=${id}`) : []]);
    if (run !== renders) return; // a newer page has started since
    players = allPlayers;
    events = allEvents;
  } catch (err) {
    if (run !== renders) return;
    show(`<div class="message"><h1>Can’t load Gameday</h1><p>${esc(err.message)}</p><button class="btn primary" id="retry">Try again</button></div>`);
    document.getElementById('retry').addEventListener('click', () => render());
    return;
  }
  me = players.find((p) => p.id === id) ?? null;
  nav.hidden = !me;
  const section = route.startsWith('/players') ? 'players' : route.startsWith('/me') ? 'me' : 'games';
  nav.querySelectorAll('[data-nav]').forEach((a) => (a.dataset.nav === section ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));

  if (!me) return joinView();
  const [, eventId, page] = route.match(/^\/event\/([\w-]+)(?:\/(\w+))?$/) ?? [];
  if (eventId && page === 'rate') return rateView(eventId);
  if (eventId) return gameView(eventId, page ?? 'game', focus);
  if (section === 'players') return playersView({ focus });
  if (route === '/me/edit') return editView();
  if (section === 'me') return meView();
  if (route === '/new') return newGameView();
  if (route === '/played') return playedView();
  const next = nextGame(events);
  return next ? gameView(next.id, 'game', focus) : emptyGamesView();
}

window.addEventListener('hashchange', () => {
  changingAnswer = false;
  closeSheet();
  render();
  window.scrollTo(0, 0);
});
wide.addEventListener('change', () => me && render({ focus: false }));
render();
