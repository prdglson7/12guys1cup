/**
 * Builds assets/data/start-sit.json — the ONLY projection file the Start/Sit tool reads.
 *
 * Sources: Sleeper weekly projections + our own nflverse usage estimate.
 * (Fantasy Footballers numbers are loaded in the browser from your own export.)
 * No ESPN and no FantasyPros projections.
 *
 * Covers every week from the current one through Week 17, so playoff weeks
 * have their own projection and opponent.
 *
 * If a source is down, the last good numbers for that week are kept.
 */
const fs = require('fs');
const path = require('path');

const DATA = path.resolve(__dirname, '..', '..', 'assets', 'data');
const OUTPUT = path.join(DATA, 'start-sit.json');
const GAMES_URL = 'https://github.com/nflverse/nflverse-data/releases/download/schedules/games.csv';
const POSITIONS = ['QB', 'RB', 'WR', 'TE', 'K', 'DEF'];
const MIN_SLEEPER_PLAYERS = 150;   // fewer than this = broken response, keep old data
const LAST_FANTASY_WEEK = 17;

const W = { s: 0.45, f: 0.35, n: 0.20 };   // Sleeper, Footballers, nflverse

/* Fantasy Footballers rankings, locked in footballers.enc.json.
   Opened with the FFB_CODE secret. Their own numbers are never written out:
   only the combined projection is. Returns { week: { key: points } }. */
