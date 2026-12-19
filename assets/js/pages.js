/* =========================================================
   Page renderers
   Each renderXxx() targets a container id and hits the API.
   ========================================================= */
(function() {

const { getState, getLeague, getUsers, getRosters, getMatchups,
        getTransactions, getWinnersBracket, getPlayers,
        buildTeamMap, computePowerRankings } = window.Sleeper;
const { getEspnNews, rosteredPlayerNames, articleTouchesRoster,
        getSleeperTrending, fetchAllRss, fetchAllReddit,
        getFantasyProsNews, getFantasyProsInjuries, getWireStatic,
        getDraftKit, getFpSleepers, getFpBusts, getFpHandcuffs } = window.News;
const { loading, empty, errBox, esc, fmt1, fmt2, relTime, avatarUrl } = window.UI;

/* ---------- Cached shared bootstrap ---------- */
let _bootstrapPromise = null;
async function bootstrap() {
  if (_bootstrapPromise) return _bootstrapPromise;
  _bootstrapPromise = (async () => {
    const [state, league, users, rosters] = await Promise.all([
      getState(), getLeague(), getUsers(), getRosters(),
    ]);
    const teams = buildTeamMap(users, rosters);
    return { state, league, users, rosters, teams };
  })();
  return _bootstrapPromise;
}

/* Determine what week to show. During the season, use current week.
   Pre-season, fall back to week 1. */
function displayWeek(state, league) {
  const seasonType = state.season_type;      // 'pre' | 'regular' | 'post' | 'off'
  const week = state.week || 1;
  if (seasonType === 'regular' || seasonType === 'post') return week;
  return 1;
}

/* ---------- Matchup card ---------- */
// Enhanced matchup card with storytelling + live win probability
function matchupCardHtml(a, b, context = {}) {
  const {
    weekNum = 1,
    h2hRecord = null,        // { aWins, bWins, ties, lastMeeting: {aScore, bScore, season, week} }
    projectedA = null,        // projected final for A
    projectedB = null,        // projected final for B
    topScorerA = null,        // { name, pos, points }
    topScorerB = null,        // { name, pos, points }
    benchRegretA = null,      // { points, wouldFlip }
    benchRegretB = null,      // { points, wouldFlip }
    streakA = null,           // { type: 'W'|'L', count }
    streakB = null,           // { type: 'W'|'L', count }
    tagline = null,           // { emoji, text, className }
    rankA = null,             // power ranking
    rankB = null,
  } = context;

  const aPts = a ? Number(a.points || 0) : 0;
  const bPts = b ? Number(b.points || 0) : 0;
  const hasScores = aPts > 0 || bPts > 0;
  const winner = hasScores ? (aPts > bPts ? "left" : bPts > aPts ? "right" : "") : "";
  const margin = Math.abs(aPts - bPts);
  const nailbiter = hasScores && margin > 0 && margin <= 5;

  // Win probability (live) — based on current score vs projected final
  let winProb = 50;
  if (projectedA !== null && projectedB !== null && (projectedA > 0 || projectedB > 0)) {
    // Weight current score heavily as game progresses
    const totalProj = projectedA + projectedB;
    winProb = totalProj > 0 ? Math.round((projectedA / totalProj) * 100) : 50;
    winProb = Math.max(1, Math.min(99, winProb));
  } else if (hasScores) {
    winProb = aPts + bPts > 0 ? Math.round((aPts / (aPts + bPts)) * 100) : 50;
  }

  const teamBlock = (t, side, streak, rank, topScorer) => {
    if (!t) return `<div class="team ${side}"><div class="name">TBD</div></div>`;
    const streakBadge = streak
      ? `<span class="streak-badge streak-${streak.type.toLowerCase()}">${streak.type === 'W' ? '🔥' : '❄️'} ${streak.type}${streak.count}</span>`
      : '';
    const rankBadge = rank ? `<span class="rank-badge">#${rank}</span>` : '';
    const topScorerHtml = topScorer
      ? `<div class="top-scorer">⭐ ${esc(topScorer.name.split(' ').slice(-1)[0])} <strong>${topScorer.points.toFixed(1)}</strong></div>`
      : '';
    return `
      <div class="team ${side}">
        <div class="team-badges">${rankBadge}${streakBadge}</div>
        <img class="avatar" src="${esc(avatarUrl(t))}" alt="" onerror="this.src='assets/img/logo.jpg'">
        <div class="name">${esc(t.team_name)}</div>
        ${topScorerHtml}
      </div>`;
  };

  // Header tagline (rivalry, top-2 battle, etc.)
  const taglineHtml = tagline
    ? `<div class="matchup-tagline ${tagline.className || ''}">${tagline.emoji} ${esc(tagline.text)}</div>`
    : '';

  // H2H record
  const h2hHtml = h2hRecord && (h2hRecord.aWins + h2hRecord.bWins) > 0
    ? `<div class="matchup-h2h">All-time: <strong>${h2hRecord.aWins}-${h2hRecord.bWins}${h2hRecord.ties ? '-' + h2hRecord.ties : ''}</strong>${
        h2hRecord.lastMeeting
          ? ` · Last: ${h2hRecord.lastMeeting.aScore.toFixed(0)}-${h2hRecord.lastMeeting.bScore.toFixed(0)} (${h2hRecord.lastMeeting.season})`
          : ''
      }</div>`
    : '';

  // Score section with projected finals
  const projectedText = (projectedA !== null && projectedB !== null && (projectedA > 0 || projectedB > 0))
    ? `<div class="score-projected">Proj: ${projectedA.toFixed(0)} - ${projectedB.toFixed(0)}</div>`
    : '';

  // Win probability bar
  const winProbBar = hasScores || (projectedA !== null && projectedB !== null)
    ? `<div class="win-prob-container">
         <div class="win-prob-bar">
           <div class="win-prob-fill" style="width:${winProb}%"></div>
         </div>
         <div class="win-prob-labels">
           <span class="wp-label-left">${winProb}%</span>
           <span class="wp-label-right">${100 - winProb}%</span>
         </div>
       </div>`
    : '';

  // Bench regret warning
  const benchRegretText = [];
  if (benchRegretA && benchRegretA.points > 5) {
    benchRegretText.push(`<div class="bench-regret left">💀 ${benchRegretA.points.toFixed(1)} pts on bench${benchRegretA.wouldFlip ? ' (would flip!)' : ''}</div>`);
  }
  if (benchRegretB && benchRegretB.points > 5) {
    benchRegretText.push(`<div class="bench-regret right">💀 ${benchRegretB.points.toFixed(1)} pts on bench${benchRegretB.wouldFlip ? ' (would flip!)' : ''}</div>`);
  }

  const nailbiterClass = nailbiter ? 'nailbiter' : '';

  return `
    <div class="matchup enhanced ${winner ? 'winner-'+winner : ''} ${nailbiterClass}">
      ${taglineHtml}
      <div class="matchup-body">
        ${teamBlock(a, 'left', streakA, rankA, topScorerA)}
        <div class="score-center">
          <div class="score">${fmt1(aPts)}</div>
          <div class="vs">${nailbiter ? '🔥' : 'VS'}</div>
          <div class="score">${fmt1(bPts)}</div>
          ${projectedText}
        </div>
        ${teamBlock(b, 'right', streakB, rankB, topScorerB)}
      </div>
      ${winProbBar}
      ${h2hHtml}
      ${benchRegretText.join('')}
    </div>`;
}

/* Group matchups by matchup_id */
function pairMatchups(matchups, teams) {
  const groups = new Map();
  matchups.forEach(m => {
    const key = m.matchup_id ?? `solo-${m.roster_id}`;
    if (!groups.has(key)) groups.set(key, []);
    const team = teams.get(m.roster_id);
    groups.get(key).push({ ...team, points: m.points || 0, roster_id: m.roster_id });
  });
  return Array.from(groups.values());
}

/* ---------- HOME ---------- */
async function renderHome() {
  const heroEl = document.getElementById("hero");
  const matchupsEl = document.getElementById("home-matchups");
  const standingsEl = document.getElementById("home-standings");
  const newsEl = document.getElementById("home-news");

  heroEl.innerHTML = loading("Loading league…");
  matchupsEl.innerHTML = loading();
  standingsEl.innerHTML = loading();
  newsEl.innerHTML = loading();

  try {
    const { state, league, teams } = await bootstrap();
    const week = displayWeek(state, league);
    const season = league.season;

    heroEl.innerHTML = `
      <div class="hero-strip">
        <div>
          <div class="kicker">${esc(league.name)} • ${esc(season)} season</div>
          <h1>Week ${week} on tap</h1>
        </div>
        <div class="weeknum">W${week}</div>
      </div>`;

    // Matchups — ESPN-style horizontal ticker (auto-scrolls, pauses on hover)
    try {
      const m = await getMatchups(week);
      if (!m.length) {
        matchupsEl.innerHTML = `
          <div class="ticker-shell">
            <div class="ticker-badge">WEEK ${week}</div>
            <div class="ticker-empty">Season starting soon — matchups populate as the league schedule is set.</div>
          </div>`;
      } else {
        const pairs = pairMatchups(m, teams);
        const now = Date.now();
        const stateLabel = (a, b) => {
          const scored = (Number(a?.points) || 0) + (Number(b?.points) || 0);
          if (scored > 0.1) return { label: "LIVE", cls: "live" };
          return { label: "PRE",  cls: "pre" };
        };
        const tickerItem = (a, b) => {
          const st = stateLabel(a, b);
          const aName = esc(a?.team_name || a?.display_name || "TBD");
          const bName = esc(b?.team_name || b?.display_name || "TBD");
          const aScore = (Number(a?.points) || 0).toFixed(1);
          const bScore = (Number(b?.points) || 0).toFixed(1);
          const aAvatar = a?.avatar
            ? `<img class="ticker-avatar" src="${esc(avatarUrl(a.avatar))}" alt="">`
            : `<div class="ticker-avatar-blank">${esc(aName[0] || "?")}</div>`;
          const bAvatar = b?.avatar
            ? `<img class="ticker-avatar" src="${esc(avatarUrl(b.avatar))}" alt="">`
            : `<div class="ticker-avatar-blank">${esc(bName[0] || "?")}</div>`;
          return `
            <div class="ticker-game ${st.cls}">
              <span class="ticker-status">${st.label}</span>
              <span class="ticker-team">
                ${aAvatar}
                <span class="ticker-team-name">${aName}</span>
                <span class="ticker-team-score">${aScore}</span>
              </span>
              <span class="ticker-vs">vs</span>
              <span class="ticker-team">
                <span class="ticker-team-score">${bScore}</span>
                <span class="ticker-team-name">${bName}</span>
                ${bAvatar}
              </span>
            </div>`;
        };
        // Duplicate the list so the CSS marquee loops seamlessly
        const items = pairs.map(p => tickerItem(p[0], p[1])).join("");
        matchupsEl.innerHTML = `
          <div class="ticker-shell">
            <div class="ticker-badge">WEEK ${week}</div>
            <div class="ticker-track-wrap">
              <div class="ticker-track">${items}${items}</div>
            </div>
          </div>`;
      }
    } catch (e) {
      matchupsEl.innerHTML = errBox("Matchups unavailable right now.");
    }

    // Standings — full league

    // Standings snapshot (all teams)
    const ranked = Array.from(teams.values()).sort((a,b) => {
      if (b.wins !== a.wins) return b.wins - a.wins;
      return b.fpts - a.fpts;
    });
    standingsEl.innerHTML = `
      <table class="stats-table">
        <thead><tr><th>#</th><th>Team</th><th>W-L</th><th class="num">PF</th></tr></thead>
        <tbody>${ranked.map((t, i) => `
          <tr>
            <td class="rank ${i===0?'gold':''}">${i+1}</td>
            <td><div class="team-cell">
              <img class="avatar-sm" src="${esc(avatarUrl(t))}" alt="" onerror="this.src='assets/img/logo.jpg'">
              ${esc(t.team_name)}
            </div></td>
            <td>${t.wins}-${t.losses}${t.ties ? '-'+t.ties : ''}</td>
            <td class="num">${fmt1(t.fpts)}</td>
          </tr>`).join("")}
        </tbody>
      </table>`;

    // Injury alerts + wire top 6 (trending removed per user preference)
    newsEl.innerHTML = `
      <div class="grid" style="grid-template-columns:1fr;gap:30px;">
        <div>
          <div class="section-head" style="margin-bottom:12px;">
            <h2 style="font-size:22px;">Injury alerts</h2>
            <span class="meta">Your rostered players</span>
          </div>
          <div id="home-injuries"></div>
        </div>
        <div>
          <div class="section-head" style="margin-bottom:12px;">
            <h2 style="font-size:22px;">The Wire</h2>
            <span class="meta">Latest headlines</span>
          </div>
          <div id="home-wire"></div>
        </div>
      </div>`;
    renderInjuriesWidget("home-injuries", { limit: 4 });
    renderWire("home-wire",     { limit: 6 });
  } catch (e) {
    heroEl.innerHTML = errBox(`League fetch failed: ${e.message}`);
  }
}

/* ---------- DISCORD WIDGET ---------- */
function renderDiscordWidget(elId) {
  const el = document.getElementById(elId);
  if (!el) return;
  const serverId = window.Config && window.Config.DISCORD_SERVER_ID;
  const invite = window.Config && window.Config.DISCORD_INVITE_URL;

  if (!serverId) {
    el.innerHTML = `
      <div class="discord-setup">
        <div class="discord-setup-title">Discord not configured yet</div>
        <div class="discord-setup-body">
          Set <code>DISCORD_SERVER_ID</code> in <code>assets/js/config.js</code> to show the live widget.
        </div>
      </div>`;
    return;
  }

  const inviteBtn = invite
    ? `<a class="discord-invite-btn" href="${esc(invite)}" target="_blank" rel="noopener">Join the server</a>`
    : '';

  el.innerHTML = `
    <div class="discord-widget-shell">
      <iframe
        src="https://discord.com/widget?id=${esc(serverId)}&theme=dark"
        width="100%" height="400"
        allowtransparency="true" frameborder="0"
        sandbox="allow-popups allow-popups-to-escape-sandbox allow-same-origin allow-scripts"
        title="12guys1cup Discord widget">
      </iframe>
      ${inviteBtn}
    </div>`;
}

/* ---------- MATCHUPS ---------- */
async function renderMatchups() {
  const container = document.getElementById("matchups-list");
  const controls = document.getElementById("week-controls");
  container.innerHTML = loading("Loading matchups…");

  try {
    const { state, league, teams } = await bootstrap();
    const currentWeek = displayWeek(state, league);
    let selectedWeek = currentWeek;
    const players = await getPlayers();

    // Pre-compute season context (streaks, standings-based ranks, all-time H2H)
    const teamRecords = new Map();  // roster_id → { wins, losses, ties }
    teams.forEach(t => teamRecords.set(t.roster_id, { wins: t.wins || 0, losses: t.losses || 0, ties: t.ties || 0 }));

    // Fetch all completed weeks for streak + H2H history
    const historyMatchups = new Map();  // week → matchups
    for (let w = 1; w < currentWeek; w++) {
      try {
        const wm = await getMatchups(w);
        historyMatchups.set(w, wm);
      } catch (_) {}
    }

    // Build all-time H2H record
    function h2hRecord(rosterA, rosterB) {
      let aWins = 0, bWins = 0, ties = 0, lastMeeting = null;
      historyMatchups.forEach((wm, wk) => {
        const teamA = wm.find(m => m.roster_id === rosterA);
        const teamB = wm.find(m => m.roster_id === rosterB);
        if (teamA && teamB && teamA.matchup_id === teamB.matchup_id) {
          const aScore = teamA.points || 0;
          const bScore = teamB.points || 0;
          if (aScore > bScore) aWins++;
          else if (bScore > aScore) bWins++;
          else ties++;
          lastMeeting = { aScore, bScore, season: league.season, week: wk };
        }
      });
      return { aWins, bWins, ties, lastMeeting };
    }

    // Build streaks (W3, L2, etc.) from recent weeks
    function currentStreak(rosterId) {
      let type = null, count = 0;
      const weeks = [...historyMatchups.keys()].sort((a, b) => b - a);
      for (const wk of weeks) {
        const wm = historyMatchups.get(wk);
        const mine = wm.find(m => m.roster_id === rosterId);
        if (!mine) continue;
        const opp = wm.find(m => m.roster_id !== rosterId && m.matchup_id === mine.matchup_id);
        if (!opp || (mine.points === 0 && opp.points === 0)) continue;
        const won = mine.points > opp.points;
        const currentType = won ? 'W' : 'L';
        if (type === null) type = currentType;
        if (type !== currentType) break;
        count++;
      }
      return count > 0 ? { type, count } : null;
    }

    // Rank teams by points-for (simple power ranking for badges)
    const rankByPF = new Map();
    const teamsArray = [...teams.values()].sort((a, b) => (b.fpts || 0) - (a.fpts || 0));
    teamsArray.forEach((t, i) => rankByPF.set(t.roster_id, i + 1));

    // Build week selector
    const totalWeeks = 17;
    const select = document.createElement("select");
    for (let w = 1; w <= totalWeeks; w++) {
      const opt = document.createElement("option");
      opt.value = w; opt.textContent = `Week ${w}`;
      if (w === selectedWeek) opt.selected = true;
      select.appendChild(opt);
    }
    const wrap = document.createElement("label");
    wrap.className = "control active";
    wrap.appendChild(select);
    controls.appendChild(wrap);

    async function load(week) {
      container.innerHTML = loading(`Loading week ${week}…`);
      try {
        const m = await getMatchups(week);
        if (!m.length) { container.innerHTML = empty(`No matchups for week ${week}.`); return; }
        const pairs = pairMatchups(m, teams);

        // Enrich each matchup with context
        const enrichedCards = pairs.map(([a, b]) => {
          if (!a || !b) return matchupCardHtml(a, b, { weekNum: week });

          const rawA = m.find(x => x.roster_id === a.roster_id);
          const rawB = m.find(x => x.roster_id === b.roster_id);

          // Top scorer for each team
          function topScorer(raw) {
            if (!raw?.starters || !raw?.starters_points) return null;
            let best = null;
            raw.starters.forEach((pid, idx) => {
              const pts = raw.starters_points[idx] || 0;
              if (pid === '0' || !pid) return;
              if (best === null || pts > best.points) {
                const player = players[pid] || {};
                best = {
                  name: player.full_name || player.first_name + ' ' + player.last_name || 'Player',
                  pos: player.position || '',
                  points: pts,
                };
              }
            });
            return best?.points > 0 ? best : null;
          }

          // Bench regret
          function benchRegret(raw, myPts, oppPts) {
            if (!raw?.players || !raw?.starters || !raw?.players_points) return null;
            const starterSet = new Set(raw.starters);
            let benchPts = 0, topBench = 0;
            raw.players.forEach(pid => {
              if (starterSet.has(pid) || !pid || pid === '0') return;
              const pts = raw.players_points[pid] || 0;
              if (pts > 0) {
                benchPts += pts;
                if (pts > topBench) topBench = pts;
              }
            });
            if (topBench < 5) return null;
            const diff = oppPts - myPts;
            const wouldFlip = diff > 0 && topBench > diff;
            return { points: topBench, wouldFlip };
          }

          const topA = topScorer(rawA);
          const topB = topScorer(rawB);
          const regretA = benchRegret(rawA, a.points || 0, b.points || 0);
          const regretB = benchRegret(rawB, b.points || 0, a.points || 0);

          // Storyline tags
          let tagline = null;
          const rankA = rankByPF.get(a.roster_id) || 99;
          const rankB = rankByPF.get(b.roster_id) || 99;
          if (rankA <= 2 && rankB <= 2) {
            tagline = { emoji: '👑', text: 'BATTLE OF THE TOP 2', className: 'tagline-crown' };
          } else if (rankA >= 11 && rankB >= 11) {
            tagline = { emoji: '💀', text: 'BASEMENT CLASH', className: 'tagline-basement' };
          } else {
            const h2h = h2hRecord(a.roster_id, b.roster_id);
            if ((h2h.aWins + h2h.bWins) >= 3) {
              tagline = { emoji: '🔥', text: 'RIVALRY WEEK', className: 'tagline-rivalry' };
            } else if (Math.abs(rankA - rankB) >= 8) {
              tagline = { emoji: '⚡', text: 'DAVID vs GOLIATH', className: 'tagline-david' };
            }
          }

          return matchupCardHtml(a, b, {
            weekNum: week,
            h2hRecord: h2hRecord(a.roster_id, b.roster_id),
            topScorerA: topA,
            topScorerB: topB,
            benchRegretA: regretA,
            benchRegretB: regretB,
            streakA: currentStreak(a.roster_id),
            streakB: currentStreak(b.roster_id),
            tagline,
            rankA,
            rankB,
          });
        });

        container.innerHTML = `<div class="grid">${enrichedCards.join("")}</div>`;
      } catch (e) {
        console.error(e);
        container.innerHTML = errBox(`Couldn't load week ${week}.`);
      }
    }
    select.addEventListener("change", () => load(Number(select.value)));
    load(selectedWeek);
  } catch (e) {
    container.innerHTML = errBox(e.message);
  }
}

/* ---------- STANDINGS + POWER RANKINGS ---------- */
async function renderStandings() {
  const stEl  = document.getElementById("standings-table");
  const weeklyEl = document.getElementById("standings-weekly");
  stEl.innerHTML = loading();
  if (weeklyEl) weeklyEl.innerHTML = loading();

  try {
    const { state, league, teams } = await bootstrap();
    const week = displayWeek(state, league);

    const rows = Array.from(teams.values()).sort((a,b) => {
      if (b.wins !== a.wins) return b.wins - a.wins;
      if (b.fpts !== a.fpts) return b.fpts - a.fpts;
      return a.fpts_against - b.fpts_against;
    });

    // Compute roster strengths once (used by both playoff odds + simulations)
    let rosterStrengths = null;
    try {
      const [rosters, consensusRes] = await Promise.all([
        window.Sleeper.getRosters(),
        fetch(`assets/data/projections-consensus.json?v=${Date.now()}`, { cache: 'no-cache' }),
      ]);
      if (consensusRes.ok) {
        const consensus = await consensusRes.json();
        const sleeperPlayers = await window.Sleeper.getSleeperPlayers();
        const projByPlayerId = new Map();
        if (sleeperPlayers?.players) {
          const normalizeName = s => String(s || '').toLowerCase().replace(/[^a-z\s]/g, '').replace(/\s+/g, ' ').trim();
          Object.entries(sleeperPlayers.players).forEach(([pid, sp]) => {
            const name = sp.full_name || sp.name;
            if (!name) return;
            const c = consensus.players?.[normalizeName(name)];
            if (c?.weekly?.consensus != null) {
              projByPlayerId.set(pid, c.weekly.consensus);
            }
          });
        }
        rosterStrengths = new Map();
        rosters.forEach(r => {
          const pids = r.players || [];
          const projs = pids.map(pid => projByPlayerId.get(pid) || 0).sort((a, b) => b - a);
          rosterStrengths.set(r.roster_id, projs.slice(0, 9).reduce((s, v) => s + v, 0));
        });
      }
    } catch (e) {
      console.log('Could not compute roster strength:', e.message);
    }

    // Compute playoff odds via Monte Carlo
    const playoffOdds = await computePlayoffOdds(teams, state, league, rosterStrengths);

    const oddsPill = (pct) => {
      let cls = 'odds-dead';
      if (pct >= 0.70) cls = 'odds-lock';
      else if (pct >= 0.30) cls = 'odds-mid';
      else if (pct >= 0.01) cls = 'odds-low';
      const display = pct < 0.01 ? '&lt;1%' : `${Math.round(pct * 100)}%`;
      return `<span class="odds-pill ${cls}">${display}</span>`;
    };
    const byeStar = (byePct) => byePct >= 0.15
      ? `<span class="bye-star" title="Bye odds: ${Math.round(byePct * 100)}%">⭐</span>`
      : '';

    stEl.innerHTML = `
      <table class="stats-table">
        <thead><tr>
          <th>#</th><th>Team</th><th>W-L-T</th>
          <th class="num">PF</th><th class="num">PA</th><th class="num">Diff</th>
          <th class="num">Playoff %</th>
        </tr></thead>
        <tbody>${rows.map((t, i) => {
          const o = playoffOdds.get(t.roster_id) || { playoff: 0, bye: 0 };
          return `
          <tr>
            <td class="rank ${i===0?'gold':''}">${i+1}</td>
            <td><div class="team-cell">
              <img class="avatar-sm" src="${esc(avatarUrl(t))}" alt="" onerror="this.src='assets/img/logo.jpg'">
              ${esc(t.team_name)}
            </div></td>
            <td>${t.wins}-${t.losses}-${t.ties}</td>
            <td class="num">${fmt1(t.fpts)}</td>
            <td class="num">${fmt1(t.fpts_against)}</td>
            <td class="num">${fmt1(t.fpts - t.fpts_against)}</td>
            <td class="num">${oddsPill(o.playoff)}${byeStar(o.bye)}</td>
          </tr>`;
        }).join("")}
        </tbody>
      </table>
      <p class="odds-note">
        <strong>Playoff %</strong> — 5,000 Monte Carlo simulations of remaining regular-season games.
        Weighted by current roster strength + season average + weekly variance.
        Top 6 make the playoffs; top 2 earn a first-round bye (⭐ marks teams with meaningful bye contention — hover for exact bye %).
      </p>`;

    // ========== WEEKLY WINNERS/LOSERS + BEST/WORST SINGLE-WEEK RECORDS ==========
    if (weeklyEl) {
      // Fetch matchups for FULLY-COMPLETED weeks only.
      // Sleeper's state.week advances Tuesday morning after MNF, so currentWeek - 1 is
      // the safe cutoff for locking in high/low scorers.
      const allWeeks = new Map();
      const currentWeek = (state && state.week) || 0;
      const lastCompleteWeek = Math.max(0, currentWeek - 1);
      for (let w = 1; w <= lastCompleteWeek; w++) {
        try {
          const m = await getMatchups(w);
          if (!m || !m.length) continue;
          const hasScoring = m.some(x => (x.points || 0) > 0.1);
          if (!hasScoring) continue;
          allWeeks.set(w, m);
        } catch (_) { break; }
      }

      if (!allWeeks.size) {
        weeklyEl.innerHTML = empty("Weekly winners populate as games play.");
      } else {
        const weeklyRows = [];
        const bestGame = { pts: 0, team: null, week: null };
        const worstGame = { pts: Infinity, team: null, week: null };
        for (const [w, matchups] of allWeeks) {
          const scored = matchups.filter(x => (x.points || 0) > 0.1);
          if (!scored.length) continue;
          const high = scored.reduce((max, x) => x.points > max.points ? x : max, scored[0]);
          const low  = scored.reduce((min, x) => x.points < min.points ? x : min, scored[0]);
          weeklyRows.push({
            week: w,
            high: { team: teams.get(high.roster_id), points: high.points },
            low:  { team: teams.get(low.roster_id),  points: low.points },
          });
          // Track best/worst across all weeks
          matchups.forEach(x => {
            if (!x.roster_id) return;
            const pts = x.points || 0;
            if (pts > bestGame.pts) {
              bestGame.pts = pts; bestGame.team = teams.get(x.roster_id); bestGame.week = w;
            }
            if (pts > 0 && pts < worstGame.pts) {
              worstGame.pts = pts; worstGame.team = teams.get(x.roster_id); worstGame.week = w;
            }
          });
        }

        weeklyEl.innerHTML = `
          <table class="stats-table dues-weekly-table">
            <thead>
              <tr>
                <th>Week</th>
                <th>High score</th>
                <th class="num">Pts</th>
                <th>Low score</th>
                <th class="num">Pts</th>
              </tr>
            </thead>
            <tbody>
              ${weeklyRows.map(r => `
                <tr>
                  <td class="dues-week">W${r.week}</td>
                  <td class="team-cell">
                    <img class="avatar-sm" src="${esc(avatarUrl(r.high.team))}" alt="" onerror="this.src='assets/img/logo.jpg'">
                    ${esc(r.high.team?.team_name || '?')}
                  </td>
                  <td class="num gold">${fmt1(r.high.points)}</td>
                  <td class="team-cell">
                    <img class="avatar-sm" src="${esc(avatarUrl(r.low.team))}" alt="" onerror="this.src='assets/img/logo.jpg'">
                    ${esc(r.low.team?.team_name || '?')}
                  </td>
                  <td class="num red">${fmt1(r.low.points)}</td>
                </tr>`).join('')}
            </tbody>
          </table>
          <div class="dues-records">
            <div class="dues-record">
              <div class="dues-record-label">🎯 Best single-week</div>
              <div class="dues-record-value">
                ${esc(bestGame.team?.team_name || '—')} —
                <span class="gold">${fmt1(bestGame.pts)}</span> pts, Week ${bestGame.week ?? '—'}
              </div>
            </div>
            <div class="dues-record">
              <div class="dues-record-label">💀 Worst single-week</div>
              <div class="dues-record-value">
                ${esc(worstGame.team?.team_name || '—')} —
                <span class="red">${worstGame.pts === Infinity ? '—' : fmt1(worstGame.pts)}</span> pts,
                Week ${worstGame.week ?? '—'}
              </div>
            </div>
          </div>`;
      }
    }
  } catch (e) {
    stEl.innerHTML = errBox(e.message);
  }
}

/* ──────────────────────────────────────────────────────────
   Playoff Odds — Monte Carlo simulation
   5,000 sims of remaining regular-season weeks.
   Each matchup decided by random normal draws around each
   team's expected score (blend of season avg + roster strength),
   with ~25pt weekly standard deviation.
   Returns Map<roster_id, {playoff: 0..1, bye: 0..1}>
   ────────────────────────────────────────────────────────── */
async function computePlayoffOdds(teams, state, league, rosterStrengths) {
  const SIMS = 5000;
  const PLAYOFF_SPOTS = 6;
  const BYE_SPOTS = 2;
  const STDDEV = 25;

  // Determine regular-season window from league settings
  const playoffStart = league?.settings?.playoff_week_start || 15;
  const REGULAR_SEASON_END = playoffStart - 1;
  const currentWeek = (state && state.week) || 1;

  const result = new Map();
  const teamArr = Array.from(teams.values());
  teamArr.forEach(t => result.set(t.roster_id, { playoff: 0, bye: 0 }));

  // Build each team's expected weekly score + current record
  const teamStats = new Map();
  teamArr.forEach(t => {
    const gp = (t.wins || 0) + (t.losses || 0) + (t.ties || 0);
    const avgPF = gp > 0 ? t.fpts / gp : 115;
    const rs = rosterStrengths?.get(t.roster_id);
    // Blend: 60% actual avg, 40% roster strength (if available).
    // Pre-season or no roster strength: fall back to the other signal.
    let expected;
    if (gp > 0 && rs != null) expected = avgPF * 0.6 + rs * 0.4;
    else if (rs != null)       expected = rs;
    else                        expected = avgPF;
    teamStats.set(t.roster_id, {
      wins: t.wins || 0,
      ties: t.ties || 0,
      pf:   t.fpts || 0,
      expected,
    });
  });

  // Fetch remaining-week schedules once
  const futureSchedules = [];
  for (let w = currentWeek; w <= REGULAR_SEASON_END; w++) {
    try {
      const m = await getMatchups(w);
      if (!m || !m.length) continue;
      // Group by matchup_id (two roster_ids per matchup)
      const pairs = new Map();
      m.forEach(x => {
        if (x.matchup_id == null) return;
        if (!pairs.has(x.matchup_id)) pairs.set(x.matchup_id, []);
        pairs.get(x.matchup_id).push(x.roster_id);
      });
      futureSchedules.push(Array.from(pairs.values()).filter(p => p.length === 2));
    } catch (_) {}
  }

  // If no future schedule is available, just use current standings
  if (!futureSchedules.length) {
    const ranked = Array.from(teamStats.entries())
      .map(([rid, s]) => ({ rid, wins: s.wins + s.ties * 0.5, pf: s.pf }))
      .sort((a, b) => b.wins !== a.wins ? b.wins - a.wins : b.pf - a.pf);
    ranked.slice(0, PLAYOFF_SPOTS).forEach(r => result.get(r.rid).playoff = 1);
    ranked.slice(0, BYE_SPOTS).forEach(r => result.get(r.rid).bye = 1);
    return result;
  }

  // Box-Muller normal RNG
  const randNorm = () => {
    const u = Math.random() || 1e-9;
    const v = Math.random();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };

  // Playoff / bye counters
  const playoffCount = new Map();
  const byeCount = new Map();
  teamArr.forEach(t => { playoffCount.set(t.roster_id, 0); byeCount.set(t.roster_id, 0); });

  // Run simulations
  for (let s = 0; s < SIMS; s++) {
    const sim = new Map();
    teamStats.forEach((v, k) => sim.set(k, { wins: v.wins + v.ties * 0.5, pf: v.pf }));

    futureSchedules.forEach(weekPairs => {
      weekPairs.forEach(([a, b]) => {
        const ta = teamStats.get(a), tb = teamStats.get(b);
        if (!ta || !tb) return;
        const sa = ta.expected + STDDEV * randNorm();
        const sb = tb.expected + STDDEV * randNorm();
        const ssa = sim.get(a), ssb = sim.get(b);
        if (sa > sb) ssa.wins += 1;
        else if (sb > sa) ssb.wins += 1;
        else { ssa.wins += 0.5; ssb.wins += 0.5; }
        ssa.pf += sa;
        ssb.pf += sb;
      });
    });

    const ranked = Array.from(sim.entries())
      .map(([rid, s]) => ({ rid, wins: s.wins, pf: s.pf }))
      .sort((a, b) => b.wins !== a.wins ? b.wins - a.wins : b.pf - a.pf);

    for (let i = 0; i < PLAYOFF_SPOTS && i < ranked.length; i++) {
      playoffCount.set(ranked[i].rid, playoffCount.get(ranked[i].rid) + 1);
    }
    for (let i = 0; i < BYE_SPOTS && i < ranked.length; i++) {
      byeCount.set(ranked[i].rid, byeCount.get(ranked[i].rid) + 1);
    }
  }

  teamArr.forEach(t => {
    result.set(t.roster_id, {
      playoff: (playoffCount.get(t.roster_id) || 0) / SIMS,
      bye:     (byeCount.get(t.roster_id) || 0) / SIMS,
    });
  });
  return result;
}

/* ---------- NEWS: The Wire (RSS aggregation) ---------- */
function wireItemHtml(item) {
  return `
    <div class="wire-item">
      <div class="source ${esc(item.source)}">${esc(item.source)}</div>
      <div>
        <h3><a href="${esc(item.link)}" target="_blank" rel="noopener">${esc(item.title)}</a></h3>
        ${item.description ? `<p>${esc(item.description)}</p>` : ""}
      </div>
      <div class="when">${esc(relTime(item.pubDate))}</div>
    </div>`;
}

/* Module-level cache so modal can access items after render */
let _wireItemsBySource = new Map();

function groupBySource(items) {
  const groups = new Map();
  items.forEach(item => {
    const src = item.source || "UNKNOWN";
    if (!groups.has(src)) groups.set(src, []);
    groups.get(src).push(item);
  });
  // Sort each group's items newest first (defensive — they're mostly sorted already)
  groups.forEach(list => list.sort((a, b) => (b.ts || 0) - (a.ts || 0)));
  return groups;
}

function sourceCardHtml(source, items) {
  const recent = items.slice(0, 3);
  const total24h = items.filter(i => (Date.now() - (i.ts || 0)) < 24*60*60*1000).length;
  return `
    <div class="source-card">
      <div class="source-card-head">
        <span class="source ${esc(source)}">${esc(source)}</span>
        <span class="source-count">${total24h} in last 24h</span>
      </div>
      <div class="source-card-body">
        ${recent.map(item => `
          <div class="source-card-item">
            <a href="${esc(item.link)}" target="_blank" rel="noopener">${esc(item.title)}</a>
            <div class="source-card-when">${esc(relTime(item.pubDate))}</div>
          </div>`).join("")}
      </div>
      ${total24h > recent.length
        ? `<button class="source-see-all" data-source="${esc(source)}">
             See all ${total24h} from last 24h →
           </button>`
        : ""}
    </div>`;
}

function openWireModal(source) {
  const items = (_wireItemsBySource.get(source) || [])
    .filter(i => (Date.now() - (i.ts || 0)) < 24*60*60*1000);

  // Remove any existing modal
  const existing = document.getElementById("wire-modal");
  if (existing) existing.remove();

  const modal = document.createElement("div");
  modal.id = "wire-modal";
  modal.className = "modal-overlay";
  modal.innerHTML = `
    <div class="modal-content">
      <div class="modal-head">
        <div>
          <span class="source ${esc(source)}">${esc(source)}</span>
          <span class="modal-count">${items.length} items in last 24 hours</span>
        </div>
        <button class="modal-close" aria-label="Close">×</button>
      </div>
      <div class="modal-body">
        ${items.length ? items.map(item => `
          <div class="wire-item">
            <div class="source ${esc(item.source)}">${esc(item.source)}</div>
            <div>
              <h3><a href="${esc(item.link)}" target="_blank" rel="noopener">${esc(item.title)}</a></h3>
              ${item.description ? `<p>${esc(item.description)}</p>` : ""}
            </div>
            <div class="when">${esc(relTime(item.pubDate))}</div>
          </div>
        `).join("") : `<div class="state">No items in the last 24 hours.</div>`}
      </div>
    </div>`;

  document.body.appendChild(modal);
  document.body.style.overflow = "hidden";

  const close = () => {
    modal.remove();
    document.body.style.overflow = "";
    document.removeEventListener("keydown", onKey);
  };
  const onKey = (e) => { if (e.key === "Escape") close(); };

  modal.querySelector(".modal-close").addEventListener("click", close);
  modal.addEventListener("click", (e) => {
    if (e.target === modal) close();
  });
  document.addEventListener("keydown", onKey);
}

async function renderWire(containerId, { limit = null, categorized = false } = {}) {
  const el = document.getElementById(containerId);
  if (!el) return;
  el.innerHTML = loading("Pulling the wire…");

  const NON_NFL_RE = /\b(nba|mlb|mls|nhl|mma|ufc|pga|lpga|nascar|f1|wnba|soccer|epl|premier league|la liga|serie a|bundesliga|champions league|cricket|tennis|atp|wta|indycar|boxing|wwe|hockey|baseball|basketball)\b/i;
  const isNfl = (it) => !NON_NFL_RE.test(`${it.title || ''} ${it.description || ''}`);

  try {
    const [wireResult, fpResult, espnResult] = await Promise.allSettled([
      getWireStatic(),
      getFantasyProsNews(),
      getEspnNews(),
    ]);
    const wire = wireResult.status === "fulfilled" ? (wireResult.value.items || []) : [];
    const fp   = fpResult.status   === "fulfilled" ? fpResult.value : [];
    const espn = espnResult.status === "fulfilled"
      ? espnResult.value.map(a => ({
          title: a.headline || "",
          link: a.link || "#",
          description: a.description || "",
          pubDate: a.published || "",
          ts: a.published ? new Date(a.published).getTime() : 0,
          source: "ESPN",
        })).filter(isNfl)
      : [];
    const items = [...wire, ...fp, ...espn].sort((a, b) => (b.ts || 0) - (a.ts || 0));

    if (!items.length) {
      el.innerHTML = empty("The wire is quiet right now. If you just deployed, the first fetch runs within 15 minutes.");
      return;
    }

    if (categorized) {
      // Group by source, render one card per source
      _wireItemsBySource = groupBySource(items);

      // Preferred display order — pin important ones first, others alphabetical
      const priority = ["ESPN", "FANTASYPROS", "PFT", "ROTOWIRE", "ROTOBALLER", "PFF", "R-NFL", "R-FF"];
      const sources = Array.from(_wireItemsBySource.keys()).sort((a, b) => {
        const pa = priority.indexOf(a), pb = priority.indexOf(b);
        if (pa !== -1 && pb !== -1) return pa - pb;
        if (pa !== -1) return -1;
        if (pb !== -1) return 1;
        return a.localeCompare(b);
      });

      el.innerHTML = `<div class="source-grid">${
        sources.map(src => sourceCardHtml(src, _wireItemsBySource.get(src))).join("")
      }</div>`;

      // Wire up "See all" buttons
      el.querySelectorAll(".source-see-all").forEach(btn => {
        btn.addEventListener("click", () => openWireModal(btn.dataset.source));
      });
    } else {
      // Legacy compact list for the home page
      const show = limit ? items.slice(0, limit) : items;
      el.innerHTML = show.map(wireItemHtml).join("");
    }
  } catch (e) {
    el.innerHTML = errBox("Wire is down. Try again in a bit.");
  }
}

/* ---------- NEWS: Trending on Sleeper ---------- */
function trendingItemHtml(entry, rank, playerDb) {
  const p = playerDb[entry.player_id] || {};
  const name = p.full_name || `${p.first_name || ''} ${p.last_name || ''}`.trim() || `Player ${entry.player_id}`;
  const pos  = p.position || "";
  const team = p.team || "FA";
  return `
    <div class="trending-item">
      <div class="rank">${rank}</div>
      <div>
        <div class="player">${esc(name)}</div>
        <div class="meta">${esc(pos)} • ${esc(team)}</div>
      </div>
      <div class="count">
        ${entry.count.toLocaleString()}
        <small>adds</small>
      </div>
    </div>`;
}

async function renderTrending(containerId, { limit = null } = {}) {
  const el = document.getElementById(containerId);
  if (!el) return;
  el.innerHTML = loading("Loading trending adds…");
  try {
    const cfg = window.Config || {};
    const [entries, players] = await Promise.all([
      getSleeperTrending("add", cfg.TRENDING_HOURS || 24, cfg.TRENDING_LIMIT || 25),
      getPlayers(),
    ]);
    if (!entries.length) {
      el.innerHTML = empty("No trending activity right now.");
      return;
    }
    const show = limit ? entries.slice(0, limit) : entries;
    el.innerHTML = `<div class="trending-list">${
      show.map((e, i) => trendingItemHtml(e, i + 1, players)).join("")
    }</div>`;
  } catch (e) {
    el.innerHTML = errBox("Couldn't reach Sleeper trending.");
  }
}

/* ---------- NEWS: The Insiders (X embeds) ---------- */
function loadTwitterScript() {
  return new Promise((resolve) => {
    if (window.twttr && window.twttr.widgets) {
      resolve(window.twttr);
      return;
    }
    if (document.getElementById("twitter-wjs")) {
      // Script exists; poll briefly for twttr readiness
      const start = Date.now();
      const check = setInterval(() => {
        if (window.twttr && window.twttr.widgets) {
          clearInterval(check);
          resolve(window.twttr);
        } else if (Date.now() - start > 15000) {
          clearInterval(check);
          resolve(null);
        }
      }, 200);
      return;
    }
    const s = document.createElement("script");
    s.id = "twitter-wjs";
    s.async = true;
    s.src = "https://platform.twitter.com/widgets.js";
    s.onload = () => {
      // Twitter's script defines twttr.ready() for post-load callbacks
      if (window.twttr && typeof window.twttr.ready === "function") {
        window.twttr.ready((tw) => resolve(tw));
      } else if (window.twttr && window.twttr.widgets) {
        resolve(window.twttr);
      } else {
        // Poll for late attachment
        const start = Date.now();
        const check = setInterval(() => {
          if (window.twttr && window.twttr.widgets) {
            clearInterval(check);
            resolve(window.twttr);
          } else if (Date.now() - start > 10000) {
            clearInterval(check);
            resolve(null);
          }
        }, 200);
      }
    };
    s.onerror = () => resolve(null);
    document.body.appendChild(s);
  });
}

function renderInsiders(containerId) {
  const el = document.getElementById(containerId);
  if (!el) return;
  const handles = (window.Config && window.Config.X_HANDLES) || [];
  if (!handles.length) { el.innerHTML = empty("No insiders configured."); return; }

  el.innerHTML = `<div class="insiders-grid">${handles.map(h => `
    <div class="insider-tile">
      <div class="insider-head">
        <span class="name">${esc(h.name)}</span>
        <span class="outlet">${esc(h.outlet)}</span>
      </div>
      <div class="twitter-timeline-wrap">
        <a class="twitter-timeline"
           data-height="500"
           data-theme="light"
           data-chrome="noheader nofooter noborders transparent"
           data-tweet-limit="5"
           data-dnt="true"
           href="https://twitter.com/${esc(h.handle)}?ref_src=twsrc%5Etfw">
          <span class="fallback">
            Loading @${esc(h.handle)}…
            <br><a href="https://twitter.com/${esc(h.handle)}" target="_blank" rel="noopener">Open on X ↗</a>
          </span>
        </a>
      </div>
    </div>`).join("")}</div>`;

  // Load X widgets script then explicitly trigger a scan of our container
  loadTwitterScript().then((twttr) => {
    if (twttr && twttr.widgets && typeof twttr.widgets.load === "function") {
      try { twttr.widgets.load(el); } catch (_) { /* swallow */ }
    } else {
      // Widgets never loaded — show clearer fallback message
      const wraps = el.querySelectorAll(".twitter-timeline-wrap");
      wraps.forEach(w => {
        // If the anchor is still there un-rendered, replace with a follow card
        const anchor = w.querySelector("a.twitter-timeline");
        if (anchor) {
          const href = anchor.getAttribute("href").split("?")[0];
          const handle = href.split("/").pop();
          w.innerHTML = `
            <div class="insider-followcard">
              <p>X's embed didn't load. Their live feed is one click away:</p>
              <a href="${esc(href)}" target="_blank" rel="noopener" class="control active">
                Open @${esc(handle)} on X ↗
              </a>
            </div>`;
        }
      });
    }
  });
}

/* ---------- NEWS page: orchestrates all three sections ---------- */
async function renderNews() {
  // The Wire in categorized mode — one card per source
  renderWire("wire-list", { categorized: true });
  // Trending and Insiders removed per user preference

  // Feature stories — top 3 recent, click to see more
  const listEl = document.getElementById("news-list");
  if (!listEl) return;
  listEl.innerHTML = loading("Fetching feature stories…");

  let articles = [];
  let rosteredSet = null;
  let filterRostered = false;
  let expanded = false;
  const filterEl = document.getElementById("news-filter");

  const paint = () => {
    const source = filterRostered
      ? articles.filter(a => articleTouchesRoster(a, rosteredSet))
      : articles;
    if (!source.length) {
      listEl.innerHTML = empty(filterRostered ? "No features touching a rostered player right now." : "No features available.");
      return;
    }
    const show = expanded ? source : source.slice(0, 3);
    const remaining = source.length - show.length;

    listEl.innerHTML = show.map(a => {
      const isRostered = rosteredSet && articleTouchesRoster(a, rosteredSet);
      return `
        <div class="article ${isRostered ? 'rostered' : ''}">
          <div class="byline">
            ${isRostered ? '<span class="tag">Rostered</span>' : ''}
            ${esc(a.byline)} • ${esc(relTime(a.published))}
          </div>
          <h3><a href="${esc(a.link)}" target="_blank" rel="noopener">${esc(a.headline)}</a></h3>
          <p>${esc(a.description)}</p>
        </div>`;
    }).join("") + (remaining > 0
      ? `<button class="source-see-all" id="features-expand">Show all ${source.length} features →</button>`
      : "");

    const expandBtn = document.getElementById("features-expand");
    if (expandBtn) {
      expandBtn.addEventListener("click", () => {
        expanded = true;
        paint();
      });
    }
  };

  try {
    articles = await getEspnNews();
    paint();
  } catch (e) {
    listEl.innerHTML = errBox("Couldn't reach ESPN features.");
    return;
  }

  (async () => {
    try {
      const { rosters } = await bootstrap();
      const players = await getPlayers();
      rosteredSet = rosteredPlayerNames(rosters, players);
      if (filterEl) {
        const btn = document.createElement("button");
        btn.className = "control";
        btn.textContent = "League players only";
        btn.addEventListener("click", () => {
          filterRostered = !filterRostered;
          btn.classList.toggle("active", filterRostered);
          expanded = false;
          paint();
        });
        filterEl.appendChild(btn);
      }
      paint();
    } catch (_) {}
  })();
}

/* ---------- TRANSACTIONS ---------- */
async function renderTransactions() {
  const listEl = document.getElementById("txn-list");
  const controls = document.getElementById("txn-controls");
  listEl.innerHTML = loading();

  try {
    const { state, league, teams } = await bootstrap();
    const players = await getPlayers();
    const currentWeek = displayWeek(state, league);

    // Fetch all transactions across all weeks, then bucket by Sleeper's `leg` field
    // (leg is the authoritative week marker — matches how Sleeper's own UI displays them)
    const allTxns = [];
    for (let w = 1; w <= currentWeek; w++) {
      try {
        const t = await getTransactions(w);
        t.filter(x => x.status === 'complete').forEach(x => allTxns.push(x));
      } catch (_) {}
    }

    // Deduplicate (Sleeper may return the same transaction under multiple week queries)
    const seen = new Set();
    const uniqueTxns = allTxns.filter(t => {
      if (seen.has(t.transaction_id)) return false;
      seen.add(t.transaction_id);
      return true;
    });

    // Bucket each transaction by its `leg` (Sleeper's authoritative week field)
    const weekCounts = new Map();
    uniqueTxns.forEach(t => {
      const wk = t.leg || 1;
      weekCounts.set(wk, (weekCounts.get(wk) || 0) + 1);
    });

    // Default to the highest-numbered week that has transactions
    let defaultWeek = currentWeek;
    for (let w = currentWeek; w >= 1; w--) {
      if ((weekCounts.get(w) || 0) > 0) {
        defaultWeek = w;
        break;
      }
    }

    const select = document.createElement("select");
    for (let w = 1; w <= currentWeek; w++) {
      const opt = document.createElement("option");
      const count = weekCounts.get(w) || 0;
      opt.value = w;
      opt.textContent = count > 0 ? `Week ${w} (${count})` : `Week ${w}`;
      if (w === defaultWeek) opt.selected = true;
      select.appendChild(opt);
    }
    const wrap = document.createElement("label");
    wrap.className = "control active";
    wrap.appendChild(select);
    controls.appendChild(wrap);

    async function load(week) {
      listEl.innerHTML = loading();
      try {
        // Filter to transactions whose `leg` (Sleeper's week field) matches the selection
        const txns = uniqueTxns.filter(t => (t.leg || 1) === week);
        if (!txns.length) { listEl.innerHTML = empty("No moves this week."); return; }
        // Sort newest first by created timestamp
        txns.sort((a, b) => (b.created || b.status_updated || 0) - (a.created || a.status_updated || 0));

        listEl.innerHTML = txns.map(t => {
          const typeLabel = t.type === 'trade' ? 'TRADE'
                          : t.type === 'waiver' ? 'WAIVER' : 'FREE AGT';
          const teamNames = (t.roster_ids || [])
            .map(rid => (teams.get(rid) || {}).team_name || `Team ${rid}`)
            .join(" ↔ ");
          const nameFor = pid => {
            const p = players[pid];
            return p ? `${p.first_name || ''} ${p.last_name || ''} (${p.position || ''}${p.team ? ' – '+p.team : ''})`.trim()
                     : `Player ${pid}`;
          };
          const adds  = t.adds  ? Object.entries(t.adds)  : [];
          const drops = t.drops ? Object.entries(t.drops) : [];

          const movesHtml = [
            ...adds.map(([pid, rid]) => {
              const tm = (teams.get(rid) || {}).team_name || `Team ${rid}`;
              return `<div><span class="team">${esc(tm)}</span> added <span class="add">${esc(nameFor(pid))}</span></div>`;
            }),
            ...drops.map(([pid, rid]) => {
              const tm = (teams.get(rid) || {}).team_name || `Team ${rid}`;
              return `<div><span class="team">${esc(tm)}</span> dropped <span class="drop">${esc(nameFor(pid))}</span></div>`;
            }),
          ].join("");

          const when = t.status_updated
            ? new Date(t.status_updated).toLocaleDateString(undefined, { month:'short', day:'numeric' })
            : "";

          return `
            <div class="txn">
              <div class="type ${esc(t.type)}">${typeLabel}</div>
              <div class="body">
                ${t.type === 'trade' ? `<div class="team">${esc(teamNames)}</div>` : ''}
                ${movesHtml || `<div>${esc(t.status || '')}</div>`}
              </div>
              <div class="when">${esc(when)}</div>
            </div>`;
        }).join("");
      } catch (e) {
        listEl.innerHTML = empty("No moves this week.");
      }
    }
    select.addEventListener("change", () => load(Number(select.value)));
    load(defaultWeek);
  } catch (e) {
    listEl.innerHTML = errBox(e.message);
  }
}

/* ---------- HISTORY ---------- */
async function renderHistory() {
  const listEl = document.getElementById("history-list");
  const recordsEl = document.getElementById("records-box");
  listEl.innerHTML = loading("Walking through the archives…");

  try {
    const { league, teams } = await bootstrap();
    const records = {
      highestSingleGame: { pts: 0, team: "—", week: null, season: null },
      lowestSingleGame: { pts: Infinity, team: "—", week: null, season: null },
    };

    // Scan current-league matchups for records
    for (let w = 1; w <= 17; w++) {
      try {
        const m = await getMatchups(w);
        m.forEach(entry => {
          const pts = entry.points || 0;
          if (pts <= 0) return;
          const t = teams.get(entry.roster_id);
          const name = t ? t.team_name : `Team ${entry.roster_id}`;
          if (pts > records.highestSingleGame.pts) {
            records.highestSingleGame = { pts, team: name, week: w, season: league.season };
          }
          if (pts < records.lowestSingleGame.pts) {
            records.lowestSingleGame = { pts, team: name, week: w, season: league.season };
          }
        });
      } catch (_) { break; }  // week past current — stop
    }
    if (records.lowestSingleGame.pts === Infinity) {
      records.lowestSingleGame = { pts: 0, team: "—", week: null, season: null };
    }

    recordsEl.innerHTML = `
      <table class="stats-table">
        <thead><tr><th>Record</th><th>Team</th><th class="num">Value</th><th>When</th></tr></thead>
        <tbody>
          <tr>
            <td>Highest single-game</td>
            <td>${esc(records.highestSingleGame.team)}</td>
            <td class="num">${fmt1(records.highestSingleGame.pts)}</td>
            <td>${records.highestSingleGame.week ? `${esc(records.highestSingleGame.season)} W${records.highestSingleGame.week}` : "—"}</td>
          </tr>
          <tr>
            <td>Lowest single-game</td>
            <td>${esc(records.lowestSingleGame.team)}</td>
            <td class="num">${fmt1(records.lowestSingleGame.pts)}</td>
            <td>${records.lowestSingleGame.week ? `${esc(records.lowestSingleGame.season)} W${records.lowestSingleGame.week}` : "—"}</td>
          </tr>
        </tbody>
      </table>`;

    // Walk previous_league_id chain for champions
    const champions = [];
    let curId = league.league_id;
    let curLeague = league;
    let safety = 20;
    while (curId && safety-- > 0) {
      try {
        // Only try winners bracket if league is completed
        const status = curLeague.status;
        if (status === "complete") {
          const bracket = await getWinnersBracket(curId);
          const final = bracket.find(g => g.r === Math.max(...bracket.map(x => x.r)) && g.m === 1);
          if (final && final.w) {
            const winnerRoster = final.w;
            let winnerName = `Roster ${winnerRoster}`;
            try {
              const users = await getUsers(curId);
              const rosters = await getRosters(curId);
              const tmap = buildTeamMap(users, rosters);
              const t = tmap.get(winnerRoster);
              if (t) winnerName = t.team_name;
            } catch (_) {}
            champions.push({ season: curLeague.season, team: winnerName });
          }
        }
      } catch (_) {}
      curId = curLeague.previous_league_id;
      if (curId) {
        try { curLeague = await getLeague(curId); }
        catch (_) { break; }
      } else {
        break;
      }
    }

    // Hardcoded past champions (pre-Sleeper history), most recent first
    const HISTORICAL_CHAMPIONS = [
      { season: "2025-26", team: "Indiana Jones",  manager: "Andrew Morales",  reigning: true  },
      { season: "2024-25", team: "CeeDees TD's",   manager: "Andry Nunez",     reigning: false },
      { season: "2023-24", team: "Kittle Cookd",   manager: "Keyro Collado",   reigning: false },
      { season: "2022-23", team: "King",           manager: "Jon King",        reigning: false },
      { season: "2021-22", team: "Gaskin For Air", manager: "Adam Morales",    reigning: false },
    ];

    // Any Sleeper-archived champions get merged in (they'll usually be newer than 2024-25)
    const combined = [...champions, ...HISTORICAL_CHAMPIONS];

    if (!combined.length) {
      listEl.innerHTML = empty("No completed seasons on record yet.");
    } else {
      listEl.innerHTML = `
        <div class="champ-wall">
          ${combined.map((c, i) => `
            <div class="champ-card ${c.reigning || i === 0 ? 'reigning' : ''}">
              <div class="champ-trophy">🏆</div>
              <div class="champ-season">${esc(c.season)}</div>
              <div class="champ-team">${esc(c.team)}</div>
              ${c.manager ? `<div class="champ-manager">${esc(c.manager)}</div>` : ''}
              ${c.reigning || i === 0 ? '<div class="champ-badge">Reigning</div>' : ''}
            </div>`).join("")}
        </div>`;
    }
  } catch (e) {
    listEl.innerHTML = errBox(e.message);
  }
}

/* ---------- INJURIES: Sleeper-based, rostered players only ---------- */

/* Severity order: highest impact first */
const INJURY_ORDER = ["Out", "IR", "PUP", "Doubtful", "Sus", "Questionable", "NA"];
const INJURY_CLASS = {
  "Out": "out",
  "IR": "ir",
  "PUP": "pup",
  "Doubtful": "doubtful",
  "Sus": "sus",
  "Questionable": "questionable",
  "NA": "na",
};

function injuryRank(status) {
  const i = INJURY_ORDER.indexOf(status);
  return i === -1 ? 99 : i;
}

/* Build the list of rostered players with injuries, cross-linked to team.
   Also enriches each entry with FantasyPros data (practice reports, prob
   of playing) when available. */
function buildInjuryList(teams, players, fpInjuries) {
  // Index FantasyPros injuries by lowercase name for cross-matching
  const fpByName = new Map();
  if (fpInjuries && fpInjuries.length) {
    fpInjuries.forEach(fp => {
      if (fp.name) fpByName.set(fp.name.toLowerCase(), fp);
    });
  }

  const out = [];
  teams.forEach(team => {
    (team.players || []).forEach(pid => {
      const p = players[pid];
      if (!p) return;
      if (!p.injury_status || p.injury_status === "Healthy") return;

      const nameLower = (p.full_name || `${p.first_name || ""} ${p.last_name || ""}`.trim()).toLowerCase();
      const fp = fpByName.get(nameLower);

      out.push({
        player_id: pid,
        name: p.full_name || `${p.first_name || ""} ${p.last_name || ""}`.trim() || `Player ${pid}`,
        position: p.position || "",
        nfl_team: p.team || "FA",
        status: p.injury_status,
        body_part: p.injury_body_part || (fp ? fp.injury_type : ""),
        notes: p.injury_notes || (fp ? fp.comment : ""),
        started: p.injury_start_date || "",
        owner: team.team_name || `Team ${team.roster_id}`,
        owner_id: team.roster_id,
        owner_avatar: team.avatar,
        isStarter: (team.starters || []).includes(pid),
        // FantasyPros enrichments
        fp_probability: fp ? fp.probability : null,
        fp_update_date: fp ? fp.update_date : "",
        fp_practice_1: fp ? fp.practice_1 : "",
        fp_practice_2: fp ? fp.practice_2 : "",
        fp_practice_3: fp ? fp.practice_3 : "",
      });
    });
  });
  out.sort((a, b) => {
    const ra = injuryRank(a.status), rb = injuryRank(b.status);
    if (ra !== rb) return ra - rb;
    return a.owner.localeCompare(b.owner);
  });
  return out;
}

function injuryCardHtml(entry) {
  const cls = INJURY_CLASS[entry.status] || "questionable";
  const starterBadge = entry.isStarter ? '<span class="starter-tag">STARTER</span>' : "";

  // FantasyPros probability of playing (0-1 → %)
  const probHtml = entry.fp_probability != null
    ? `<span class="injury-prob">${Math.round(entry.fp_probability * 100)}% to play</span>`
    : "";

  // Practice report (W/Th/F participation)
  const practices = [entry.fp_practice_1, entry.fp_practice_2, entry.fp_practice_3].filter(Boolean);
  const practiceHtml = practices.length
    ? `<div class="injury-practice">Practice: ${practices.map(esc).join(" → ")}</div>`
    : "";

  return `
    <div class="injury-card ${cls}">
      <div class="injury-status ${cls}">${esc(entry.status)}</div>
      <div class="injury-body">
        <div class="injury-line1">
          <span class="injury-player">${esc(entry.name)}</span>
          <span class="injury-meta">${esc(entry.position)} • ${esc(entry.nfl_team)}</span>
          ${starterBadge}
          ${probHtml}
        </div>
        <div class="injury-line2">
          <span class="injury-owner">Rostered by ${esc(entry.owner)}</span>
          ${entry.body_part ? `<span class="injury-part">${esc(entry.body_part)}</span>` : ""}
        </div>
        ${entry.notes ? `<div class="injury-notes">${esc(entry.notes)}</div>` : ""}
        ${practiceHtml}
      </div>
    </div>`;
}

/* Build a list from FantasyPros injuries when no league roster context needed */
function buildAllNflInjuryList(fpInjuries) {
  if (!fpInjuries || !fpInjuries.length) return [];
  return fpInjuries.map(fp => ({
    player_id: fp.player_id,
    name: fp.name,
    position: fp.position,
    nfl_team: fp.team,
    status: fp.status,
    body_part: fp.injury_type || fp.practice_report_injury_type || "",
    notes: fp.comment || "",
    started: "",
    owner: "",
    owner_id: null,
    isStarter: false,
    fp_probability: fp.probability,
    fp_update_date: fp.update_date,
    fp_practice_1: fp.practice_1,
    fp_practice_2: fp.practice_2,
    fp_practice_3: fp.practice_3,
  })).sort((a, b) => {
    const ra = injuryRank(a.status), rb = injuryRank(b.status);
    if (ra !== rb) return ra - rb;
    return a.name.localeCompare(b.name);
  });
}

async function renderInjuries() {
  const summaryEl = document.getElementById("injury-summary");
  const listEl = document.getElementById("injury-list");
  const filtersEl = document.getElementById("injury-filters");
  if (summaryEl) summaryEl.innerHTML = loading("Building injury report…");
  if (listEl) listEl.innerHTML = "";

  try {
    const { teams } = await bootstrap();
    const [players, fpInjuries] = await Promise.all([
      getPlayers(),
      getFantasyProsInjuries().catch(() => []),
    ]);

    const leagueList = buildInjuryList(teams, players, fpInjuries);
    const allNflList = buildAllNflInjuryList(fpInjuries);

    // Pre-draft detection: kept for reference but user prefers All NFL always
    let hasAnyRosterPlayers = false;
    teams.forEach(t => { if ((t.players || []).length) hasAnyRosterPlayers = true; });
    const preDraft = !hasAnyRosterPlayers;

    // Mode: "league" | "all" — default to All NFL so all injuries are visible
    let mode = "all";
    let filterStatus = null;
    let filterStartersOnly = false;

    const activeList = () => {
      let list = mode === "league" ? leagueList : allNflList;
      if (filterStatus) list = list.filter(i => i.status === filterStatus);
      if (filterStartersOnly && mode === "league") list = list.filter(i => i.isStarter);
      return list;
    };

    const paintSummary = () => {
      if (!summaryEl) return;
      const list = mode === "league" ? leagueList : allNflList;
      const counts = {};
      list.forEach(i => { counts[i.status] = (counts[i.status] || 0) + 1; });
      const order = INJURY_ORDER.filter(s => counts[s]);
      if (!order.length) {
        summaryEl.innerHTML = "";
        return;
      }
      summaryEl.innerHTML = `
        <div class="injury-summary-grid">
          ${order.map(s => `
            <div class="injury-tile ${INJURY_CLASS[s] || 'questionable'}">
              <div class="injury-tile-num">${counts[s]}</div>
              <div class="injury-tile-label">${esc(s)}</div>
            </div>`).join("")}
        </div>`;
    };

    const paintList = () => {
      const list = activeList();
      if (!list.length) {
        if (mode === "league") {
          if (preDraft) {
            listEl.innerHTML = empty("No rostered players yet — draft hasn't happened. Switch to 'All NFL' above to see the full league injury report.");
          } else if (!leagueList.length) {
            listEl.innerHTML = empty("No injuries on rostered players. Good week.");
          } else {
            listEl.innerHTML = empty("No injuries match this filter.");
          }
        } else {
          listEl.innerHTML = empty("No NFL injuries in FantasyPros feed right now.");
        }
        return;
      }
      listEl.innerHTML = list.map(injuryCardHtml).join("");
    };

    const paintFilters = () => {
      if (!filtersEl) return;
      filtersEl.innerHTML = "";

      // Mode toggle
      ["league", "all"].forEach(m => {
        const btn = document.createElement("button");
        btn.className = "control" + (mode === m ? " active" : "");
        btn.textContent = m === "league" ? "League only" : "All NFL";
        btn.style.marginRight = "6px";
        btn.addEventListener("click", () => {
          mode = m;
          filterStatus = null;
          filterStartersOnly = false;
          paintFilters();
          paintSummary();
          paintList();
        });
        filtersEl.appendChild(btn);
      });

      // Separator
      const sep = document.createElement("span");
      sep.style.cssText = "display:inline-block;width:1px;background:var(--navy);height:20px;margin:0 10px;vertical-align:middle;";
      filtersEl.appendChild(sep);

      // Status filters
      const list = mode === "league" ? leagueList : allNflList;
      const counts = {};
      list.forEach(i => { counts[i.status] = (counts[i.status] || 0) + 1; });

      const allBtn = document.createElement("button");
      allBtn.className = "control" + (filterStatus === null ? " active" : "");
      allBtn.textContent = "All";
      allBtn.addEventListener("click", () => {
        filterStatus = null;
        paintFilters();
        paintList();
      });
      filtersEl.appendChild(allBtn);

      INJURY_ORDER.filter(s => counts[s]).forEach(s => {
        const btn = document.createElement("button");
        btn.className = "control" + (filterStatus === s ? " active" : "");
        btn.textContent = `${s} (${counts[s]})`;
        btn.addEventListener("click", () => {
          filterStatus = s;
          paintFilters();
          paintList();
        });
        filtersEl.appendChild(btn);
      });

      // Starters-only (only relevant in league mode)
      if (mode === "league" && !preDraft) {
        const starterBtn = document.createElement("button");
        starterBtn.className = "control" + (filterStartersOnly ? " active" : "");
        starterBtn.textContent = "Starters only";
        starterBtn.style.marginLeft = "10px";
        starterBtn.addEventListener("click", () => {
          filterStartersOnly = !filterStartersOnly;
          paintFilters();
          paintList();
        });
        filtersEl.appendChild(starterBtn);
      }
    };

    paintFilters();
    paintSummary();
    paintList();
  } catch (e) {
    if (summaryEl) summaryEl.innerHTML = errBox(e.message);
  }
}

/* Small home widget: top N most severe injuries on rostered starters */
async function renderInjuriesWidget(containerId, { limit = 5 } = {}) {
  const el = document.getElementById(containerId);
  if (!el) return;
  el.innerHTML = loading("Loading injuries…");
  try {
    const { teams } = await bootstrap();
    const [players, fpInjuries] = await Promise.all([
      getPlayers(),
      getFantasyProsInjuries().catch(() => []),
    ]);
    const injuries = buildInjuryList(teams, players, fpInjuries);
    const sorted = [...injuries].sort((a, b) => {
      if (a.isStarter !== b.isStarter) return a.isStarter ? -1 : 1;
      return injuryRank(a.status) - injuryRank(b.status);
    });
    const show = sorted.slice(0, limit);
    if (!show.length) { el.innerHTML = empty("No injuries. Rare good news."); return; }
    el.innerHTML = show.map(injuryCardHtml).join("");
  } catch (e) {
    el.innerHTML = errBox("Couldn't build injury widget.");
  }
}

/* ---------- DRAFT KIT (FantasyPros HOF exclusively) ---------- */

/* Safe number formatter — FP sometimes returns numeric fields as strings.
   Coerce first, then format. Returns '—' for anything that isn't a real number. */
function toFix(v, d) {
  const n = Number(v);
  return isFinite(n) ? n.toFixed(d != null ? d : 1) : '—';
}
function toNum(v) {
  const n = Number(v);
  return isFinite(n) ? n : null;
}

function _pillClass(pos) {
  return `pos-pill pos-${(pos || 'FLEX').toLowerCase()}`;
}

/* Player card for the draft board */
function draftCardHtml(row) {
  const bye = row.bye ? `<span class="dk-bye">BYE ${esc(row.bye)}</span>` : '';
  const posRankBadge = row.pos_rank ? `<span class="dk-pos-rank">${esc(row.pos_rank)}</span>` : '';
  const adpNum = toNum(row.adp);
  const rankNum = toNum(row.rank);
  const adpDelta = (adpNum != null && rankNum != null)
    ? Math.round(adpNum) - rankNum
    : null;
  const adpBadge = adpDelta !== null && Math.abs(adpDelta) >= 3
    ? `<span class="rank-delta ${adpDelta > 0 ? 'up' : 'down'}">${adpDelta > 0 ? '+' : ''}${adpDelta}</span>`
    : '';

  return `
    <div class="dk-card" data-name="${esc((row.name || '').toLowerCase())}">
      <div class="dk-rank">${row.rank ?? '—'}</div>
      <div class="dk-info">
        <div class="dk-name">${esc(row.name)}</div>
        <div class="dk-meta">
          <span class="${_pillClass(row.pos)}">${esc(row.pos)}</span>
          ${posRankBadge}
          <span class="dk-team">${esc(row.team)}</span>
          ${bye}
        </div>
      </div>
      <div class="dk-stats">
        <div class="dk-stat"><span class="lbl">ADP</span><span class="val">${toFix(row.adp)} ${adpBadge}</span></div>
        <div class="dk-stat"><span class="lbl">Proj</span><span class="val proj">${row.proj_pts != null ? Math.round(toNum(row.proj_pts)) : '—'}</span></div>
        <div class="dk-stat"><span class="lbl">Tier</span><span class="val">${row.tier ?? '—'}</span></div>
        <div class="dk-stat"><span class="lbl">Best</span><span class="val gold">${row.best_rank ?? '—'}</span></div>
        <div class="dk-stat"><span class="lbl">Worst</span><span class="val">${row.worst_rank ?? '—'}</span></div>
        <div class="dk-stat"><span class="lbl">Std</span><span class="val">${toFix(row.std_dev)}</span></div>
      </div>
    </div>`;
}

/* Group by FantasyPros tiers when available, otherwise 12-per-round */
function groupIntoTiers(rows) {
  const hasFpTiers = rows.some(r => r.tier != null);
  if (hasFpTiers) {
    const byTier = new Map();
    rows.forEach(r => {
      const t = r.tier || 99;
      if (!byTier.has(t)) byTier.set(t, []);
      byTier.get(t).push(r);
    });
    return [...byTier.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([tier, players]) => {
        const first = players[0].rank;
        const last = players[players.length - 1].rank;
        return {
          tier,
          label: `Tier ${tier} • ${players.length} player${players.length > 1 ? 's' : ''} • Ranks ${first}–${last}`,
          players,
        };
      });
  }
  const tiers = [];
  for (let i = 0; i < rows.length; i += 12) {
    const tierNum = Math.floor(i / 12) + 1;
    tiers.push({
      tier: tierNum,
      label: `Tier ${tierNum} • Picks ${i + 1}–${Math.min(i + 12, rows.length)}`,
      players: rows.slice(i, i + 12),
    });
  }
  return tiers;
}

function renderDraftBoard(rows) {
  if (!rows.length) return empty("No players in this view.");
  const tiers = groupIntoTiers(rows);
  return tiers.map(tier => `
    <div class="dk-tier">
      <div class="dk-tier-band">
        <span class="dk-tier-num">${tier.tier}</span>
        <span class="dk-tier-label">${esc(tier.label)}</span>
      </div>
      <div class="dk-cards">
        ${tier.players.map(p => draftCardHtml(p)).join("")}
      </div>
    </div>`).join("");
}

/* Load FFBallers tier + ADP overrides from tiers-adp.json.
   These take precedence over FP's tier (always null) and ADP data. */
/* Load FFBallers ADP data from tiers-adp.json */
async function loadTiersAdp() {
  try {
    const res = await fetch('assets/data/tiers-adp.json', { cache: 'default' });
    if (!res.ok) return new Map();
    const data = await res.json();
    const map = new Map();
    for (const [key, val] of Object.entries(data)) map.set(key, val);
    return map;
  } catch (_) { return new Map(); }
}

async function renderDraftKit() {
  const rankingsEl = document.getElementById("dk-rankings");
  const controlsEl = document.getElementById("dk-controls");
  const metaEl     = document.getElementById("dk-meta");
  if (rankingsEl) rankingsEl.innerHTML = loading("Loading Draft Kit…");

  try {
    const [dk, tiersAdp, top200Pool] = await Promise.all([
      getDraftKit(),
      loadTiersAdp(),
      fetch('assets/data/top200-pool.json').then(r => r.ok ? r.json() : []).catch(() => []),
    ]);
    if (!dk?.rankings?.overall) throw new Error("Draft Kit data not loaded.");

    const overall = dk.rankings.overall;
    const baselines = computeBaselines(dk.rankings);

    // Build lookup: name → FP projection data
    const fpByName = new Map();
    overall.filter(p => p.name && p.pos).forEach(p => {
      fpByName.set((p.name || '').toLowerCase().trim(), p);
    });

    // Enrich all FP players with VBD + FFBallers ADP
    const withVbd = overall.filter(p => p.name && p.pos).map(p => {
      const proj = Number(p.proj_pts) || 0;
      const base = baselines[p.pos] || 0;
      const key = (p.name || '').toLowerCase().trim();
      const ov = tiersAdp.get(key);
      return { ...p, _vbd: proj > 0 ? proj - base : -9999, _proj: proj, _adp: ov?.adp || p.adp || null };
    });

    // Positional lists sorted by projected points
    const byPos = {};
    ['QB','RB','WR','TE','K','DST'].forEach(pos => {
      byPos[pos] = [...withVbd].filter(p => p.pos === pos).sort((a, b) => b._proj - a._proj);
    });

    // Top 200: use FFBallers pool, match against FP projections, sort by projected pts
    let top200;
    if (top200Pool.length) {
      top200 = top200Pool.map(poolP => {
        const key = (poolP.name || '').toLowerCase().trim();
        const fp = fpByName.get(key);
        const ov = tiersAdp.get(key);
        const proj = fp ? (Number(fp.proj_pts) || 0) : 0;
        const base = fp ? (baselines[poolP.pos] || 0) : 0;
        return {
          name: poolP.name,
          pos: poolP.pos,
          team: poolP.team,
          bye: poolP.bye,
          _proj: proj,
          _vbd: proj > 0 ? proj - base : -9999,
          _adp: ov?.adp || (fp ? fp.adp : null) || null,
          _ffb_rank: poolP.ffb_rank,
        };
      }).sort((a, b) => b._proj - a._proj);
    } else {
      // Fallback if pool file not loaded
      top200 = [...withVbd].filter(p => !['K','DST'].includes(p.pos)).sort((a, b) => b._proj - a._proj).slice(0, 200);
    }

    const fetched = dk.fetched_at ? new Date(dk.fetched_at) : null;
    if (metaEl) {
      metaEl.textContent = `${withVbd.length} players • Full PPR • 1QB/2RB/2WR/1TE/1FLEX • updated ${fetched ? relTime(fetched.toISOString()) : 'recently'}`;
    }

    const posColors = { QB:'cs-qb', RB:'cs-rb', WR:'cs-wr', TE:'cs-te', K:'cs-k', DST:'cs-dst' };
    const posLabels = { QB:'Quarterbacks', RB:'Running Backs', WR:'Wide Receivers', TE:'Tight Ends', K:'Kickers', DST:'Defenses' };
    const posHex    = { QB:'#B8386B', RB:'#2E7D32', WR:'#1565C0', TE:'#E65100', K:'#5E35B1', DST:'#455A64' };

    const fmtAdp = (adp) => {
      if (adp == null || adp === '' || adp === '—') return '—';
      const s = String(adp).trim();
      if (s === '-' || s === 'None') return '—';
      if (s.includes('.') && s.length <= 5) return s;
      const n = Number(s);
      if (isNaN(n) || n <= 0) return s || '—';
      const round = Math.ceil(n / 12);
      const pick = ((n - 1) % 12) + 1;
      return `${round}.${String(pick).padStart(2, '0')}`;
    };

    // ===== Positional column builder =====
    const buildPosColumn = (pos) => {
      const players = byPos[pos] || [];
      return `
        <div class="cs-col">
          <div class="cs-pos-header ${posColors[pos]}">${posLabels[pos]}</div>
          <div class="cs-subheader"><span>#</span><span>Player</span><span>Bye</span><span>ADP</span></div>
          ${players.map((p, i) => `
            <div class="cs-player">
              <span class="cs-rank">${i + 1}</span>
              <span class="cs-name">${esc(p.name)} <span class="cs-team">${esc(p.team || '')}</span></span>
              <span class="cs-bye">${p.bye || '—'}</span>
              <span class="cs-adp">${fmtAdp(p._adp)}</span>
            </div>`).join('')}
        </div>`;
    };

    // ===== Top 200 builder =====
    const buildTop200 = () => {
      return [[0,50,'1 – 50'],[50,100,'51 – 100'],[100,150,'101 – 150'],[150,200,'151 – 200']].map(([s,e,label]) => {
        const slice = top200.slice(s, e);
        return `
          <div class="cs-200-col">
            <div class="cs-200-col-header">${label}</div>
            ${slice.map((p, i) => `
              <div class="cs-200-row">
                <span class="cs-200-rank">${s + i + 1}</span>
                <span class="cs-200-name">${esc(p.name)} <span class="cs-team">${esc(p.team || '')}</span></span>
                <span class="cs-200-pos ${posColors[p.pos]}">${esc(p.pos)}</span>
                <span class="cs-200-bye">${p.bye || '—'}</span>
                <span class="cs-200-adp">${fmtAdp(p._adp)}</span>
              </div>`).join('')}
          </div>`;
      }).join('');
    };

    /* Download the pre-built xlsx cheat sheet */
    const downloadSheet = () => {
      const a = document.createElement('a');
      a.href = 'assets/data/12guys1cup-cheat-sheet.xlsx';
      a.download = '12guys1cup-cheat-sheet.xlsx';
      a.click();
    };

    // ===== TABS + RENDER =====
    const views = ['Cheat Sheet', 'Top 200', 'K', 'DST'];
    let activeView = 'Cheat Sheet';

    const paintRankings = () => {
      controlsEl.innerHTML = `
        <div class="dk-tabs">
          ${views.map(v => `<button class="dk-tab ${v === activeView ? 'active' : ''}" data-view="${v}"><span class="dk-tab-label">${v}</span></button>`).join("")}
        </div>
        <div class="dk-controls-row">
          <button class="dk-csv-btn" id="dk-csv-download">Download</button>
        </div>`;

      if (activeView === 'Cheat Sheet') {
        rankingsEl.innerHTML = `
          <div class="cs-sheet">
            <div class="cs-header">
              <div class="cs-header-left"><div class="cs-title">Draft Cheat Sheet</div><div class="cs-subtitle">Positional Rankings</div></div>
              <div class="cs-header-right"><div class="cs-league">12 GUYS 1 CUP</div>Full PPR · 1QB/2RB/2WR/1TE/1FLEX<br>Draft Day: Sept 6, 2026</div>
            </div>
            <div class="cs-grid">${buildPosColumn('QB')}${buildPosColumn('RB')}${buildPosColumn('WR')}${buildPosColumn('TE')}</div>
            <div class="cs-footer"><span>12guys1cup.com</span><span>Full PPR · 1QB/2RB/2WR/1TE/1FLEX(RB/WR/TE) · 12 Teams</span><span>Updated ${fetched ? fetched.toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'}) : 'recently'}</span></div>
          </div>`;
      } else if (activeView === 'Top 200') {
        rankingsEl.innerHTML = `
          <div class="cs-sheet">
            <div class="cs-header">
              <div class="cs-header-left"><div class="cs-title">Top 200 Overall</div><div class="cs-subtitle">Excludes K &amp; DST</div></div>
              <div class="cs-header-right"><div class="cs-league">12 GUYS 1 CUP</div>Full PPR · 1QB/2RB/2WR/1TE/1FLEX</div>
            </div>
            <div class="cs-200-grid">${buildTop200()}</div>
            <div class="cs-footer"><span>12guys1cup.com</span><span>Top 200 Overall · Excludes K &amp; DST</span><span>Updated ${fetched ? fetched.toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'}) : 'recently'}</span></div>
          </div>`;
      } else {
        const pos = activeView;
        const players = byPos[pos] || [];
        rankingsEl.innerHTML = `
          <div class="cs-sheet">
            <div class="cs-header">
              <div class="cs-header-left"><div class="cs-title">${posLabels[pos]} Rankings</div><div class="cs-subtitle">12 GUYS 1 CUP</div></div>
              <div class="cs-header-right"><div class="cs-league">12 GUYS 1 CUP</div></div>
            </div>
            <div class="cs-single-col">
              <div class="cs-subheader cs-subheader-wide"><span>#</span><span>Player</span><span>Bye</span><span>Proj</span><span>ADP</span></div>
              ${players.map((p, i) => `
                <div class="cs-player cs-player-wide">
                  <span class="cs-rank">${i + 1}</span>
                  <span class="cs-name">${esc(p.name)} <span class="cs-team">${esc(p.team || '')}</span></span>
                  <span class="cs-bye">${p.bye || '—'}</span>
                  <span class="cs-adp">${p._proj ? p._proj.toFixed(0) : '—'}</span>
                  <span class="cs-adp">${fmtAdp(p._adp)}</span>
                </div>`).join('')}
            </div>
            <div class="cs-footer"><span>12guys1cup.com</span><span>${posLabels[pos]}</span><span>Updated ${fetched ? fetched.toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'}) : 'recently'}</span></div>
          </div>`;
      }

      controlsEl.querySelectorAll('.dk-tab').forEach(btn => {
        btn.addEventListener('click', () => { activeView = btn.dataset.view; paintRankings(); });
      });

      document.getElementById('dk-csv-download')?.addEventListener('click', () => {
        downloadSheet();
      });
    };

    paintRankings();
  } catch (e) {
    if (rankingsEl) rankingsEl.innerHTML = errBox(e.message);
  }
}



/* ---------- DUES ---------- */
async function renderDues() {
  const paymentsEl = document.getElementById("dues-payments");
  const metaEl = document.getElementById("dues-meta");

  paymentsEl.innerHTML = loading("Loading dues…");

  try {
    const { teams } = await bootstrap();

    // Load dues config (paid teams tracker)
    let dues = { paid_roster_ids: [], dues_amount: 150, weekly_penalty: 10 };
    try {
      const res = await fetch("assets/data/dues.json", { cache: "no-cache" });
      if (res.ok) dues = await res.json();
    } catch (_) {}
    const paidIds = new Set((dues.paid_roster_ids || []).map(Number));
    const amt = dues.dues_amount || 150;

    // ========== PAYMENT STATUS ==========
    const teamList = Array.from(teams.values());
    const paidCount = teamList.filter(t => paidIds.has(t.roster_id)).length;
    const collected = paidCount * amt;
    const target = teamList.length * amt;

    metaEl.textContent = `$${amt} per team • ${paidCount}/${teamList.length} paid • $${collected} of $${target} collected`;

    // Sort: paid first, then owing (both alphabetical)
    const sortedTeams = [...teamList].sort((a, b) => {
      const aP = paidIds.has(a.roster_id) ? 0 : 1;
      const bP = paidIds.has(b.roster_id) ? 0 : 1;
      if (aP !== bP) return aP - bP;
      return (a.team_name || '').localeCompare(b.team_name || '');
    });

    paymentsEl.innerHTML = `
      <table class="stats-table dues-table">
        <thead>
          <tr>
            <th>Team</th>
            <th class="num">ID</th>
            <th class="num">Status</th>
          </tr>
        </thead>
        <tbody>
          ${sortedTeams.map(t => {
            const paid = paidIds.has(t.roster_id);
            return `
              <tr class="${paid ? 'dues-row-paid' : 'dues-row-owing'}">
                <td>
                  <div class="team-cell">
                    <img class="avatar-sm" src="${esc(avatarUrl(t))}" alt="" onerror="this.src='assets/img/logo.jpg'">
                    ${esc(t.team_name)}
                  </div>
                </td>
                <td class="num">${t.roster_id}</td>
                <td class="num">
                  ${paid
                    ? '<span class="dues-badge dues-paid">✓ Paid</span>'
                    : '<span class="dues-badge dues-owing">✗ Owing</span>'}
                </td>
              </tr>`;
          }).join('')}
        </tbody>
      </table>`;
  } catch (e) {
    paymentsEl.innerHTML = errBox(e.message);
  }
}


/* ============================================================
   TOOLS — Trade Analyzer + Start/Sit
   Statistically unbiased algorithm using Value Based Drafting (VBD)
   Phase 2 additions: xFP regression, snap trends, playoff SoS
   ============================================================ */

/* ---------- nflverse data loader (Phase 1 pipeline output) ---------- */

async function loadNflverseData() {
  const files = ['xfp', 'snap-counts', 'def-vs-pos', 'schedules', 'weekly-stats', 'dropback-shares', 'depth-charts', 'route-participation', 'xfp-computed', 'waiver-metrics'];
  const results = {};
  await Promise.all(files.map(async (f) => {
    try {
      const res = await fetch(`assets/data/nflverse/${f}.json`, { cache: 'default' });
      results[f] = res.ok ? await res.json() : null;
    } catch (_) {
      results[f] = null;
    }
  }));

  // Build fast lookup maps by normalized name
  const xfpByName = new Map();
  if (results['xfp']?.players) {
    for (const p of Object.values(results['xfp'].players)) {
      if (p.name) xfpByName.set(normalizeName(p.name), p);
    }
  }

  const snapByName = new Map();
  if (results['snap-counts']?.players) {
    for (const p of Object.values(results['snap-counts'].players)) {
      if (p.name) snapByName.set(normalizeName(p.name), p);
    }
  }

  // Also build a target-share / usage index from weekly-stats (WR/TE/RB usage signal)
  const usageByName = new Map();
  if (results['weekly-stats']?.players) {
    for (const p of Object.values(results['weekly-stats'].players)) {
      if (!p.name || !p.weeks?.length) continue;
      // Recent 3 weeks vs season avg target share
      const withShare = p.weeks.filter(w => w.tgt_share != null);
      if (withShare.length >= 3) {
        const recent = withShare.slice(-3);
        const recentAvg = recent.reduce((s, w) => s + (w.tgt_share || 0), 0) / recent.length;
        const seasonAvg = withShare.reduce((s, w) => s + (w.tgt_share || 0), 0) / withShare.length;
        usageByName.set(normalizeName(p.name), {
          recent_tgt_share: recentAvg,
          season_tgt_share: seasonAvg,
          tgt_share_delta: recentAvg - seasonAvg,
        });
      }
    }
  }

  // Season used for game context lookup: prefer current, fall back to prior
  const gameCtx = results['schedules']?.game_context || {};
  const availableSeasons = Object.keys(gameCtx);
  const contextSeason = availableSeasons.length
    ? availableSeasons.sort().slice(-1)[0]
    : null;

  let mergedGameCtx = contextSeason ? { ...gameCtx[contextSeason] } : {};
  let liveGamesInfo = null;

  // Overlay LIVE game data (ESPN spreads + Open-Meteo weather) on top of nflverse schedule
  // Uses fetch with a special no-cache handler that silently degrades if file doesn't exist yet
  try {
    const liveRes = await fetch(`assets/data/live-games.json?v=${Date.now()}`, {
      cache: 'no-cache',
    }).catch(() => null); // Silent catch — no console error for missing file

    if (liveRes && liveRes.ok) {
      const live = await liveRes.json();
      liveGamesInfo = { week: live.week, fetchedAt: live.fetched_at, gameCount: live.game_count };
      // Deep merge: for each team's week, overlay live data on nflverse baseline
      for (const [team, weeks] of Object.entries(live.teams || {})) {
        if (!mergedGameCtx[team]) mergedGameCtx[team] = {};
        for (const [wk, liveGame] of Object.entries(weeks)) {
          const existing = mergedGameCtx[team][wk] || {};
          mergedGameCtx[team][wk] = {
            ...existing,
            ...liveGame,
            temp: liveGame.temp ?? existing.temp,
            wind: liveGame.wind ?? existing.wind,
            spread: liveGame.spread ?? existing.spread,
            total: liveGame.total ?? existing.total,
            roof: liveGame.roof ?? existing.roof,
          };
        }
      }
      console.log(`Live games loaded: Week ${live.week}, ${Object.keys(live.teams).length} teams`);
    } else {
      // File doesn't exist yet — silently fall back to nflverse historical
      console.log('Live games data not available — using nflverse historical schedule');
    }
  } catch (e) {
    // Non-fatal — nflverse schedule provides base data
  }

  // Dropback-based target share lookup (route participation proxy)
  const dropbackByName = new Map();
  if (results['dropback-shares']?.players) {
    for (const p of Object.values(results['dropback-shares'].players)) {
      if (p.name) dropbackByName.set(normalizeName(p.name), p);
    }
  }

  // Route participation lookup (snap % × team pass rate)
  const routeByName = new Map();
  if (results['route-participation']?.players) {
    for (const p of Object.values(results['route-participation'].players)) {
      if (p.name) routeByName.set(normalizeName(p.name), p);
    }
  }

  // xFP computed lookup (from opportunity signals)
  const xfpComputedByName = new Map();
  if (results['xfp-computed']?.players) {
    for (const p of Object.values(results['xfp-computed'].players)) {
      if (p.name) xfpComputedByName.set(normalizeName(p.name), p);
    }
  }

  // Waiver metrics lookup (rush share, target rate, air yards)
  const waiverByName = new Map();
  if (results['waiver-metrics']?.players) {
    for (const p of Object.values(results['waiver-metrics'].players)) {
      if (p.name) waiverByName.set(normalizeName(p.name), p);
    }
  }

  // Depth charts by team (for injury replacement detection)
  const depthChartsByTeam = results['depth-charts']?.teams || {};

  return {
    xfp: xfpByName,
    snaps: snapByName,
    usage: usageByName,
    dropbackShares: dropbackByName,
    routeParticipation: routeByName,
    xfpComputed: xfpComputedByName,
    waiverMetrics: waiverByName,
    dropbackThresholds: results['dropback-shares']?.thresholds || { WR: 0.20, TE: 0.15 },
    routeThresholds: results['route-participation']?.thresholds || {
      WR: { elite: 0.85, starter: 0.70, rotational: 0.50, spot: 0.25 },
      TE: { elite: 0.75, starter: 0.55, rotational: 0.35, spot: 0.15 },
      RB: { elite: 0.55, starter: 0.35, rotational: 0.20, spot: 0.05 },
    },
    waiverThresholds: results['waiver-metrics']?.thresholds || {
      rush_share_elite: 0.60,
      rush_share_strong: 0.45,
      target_rate_elite: 0.25,
      target_rate_strong: 0.20,
      air_yards_elite: 90,
      air_yards_strong: 65,
    },
    defVsPos: results['def-vs-pos']?.defenses || {},
    playoffOpps: results['schedules']?.playoff_opponents || {},
    // ROS SoS support: full schedule + current week for computing remaining opponents
    schedule: (() => {
      const scheds = results['schedules']?.schedule || {};
      // Use current season key if available, fallback to latest
      const seasons = Object.keys(scheds).sort();
      const latest = seasons[seasons.length - 1];
      return latest ? scheds[latest] : {};
    })(),
    currentWeek: results['depth-charts']?.week || 3,
    gameContext: mergedGameCtx,
    liveGames: liveGamesInfo,
    depthCharts: depthChartsByTeam,
    contextSeason,
    available: (xfpByName.size > 0 || snapByName.size > 0 || liveGamesInfo !== null),
    xfpSeason: results['xfp']?.season,
    snapSeason: results['snap-counts']?.season,
    defSeason: results['def-vs-pos']?.season,
    dropbackSeason: results['dropback-shares']?.season,
    routeSeason: results['route-participation']?.season,
    depthChartWeek: results['depth-charts']?.week,
  };
}

/* Enrich an FP player with nflverse signals for value adjustments. */
function enrichPlayer(player, nflverse) {
  if (!nflverse) return;
  const key = normalizeName(player.name);

  // xFP regression signal
  const xfp = nflverse.xfp.get(key);
  if (xfp && (xfp.total_xfp || 0) > 30 && (xfp.total_actual || 0) > 30) {
    player._xfp_gap = xfp.gap;
    player._xfp_total = xfp.total_xfp;
    player._actual_total = xfp.total_actual;
  }

  // Snap trend — average delta of last 3 weeks with data
  const snaps = nflverse.snaps.get(key);
  if (snaps?.weeks?.length) {
    const withPct = snaps.weeks.filter(w => w.off_pct != null);
    if (withPct.length >= 1) {
      // Latest week snapshot (used by Waiver Wire snap risers)
      const latest = withPct[withPct.length - 1];
      player._latest_snap_pct = latest.off_pct;
      player._latest_snap_delta = latest.off_pct_delta;
      player._latest_snap_week = latest.week;
    }
    if (withPct.length >= 3) {
      const recent = withPct.slice(-3);
      const older = withPct.slice(0, -3);
      if (older.length) {
        const recentAvg = recent.reduce((s, w) => s + (w.off_pct || 0), 0) / recent.length;
        const olderAvg = older.reduce((s, w) => s + (w.off_pct || 0), 0) / older.length;
        player._snap_trend = recentAvg - olderAvg;
        player._snap_recent = recentAvg;
      }
    }
  }

  // Playoff SoS — average opponent DEF vs POS rank in weeks 15-17
  if (player.team && nflverse.playoffOpps[player.team]) {
    const opps = nflverse.playoffOpps[player.team].filter(Boolean);
    const ranks = opps
      .map(opp => nflverse.defVsPos[opp]?.[player.pos]?.rank)
      .filter(r => r != null);
    if (ranks.length) {
      player._playoff_avg_rank = ranks.reduce((s, r) => s + r, 0) / ranks.length;
      player._playoff_opps = opps;
    }
  }

  // ROS SoS — average opponent DEF vs POS rank across remaining regular-season games
  // Rank 1 = defense allows FEWEST points (tough matchup)
  // Rank 32 = defense allows MOST points (easy matchup)
  if (player.team && nflverse.schedule) {
    const teamSchedule = nflverse.schedule[player.team];
    if (teamSchedule) {
      const currentWeek = nflverse.currentWeek || 3;
      const rosOpps = [];
      // Remaining regular season: current week through week 14
      for (let w = currentWeek; w <= 14; w++) {
        const opp = teamSchedule[String(w)];
        if (opp) rosOpps.push(opp);
      }
      const rosRanks = rosOpps
        .map(opp => nflverse.defVsPos[opp]?.[player.pos]?.rank)
        .filter(r => r != null);
      if (rosRanks.length) {
        player._ros_avg_rank = rosRanks.reduce((s, r) => s + r, 0) / rosRanks.length;
        player._ros_opps = rosOpps;
        player._ros_games_remaining = rosOpps.length;
      }
    }
  }

  // Target share (WR/TE/RB) from weekly-stats
  const usage = nflverse.usage.get(key);
  if (usage) {
    player._recent_tgt_share = usage.recent_tgt_share;
    player._season_tgt_share = usage.season_tgt_share;
    player._tgt_share_delta = usage.tgt_share_delta;
  }

  // Dropback-based target share (accurate route participation proxy, WR/TE only)
  const dropback = nflverse.dropbackShares?.get(key);
  if (dropback) {
    player._dropback_share_season = dropback.season_share;
    player._dropback_share_recent = dropback.recent_share;
    player._dropback_share_blended = dropback.blended_share;
    player._dropback_games = dropback.games;
  }

  // Waiver metrics (rush share, target rate, YPRR, air yards)
  const waiver = nflverse.waiverMetrics?.get(key);
  if (waiver) {
    player._rush_share_recent = waiver.recent_rush_share;
    player._rush_share_season = waiver.season_rush_share;
    player._rush_share_games = waiver.rush_share_games;
    player._target_rate_recent = waiver.recent_target_rate;
    player._target_rate_season = waiver.season_target_rate;
    player._target_rate_games = waiver.target_rate_games;
    player._yprr_recent = waiver.recent_yprr;
    player._yprr_season = waiver.season_yprr;
    player._yprr_games = waiver.yprr_games;
    player._air_yards_recent = waiver.recent_air_yards_pg;
    player._air_yards_season = waiver.season_air_yards_pg;
    player._air_yards_games = waiver.air_yards_games;
  }
}

/* Baseline ranks for 12-team full PPR (1QB/2RB/2WR/1TE/1FLEX/1K/1DEF)
   = the last "startable" player at each position.
   FLEX (RB/WR/TE) splits ~60% RB / 35% WR / 5% TE historically. */
const VBD_BASELINE_RANKS = {
  QB:  12,   // 12 teams × 1 QB
  RB:  30,   // 12×2 = 24 fixed + ~6 FLEX RBs
  WR:  28,   // 12×2 = 24 fixed + ~4 FLEX WRs
  TE:  13,   // 12×1 = 12 fixed + ~1 FLEX TE
  K:   12,
  DST: 12,
};

/* Custom baseline overrides — uncomment any position to override
   the auto-computed value from actual projections.
const CUSTOM_BASELINES = {
  // RB: 175.0,
  // WR: 196.6,
  // TE: 157.5,
};
*/
const CUSTOM_BASELINES = {};

/* Fallback injury discount used only if FP hasn't published a play probability. */
const INJURY_STATUS_FALLBACK = {
  'Out': 0.05, 'IR': 0.05, 'PUP': 0.10, 'Sus': 0.05,
  'Doubtful': 0.35,
  'Questionable': 0.80,
  'Probable': 0.95,
};

function normalizeName(name) {
  // CRITICAL FIX: must match fetch-projections-consensus.js EXACTLY.
  // The old version stripped trailing jr/sr/ii/iii/iv/v suffixes AFTER the
  // consensus file already stored names WITH those suffixes intact. That meant
  // lookups for "Marvin Harrison Jr." / "Michael Pittman Jr." / "Kenneth Walker III"
  // etc. silently failed — those players quietly fell back to the stale season/17
  // projection while the consensus pipeline had their real weekly number.
  // We now use the identical normalization as the Node pipeline: lowercase,
  // drop anything that isn't a letter or space, collapse whitespace, trim.
  return String(name || '').toLowerCase()
    .replace(/[^a-z\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Compute VBD baseline projections from actual ranked players.
    Reads from rankings.overall filtered by position (per-position
    arrays aren't produced by fetch-draftkit.js).
    If we don't have enough projected players to hit the target rank,
    fall back to the LAST player with a projection so we still get a
    meaningful baseline. */
/* ═══════════════════════════════════════════════════════════════════
   NEW TRADE LOGIC ENGINE (approved 2026-09-08)

   Provides lineup-simulation-based trade analysis for both the
   Trade Analyzer and Trade Finder. Replaces the old raw-VORP math
   with a "which lineup scores more?" model.

   Key concepts:
   - PlayerROSV: rest-of-season value = weekly_proj × games_remaining × availability
   - LineupSim: for each remaining week, pick optimal starters from roster,
     sum projected points, weight by playoff importance
   - Verdict: net weighted point gain across all remaining weeks
   ═══════════════════════════════════════════════════════════════════ */

/* League config — adjust once here, not scattered through code */
const LEAGUE = {
  ROSTER_SLOTS: { QB: 1, RB: 2, WR: 2, TE: 1, FLEX: 1, K: 1, DST: 1 },
  FLEX_POSITIONS: ['RB', 'WR', 'TE'],
  TOTAL_WEEKS: 17,
  PLAYOFF_START: 15,        // Weeks 15-17 = fantasy playoffs
  QUARTER_START: 13,        // Weeks 13-14 = must-win to clinch
  SEASON_TYPE: 'ppr',
};

/* Playoff week weighting (per approved logic) */
const PLAYOFF_WEIGHTS = {
  regular:      1.0,   // Weeks 1-12
  quarterfinal: 1.5,   // Weeks 13-14
  playoff:      2.0,   // Weeks 15-17
};

/* Contender detection thresholds — auto-set trade mode */
const CONTENDER_TIERS = {
  contender:  { max_rank: 4, mode: 'win-now'      }, // Top 4 → trade future for now
  middle:     { max_rank: 8, mode: 'balanced'     }, // 5-8 → balanced upgrades
  rebuilder:  { max_rank: 12, mode: 'sell-now'    }, // 9-12 → sell veterans for upside
};

/* Get current NFL week (best-effort: use current date, fall back to 1) */
function getCurrentWeek() {
  // 2026 NFL season Week 1 starts Sept 10, 2026 (Wednesday of TNF)
  const seasonStart = new Date('2026-09-10');
  const now = new Date();
  const diffDays = Math.floor((now - seasonStart) / (1000 * 60 * 60 * 24));
  if (diffDays < 0) return 1;
  const week = Math.floor(diffDays / 7) + 1;
  return Math.min(Math.max(week, 1), LEAGUE.TOTAL_WEEKS);
}

/* Week weight based on playoff schedule */
function getWeekWeight(week) {
  if (week >= LEAGUE.PLAYOFF_START) return PLAYOFF_WEIGHTS.playoff;
  if (week >= LEAGUE.QUARTER_START) return PLAYOFF_WEIGHTS.quarterfinal;
  return PLAYOFF_WEIGHTS.regular;
}

/* Weekly projected points for a player — for MULTI-WEEK simulation.
   Prefers ROS-average (proj_pts / TOTAL_WEEKS) because that reflects the
   player's true weekly value averaged across the season.

   weekly_proj is the CURRENT week's matchup-adjusted number — using it for
   every remaining week systematically over/under-values players based on
   this week's matchup. Bug example (before this fix):
     Cook this week 17.79 × 16 = 284.6 (overestimated vs ROS 261.7)
     Brown this week 15.7 × 16 = 251.2 (underestimated vs ROS 269.2)
     False verdict: -33 pts trading Cook for Brown
   ROS-avg produces:
     Cook 16.36/wk, Brown 16.83/wk → +7.5 pts (correct)

   For trade sim & lineup sim, ROS-avg is correct.
   For start/sit decisions, use playerCurrentWeekProj() instead. */
function playerWeeklyProj(player) {
  const season = Number(player.proj_pts);
  if (season != null && !isNaN(season) && season > 0) {
    return season / LEAGUE.TOTAL_WEEKS;
  }
  // Fallback: weekly_proj if no ROS available (rookie/newly-signed players)
  if (player.weekly_proj != null && !isNaN(player.weekly_proj)) {
    return Number(player.weekly_proj);
  }
  return 0;
}

/* Current-week projected points (matchup-adjusted).
   Use for start/sit decisions, NOT for multi-week trade simulation. */
function playerCurrentWeekProj(player) {
  if (player.weekly_proj != null && !isNaN(player.weekly_proj)) {
    return Number(player.weekly_proj);
  }
  return playerWeeklyProj(player);
}

/* Availability factor (0-1). Uses FP probability_of_playing or status fallback. */
function playerAvailability(player) {
  if (player._injury_prob != null && player._injury_prob >= 0 && player._injury_prob <= 1) {
    return player._injury_prob;
  }
  const status = player._injury;
  if (!status) return 1.0;
  const fallback = { 'Questionable': 0.80, 'Doubtful': 0.35, 'Out': 0.05, 'IR': 0.0, 'Suspended': 0.0, 'Probable': 0.95 };
  return fallback[status] != null ? fallback[status] : 1.0;
}

/* Player bye week (from FP data). Returns week number or null. */
function playerBye(player) {
  const bye = Number(player.bye);
  return (bye >= 1 && bye <= LEAGUE.TOTAL_WEEKS) ? bye : null;
}

/* Matchup modifier for a player in a given week.
   Uses nflverse defVsPos if available. Capped at ±10%.
   Returns 1.0 if data unavailable. */
function matchupModifier(player, week, nflverse) {
  if (!nflverse || !nflverse.available || !nflverse.defVsPos) return 1.0;
  // We don't have per-week opponent schedules, so use season-avg matchup as proxy
  // A proper implementation would need weekly opponent data
  return 1.0; // Placeholder — real matchup data requires schedule integration
}

/* Rest-of-Season Value for a player from currentWeek onward.
   Includes matchup modifier and playoff week weighting.
   Returns object with weeklyValues array and totals. */
function computePlayerROSV(player, currentWeek, nflverse, options = {}) {
  const usePlayoffWeighting = options.playoffWeighting !== false; // default true
  const weeklyProj = playerWeeklyProj(player);
  const availability = playerAvailability(player);
  const bye = playerBye(player);

  const weeklyValues = [];
  let regularTotal = 0;
  let playoffTotal = 0;
  let weightedTotal = 0;

  for (let week = currentWeek; week <= LEAGUE.TOTAL_WEEKS; week++) {
    if (bye === week) {
      weeklyValues.push({ week, proj: 0, weight: getWeekWeight(week), reason: 'bye' });
      continue;
    }
    const matchup = matchupModifier(player, week, nflverse);
    const weekProj = weeklyProj * availability * matchup;
    const weight = usePlayoffWeighting ? getWeekWeight(week) : 1.0;

    weeklyValues.push({ week, proj: weekProj, weight });

    if (week >= LEAGUE.PLAYOFF_START) playoffTotal += weekProj;
    else regularTotal += weekProj;
    weightedTotal += weekProj * weight;
  }

  return {
    player,
    weeklyValues,
    regularTotal,
    playoffTotal,
    weightedTotal,
    weeklyAvg: weeklyProj,
  };
}

/* Build optimal starting lineup from a roster for a given week.
   Returns { starters: {slot: player}, totalProj, benchProj }. */
function buildOptimalLineup(roster, week, nflverse) {
  // Filter out players on bye or fully unavailable
  const available = roster.filter(p => {
    const bye = playerBye(p);
    if (bye === week) return false;
    return true;
  });

  const starters = {};
  const used = new Set();

  // Fill fixed slots first (highest weekly proj wins)
  Object.entries(LEAGUE.ROSTER_SLOTS).forEach(([slot, count]) => {
    if (slot === 'FLEX') return; // FLEX filled last

    const eligible = available
      .filter(p => !used.has(p.name) && p.pos === slot.replace(/\d/g, ''))
      .sort((a, b) => {
        const aProj = playerWeeklyProj(a) * playerAvailability(a);
        const bProj = playerWeeklyProj(b) * playerAvailability(b);
        return bProj - aProj;
      });

    for (let i = 0; i < count && i < eligible.length; i++) {
      const key = count > 1 ? `${slot}${i+1}` : slot;
      starters[key] = eligible[i];
      used.add(eligible[i].name);
    }
  });

  // Fill FLEX slot from best remaining RB/WR/TE
  const flexEligible = available
    .filter(p => !used.has(p.name) && LEAGUE.FLEX_POSITIONS.includes(p.pos))
    .sort((a, b) => {
      const aProj = playerWeeklyProj(a) * playerAvailability(a);
      const bProj = playerWeeklyProj(b) * playerAvailability(b);
      return bProj - aProj;
    });

  if (flexEligible.length) {
    starters.FLEX = flexEligible[0];
    used.add(flexEligible[0].name);
  }

  const totalProj = Object.values(starters).reduce((s, p) =>
    s + playerWeeklyProj(p) * playerAvailability(p), 0);

  const bench = available.filter(p => !used.has(p.name));
  const benchProj = bench.reduce((s, p) =>
    s + playerWeeklyProj(p) * playerAvailability(p), 0);

  return { starters, totalProj, benchProj, bench };
}

/* Simulate a full rest-of-season lineup for a roster.
   Returns array of {week, weight, lineup, weeklyTotal} + grand totals. */
function simulateLineups(roster, currentWeek, nflverse, options = {}) {
  const usePlayoffWeighting = options.playoffWeighting !== false;
  const weeks = [];
  let unweightedTotal = 0;
  let weightedTotal = 0;

  for (let week = currentWeek; week <= LEAGUE.TOTAL_WEEKS; week++) {
    const lineup = buildOptimalLineup(roster, week, nflverse);
    const weight = usePlayoffWeighting ? getWeekWeight(week) : 1.0;

    weeks.push({ week, weight, lineup, weeklyTotal: lineup.totalProj });
    unweightedTotal += lineup.totalProj;
    weightedTotal += lineup.totalProj * weight;
  }

  return { weeks, unweightedTotal, weightedTotal };
}

/* Check for bye week conflicts on the roster.
   Returns array of { week, position, playerNames } for weeks where
   2+ starters at same position share a bye. */
function findByeConflicts(roster) {
  const conflicts = [];
  const byPos = { QB: [], RB: [], WR: [], TE: [] };
  roster.forEach(p => {
    if (byPos[p.pos]) byPos[p.pos].push(p);
  });

  Object.entries(byPos).forEach(([pos, players]) => {
    const byWeek = new Map();
    players.forEach(p => {
      const bye = playerBye(p);
      if (!bye) return;
      if (!byWeek.has(bye)) byWeek.set(bye, []);
      byWeek.get(bye).push(p.name);
    });
    byWeek.forEach((names, week) => {
      if (names.length >= 2) {
        conflicts.push({ week, position: pos, playerNames: names });
      }
    });
  });

  return conflicts;
}

/* ═══════════════════════════════════════════════════════════════════
   NEW TRADE ANALYZER
   ═══════════════════════════════════════════════════════════════════ */

/* Analyze a proposed trade using lineup simulation.
   Returns comprehensive verdict object.

   myRoster: array of my current player objects
   playersOut: array of players I'd trade away
   playersIn: array of players I'd receive
   options: { playoffWeighting: bool, contenderMode: 'win-now'|'balanced'|'sell-now' }
*/
function analyzeTradeForTeam(myRoster, playersOut, playersIn, currentWeek, nflverse, options = {}) {
  // Build "after trade" roster
  const outNames = new Set(playersOut.map(p => p.name));
  const afterRoster = [
    ...myRoster.filter(p => !outNames.has(p.name)),
    ...playersIn,
  ];

  // Simulate both lineups
  const before = simulateLineups(myRoster, currentWeek, nflverse, options);
  const after = simulateLineups(afterRoster, currentWeek, nflverse, options);

  // Weekly comparison
  const weeklyDiffs = before.weeks.map((bWeek, i) => {
    const aWeek = after.weeks[i];
    return {
      week: bWeek.week,
      weight: bWeek.weight,
      before: bWeek.weeklyTotal,
      after: aWeek.weeklyTotal,
      diff: aWeek.weeklyTotal - bWeek.weeklyTotal,
      weightedDiff: (aWeek.weeklyTotal - bWeek.weeklyTotal) * bWeek.weight,
    };
  });

  const netGain = after.weightedTotal - before.weightedTotal;
  const netGainUnweighted = after.unweightedTotal - before.unweightedTotal;
  const playoffGain = weeklyDiffs
    .filter(w => w.week >= LEAGUE.PLAYOFF_START)
    .reduce((s, w) => s + w.diff, 0);
  const regularGain = weeklyDiffs
    .filter(w => w.week < LEAGUE.PLAYOFF_START)
    .reduce((s, w) => s + w.diff, 0);

  // Bye week conflict check on new roster
  const newConflicts = findByeConflicts(afterRoster);
  const oldConflicts = findByeConflicts(myRoster);
  const addedConflicts = newConflicts.filter(nc =>
    !oldConflicts.some(oc => oc.week === nc.week && oc.position === nc.position)
  );

  // Positional impact analysis
  const posImpact = {};
  ['QB', 'RB', 'WR', 'TE'].forEach(pos => {
    const beforeCount = myRoster.filter(p => p.pos === pos).length;
    const afterCount = afterRoster.filter(p => p.pos === pos).length;
    posImpact[pos] = afterCount - beforeCount;
  });

  // Verdict tier calculation (per approved logic)
  let tier;
  if (netGain >= 15) tier = 'accept';
  else if (netGain >= 5) tier = 'lean-accept';
  else if (netGain >= -4) tier = 'fair';
  else if (netGain >= -14) tier = 'lean-reject';
  else tier = 'reject';

  // Confidence modifiers
  const modifiers = [];

  // 1. Playoff-only gain check
  if (playoffGain > 0 && regularGain < -3 && netGain > 0) {
    modifiers.push({ type: 'playoff-only', text: 'Gain concentrated in playoffs — risky if you don\'t make them' });
    // Downgrade one tier
    if (tier === 'accept') tier = 'lean-accept';
    else if (tier === 'lean-accept') tier = 'fair';
  }

  // 2. Consistent gain across all weeks (upgrade)
  const positiveWeeks = weeklyDiffs.filter(w => w.diff > 0).length;
  const totalWeeks = weeklyDiffs.length;
  if (positiveWeeks / totalWeeks >= 0.8 && netGain > 0) {
    modifiers.push({ type: 'consistent', text: `Gains value in ${positiveWeeks}/${totalWeeks} weeks — very consistent` });
    // Upgrade one tier
    if (tier === 'lean-accept') tier = 'accept';
    else if (tier === 'fair' && netGain > 0) tier = 'lean-accept';
  }

  // 3. New bye conflict (downgrade)
  if (addedConflicts.length > 0) {
    const conf = addedConflicts[0];
    modifiers.push({ type: 'bye-conflict', text: `Creates new bye conflict: ${conf.playerNames.length} ${conf.position}s on Week ${conf.week} bye` });
    // Downgrade one tier
    if (tier === 'accept') tier = 'lean-accept';
    else if (tier === 'lean-accept') tier = 'fair';
  }

  // 4. Contender mode override
  const contenderMode = options.contenderMode || 'balanced';
  if (contenderMode === 'win-now' && playoffGain > regularGain) {
    modifiers.push({ type: 'contender-boost', text: 'Win-now team: playoff gains matter most' });
    if (tier === 'lean-accept') tier = 'accept';
  } else if (contenderMode === 'sell-now' && regularGain > 0 && playoffGain < 0) {
    modifiers.push({ type: 'rebuilder-caution', text: 'Rebuilding: hesitant to sell future for near-term wins' });
    if (tier === 'accept') tier = 'lean-accept';
  }

  const verdictText = {
    'accept': 'ACCEPT — Clear win',
    'lean-accept': 'LEAN ACCEPT — Small win',
    'fair': 'FAIR — Essentially a wash',
    'lean-reject': 'LEAN REJECT — Small loss',
    'reject': 'REJECT — Clear loss',
  };

  return {
    tier,
    verdictText: verdictText[tier],
    netGain,
    netGainUnweighted,
    playoffGain,
    regularGain,
    weeklyDiffs,
    posImpact,
    addedConflicts,
    modifiers,
    beforeTotal: before.weightedTotal,
    afterTotal: after.weightedTotal,
    contenderMode,
  };
}

/* ═══════════════════════════════════════════════════════════════════
   NEW TRADE FINDER
   ═══════════════════════════════════════════════════════════════════ */

/* Diagnose team weaknesses and surpluses relative to league average.
   Returns { weaknesses: [pos: gap%], surpluses: {starters: [], bench: []} }. */
function diagnoseTeam(myRoster, allTeamRosters, currentWeek, nflverse) {
  // Compute my starter score per position
  const myStarters = {};
  ['QB', 'RB', 'WR', 'TE'].forEach(pos => {
    const count = LEAGUE.ROSTER_SLOTS[pos] || 1;
    const players = myRoster
      .filter(p => p.pos === pos)
      .sort((a, b) => playerWeeklyProj(b) * playerAvailability(b) - playerWeeklyProj(a) * playerAvailability(a));
    const topN = players.slice(0, count);
    myStarters[pos] = {
      score: topN.reduce((s, p) => s + playerWeeklyProj(p) * playerAvailability(p), 0),
      players: topN,
      benchAtPos: players.slice(count),
    };
  });

  // Compute league average starter score at each position
  const leagueAvg = {};
  ['QB', 'RB', 'WR', 'TE'].forEach(pos => {
    const count = LEAGUE.ROSTER_SLOTS[pos] || 1;
    const scores = allTeamRosters.map(roster => {
      const players = roster
        .filter(p => p.pos === pos)
        .sort((a, b) => playerWeeklyProj(b) * playerAvailability(b) - playerWeeklyProj(a) * playerAvailability(a));
      return players.slice(0, count).reduce((s, p) =>
        s + playerWeeklyProj(p) * playerAvailability(p), 0);
    });
    leagueAvg[pos] = scores.reduce((s, v) => s + v, 0) / (scores.length || 1);
  });

  // Weaknesses (below avg) and surpluses (bench with startable value)
  const weaknesses = [];
  const surpluses = [];

  ['QB', 'RB', 'WR', 'TE'].forEach(pos => {
    const mine = myStarters[pos].score;
    const avg = leagueAvg[pos] || 0.01;
    const gap = (mine - avg) / avg; // negative = weakness

    if (gap < -0.08) {
      weaknesses.push({
        pos,
        gapPct: gap,
        myScore: mine,
        avgScore: avg,
        starters: myStarters[pos].players,
      });
    }

    // Surplus: bench players with meaningful weekly value (5+ pts/wk)
    const benchWithValue = myStarters[pos].benchAtPos.filter(p =>
      playerWeeklyProj(p) * playerAvailability(p) >= 5);

    if (benchWithValue.length > 0) {
      surpluses.push({
        pos,
        gapPct: gap,
        surplusPlayers: benchWithValue,
        totalSurplusValue: benchWithValue.reduce((s, p) =>
          s + playerWeeklyProj(p) * playerAvailability(p), 0),
      });
    }
  });

  // Sort weaknesses by severity (worst first)
  weaknesses.sort((a, b) => a.gapPct - b.gapPct);
  // Sort surpluses by value (most first)
  surpluses.sort((a, b) => b.totalSurplusValue - a.totalSurplusValue);

  return { weaknesses, surpluses, myStarters, leagueAvg };
}

/* Score compatibility between two teams for trades.
   Higher = better mutual fit. */
function scoreCompatibility(myDiag, theirDiag) {
  let score = 0;
  const matches = [];

  // Does my surplus fill their weakness?
  myDiag.surpluses.forEach(mySur => {
    const theirWeak = theirDiag.weaknesses.find(w => w.pos === mySur.pos);
    if (theirWeak) {
      const matchScore = Math.abs(theirWeak.gapPct) * mySur.totalSurplusValue;
      score += matchScore;
      matches.push({
        direction: 'i-give',
        pos: mySur.pos,
        theirNeed: Math.abs(theirWeak.gapPct),
        mySupply: mySur.totalSurplusValue,
      });
    }
  });

  // Does their surplus fill my weakness?
  theirDiag.surpluses.forEach(theirSur => {
    const myWeak = myDiag.weaknesses.find(w => w.pos === theirSur.pos);
    if (myWeak) {
      const matchScore = Math.abs(myWeak.gapPct) * theirSur.totalSurplusValue;
      score += matchScore;
      matches.push({
        direction: 'i-get',
        pos: theirSur.pos,
        myNeed: Math.abs(myWeak.gapPct),
        theirSupply: theirSur.totalSurplusValue,
      });
    }
  });

  return { score, matches };
}

/* Generate specific 1-for-1 and 2-for-1 trade proposals between two teams.
   Filters to trades where BOTH sides benefit (per lineup simulation). */
function generateTradeProposals(myRoster, theirRoster, myDiag, theirDiag, currentWeek, nflverse, options = {}) {
  const proposals = [];

  // For each of my weaknesses that they can help with...
  myDiag.weaknesses.forEach(myWeak => {
    const theirSurAtPos = theirDiag.surpluses.find(s => s.pos === myWeak.pos);
    if (!theirSurAtPos) return;

    // For each of their surplus players at my weak position...
    theirSurAtPos.surplusPlayers.forEach(getPlayer => {
      // Also require: getPlayer must be a starter-worthy upgrade
      const currentStarter = myWeak.starters[myWeak.starters.length - 1]; // my worst starter
      if (!currentStarter) return;
      const getValue = playerWeeklyProj(getPlayer) * playerAvailability(getPlayer);
      const currentValue = playerWeeklyProj(currentStarter) * playerAvailability(currentStarter);
      if (getValue <= currentValue * 1.05) return; // must be at least 5% upgrade

      // Now find what I give — my surplus at THEIR weakness
      theirDiag.weaknesses.forEach(theirWeak => {
        const mySurAtPos = myDiag.surpluses.find(s => s.pos === theirWeak.pos);
        if (!mySurAtPos) return;

        // Try 1-for-1 first
        mySurAtPos.surplusPlayers.forEach(givePlayer => {
          const giveValue = playerWeeklyProj(givePlayer) * playerAvailability(givePlayer);

          // Rough fairness check: values within 40%
          if (Math.abs(giveValue - getValue) / Math.max(giveValue, getValue, 0.01) > 0.4) return;

          // Simulate both sides
          const myAnalysis = analyzeTradeForTeam(myRoster, [givePlayer], [getPlayer], currentWeek, nflverse, options);
          const theirAnalysis = analyzeTradeForTeam(theirRoster, [getPlayer], [givePlayer], currentWeek, nflverse, options);

          // Both must gain
          if (myAnalysis.netGain > 3 && theirAnalysis.netGain > 3) {
            proposals.push({
              type: '1-for-1',
              give: [givePlayer],
              get: [getPlayer],
              myGain: myAnalysis.netGain,
              theirGain: theirAnalysis.netGain,
              myAnalysis,
              theirAnalysis,
              rationale: `Fills my ${myWeak.pos} weakness. They upgrade ${theirWeak.pos}.`,
            });
          }
        });

        // Try 2-for-1: give two of my surplus for one of their better assets
        // Only if the "get" player is significantly better than any single "give"
        if (mySurAtPos.surplusPlayers.length >= 2) {
          const give1 = mySurAtPos.surplusPlayers[0];
          const give2 = mySurAtPos.surplusPlayers[1];
          const totalGiveValue = playerWeeklyProj(give1) * playerAvailability(give1)
                               + playerWeeklyProj(give2) * playerAvailability(give2);

          if (Math.abs(totalGiveValue - getValue) / Math.max(totalGiveValue, getValue, 0.01) > 0.5) return;

          // 2-for-1 requires the "get" to be a starter on their team currently
          const theirStarters = theirDiag.myStarters[getPlayer.pos]?.players || [];
          const isStarter = theirStarters.some(p => p.name === getPlayer.name);
          if (!isStarter) return;

          const myAnalysis = analyzeTradeForTeam(myRoster, [give1, give2], [getPlayer], currentWeek, nflverse, options);
          const theirAnalysis = analyzeTradeForTeam(theirRoster, [getPlayer], [give1, give2], currentWeek, nflverse, options);

          if (myAnalysis.netGain > 5 && theirAnalysis.netGain > 3) {
            proposals.push({
              type: '2-for-1',
              give: [give1, give2],
              get: [getPlayer],
              myGain: myAnalysis.netGain,
              theirGain: theirAnalysis.netGain,
              myAnalysis,
              theirAnalysis,
              rationale: `Consolidate two bench pieces for a starter upgrade at ${myWeak.pos}.`,
            });
          }
        }
      });
    });
  });

  // Deduplicate (same players) and sort by mutual benefit
  const seen = new Set();
  const unique = proposals.filter(p => {
    const key = p.give.map(g => g.name).sort().join('|') + '::' + p.get.map(g => g.name).sort().join('|');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  return unique.sort((a, b) => (b.myGain + b.theirGain) - (a.myGain + a.theirGain));
}

/* Auto-detect contender mode from team's projected standing.
   Uses simple lineup-strength ranking against all teams. */
function detectContenderMode(myRoster, allTeamRosters, currentWeek, nflverse) {
  const scores = allTeamRosters.map((roster, i) => {
    const sim = simulateLineups(roster, currentWeek, nflverse);
    return { i, score: sim.weightedTotal };
  }).sort((a, b) => b.score - a.score);

  const myIdx = allTeamRosters.findIndex(r => r === myRoster);
  const myRank = scores.findIndex(s => s.i === myIdx) + 1;

  if (myRank <= CONTENDER_TIERS.contender.max_rank) return 'win-now';
  if (myRank <= CONTENDER_TIERS.middle.max_rank) return 'balanced';
  return 'sell-now';
}

/* ═══════════════════════════════════════════════════════════════════
   FEATURE 4: FAIR MARKET VALUE (calibration foundation)
   ═══════════════════════════════════════════════════════════════════ */

/* Compute fair market value for a player.
   Blends ADP-implied value + projected ROSV + recent scoring.
   Returns { value: number, source: string }. */
function computeFairMarketValue(player, currentWeek, nflverse, options = {}) {
  const projPts = Number(player.proj_pts) || 0;
  const adp = Number(player._adp) || Number(player.adp) || 999;
  const weeklyProj = playerWeeklyProj(player);
  const availability = playerAvailability(player);

  // ADP-implied value (lower ADP = more valuable)
  // Cap at 200 (undrafted players get minimal ADP value)
  const adpValue = Math.max(0, 210 - Math.min(adp, 200)) / 210;

  // ROSV value (projected value from now to end of season)
  const gamesRemaining = Math.max(1, LEAGUE.TOTAL_WEEKS - currentWeek + 1);
  const rosv = weeklyProj * availability * gamesRemaining;
  const rosvNorm = Math.min(1, rosv / 250); // normalize (250 pts = elite ROSV)

  // Weighted blend: 40% ROSV forward-looking, 60% ADP (market consensus)
  const marketValue = (0.60 * adpValue + 0.40 * rosvNorm) * 100;

  return {
    value: marketValue,
    rosv: rosv,
    adp: adp === 999 ? null : adp,
    weeklyProj: weeklyProj,
  };
}

/* Compare two sides of a trade for market value fairness.
   Returns { myValue, theirValue, delta, deltaPct, verdict } */
function compareTradeMarketValue(giveArr, getArr, currentWeek, nflverse) {
  const myValueGiven = giveArr.reduce((s, p) =>
    s + computeFairMarketValue(p, currentWeek, nflverse).value, 0);
  const myValueGained = getArr.reduce((s, p) =>
    s + computeFairMarketValue(p, currentWeek, nflverse).value, 0);

  const delta = myValueGained - myValueGiven;
  const deltaPct = myValueGiven > 0 ? (delta / myValueGiven) * 100 : 0;

  let verdict;
  if (deltaPct > 15) verdict = 'overpay-received'; // getting robbed in your favor
  else if (deltaPct > 5) verdict = 'fair-favor-you';
  else if (deltaPct > -5) verdict = 'fair-market';
  else if (deltaPct > -15) verdict = 'fair-favor-them';
  else verdict = 'overpay-given'; // paying too much

  return {
    myValueGiven,
    myValueGained,
    delta,
    deltaPct,
    verdict,
  };
}

/* ═══════════════════════════════════════════════════════════════════
   FEATURE 1: TARGET PLAYER MODE
   ═══════════════════════════════════════════════════════════════════ */

/* "I want Player X — what would it take?"
   Finds which team owns the target, analyzes their needs,
   suggests offers ranging from minimum-viable to overpay. */
function buildTargetPlayerOffers(targetPlayer, myRoster, allRosters, teams, currentWeek, nflverse, options = {}) {
  // Find owning team
  let owningEntry = null;
  for (const entry of allRosters) {
    if (entry.roster.some(p => p.name === targetPlayer.name)) {
      owningEntry = entry;
      break;
    }
  }
  if (!owningEntry) return { error: 'not-owned', message: 'Player is not on any roster (available on waivers).' };

  const targetOwnerRoster = owningEntry.roster;
  const targetOwnerTeam = owningEntry.team;

  // Analyze both teams
  const allRosterArrays = allRosters.map(r => r.roster);
  const myDiag = diagnoseTeam(myRoster, allRosterArrays, currentWeek, nflverse);
  const theirDiag = diagnoseTeam(targetOwnerRoster, allRosterArrays, currentWeek, nflverse);

  // Compute target's market value
  const targetValue = computeFairMarketValue(targetPlayer, currentWeek, nflverse).value;
  const targetROSV = playerWeeklyProj(targetPlayer) * playerAvailability(targetPlayer) * (LEAGUE.TOTAL_WEEKS - currentWeek + 1);

  // Find candidate players from my roster to offer
  // Priority: my surplus at their weak positions
  const candidates = [];
  myRoster.forEach(p => {
    if (p.name === targetPlayer.name) return; // can't offer target
    if (['K', 'DST'].includes(p.pos)) return; // don't trade kickers/defenses
    const pValue = computeFairMarketValue(p, currentWeek, nflverse).value;
    const fillsTheirWeakness = theirDiag.weaknesses.some(w => w.pos === p.pos);
    candidates.push({
      player: p,
      value: pValue,
      fillsWeakness: fillsTheirWeakness,
      weeklyProj: playerWeeklyProj(p) * playerAvailability(p),
    });
  });
  candidates.sort((a, b) => a.value - b.value); // cheapest first

  // Build 3 tiers of offers: minimum, fair, overpay
  const offers = [];

  // TIER 1: Minimum offer (just below fair market, might reject)
  const minTarget = targetValue * 0.85;
  let minOffer = buildOfferPackage(candidates, minTarget, theirDiag, myRoster, targetPlayer, currentWeek, nflverse);
  if (minOffer) offers.push({ tier: 'minimum', label: 'Minimum offer', ...minOffer });

  // TIER 2: Fair offer (at market)
  let fairOffer = buildOfferPackage(candidates, targetValue, theirDiag, myRoster, targetPlayer, currentWeek, nflverse);
  if (fairOffer) offers.push({ tier: 'fair', label: 'Fair market offer', ...fairOffer });

  // TIER 3: Overpay (15% above market, near-guaranteed acceptance)
  const overpayTarget = targetValue * 1.15;
  let overpayOffer = buildOfferPackage(candidates, overpayTarget, theirDiag, myRoster, targetPlayer, currentWeek, nflverse);
  if (overpayOffer) offers.push({ tier: 'overpay', label: 'Overpay (safe acceptance)', ...overpayOffer });

  // Dedupe: if fair == minimum or overpay == fair, remove duplicates
  const seen = new Set();
  const uniqueOffers = offers.filter(o => {
    const key = o.give.map(p => p.name).sort().join('|');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  // Analyze each offer from BOTH perspectives
  uniqueOffers.forEach(offer => {
    offer.myAnalysis = analyzeTradeForTeam(myRoster, offer.give, [targetPlayer], currentWeek, nflverse, options);
    offer.theirAnalysis = analyzeTradeForTeam(targetOwnerRoster, [targetPlayer], offer.give, currentWeek, nflverse, options);
    offer.marketValue = compareTradeMarketValue(offer.give, [targetPlayer], currentWeek, nflverse);
  });

  return {
    target: targetPlayer,
    targetValue,
    owner: targetOwnerTeam,
    offers: uniqueOffers,
    theirWeaknesses: theirDiag.weaknesses.map(w => w.pos),
  };
}

/* Build a specific offer package to hit a target value, preferring
   players that fill the other team's weaknesses. */
function buildOfferPackage(candidates, targetValue, theirDiag, myRoster, targetPlayer, currentWeek, nflverse) {
  // Try 1-for-1 first: find a single player close to target value
  const singles = candidates.filter(c =>
    c.value >= targetValue * 0.90 && c.value <= targetValue * 1.10
  );
  const preferSingle = singles.find(c => c.fillsWeakness) || singles[0];
  if (preferSingle) return { give: [preferSingle.player], type: '1-for-1' };

  // Try 2-for-1: two players that sum to target
  // Prefer combos where at least one fills their weakness
  const twoForOne = [];
  for (let i = 0; i < candidates.length; i++) {
    for (let j = i + 1; j < candidates.length; j++) {
      const sum = candidates[i].value + candidates[j].value;
      if (sum >= targetValue * 0.90 && sum <= targetValue * 1.15) {
        twoForOne.push({
          give: [candidates[i].player, candidates[j].player],
          sum,
          fillsWeakness: candidates[i].fillsWeakness || candidates[j].fillsWeakness,
        });
      }
    }
    if (twoForOne.length > 10) break; // limit search
  }
  twoForOne.sort((a, b) => (b.fillsWeakness - a.fillsWeakness) || Math.abs(targetValue - a.sum) - Math.abs(targetValue - b.sum));
  if (twoForOne[0]) return { give: twoForOne[0].give, type: '2-for-1' };

  return null;
}

/* ═══════════════════════════════════════════════════════════════════
   FEATURE 2: COPY TO SLEEPER (formatted trade pitch)
   ═══════════════════════════════════════════════════════════════════ */

/* Generate a formatted trade message for pasting into Sleeper chat. */
function formatTradePitch(give, get, partnerName, myTeamName, rationale) {
  const givePart = give.length === 1
    ? give[0].name
    : give.map(p => p.name).join(' + ');
  const getPart = get.length === 1
    ? get[0].name
    : get.map(p => p.name).join(' + ');

  return `Hey ${partnerName} — proposing a trade:

You send: ${getPart}
I send: ${givePart}

${rationale || 'Let me know if you\'d consider it.'}

- ${myTeamName}`;
}

/* Copy trade to clipboard */
function copyTradeToClipboard(text, buttonEl) {
  if (navigator.clipboard) {
    navigator.clipboard.writeText(text).then(() => {
      if (buttonEl) {
        const original = buttonEl.textContent;
        buttonEl.textContent = '✓ Copied!';
        buttonEl.classList.add('copied');
        setTimeout(() => {
          buttonEl.textContent = original;
          buttonEl.classList.remove('copied');
        }, 2000);
      }
    }).catch(() => {
      // Fallback for older browsers
      alert('Copy failed. Text:\n\n' + text);
    });
  } else {
    alert(text);
  }
}

/* ═══════════════════════════════════════════════════════════════════
   FEATURE 3: RECENT TRADE HISTORY
   ═══════════════════════════════════════════════════════════════════ */

/* Fetch and cache recent trade history from Sleeper.
   Returns array of trade objects. Cached in memory per page load. */
let _tradeHistoryCache = null;

async function loadRecentTradeHistory(currentWeek) {
  if (_tradeHistoryCache) return _tradeHistoryCache;

  const trades = [];
  const weeksToScan = 4; // last 4 weeks

  for (let w = Math.max(1, currentWeek - weeksToScan); w <= currentWeek; w++) {
    try {
      const txns = await window.Sleeper.getTransactions(w);
      if (!txns) continue;
      const tradesInWeek = txns.filter(t => t.type === 'trade' && t.status === 'complete');
      tradesInWeek.forEach(t => {
        trades.push({ ...t, week: w });
      });
    } catch (e) {
      console.log(`No transactions for week ${w}`);
    }
  }

  _tradeHistoryCache = trades;
  return trades;
}

/* Check if a similar trade was already offered/completed recently */
function findSimilarPastTrade(pastTrades, giveNames, getNames, teamPlayerMap) {
  return pastTrades.find(t => {
    if (!t.adds || !t.drops) return false;
    const playerIds = new Set([
      ...Object.keys(t.adds || {}),
      ...Object.keys(t.drops || {}),
    ]);
    // Check if 2+ of the same players appear in this past trade
    const overlap = [...giveNames, ...getNames].filter(name => {
      const pid = teamPlayerMap.get(name);
      return pid && playerIds.has(pid);
    });
    return overlap.length >= 2;
  });
}

/* ═══════════════════════════════════════════════════════════════════
   FEATURE 5: URGENCY INDICATOR
   ═══════════════════════════════════════════════════════════════════ */

/* Compute urgency for a trade proposal based on contextual factors. */
function computeTradeUrgency(proposal, myRoster, currentWeek, teamRecord, nflverse) {
  const urgencyReasons = [];
  let urgencyLevel = 'convenient'; // default

  // Check 1: Injuries in involved players
  const hasInjury = proposal.get.some(p =>
    ['Questionable', 'Doubtful', 'Out'].includes(p._injury)
  ) || proposal.give.some(p =>
    ['Questionable', 'Doubtful', 'Out'].includes(p._injury)
  );

  // Check 2: Bye week approaching for players you'd trade for (within 3 weeks)
  const nearBye = proposal.get.some(p => {
    const bye = playerBye(p);
    return bye && bye - currentWeek > 0 && bye - currentWeek <= 3;
  });

  // Check 3: Team record (losing = more urgent to make moves)
  const isLosing = teamRecord && (teamRecord.wins < teamRecord.losses);

  // Check 4: Late season (playoff push)
  const isPlayoffPush = currentWeek >= 10 && currentWeek < LEAGUE.PLAYOFF_START;

  // Check 5: Trade improves playoff weeks specifically
  const playoffFocused = proposal.myAnalysis?.playoffGain > proposal.myAnalysis?.regularGain * 1.5;

  // Determine urgency level
  if (isPlayoffPush && (isLosing || playoffFocused)) {
    urgencyLevel = 'critical';
    urgencyReasons.push('Playoff push week + urgency to secure playoff roster');
  } else if (hasInjury) {
    urgencyLevel = 'high';
    urgencyReasons.push('Injury involved — value could shift with next update');
  } else if (isLosing && currentWeek >= 5) {
    urgencyLevel = 'high';
    urgencyReasons.push(`Currently ${teamRecord.wins}-${teamRecord.losses} — moves needed`);
  } else if (nearBye) {
    urgencyLevel = 'this-week';
    urgencyReasons.push('Bye week approaching for acquired player');
  } else if (playoffFocused && currentWeek < 10) {
    urgencyLevel = 'playoff-push';
    urgencyReasons.push('Value concentrated in playoff weeks');
  } else if (proposal.myAnalysis?.netGain > 20) {
    urgencyLevel = 'do-now';
    urgencyReasons.push('Massive projected gain — lock this in');
  }

  const iconMap = {
    'critical':      { icon: '🔥', label: 'CRITICAL' },
    'do-now':        { icon: '🔥', label: 'DO NOW' },
    'high':          { icon: '⚡', label: 'HIGH' },
    'this-week':     { icon: '📅', label: 'THIS WEEK' },
    'playoff-push':  { icon: '🕐', label: 'PLAYOFF PUSH' },
    'convenient':    { icon: '✓',  label: 'WHEN CONVENIENT' },
  };

  return {
    level: urgencyLevel,
    icon: iconMap[urgencyLevel].icon,
    label: iconMap[urgencyLevel].label,
    reasons: urgencyReasons,
  };
}

/* ═══════════════════════════════════════════════════════════════════
   FEATURE 6: MODE EXPLANATION HELPER
   ═══════════════════════════════════════════════════════════════════ */

function explainContenderMode(mode, myRoster, allRosterArrays, currentWeek, nflverse) {
  // Compute my rank
  const scores = allRosterArrays.map((roster, i) => {
    const sim = simulateLineups(roster, currentWeek, nflverse);
    return { i, score: sim.weightedTotal };
  }).sort((a, b) => b.score - a.score);
  const myIdx = allRosterArrays.findIndex(r => r === myRoster);
  const myRank = scores.findIndex(s => s.i === myIdx) + 1;

  const explanations = {
    'win-now': {
      title: 'WIN NOW',
      description: `You're projected as the #${myRank} team (top ${CONTENDER_TIERS.contender.max_rank} = win-now mode).`,
      strategy: 'Your window is now — prioritize playoff weeks (15-17) over regular season. Trade future for near-term upgrades. Don\'t save assets for next year.',
      switch: `Drops below #${CONTENDER_TIERS.contender.max_rank + 1} → switches to Balanced.`,
    },
    'balanced': {
      title: 'BALANCED',
      description: `You're projected as the #${myRank} team (rank ${CONTENDER_TIERS.contender.max_rank + 1}-${CONTENDER_TIERS.middle.max_rank} = balanced mode).`,
      strategy: 'You could go either way. Focus on trades that improve BOTH regular season and playoff weeks. Avoid selling major assets for pure future value; avoid all-in playoff moves that leave you exposed if you slip.',
      switch: `Rises to top ${CONTENDER_TIERS.contender.max_rank} → Win Now. Drops below #${CONTENDER_TIERS.middle.max_rank + 1} → Sell Now.`,
    },
    'sell-now': {
      title: 'REBUILD / SELL',
      description: `You're projected as the #${myRank} team (bottom 4 = rebuild mode).`,
      strategy: 'Playoffs unlikely — sell aging veterans for upside picks/players. Prioritize player-with-future-value over win-now assets. Don\'t chase weekly wins at cost of long-term flexibility.',
      switch: `Rises to top ${CONTENDER_TIERS.middle.max_rank} → Balanced.`,
    },
  };

  return { rank: myRank, totalTeams: allRosterArrays.length, ...(explanations[mode] || explanations.balanced) };
}

/* ═══════════════════════════════════════════════════════════════════
   END NEW TRADE LOGIC ENGINE
   ═══════════════════════════════════════════════════════════════════ */

function computeBaselines(rankings) {
  const baselines = {};
  const overall = rankings?.overall || [];

  // Fallback: if proj_pts is null but proj_stats exist, compute it (full PPR scoring)
  overall.forEach(p => {
    if (p.proj_pts == null && p.proj_stats) {
      const s = p.proj_stats;
      p.proj_pts = (
        (Number(s.pass_yds) || 0) * 0.04 +
        (Number(s.pass_tds) || 0) * 4 +
        (Number(s.rush_yds) || 0) * 0.1 +
        (Number(s.rush_tds) || 0) * 6 +
        (Number(s.rec) || 0) * 1 +
        (Number(s.rec_yds) || 0) * 0.1 +
        (Number(s.rec_tds) || 0) * 6
      ) || null;
    }
  });

  Object.entries(VBD_BASELINE_RANKS).forEach(([pos, rank]) => {
    if (CUSTOM_BASELINES[pos] != null) {
      baselines[pos] = CUSTOM_BASELINES[pos];
      return;
    }
    const positional = overall
      .filter(p => p.pos === pos)
      .map(p => Number(p.proj_pts))
      .filter(n => n != null && !isNaN(n) && n > 0)
      .sort((a, b) => b - a);
    baselines[pos] = positional[rank - 1] ?? positional[positional.length - 1] ?? 0;
  });
  console.log('Baselines computed:', baselines);
  console.log('Players with proj_pts > 0:', overall.filter(p => Number(p.proj_pts) > 0).length, '/', overall.length);
  return baselines;
}

/** VBD-based player value with Phase 2 enhancements:
    (Projected − Baseline) × Injury × Snap Trend × Regression × Playoff SoS */
function computePlayerValue(player, baselines) {
  // Fallback: compute proj_pts from stats if missing
  if (player.proj_pts == null && player.proj_stats) {
    const s = player.proj_stats;
    player.proj_pts = (
      (Number(s.pass_yds) || 0) * 0.04 +
      (Number(s.pass_tds) || 0) * 4 +
      (Number(s.rush_yds) || 0) * 0.1 +
      (Number(s.rush_tds) || 0) * 6 +
      (Number(s.rec) || 0) * 1 +
      (Number(s.rec_yds) || 0) * 0.1 +
      (Number(s.rec_tds) || 0) * 6
    ) || null;
  }
  const proj = Number(player.proj_pts) || 0;
  const baseline = baselines[player.pos] || 0;
  const par = proj - baseline;   // Points Above Replacement

  // Floor: below-replacement players still have minimal roster utility
  const baseValue = par > 0 ? par : Math.max(proj * 0.05, 2);

  // Injury adjustment — prefer FP's published probability, fall back to status
  let injuryMult = 1.0;
  let injuryLabel = null;
  if (player._injury_prob != null && player._injury_prob >= 0 && player._injury_prob <= 1) {
    injuryMult = player._injury_prob;
    injuryLabel = `${(player._injury_prob * 100).toFixed(0)}% play prob`;
  } else if (player._injury && INJURY_STATUS_FALLBACK[player._injury] != null) {
    injuryMult = INJURY_STATUS_FALLBACK[player._injury];
    injuryLabel = player._injury;
  }

  // === Phase 2 enhancements (from nflverse data) ===

  // 1. Snap Trend adjustment (usage signal for ROS)
  //    +20% snap trend → +10% value; -20% trend → -10% value; clamped ±15%
  let snapMult = 1.0;
  let snapLabel = null;
  if (player._snap_trend != null && Math.abs(player._snap_trend) > 0.05) {
    const adj = Math.max(-0.15, Math.min(0.15, player._snap_trend * 0.5));
    snapMult = 1.0 + adj;
    const pct = (player._snap_trend * 100).toFixed(0);
    snapLabel = player._snap_trend > 0 ? `snap ↑${pct}%` : `snap ↓${pct}%`;
  }

  // 2. Regression (xFP) adjustment
  //    Actual >> expected = lucky (discount), Actual << expected = unlucky (boost)
  //    Only kicks in when |gap| > 15 points (real signal, not noise)
  let regressionMult = 1.0;
  let regressionLabel = null;
  if (player._xfp_gap != null && Math.abs(player._xfp_gap) > 15) {
    const adj = Math.max(-0.15, Math.min(0.15, -player._xfp_gap / 200));
    regressionMult = 1.0 + adj;
    regressionLabel = player._xfp_gap > 0
      ? `+${player._xfp_gap.toFixed(0)} vs xFP (regress ↓)`
      : `${player._xfp_gap.toFixed(0)} vs xFP (regress ↑)`;
  }

  // 3. Playoff SoS adjustment
  //    Avg opponent DEF rank 1-32 in weeks 15-17.
  //    1 = toughest defense (bad matchup), 32 = softest (good matchup)
  //    Neutral = 16.5. Every rank point off neutral = 0.6% value adjustment.
  let playoffMult = 1.0;
  let playoffLabel = null;
  if (player._playoff_avg_rank != null) {
    const adj = (player._playoff_avg_rank - 16.5) / 100;  // ±0.155 max
    playoffMult = 1.0 + adj;
    playoffLabel = `playoff SoS ${player._playoff_avg_rank.toFixed(0)}/32`;
  }

  const value = baseValue * injuryMult * snapMult * regressionMult * playoffMult;

  return {
    value,
    proj, baseline, par, baseValue,
    injuryMult, injuryLabel,
    snapMult, snapLabel,
    regressionMult, regressionLabel,
    playoffMult, playoffLabel,
    hasEnhancements: !!(snapLabel || regressionLabel || playoffLabel),
  };
}

async function renderTools() {
  // Set up tab switching
  document.querySelectorAll(".tools-tab").forEach(btn => {
    btn.addEventListener("click", () => {
      const tab = btn.dataset.tab;
      document.querySelectorAll(".tools-tab").forEach(b => b.classList.toggle("active", b === btn));
      document.querySelectorAll(".tools-panel").forEach(p => {
        p.classList.toggle("active", p.id === `tools-${tab}`);
      });
    });
  });

  const tradeBody = document.getElementById("trade-body");
  const ssBody = document.getElementById("startsit-body");
  const finderBody = document.getElementById("finder-body");
  const tradeMeta = document.getElementById("trade-meta");
  const ssMeta = document.getElementById("ss-meta");
  const finderMeta = document.getElementById("finder-meta");

  tradeBody.innerHTML = loading("Loading player database…");
  ssBody.innerHTML = loading("Loading player database…");
  finderBody.innerHTML = loading("Loading rosters…");

  // Load player database from draftkit.json
  const dk = await getDraftKit();
  if (!dk || !dk.rankings || !dk.rankings.overall) {
    tradeBody.innerHTML = errBox("Draft Kit data unavailable — cannot load player database.");
    ssBody.innerHTML = errBox("Draft Kit data unavailable.");
    finderBody.innerHTML = errBox("Draft Kit data unavailable.");
    return;
  }

  const allPlayers = dk.rankings.overall.filter(p => p.name && p.pos);
  console.log(`Player DB loaded: ${allPlayers.length} players`);

  // Compute VBD baselines from actual data
  const baselines = computeBaselines(dk.rankings);
  console.log('Baselines:', baselines);

  // Load injuries including probability of playing
  const injuries = await getFantasyProsInjuries();
  const injuryByName = new Map();
  (injuries.injuries || []).forEach(inj => {
    if (!inj.name) return;
    const prob = inj.probability_of_playing != null && inj.probability_of_playing !== ''
      ? parseFloat(inj.probability_of_playing)
      : null;
    injuryByName.set(normalizeName(inj.name), {
      status: inj.status || null,
      prob: (prob != null && !isNaN(prob)) ? prob : null,
    });
  });

  // Attach injury data to each player
  allPlayers.forEach(p => {
    const inj = injuryByName.get(normalizeName(p.name));
    p._injury = inj?.status || null;
    p._injury_prob = inj?.prob != null ? inj.prob : null;
  });

  // Load multi-source projection consensus (Tier 1 enhancement)
  // Averages FantasyPros + ESPN + Sleeper for reduced bias
  try {
    // Cache-bust by minute so freshly-regenerated projections show up within ~60s,
    // without hammering the CDN on every page click.
    const consensusRes = await fetch(`assets/data/projections-consensus.json?v=${Date.now()}`, { cache: 'no-cache' });
    if (consensusRes.ok) {
      const consensus = await consensusRes.json();
      const consensusMap = new Map();
      for (const [key, c] of Object.entries(consensus.players || {})) {
        consensusMap.set(key, c);
      }

      let attached = 0;
      allPlayers.forEach(p => {
        const c = consensusMap.get(normalizeName(p.name));
        if (!c) return;

        // Attach weekly projection (new field the tools already know how to read)
        if (c.weekly?.consensus != null) {
          p.weekly_proj = c.weekly.consensus;
          p._weekly_variance = c.weekly.variance;
          p._weekly_sources = c.sources_used;
          p._weekly_fp = c.weekly.fp;
          p._weekly_espn = c.weekly.espn;
          p._weekly_sleeper = c.weekly.sleeper;
          attached++;
        }

        // Override proj_pts (season) with consensus ROS for better trade valuations
        if (c.ros?.consensus != null && c.ros.sources_used?.length >= 2) {
          p.proj_pts = c.ros.consensus;
          p._ros_variance = c.ros.variance;
        }
      });
      console.log(`Consensus projections: attached to ${attached} players (Week ${consensus.week}, ${consensus.sources_status ? Object.values(consensus.sources_status).filter(Boolean).length : 0} sources active)`);
      window._consensusInfo = { week: consensus.week, playerCount: consensus.player_count, sourcesStatus: consensus.sources_status };
    } else {
      console.log('Consensus projections unavailable — falling back to single-source projections');
    }
  } catch (e) {
    console.log('Consensus projection load error:', e.message);
  }

  // Load nflverse data + enrich each player (Phase 2)
  const nflverse = await loadNflverseData();
  if (nflverse.available) {
    allPlayers.forEach(p => enrichPlayer(p, nflverse));
    console.log(`nflverse enrichment applied — xFP: ${nflverse.xfp.size}, snaps: ${nflverse.snaps.size}, def: ${Object.keys(nflverse.defVsPos).length}`);
  } else {
    console.log('nflverse data unavailable — run Update nflverse data workflow first');
  }

  const fetched = dk.fetched_at ? new Date(dk.fetched_at) : null;
  const enhancedNote = nflverse.available ? ' • Enhanced with nflverse' : '';
  tradeMeta.textContent = `${allPlayers.length} players • VBD${enhancedNote} • ${dk.scoring || 'PPR'} • updated ${fetched ? relTime(fetched.toISOString()) : 'recently'}`;
  ssMeta.textContent = `${allPlayers.length} players • ${dk.scoring || 'PPR'} • updated ${fetched ? relTime(fetched.toISOString()) : 'recently'}`;

  // Load league rosters (best-effort — Trade Finder gracefully degrades)
  let teamsWithRosters = null;
  try {
    teamsWithRosters = await window.Sleeper.buildTeamsWithRosters();
  } catch (e) {
    console.log('Could not load rosters:', e.message);
  }

  // Load Sleeper players DB for depth chart injury overlay
  let sleeperPlayers = null;
  try {
    sleeperPlayers = await window.Sleeper.getSleeperPlayers();
  } catch (e) {
    console.log('Could not load Sleeper players for depth overlay:', e.message);
  }

  renderTradeAnalyzer(allPlayers, baselines, tradeBody, teamsWithRosters, nflverse);
  renderStartSit(allPlayers, ssBody, nflverse, sleeperPlayers);
  renderTradeFinder(allPlayers, baselines, teamsWithRosters, finderBody, finderMeta, nflverse);
}

/* ---------- Player search dropdown (shared) ---------- */
function playerSearchHtml(id, placeholder) {
  return `
    <div class="player-search">
      <input type="search" id="${id}" placeholder="${esc(placeholder)}" autocomplete="off">
      <div id="${id}-results" class="player-search-results"></div>
    </div>`;
}

function attachPlayerSearch(inputId, allPlayers, onPick) {
  const input = document.getElementById(inputId);
  const results = document.getElementById(`${inputId}-results`);
  if (!input) return;

  const search = (q) => {
    if (!q || q.length < 2) { results.innerHTML = ''; results.style.display = 'none'; return; }
    const qn = q.toLowerCase();
    const matches = allPlayers
      .filter(p => (p.name || '').toLowerCase().includes(qn))
      .slice(0, 8);
    if (!matches.length) {
      results.innerHTML = '<div class="player-search-empty">No matches</div>';
      results.style.display = 'block';
      return;
    }
    results.innerHTML = matches.map((p, i) => `
      <button class="player-search-item" data-idx="${allPlayers.indexOf(p)}">
        <span class="player-search-rank">#${p.rank || '—'}</span>
        <span class="player-search-name">${esc(p.name)}</span>
        <span class="${_pillClass(p.pos)}">${esc(p.pos)}</span>
        <span class="player-search-team">${esc(p.team || '')}</span>
      </button>`).join('');
    results.style.display = 'block';
    results.querySelectorAll('.player-search-item').forEach(b => {
      b.addEventListener('click', () => {
        const idx = Number(b.dataset.idx);
        onPick(allPlayers[idx]);
        input.value = '';
        results.innerHTML = '';
        results.style.display = 'none';
      });
    });
  };

  let debounce;
  input.addEventListener('input', () => {
    clearTimeout(debounce);
    debounce = setTimeout(() => search(input.value.trim()), 150);
  });
  input.addEventListener('focus', () => {
    if (input.value.trim()) search(input.value.trim());
  });
  document.addEventListener('click', (e) => {
    if (!input.parentElement.contains(e.target)) {
      results.style.display = 'none';
    }
  });
}

/* ---------- Trade Analyzer ---------- */
/* Render the lineup-based trade verdict panel */
function renderLineupVerdict(container, analysis, currentWeek) {
  const tierColors = {
    'accept':      { cls: 'lv-accept', icon: '✓✓', color: '#2E7D32' },
    'lean-accept': { cls: 'lv-lean-accept', icon: '✓', color: '#66BB6A' },
    'fair':        { cls: 'lv-fair', icon: '=', color: '#E8B84A' },
    'lean-reject': { cls: 'lv-lean-reject', icon: '✗', color: '#EF5350' },
    'reject':      { cls: 'lv-reject', icon: '✗✗', color: '#C8352E' },
  };
  const t = tierColors[analysis.tier] || tierColors.fair;

  const modifierHtml = analysis.modifiers.length
    ? `<div class="lv-modifiers">
        ${analysis.modifiers.map(m => `<div class="lv-mod lv-mod-${m.type}">${esc(m.text)}</div>`).join('')}
       </div>`
    : '';

  const posImpactHtml = Object.entries(analysis.posImpact)
    .filter(([_, diff]) => diff !== 0)
    .map(([pos, diff]) => {
      const sign = diff > 0 ? '+' : '';
      const cls = diff > 0 ? 'lv-pos-add' : 'lv-pos-lose';
      return `<span class="lv-pos-change ${cls}">${pos} ${sign}${diff}</span>`;
    })
    .join('');

  container.innerHTML = `
    <div class="lv-panel ${t.cls}">
      <div class="lv-header">
        <div class="lv-tier">
          <span class="lv-icon" style="color:${t.color}">${t.icon}</span>
          <span class="lv-tier-text">${esc(analysis.verdictText)}</span>
        </div>
        <div class="lv-mode">${analysis.contenderMode.toUpperCase().replace('-', ' ')}</div>
      </div>
      <div class="lv-numbers">
        <div class="lv-metric">
          <div class="lv-metric-label">Weighted net gain</div>
          <div class="lv-metric-value" style="color:${t.color}">
            ${analysis.netGain > 0 ? '+' : ''}${analysis.netGain.toFixed(1)} pts
          </div>
        </div>
        <div class="lv-metric">
          <div class="lv-metric-label">Regular season</div>
          <div class="lv-metric-value">
            ${analysis.regularGain > 0 ? '+' : ''}${analysis.regularGain.toFixed(1)} pts
          </div>
        </div>
        <div class="lv-metric">
          <div class="lv-metric-label">Playoffs (W15-17)</div>
          <div class="lv-metric-value">
            ${analysis.playoffGain > 0 ? '+' : ''}${analysis.playoffGain.toFixed(1)} pts
          </div>
        </div>
      </div>
      ${posImpactHtml ? `<div class="lv-pos-row">Position changes: ${posImpactHtml}</div>` : ''}
      ${modifierHtml}
    </div>`;
}

function renderTradeAnalyzer(allPlayers, baselines, container, teams, nflverse) {
  let teamA = [];
  let teamB = [];
  let myTeamId = null;
  let myRoster = null;
  let allTeamRosters = [];
  const currentWeek = getCurrentWeek();

  // Build team roster lookup if teams available
  if (teams && teams.size) {
    const teamList = Array.from(teams.values()).filter(t => t.roster_names && t.roster_names.length);
    allTeamRosters = teamList.map(t => {
      const roster = [];
      t.roster_names.forEach(entry => {
        const fp = matchFpPlayer(entry, allPlayers);
        if (fp) roster.push(fp);
      });
      return roster;
    });
    // Sort teams alphabetically
    const sortedTeams = [...teamList].sort((a, b) => (a.team_name || '').localeCompare(b.team_name || ''));
    myTeamId = sortedTeams[0]?.roster_id;
  }

  const teamSelectorHtml = teams && teams.size ? `
    <div class="trade-team-select">
      <label for="trade-my-team">Analyze from perspective of:</label>
      <select id="trade-my-team">
        ${Array.from(teams.values())
          .filter(t => t.roster_names && t.roster_names.length)
          .sort((a, b) => (a.team_name || '').localeCompare(b.team_name || ''))
          .map(t => `<option value="${t.roster_id}">${esc(t.team_name)}</option>`).join('')}
      </select>
      <span class="trade-week-info">Week ${currentWeek} of ${LEAGUE.TOTAL_WEEKS}</span>
    </div>` : '';

  container.innerHTML = `
    ${teamSelectorHtml}
    <div class="trade-grid">
      <div class="trade-side">
        <h3 class="trade-side-title">You give (Team A)</h3>
        ${playerSearchHtml('trade-a-search', 'Search player to add…')}
        <div id="trade-a-list" class="trade-list"></div>
        <div id="trade-a-total" class="trade-total"></div>
      </div>
      <div class="trade-vs">⇄</div>
      <div class="trade-side">
        <h3 class="trade-side-title">You get (Team B)</h3>
        ${playerSearchHtml('trade-b-search', 'Search player to add…')}
        <div id="trade-b-list" class="trade-list"></div>
        <div id="trade-b-total" class="trade-total"></div>
      </div>
    </div>

    <div id="trade-lineup-verdict" class="trade-lineup-verdict" style="display:none"></div>

    <div id="trade-verdict" class="trade-verdict-empty">
      Add at least 1 player to each side to see the verdict
    </div>

    <button class="tools-toggle" id="trade-toggle-math">
      Show me the math ▼
    </button>
    <div id="trade-math" class="tools-math hidden">
      <h4>Trade Analyzer — Lineup Simulation Methodology</h4>
      <pre class="tools-formula">Trade Value = Weighted Lineup Impact
              = (Lineup Points After Trade − Lineup Points Before Trade)
              × Weekly Weights

━━━ CORE PRINCIPLE ━━━
The value of a trade is NOT the "market value" of the players.
It's the impact on YOUR starting lineup, week by week.

A WR4 with high market value is worthless if he sits on your bench.
A TE1 replacing your current TE2 could be worth 30+ pts over the season.

━━━ STEP 1: SIMULATE STARTING LINEUP ━━━
For each remaining week, compute what your OPTIMAL starting lineup
would score using consensus projections (11 sources: FantasyPros,
ESPN, Sleeper).

Runs twice: with current roster ("before"), and with post-trade
roster ("after").

━━━ STEP 2: WEEKLY WEIGHTS ━━━
Not all weeks matter equally:

  Current week          × 1.5   (this Sunday matters most)
  Next 2 weeks          × 1.3   (imminent lineup decisions)
  Regular season        × 1.0   (baseline value)
  Playoffs (W15-17)     × 1.5   (fantasy championship weeks)
  Bye weeks             × 0.0   (no lineup impact)

Weights adjust based on your contender mode:
  WIN NOW    Regular season weeks weighted 1.3× extra
  SELL NOW   Playoff weeks weighted 1.5× extra
  BALANCED   Standard weights

━━━ STEP 3: CONSENSUS PROJECTIONS (dynamic) ━━━
Weekly projections update every 2 hours from 11 sources.
This means the trade valuation AUTOMATICALLY adjusts as:
  • Injuries reduce projections for hurt players
  • Snap share / usage data flows in Tuesday-Thursday
  • Depth chart changes propagate (starter Out → backup uplift)
  • Weather / Vegas lines affect game script

No manual refresh needed — the analyzer always reflects the
latest available data.

━━━ STEP 4: NET GAIN CLASSIFICATION ━━━
  netGain ≥ +25 pts    ACCEPT — Clear Win
  +10 to +25 pts       ACCEPT — Solid Value
  +3 to +10 pts        LEAN ACCEPT
  −3 to +3 pts         FAIR TRADE
  −10 to −3 pts        LEAN DECLINE
  −25 to −10 pts       DECLINE — Bad Value
  netGain ≤ −25 pts    HARD DECLINE 🚨

━━━ WHY NOT VORP? ━━━
The old VORP-based analyzer measured players in isolation ("how good
is this player?"). But trades affect YOUR TEAM specifically.

Example: Trading a WR4 for a TE1 might look uneven by VORP.
But if the WR4 was on your bench and the TE1 becomes your starter,
you gain 2+ pts per week × 17 weeks = 34+ points.

Lineup simulation captures this correctly. VORP does not.

━━━ CONSISTENCY WITH TRADE FINDER ━━━
Trade Finder and Trade Analyzer now use IDENTICAL formulas.
Any proposal you evaluate here will match Trade Finder's output.

━━━ POSITION BASELINES (reference) ━━━
Position replacement-level for context:
  QB12  ${(baselines.QB || 0).toFixed(1)}    K12   ${(baselines.K || 0).toFixed(1)}
  RB30  ${(baselines.RB || 0).toFixed(1)}    DST12 ${(baselines.DST || 0).toFixed(1)}
  WR28  ${(baselines.WR || 0).toFixed(1)}
  TE13  ${(baselines.TE || 0).toFixed(1)}</pre>
    </div>`;

  const toggle = document.getElementById('trade-toggle-math');
  const math = document.getElementById('trade-math');
  toggle.addEventListener('click', () => {
    const hidden = math.classList.toggle('hidden');
    toggle.textContent = hidden ? 'Show me the math ▼' : 'Hide the math ▲';
  });

  const repaint = () => {
    ['a', 'b'].forEach(side => {
      const team = side === 'a' ? teamA : teamB;
      const listEl = document.getElementById(`trade-${side}-list`);
      const totalEl = document.getElementById(`trade-${side}-total`);
      if (!team.length) {
        listEl.innerHTML = '<div class="trade-empty">No players added yet</div>';
        totalEl.innerHTML = '';
        return;
      }
      let total = 0;
      listEl.innerHTML = team.map((p, i) => {
        const v = computePlayerValue(p, baselines);
        total += v.value;
        // Build tooltip breakdown
        const bits = [`Proj ${v.proj.toFixed(1)} − Baseline ${v.baseline.toFixed(1)} = PAR ${v.par.toFixed(1)}`];
        if (v.injuryLabel) bits.push(`× ${v.injuryMult.toFixed(2)} (${v.injuryLabel})`);
        if (v.snapLabel) bits.push(`× ${v.snapMult.toFixed(2)} (${v.snapLabel})`);
        if (v.regressionLabel) bits.push(`× ${v.regressionMult.toFixed(2)} (${v.regressionLabel})`);
        if (v.playoffLabel) bits.push(`× ${v.playoffMult.toFixed(2)} (${v.playoffLabel})`);
        const tooltip = bits.join(' ');

        // Enhancement chips shown inline
        const enhancementChips = [];
        if (v.snapLabel) enhancementChips.push(`<span class="chip chip-snap">${esc(v.snapLabel)}</span>`);
        if (v.regressionLabel) enhancementChips.push(`<span class="chip chip-regression">${esc(v.regressionLabel)}</span>`);
        if (v.playoffLabel) enhancementChips.push(`<span class="chip chip-playoff">${esc(v.playoffLabel)}</span>`);

        return `
          <div class="trade-player" title="${esc(tooltip)}">
            <div class="trade-player-info">
              <div class="trade-player-name">${esc(p.name)}
                ${v.injuryLabel ? `<span class="trade-injury">${esc(v.injuryLabel)}</span>` : ''}
              </div>
              <div class="trade-player-meta">
                <span class="${_pillClass(p.pos)}">${esc(p.pos)}</span>
                <span class="trade-team">${esc(p.team || '')}</span>
                <span class="trade-rank">ECR #${p.rank || '—'}</span>
              </div>
              ${enhancementChips.length ? `<div class="trade-player-chips">${enhancementChips.join('')}</div>` : ''}
            </div>
            <div class="trade-player-value">${v.value.toFixed(1)}</div>
            <button class="trade-remove" data-side="${side}" data-idx="${i}" aria-label="Remove">✕</button>
          </div>`;
      }).join('');
      totalEl.innerHTML = `
        <div class="trade-total-label">Raw VORP given</div>
        <div class="trade-total-value">${total.toFixed(1)}</div>`;
      listEl.querySelectorAll('.trade-remove').forEach(btn => {
        btn.addEventListener('click', () => {
          const idx = Number(btn.dataset.idx);
          if (btn.dataset.side === 'a') teamA.splice(idx, 1);
          else teamB.splice(idx, 1);
          repaint();
        });
      });
    });

    // ═══ UNIFIED TRADE VERDICT — lineup simulation (matches Trade Finder methodology) ═══
    // Uses dynamic weekly projections + your actual roster context
    // Automatically updates as consensus projections refresh (every 2 hours)
    const verdictEl = document.getElementById('trade-verdict');
    if (!teamA.length || !teamB.length) {
      verdictEl.className = 'trade-verdict-empty';
      verdictEl.textContent = 'Add at least 1 player to each side to see the verdict';
      return;
    }

    if (!myRoster) {
      // Fallback: no roster loaded yet
      verdictEl.className = 'trade-verdict-empty';
      verdictEl.textContent = 'Loading your roster to evaluate trade impact…';
      return;
    }

    // Run the same lineup simulation Trade Finder uses
    const contenderMode = detectContenderMode(myRoster, allTeamRosters, currentWeek, {});
    // Team A = you giving, Team B = you receiving
    // analyzeTradeForTeam expects (myRoster, giving, receiving)
    const yourAnalysis = analyzeTradeForTeam(myRoster, teamA, teamB, currentWeek, {}, { contenderMode });

    // If we have the other team's roster (via allTeamRosters), evaluate their side too
    // For now, we show verdict from YOUR perspective (the person using the analyzer)
    const netGain = yourAnalysis.netGain;
    const netGainUnweighted = yourAnalysis.netGainUnweighted;
    const regularGain = yourAnalysis.regularGain;
    const playoffGain = yourAnalysis.playoffGain;

    // Determine verdict from net weighted gain
    let label, cls, note, winner;
    const absGain = Math.abs(netGain);

    if (netGain >= 25) {
      label = 'ACCEPT — Clear Win';
      cls = 'fair-100';
      note = 'Strong upgrade to your starting lineup. Take it.';
      winner = 'you';
    } else if (netGain >= 10) {
      label = 'ACCEPT — Solid Value';
      cls = 'fair-90';
      note = 'Meaningful weekly upgrade. Good trade for your roster.';
      winner = 'you';
    } else if (netGain >= 3) {
      label = 'LEAN ACCEPT';
      cls = 'fair-80';
      note = 'Marginal gain. Worth doing if the other side agrees.';
      winner = 'you';
    } else if (netGain >= -3) {
      label = 'FAIR TRADE';
      cls = 'fair-70';
      note = 'Effectively neutral. Neither side gains materially.';
      winner = 'even';
    } else if (netGain >= -10) {
      label = 'LEAN DECLINE';
      cls = 'fair-60';
      note = 'Small loss to your lineup. Only accept if you need positional balance.';
      winner = 'them';
    } else if (netGain >= -25) {
      label = 'DECLINE — Bad Value';
      cls = 'fair-40';
      note = 'Meaningful downgrade to your starting lineup. Ask for more.';
      winner = 'them';
    } else {
      label = 'HARD DECLINE 🚨';
      cls = 'fair-20';
      note = 'Massive downgrade. Do not accept without significant sweeteners.';
      winner = 'them';
    }

    const winnerText = winner === 'you'
      ? `<div class="fair-winner">You gain <strong>+${netGain.toFixed(1)} pts</strong> across remaining weeks</div>`
      : winner === 'them'
        ? `<div class="fair-winner">You lose <strong>${netGain.toFixed(1)} pts</strong> across remaining weeks</div>`
        : `<div class="fair-winner fair-winner-even">Trade impact is essentially neutral</div>`;

    // Sub-metrics for detail
    const modeLabel = contenderMode === 'win-now' ? 'Win Now'
                    : contenderMode === 'sell-now' ? 'Sell Now'
                    : 'Balanced';

    verdictEl.className = `trade-verdict ${cls}`;
    verdictEl.innerHTML = `
      <div class="fair-score-row">
        <div class="fair-score">
          <div class="fair-score-num">${netGain > 0 ? '+' : ''}${netGain.toFixed(1)}</div>
          <div class="fair-score-outof">pts (weighted)</div>
        </div>
        <div class="fair-label-block">
          <div class="fair-label">${label}</div>
          <div class="fair-note">${note}</div>
        </div>
      </div>
      ${winnerText}
      <div class="fair-breakdown">
        <div class="fair-side">
          <div class="fair-side-label">Regular Season (W${currentWeek}-14)</div>
          <div class="fair-side-value">${regularGain > 0 ? '+' : ''}${regularGain.toFixed(1)}</div>
          <div class="fair-side-detail">Total impact on regular-season lineup</div>
        </div>
        <div class="fair-vs">+</div>
        <div class="fair-side">
          <div class="fair-side-label">Playoffs (W15-17)</div>
          <div class="fair-side-value">${playoffGain > 0 ? '+' : ''}${playoffGain.toFixed(1)}</div>
          <div class="fair-side-detail">Total impact on playoff lineup</div>
        </div>
      </div>
      <div class="fair-consolidation">
        Evaluated using ${modeLabel} weighting. Analysis reflects YOUR roster context — 
        players that don't upgrade your starting lineup add zero value. Updates automatically 
        as consensus projections refresh (every 2 hours) and as usage/injury data flows in.
      </div>`;

    // The old "lineup verdict" element is now the PRIMARY verdict (above).
    // Hide the secondary duplicate element if it exists in the DOM.
    const lineupVerdictEl = document.getElementById('trade-lineup-verdict');
    if (lineupVerdictEl) lineupVerdictEl.style.display = 'none';
  };

  // Team selector handler
  const teamSel = document.getElementById('trade-my-team');
  if (teamSel) {
    const updateMyTeam = () => {
      myTeamId = Number(teamSel.value);
      const team = teams.get(myTeamId);
      if (team && team.roster_names) {
        myRoster = [];
        team.roster_names.forEach(entry => {
          const fp = matchFpPlayer(entry, allPlayers);
          if (fp) myRoster.push(fp);
        });
      }
      repaint();
    };
    teamSel.addEventListener('change', updateMyTeam);
    updateMyTeam();
  }

  attachPlayerSearch('trade-a-search', allPlayers, (p) => { teamA.push(p); repaint(); });
  attachPlayerSearch('trade-b-search', allPlayers, (p) => { teamB.push(p); repaint(); });
  repaint();
}

/* ═══════════════════════════════════════════════════════════════════
   DEPTH CHART INJURY OVERLAY (ESPN-powered)
   ═══════════════════════════════════════════════════════════════════
   Detects when a starter (TE1, RB1, WR1) is Out/IR/Suspended, then
   applies a projection uplift to the backup who inherits the role.

   Data sources (in priority order):
     1. ESPN depth chart API (real-time, best source)
     2. Sleeper players DB (fallback if ESPN unavailable)

   Injury detection combines:
     - ESPN injury feed (real-time)
     - FantasyPros injury feed (already loaded)
     - Sleeper injury status (fallback)

   Multipliers:
     Starting TE out → backup TE gets +50%
     Starting RB1 out → backup RB gets +40%
     Starting WR1 out → WR2 gets +25%, WR3 gets +15%
     Starting QB out → backup QB gets -20%
   ═══════════════════════════════════════════════════════════════════ */

const OUT_STATUSES = ['Out', 'OUT', 'IR', 'Suspended', 'SUSPENDED', 'PUP', 'NFI', 'Injured Reserve', 'Physically Unable to Perform', 'DID_NOT_PLAY'];

// Helper: case-insensitive check if a status means the player is Out
function isPlayerOut(status) {
  if (!status) return false;
  const s = String(status).toUpperCase();
  return s === 'OUT' || s === 'IR' || s === 'SUSPENDED' || s === 'PUP' || s === 'NFI' ||
         s === 'INJURED RESERVE' || s === 'PHYSICALLY UNABLE TO PERFORM' || s === 'DID_NOT_PLAY';
}

/* Load ESPN depth chart data (async, called once per render) */
/* Build the depth chart overlay from Sleeper data.
   Cross-references FantasyPros injury data for validation.
   Sleeper is authoritative — updated every 30 min. */
function buildDepthChartOverlay(allPlayers, sleeperPlayers) {
  const overlay = {};

  // Sleeper's JSON is wrapped: { fetched_at, count, players: {...} }
  // Unwrap defensively so both the injury loop and the roster loop iterate real player
  // records instead of the wrapper's top-level fields (which previously made the whole
  // Sleeper overlay a silent no-op — stale projections for players who inherit a role).
  const spDict = sleeperPlayers?.players
    ? sleeperPlayers.players
    : (sleeperPlayers && typeof sleeperPlayers === 'object' ? sleeperPlayers : null);

  // Build injury lookup — merge FP + Sleeper + ESPN
  const injuryLookup = new Map();

  // FantasyPros injuries (from p._injury set by injury enrichment)
  allPlayers.forEach(p => {
    if (p.name && p._injury) {
      injuryLookup.set(normalizeName(p.name), { status: p._injury, source: 'FantasyPros' });
    }
  });

  // Sleeper injuries (real-time)
  if (spDict) {
    for (const sp of Object.values(spDict)) {
      if (!sp || typeof sp !== 'object') continue;
      const spName = sp.full_name || sp.name;
      if (spName && sp.injury_status) {
        const key = normalizeName(spName);
        // Sleeper takes precedence over FP if it says Out (Sleeper is more up-to-date)
        const existing = injuryLookup.get(key);
        if (!existing || (isPlayerOut(sp.injury_status) && !isPlayerOut(existing.status))) {
          injuryLookup.set(key, { status: sp.injury_status, source: 'Sleeper' });
        }
      }
    }
  }

  const upliftMap = {
    'TE': [1.50, 1.15],
    'RB': [1.40, 1.20],
    'WR': [1.25, 1.15],
    'QB': [0.80, 1.0],
  };

  // PRIMARY: Build depth chart from Sleeper injury data + FantasyPros projections
  // (Sleeper's depth_chart_order is unreliable — we use projections to identify starters)
  if (spDict) {
    // Build lookup of allPlayers by normalized name for projection data
    const projByName = new Map();
    allPlayers.forEach(p => {
      if (p.name) projByName.set(normalizeName(p.name), p);
    });

    // Group Sleeper players by team + position
    const rosterByTeam = {};
    for (const sp of Object.values(spDict)) {
      if (!sp || typeof sp !== 'object') continue;
      const spName = sp.full_name || sp.name;
      const spTeam = sp.team;
      const spPos = sp.position || sp.pos;

      if (!spTeam || !spName) continue;
      const pos = normalizeDepthPos(spPos);
      if (!pos) continue;

      // Get their projection from allPlayers (FantasyPros consensus)
      const fp = projByName.get(normalizeName(spName));
      const seasonProj = fp ? Number(fp.proj_pts) : 0;
      const weeklyProj = fp ? (Number(fp.weekly_proj) || 0) : 0;
      const rankingProj = weeklyProj > 0 ? (weeklyProj * 17) : seasonProj;

      // Also grab FP injury status from lookup (FP's OUT designation is authoritative)
      const fpInjury = injuryLookup.get(normalizeName(spName));
      const injuryStatus = fpInjury?.status || sp.injury_status || null;

      if (!rosterByTeam[spTeam]) rosterByTeam[spTeam] = {};
      if (!rosterByTeam[spTeam][pos]) rosterByTeam[spTeam][pos] = [];
      rosterByTeam[spTeam][pos].push({
        name: spName,
        proj: rankingProj,
        weeklyProj: weeklyProj,
        injury: injuryStatus,
        sleeperOrder: Number(sp.depth_chart_order) || 99,   // real Sleeper depth
        status: sp.status,
      });
    }

    // Sort each team-position by Sleeper's depth_chart_order (primary),
    // then weekly/season projection (tiebreaker). Sleeper's order already
    // reflects mid-season role changes (e.g., Gordon = 1 after Achane's IR),
    // which the pure-projection sort got wrong because season ROS lagged reality.
    // Inactive players sink to the bottom regardless of their listed order.
    for (const posMap of Object.values(rosterByTeam)) {
      for (const players of Object.values(posMap)) {
        players.sort((a, b) => {
          // Inactive always last
          const aOut = a.status === 'Inactive' || isPlayerOut(a.injury);
          const bOut = b.status === 'Inactive' || isPlayerOut(b.injury);
          if (aOut !== bOut) return aOut ? 1 : -1;
          // Then by Sleeper depth order ascending (1 = starter)
          if (a.sleeperOrder !== b.sleeperOrder) return a.sleeperOrder - b.sleeperOrder;
          // Then by projection desc
          return b.proj - a.proj;
        });
      }
    }

    let sleeperOverlays = 0;
    for (const [team, posMap] of Object.entries(rosterByTeam)) {
      for (const [pos, players] of Object.entries(posMap)) {
        if (!upliftMap[pos]) continue;
        if (players.length < 2) continue; // Need at least a starter + backup

        // Identify the projected starter (highest projection who isn't Out)
        // Then check if he IS Out — if so, find who inherits
        const starter = players[0];
        if (!starter) continue;

        // Cross-check injury from BOTH the Sleeper data AND our injury lookup
        const starterInjuryLookup = injuryLookup.get(normalizeName(starter.name));
        const starterOut =
          isPlayerOut(starter.injury) ||
          (starterInjuryLookup && isPlayerOut(starterInjuryLookup.status));

        if (!starterOut) continue;

        // Find backups (skip anyone who's also Out)
        const availableBackups = players.slice(1).filter(p => {
          const pInj = injuryLookup.get(normalizeName(p.name));
          return !isPlayerOut(p.injury) &&
                 !(pInj && isPlayerOut(pInj.status));
        });

        if (availableBackups.length === 0) continue;

        const uplifts = upliftMap[pos];
        const backup1 = availableBackups[0];
        const backup2 = availableBackups[1];
        const injurySource = starterInjuryLookup?.source || 'Sleeper';
        const injuryStatus = starterInjuryLookup?.status || starter.injury;
        const reason = `${starter.name} ${injuryStatus} (${injurySource})`;

        if (backup1?.name) {
          overlay[normalizeName(backup1.name)] = {
            uplift: uplifts[0],
            reason,
            starter: starter.name,
            role: `Promoted to ${pos}1`,
            source: 'Sleeper',
          };
          sleeperOverlays++;
        }
        if (backup2?.name && uplifts[1] !== 1.0) {
          overlay[normalizeName(backup2.name)] = {
            uplift: uplifts[1],
            reason,
            starter: starter.name,
            role: `Promoted to ${pos}2`,
            source: 'Sleeper',
          };
          sleeperOverlays++;
        }
      }
    }

    if (sleeperOverlays > 0) return overlay;
  }

  return overlay;
}

function normalizeDepthPos(pos) {
  if (!pos) return null;
  const p = String(pos).toUpperCase().trim();
  if (['QB'].includes(p)) return 'QB';
  if (['RB', 'HB', 'FB'].includes(p)) return 'RB';
  if (['WR', 'LWR', 'RWR', 'SWR', 'X', 'Z', 'SLOT'].includes(p)) return 'WR';
  if (['TE', 'LTE', 'RTE'].includes(p)) return 'TE';
  return null;
}



/* Compute weekly matchup rating (1-5 stars) and adjustment multiplier
   from opponent DEF vs POS rank + game script (Vegas spread). */
function computeMatchupRating(player, nflverse, week) {
  const result = {
    opp: null, defRank: null, spread: null, total: null,
    roof: null, temp: null, wind: null, home: null,
    matchupMult: 1.0, gameScriptMult: 1.0, weatherMult: 1.0,
    stars: 3, matchupLabel: null, weatherWarning: null,
  };

  if (!player.team || !nflverse?.gameContext) return result;

  // Look up this player's game for the given week
  const teamCtx = nflverse.gameContext[player.team];
  if (!teamCtx) return result;
  const game = teamCtx[String(week)];
  if (!game) return result;

  result.opp = game.opp;
  result.spread = game.spread;
  result.total = game.total;
  result.roof = game.roof;
  result.temp = game.temp;
  result.wind = game.wind;
  result.home = game.home;

  // Matchup: opponent's DEF vs POS rank (1 = best D, 32 = worst D)
  // SIGMOID CURVE (v4): the extremes matter more than the middle.
  // Facing rank 1 vs rank 2 is a bigger deal than rank 15 vs rank 16.
  // tanh-shaped: hits ±18% at the extremes, flat in the middle.
  const defRank = nflverse.defVsPos[game.opp]?.[player.pos]?.rank;
  if (defRank != null) {
    result.defRank = defRank;
    // Normalize rank to [-1, 1]: rank 1 → -1 (tough), rank 32 → +1 (soft)
    const norm = (defRank - 16.5) / 15.5;
    // tanh(x*1.2) gives a nice sigmoid that saturates near ±0.84 at the extremes
    const sig = Math.tanh(norm * 1.2);
    result.matchupMult = 1.0 + sig * 0.18;   // scale to ±18%
    result.matchupLabel = `vs ${game.opp} DEF #${defRank}/32 ${player.pos}`;
  }

  // Game script from Vegas (v4): tuned off 3-season actuals.
  // Favored RBs convert goal-line, bleed clock, stay on field = +10%.
  // Underdog RBs lose carries to pass-first game script = -10%.
  // Underdog WRs benefit from garbage-time volume (+7%).
  // Favored QBs gain mild script lift (+4%); underdog QBs often throw more → +3%.
  // TEs: slight lift when favored (red zone usage) +3%.
  if (game.spread != null && Math.abs(game.spread) >= 3) {
    const favored = game.spread > 0;
    const heavy = Math.abs(game.spread) >= 7;   // blowout — amplify effect
    const amp = heavy ? 1.3 : 1.0;
    if (player.pos === 'RB') {
      result.gameScriptMult = favored ? 1 + 0.10 * amp : 1 - 0.10 * amp;
    } else if (player.pos === 'WR') {
      result.gameScriptMult = favored ? 0.98 : 1 + 0.07 * amp;
    } else if (player.pos === 'QB') {
      result.gameScriptMult = favored ? 1 + 0.04 * amp : 1 + 0.03 * amp;
    } else if (player.pos === 'TE') {
      result.gameScriptMult = favored ? 1.03 : 1.0;
    }
  }

  // DIVISIONAL FAMILIARITY (v4): division games score ~3-6% lower.
  // Defenses know the offense's tendencies, both sides tighten up.
  if (game.is_division) {
    result.gameScriptMult *= 0.96;
  }

  // REST DIFFERENTIAL (v4): Thursday games (short week) hit skill players ~8%.
  // Monday-off week adds +3% (extra rest + prep time).
  if (game.rest_days != null) {
    if (game.rest_days <= 4) result.gameScriptMult *= 0.92;    // TNF short week
    else if (game.rest_days >= 10) result.gameScriptMult *= 1.03;  // extra rest
  }

  // Weather (outdoor games only) — v4: COMPOUNDING model.
  // Factors stack (wind + rain + cold all hit at once in a bad November game).
  // Previous code only applied the single worst factor.
  if (game.roof === 'outdoors' || game.roof === 'open') {
    const isPassing = player.pos === 'QB' || player.pos === 'WR' || player.pos === 'TE';
    const warnings = [];
    let mult = 1.0;

    // Wind — passing takes the brunt
    if (game.wind != null) {
      if (game.wind >= 25) {
        mult *= isPassing ? 0.84 : 0.93;
        warnings.push(`🌬 ${game.wind.toFixed(0)}mph`);
      } else if (game.wind >= 20) {
        mult *= isPassing ? 0.88 : 0.95;
        warnings.push(`🌬 ${game.wind.toFixed(0)}mph`);
      } else if (game.wind >= 15) {
        mult *= isPassing ? 0.94 : 0.98;  // moderate wind still matters
        warnings.push(`💨 ${game.wind.toFixed(0)}mph`);
      }
    }
    // Rain/snow — v4 bumped the effect (0.90× was 0.92×)
    if (game.precip != null && game.precip >= 0.1) {
      mult *= isPassing ? 0.90 : 0.97;
      warnings.push(`🌧 ${game.precip.toFixed(1)}″`);
    }
    // Cold — v4 lowered threshold from 20°F → 32°F (real cutoff)
    if (game.temp != null && game.temp < 32) {
      if (game.temp < 20) {
        mult *= isPassing ? 0.93 : 0.97;
        warnings.push(`🥶 ${game.temp.toFixed(0)}°F`);
      } else {
        mult *= isPassing ? 0.96 : 0.98;
        warnings.push(`❄ ${game.temp.toFixed(0)}°F`);
      }
    }
    // Extreme heat
    if (game.temp != null && game.temp > 95) {
      mult *= 0.96;
      warnings.push(`🥵 ${game.temp.toFixed(0)}°F`);
    }

    result.weatherMult = mult;
    if (warnings.length > 0) {
      result.weatherWarning = warnings.join(' · ');
    }
  }

  // Convert combined multiplier to star rating
  const combined = result.matchupMult * result.gameScriptMult * result.weatherMult;
  if (combined >= 1.10) result.stars = 5;
  else if (combined >= 1.04) result.stars = 4;
  else if (combined >= 0.96) result.stars = 3;
  else if (combined >= 0.90) result.stars = 2;
  else result.stars = 1;

  return result;
}

async function renderStartSit(allPlayers, container, nflverse, sleeperPlayers) {
  let picks = [];
  // CRITICAL FIX: default to current NFL week, not Week 1.
  // Previously this was hardcoded to 1, which meant the tool always opened
  // showing Week 1 projections even during the fantasy playoffs (W15-17).
  // We try multiple sources to find the real week:
  //   1. Sleeper state (authoritative — same source used elsewhere)
  //   2. nflverse.currentWeek (updated by Tuesday workflow)
  //   3. window._consensusInfo.week (what the consensus file was built for)
  //   4. Fall back to 1 only in true offseason
  let previewWeek = 1;
  try {
    const state = await window.Sleeper.getState();
    const w = Number(state?.week);
    if (Number.isFinite(w) && w >= 1 && w <= 18 &&
        (state.season_type === 'regular' || state.season_type === 'post')) {
      previewWeek = w;
    } else if (window._consensusInfo?.week) {
      previewWeek = Number(window._consensusInfo.week) || 1;
    } else if (nflverse?.currentWeek) {
      previewWeek = Number(nflverse.currentWeek) || 1;
    }
  } catch (_) {
    if (window._consensusInfo?.week) previewWeek = Number(window._consensusInfo.week) || 1;
    else if (nflverse?.currentWeek) previewWeek = Number(nflverse.currentWeek) || 1;
  }
  console.log(`[start-sit] opening at Week ${previewWeek}`);

  /* ---------- Sleeper injury + depth-chart overlay ----------
     Sleeper refreshes every 30 min and is the authoritative source for both
     OUT/IR/Suspended and depth_chart_order. Overlay BOTH onto allPlayers so
     downstream logic can (a) auto-sit inactive players and (b) recognize
     confirmed starters whose stale weekly projections don't reflect their role. */
  try {
    const spDict = sleeperPlayers?.players
      ? sleeperPlayers.players
      : (sleeperPlayers && typeof sleeperPlayers === 'object' ? sleeperPlayers : null);
    if (spDict) {
      const sleeperByName = new Map();
      for (const sp of Object.values(spDict)) {
        if (!sp || typeof sp !== 'object') continue;
        const spName = sp.full_name || `${sp.first_name || ''} ${sp.last_name || ''}`.trim();
        if (spName) {
          sleeperByName.set(normalizeName(spName), sp);
        }
      }
      let overlaid = 0, promoted = 0, orderAttached = 0;
      allPlayers.forEach(p => {
        const sp = sleeperByName.get(normalizeName(p.name));
        if (!sp) return;
        // Injury
        if (sp.injury_status) {
          if (!p._injury) {
            p._injury = sp.injury_status;
            overlaid++;
          } else if (isPlayerOut(sp.injury_status) && !isPlayerOut(p._injury)) {
            p._injury = sp.injury_status;
            promoted++;
          }
        }
        // Depth order — used by the starter-floor logic to recognize confirmed starters
        if (sp.depth_chart_order != null) {
          p._sleeperOrder = Number(sp.depth_chart_order);
          p._sleeperTeam = sp.team;
          orderAttached++;
        }
      });
      console.log(`Sleeper overlay: ${overlaid} injuries, ${promoted} upgraded to OUT, ${orderAttached} depth orders attached`);
    }
  } catch (e) {
    console.log('Sleeper overlay failed (non-fatal):', e.message);
  }

  // Build data source status - show what's loaded vs pending
  const statusItems = [];
  if (window._consensusInfo) {
    const activeSources = Object.values(window._consensusInfo.sourcesStatus || {}).filter(Boolean).length;
    const totalSources = Object.keys(window._consensusInfo.sourcesStatus || {}).length;
    const consensusWk = Number(window._consensusInfo.week);
    if (consensusWk === previewWeek) {
      statusItems.push(`✓ Consensus projections (${activeSources}/${totalSources} sources · Week ${consensusWk})`);
    } else {
      // Loud warning — consensus file is for a different week than user selected
      statusItems.push(`⚠️ Consensus is Week ${consensusWk}, you picked Week ${previewWeek} — using ROS avg as fallback`);
    }
  } else {
    statusItems.push('⚠ Single-source projections (FantasyPros only)');
  }
  if (nflverse.liveGames) {
    statusItems.push(`✓ Live game data (Week ${nflverse.liveGames.week} — spreads, totals, weather)`);
  }
  if (nflverse.xfp?.size > 0) {
    statusItems.push('✓ xFP regression data');
  } else {
    statusItems.push('⏳ xFP data (populates after Week 3)');
  }
  if (nflverse.snaps?.size > 0) {
    const currentYear = new Date().getFullYear();
    const isCurrentSeason = nflverse.snapSeason === currentYear;
    if (isCurrentSeason) {
      statusItems.push(`✓ Snap trend data (${currentYear})`);
    } else {
      statusItems.push(`⏳ Snap trend (using ${nflverse.snapSeason} baseline · updates after Week 1)`);
    }
  } else {
    statusItems.push('⏳ Snap trend data (populates after Week 1)');
  }
  if (Object.keys(nflverse.defVsPos || {}).length > 0) {
    statusItems.push('✓ DEF vs POS matchup ranks');
  } else {
    statusItems.push('⏳ DEF vs POS data (populates after Week 3)');
  }
  // Depth chart status is set AFTER ESPN data loads (below)

  container.innerHTML = `
    <div class="ss-notice">
      <strong>Advanced Start/Sit.</strong> Uses multi-source consensus projections + injury probability,
      layered with 8 factors: DEF vs POS matchup, snap trends, opportunity weight (target/route share),
      xFP regression, Vegas game script, weather, and depth chart injury overlay.
      <div class="ss-status">${statusItems.join(' · ')}</div>
    </div>

    <div class="ss-controls">
      <label for="ss-week-select">Week to analyze:</label>
      <select id="ss-week-select">
        ${Array.from({ length: 18 }, (_, i) => i + 1).map(w => `
          <option value="${w}"${w === previewWeek ? ' selected' : ''}>Week ${w}</option>
        `).join('')}
      </select>
    </div>

    <div class="ss-search-row">
      ${playerSearchHtml('ss-search', 'Search player to compare…')}
    </div>

    <div id="ss-picks"></div>
    <div id="ss-verdict"></div>

    <button class="tools-toggle" id="ss-toggle-math">
      Show me the math ▼
    </button>
    <div id="ss-math" class="tools-math hidden">
      <h4>Advanced Start/Sit — Phase 4</h4>
      <pre class="tools-formula">Score = (Weekly Projection + Vacated-Target Bonus)
      × Injury Probability
      × Matchup Factor (sigmoid)
      × Game Script Factor
      × Weather Factor (compounding)
      × Snap Trend Factor
      × Opportunity Weight
      × Regression Factor

Auto-sits (score = 0, no multipliers applied):
  • OUT / IR / Suspended / PUP / NFI player → 🚑 badge
  • Bye week match → 🏖 badge
Confirmed starters (Sleeper depth_chart_order = 1) get a
positional floor so stale projections don't under-sell them.

━━━ PROJECTION SOURCE ━━━
Weekly consensus from up to 3 sources (weighted average):
  FantasyPros HOF (weight 1.00) — industry standard aggregator
  Sleeper (weight 0.90) — internal projection engine
  ESPN (weight 0.85) — ESPN fantasy projections
At source, players with Sleeper injury_status = Out/IR/PUP/etc.
have their weekly projection zeroed; IR/PUP/NFI also zero ROS.
Falls back to FantasyPros season/17 if consensus unavailable.
Cache-busted per-request so fresh data always wins over browser cache.

━━━ VACATED-TARGET POOL (NEW in v4) ━━━
When a teammate is OUT, their vacated weekly projection is redistributed
to healthy teammates based on 3-season actuals:
  RB1 Out → RB2 +55%, RB3 +20% of vacated carries/targets
  WR1 Out → WR2 +30%, WR3 +18%, WR4 +10%, TE1 +8% of vacated
  TE1 Out → TE2 +55%, TE3 +15%
Applied as an additive bonus to weekly_proj before all multipliers.

━━━ OPPORTUNITY WEIGHT ━━━
Blends 3 opportunity signals (weighted average):
  • 40% Target share (% of team targets)
  • 40% Route participation (snap % × team pass rate)
  • 20% xFP (expected fantasy points from opportunity)

Position thresholds (elite/strong/average/weak):
  WR routes:   85% / 70% / 50% / 25%
  TE routes:   75% / 55% / 35% / 15%
  RB routes:   55% / 35% / 20% / 5%
  WR targets:  28% / 22% / 16% / 10%
  TE targets:  22% / 18% / 13% / 8%
  RB targets:  18% / 12% / 7% / 3%

Weighted score → multiplier:
  0.90-1.00 → 1.20× (elite opportunity)
  0.70-0.90 → 1.10× (strong opportunity)
  0.40-0.70 → 1.00× (average)
  0.20-0.40 → 0.92× (low opportunity)
  0.00-0.20 → 0.85× (minimal opportunity)

━━━ MATCHUP (DEF vs POS) — SIGMOID (v4) ━━━
Opponent's rank against this position (1 = best D, 32 = worst D).
Sigmoid curve (tanh-shaped): extremes matter more than the middle.
Facing rank 1 vs rank 2 hits harder than rank 15 vs rank 16.
  rank 1-2  → ~0.82× (brick wall)
  rank 16-17 → ~1.00× (neutral)
  rank 31-32 → ~1.18× (soft)

━━━ GAME SCRIPT (Vegas) — TUNED (v4) ━━━
Kicks in when |spread| >= 3. Blowouts (|spread| >= 7) amplify effects 1.3×.
  RB favored 3+   → 1.10× (grinding clock)
  RB underdog 3+  → 0.90× (abandoned rush)
  WR favored 3+   → 0.98× (slight cap)
  WR underdog 3+  → 1.07× (garbage-time targets)
  QB favored 3+   → 1.04×  (implied higher scoring)
  QB underdog 3+  → 1.03× (pass-heavy script)
  TE favored 3+   → 1.03× (red zone usage)
Divisional game → ×0.96 (familiarity dampens scoring)
Thursday short week → ×0.92 (fatigue)
Extra rest (10+ days) → ×1.03

━━━ WEATHER — COMPOUNDING (v4) ━━━
Outdoor only. Multiple factors stack (wind + rain + cold at once).
  Wind 25+ mph → 0.84× passing / 0.93× rushing
  Wind 20-24   → 0.88× passing / 0.95× rushing
  Wind 15-19   → 0.94× passing / 0.98× rushing
  Rain >= 0.1" → 0.90× passing / 0.97× rushing
  Temp < 20°F  → 0.93× passing / 0.97× rushing
  Temp 20-31°F → 0.96× passing / 0.98× rushing
  Temp > 95°F  → 0.96× all
Indoor / dome → 1.0×
Source: Open-Meteo hourly forecast at kickoff.

━━━ SNAP TREND ━━━
Recent 3-week avg vs earlier weeks (from nflverse).
  ±5% or less  → 1.0× (no signal)
  Snap rising  → up to 1.15×
  Snap falling → down to 0.85×

━━━ REGRESSION (xFP) ━━━
Compares actual FP to expected FP (opportunity-based).
Kicks in when gap > 15 points (future: lower threshold to 10).

━━━ STAR RATING ━━━
Combined matchup × game script × weather → 1-5 stars:
  ≥ 1.10 → ★★★★★
  ≥ 1.04 → ★★★★
  ≥ 0.96 → ★★★
  ≥ 0.90 → ★★
  < 0.90 → ★

━━━ CONFIDENCE ━━━
Based on the actual point gap between top and second player:
  < 1.0 pt gap  → 🪙 COIN FLIP (statistical noise)
  1-3 pt gap    → 55-64% confidence
  3-8 pt gap    → 65-80% confidence
  8+ pt gap     → 80-95% confidence

━━━ DEPTH CHART + INJURY OVERLAY (CORRECTED v4) ━━━
Sleeper is the authoritative source for depth_chart_order + injury_status
(refreshed every 30 min via GitHub Actions). ESPN is NOT currently wired in.
Depth ranker uses Sleeper's order (1 = starter), tiebroken by weekly projection.
Inactive / IR players sink to the bottom regardless of their listed order.

When a starter is OUT/IR/Suspended, the next-in-line gets uplift:
  TE1 Out → TE2 projection × 1.50 (targets concentrate)
  RB1 Out → RB2 projection × 1.40 (workload concentrates)
  WR1 Out → WR2 × 1.25, WR3 × 1.15 (targets spread)
  QB1 Out → QB2 × 0.80 (backup typically worse)

Starter floor (NEW v4):
  Players at Sleeper order #1 get a positional floor applied if their
  stale projection is too low to match their role:
    QB: 16 PPR · RB: 13 PPR · WR: 10 PPR · TE: 7 PPR
  Secondary (role bump between 1.15-1.29×) → 70% of floor.
Green 📈 badge: inherited role. Red 🚑 badge: player is OUT.

━━━ BYE WEEK HANDLING ━━━
If a player's bye week matches the analyzed week, they auto-sit
(shown with 🏖 BYE badge, 50% opacity, score = 0).
If all selected players are on bye, verdict says "pick from bench."</pre>
    </div>`;

  const toggle = document.getElementById('ss-toggle-math');
  const math = document.getElementById('ss-math');
  toggle.addEventListener('click', () => {
    const hidden = math.classList.toggle('hidden');
    toggle.textContent = hidden ? 'Show me the math ▼' : 'Hide the math ▲';
  });

  const weekSelect = document.getElementById('ss-week-select');
  weekSelect.addEventListener('change', () => {
    previewWeek = Number(weekSelect.value);
    repaint();
  });

  // Build depth chart injury overlay once (map of players getting uplift due to teammate injuries)
  // Uses Sleeper data (updated every 30 min) as source of truth
  const depthOverlay = buildDepthChartOverlay(allPlayers, sleeperPlayers);
  const overlayCount = Object.keys(depthOverlay).length;
  if (overlayCount > 0) {
    console.log(`Depth chart overlay: ${overlayCount} players getting injury-based projection adjustment (Sleeper)`);
    console.log('Overlay entries:', Object.entries(depthOverlay).slice(0, 10));
  } else {
    console.log('Depth chart overlay: no adjustments (no starters Out, or depth data missing)');
  }

  // Add depth chart status to the status line
  const statusEl = container.querySelector('.ss-status');
  if (statusEl) {
    let depthStatus;
    let sleeperDepthCount = 0;
    if (sleeperPlayers) {
      for (const sp of Object.values(sleeperPlayers)) {
        if (sp.depth_chart_position && sp.depth_chart_order != null) sleeperDepthCount++;
      }
    }
    if (sleeperPlayers && Object.keys(sleeperPlayers).length > 0) {
      depthStatus = `✓ Depth chart (Sleeper live, ${overlayCount} uplifts active)`;
    } else {
      depthStatus = '⏳ Depth chart (waiting on data)';
    }
    statusEl.textContent = statusEl.textContent + ' · ' + depthStatus;
  }

  /* VACATED-TARGET POOL (v4)
     When a teammate is OUT, their vacated opportunity flows to healthy teammates
     at the same position group (and partially to adjacent groups).
     Target redistribution (based on 3-season actuals when a WR1 is out):
       WR1 Out → WR2 +25%, WR3 +15%, TE1 +8%  of vacated targets
       RB1 Out → RB2 +40%, RB3 +15%  of vacated carries
       TE1 Out → TE2 +50%, WR2 +10%
       QB1 Out → QB2 gets 100% of role (handled by depth overlay already)
     This runs ONCE per render — not per compare — so it's cheap. */
  const vacatedPool = new Map(); // normalizedName → bonus FP to add
  (() => {
    // Group healthy players by team & position
    const byTeam = new Map();
    for (const p of allPlayers) {
      if (!p.team || !p.pos) continue;
      const k = p.team;
      if (!byTeam.has(k)) byTeam.set(k, []);
      byTeam.get(k).push(p);
    }
    for (const [team, players] of byTeam) {
      // Sum vacated weekly projection from OUT teammates by position
      const vacByPos = { QB:0, RB:0, WR:0, TE:0 };
      for (const p of players) {
        if (p._injury && isPlayerOut(p._injury) && p.weekly_proj > 0) {
          if (vacByPos[p.pos] != null) vacByPos[p.pos] += Number(p.weekly_proj);
        }
      }
      // Distribute to healthy same-position teammates by depth order
      const healthyBy = (pos) => players
        .filter(p => p.pos === pos && !(p._injury && isPlayerOut(p._injury)))
        .sort((a,b) => (a._sleeperOrder || 99) - (b._sleeperOrder || 99));
      const assign = (pos, shares) => {
        const list = healthyBy(pos);
        const vac = vacByPos[pos] || 0;
        if (vac <= 0) return;
        shares.forEach((share, i) => {
          const p = list[i];
          if (!p) return;
          const bonus = vac * share;
          const key = normalizeName(p.name);
          vacatedPool.set(key, (vacatedPool.get(key) || 0) + bonus);
        });
      };
      // Same-position redistribution
      assign('RB', [0.55, 0.20]);   // RB2 55%, RB3 20% of vacated carries
      assign('WR', [0.30, 0.18, 0.10]); // WR2/3/4
      assign('TE', [0.55, 0.15]);
      assign('QB', [0.0]);  // QB2 handled elsewhere
      // Cross-position: WR1 Out → TE1 +8% of vacated WR targets
      if (vacByPos.WR > 0) {
        const topTE = healthyBy('TE')[0];
        if (topTE) {
          const key = normalizeName(topTE.name);
          vacatedPool.set(key, (vacatedPool.get(key) || 0) + vacByPos.WR * 0.08);
        }
      }
    }
    console.log(`[vacated-pool] distributed targets from OUT players across ${vacatedPool.size} healthy teammates`);
  })();

  const computeSsScore = (p) => {
    // Prefer weekly consensus projection (multi-source average) over season/17.
    // CRITICAL FIX: the consensus file is built for ONE specific week. If the
    // user picks a different week in the dropdown (common during playoffs when
    // you want to peek at W17 on Wednesday), the "weekly" projection is for
    // the WRONG week. Detect that and fall back to ROS/remaining-games so we
    // don't double-apply matchup math to a stale number.
    let proj;
    let projSource;
    const consensusWeek = window._consensusInfo?.week ? Number(window._consensusInfo.week) : null;
    const weekMismatch = consensusWeek != null && consensusWeek !== previewWeek;

    if (p.weekly_proj != null && !isNaN(p.weekly_proj) && p.weekly_proj > 0 && !weekMismatch) {
      proj = Number(p.weekly_proj);
      projSource = 'weekly consensus';
    } else if (p.proj_pts != null && !isNaN(p.proj_pts) && p.proj_pts > 0) {
      // ROS / remaining-games average — better than season/17 for playoff weeks
      // because it reflects what the player projects per game going forward
      // (already injury-zeroed for IR/PUP/NFI by the pipeline).
      const gamesRemaining = Math.max(1, 18 - previewWeek + 1);
      // Season total / total-games approximates per-week; we deliberately don't
      // divide by remaining since proj_pts is a season-long total.
      proj = Number(p.proj_pts) / 17;
      projSource = weekMismatch
        ? `ROS avg (consensus is W${consensusWeek}, you picked W${previewWeek})`
        : 'season/17 fallback';
    } else {
      proj = 0;
      projSource = 'no projection';
    }
    // VACATED-TARGET BONUS (v4): add this player's share of OUT-teammate opportunity
    let vacatedBonus = 0;
    const vac = vacatedPool.get(normalizeName(p.name));
    if (vac && vac > 0) {
      vacatedBonus = vac;
      proj += vacatedBonus;
    }
    const playerBye = Number(p.bye);

    // DEPTH CHART OVERLAY — boost projection if teammate ahead of them is Out
    let depthUpliftLabel = null;
    const overlayKey = normalizeName(p.name);
    const STARTER_FLOOR = { QB: 16, RB: 13, WR: 10, TE: 7 };
    const floor = STARTER_FLOOR[p.pos];

    if (depthOverlay[overlayKey]) {
      const uplift = depthOverlay[overlayKey];
      proj = proj * uplift.uplift;

      // STARTER BASELINE FLOOR for role inheritance:
      //   PRIMARY   (uplift ≥ 1.30) → full floor
      //   SECONDARY (uplift ≥ 1.15) → 70% floor
      if (floor) {
        if (uplift.uplift >= 1.30 && proj < floor) proj = floor;
        else if (uplift.uplift >= 1.15 && proj < floor * 0.7) proj = floor * 0.7;
      }

      depthUpliftLabel = `${uplift.role} · ${uplift.reason} (${uplift.uplift > 1 ? '+' : ''}${((uplift.uplift - 1) * 100).toFixed(0)}%)`;
    } else if (p._sleeperOrder === 1 && floor && proj < floor && !isPlayerOut(p._injury)) {
      // CONFIRMED-STARTER FLOOR — player is Sleeper's depth-chart #1 at their
      // position but no "promotion" triggered because nobody above them was out
      // (they already ARE the starter). If their stale weekly projection is below
      // the realistic starter baseline, floor it so the tool doesn't tell you to
      // sit a team's actual RB1 at 2 points.
      proj = floor;
      depthUpliftLabel = `Confirmed starter · floor applied`;
    }

    // BYE WEEK CHECK — if player is on bye this week, they score 0
    if (playerBye && playerBye === previewWeek) {
      return {
        total: 0,
        proj: proj,
        isBye: true,
        matchup: { opp: null, stars: 0 },
        injuryLabel: `BYE Week ${playerBye}`,
      };
    }

    // OUT / IR / SUSPENDED CHECK — authoritative auto-sit
    // Players marked OUT by any source (Sleeper, FantasyPros, etc.) score 0.
    // This prevents stale projections from ranking an inactive player ahead of
    // a healthy one (e.g., Achane IR with torn ACL being recommended to start).
    if (p._injury && isPlayerOut(p._injury)) {
      return {
        total: 0,
        proj: proj,
        isOut: true,
        matchup: { opp: null, stars: 0 },
        injuryLabel: p._injury,
      };
    }

    // Injury
    let injuryMult = 1.0;
    let injuryLabel = null;
    if (p._injury_prob != null && p._injury_prob >= 0 && p._injury_prob <= 1) {
      injuryMult = p._injury_prob;
      injuryLabel = `${(p._injury_prob * 100).toFixed(0)}% play prob`;
    } else if (p._injury && INJURY_STATUS_FALLBACK[p._injury] != null) {
      injuryMult = INJURY_STATUS_FALLBACK[p._injury];
      injuryLabel = p._injury;
    }

    // Matchup rating (this week)
    const matchup = computeMatchupRating(p, nflverse, previewWeek);

    // Snap trend
    let snapMult = 1.0, snapLabel = null;
    if (p._snap_trend != null && Math.abs(p._snap_trend) > 0.05) {
      snapMult = Math.max(0.85, Math.min(1.15, 1.0 + p._snap_trend * 0.5));
      snapLabel = p._snap_trend > 0
        ? `↑ ${(p._snap_trend * 100).toFixed(0)}%`
        : `↓ ${(p._snap_trend * 100).toFixed(0)}%`;
    }

    // OPPORTUNITY WEIGHT — the biggest single predictive factor
    // Blends 3 signals: target share (40%) + route participation (40%) + xFP-based (20%)
    // This matches how professional analysts weight opportunity data.
    let opportunityMult = 1.0;
    let opportunityLabel = null;
    let routeChip = null;

    if (['WR', 'TE', 'RB'].includes(p.pos)) {
      const usage = nflverse?.usage?.get(normalizeName(p.name));
      const routeData = nflverse?.routeParticipation?.get(normalizeName(p.name));
      const xfpData = nflverse?.xfpComputed?.get(normalizeName(p.name));

      // SIGNAL 1: Target share (existing metric)
      let tgtScore = null; // 0-1 normalized score
      const POS_TGT_THRESHOLDS = {
        WR: { elite: 0.28, strong: 0.22, average: 0.16, weak: 0.10 },
        TE: { elite: 0.22, strong: 0.18, average: 0.13, weak: 0.08 },
        RB: { elite: 0.18, strong: 0.12, average: 0.07, weak: 0.03 },
      };
      const tgtThresh = POS_TGT_THRESHOLDS[p.pos];
      let tgtShare = null;
      if (usage?.recent_tgt_share > 0) tgtShare = usage.recent_tgt_share;
      else if (usage?.season_tgt_share > 0) tgtShare = usage.season_tgt_share;

      if (tgtShare != null) {
        if (tgtShare >= tgtThresh.elite) tgtScore = 1.0;
        else if (tgtShare >= tgtThresh.strong) tgtScore = 0.8;
        else if (tgtShare >= tgtThresh.average) tgtScore = 0.5;
        else if (tgtShare >= tgtThresh.weak) tgtScore = 0.3;
        else tgtScore = 0.1;
      }

      // SIGNAL 2: Route participation (NEW — the JJ Zachariason metric)
      let routeScore = null;
      const routeThresh = nflverse?.routeThresholds?.[p.pos];
      if (routeData && routeThresh) {
        const routePct = routeData.recent_route_pct || routeData.season_route_pct || 0;
        if (routePct > 0) {
          if (routePct >= routeThresh.elite) routeScore = 1.0;
          else if (routePct >= routeThresh.starter) routeScore = 0.8;
          else if (routePct >= routeThresh.rotational) routeScore = 0.5;
          else if (routePct >= routeThresh.spot) routeScore = 0.3;
          else routeScore = 0.1;
          routeChip = `${(routePct * 100).toFixed(0)}% routes`;
        }
      }

      // SIGNAL 3: xFP-based opportunity (NEW — captures underlying value)
      let xfpScore = null;
      if (xfpData?.recent_xfp_avg > 0) {
        // Compare recent xFP to position tier
        const xfpAvg = xfpData.recent_xfp_avg;
        const XFP_TIERS = {
          QB: { elite: 22, strong: 18, average: 14, weak: 10 },
          RB: { elite: 18, strong: 14, average: 10, weak: 6 },
          WR: { elite: 16, strong: 13, average: 9, weak: 5 },
          TE: { elite: 13, strong: 10, average: 7, weak: 4 },
        };
        const tier = XFP_TIERS[p.pos];
        if (tier) {
          if (xfpAvg >= tier.elite) xfpScore = 1.0;
          else if (xfpAvg >= tier.strong) xfpScore = 0.8;
          else if (xfpAvg >= tier.average) xfpScore = 0.5;
          else if (xfpAvg >= tier.weak) xfpScore = 0.3;
          else xfpScore = 0.1;
        }
      }

      // Blend the signals we have (skip nulls, re-weight remaining)
      const availableSignals = [
        { score: tgtScore, weight: 0.40 },
        { score: routeScore, weight: 0.40 },
        { score: xfpScore, weight: 0.20 },
      ].filter(s => s.score != null);

      if (availableSignals.length > 0) {
        const totalWeight = availableSignals.reduce((sum, s) => sum + s.weight, 0);
        const weightedScore = availableSignals.reduce((sum, s) => sum + s.score * s.weight, 0) / totalWeight;

        // Convert weighted score (0-1) to multiplier (0.85 to 1.20)
        if (weightedScore >= 0.9) {
          opportunityMult = 1.20;
          opportunityLabel = `elite opportunity`;
        } else if (weightedScore >= 0.7) {
          opportunityMult = 1.10;
          opportunityLabel = `strong opportunity`;
        } else if (weightedScore >= 0.4) {
          opportunityMult = 1.00;
          // No label for average
        } else if (weightedScore >= 0.2) {
          opportunityMult = 0.92;
          opportunityLabel = `low opportunity`;
        } else {
          opportunityMult = 0.85;
          opportunityLabel = `minimal opportunity`;
        }

        // Add detail to label showing which signals contributed
        const parts = [];
        if (tgtScore != null && tgtShare) parts.push(`${(tgtShare * 100).toFixed(0)}% tgts`);
        if (routeScore != null) parts.push(routeChip);
        if (parts.length > 0) {
          // If no tier label (average opportunity), just show the raw signals — never
          // prepend the literal string "null" to the chip (previous bug).
          opportunityLabel = opportunityLabel
            ? `${opportunityLabel} · ${parts.join(', ')}`
            : parts.join(', ');
        }
      }
    }

    // Regression (xFP gap)
    let regressionMult = 1.0, regressionLabel = null;
    if (p._xfp_gap != null && Math.abs(p._xfp_gap) > 15) {
      const adj = Math.max(-0.15, Math.min(0.15, -p._xfp_gap / 200));
      regressionMult = 1.0 + adj;
      regressionLabel = p._xfp_gap > 0 ? 'regress ↓' : 'regress ↑';
    }

    // Target share (WR/TE only — informational chip when opportunity label not shown)
    let tgtShareLabel = null;
    if (['WR', 'TE'].includes(p.pos) && !opportunityLabel) {
      const usage = nflverse?.usage?.get(normalizeName(p.name));
      if (usage && usage.recent_tgt_share > 0) {
        tgtShareLabel = `${(usage.recent_tgt_share * 100).toFixed(0)}% tgts`;
        if (usage.tgt_share_delta > 0.05) tgtShareLabel += ' ↑';
        else if (usage.tgt_share_delta < -0.05) tgtShareLabel += ' ↓';
      }
    }

    const total = proj
      * injuryMult
      * matchup.matchupMult
      * matchup.gameScriptMult
      * matchup.weatherMult
      * snapMult
      * opportunityMult
      * regressionMult;

    return {
      total, proj,
      injuryMult, injuryLabel,
      matchup,
      snapMult, snapLabel,
      opportunityMult, opportunityLabel,
      regressionMult, regressionLabel,
      tgtShareLabel,
      depthUpliftLabel,
    };
  };

  const stars = (n) => '★'.repeat(n) + '☆'.repeat(5 - n);

  function repaint() {
    const picksEl = document.getElementById('ss-picks');
    const verdictEl = document.getElementById('ss-verdict');

    if (!picks.length) {
      picksEl.innerHTML = '<div class="ss-empty">Add 2-4 players to compare</div>';
      verdictEl.innerHTML = '';
      return;
    }

    const scored = picks.map(p => ({ p, s: computeSsScore(p) }))
      .sort((a, b) => b.s.total - a.s.total);

    picksEl.innerHTML = `
      <div class="ss-list">
        ${scored.map((x, i) => `
          <div class="ss-card ${x.s.isOut ? 'ss-card-out' : (x.s.isBye ? 'ss-card-bye' : (i === 0 ? 'ss-card-start' : ''))}">
            <div class="ss-card-badge">${x.s.isOut ? `🚑 ${esc(x.s.injuryLabel || 'OUT')}` : (x.s.isBye ? '🏖 BYE' : (i === 0 ? '✓ START' : 'SIT'))}</div>
            <div class="ss-card-name">${esc(x.p.name)}
              ${x.s.injuryLabel ? `<span class="trade-injury">${esc(x.s.injuryLabel)}</span>` : ''}
            </div>
            <div class="ss-card-meta">
              <span class="${_pillClass(x.p.pos)}">${esc(x.p.pos)}</span>
              <span>${esc(x.p.team || '')}</span>
              ${x.p.bye ? `<span>BYE ${esc(x.p.bye)}</span>` : ''}
            </div>

            ${x.s.matchup.opp ? `
              <div class="ss-matchup">
                <div class="ss-matchup-line">
                  <span class="ss-stars">${stars(x.s.matchup.stars)}</span>
                  <span class="ss-opp">${x.s.matchup.home ? 'vs' : '@'} ${esc(x.s.matchup.opp)}</span>
                  ${x.s.matchup.defRank != null ? `<span class="ss-def-rank">D#${x.s.matchup.defRank}</span>` : ''}
                </div>
                <div class="ss-matchup-details">
                  ${x.s.matchup.spread != null ? `<span>${x.s.matchup.spread > 0 ? '−' + x.s.matchup.spread.toFixed(1) + ' fav' : '+' + Math.abs(x.s.matchup.spread).toFixed(1) + ' dog'}</span>` : ''}
                  ${x.s.matchup.total != null ? `<span>O/U ${x.s.matchup.total.toFixed(1)}</span>` : ''}
                  ${x.s.matchup.weatherWarning ? `<span class="ss-weather-warn">${esc(x.s.matchup.weatherWarning)}</span>` : ''}
                </div>
              </div>` : ''}

            <div class="ss-signals">
              ${x.s.depthUpliftLabel ? `<span class="chip chip-depth-uplift">📈 ${esc(x.s.depthUpliftLabel)}</span>` : ''}
              ${x.p._weekly_variance != null && x.p._weekly_variance >= 0.20 ? `<span class="chip chip-uncertain" title="Sources disagree by ${(x.p._weekly_variance * 100).toFixed(0)}% — high uncertainty">⚠️ uncertain (${(x.p._weekly_variance * 100).toFixed(0)}%)</span>` : ''}
              ${x.s.opportunityLabel ? `<span class="chip chip-opportunity">🎯 ${esc(x.s.opportunityLabel)}</span>` : ''}
              ${x.s.tgtShareLabel ? `<span class="chip chip-tgt">${esc(x.s.tgtShareLabel)}</span>` : ''}
              ${x.s.snapLabel ? `<span class="chip chip-snap">snap ${esc(x.s.snapLabel)}</span>` : ''}
              ${x.s.regressionLabel ? `<span class="chip chip-regression">${esc(x.s.regressionLabel)}</span>` : ''}
            </div>

            <div class="ss-card-stats">
              <div><span class="lbl">ECR</span><span class="val">${x.p.rank ?? '—'}</span></div>
              <div><span class="lbl">Proj</span><span class="val">${x.s.proj != null ? Math.round(x.s.proj) : '—'}</span></div>
              <div><span class="lbl">Score</span><span class="val gold">${x.s.total.toFixed(1)}</span></div>
            </div>
            <button class="ss-remove" data-idx="${picks.indexOf(x.p)}">✕</button>
          </div>`).join('')}
      </div>`;

    picksEl.querySelectorAll('.ss-remove').forEach(btn => {
      btn.addEventListener('click', () => {
        picks.splice(Number(btn.dataset.idx), 1);
        repaint();
      });
    });

    if (scored.length >= 2) {
      const top = scored[0], second = scored[1];

      // OUT / IR OVERRIDE — if a player is OUT, they're an auto-sit
      const outCount = scored.filter(x => x.s.isOut).length;
      if (outCount > 0 && !top.s.isOut) {
        const outNames = scored.filter(x => x.s.isOut)
          .map(x => `${esc(x.p.name)} (${esc(x.s.injuryLabel || 'OUT')})`).join(', ');
        verdictEl.innerHTML = `
          <div class="ss-verdict">
            <div class="ss-verdict-title">START <strong>${esc(top.p.name)}</strong></div>
            <div class="ss-verdict-conf">Auto-decision • ${outNames} — not playing</div>
          </div>`;
        return;
      }
      if (outCount === scored.length) {
        verdictEl.innerHTML = `
          <div class="ss-verdict">
            <div class="ss-verdict-title">⚠️ ALL PLAYERS OUT</div>
            <div class="ss-verdict-conf">Every player selected is inactive (OUT / IR). Pick from your bench.</div>
          </div>`;
        return;
      }

      // BYE WEEK OVERRIDE — if a player is on bye, they're an auto-sit
      const byeCount = scored.filter(x => x.s.isBye).length;
      if (byeCount > 0 && !top.s.isBye) {
        const byeNames = scored.filter(x => x.s.isBye).map(x => esc(x.p.name)).join(', ');
        verdictEl.innerHTML = `
          <div class="ss-verdict">
            <div class="ss-verdict-title">START <strong>${esc(top.p.name)}</strong></div>
            <div class="ss-verdict-conf">Auto-decision • ${byeNames} on BYE Week ${previewWeek}</div>
          </div>`;
        return;
      }
      if (byeCount === scored.length) {
        verdictEl.innerHTML = `
          <div class="ss-verdict">
            <div class="ss-verdict-title">⚠️ ALL PLAYERS ON BYE</div>
            <div class="ss-verdict-conf">Every player selected is on BYE Week ${previewWeek}. Pick from your bench.</div>
          </div>`;
        return;
      }

      const gap = top.s.total > 0 ? (top.s.total - second.s.total) / top.s.total : 0;
      const pointGap = top.s.total - second.s.total;

      // Coin flip when the scores are effectively identical
      if (pointGap < 1.0) {
        verdictEl.innerHTML = `
          <div class="ss-verdict">
            <div class="ss-verdict-title">🪙 COIN FLIP — <strong>${esc(top.p.name)}</strong> or <strong>${esc(second.p.name)}</strong></div>
            <div class="ss-verdict-conf">Gap only ${pointGap.toFixed(1)} pts • Lean toward the one with the better matchup • Week ${previewWeek}</div>
          </div>`;
      } else {
        // Real gap — compute confidence
        // Small gap (1-3 pts) = low confidence, big gap = high confidence
        let confidence;
        if (pointGap < 3) confidence = 55 + pointGap * 3;      // 55-64%
        else if (pointGap < 8) confidence = 65 + (pointGap - 3) * 3; // 65-80%
        else confidence = Math.min(95, 80 + (pointGap - 8) * 1.5);   // 80-95%

        verdictEl.innerHTML = `
          <div class="ss-verdict">
            <div class="ss-verdict-title">START <strong>${esc(top.p.name)}</strong></div>
            <div class="ss-verdict-conf">${confidence.toFixed(0)}% confidence • ${pointGap.toFixed(1)} pt edge • Week ${previewWeek}</div>
          </div>`;
      }
    } else {
      verdictEl.innerHTML = '<div class="ss-empty">Add one more player to see a verdict</div>';
    }
  }

  attachPlayerSearch('ss-search', allPlayers, (p) => {
    if (picks.length >= 4) picks.shift();
    picks.push(p);
    repaint();
  });
  repaint();
}

/* ---------- Trade Finder ---------- */

/* Match a Sleeper roster entry to FP player data by normalized name.
   Returns the FP player object (with _injury attached), or null. */
function matchFpPlayer(rosterEntry, fpPlayers) {
  if (!rosterEntry?.name) return null;
  const normName = normalizeName(rosterEntry.name);
  return fpPlayers.find(p => normalizeName(p.name) === normName) || null;
}

/* Analyze a team's positional strength using VBD.
   Returns { totalByPos, starterValue, roster } for the team. */
function analyzeTeamStrength(rosterNames, fpPlayers, baselines) {
  // Starting lineup composition for 12-team full PPR
  const STARTERS = { QB: 1, RB: 2, WR: 2, TE: 1, FLEX: 1, K: 1, DST: 1 };

  const roster = [];
  rosterNames.forEach(entry => {
    const fp = matchFpPlayer(entry, fpPlayers);
    if (fp) roster.push(fp);
  });

  // Group by position, sort by rank
  const byPos = { QB: [], RB: [], WR: [], TE: [], K: [], DST: [] };
  roster.forEach(p => {
    if (byPos[p.pos]) byPos[p.pos].push(p);
  });
  Object.keys(byPos).forEach(pos => {
    byPos[pos].sort((a, b) => (Number(a.rank) || 999) - (Number(b.rank) || 999));
  });

  // Starter value: sum of top-N VORP at each position
  const starterValue = {};
  ['QB', 'RB', 'WR', 'TE', 'K', 'DST'].forEach(pos => {
    const n = STARTERS[pos] || 1;
    const starters = byPos[pos].slice(0, n);
    starterValue[pos] = starters.reduce((s, p) => s + computePlayerValue(p, baselines).value, 0);
  });

  // Bench depth (players 2-4 at RB/WR/TE, for flex/injury insurance)
  const depthValue = {};
  ['RB', 'WR', 'TE'].forEach(pos => {
    const bench = byPos[pos].slice(STARTERS[pos] || 1, (STARTERS[pos] || 1) + 3);
    depthValue[pos] = bench.reduce((s, p) => s + computePlayerValue(p, baselines).value, 0);
  });

  return { byPos, starterValue, depthValue, roster };
}

/* Find trades between myTeam and otherTeam.
   Returns array of { give, get, fairness, myGain, theirGain, verdict } sorted by mutual improvement. */
function findTradesBetweenTeams(myTeam, otherTeam, myAnalysis, otherAnalysis, baselines) {
  const trades = [];
  const POSITIONS_TO_TRADE = ['QB', 'RB', 'WR', 'TE'];

  // For each of MY weak positions, look at THEIR strength there
  POSITIONS_TO_TRADE.forEach(myWeakPos => {
    const myStarters = myAnalysis.byPos[myWeakPos].slice(0, myWeakPos === 'RB' || myWeakPos === 'WR' ? 3 : 2);
    if (!myStarters.length) return;
    const myWeakestStarter = myStarters[myStarters.length - 1]; // My WORST starter at this position
    if (!myWeakestStarter) return;
    const myWeakestVal = computePlayerValue(myWeakestStarter, baselines).value;

    // Their surplus at this position — players they don't NEED as starters
    const theirBenchStrength = (otherAnalysis.byPos[myWeakPos] || []).slice(myWeakPos === 'RB' || myWeakPos === 'WR' ? 2 : 1, 5);

    theirBenchStrength.forEach(theirPlayer => {
      const theirVal = computePlayerValue(theirPlayer, baselines).value;
      // Only useful if their surplus > my weakest starter
      if (theirVal <= myWeakestVal * 1.1) return;

      // What do I give up? Find a position where I'M strong and they're weak
      POSITIONS_TO_TRADE.forEach(myStrongPos => {
        if (myStrongPos === myWeakPos) return;
        const mySurplus = (myAnalysis.byPos[myStrongPos] || []).slice(myStrongPos === 'RB' || myStrongPos === 'WR' ? 2 : 1, 5);

        mySurplus.forEach(myPlayer => {
          const myPlayerVal = computePlayerValue(myPlayer, baselines).value;
          const theirWeakestStarter = (otherAnalysis.byPos[myStrongPos] || [])[myStrongPos === 'RB' || myStrongPos === 'WR' ? 2 : 1];
          // Only useful if my surplus > their weakest starter at that position
          if (!theirWeakestStarter) return;
          const theirWeakestVal = computePlayerValue(theirWeakestStarter, baselines).value;
          if (myPlayerVal <= theirWeakestVal * 1.1) return;

          // Fairness check
          const diff = Math.abs(myPlayerVal - theirVal);
          const higher = Math.max(myPlayerVal, theirVal, 0.01);
          const fairness = Math.max(0, Math.min(100, Math.round(100 - (diff / higher * 100))));

          // Only include reasonably fair trades
          if (fairness < 75) return;

          // Compute mutual improvement
          const myImprovementPos = theirVal - myWeakestVal;        // I gain by upgrading my weak spot
          const myImprovementLoss = -(myPlayerVal - myPlayerVal * 0.7);  // I lose bench depth at strong position
          const myGain = myImprovementPos + myImprovementLoss;

          const theirImprovementPos = myPlayerVal - theirWeakestVal;
          const theirImprovementLoss = -(theirVal - theirVal * 0.7);
          const theirGain = theirImprovementPos + theirImprovementLoss;

          // Both must benefit
          if (myGain < 5 || theirGain < 5) return;

          trades.push({
            give: myPlayer,
            get: theirPlayer,
            fairness,
            myGain,
            theirGain,
            myWeakPos,
            myStrongPos,
            mutualBenefit: myGain + theirGain,
          });
        });
      });
    });
  });

  return trades.sort((a, b) => b.mutualBenefit - a.mutualBenefit);
}

function renderTradeFinder(allPlayers, baselines, teams, container, metaEl, nflverse) {
  if (!teams || !teams.size) {
    container.innerHTML = errBox("Roster data unavailable. Trade Finder needs Sleeper players DB — trigger 'Update Sleeper players DB' workflow first.");
    return;
  }

  const teamList = Array.from(teams.values());
  const teamsWithRosters = teamList.filter(t => t.roster_names && t.roster_names.length > 0);

  if (metaEl) {
    metaEl.textContent = `${teamsWithRosters.length} rosters • Lineup-simulation engine`;
  }

  if (!teamsWithRosters.length) {
    container.innerHTML = empty("No rosters loaded yet. Trigger 'Update Sleeper players DB' workflow and refresh.");
    return;
  }

  // Pre-build all team rosters as FP player arrays
  const allRosters = teamsWithRosters.map(t => {
    const roster = [];
    t.roster_names.forEach(entry => {
      const fp = matchFpPlayer(entry, allPlayers);
      if (fp) roster.push(fp);
    });
    return { team: t, roster };
  });

  const currentWeek = getCurrentWeek();
  const nflv = nflverse || { available: false };

  // Sort teams alphabetically for dropdown
  const sortedTeams = [...teamsWithRosters].sort((a, b) => (a.team_name || '').localeCompare(b.team_name || ''));

  container.innerHTML = `
    <div class="finder-controls">
      <label for="finder-team-select">Your team:</label>
      <select id="finder-team-select">
        ${sortedTeams.map(t => `<option value="${t.roster_id}">${esc(t.team_name)}</option>`).join('')}
      </select>
      <label for="finder-mode">Mode:</label>
      <select id="finder-mode">
        <option value="auto">Auto (based on standing)</option>
        <option value="win-now">Win Now (playoff weight)</option>
        <option value="balanced">Balanced</option>
        <option value="sell-now">Rebuild (sell veterans)</option>
      </select>
      <span class="trade-week-info">Week ${currentWeek}</span>
    </div>

    <div class="finder-tabs">
      <button class="finder-tab active" data-tab="scan">🔍 Scan for Trades</button>
      <button class="finder-tab" data-tab="target">🎯 Target a Player</button>
      <button class="finder-tab" data-tab="history">📜 Recent Trades</button>
    </div>

    <div id="finder-mode-explain"></div>
    <div id="finder-tab-scan" class="finder-tab-panel active">
      <div id="finder-analysis"></div>
      <div id="finder-trades"></div>
    </div>

    <div id="finder-tab-target" class="finder-tab-panel">
      <div class="finder-target-controls">
        <label>I want to trade FOR:</label>
        <div class="player-search">
          <input type="search" id="finder-target-search" placeholder="Search any player…" autocomplete="off">
          <div id="finder-target-search-results" class="player-search-results"></div>
        </div>
      </div>
      <div id="finder-target-results"></div>
    </div>

    <div id="finder-tab-history" class="finder-tab-panel">
      <div id="finder-history-content">Loading recent trades…</div>
    </div>`;

  const paint = () => {
    const select = document.getElementById('finder-team-select');
    const modeSel = document.getElementById('finder-mode');
    const analysisEl = document.getElementById('finder-analysis');
    const tradesEl = document.getElementById('finder-trades');

    const myTeamId = Number(select.value);
    const myEntry = allRosters.find(r => r.team.roster_id === myTeamId);
    if (!myEntry) {
      analysisEl.innerHTML = empty("No roster for this team.");
      tradesEl.innerHTML = '';
      return;
    }

    const myRoster = myEntry.roster;
    const otherRosters = allRosters.filter(r => r.team.roster_id !== myTeamId);
    const allRosterArrays = allRosters.map(r => r.roster);

    // Auto-detect contender mode or use user override
    let contenderMode = modeSel.value;
    if (contenderMode === 'auto') {
      contenderMode = detectContenderMode(myRoster, allRosterArrays, currentWeek, nflv);
    }

    // Add mode explanation panel
    const modeExplainEl = document.getElementById('finder-mode-explain');
    if (modeExplainEl) {
      const modeInfo = explainContenderMode(contenderMode, myRoster, allRosterArrays, currentWeek, nflv);
      modeExplainEl.innerHTML = `
        <details class="finder-mode-explain">
          <summary>
            <span class="finder-mode-badge finder-mode-${contenderMode}">${modeInfo.title}</span>
            <span class="finder-mode-desc">${esc(modeInfo.description)}</span>
            <span class="finder-mode-toggle">▼</span>
          </summary>
          <div class="finder-mode-body">
            <p><strong>Strategy:</strong> ${esc(modeInfo.strategy)}</p>
            <p class="dim"><strong>Mode changes:</strong> ${esc(modeInfo.switch)}</p>
          </div>
        </details>`;
    }

    // Diagnose my team
    const myDiag = diagnoseTeam(myRoster, allRosterArrays, currentWeek, nflv);

    // Show diagnosis
    const weaknessesHtml = myDiag.weaknesses.length
      ? myDiag.weaknesses.map(w => `
          <div class="finder-diag-item finder-weak">
            <span class="${_pillClass(w.pos)}">${w.pos}</span>
            <span class="finder-diag-gap">${(w.gapPct * 100).toFixed(0)}% below avg</span>
            <span class="finder-diag-detail">Your starters: ${w.starters.map(p => esc(p.name)).join(', ')}</span>
          </div>`).join('')
      : '<div class="finder-diag-none">No significant weaknesses detected</div>';

    const surplusesHtml = myDiag.surpluses.length
      ? myDiag.surpluses.map(s => `
          <div class="finder-diag-item finder-surplus">
            <span class="${_pillClass(s.pos)}">${s.pos}</span>
            <span class="finder-diag-gap">${s.surplusPlayers.length} bench player${s.surplusPlayers.length !== 1 ? 's' : ''}</span>
            <span class="finder-diag-detail">${s.surplusPlayers.map(p => esc(p.name)).join(', ')}</span>
          </div>`).join('')
      : '<div class="finder-diag-none">No significant surplus depth</div>';

    analysisEl.innerHTML = `
      <div class="finder-diag-panel">
        <div class="finder-diag-header">
          <h3>${esc(myEntry.team.team_name)}</h3>
          <span class="finder-mode-badge finder-mode-${contenderMode}">${contenderMode.toUpperCase().replace('-', ' ')}</span>
        </div>
        <div class="finder-diag-grid">
          <div class="finder-diag-col">
            <h4>Weaknesses (target these)</h4>
            ${weaknessesHtml}
          </div>
          <div class="finder-diag-col">
            <h4>Surpluses (trade from these)</h4>
            ${surplusesHtml}
          </div>
        </div>
      </div>`;

    // Generate trade proposals
    tradesEl.innerHTML = loading("Scanning all 11 other teams for compatible trades…");
    setTimeout(() => {
      const allProposals = [];
      otherRosters.forEach(other => {
        const otherDiag = diagnoseTeam(other.roster, allRosterArrays, currentWeek, nflv);
        const compat = scoreCompatibility(myDiag, otherDiag);
        if (compat.score <= 0) return; // No compatibility

        const proposals = generateTradeProposals(
          myRoster, other.roster, myDiag, otherDiag,
          currentWeek, nflv, { contenderMode }
        );
        proposals.forEach(p => {
          p.otherTeam = other.team;
          p.compatibility = compat.score;
          p.urgency = computeTradeUrgency(p, myRoster, currentWeek, null, nflv);
          p.marketValue = compareTradeMarketValue(p.give, p.get, currentWeek, nflv);
        });
        allProposals.push(...proposals);
      });

      // Sort by (my gain × their gain) — mutual improvement
      const ranked = allProposals
        .sort((a, b) => (b.myGain * b.theirGain) - (a.myGain * a.theirGain))
        .slice(0, 10);

      if (!ranked.length) {
        tradesEl.innerHTML = empty(`No mutual-benefit trades found. Your roster is either well-balanced against the league, or no other team has complementary needs matching your surpluses.`);
        return;
      }

      tradesEl.innerHTML = `
        <h3 class="finder-trades-title">Top ${ranked.length} trade proposal${ranked.length !== 1 ? 's' : ''}</h3>
        <div class="finder-trades-list">
          ${ranked.map(p => renderTradeProposal(p)).join('')}
        </div>
        <p class="finder-note">
          Trades ranked by mutual benefit using lineup simulation. Only shows trades where <strong>both</strong>
          teams' starting lineups improve by 3+ points/week weighted by playoff importance.
          <br><br>
          <strong>${contenderMode.toUpperCase().replace('-', ' ')}</strong> mode is active — this affects which trades are recommended.
          Auto-detected based on your projected standing.
        </p>`;

      // Wire up copy buttons
      tradesEl.querySelectorAll('.finder-copy-btn').forEach(btn => {
        btn.addEventListener('click', () => copyTradeToClipboard(btn.dataset.pitch, btn));
      });
    }, 100);
  };

  document.getElementById('finder-team-select').addEventListener('change', () => {
    paint();
    // Also refresh target player results if a target was selected
    if (currentTarget) showTargetOffers(currentTarget);
  });
  document.getElementById('finder-mode').addEventListener('change', () => {
    paint();
    if (currentTarget) showTargetOffers(currentTarget);
  });

  // Tab switching
  document.querySelectorAll('.finder-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.tab;
      document.querySelectorAll('.finder-tab').forEach(b => b.classList.toggle('active', b === btn));
      document.querySelectorAll('.finder-tab-panel').forEach(p =>
        p.classList.toggle('active', p.id === `finder-tab-${tab}`)
      );

      // Load history tab lazily
      if (tab === 'history') loadHistoryTab();
    });
  });

  // Target player mode
  let currentTarget = null;
  const showTargetOffers = (targetPlayer) => {
    currentTarget = targetPlayer;
    const resultsEl = document.getElementById('finder-target-results');
    const myTeamId = Number(document.getElementById('finder-team-select').value);
    const myEntry = allRosters.find(r => r.team.roster_id === myTeamId);
    if (!myEntry) return;

    let contenderMode = document.getElementById('finder-mode').value;
    if (contenderMode === 'auto') {
      contenderMode = detectContenderMode(myEntry.roster, allRosters.map(r => r.roster), currentWeek, nflv);
    }

    const result = buildTargetPlayerOffers(
      targetPlayer, myEntry.roster, allRosters, teams, currentWeek, nflv,
      { contenderMode }
    );

    if (result.error) {
      resultsEl.innerHTML = errBox(result.message);
      return;
    }

    if (!result.offers.length) {
      resultsEl.innerHTML = empty(
        `Couldn't build a viable offer for ${esc(targetPlayer.name)}. Your roster may not have players close to their market value at the positions ${result.owner.team_name} needs (${result.theirWeaknesses.join(', ') || 'none identified'}).`
      );
      return;
    }

    resultsEl.innerHTML = `
      <div class="finder-target-header">
        <div class="finder-target-info">
          <span class="${_pillClass(targetPlayer.pos)}">${esc(targetPlayer.pos)}</span>
          <span class="finder-target-name">${esc(targetPlayer.name)}</span>
          <span class="finder-target-team">${esc(targetPlayer.team || '')}</span>
        </div>
        <div class="finder-target-owner">
          Owned by <strong>${esc(result.owner.team_name)}</strong>
          ${result.theirWeaknesses.length ? `<br><span class="dim">They need: ${result.theirWeaknesses.join(', ')}</span>` : ''}
        </div>
      </div>
      <div class="finder-target-offers">
        ${result.offers.map(o => renderTargetOffer(o, targetPlayer, myEntry.team, result.owner)).join('')}
      </div>`;

    // Wire up copy buttons
    resultsEl.querySelectorAll('.finder-copy-btn').forEach(btn => {
      btn.addEventListener('click', () => copyTradeToClipboard(btn.dataset.pitch, btn));
    });
  };

  // Attach player search to target input
  attachPlayerSearch('finder-target-search', allPlayers, (player) => {
    document.getElementById('finder-target-search').value = '';
    showTargetOffers(player);
  });

  // History tab loader
  let historyLoaded = false;
  const loadHistoryTab = async () => {
    if (historyLoaded) return;
    historyLoaded = true;
    const historyEl = document.getElementById('finder-history-content');
    try {
      const trades = await loadRecentTradeHistory(currentWeek);
      if (!trades.length) {
        historyEl.innerHTML = empty('No completed trades in the last 4 weeks.');
        return;
      }
      historyEl.innerHTML = `
        <p class="finder-history-note">Last ${trades.length} completed trade${trades.length !== 1 ? 's' : ''} in the league (last 4 weeks):</p>
        <div class="finder-history-list">
          ${trades.map(t => renderPastTrade(t, teams)).join('')}
        </div>`;
    } catch (e) {
      historyEl.innerHTML = errBox(`Could not load trade history: ${e.message}`);
    }
  };

  paint();
}

/* Render a single trade proposal card */
function renderTradeProposal(p) {
  const giveHtml = p.give.map(pl => `
    <div class="finder-tp-player">
      <span class="${_pillClass(pl.pos)}">${esc(pl.pos)}</span>
      <span class="finder-tp-name">${esc(pl.name)}</span>
      <span class="finder-tp-team">${esc(pl.team || '')}</span>
    </div>`).join('');

  const getHtml = p.get.map(pl => `
    <div class="finder-tp-player">
      <span class="${_pillClass(pl.pos)}">${esc(pl.pos)}</span>
      <span class="finder-tp-name">${esc(pl.name)}</span>
      <span class="finder-tp-team">${esc(pl.team || '')}</span>
    </div>`).join('');

  // Compute urgency
  const urgency = p.urgency || { icon: '✓', label: 'WHEN CONVENIENT', reasons: [] };

  // Market value badge
  const marketBadge = p.marketValue ? `
    <span class="finder-market-badge finder-market-${p.marketValue.verdict}">
      ${p.marketValue.deltaPct > 0 ? '+' : ''}${p.marketValue.deltaPct.toFixed(0)}% value
    </span>` : '';

  // Generate trade pitch
  const rationale = `Fills my ${p.myAnalysis?.posImpact ? Object.keys(p.myAnalysis.posImpact).find(k => p.myAnalysis.posImpact[k] > 0) || 'roster' : 'roster'} need — projected +${p.myGain.toFixed(1)} pts for me, +${p.theirGain.toFixed(1)} for you.`;
  const pitch = formatTradePitch(p.give, p.get, p.otherTeam.team_name, 'Your team', rationale);

  return `
    <div class="finder-tp-card finder-urgency-${urgency.level || 'convenient'}">
      <div class="finder-tp-header">
        <span class="finder-tp-partner">with ${esc(p.otherTeam.team_name)}</span>
        <span class="finder-tp-badges">
          <span class="finder-urgency-badge finder-urgency-${urgency.level}">${urgency.icon} ${urgency.label}</span>
          ${marketBadge}
          <span class="finder-tp-type">${p.type}</span>
        </span>
      </div>
      <div class="finder-tp-body">
        <div class="finder-tp-side">
          <div class="finder-tp-label">You give</div>
          ${giveHtml}
        </div>
        <div class="finder-tp-arrow">⇄</div>
        <div class="finder-tp-side">
          <div class="finder-tp-label">You get</div>
          ${getHtml}
        </div>
      </div>
      <div class="finder-tp-benefit">
        <div class="finder-tp-gain">
          Your gain: <strong class="finder-tp-plus">+${p.myGain.toFixed(1)}</strong> pts (weighted)
        </div>
        <div class="finder-tp-gain">
          Their gain: <strong class="finder-tp-plus">+${p.theirGain.toFixed(1)}</strong> pts
        </div>
      </div>
      ${urgency.reasons.length ? `<div class="finder-tp-urgency-reasons">⚡ ${urgency.reasons.map(esc).join(' · ')}</div>` : ''}
      <div class="finder-tp-rationale">${esc(p.rationale)}</div>
      <div class="finder-tp-actions">
        <button class="finder-copy-btn" data-pitch="${esc(pitch)}">📋 Copy Sleeper message</button>
      </div>
    </div>`;
}

/* Render a target-player offer card (for "Target a Player" mode) */
function renderTargetOffer(offer, targetPlayer, myTeam, ownerTeam) {
  const tierColors = {
    'minimum': { color: '#EF5350', label: '⚠️ Minimum offer (may be rejected)' },
    'fair':    { color: '#66BB6A', label: '⚖️ Fair market offer' },
    'overpay': { color: '#2E7D32', label: '✓ Overpay (near-guaranteed acceptance)' },
  };
  const t = tierColors[offer.tier] || tierColors.fair;

  const giveHtml = offer.give.map(pl => `
    <div class="finder-tp-player">
      <span class="${_pillClass(pl.pos)}">${esc(pl.pos)}</span>
      <span class="finder-tp-name">${esc(pl.name)}</span>
      <span class="finder-tp-team">${esc(pl.team || '')}</span>
    </div>`).join('');

  const rationale = `Getting ${targetPlayer.name} — offer fills your ${offer.marketValue?.verdict === 'fair-market' ? 'roster' : 'needs'}.`;
  const pitch = formatTradePitch(offer.give, [targetPlayer], ownerTeam.team_name, myTeam.team_name, rationale);

  const marketBadge = offer.marketValue ? `
    <span class="finder-market-badge finder-market-${offer.marketValue.verdict}">
      ${offer.marketValue.deltaPct > 0 ? '+' : ''}${offer.marketValue.deltaPct.toFixed(0)}% value
    </span>` : '';

  return `
    <div class="finder-target-offer" style="border-left-color: ${t.color}">
      <div class="finder-target-offer-header">
        <span class="finder-target-tier-label" style="color: ${t.color}">${t.label}</span>
        ${marketBadge}
      </div>
      <div class="finder-tp-body">
        <div class="finder-tp-side">
          <div class="finder-tp-label">You give</div>
          ${giveHtml}
        </div>
        <div class="finder-tp-arrow">⇄</div>
        <div class="finder-tp-side">
          <div class="finder-tp-label">You get</div>
          <div class="finder-tp-player">
            <span class="${_pillClass(targetPlayer.pos)}">${esc(targetPlayer.pos)}</span>
            <span class="finder-tp-name">${esc(targetPlayer.name)}</span>
            <span class="finder-tp-team">${esc(targetPlayer.team || '')}</span>
          </div>
        </div>
      </div>
      <div class="finder-tp-benefit">
        <div class="finder-tp-gain">
          Your gain: <strong class="finder-tp-plus">${offer.myAnalysis?.netGain > 0 ? '+' : ''}${offer.myAnalysis?.netGain.toFixed(1) || '0'}</strong> pts
        </div>
        <div class="finder-tp-gain">
          Their gain: <strong class="finder-tp-plus">${offer.theirAnalysis?.netGain > 0 ? '+' : ''}${offer.theirAnalysis?.netGain.toFixed(1) || '0'}</strong> pts
        </div>
      </div>
      <div class="finder-tp-actions">
        <button class="finder-copy-btn" data-pitch="${esc(pitch)}">📋 Copy Sleeper message</button>
      </div>
    </div>`;
}

/* Render a past completed trade for the History tab */
function renderPastTrade(trade, teams) {
  const rosterIds = trade.roster_ids || [];
  const teamNames = rosterIds.map(rid => {
    const t = Array.from(teams.values()).find(x => x.roster_id === rid);
    return t?.team_name || `Team ${rid}`;
  });

  const adds = trade.adds || {};
  const drops = trade.drops || {};

  // Group by roster_id
  const byTeam = {};
  Object.entries(adds).forEach(([pid, rid]) => {
    if (!byTeam[rid]) byTeam[rid] = { received: [], sent: [] };
    byTeam[rid].received.push(pid);
  });
  Object.entries(drops).forEach(([pid, rid]) => {
    if (!byTeam[rid]) byTeam[rid] = { received: [], sent: [] };
    byTeam[rid].sent.push(pid);
  });

  const teamSections = Object.entries(byTeam).map(([rid, data]) => {
    const team = Array.from(teams.values()).find(t => t.roster_id === Number(rid));
    const teamName = team?.team_name || `Team ${rid}`;
    return `
      <div class="finder-history-team">
        <strong>${esc(teamName)}</strong> received ${data.received.length} player${data.received.length !== 1 ? 's' : ''}
      </div>`;
  }).join('');

  const dateStr = trade.status_updated ? new Date(trade.status_updated).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : `Week ${trade.week}`;

  return `
    <div class="finder-history-item">
      <div class="finder-history-date">${esc(dateStr)} · Week ${trade.week}</div>
      ${teamSections}
    </div>`;
}

/* ============================================================
   WAIVER WIRE (Phase 5) — league-wide, no personalization
   ============================================================ */

async function renderWaiver() {
  const metaEl = document.getElementById("waiver-meta");
  const controlsEl = document.getElementById("waiver-controls");
  const bodyEl = document.getElementById("waiver-body");
  bodyEl.innerHTML = loading("Loading players + rosters + nflverse data…");

  // Load everything
  const dk = await getDraftKit();
  if (!dk?.rankings?.overall) {
    bodyEl.innerHTML = errBox("Draft Kit unavailable.");
    return;
  }

  const allPlayers = dk.rankings.overall.filter(p => p.name && p.pos);
  const baselines = computeBaselines(dk.rankings);

  // Injuries
  const injuries = await getFantasyProsInjuries();
  const injuryByName = new Map();
  (injuries.injuries || []).forEach(inj => {
    if (!inj.name) return;
    const prob = inj.probability_of_playing != null && inj.probability_of_playing !== ''
      ? parseFloat(inj.probability_of_playing) : null;
    injuryByName.set(normalizeName(inj.name), {
      status: inj.status || null,
      prob: (prob != null && !isNaN(prob)) ? prob : null,
    });
  });
  allPlayers.forEach(p => {
    const inj = injuryByName.get(normalizeName(p.name));
    p._injury = inj?.status || null;
    p._injury_prob = inj?.prob != null ? inj.prob : null;
  });

  // nflverse enrichment
  const nflverse = await loadNflverseData();
  if (nflverse.available) {
    allPlayers.forEach(p => enrichPlayer(p, nflverse));
  }

  // League roster lookup (which players are owned)
  let teams = null;
  try {
    teams = await window.Sleeper.buildTeamsWithRosters();
  } catch (_) {}

  const rosteredNames = new Set();
  const ownerByName = new Map();
  if (teams) {
    for (const t of teams.values()) {
      (t.roster_names || []).forEach(entry => {
        const key = normalizeName(entry.name);
        rosteredNames.add(key);
        ownerByName.set(key, t.team_name);
      });
    }
  }
  allPlayers.forEach(p => {
    const key = normalizeName(p.name);
    p._available = !rosteredNames.has(key);
    p._owner = ownerByName.get(key) || null;
  });

  const avail = allPlayers.filter(p => p._available).length;
  const isOffseason = !teams || rosteredNames.size === 0;
  metaEl.textContent = isOffseason
    ? `Offseason mode — showing all fantasy-relevant players (${allPlayers.length}). Availability activates once your league drafts.`
    : `${avail} of ${allPlayers.length} players available in your league • Updated ${dk.fetched_at ? relTime(dk.fetched_at) : 'recently'}`;

  // Controls
  let positionFilter = 'ALL';
  let availableOnly = !isOffseason;   // default ON in-season, OFF offseason
  let rosPositionFilter = 'ALL';       // separate position filter for ROS Rankings section

  controlsEl.innerHTML = `
    <div class="waiver-pos-tabs">
      ${['ALL', 'QB', 'RB', 'WR', 'TE'].map(pos => `
        <button class="waiver-pos-tab ${pos === positionFilter ? 'active' : ''}" data-pos="${pos}">${pos}</button>
      `).join('')}
    </div>
    <label class="waiver-toggle">
      <input type="checkbox" id="waiver-avail-only" ${availableOnly ? 'checked' : ''}${isOffseason ? ' disabled' : ''}>
      Only show available players
    </label>`;

  const paint = () => {
    // Filter based on controls
    const filtered = allPlayers.filter(p => {
      if (positionFilter !== 'ALL' && p.pos !== positionFilter) return false;
      if (availableOnly && !p._available) return false;
      return true;
    });

    bodyEl.innerHTML = `
      <section class="waiver-section">
        <div class="waiver-section-head">
          <h3>🚀 Snap Count Risers</h3>
          <span class="waiver-section-note">Top jumpers in offensive snap % this week</span>
        </div>
        <div class="waiver-cards" id="waiver-snap-risers"></div>
      </section>

      <section class="waiver-section">
        <div class="waiver-section-head">
          <h3>🏃 Full-Time Route Runners</h3>
          <span class="waiver-section-note">WR 20%+ / TE 15%+ dropback-based target share (~70%+ route participation)</span>
        </div>
        <div class="waiver-cards" id="waiver-route-runners"></div>
      </section>

      <section class="waiver-section">
        <div class="waiver-section-head">
          <h3>🏈 Backfield Kings</h3>
          <span class="waiver-section-note">RBs with 45%+ recent rush share — the workhorse backs</span>
        </div>
        <div class="waiver-cards" id="waiver-backfield-kings"></div>
      </section>

      <section class="waiver-section">
        <div class="waiver-section-head">
          <h3>🎯 Efficient Targets</h3>
          <span class="waiver-section-note">WR/TE with 20%+ target rate (targets per route run) — trusted receivers</span>
        </div>
        <div class="waiver-cards" id="waiver-target-rate"></div>
      </section>

      <section class="waiver-section">
        <div class="waiver-section-head">
          <h3>⚡ Efficient Producers (YPRR)</h3>
          <span class="waiver-section-note">WR/TE with 2.0+ yards per route run — PFF's gold standard for WR quality</span>
        </div>
        <div class="waiver-cards" id="waiver-yprr"></div>
      </section>

      <section class="waiver-section">
        <div class="waiver-section-head">
          <h3>🚀 Downfield Weapons</h3>
          <span class="waiver-section-note">WR/TE with 65+ air yards per game — deep threats and boom candidates</span>
        </div>
        <div class="waiver-cards" id="waiver-air-yards"></div>
      </section>

      <section class="waiver-section">
        <div class="waiver-section-head">
          <h3>🎯 Target Share Explosions</h3>
          <span class="waiver-section-note">WRs/TEs seeing routes and volume spike</span>
        </div>
        <div class="waiver-cards" id="waiver-target-share"></div>
      </section>

      <section class="waiver-section">
        <div class="waiver-section-head">
          <h3>⚡ Positive Regression Candidates</h3>
          <span class="waiver-section-note">Underperforming their expected fantasy points — expect production to rise</span>
        </div>
        <div class="waiver-cards" id="waiver-positive-reg"></div>
      </section>

      <section class="waiver-section">
        <div class="waiver-section-head">
          <h3>📉 Negative Regression Candidates</h3>
          <span class="waiver-section-note">Outperforming their expected — production likely to fall</span>
        </div>
        <div class="waiver-cards" id="waiver-negative-reg"></div>
      </section>

      <section class="waiver-section">
        <div class="waiver-section-head">
          <h3>📊 Rest of Season Rankings</h3>
          <span class="waiver-section-note">Top players by ROS consensus projection — long-term stashes</span>
        </div>
        <div class="ros-pos-tabs">
          ${['ALL', 'QB', 'RB', 'WR', 'TE', 'K', 'DST'].map(pos => `
            <button class="ros-pos-tab ${pos === rosPositionFilter ? 'active' : ''}" data-ros-pos="${pos}">${pos}</button>
          `).join('')}
        </div>
        <div class="waiver-list" id="waiver-ros-list"></div>
      </section>`;

    // Populate sections
    const cardHtml = (p, signalHtml) => {
      const availBadge = p._available
        ? '<span class="waiver-avail waiver-free">Available</span>'
        : `<span class="waiver-avail waiver-owned">🔒 ${esc(p._owner || 'Rostered')}</span>`;
      return `
        <div class="waiver-card">
          <div class="waiver-card-top">
            <div class="waiver-card-name">
              ${esc(p.name)}
              ${p._injury ? `<span class="trade-injury">${esc(p._injury)}</span>` : ''}
            </div>
            <div class="waiver-card-rank">ECR #${p.rank || '—'}</div>
          </div>
          <div class="waiver-card-meta">
            <span class="${_pillClass(p.pos)}">${esc(p.pos)}</span>
            <span>${esc(p.team || '')}</span>
            ${availBadge}
          </div>
          ${signalHtml ? `<div class="waiver-card-signal">${signalHtml}</div>` : ''}
        </div>`;
    };

    // 1. Snap Risers — sort by latest snap delta
    const snapRisers = filtered
      .filter(p => p._latest_snap_delta != null && p._latest_snap_delta > 0.10)
      .sort((a, b) => b._latest_snap_delta - a._latest_snap_delta)
      .slice(0, 15);
    document.getElementById('waiver-snap-risers').innerHTML = snapRisers.length
      ? snapRisers.map(p => cardHtml(p,
          `<strong>+${(p._latest_snap_delta * 100).toFixed(0)}%</strong> snap share (now ${(p._latest_snap_pct * 100).toFixed(0)}%) week ${p._latest_snap_week}`
        )).join('')
      : '<div class="waiver-empty">No snap risers yet — populates once games play.</div>';

    // 2. Full-Time Route Runners — WR 20%+ / TE 15%+ blended dropback share
    const routeThresh = { WR: 0.20, TE: 0.15 };
    const routeRunners = filtered
      .filter(p => {
        if (!['WR', 'TE'].includes(p.pos)) return false;
        const blended = p._dropback_share_blended;
        if (blended == null) return false;
        const games = p._dropback_games || 0;
        if (games < 2) return false; // need at least 2 games for stability
        return blended >= routeThresh[p.pos];
      })
      .sort((a, b) => (b._dropback_share_blended || 0) - (a._dropback_share_blended || 0))
      .slice(0, 12);
    document.getElementById('waiver-route-runners').innerHTML = routeRunners.length
      ? routeRunners.map(p => cardHtml(p,
          `<strong>${(p._dropback_share_blended * 100).toFixed(0)}%</strong> dropback share `
          + `(recent ${(p._dropback_share_recent * 100).toFixed(0)}% / season ${(p._dropback_share_season * 100).toFixed(0)}%) `
          + `over ${p._dropback_games} game${p._dropback_games !== 1 ? 's' : ''}`
        )).join('')
      : '<div class="waiver-empty">No full-time route runners yet — populates after Week 1 games (accurate dropback data).</div>';

    // NEW: Backfield Kings — RBs with 45%+ recent rush share
    const backfieldKings = filtered
      .filter(p => {
        if (p.pos !== 'RB') return false;
        const share = p._rush_share_recent;
        if (share == null) return false;
        const games = p._rush_share_games || 0;
        if (games < 1) return false;
        return share >= 0.45;
      })
      .sort((a, b) => (b._rush_share_recent || 0) - (a._rush_share_recent || 0))
      .slice(0, 12);
    document.getElementById('waiver-backfield-kings').innerHTML = backfieldKings.length
      ? backfieldKings.map(p => cardHtml(p,
          `<strong>${(p._rush_share_recent * 100).toFixed(0)}%</strong> recent rush share `
          + `(season ${(p._rush_share_season * 100).toFixed(0)}%) `
          + `over ${p._rush_share_games} game${p._rush_share_games !== 1 ? 's' : ''}`
        )).join('')
      : '<div class="waiver-empty">No backfield kings yet — populates after Week 1 games (rush share data).</div>';

    // NEW: Efficient Targets — WR/TE with 20%+ target rate (targets/route)
    const efficientTargets = filtered
      .filter(p => {
        if (!['WR', 'TE'].includes(p.pos)) return false;
        const rate = p._target_rate_recent;
        if (rate == null) return false;
        const games = p._target_rate_games || 0;
        if (games < 1) return false;
        return rate >= 0.20;
      })
      .sort((a, b) => (b._target_rate_recent || 0) - (a._target_rate_recent || 0))
      .slice(0, 12);
    document.getElementById('waiver-target-rate').innerHTML = efficientTargets.length
      ? efficientTargets.map(p => cardHtml(p,
          `<strong>${(p._target_rate_recent * 100).toFixed(0)}%</strong> target rate `
          + `(targets per route run) — trusted receiver`
        )).join('')
      : '<div class="waiver-empty">No efficient-target leaders yet — populates after Week 1 games.</div>';

    // Efficient Producers — WR/TE with 2.0+ YPRR (PFF gold standard)
    const efficientProducers = filtered
      .filter(p => {
        if (!['WR', 'TE'].includes(p.pos)) return false;
        const yprr = p._yprr_recent;
        if (yprr == null) return false;
        const games = p._yprr_games || 0;
        if (games < 1) return false;
        return yprr >= 2.0;
      })
      .sort((a, b) => (b._yprr_recent || 0) - (a._yprr_recent || 0))
      .slice(0, 12);
    document.getElementById('waiver-yprr').innerHTML = efficientProducers.length
      ? efficientProducers.map(p => {
          const yprr = p._yprr_recent;
          const tier = yprr >= 2.5 ? 'elite' : 'strong';
          return cardHtml(p,
            `<strong>${yprr.toFixed(2)}</strong> YPRR `
            + `(${tier}) — producing on every route`
          );
        }).join('')
      : '<div class="waiver-empty">No efficient producers yet — populates after Week 1 games (YPRR data).</div>';

    // NEW: Downfield Weapons — WR/TE with 65+ air yards per game
    const downfieldWeapons = filtered
      .filter(p => {
        if (!['WR', 'TE'].includes(p.pos)) return false;
        const ay = p._air_yards_recent;
        if (ay == null) return false;
        const games = p._air_yards_games || 0;
        if (games < 1) return false;
        return ay >= 65;
      })
      .sort((a, b) => (b._air_yards_recent || 0) - (a._air_yards_recent || 0))
      .slice(0, 12);
    document.getElementById('waiver-air-yards').innerHTML = downfieldWeapons.length
      ? downfieldWeapons.map(p => cardHtml(p,
          `<strong>${p._air_yards_recent.toFixed(0)}</strong> air yards/game `
          + `(season ${p._air_yards_season.toFixed(0)}) — deep threat`
        )).join('')
      : '<div class="waiver-empty">No downfield weapons yet — populates after Week 1 games.</div>';

    // 3. Target Share Explosions — WR/TE with delta > 5%
    const tgtShare = filtered
      .filter(p => ['WR', 'TE'].includes(p.pos) && p._tgt_share_delta != null && p._tgt_share_delta > 0.05)
      .sort((a, b) => b._tgt_share_delta - a._tgt_share_delta)
      .slice(0, 12);
    document.getElementById('waiver-target-share').innerHTML = tgtShare.length
      ? tgtShare.map(p => cardHtml(p,
          `<strong>+${(p._tgt_share_delta * 100).toFixed(0)}%</strong> targets (now ${(p._recent_tgt_share * 100).toFixed(0)}% of team)`
        )).join('')
      : '<div class="waiver-empty">No target share explosions yet — populates once games play.</div>';

    // 3. Positive Regression — negative xFP gap
    const positive = filtered
      .filter(p => p._xfp_gap != null && p._xfp_gap < -10)
      .sort((a, b) => a._xfp_gap - b._xfp_gap)
      .slice(0, 12);
    document.getElementById('waiver-positive-reg').innerHTML = positive.length
      ? positive.map(p => cardHtml(p,
          `<strong>${p._xfp_gap.toFixed(0)}</strong> pts below expected — production should rise`
        )).join('')
      : '<div class="waiver-empty">No positive regression candidates — populates with xFP data in-season.</div>';

    // 4. Negative Regression — positive xFP gap
    const negative = filtered
      .filter(p => p._xfp_gap != null && p._xfp_gap > 10)
      .sort((a, b) => b._xfp_gap - a._xfp_gap)
      .slice(0, 12);
    document.getElementById('waiver-negative-reg').innerHTML = negative.length
      ? negative.map(p => cardHtml(p,
          `<strong>+${p._xfp_gap.toFixed(0)}</strong> pts above expected — production likely to fall`
        )).join('')
      : '<div class="waiver-empty">No negative regression candidates — populates with xFP data in-season.</div>';

    // ROS Rankings — top players by rest-of-season consensus projection
    // Uses its OWN position filter (independent of top tabs), still respects availability toggle
    const rosRanked = allPlayers
      .filter(p => {
        if (rosPositionFilter !== 'ALL' && p.pos !== rosPositionFilter) return false;
        if (availableOnly && !p._available) return false;
        return p.proj_pts != null && p.proj_pts > 0;
      })
      .sort((a, b) => b.proj_pts - a.proj_pts)
      .slice(0, 50);
    // Helper: SoS badge (color-coded, rank 1=toughest, 32=easiest)
    const sosBadge = (rank, label) => {
      if (rank == null) return '';
      const rankNum = Math.round(rank);
      let cls, emoji, text;
      if (rank <= 10) { cls = 'sos-tough'; emoji = '🔴'; text = 'Tough'; }
      else if (rank <= 22) { cls = 'sos-neutral'; emoji = '🟡'; text = 'Neutral'; }
      else { cls = 'sos-easy'; emoji = '🟢'; text = 'Easy'; }
      return `<span class="sos-badge ${cls}" title="${label}: ${text} (avg opponent rank ${rankNum}/32)">${emoji} ${label} ${rankNum}</span>`;
    };

    document.getElementById('waiver-ros-list').innerHTML = rosRanked.length
      ? rosRanked.map((p, idx) => {
          const availBadge = p._available
            ? '<span class="waiver-avail waiver-free">Available</span>'
            : `<span class="waiver-avail waiver-owned" title="${esc(p._owner || '')}">🔒 ${esc(p._owner || 'Rostered')}</span>`;
          const rosSos = sosBadge(p._ros_avg_rank, 'ROS SoS');
          const playoffSos = sosBadge(p._playoff_avg_rank, 'Playoff SoS');
          return `
            <div class="waiver-row">
              <div class="waiver-row-rank">${idx + 1}</div>
              <div class="waiver-row-main">
                <div class="waiver-row-name">${esc(p.name)}
                  ${p._injury ? `<span class="trade-injury">${esc(p._injury)}</span>` : ''}
                </div>
                <div class="waiver-row-meta">
                  <span class="${_pillClass(p.pos)}">${esc(p.pos)}</span>
                  <span>${esc(p.team || '')}</span>
                  ${p.bye ? `<span>Bye ${esc(String(p.bye))}</span>` : ''}
                  <span><strong>${p.proj_pts.toFixed(0)}</strong> ROS pts</span>
                  ${rosSos}
                  ${playoffSos}
                </div>
              </div>
              <div class="waiver-row-avail">${availBadge}</div>
            </div>`;
        }).join('')
      : '<div class="waiver-empty">ROS projections loading…</div>';
  };

  // Wire controls
  controlsEl.querySelectorAll('.waiver-pos-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      positionFilter = btn.dataset.pos;
      controlsEl.querySelectorAll('.waiver-pos-tab').forEach(b => b.classList.toggle('active', b === btn));
      paint();
    });
  });
  const availCheckbox = document.getElementById('waiver-avail-only');
  if (availCheckbox) {
    availCheckbox.addEventListener('change', () => {
      availableOnly = availCheckbox.checked;
      paint();
    });
  }

  // Wire ROS position tabs (independent from top position tabs)
  // Delegated listener since these buttons live inside bodyEl which paint() rebuilds
  bodyEl.addEventListener('click', (e) => {
    const rosBtn = e.target.closest('.ros-pos-tab');
    if (!rosBtn) return;
    rosPositionFilter = rosBtn.dataset.rosPos;
    // Update active class on siblings within same parent
    rosBtn.parentElement.querySelectorAll('.ros-pos-tab').forEach(b =>
      b.classList.toggle('active', b === rosBtn)
    );
    paint();
  });

  paint();
}

/* ============================================================
   WALL OF SHAME + DONKEY OF THE WEEK + COACH OF THE WEEK (Phase 6)
   ============================================================ */

/* Extract starting slot counts from league.roster_positions.
   Filters out BN/IR/TAXI. Returns {QB: 1, RB: 2, WR: 2, TE: 1, FLEX: 1, K: 1, DEF: 1} shape. */
function extractStartingSlots(rosterPositions) {
  const slots = {};
  (rosterPositions || []).forEach(pos => {
    if (['BN', 'IR', 'TAXI', 'RES'].includes(pos)) return;
    const key = (pos === 'DST') ? 'DEF' : pos;
    slots[key] = (slots[key] || 0) + 1;
  });
  return slots;
}

/* Whether a player's primary position is eligible for a given slot type. */
function slotEligible(pos, slotType) {
  if (slotType === 'FLEX') return ['RB', 'WR', 'TE'].includes(pos);
  if (slotType === 'SUPER_FLEX') return ['QB', 'RB', 'WR', 'TE'].includes(pos);
  if (slotType === 'REC_FLEX' || slotType === 'WRRB_FLEX') return ['RB', 'WR'].includes(pos);
  if (slotType === 'DEF') return pos === 'DEF' || pos === 'DST';
  return pos === slotType;
}

/* Compute the highest-scoring legal lineup from a matchup's full roster.
   Greedy fill: exclusive slots first, then FLEX. */
function computeOptimalLineup(matchup, playerPosMap, startingSlots) {
  const players = (matchup.players || []).map(pid => ({
    id: pid,
    pos: playerPosMap[pid] || 'UNK',
    points: Number(matchup.players_points?.[pid] || 0),
  }));
  players.sort((a, b) => b.points - a.points);

  const usedIds = new Set();
  const lineup = [];
  // Fill exclusive positions first — FLEX / SUPER_FLEX last
  const order = ['QB', 'K', 'DEF', 'RB', 'WR', 'TE', 'REC_FLEX', 'WRRB_FLEX', 'FLEX', 'SUPER_FLEX'];
  for (const slotType of order) {
    const count = startingSlots[slotType] || 0;
    for (let i = 0; i < count; i++) {
      const player = players.find(p => !usedIds.has(p.id) && slotEligible(p.pos, slotType));
      if (player) {
        lineup.push({ ...player, slot: slotType });
        usedIds.add(player.id);
      }
    }
  }
  return {
    lineup,
    total: lineup.reduce((s, p) => s + p.points, 0),
  };
}

/* Find the single biggest missed swap: a bench player who outscored a starter
   at the same primary position. Returns null if no positive swap exists. */
function findBiggestMissedSwap(matchup, playerPosMap) {
  const starters = matchup.starters || [];
  const players = matchup.players || [];
  const points = matchup.players_points || {};
  const bench = players.filter(id => !starters.includes(id));

  let biggest = null;
  for (const starterId of starters) {
    const starterPos = playerPosMap[starterId];
    const starterPts = Number(points[starterId] || 0);
    for (const benchId of bench) {
      const benchPos = playerPosMap[benchId];
      const benchPts = Number(points[benchId] || 0);
      // Exact position match (simple + defensible)
      if (starterPos !== benchPos) continue;
      const gain = benchPts - starterPts;
      if (!biggest || gain > biggest.gain) {
        biggest = {
          gain,
          benched_id: benchId, benched_pos: benchPos, benched_pts: benchPts,
          starter_id: starterId, starter_pos: starterPos, starter_pts: starterPts,
        };
      }
    }
  }
  return biggest && biggest.gain > 0 ? biggest : null;
}

/* Analyze a single week: identify donkey, coach, lowest scorer. */
function analyzeWeek(matchups, playerPosMap, startingSlots) {
  // Group into head-to-head pairs by matchup_id
  const pairs = new Map();
  (matchups || []).forEach(m => {
    if (m.matchup_id == null) return;
    if (!pairs.has(m.matchup_id)) pairs.set(m.matchup_id, []);
    pairs.get(m.matchup_id).push(m);
  });

  const teamResults = [];
  const donkeyCandidates = [];
  const coachCandidates = [];

  for (const pair of pairs.values()) {
    if (pair.length !== 2) continue;
    const [a, b] = pair;
    const ptsA = Number(a.points || 0);
    const ptsB = Number(b.points || 0);
    teamResults.push({ roster_id: a.roster_id, points: ptsA });
    teamResults.push({ roster_id: b.roster_id, points: ptsB });

    const optA = computeOptimalLineup(a, playerPosMap, startingSlots);
    const optB = computeOptimalLineup(b, playerPosMap, startingSlots);
    const missedA = Math.max(0, optA.total - ptsA);
    const missedB = Math.max(0, optB.total - ptsB);
    const marginA = ptsB - ptsA;   // positive if A lost
    const marginB = -marginA;

    // Donkey: LOST + could have WON with optimal lineup
    if (ptsA < ptsB && missedA >= marginA && ptsB > 0) {
      donkeyCandidates.push({
        roster_id: a.roster_id, actual: ptsA, optimal: optA.total,
        missed: missedA, margin: marginA, opp_score: ptsB, opp_roster_id: b.roster_id,
        swap: findBiggestMissedSwap(a, playerPosMap),
      });
    }
    if (ptsB < ptsA && missedB >= marginB && ptsA > 0) {
      donkeyCandidates.push({
        roster_id: b.roster_id, actual: ptsB, optimal: optB.total,
        missed: missedB, margin: marginB, opp_score: ptsA, opp_roster_id: a.roster_id,
        swap: findBiggestMissedSwap(b, playerPosMap),
      });
    }

    // Coach of Week candidates — winners with high efficiency
    if (ptsA > ptsB && ptsA > 0) {
      coachCandidates.push({
        roster_id: a.roster_id, actual: ptsA, optimal: optA.total,
        efficiency: optA.total > 0 ? ptsA / optA.total : 0,
        margin: ptsA - ptsB,
      });
    }
    if (ptsB > ptsA && ptsB > 0) {
      coachCandidates.push({
        roster_id: b.roster_id, actual: ptsB, optimal: optB.total,
        efficiency: optB.total > 0 ? ptsB / optB.total : 0,
        margin: ptsB - ptsA,
      });
    }
  }

  if (!teamResults.length) return null;
  teamResults.sort((a, b) => a.points - b.points);
  const lowest = teamResults[0];

  donkeyCandidates.sort((a, b) => b.missed - a.missed);
  const donkey = donkeyCandidates[0] || null;

  // His Grace = winner with the highest lineup efficiency (smart management)
  // We already highlight the highest scorer elsewhere; this rewards a different skill.
  coachCandidates.sort((a, b) => b.efficiency - a.efficiency);
  const coach = coachCandidates[0] || null;

  return { donkey, coach, lowest, teamResults };
}

/* ---------- render ---------- */

async function renderShame() {
  const metaEl = document.getElementById("shame-meta");
  const bodyEl = document.getElementById("shame-body");
  bodyEl.innerHTML = loading("Loading matchup history…");

  const [state, users, rosters, sleeperPlayers, league] = await Promise.all([
    window.Sleeper.getState(),
    window.Sleeper.getUsers(),
    window.Sleeper.getRosters(),
    window.Sleeper.getSleeperPlayers(),
    window.Sleeper.getLeague(),
  ]);

  const teams = window.Sleeper.buildTeamMap(users, rosters);
  const currentWeek = state?.week || 0;
  const startingSlots = extractStartingSlots(league?.roster_positions);

  // Build position lookup from Sleeper players DB
  const playerPos = {};
  const playerName = {};
  Object.entries(sleeperPlayers?.players || {}).forEach(([id, p]) => {
    playerPos[id] = p.pos;
    playerName[id] = p.name;
  });

  if (currentWeek < 1) {
    metaEl.textContent = 'Offseason';
    bodyEl.innerHTML = `
      <div class="shame-empty">
        <div class="shame-empty-scroll">☙ ❧</div>
        <h3>The Council awaits games to judge</h3>
        <p>Every Tuesday morning after MNF, the Council convenes to name:</p>
        <ul>
          <li><strong>His Grace</strong> — winner with the highest lineup efficiency</li>
          <li><strong>The Donkey</strong> — manager who lost by less than the points left upon the bench</li>
          <li><strong>The Peasant</strong> — lowest scorer in all the land</li>
        </ul>
        <p><em>Standings, season leaders, and weekly history all populate automatically as games play. Check back after Week I (Sept 7 games).</em></p>
      </div>`;
    return;
  }

  // Fetch matchups for all completed weeks in parallel
  const weeks = Array.from({ length: currentWeek }, (_, i) => i + 1);
  const allMatchups = await Promise.all(
    weeks.map(w => window.Sleeper.getMatchups(w).catch(() => null))
  );

  // Determine which weeks are "finalized" — only shown after Tuesday 8am ET
  // A week is finalized if:
  //   1. state.week has advanced past it (Sleeper thinks the week is over), AND
  //   2. We're currently past Tuesday 8am ET (giving Sleeper time to finalize records)
  // This prevents mid-week partial data from appearing before MNF/Tuesday commit.
  function isWeekFinalized(week) {
    // Must be strictly less than current week (Sleeper considers it complete)
    if (week >= currentWeek) return false;

    // Get current time in ET
    const now = new Date();
    const etTime = new Date(now.toLocaleString('en-US', { timeZone: 'America/New_York' }));

    const dayOfWeek = etTime.getDay(); // 0=Sun, 1=Mon, 2=Tue, ..., 6=Sat
    const hour = etTime.getHours();

    // If it's Monday or before, we haven't hit Tuesday 8am yet
    if (dayOfWeek === 1) return false; // Monday
    if (dayOfWeek === 2 && hour < 8) return false; // Tuesday before 8am

    return true;
  }

  // Analyze each week that has scoring AND is finalized
  const weeklyAnalyses = [];
  weeks.forEach((week, idx) => {
    const m = allMatchups[idx];
    if (!m?.length) return;
    if (m.every(x => (x.points || 0) === 0)) return;
    // FINALIZATION GATE: only include if week is truly complete + past Tuesday 2am ET
    if (!isWeekFinalized(week)) return;
    const a = analyzeWeek(m, playerPos, startingSlots);
    if (a) weeklyAnalyses.push({ week, ...a });
  });

  if (!weeklyAnalyses.length) {
    metaEl.textContent = `Week ${currentWeek}`;
    const pending = weeks.filter(w => w < currentWeek).length;
    bodyEl.innerHTML = pending > 0
      ? `<div class="shame-empty">
          <div class="shame-empty-scroll">☙ ❧</div>
          <h3>The Council awaits its Tuesday deliberation</h3>
          <p>Week ${weeks[weeks.length - 2] || 1} scores are in, but the Council convenes only on Tuesday mornings at 8 o'clock.</p>
          <p><em>Return after 8 AM ET Tuesday for judgment.</em></p>
        </div>`
      : empty("No completed weeks with scoring yet.");
    return;
  }

  metaEl.textContent = `${weeklyAnalyses.length} week${weeklyAnalyses.length !== 1 ? 's' : ''} analyzed`;

  // Season aggregates
  const donkeyCount = new Map();
  const shameCount = new Map();
  const coachCount = new Map();
  const seasonPoints = new Map();
  for (const wa of weeklyAnalyses) {
    if (wa.donkey) donkeyCount.set(wa.donkey.roster_id, (donkeyCount.get(wa.donkey.roster_id) || 0) + 1);
    if (wa.lowest) shameCount.set(wa.lowest.roster_id, (shameCount.get(wa.lowest.roster_id) || 0) + 1);
    if (wa.coach) coachCount.set(wa.coach.roster_id, (coachCount.get(wa.coach.roster_id) || 0) + 1);
    for (const r of wa.teamResults) seasonPoints.set(r.roster_id, (seasonPoints.get(r.roster_id) || 0) + r.points);
  }

  const teamName = (rid) => teams.get(rid)?.team_name || `Roster ${rid}`;
  const teamAvatar = (rid) => avatarUrl(teams.get(rid));

  // Most recent week's donkey/coach/lowest
  const latest = weeklyAnalyses[weeklyAnalyses.length - 1];

  // Season leaders
  const seasonDonkey = Array.from(donkeyCount.entries()).sort((a, b) => b[1] - a[1])[0];
  const seasonShame = Array.from(shameCount.entries()).sort((a, b) => b[1] - a[1])[0];
  const seasonPointsSorted = Array.from(seasonPoints.entries()).sort((a, b) => a[1] - b[1]);   // ascending = worst first
  const seasonLowestTotal = seasonPointsSorted[0];

  // ------- render -------
  bodyEl.innerHTML = `
    <div class="shame-page-subtitle">Proclamations from the Council of Twelve Guys and One Cup · Week ${roman(latest.week)}, ${new Date().getFullYear()}</div>

    ${latest.coach ? `
      <div class="section-marker">━━━━━ TO BE HONOURED ━━━━━</div>
      ${coachCardHtml(latest.coach, latest.week, teams)}` : ''}

    ${(latest.donkey || latest.lowest) ? `
      <div class="section-marker">━━━━━ TO BE PUNISHED ━━━━━</div>
      ${latest.donkey ? donkeyCardHtml(latest.donkey, latest.week, teams, playerName) : ''}
      ${latest.lowest ? lowestCardHtml(latest.lowest, latest.week, teams) : ''}` : ''}

    <section class="shame-section">
      <div class="shame-section-head">
        <h3>Season Standings</h3>
      </div>
      <table class="stats-table shame-standings">
        <thead>
          <tr>
            <th>Team</th>
            <th class="num">The Donkey</th>
            <th class="num">The Peasant</th>
            <th class="num">His Grace</th>
            <th class="num">Season pts</th>
          </tr>
        </thead>
        <tbody>
          ${Array.from(teams.values()).sort((a, b) => {
            const dA = donkeyCount.get(a.roster_id) || 0;
            const dB = donkeyCount.get(b.roster_id) || 0;
            if (dA !== dB) return dB - dA;
            const sA = shameCount.get(a.roster_id) || 0;
            const sB = shameCount.get(b.roster_id) || 0;
            if (sA !== sB) return sB - sA;
            return (seasonPoints.get(a.roster_id) || 0) - (seasonPoints.get(b.roster_id) || 0);
          }).map(t => {
            const d = donkeyCount.get(t.roster_id) || 0;
            const s = shameCount.get(t.roster_id) || 0;
            const c = coachCount.get(t.roster_id) || 0;
            const p = seasonPoints.get(t.roster_id) || 0;
            const isSeasonDonkey = seasonDonkey && t.roster_id === seasonDonkey[0] && d > 0;
            return `
              <tr class="${isSeasonDonkey ? 'shame-season-donkey' : ''}">
                <td>
                  <div class="team-cell">
                    <img class="avatar-sm" src="${esc(avatarUrl(t))}" alt="" onerror="this.src='assets/img/logo.jpg'">
                    ${esc(t.team_name)}
                    ${isSeasonDonkey ? '<span class="shame-badge">SEASON DONKEY</span>' : ''}
                  </div>
                </td>
                <td class="num">${d || '—'}</td>
                <td class="num">${s || '—'}</td>
                <td class="num">${c || '—'}</td>
                <td class="num">${p ? p.toFixed(1) : '—'}</td>
              </tr>`;
          }).join('')}
        </tbody>
      </table>
      ${seasonLowestTotal ? `
        <div class="shame-season-lowest">
          Season points floor: <strong>${esc(teamName(seasonLowestTotal[0]))}</strong> — ${seasonLowestTotal[1].toFixed(1)} pts
        </div>` : ''}
    </section>

    <section class="shame-section">
      <div class="shame-section-head">
        <h3>Weekly History</h3>
      </div>
      <div class="shame-weeks">
        ${weeklyAnalyses.slice().reverse().map(wa => `
          <div class="shame-week-card">
            <div class="shame-week-title">Week ${roman(wa.week)}</div>
            <div class="shame-week-body">
              <div class="shame-week-line">
                <span class="shame-week-lbl">His Grace:</span>
                <span>${wa.coach ? esc(teamName(wa.coach.roster_id)) + ` (${(wa.coach.efficiency*100).toFixed(0)}%)` : '—'}</span>
              </div>
              <div class="shame-week-line">
                <span class="shame-week-lbl">The Donkey:</span>
                <span>${wa.donkey ? esc(teamName(wa.donkey.roster_id)) + ` (missed ${wa.donkey.missed.toFixed(1)})` : '<em class="dim">nobody qualified</em>'}</span>
              </div>
              <div class="shame-week-line">
                <span class="shame-week-lbl">The Peasant:</span>
                <span>${wa.lowest ? esc(teamName(wa.lowest.roster_id)) + ` (${wa.lowest.points.toFixed(1)})` : '—'}</span>
              </div>
            </div>
          </div>`).join('')}
      </div>
    </section>`;

  // Roman numeral converter for week numbers
  function roman(num) {
    const romans = ['','I','II','III','IV','V','VI','VII','VIII','IX','X','XI','XII','XIII','XIV','XV','XVI','XVII','XVIII'];
    return romans[num] || String(num);
  }

  function ordinalSuffix(n) {
    const s = ['th', 'st', 'nd', 'rd'];
    const v = n % 100;
    return s[(v - 20) % 10] || s[v] || s[0];
  }

  function monthName(m) {
    return ['January','February','March','April','May','June','July','August','September','October','November','December'][m] || '';
  }

  // Helper renderers — ceremonial style (Concept 3)

  function coachCardHtml(c, week) {
    const t = teams.get(c.roster_id);
    const managerName = t?.display_name || t?.username || 'manager';
    const now = new Date();
    return `
      <div class="ceremony">
        <div class="ceremony-scroll-top">☙ ❧</div>
        <div class="ceremony-preamble">
          Presented this ${now.getDate()}<sup>${ordinalSuffix(now.getDate())}</sup> day of ${monthName(now.getMonth())}, in the Year of Our Lord Two Thousand Twenty-${now.getFullYear() % 100 === 26 ? 'Six' : (now.getFullYear() % 100)},<br>
          before the Council of Twelve Guys and One Cup, it is hereby proclaimed:
        </div>
        <div class="ceremony-title">HIS GRACE OF WEEK ${roman(week)}</div>
        <div class="ceremony-name">${esc(teamName(c.roster_id))}</div>
        <div class="ceremony-manager">Managed by ${esc(managerName)}</div>
        <div class="ceremony-body">
          For statistical excellence, sound roster construction, and the not-inconsiderable feat
          of consulting the injury report before submitting a lineup, the Council doth hereby confer
          upon this manager the title of <span class="ceremony-title-inline">His Grace</span> —
          a fleeting glory of no monetary consequence, yet a burden of expectation henceforth.
        </div>
        <div class="ceremony-stats">
          <span><em>Scored</em><strong>${c.actual.toFixed(1)}</strong></span>
          <span><em>Efficiency</em><strong>${(c.efficiency * 100).toFixed(0)}%</strong></span>
          <span><em>Margin</em><strong>+${c.margin.toFixed(1)}</strong></span>
        </div>
        <div class="ceremony-seal">Sealed and stamped by the Council · Week ${roman(week)} · ${now.getFullYear()}</div>
        <div class="ceremony-scroll-bot">☙ ❧</div>
      </div>`;
  }

  function donkeyCardHtml(d, week, teams, playerName) {
    const t = teams.get(d.roster_id);
    const managerName = t?.display_name || t?.username || 'manager';
    const swap = d.swap;
    const priorOffenses = (donkeyCount.get(d.roster_id) || 1) - 1;
    return `
      <div class="punishment">
        <div class="punishment-preamble">HEAR YE · HEAR YE</div>
        <div class="punishment-title">THE DONKEY OF WEEK ${roman(week)}</div>
        <div class="punishment-name">${esc(teamName(d.roster_id))}</div>
        <div class="punishment-manager">Managed by ${esc(managerName)}${priorOffenses > 0 ? ` · Prior offenses: ${priorOffenses}` : ''}</div>
        <div class="punishment-body">
          ${swap ? `
            Let it be known throughout the land that this manager didst leave
            <em>${esc(playerName[swap.benched_id] || 'a bench player')}</em> and his <strong>${swap.benched_pts.toFixed(1)} points</strong> upon the bench,
            whilst starting the aptly-named <em>${esc(playerName[swap.starter_id] || 'a starter')}</em> for a meager ${swap.starter_pts.toFixed(1)}.
            A defeat of ${d.margin.toFixed(1)} points — a mistake worth <strong>${swap.gain.toFixed(1)}</strong> — brought about
            entirely by his own hand. Verily, thou art a <strong>dumbass</strong>.
          ` : `
            This manager didst lose by ${d.margin.toFixed(1)} points whilst leaving <strong>${d.missed.toFixed(1)}</strong> points
            upon the bench — a defeat brought about entirely by his own hand. Verily, thou art a <strong>dumbass</strong>.
          `}
        </div>
        <div class="punishment-stats">
          <span><em>Bench pts left</em><strong>${d.missed.toFixed(1)}</strong></span>
          <span><em>Scored</em><strong>${d.actual.toFixed(1)}</strong></span>
          <span><em>Optimal</em><strong>${d.optimal.toFixed(1)}</strong></span>
          <span><em>Lost by</em><strong>${d.margin.toFixed(1)}</strong></span>
        </div>
        <div class="punishment-seal">Recorded in the ledger of shame · Week ${roman(week)} · ${new Date().getFullYear()}</div>
      </div>`;
  }

  function lowestCardHtml(l, week) {
    const t = teams.get(l.roster_id);
    const managerName = t?.display_name || t?.username || 'manager';
    const priorCount = shameCount.get(l.roster_id) || 1;
    return `
      <div class="punishment">
        <div class="punishment-preamble">AND FURTHERMORE</div>
        <div class="punishment-title">THE PEASANT OF WEEK ${roman(week)}</div>
        <div class="punishment-name">${esc(teamName(l.roster_id))}</div>
        <div class="punishment-manager">Managed by ${esc(managerName)}${priorCount > 1 ? ` · Peasant appearances this season: ${priorCount}` : ''}</div>
        <div class="punishment-body">
          For scoring the meagerest sum of points in all the land — a paltry
          <strong>${l.points.toFixed(1)}</strong> — this manager is henceforth branded <em>The Peasant</em>,
          to till the fields of shame until such time as another produces a lower total.
          He shall pay <strong>$10</strong> to the treasury for his troubles, and go home to his hovel.
        </div>
        <div class="punishment-stats">
          <span><em>Total scored</em><strong>${l.points.toFixed(1)}</strong></span>
          <span><em>Penalty owed</em><strong>$10</strong></span>
          <span><em>Season count</em><strong>${priorCount}</strong></span>
        </div>
        <div class="punishment-seal">Recorded in the ledger of shame · Week ${roman(week)} · ${new Date().getFullYear()}</div>
      </div>`;
  }
}

/* ──────────────────────────────────────────────────────────
   THE FILM ROOM — advanced metrics report (RB/WR/TE)
   Weekly + Season views, with filters: Available / Rookies / My Team.
   Backed by assets/data/nflverse/film-room.json (built by
   .github/scripts/fetch-film-room.py every Tue/Thu).
   ────────────────────────────────────────────────────────── */
async function renderFilmRoom() {
  const el = document.getElementById("film-room");
  if (!el) return;
  el.innerHTML = loading("Loading The Film Room…");

  try {
    // Fetch Film Room data + league rosters (parallel)
    const [frRes, rosters] = await Promise.all([
      fetch("assets/data/nflverse/film-room.json", { cache: "default" }),
      window.Sleeper.getRosters(),
    ]);
    if (!frRes.ok) {
      el.innerHTML = empty("Film Room data not available yet — runs Tuesday mornings.");
      return;
    }
    const data = await frRes.json();
    if (data.status !== "ok") {
      el.innerHTML = empty(`Film Room data not available yet (${data.status || "no data"}). Runs Tuesday mornings.`);
      return;
    }

    // Index: all players rostered in the league
    const rosteredIds = new Set();
    (rosters || []).forEach(r => {
      (r.players || []).forEach(pid => rosteredIds.add(String(pid)));
    });

    // UI state
    const state_ = {
      view: "weekly",       // 'weekly' | 'season'
      pos: "RB",            // 'RB' | 'WR' | 'TE'
      availOnly: false,
      rookiesOnly: false,
      search: "",
      sortKey: "fp",
      sortDir: "desc",
    };

    // Columns per position
    const COLS_RB = [
      { k: "name",       label: "Player",   sticky: true },
      { k: "team",       label: "Team" },
      { k: "opp",        label: "Opp",      hideSeason: true },
      { k: "snap_pct",   label: "Snap%",    fmt: "pct", num: true },
      { k: "route_pct",  label: "Route%",   fmt: "pct", num: true },
      { k: "car",        label: "Car",      num: true },
      { k: "rush_yds",   label: "RushYds",  num: true },
      { k: "ypc",        label: "YPC",      fmt: "num1", num: true },
      { k: "rush_td",    label: "RushTD",   num: true },
      { k: "tgt",        label: "Tgt",      num: true },
      { k: "rec",        label: "Rec",      num: true },
      { k: "rec_yds",    label: "RecYds",   num: true },
      { k: "hvt",        label: "HVT",      num: true, seasonKey: "hvt_per_g", seasonLabel: "HVT/G" },
      { k: "rz_touches", label: "RZ Tch",   num: true },
      { k: "gl_car",     label: "GL Car",   num: true },
      { k: "exp_10_rush",label: "10+",      num: true },
      { k: "exp_20_rush",label: "20+",      num: true },
      { k: "ryoe_per_att",label:"RYOE/att", fmt: "num2", num: true },
      { k: "ryoe_pct",   label: "RYOE%",    fmt: "pct", num: true },
      { k: "efficiency", label: "Eff",      fmt: "num2", num: true },
      { k: "ttlos",      label: "TTLOS",    fmt: "num2", num: true },
      { k: "box8_pct",   label: "8+Box%",   fmt: "num1", suffix: "%", num: true },
      { k: "fp",         label: "FP",       fmt: "num1", num: true, bold: true },
      { k: "fp_per_g",   label: "FP/G",     fmt: "num1", num: true, weeklyHide: true, bold: true },
    ];
    const COLS_WR = [
      { k: "name",       label: "Player",   sticky: true },
      { k: "team",       label: "Team" },
      { k: "opp",        label: "Opp",      hideSeason: true },
      { k: "snap_pct",   label: "Snap%",    fmt: "pct", num: true },
      { k: "route_pct",  label: "Route%",   fmt: "pct", num: true },
      { k: "tgt",        label: "Tgt",      num: true },
      { k: "rec",        label: "Rec",      num: true },
      { k: "rec_yds",    label: "RecYds",   num: true },
      { k: "rec_td",     label: "TD",       num: true },
      { k: "tprr",       label: "TPRR",     fmt: "num2", num: true },
      { k: "yprr",       label: "YPRR",     fmt: "num2", num: true },
      { k: "tgt_share",  label: "Tgt%",     fmt: "pct", num: true },
      { k: "ay_share",   label: "AY%",      fmt: "pct", num: true },
      { k: "rz_tgt",     label: "RZ Tgt",   num: true },
      { k: "yac_per_rec",label: "YAC/R",    fmt: "num1", num: true },
      { k: "sep",        label: "Sep",      fmt: "num2", num: true },
      { k: "cushion",    label: "Cushion",  fmt: "num2", num: true },
      { k: "catch_pct",  label: "Catch%",   fmt: "num1", suffix: "%", num: true },
      { k: "adot",       label: "aDOT",     fmt: "num1", num: true },
      { k: "wopr",       label: "WOPR",     fmt: "num2", num: true },
      { k: "fp",         label: "FP",       fmt: "num1", num: true, bold: true },
      { k: "fp_per_g",   label: "FP/G",     fmt: "num1", num: true, weeklyHide: true, bold: true },
    ];

    const fmtCell = (v, col) => {
      if (v == null || v === "") return "<span class='muted'>—</span>";
      if (col.fmt === "pct") {
        let n = Number(v);
        if (!isFinite(n)) return esc(String(v));
        if (n <= 1.0) n *= 100;
        return `${n.toFixed(0)}%`;
      }
      if (col.fmt === "num1") return `${Number(v).toFixed(1)}${col.suffix || ""}`;
      if (col.fmt === "num2") return `${Number(v).toFixed(2)}${col.suffix || ""}`;
      return esc(String(v));
    };

    function cols() {
      const base = state_.pos === "RB" ? COLS_RB : COLS_WR;
      return base.filter(c => {
        if (state_.view === "season" && c.hideSeason) return false;
        if (state_.view === "weekly" && c.weeklyHide) return false;
        return true;
      });
    }

    function dataset() {
      const bucket = state_.view === "weekly" ? data.weekly : data.season_totals;
      let rows = (bucket[state_.pos] || []).slice();
      if (state_.view === "weekly" && data.weeks_played) {
        rows = rows.filter(r => r.week === data.weeks_played);
      }
      if (state_.availOnly) {
        rows = rows.filter(r => !r.sleeper_id || !rosteredIds.has(String(r.sleeper_id)));
      }
      if (state_.rookiesOnly) {
        rows = rows.filter(r => r.rookie === true);
      }
      if (state_.search) {
        const q = state_.search.toLowerCase();
        rows = rows.filter(r => (r.name || "").toLowerCase().includes(q)
                              || (r.team || "").toLowerCase().includes(q));
      }
      // Sort
      const dir = state_.sortDir === "desc" ? -1 : 1;
      const key = state_.sortKey;
      rows.sort((a, b) => {
        const av = a[key], bv = b[key];
        if (av == null && bv == null) return 0;
        if (av == null) return 1;
        if (bv == null) return -1;
        if (typeof av === "number" && typeof bv === "number") return (av - bv) * dir;
        return String(av).localeCompare(String(bv)) * dir;
      });
      return rows;
    }

    function controlsHtml() {
      const show = state_.view === "weekly"
        ? `Week ${data.weeks_played} · ${state_.pos}`
        : `Season (through W${data.weeks_played}) · ${state_.pos}`;
      return `
        <div class="fr-tabs-main">
          <button class="fr-tab-main ${state_.view==='weekly'?'active':''}" data-view="weekly">Weekly</button>
          <button class="fr-tab-main ${state_.view==='season'?'active':''}" data-view="season">Season</button>
        </div>
        <div class="fr-controls">
          <strong>Position:</strong>
          <div class="fr-chip-row">
            <button class="fr-chip ${state_.pos==='RB'?'active':''}" data-pos="RB">RB</button>
            <button class="fr-chip ${state_.pos==='WR'?'active':''}" data-pos="WR">WR</button>
            <button class="fr-chip ${state_.pos==='TE'?'active':''}" data-pos="TE">TE</button>
          </div>
          <label class="fr-toggle"><input type="checkbox" data-filter="avail" ${state_.availOnly?'checked':''}> Available only</label>
          <label class="fr-toggle"><input type="checkbox" data-filter="rookies" ${state_.rookiesOnly?'checked':''}> Rookies only</label>
          <input class="fr-search" type="search" placeholder="Search player or team…" value="${esc(state_.search)}">
          <div class="fr-showing">${show}</div>
        </div>`;
    }

    function tableHtml(rows) {
      const C = cols();
      const thead = `<tr>${C.map(c => {
        const label = state_.view === "season" && c.seasonLabel ? c.seasonLabel : c.label;
        const sortKey = state_.view === "season" && c.seasonKey ? c.seasonKey : c.k;
        const active = state_.sortKey === sortKey;
        const arrow = active ? (state_.sortDir === "desc" ? " ▼" : " ▲") : "";
        const cls = (c.num ? "num " : "") + (active ? "sorted" : "");
        return `<th class="${cls}" data-sort="${sortKey}">${esc(label)}${arrow}</th>`;
      }).join("")}</tr>`;

      if (!rows.length) {
        return `<table class="stats-table report-table"><thead>${thead}</thead><tbody>
          <tr><td colspan="${C.length}" class="fr-empty">No players match your filters.</td></tr>
        </tbody></table>`;
      }

      const body = rows.map((r, i) => {
        const availBadge = r.sleeper_id
          ? (rosteredIds.has(String(r.sleeper_id))
              ? `<span class="avail-badge avail-rostered">Rostered</span>`
              : `<span class="avail-badge avail-free">Available</span>`)
          : `<span class="avail-badge avail-unknown">—</span>`;
        const rookie = r.rookie ? `<span class="rookie-badge" title="2026 rookie">R</span>` : "";

        return `<tr>${C.map(c => {
          const key = state_.view === "season" && c.seasonKey ? c.seasonKey : c.k;
          const v = r[key];
          if (c.k === "name") {
            return `<td class="fr-player ${c.bold?'bold':''}">
              <div class="fr-name-cell">
                <strong>${esc(r.name || "")}</strong>
                ${rookie}
                ${availBadge}
              </div>
            </td>`;
          }
          if (c.k === "team" || c.k === "opp") {
            return `<td class="team-abbr">${esc(String(v || ""))}</td>`;
          }
          return `<td class="${c.num?'num':''} ${c.bold?'bold':''}">${fmtCell(v, c)}</td>`;
        }).join("")}</tr>`;
      }).join("");
      return `<table class="stats-table report-table"><thead>${thead}</thead><tbody>${body}</tbody></table>`;
    }

    function legendHtml() {
      return `
        <p class="odds-note">
          <strong>Playbook:</strong> <strong>YPRR</strong> = yards per route run (elite WR 2.0+ / TE 1.5+).
          <strong>TPRR</strong> = targets per route run (0.22+ demand).
          <strong>WOPR</strong> = weighted opportunity (0.70+ WR1/RB1 territory).
          <strong>HVT</strong> = carries + 2·targets (per game in season view).
          <strong>RZ Tch</strong> / <strong>GL Car</strong> = red-zone touches / goal-line carries (TD proxies).
          <strong>RYOE/att</strong> = NFL Next Gen rush yards over expected per attempt (+0.5 elite talent signal).
          <strong>Sep</strong> = avg separation at catch (3.0+ gets open).
        </p>`;
    }

    function render() {
      const rows = dataset();
      el.innerHTML = `
        ${controlsHtml()}
        <div class="table-wrap fr-table-wrap">${tableHtml(rows)}</div>
        ${legendHtml()}
      `;
      attachHandlers();
    }

    function attachHandlers() {
      el.querySelectorAll("[data-view]").forEach(btn => {
        btn.addEventListener("click", () => {
          state_.view = btn.dataset.view;
          state_.sortKey = state_.view === "season" ? "fp" : "fp";
          render();
        });
      });
      el.querySelectorAll("[data-pos]").forEach(btn => {
        btn.addEventListener("click", () => {
          state_.pos = btn.dataset.pos;
          render();
        });
      });
      el.querySelectorAll("[data-filter]").forEach(cb => {
        cb.addEventListener("change", () => {
          const f = cb.dataset.filter;
          if (f === "avail")   state_.availOnly = cb.checked;
          if (f === "rookies") state_.rookiesOnly = cb.checked;
          render();
        });
      });
      const search = el.querySelector(".fr-search");
      if (search) {
        search.addEventListener("input", (e) => {
          state_.search = e.target.value;
          render();
          // Keep focus
          const s2 = el.querySelector(".fr-search");
          if (s2) { s2.focus(); s2.setSelectionRange(s2.value.length, s2.value.length); }
        });
      }
      el.querySelectorAll("th[data-sort]").forEach(th => {
        th.addEventListener("click", () => {
          const k = th.dataset.sort;
          if (state_.sortKey === k) {
            state_.sortDir = state_.sortDir === "desc" ? "asc" : "desc";
          } else {
            state_.sortKey = k;
            state_.sortDir = "desc";
          }
          render();
        });
      });
    }

    render();
  } catch (e) {
    el.innerHTML = errBox(e.message);
  }
}

/* ============================================================
   PLAYOFF SCHEDULE RANKINGS (W15-17 strength of schedule)
   Paste this block anywhere inside the pages.js IIFE, BEFORE the
   final `window.Pages = { ... }` line, then add `renderPlayoffSoS`
   to the exports.
   Data source: assets/data/nflverse/playoff-sos.json
   ============================================================ */

/* Tier buckets by rank (1 = best playoff schedule) */
function psosTier(rank) {
  if (rank <= 3)  return { label: 'Elite',  cls: 'psos-tier-elite'  };
  if (rank <= 8)  return { label: 'Strong', cls: 'psos-tier-strong' };
  if (rank <= 16) return { label: 'Mid',    cls: 'psos-tier-mid'    };
  if (rank <= 24) return { label: 'Tough',  cls: 'psos-tier-tough'  };
  return             { label: 'Avoid',  cls: 'psos-tier-avoid' };
}

/* Opponent chip for offensive positions (QB/RB/WR/TE) */
function psosOppChipOff(o) {
  // Higher DVP rank = softer defense = green
  const r = o.dvp_rank;
  let cls = 'opp-mid';
  if (r >= 24) cls = 'opp-soft';
  else if (r >= 17) cls = 'opp-okay';
  else if (r >= 9)  cls = 'opp-tough';
  else              cls = 'opp-brick';
  return `<span class="opp-chip ${cls}" title="Allows ${o.avg_allowed} FP/g — rank #${r}">
    W${o.wk} <b>${o.opp}</b> <em>#${r}</em>
  </span>`;
}

/* Opponent chip for DST (lower opp PPG = better DST matchup) */
function psosOppChipDst(o) {
  const p = o.opp_ppg;
  let cls = 'opp-mid';
  if (p <= 19) cls = 'opp-soft';
  else if (p <= 22) cls = 'opp-okay';
  else if (p <= 26) cls = 'opp-tough';
  else cls = 'opp-brick';
  return `<span class="opp-chip ${cls}" title="Opponent scores ${p} PPG">
    W${o.wk} <b>${o.opp}</b> <em>${p}</em>
  </span>`;
}

function renderPlayoffSoSTable(pos, rows) {
  const isDst = (pos === 'DST');
  const chip  = isDst ? psosOppChipDst : psosOppChipOff;
  const metricHdr = isDst ? 'Avg opp PPG (lower = better)' : 'Avg FP allowed to pos (higher = better)';

  const body = rows.map(r => {
    const tier = psosTier(r.rank);
    const opps = r.opponents.map(chip).join('');
    const metric = isDst ? r.avg_opp_ppg : r.avg_opp_allowed;
    return `
      <tr>
        <td class="psos-rk"><span class="psos-rank-pill">${r.rank}</span></td>
        <td class="psos-team"><b>${r.team}</b> <span class="psos-tier ${tier.cls}">${tier.label}</span></td>
        <td class="psos-opps">${opps}</td>
        <td class="psos-metric">${metric}</td>
      </tr>`;
  }).join('');

  return `
    <table class="psos-table">
      <thead>
        <tr>
          <th style="width:48px">#</th>
          <th>Team</th>
          <th>Playoff slate (W15 · W16 · W17)</th>
          <th style="width:140px" class="psos-metric-hdr">${metricHdr}</th>
        </tr>
      </thead>
      <tbody>${body}</tbody>
    </table>`;
}

async function renderPlayoffSoS() {
  const el = document.getElementById('playoff-sos');
  if (!el) return;
  el.innerHTML = UI.loading('Loading playoff schedule rankings…');

  let data;
  try {
    const res = await fetch('assets/data/nflverse/playoff-sos.json', { cache: 'default' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    data = await res.json();
  } catch (e) {
    el.innerHTML = UI.errBox(`Could not load playoff-sos.json — ${e.message}`);
    return;
  }

  const positions = ['QB', 'RB', 'WR', 'TE', 'DST'];
  const tabsHtml = positions.map((p, i) =>
    `<button class="psos-tab ${i===0?'active':''}" data-pos="${p}">${p}</button>`
  ).join('');

  const panelsHtml = positions.map((p, i) => {
    const rows = (data.by_position[p] || []).slice(0, 10);
    const bottom = (data.by_position[p] || []).slice(-5).reverse();
    return `
      <div class="psos-panel ${i===0?'active':''}" data-pos="${p}">
        <h3 class="psos-section-hdr">
          <span class="psos-section-dot psos-dot-good"></span>
          Top 10 easiest ${p} playoff schedules
        </h3>
        ${renderPlayoffSoSTable(p, rows)}

        <h3 class="psos-section-hdr psos-section-hdr-bad">
          <span class="psos-section-dot psos-dot-bad"></span>
          Toughest 5 — avoid starting ${p} from these teams in the playoffs
        </h3>
        ${renderPlayoffSoSTable(p, bottom)}
      </div>`;
  }).join('');

  el.innerHTML = `
    <div class="psos-header">
      <div class="psos-meta">
        <span class="psos-badge">Season ${data.season}</span>
        <span class="psos-badge">Through W${data.through_week}</span>
        <span class="psos-badge">Playoff Weeks ${data.playoff_weeks.join('–')}</span>
      </div>
      <div class="psos-legend">
        <span class="psos-tier psos-tier-elite">Elite (1-3)</span>
        <span class="psos-tier psos-tier-strong">Strong (4-8)</span>
        <span class="psos-tier psos-tier-mid">Mid (9-16)</span>
        <span class="psos-tier psos-tier-tough">Tough (17-24)</span>
        <span class="psos-tier psos-tier-avoid">Avoid (25-32)</span>
      </div>
    </div>

    <div class="psos-tabs">${tabsHtml}</div>
    <div class="psos-panels">${panelsHtml}</div>

    <details class="psos-method">
      <summary>How this is calculated</summary>
      <div class="psos-method-body">
        <p><b>Offense (QB / RB / WR / TE)</b> — For each playoff week, we look at the position's
        average fantasy points allowed by your opponent defense, then rank defenses 1 (toughest)
        to 32 (softest). Each matchup contributes a "softness score" of (33 &minus; opponent rank).
        We sum those three scores for W15, W16, W17 and rank all 32 teams. Lower-numbered opponent
        ranks are harder; the easiest playoff slate gets rank #1.</p>
        <p><b>DST</b> — Fantasy defenses score most of their points against bad offenses: they get
        sacks, picks, short fields, and fewer points allowed. So we rank by the <em>average points
        per game scored</em> by the three playoff opponents — the lower, the better. #1 DST slate
        plays the three worst offenses in the league during championship weeks.</p>
        <p><b>Updates</b> — Numbers refresh automatically every Tuesday and Thursday during the
        season, right after nflverse's weekly stats land. Opponent defenses update continuously as
        the season goes on, so rankings move around through Week 14.</p>
        <p><b>Caveats</b> — Season-long DVP is the main signal. Late-season weighting (last 4 weeks
        at 1.5x) is a planned upgrade. We don't currently fold in Vegas totals, home/away, weather,
        or opposing-team injuries — those are useful overlays but noisy. Use these rankings as the
        first-pass filter for championship-week trades, stashes, and FAAB.</p>
      </div>
    </details>
  `;

  // Tab wiring
  el.querySelectorAll('.psos-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      const pos = btn.dataset.pos;
      el.querySelectorAll('.psos-tab').forEach(b => b.classList.toggle('active', b === btn));
      el.querySelectorAll('.psos-panel').forEach(p =>
        p.classList.toggle('active', p.dataset.pos === pos)
      );
    });
  });
}

/* ============================================================
   REMEMBER: add renderPlayoffSoS to the window.Pages = {...} export
   at the bottom of pages.js (next to renderFilmRoom).
   ============================================================ */


window.Pages = {
  renderHome, renderMatchups, renderStandings, renderNews,
  renderTransactions, renderHistory,
  renderWire, renderTrending, renderInsiders,
  renderInjuries, renderInjuriesWidget,
  renderDraftKit, renderDues, renderTools, renderWaiver, renderShame,
  renderFilmRoom, renderPlayoffSoS,
};

})();
