/* =========================================================
   PLAYOFF MODE — bracket, Cup odds, this week's games.
   Switch off with PLAYOFFS: false in config.js.
   ========================================================= */
(() => {
const { esc, fmt1, avatarUrl } = window.UI;
const S = window.Sleeper;
const SD = 25;                       // typical week-to-week swing of one team's score
const FIRST_WEEK = 15;

const CUP = `
<svg class="po-cup" viewBox="0 0 200 250" role="img" aria-label="The Cup">
  <defs>
    <linearGradient id="poG" x1="0" x2="1"><stop offset="0" stop-color="#a86f12"/><stop offset=".28" stop-color="#ffe9a3"/><stop offset=".5" stop-color="#e8b84a"/><stop offset=".78" stop-color="#fff3c4"/><stop offset="1" stop-color="#9a6410"/></linearGradient>
    <linearGradient id="poB" x1="0" x2="1"><stop offset="0" stop-color="#8f1e19"/><stop offset=".5" stop-color="#d8443b"/><stop offset="1" stop-color="#7d1813"/></linearGradient>
  </defs>
  <path d="M46 44C6 40 8 108 62 112M154 44c40-4 38 64-16 68" fill="none" stroke="url(#poG)" stroke-width="12" stroke-linecap="round"/>
  <path d="M38 26h124c0 62-8 112-62 124C46 138 38 88 38 26Z" fill="url(#poG)"/>
  <ellipse cx="100" cy="26" rx="62" ry="11" fill="#7a4a0c"/><ellipse cx="100" cy="24" rx="62" ry="11" fill="none" stroke="#fff3c4" stroke-width="3"/>
  <g transform="rotate(-24 100 82)"><ellipse cx="100" cy="82" rx="35" ry="21" fill="#7a3c1b"/><path d="M68 74q4 8 0 16M132 74q-4 8 0 16" stroke="#f5e9c9" stroke-width="4" fill="none"/><path d="M84 82h32M90 77v10M97 77v10M104 77v10M111 77v10" stroke="#f5e9c9" stroke-width="3" stroke-linecap="round"/></g>
  <path d="M90 148h20l5 34H85Z" fill="url(#poG)"/><rect x="66" y="180" width="68" height="13" rx="4" fill="url(#poG)"/>
  <path d="M56 193h88l9 46H47Z" fill="url(#poB)"/><rect x="70" y="204" width="60" height="23" rx="3" fill="url(#poG)"/>
  <text x="100" y="221" text-anchor="middle" font-family="'Alfa Slab One',Georgia,serif" font-size="15" fill="#5b2c07">1 CUP</text>
</svg>`;

const STADIUM = (() => {
  const bank = (x, flip) => `<g transform="translate(${x} 0)${flip ? ' scale(-1 1)' : ''}">
    <path d="M22 96 12 420M58 96l10 324M16 250l48 60M64 250l-48 60" stroke="#0a1424" stroke-width="7"/>
    <rect x="-14" y="34" width="108" height="66" rx="5" fill="#0a1424"/>
    ${[0, 1, 2].map(r => [0, 1, 2, 3].map(c => `<circle cx="${4 + c * 24}" cy="${47 + r * 20}" r="7.5" fill="#fffbe6"/>`).join('')).join('')}</g>`;
  let crowd = '', seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const colors = ['#c8352e', '#f5e9c9', '#e8b84a', '#3d6596', '#24405f', '#24405f'];
  for (let i = 0; i < 420; i++) {
    const y = 296 + rnd() * 88;
    crowd += `<circle cx="${(rnd() * 1440).toFixed(0)}" cy="${y.toFixed(0)}" r="3.4" fill="${colors[Math.floor(rnd() * 6)]}" opacity="${(0.35 + rnd() * 0.5).toFixed(2)}"/>`;
  }
  return `<svg class="po-stadium" viewBox="0 0 1440 620" preserveAspectRatio="xMidYMin slice" aria-hidden="true">
    <defs>
      <linearGradient id="poSky" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#050b16"/><stop offset=".6" stop-color="#16345c"/><stop offset="1" stop-color="#2a5486"/></linearGradient>
      <linearGradient id="poTurf" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#2f7a43"/><stop offset="1" stop-color="#0d2f1d"/></linearGradient>
      <radialGradient id="poGlow"><stop offset="0" stop-color="#fff8d6" stop-opacity=".85"/><stop offset=".25" stop-color="#ffeeb0" stop-opacity=".3"/><stop offset="1" stop-color="#ffeeb0" stop-opacity="0"/></radialGradient>
      <linearGradient id="poBeam" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#fff8d6" stop-opacity=".34"/><stop offset="1" stop-color="#fff8d6" stop-opacity="0"/></linearGradient>
    </defs>
    <rect width="1440" height="620" fill="url(#poSky)"/>
    <path d="M0 290Q720 236 1440 290V404H0Z" fill="#0f2340"/>${crowd}
    <path d="M0 392H1440V620H0Z" fill="url(#poTurf)"/>
    ${[-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5].map(i => `<path d="M${720 + i * 118} 392 ${720 + i * 250} 620" stroke="#f5e9c9" stroke-opacity=".4" stroke-width="3"/>`).join('')}
    <g class="po-beams"><path d="M150 70 60 620H760Z" fill="url(#poBeam)"/><path d="M1290 70 1380 620H680Z" fill="url(#poBeam)"/></g>
    ${bank(110)}${bank(1330, true)}
    <circle cx="150" cy="68" r="250" fill="url(#poGlow)"/><circle cx="1290" cy="68" r="250" fill="url(#poGlow)"/>
  </svg>`;
})();

// Each drawing gets its own gradient ids, so two on one page don't share them
let drawn = 0;
const art = (svg) => { const n = ++drawn; return svg.replace(/(id="|url\(#)(po[A-Z]\w*)/g, `$1$2${n}`); };

const snow = () => Array.from({ length: 34 }, (_, i) =>
  `<i style="left:${(i * 37) % 100}%;--d:${7 + (i * 13) % 9}s;--w:-${(i * 29) % 16}s;--s:${2 + (i * 7) % 4}px;--x:${((i * 17) % 60) - 30}px"></i>`).join('');

/* ---------- data ---------- */
let cache;
function load() {
  return cache ||= (async () => {
    const [state, league, users, rosters, bracket] = await Promise.all([
      S.getState(), S.getLeague(), S.getUsers(), S.getRosters(), S.getWinnersBracket(),
    ]);
    const teams = S.buildTeamMap(users, rosters);
    const order = [...teams.values()].sort((a, b) => b.wins - a.wins || b.fpts - a.fpts);
    order.forEach((t, i) => { t.seed = i + 1; t.ppg = t.fpts / Math.max(1, t.wins + t.losses + t.ties); });
    const first = league.settings?.playoff_week_start || FIRST_WEEK;
    const week = Math.max(first, Number(state.week) || first);
    const weeks = {};
    await Promise.all([0, 1, 2].map(async i => {
      if (first + i <= week) weeks[first + i] = await S.getMatchups(first + i).catch(() => []);
    }));
    const json = (u) => fetch(`${u}?v=${Date.now()}`, { cache: 'no-cache' }).then(r => (r.ok ? r.json() : null)).catch(() => null);
    const [proj, live, db] = await Promise.all([json('assets/data/start-sit.json'), json('assets/data/live-games.json'), S.getSleeperPlayers().catch(() => null)]);
    return { state, league, teams, order, bracket, first, week, weeks, proj, live, players: db?.players || {} };
  })();
}

const key = (n, pos) => `${String(n || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z\s]/g, '').replace(/\s+/g, ' ').trim().replace(/ (jr|sr|ii|iii|iv|v)$/, '')}|${pos}`;

/* Site projection, same as Start/Sit: Sleeper + Footballers + nflverse already blended (p);
   otherwise Sleeper 45 / nflverse 20, dropping nflverse when the player's role has changed. */
function blended(r) {
  if (!r) return null;
  if (r.p != null) return r.p;
  const s = r.s, n = r.n;
  if (s == null) return n ?? null;
  if (n == null || (Math.abs(s - n) >= 5 && Math.abs(s - n) >= 0.4 * s)) return s;
  return (s * 0.45 + n * 0.2) / 0.65;
}

const GAME_MS = 190 * 60 * 1000;

/* One team's week: score now, where it's heading, who's left, empty spots */
function outlook(d, rosterId, week) {
  const raw = d.weeks[week]?.find(m => m.roster_id === rosterId);
  const team = d.teams.get(rosterId);
  if (!raw?.starters?.length) return { points: raw?.points || 0, heading: team.ppg, left: 9, empty: 0, stars: [] };
  let heading = 0, left = 0, empty = 0, playing = 0, live = 0;
  const stars = [];
  raw.starters.forEach((id, i) => {
    const pts = raw.starters_points?.[i] || 0;
    if (!id || id === '0') { empty++; heading += team.ppg / 9; return; }   // assume he'll fill it
    const p = d.players[id] || {};
    const nfl = p.team || id;
    const game = d.live?.week === week ? d.live.teams?.[{ LA: 'LAR', JAC: 'JAX' }[nfl] || nfl]?.[week] : null;
    const pos = p.pos || p.position;
    const proj = blended(d.proj?.weeks?.[week]?.players?.[key(p.full_name || p.name, pos)]) ?? (pos === 'DEF' || pos === 'K' ? 7 : 0);
    // Share of his game still to play, from the kickoff time (a game runs about 3h10m).
    // No kickoff found but points on the board = treat as finished.
    const kick = game?.kickoff ? Date.parse(game.kickoff) : null;
    const rest = kick != null ? Math.min(1, Math.max(0, 1 - (Date.now() - kick) / GAME_MS)) : (pts !== 0 ? 0 : 1);
    if (pts > 0) stars.push({ name: p.full_name || p.name || id, pts });
    if (rest >= 1) { left++; heading += proj; }
    else { heading += pts + proj * rest; playing += rest; if (rest > 0) live++; }
  });
  stars.sort((a, b) => b.pts - a.pts);
  return { points: raw.points || 0, heading, left, empty, playing, live, stars };
}

const weekOf = (d, g) => d.first + g.r - 1;
const cdf = (x) => { const t = 1 / (1 + 0.2316419 * Math.abs(x)); const q = 0.3989423 * Math.exp(-x * x / 2) * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return x > 0 ? 1 - q : q; };

function chance(d, a, b, week) {
  const A = outlook(d, a, week), B = outlook(d, b, week);
  const share = (A.left + A.empty + (A.playing || 0) + B.left + B.empty + (B.playing || 0)) / 18;
  const sd = Math.max(1, SD * Math.SQRT2 * Math.sqrt(share));
  return { A, B, p: cdf((A.heading - B.heading) / sd) };
}

/* Chance of winning it all: plays the rest of the bracket 20,000 times */
function cupOdds(d) {
  const games = d.bracket.filter(g => g.r === 1 || g.p === 1 || (g.r === 2 && !g.p)).sort((a, b) => a.r - b.r);
  const now = {};
  games.forEach(g => { if (!g.w && g.t1 && g.t2 && weekOf(d, g) === d.week) now[g.m] = chance(d, g.t1, g.t2, d.week).p; });
  let z; const normal = () => { if (z != null) { const v = z; z = null; return v; } const u = Math.sqrt(-2 * Math.log(1 - Math.random())), t = 2 * Math.PI * Math.random(); z = u * Math.sin(t); return u * Math.cos(t); };
  const wins = {}, N = 20000;
  for (let i = 0; i < N; i++) {
    const w = {};
    for (const g of games) {
      const a = g.t1 || w[g.t1_from?.w], b = g.t2 || w[g.t2_from?.w];
      if (g.w) { w[g.m] = g.w; continue; }
      const p = now[g.m];
      w[g.m] = p != null ? (Math.random() < p ? a : b)
        : (d.teams.get(a).ppg + SD * normal() > d.teams.get(b).ppg + SD * normal() ? a : b);
    }
    const champ = w[games.find(g => g.p === 1).m];
    wins[champ] = (wins[champ] || 0) + 1;
  }
  return new Map(Object.entries(wins).map(([id, n]) => [Number(id), n / N]));
}

/* ---------- pieces ---------- */
const initials = (name) => {
  const words = name.replace(/[^\p{L}\p{N} ]/gu, '').split(' ').filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[1][0] : (words[0] || '?').slice(0, 2)).toUpperCase();
};
const crest = (t, cls = '') => `<span class="po-crest ${cls}" data-i="${esc(initials(t.team_name))}">${t.avatar ? `<img src="${esc(avatarUrl(t))}" alt="" onerror="this.remove()">` : ''}</span>`;

function side(d, g, n) {
  const id = g[`t${n}`], from = g[`t${n}_from`];
  if (!id) {
    const src = d.bracket.find(x => x.m === from?.w);
    const names = src && [src.t1, src.t2].filter(Boolean).map(i => d.teams.get(i).seed);
    return `<div class="po-team po-tbd"><span class="po-crest" data-i="?"></span><span class="po-name">${names?.length === 2 ? `Winner of ${Math.min(...names)} vs ${Math.max(...names)}` : 'To be decided'}</span></div>`;
  }
  const t = d.teams.get(id), wk = weekOf(d, g);
  const played = wk <= d.week && g.t1 && g.t2;
  const o = played ? outlook(d, id, wk) : null;
  const state = g.w ? (g.w === id ? 'po-won' : 'po-lost') : '';
  const bye = g.r === 2 && !from;
  return `<div class="po-team ${state}">${crest(t)}
    <span class="po-name"><b>${t.seed}</b> ${esc(t.team_name)}<small>${bye && d.week < wk ? 'First-round bye' : `${t.wins}-${t.losses}`}</small></span>
    ${o ? `<span class="po-pts">${fmt1(o.points)}</span>` : ''}</div>`;
}

function game(d, g, cls = '') {
  const wk = weekOf(d, g), live = !g.w && wk === d.week && g.t1 && g.t2;
  const swap = g.t1 && g.t2 && d.teams.get(g.t1).seed > d.teams.get(g.t2).seed;
  return `<div class="po-game ${cls} ${live ? 'po-live' : ''}">${side(d, g, swap ? 2 : 1)}${side(d, g, swap ? 1 : 2)}</div>`;
}

function bracketHtml(d) {
  const final = d.bracket.find(g => g.p === 1);
  const semis = d.bracket.filter(g => g.r === 2 && !g.p).sort((a, b) => d.teams.get(a.t1)?.seed - d.teams.get(b.t1)?.seed);
  const opener = (s) => d.bracket.find(g => g.m === (s.t2_from?.w ?? s.t1_from?.w)) || d.bracket.find(g => g.r === 1 && [g.t1, g.t2].includes(s.t2));
  const champ = final.w && d.teams.get(final.w);
  return `
  <section class="po-hero">
    ${art(STADIUM)}<div class="po-snow" aria-hidden="true">${snow()}</div>
    <div class="po-inner">
      <h1>${champ ? `${esc(champ.team_name)} wins the Cup!` : 'The road to the Cup'}</h1>
      <div class="po-bracket">
        ${semis.map((s, i) => `<div class="po-half po-half${i + 1}">
          <div class="po-round"><h3 class="${d.week === d.first ? 'on' : ''}">Wild card <span>Week ${d.first}</span></h3>${game(d, opener(s), 'po-wc')}</div>
          <div class="po-round"><h3 class="${d.week === d.first + 1 ? 'on' : ''}">Semifinal <span>Week ${d.first + 1}</span></h3>${game(d, s, 'po-semi')}</div>
        </div>`).join('')}
        <div class="po-final">${art(CUP)}<h3 class="${d.week === d.first + 2 ? 'on' : ''}">Championship <span>Week ${d.first + 2}</span></h3>${game(d, final, 'po-champ')}</div>
      </div>
    </div>
  </section>`;
}

function scoreboard(d) {
  const bracketIds = new Set();
  const rounds = d.bracket.filter(g => weekOf(d, g) === d.week && g.t1 && g.t2 && (!g.p || g.p === 1));
  const cards = rounds.map(raw => {
    // better seed on the left
    const g = d.teams.get(raw.t1).seed < d.teams.get(raw.t2).seed ? raw : { ...raw, t1: raw.t2, t2: raw.t1 };
    bracketIds.add(g.t1); bracketIds.add(g.t2);
    const { A, B, p } = chance(d, g.t1, g.t2, d.week);
    const a = d.teams.get(g.t1), b = d.teams.get(g.t2), pa = Math.round(Math.max(.01, Math.min(.99, g.w ? (g.w === g.t1 ? 1 : 0) : p)) * 100);
    const col = (t, o) => `<div class="po-col">${crest(t, 'big')}<h3>${esc(t.team_name)}</h3>
      <div class="po-big">${fmt1(o.points)}</div>
      <p>On pace for <b>${o.heading.toFixed(0)}</b>${o.empty ? ' with a full lineup' : ''}<br>${o.left + o.empty} of 9 still to play${o.live ? ` · ${o.live} playing now` : ''}</p>
      ${o.stars[0] ? `<p class="po-star">${esc(o.stars[0].name)} ${fmt1(o.stars[0].pts)}</p>` : ''}
      ${o.empty ? `<p class="po-warn">${o.empty} empty lineup spot${o.empty > 1 ? 's' : ''}!</p>` : ''}</div>`;
    return `<article class="po-card">
      <h4>${a.seed} vs ${b.seed}: ${g.r === 1 ? 'lose and go home' : g.p === 1 ? 'for the Cup' : 'winner plays for the Cup'}</h4>
      <div class="po-vs">${col(a, A)}<span>vs</span>${col(b, B)}</div>
      <div class="po-prob" role="img" aria-label="${esc(a.team_name)} ${pa}%, ${esc(b.team_name)} ${100 - pa}%"><i style="width:${pa}%">${pa}%</i><i style="width:${100 - pa}%">${100 - pa}%</i></div>
    </article>`;
  }).join('');

  const groups = {};
  (d.weeks[d.week] || []).forEach(m => { if (m.matchup_id && !bracketIds.has(m.roster_id)) (groups[m.matchup_id] ??= []).push(m); });
  const rest = Object.values(groups).filter(g => g.length === 2).map(([x, y]) =>
    `<li><span>${esc(d.teams.get(x.roster_id).team_name)}</span><b>${fmt1(x.points)}</b><b>${fmt1(y.points)}</b><span>${esc(d.teams.get(y.roster_id).team_name)}</span></li>`).join('');
  const title = ['Wild card week', 'Semifinal week', 'Championship week'][d.week - d.first] || 'Playoffs';
  return `<section class="po-week"><div class="wrap"><h2>${title}</h2><div class="po-cards">${cards}</div>
    ${rest ? `<div class="po-rest"><h3>Playing for pride</h3><ul>${rest}</ul></div>` : ''}</div></section>`;
}

function oddsHtml(d) {
  const odds = cupOdds(d);
  const rows = d.order.filter(t => odds.get(t.roster_id) > 0).sort((a, b) => odds.get(b.roster_id) - odds.get(a.roster_id));
  const max = odds.get(rows[0].roster_id);
  return `<section class="po-odds"><div class="wrap"><h2>Who lifts the Cup?</h2>
    <ul>${rows.map(t => { const o = odds.get(t.roster_id); return `<li>${crest(t)}<span>${esc(t.team_name)}</span><div><i style="width:${Math.max(2, o / max * 100)}%"></i></div><b>${o < .01 ? '<1' : Math.round(o * 100)}%</b></li>`; }).join('')}</ul>
    <p>The rest of the bracket played out 20,000 times, using each team's season scoring average and this week's live scores.</p></div></section>`;
}

async function renderHub(el) {
  el.innerHTML = window.UI.loading('Warming up the stadium lights…');
  try {
    const d = await load();
    const over = d.bracket.find(g => g.p === 1).w;
    el.innerHTML = bracketHtml(d) + (over ? '' : scoreboard(d) + oddsHtml(d));
  } catch (e) { el.innerHTML = window.UI.errBox(`Couldn't load the bracket: ${esc(e.message)}`); }
}

/* Where each team stands in the bracket, for the standings page */
async function bracketStatus() {
  const d = await load();
  const out = new Map();
  const last = d.bracket.filter(g => !g.p || g.p === 1);
  d.order.forEach(t => {
    const id = t.roster_id;
    const mine = last.filter(g => g.t1 === id || g.t2 === id);
    const lost = mine.find(g => g.w && g.w !== id), final = d.bracket.find(g => g.p === 1);
    if (!mine.length) out.set(id, ['out', 'Missed playoffs']);
    else if (final.w === id) out.set(id, ['champ', 'Champion']);
    else if (lost) out.set(id, ['out', lost.p === 1 ? 'Runner-up' : `Out in Week ${weekOf(d, lost)}`]);
    else if (mine.every(g => g.r > d.week - d.first + 1)) out.set(id, ['bye', 'Bye: in the semis']);
    else out.set(id, ['alive', 'Still alive']);
  });
  return { status: out, order: d.order, cut: 6 };
}

async function renderCupHero(el) {
  const d = await load().catch(() => null);
  if (!d) return;
  const final = d.bracket.find(g => g.p === 1), gone = new Set(d.bracket.filter(g => g.w && g.l && (!g.p || g.p === 1)).map(g => g.l));
  const alive = d.order.slice(0, 6).filter(t => !gone.has(t.roster_id));
  const champ = final.w && d.teams.get(final.w);
  el.innerHTML = `<section class="po-hero po-cuphero">${art(STADIUM)}<div class="po-snow" aria-hidden="true">${snow()}</div>
    <div class="po-inner">${art(CUP)}<div><h1>${champ ? `${esc(champ.team_name)} owns the Cup` : 'Whose name goes on next?'}</h1>
    ${champ ? '' : `<p>${alive.length} teams left</p><ul>${alive.map(t => `<li>${crest(t)}<span>${esc(t.team_name)}</span></li>`).join('')}</ul>`}</div></div></section>`;
}

window.Playoffs = { renderHub, bracketStatus, renderCupHero };
})();