async function loadFootballers() {
  const code = String(process.env.FFB_CODE || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const file = path.join(DATA, 'footballers.enc.json');
  if (!code || !fs.existsSync(file)) {
    console.log(`[Footballers] ${code ? 'no file yet' : 'FFB_CODE secret not set'}, skipped`);
    return {};
  }
  const { subtle } = require('crypto').webcrypto;
  const locked = JSON.parse(fs.readFileSync(file, 'utf8'));
  const b = (x) => Buffer.from(x, 'base64');
  const base = await subtle.importKey('raw', Buffer.from(code), 'PBKDF2', false, ['deriveKey']);
  const key = await subtle.deriveKey({ name: 'PBKDF2', salt: b(locked.salt), iterations: 300000, hash: 'SHA-256' },
    base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  let files;
  try { files = JSON.parse(Buffer.from(await subtle.decrypt({ name: 'AES-GCM', iv: b(locked.iv) }, key, b(locked.data)))).files; }
  catch (_) { console.log('[Footballers] FFB_CODE does not open the file, skipped'); return {}; }

  const out = {};
  for (const f of files) {
    const week = Number(/week[\s_-]*(\d{1,2})/i.exec(f.name)?.[1]);
    const pos = /(?:^|[\s_-])(QB|RB|WR|TE|K|DST|DEF)(?=[\s_-]*rankings)/i.exec(f.name)?.[1];
    if (!week || !pos) continue;
    const rows = [];
    let row = [], cell = '', q = false;
    for (const ch of f.text.replace(/^\uFEFF/, '') + '\n') {
      if (q) { if (ch === '"') q = false; else cell += ch; }
      else if (ch === '"') q = true;
      else if (ch === ',') { row.push(cell); cell = ''; }
      else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
      else if (ch !== '\r') cell += ch;
    }
    const head = rows[0].map(h => h.trim().toLowerCase());
    const iName = head.indexOf('name');
    const iPts = head.findIndex(h => ['proj. pts', 'proj pts', 'points', 'pts', 'projected points'].includes(h));
    if (iName < 0 || iPts < 0) continue;
    for (const r of rows.slice(1)) {
      const pts = Number(r[iPts]);
      if (r[iName] && r[iPts] !== '' && Number.isFinite(pts)) {
        (out[week] ??= {})[playerKey(r[iName].normalize('NFD').replace(/\p{M}/gu, ''), pos)] = pts;
      }
    }
  }
  console.log(`[Footballers] weeks ${Object.keys(out).join(', ') || 'none'}`);
  return out;
}

/* Footballers in: one combined number. nflverse is left out when it's far from
   Sleeper, which means the player's role just changed. Same rule as pages.js. */
function combine(s, f, n) {
  const gap = s != null && n != null ? Math.abs(s - n) : 0;
  const parts = [[s, W.s], [f, W.f], [gap >= 5 && gap >= 0.4 * s ? null : n, W.n]].filter(([v]) => v != null);
  return Math.round(parts.reduce((a, [v, w]) => a + v * w, 0) / parts.reduce((a, [, w]) => a + w, 0) * 10) / 10;
}

const readJson = (p) => { try { return JSON.parse(fs.readFileSync(path.join(DATA, p), 'utf8')); } catch (_) { return null; } };
const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const round1 = (v) => Math.round(v * 10) / 10;
const TEAM = { LA: 'LAR', JAC: 'JAX', WSH: 'WAS' };
const teamKey = (t) => TEAM[t] || t;

// Same rule as normalizeName() in pages.js: suffixes are ignored on both sides.
const nameKey = (n) => String(n || '').toLowerCase().replace(/[^a-z\s]/g, '').replace(/\s+/g, ' ').trim()
  .replace(/ (jr|sr|ii|iii|iv|v)$/, '');
const playerKey = (name, pos) => `${nameKey(name)}|${pos === 'DST' ? 'DEF' : pos}`;

async function get(url, asText = false) {
  const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return asText ? res.text() : res.json();
}

/* ---------- nflverse schedule ---------- */
function parseGames(csv, season) {
  const lines = csv.trim().split(/\r?\n/);
  const head = lines[0].split(',');
  const col = Object.fromEntries(head.map((h, i) => [h, i]));
  const games = {};
  const lastDay = {};
  for (const line of lines.slice(1)) {
    const c = line.split(',');
    if (c[col.season] !== String(season) || c[col.game_type] !== 'REG') continue;
    const wk = c[col.week];
    const home = teamKey(c[col.home_team]);
    const away = teamKey(c[col.away_team]);
    const line_ = num(c[col.spread_line]);    // nflverse: positive = HOME favored
    const base = {
      total: num(c[col.total_line]),
      roof: c[col.roof] || 'closed',           // blank = retractable roof, not announced yet
      temp: num(c[col.temp]),
      wind: num(c[col.wind]),
    };
    // Tool convention: positive = THIS team favored
    (games[home] ??= {})[wk] = { opp: away, home: true, spread: line_, ...base };
    (games[away] ??= {})[wk] = { opp: home, home: false, spread: line_ == null ? null : 0 - line_, ...base };
    if (!lastDay[wk] || c[col.gameday] > lastDay[wk]) lastDay[wk] = c[col.gameday];
  }
  return { games, lastDay };
}

/* ---------- nflverse usage estimate ----------
   Half actual points, half expected points (xFP, based on volume), recent games
   weighted more, nudged for the opponent, then pulled in 5%.
   Settings were chosen on Weeks 5-14 of 2026. */
function weighted(vals) {
  let s = 0, w = 0;
  vals.forEach((v, i) => { const k = 0.9 ** (vals.length - 1 - i); s += v * k; w += k; });
  return s / w;
}
function buildNflverse(games, season, currentWeek) {
  const stats = readJson('nflverse/weekly-stats.json');
  const xfp = readJson('nflverse/xfp.json');
  const dvp = readJson('nflverse/def-vs-pos.json');
  if (!stats?.players || Number(stats.season) !== Number(season)) return { ok: false, estimate: () => null, players: [] };

  const xfpByPlayer = new Map();
  if (Number(xfp?.season) === Number(season)) {
    for (const p of Object.values(xfp.players)) xfpByPlayer.set(playerKey(p.name, p.pos), p.weeks || []);
  }
  // Relief appearances say nothing about a quarterback who now starts
  const snaps = readJson('nflverse/snap-counts.json');
  const snapPct = new Map();
  if (Number(snaps?.season) === Number(season)) {
    for (const p of Object.values(snaps.players)) {
      if (p.pos === 'QB') snapPct.set(playerKey(p.name, 'QB'), new Map((p.weeks || []).map(w => [w.week, w.off_pct])));
    }
  }
  const fullGame = (key, pos, w) => pos !== 'QB' || (snapPct.get(key)?.get(w) ?? 1) >= 0.5;

  const allowed = {};   // pos -> { team: avg, _mean }
  if (Number(dvp?.season) === Number(season)) {
    for (const [t, byPos] of Object.entries(dvp.defenses || {})) {
      for (const [pos, d] of Object.entries(byPos)) (allowed[pos] ??= {})[teamKey(t)] = d.avg_allowed;
    }
  }
  const mean = Object.fromEntries(Object.entries(allowed).map(([pos, m]) => {
    const v = Object.values(m); return [pos, v.reduce((a, b) => a + b, 0) / v.length];
  }));

  const players = [];
  for (const p of Object.values(stats.players)) {
    if (!['QB', 'RB', 'WR', 'TE'].includes(p.pos)) continue;
    const key = playerKey(p.name, p.pos);
    const played = (p.weeks || []).filter(w => w.week < currentWeek && fullGame(key, p.pos, w.week)).sort((a, b) => a.week - b.week);
    if (played.length < 3 || played[played.length - 1].week < currentWeek - 5) continue;
    const actual = weighted(played.map(w => w.fp || 0));
    const xs = (xfpByPlayer.get(key) || []).filter(w => w.week < currentWeek && w.xfp != null && fullGame(key, p.pos, w.week))
      .sort((a, b) => a.week - b.week).map(w => w.xfp);
    const base = 0.95 * (xs.length >= 3 ? 0.5 * actual + 0.5 * weighted(xs) : actual);
    players.push({ key, name: p.name, pos: p.pos, team: teamKey(p.team), base });
  }
  const estimate = (p, week) => {
    const g = games[p.team]?.[String(week)];
    if (!g) return null;
    const a = allowed[p.pos]?.[g.opp];
    return round1(p.base * (a && mean[p.pos] ? 1 + (a / mean[p.pos] - 1) * 0.5 : 1));
  };
  return { ok: true, estimate, players };
}

/* ---------- Sleeper weekly projections ---------- */
const LEAGUE_ID = '1389753693590532096';
const LEAGUE_SCORED = new Set(['QB', 'RB', 'WR', 'TE', 'K']);   // DEF keeps Sleeper's own points (points-allowed brackets)

/* Score projected stats with the league's own settings, the same way the Sleeper app does. */
function leaguePoints(stats, scoring) {
  let pts = 0, used = 0;
  for (const [k, w] of Object.entries(scoring)) {
    const v = num(stats[k]);
    if (v == null || !w) continue;
    pts += v * w; used++;
  }
  return used ? pts : null;
}

async function fetchSleeper(season, week, scoring) {
  const q = POSITIONS.map(p => `position%5B%5D=${p}`).join('&');
  const data = await get(`https://api.sleeper.com/projections/nfl/${season}/${week}?season_type=regular&${q}`);
  const out = {};
  for (const e of Array.isArray(data) ? data : []) {
    const p = e.player || {};
    const ppr = num(e.stats?.pts_ppr) ?? num(e.stats?.pts_std);
    const pts = scoring && LEAGUE_SCORED.has(p.position) ? (leaguePoints(e.stats || {}, scoring) ?? ppr) : ppr;
    const name = p.full_name || `${p.first_name || ''} ${p.last_name || ''}`.trim();
    if (!name || !POSITIONS.includes(p.position) || pts == null || pts <= 0) continue;
    const key = playerKey(name, p.position);
    if (!out[key] || pts > out[key]) out[key] = Math.round(pts * 100) / 100;
  }
  if (scoring) {
    const show = ['anthony richardson|QB', 'spencer rattler|QB', 'cj stroud|QB', 'malik willis|QB'].filter(k => out[k] != null);
    if (show.length) console.log(`[scoring W${week}] ${show.map(k => `${k.split('|')[0]} ${out[k]}`).join(', ')}`);
  }
  const n = Object.keys(out).length;
  if (n < MIN_SLEEPER_PLAYERS) throw new Error(`only ${n} players returned`);
  return out;
}

async function main() {
  const prev = readJson('start-sit.json');
  const consensus = readJson('projections-consensus.json');

  let state = null;
  try { state = await get('https://api.sleeper.app/v1/state/nfl'); }
  catch (e) { console.log(`[week] Sleeper state unavailable: ${e.message}`); }
  const season = num(state?.season) || prev?.season || consensus?.season || new Date().getFullYear();

  let games = prev?.season === season ? prev.games || {} : {};
  let lastDay = {};
  try { ({ games, lastDay } = parseGames(await get(GAMES_URL, true), season)); }
  catch (e) { console.log(`[schedule] nflverse unavailable, keeping previous: ${e.message}`); }

  let week = state?.season_type === 'regular' ? num(state.week) : null;
  if (!week && Object.keys(lastDay).length) {
    const today = new Date(Date.now() - 12 * 3600e3).toISOString().slice(0, 10);
    week = Object.keys(lastDay).map(Number).sort((a, b) => a - b).find(w => lastDay[w] >= today);
  }
  week = week || prev?.week || consensus?.week;
  if (!week) throw new Error('Could not work out the current week — nothing written.');

  let scoring = null;
  try {
    const lg = await get(`https://api.sleeper.app/v1/league/${LEAGUE_ID}`);
    if (lg?.scoring_settings && Object.keys(lg.scoring_settings).length > 10) scoring = lg.scoring_settings;
    console.log(`[scoring] ${scoring ? 'league settings: pass_int ' + scoring.pass_int + ', rec ' + scoring.rec + ', pass_td ' + scoring.pass_td : 'not found, using Sleeper PPR'}`);
  } catch (e) { console.log(`[scoring] league settings unavailable, using Sleeper PPR: ${e.message}`); }

  const nfl = buildNflverse(games, season, week);
  const ffb = await loadFootballers();
  const weeks = {};
  for (let w = week; w <= Math.max(LAST_FANTASY_WEEK, week); w++) {
    let sleeper = null;
    let sleeperAt = new Date().toISOString();
    try { sleeper = await fetchSleeper(season, w, scoring); }
    catch (e) {
      console.log(`[Sleeper W${w}] ${e.message} — keeping last good numbers`);
      const old = prev?.season === season ? prev.weeks?.[w] : null;
      if (old?.sleeper_at) {
        sleeper = Object.fromEntries(Object.entries(old.players).filter(([, v]) => v.s != null).map(([k, v]) => [k, v.s]));
        sleeperAt = old.sleeper_at;
      } else if (consensus?.week === w && consensus?.season === season) {
        sleeper = {};
        for (const p of Object.values(consensus.players)) {
          if (p.weekly?.sleeper > 0) sleeper[playerKey(p.name, p.pos)] = p.weekly.sleeper;
        }
        sleeperAt = consensus.fetched_at;
      }
    }
    const players = {};
    for (const [k, s] of Object.entries(sleeper || {})) players[k] = { s };
    for (const p of nfl.players) {
      const n = nfl.estimate(p, w);
      if (n != null) (players[p.key] ??= {}).n = n;
    }
    const f = ffb[w] || {};
    for (const [k, pts] of Object.entries(f)) {
      const p = (players[k] ??= {});
      p.p = combine(p.s ?? null, pts, p.n ?? null);
    }
    weeks[w] = { sleeper_at: sleeper ? sleeperAt : null, footballers: Object.keys(f).length > 0, players };
    console.log(`[W${w}] Sleeper ${Object.keys(sleeper || {}).length} · nflverse ${Object.values(players).filter(p => p.n != null).length} · Footballers ${Object.keys(ffb[w] || {}).length}`);
  }

  const keep = new Set(Object.keys(weeks));
  const slimGames = Object.fromEntries(Object.entries(games).map(([t, g]) =>
    [t, Object.fromEntries(Object.entries(g).filter(([w]) => keep.has(w)))]));
  fs.writeFileSync(OUTPUT, JSON.stringify({
    fetched_at: new Date().toISOString(), season, week, nflverse_ok: nfl.ok, games: slimGames, weeks,
  }));
  console.log(`Wrote start-sit.json — current week ${week}`);
}

main().catch(e => { console.error('FATAL:', e.message); process.exit(1); });
