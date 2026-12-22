#!/usr/bin/env python3
"""
fetch-playoff-sos.py — Playoff strength of schedule for the fantasy playoff weeks
that are still left (Weeks 15-17, finished weeks dropped).

Inputs:
  assets/data/nflverse/weekly-stats.json   (written by fetch-nflverse.py)
  nflverse schedule (games.csv)

Output:
  assets/data/nflverse/playoff-sos.json

Method (opponent-adjusted, "points above expectation"):
  QB / RB / WR / TE
    For every game a defense played, compare the fantasy points it allowed to a
    position with what that offense usually scores at the position in its OTHER
    games. Actual minus expected = PAE for that game. A defense's PAE is the
    recency-weighted average of its games, pulled slightly toward 0 when it has
    few games. Positive = softer than it looks, negative = tougher.
    A team's playoff schedule = average PAE of its remaining playoff opponents.
    Rank 1 = easiest.

  DST
    Same idea for offenses: points an offense scored compared with what each
    defense it faced usually allows. Negative = offense scores less than
    expected (good for an opposing DST). Rank 1 = easiest DST schedule.
"""
import csv, io, json, os, sys, urllib.request
from collections import defaultdict
from datetime import datetime, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DATA_DIR = os.path.join(ROOT, "assets", "data", "nflverse")
SEASON = int(os.environ.get("NFL_SEASON", "2026"))
FANTASY_PLAYOFF_WEEKS = (15, 16, 17)
POSITIONS = ("QB", "RB", "WR", "TE")
DECAY = 0.93     # weight per week back (about half weight 10 weeks ago)
SHRINK = 3.0     # games of "average" added, so small samples stay near 0
TEAM_FIX = {"LA": "LAR", "JAC": "JAX", "WSH": "WAS", "OAK": "LV", "SD": "LAC", "STL": "LAR"}

SCHED_URL = "https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv"


def log(*a):
    print("[playoff-sos]", *a, file=sys.stderr, flush=True)


def tm(t):
    t = (t or "").strip().upper()
    return TEAM_FIX.get(t, t)


def fetch_schedule():
    req = urllib.request.Request(SCHED_URL, headers={"User-Agent": "12guys1cup/1.0"})
    with urllib.request.urlopen(req, timeout=60) as r:
        text = r.read().decode("utf-8", errors="replace")
    return list(csv.DictReader(io.StringIO(text)))


def weighted_pae(games, through):
    """games: list of (week, residual). Recency-weighted mean, shrunk toward 0."""
    if not games:
        return 0.0, 0
    wsum = sum(DECAY ** (through - w) for w, _ in games)
    val = sum(DECAY ** (through - w) * r for w, r in games)
    return val / (wsum + SHRINK * (wsum / len(games))), len(games)


def rank_desc(values):
    """{team: value} -> {team: rank}, 1 = highest value."""
    order = sorted(values, key=lambda t: -values[t])
    return {t: i for i, t in enumerate(order, 1)}


def main():
    rows = [r for r in fetch_schedule() if r.get("season") == str(SEASON) and r.get("game_type", "REG") == "REG"]
    if not rows:
        log(f"No {SEASON} rows in schedule"); sys.exit(1)

    # opponent lookup and finished weeks
    opp_of = defaultdict(dict)                 # team -> week -> opponent
    week_games, week_done = defaultdict(int), defaultdict(int)
    scores = []                                # (week, offense, defense, points)
    for r in rows:
        wk = int(r["week"]); a, h = tm(r["away_team"]), tm(r["home_team"])
        opp_of[a][wk] = h; opp_of[h][wk] = a
        week_games[wk] += 1
        if (r.get("result") or "") != "":
            week_done[wk] += 1
            scores.append((wk, a, h, int(float(r["away_score"]))))
            scores.append((wk, h, a, int(float(r["home_score"]))))
    finished = [w for w in week_games if week_done[w] == week_games[w]]
    through = max(finished) if finished else 0
    remaining = [w for w in FANTASY_PLAYOFF_WEEKS if w > through] or [FANTASY_PLAYOFF_WEEKS[-1]]
    log(f"through W{through}; remaining playoff weeks {remaining}")

    # fantasy points by offense/week/position (offense = opponent's opponent that week)
    ws = json.load(open(os.path.join(DATA_DIR, "weekly-stats.json")))
    off_pts = defaultdict(float)               # (offense, week, pos) -> fp
    for p in ws.get("players", {}).values():
        pos = p.get("pos")
        if pos not in POSITIONS: continue
        for g in p.get("weeks", []):
            wk, d = g.get("week"), tm(g.get("opp"))
            if not wk or wk > through or not d: continue
            o = opp_of.get(d, {}).get(wk)
            if not o: continue
            off_pts[(o, wk, pos)] += g.get("fp") or 0

    games_played = defaultdict(list)           # team -> weeks with a finished game
    for wk, o, d, _ in scores:
        if wk <= through: games_played[o].append(wk)

    out = {
        "season": SEASON,
        "method": "pae",
        "playoff_weeks": remaining,
        "through_week": through,
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "by_position": {},
    }

    # ---- QB / RB / WR / TE ----
    for pos in POSITIONS:
        def_games = defaultdict(list); raw_allowed = defaultdict(list)
        for o, weeks in games_played.items():
            vals = {w: off_pts.get((o, w, pos), 0.0) for w in weeks}
            for w, v in vals.items():
                others = [x for ww, x in vals.items() if ww != w]
                if not others: continue
                d = opp_of[o][w]
                def_games[d].append((w, v - sum(others) / len(others)))
                raw_allowed[d].append(v)
        pae = {d: weighted_pae(g, through)[0] for d, g in def_games.items()}
        drank = {d: 33 - r for d, r in rank_desc(pae).items()}   # 1 toughest ... 32 softest
        table = []
        for team in sorted(opp_of):
            opps = []
            for wk in remaining:
                d = opp_of[team].get(wk)
                if not d or d not in pae: continue
                opps.append({"wk": wk, "opp": d, "dvp_rank": drank[d], "pae": round(pae[d], 1),
                             "avg_allowed": round(sum(raw_allowed[d]) / len(raw_allowed[d]), 1)})
            if not opps: continue
            table.append({"team": team, "avg_opp_pae": round(sum(x["pae"] for x in opps) / len(opps), 2),
                          "games": len(opps), "opponents": opps})
        table.sort(key=lambda x: -x["avg_opp_pae"])
        for i, s in enumerate(table, 1): s["rank"] = i
        out["by_position"][pos] = table

    # ---- DST: opponent offenses, adjusted for defenses they faced ----
    allowed = defaultdict(dict)                # defense -> week -> points allowed
    for wk, o, d, pts in scores:
        if wk <= through: allowed[d][wk] = pts
    off_games, ppg = defaultdict(list), defaultdict(list)
    for wk, o, d, pts in scores:
        if wk > through: continue
        others = [x for w, x in allowed[d].items() if w != wk]
        if not others: continue
        off_games[o].append((wk, pts - sum(others) / len(others)))
        ppg[o].append(pts)
    off_adj = {o: weighted_pae(g, through)[0] for o, g in off_games.items()}
    orank = rank_desc(off_adj)                 # 1 = scores most above expectation
    dst = []
    for team in sorted(opp_of):
        opps = []
        for wk in remaining:
            o = opp_of[team].get(wk)
            if not o or o not in off_adj: continue
            opps.append({"wk": wk, "opp": o, "off_rank": orank[o], "opp_adj": round(off_adj[o], 1),
                         "opp_ppg": round(sum(ppg[o]) / len(ppg[o]), 1)})
        if not opps: continue
        dst.append({"team": team, "avg_opp_adj": round(sum(x["opp_adj"] for x in opps) / len(opps), 2),
                    "games": len(opps), "opponents": opps})
    dst.sort(key=lambda x: x["avg_opp_adj"])
    for i, s in enumerate(dst, 1): s["rank"] = i
    out["by_position"]["DST"] = dst

    os.makedirs(DATA_DIR, exist_ok=True)
    with open(os.path.join(DATA_DIR, "playoff-sos.json"), "w") as f:
        json.dump(out, f, separators=(",", ":"))
    log(f"wrote playoff-sos.json: {', '.join(f'{k} {len(v)}' for k, v in out['by_position'].items())}")


if __name__ == "__main__":
    main()
