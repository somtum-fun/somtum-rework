#!/usr/bin/env python3
"""
Somtum.fun PP Reworks — Read-only static data generator.

Queries unrestricted public player & score data from MySQL (never writes to DB),
optionally evaluates custom ruleset scores against a Pla-ra sidecar, and writes
atomic static JSON snapshots under <out>/api/ for the M3E web frontend.
"""
from __future__ import annotations

import argparse
import collections
import datetime as dt
import json
import math
import os
import shutil
import statistics
import subprocess
import sys
import urllib.request
from pathlib import Path
from typing import Any

BASIC_RESULTS = ("miss", "meh", "ok", "good", "great", "perfect")
DODGING_SLUGS = {"bosu", "touhosu"}
PLARA_MOD_MULTIPLIERS: dict[str, dict[str, float]] = {
    "sentakki": {"HD": 1.05},
    "tau": {"EZ": 0.5, "LN": 0.8, "LT": 0.8, "FO": 1.05, "FI": 1.05, "FL": 1.10},
    "rush": {"FL": 1.10},
    "hishigata": {"HD": 1.05, "TW": 0.8},
    "soyokaze": {"EZ": 0.5, "HD": 1.05},
    "osufps": {"HD": 1.05, "TC": 1.05, "BL": 1.10, "SO": 0.95},
    "fpsosu": {"HD": 1.05, "TC": 1.05, "BL": 1.10, "SO": 0.95},
    "swing": {"EZ": 0.5},
    "bosu": {"EZ": 0.5, "HD": 1.05},
    "touhosu": {"EZ": 0.5, "HD": 1.05},
    "keybosu": {"EZ": 0.5, "HD": 1.05},
    "osuspace": {},
}
PLARA_BASE_SCALES: dict[str, float] = {
    "sentakki": 0.105,
    "tau": 1.0,
    "rush": 0.109,
    "hishigata": 0.123,
    "soyokaze": 1.0,
    "osufps": 1.0,
    "fpsosu": 1.0,
    "swing": 0.106,
    "bosu": 0.071,
    "touhosu": 0.071,
    "keybosu": 0.173,
    "osuspace": 1.0,
}

OFFICIAL_MODES = [
    {"key": "osu", "name": "osu!", "group": "official", "ruleset_id": 0, "stats_table": "osu.osu_user_stats"},
    {"key": "taiko", "name": "osu!taiko", "group": "official", "ruleset_id": 1, "stats_table": "osu.osu_user_stats_taiko"},
    {"key": "catch", "name": "osu!catch", "group": "official", "ruleset_id": 2, "stats_table": "osu.osu_user_stats_fruits"},
    {"key": "mania", "name": "osu!mania", "group": "official", "ruleset_id": 3, "stats_table": "osu.osu_user_stats_mania"},
]

RELAX_AP_MODES = [
    {"key": "osu_rx", "name": "osu! RX", "group": "relax_ap", "tomyum_mode": 4, "variant": "rx"},
    {"key": "osu_ap", "name": "osu! AP", "group": "relax_ap", "tomyum_mode": 8, "variant": "ap"},
    {"key": "taiko_rx", "name": "taiko RX", "group": "relax_ap", "tomyum_mode": 5, "variant": "rx"},
    {"key": "catch_rx", "name": "catch RX", "group": "relax_ap", "tomyum_mode": 6, "variant": "rx"},
]

LEGACY_MOD_BITS = [
    (1, "NF"), (2, "EZ"), (4, "TD"), (8, "HD"), (16, "HR"), (32, "SD"),
    (64, "DT"), (128, "RX"), (256, "HT"), (512, "NC"), (1024, "FL"),
    (4096, "SO"), (8192, "AP"), (16384, "PF"), (1048576, "FI"),
    (1073741824, "MR"),
]


def parse_int(v: Any, default: int = 0) -> int:
    try:
        return int(v) if v is not None and v != "" and v != "NULL" else default
    except Exception:
        return default


def parse_float(v: Any, default: float = 0.0) -> float:
    try:
        f = float(v) if v is not None and v != "" and v != "NULL" else default
        return f if math.isfinite(f) else default
    except Exception:
        return default


def decode_mod_bits(bits: int) -> list[str]:
    mods = [name for bit, name in LEGACY_MOD_BITS if bits & bit]
    if "NC" in mods and "DT" in mods:
        mods.remove("DT")
    if "PF" in mods and "SD" in mods:
        mods.remove("SD")
    return mods


def compute_tomyum_accuracy(mode: int, n300: int, n100: int, n50: int, nmiss: int, ngeki: int, nkatu: int) -> float:
    base_mode = mode % 4
    if mode == 8:
        base_mode = 0
    if base_mode == 0:
        tot = n300 + n100 + n50 + nmiss
        return (300 * n300 + 100 * n100 + 50 * n50) / (300 * tot) * 100.0 if tot > 0 else 100.0
    if base_mode == 1:
        tot = n300 + n100 + nmiss
        return (n300 + 0.5 * n100) / tot * 100.0 if tot > 0 else 100.0
    if base_mode == 2:
        tot = n300 + n100 + n50 + nkatu + nmiss
        return (n300 + n100 + n50) / tot * 100.0 if tot > 0 else 100.0
    tot = ngeki + n300 + nkatu + n100 + n50 + nmiss
    return (300 * (ngeki + n300) + 200 * nkatu + 100 * n100 + 50 * n50) / (300 * tot) * 100.0 if tot > 0 else 100.0


def format_mod_chips(raw_mods: Any, include_classic: bool = False) -> list[str]:
    if not isinstance(raw_mods, list):
        return []
    out: list[str] = []
    for m in raw_mods:
        if not isinstance(m, dict):
            continue
        acr = m.get("acronym")
        if not acr or (not include_classic and acr == "CL"):
            continue
        settings = m.get("settings") if isinstance(m.get("settings"), dict) else {}
        if acr in ("DT", "NC", "HT", "DC") and "speed_change" in settings:
            sc = parse_float(settings["speed_change"], 0)
            if sc > 0 and abs(sc - (1.5 if acr in ("DT", "NC") else 0.75)) > 0.005:
                out.append(f"{acr} {sc:g}x")
                continue
        out.append(str(acr))
    return out


def raw_mod_acronyms(raw_mods: Any) -> list[str]:
    if not isinstance(raw_mods, list):
        return []
    return [str(m["acronym"]).upper() for m in raw_mods if isinstance(m, dict) and m.get("acronym")]


def avatar_url(site_host: str, user_id: int) -> str:
    base = "a.blueskychan.dev" if "blueskychan.dev" in site_host else "a.somtum.fun"
    return f"https://{base}/{user_id}"


def cover_url(site_host: str, beatmapset_id: int) -> str:
    if beatmapset_id <= 0:
        return ""
    return f"https://assets.ppy.sh/beatmaps/{beatmapset_id}/covers/card.jpg"


class SqlRunner:
    def __init__(self, db_cmd: str):
        self.db_cmd = db_cmd

    def query(self, sql: str) -> list[dict[str, str | None]]:
        proc = subprocess.run(
            self.db_cmd,
            input=sql.encode("utf-8"),
            shell=True,
            capture_output=True,
            check=False,
        )
        if proc.returncode != 0:
            err = proc.stderr.decode("utf-8", errors="replace").strip()
            raise RuntimeError(f"SQL command failed ({proc.returncode}): {err}")
        lines = proc.stdout.decode("utf-8", errors="replace").splitlines()
        if not lines:
            return []
        headers = lines[0].split("\t")
        rows: list[dict[str, str | None]] = []
        for line in lines[1:]:
            cols = line.split("\t")
            row: dict[str, str | None] = {}
            for i, h in enumerate(headers):
                val = cols[i] if i < len(cols) else None
                row[h] = None if val == "NULL" else val
            rows.append(row)
        return rows


def plara_length(n: float) -> float:
    return 0.95 + 0.4 * min(1.0, n / 2000.0) + (0.5 * math.log10(n / 2000.0) if n > 2000.0 else 0.0)


def plara_calc_formula(
    slug: str,
    stars: float,
    objects: int,
    accuracy: float,
    misses: int,
    acronyms: list[str],
    *,
    dodging_hit_cost: float | None,
    dodging_length_cap: int | None,
    touhosu_scale: float | None = None,
) -> tuple[float, float]:
    """Exact port of Somtum.Plara.PlaraPerformanceCalculator.Calculate."""
    if not math.isfinite(stars) or stars <= 0 or objects <= 0:
        return 0.0, 0.0

    eff_stars = stars
    if slug == "touhosu" and touhosu_scale is not None and abs(touhosu_scale - 0.071) > 1e-9:
        eff_stars = stars * (touhosu_scale / 0.071)

    mults = PLARA_MOD_MULTIPLIERS.get(slug, {})
    multiplier = 1.0
    no_fail = False
    for a in acronyms:
        au = a.upper()
        multiplier *= mults.get(au, 1.0)
        if au == "NF":
            no_fail = True

    missed = max(0, min(misses, objects))
    acc = max(0.0, min(1.0, accuracy))
    is_dodging = slug in DODGING_SLUGS and dodging_hit_cost is not None

    pp = 1.2 * (eff_stars ** 3)
    pp *= acc ** 5
    if is_dodging:
        pp *= (1.0 - dodging_hit_cost) ** missed
        len_n = min(objects, dodging_length_cap) if dodging_length_cap else objects
    else:
        pp *= (1.0 - missed / objects) ** 4
        len_n = objects

    pp *= plara_length(len_n)
    if objects < 50:
        pp *= objects / 50.0
    if no_fail:
        pp *= max(0.9, 1.0 - 0.02 * missed)

    total = pp * multiplier
    if not math.isfinite(total) or total <= 0:
        return 0.0, round(eff_stars, 4)
    return round(total, 3), round(eff_stars, 4)


def call_plara_sidecar(plara_url: str, payload: dict[str, Any], endpoint: str = "pp") -> dict[str, Any]:
    req = urllib.request.Request(
        plara_url.rstrip("/") + "/" + endpoint,
        data=json.dumps(payload).encode("utf-8"),
        headers={"content-type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=180) as resp:
        return json.loads(resp.read().decode("utf-8"))


def mods_rate(raw_mods: Any) -> float:
    """Clock rate of a lazer mod list (DT/NC 1.5, HT/DC 0.75 unless speed_change says otherwise)."""
    rate = 1.0
    for m in raw_mods or []:
        if not isinstance(m, dict):
            continue
        a = str(m.get("acronym") or "").upper()
        if a in ("DT", "NC", "HT", "DC"):
            default = 1.5 if a in ("DT", "NC") else 0.75
            rate *= parse_float((m.get("settings") or {}).get("speed_change"), default)
    return rate


def fill_missing_sqrt_stars(custom_scores: dict[str, list[dict[str, Any]]]) -> int:
    """Plays newer than the √rate star cache: estimate from the median sqrt/v1 star ratio of cached plays at that rate."""
    ratios: dict[float, list[float]] = {}
    for slug in DODGING_SLUGS:
        for s in custom_scores.get(slug, []):
            if s.get("stars_sqrt") and s["stars_v1"] > 0 and abs(s["rate"] - 1.0) > 1e-9:
                ratios.setdefault(round(s["rate"], 2), []).append(s["stars_sqrt"] / s["stars_v1"])
    filled = 0
    for slug in DODGING_SLUGS:
        for s in custom_scores.get(slug, []):
            if s.get("stars_sqrt") is None:
                rs = sorted(ratios.get(round(s["rate"], 2), []))
                ratio = rs[len(rs) // 2] if rs else math.sqrt(s["rate"]) / s["rate"]
                s["stars_sqrt"] = round(s["stars_v1"] * ratio, 4)
                s["stars_sqrt_estimated"] = True
                filled += 1
    return filled


def write_json_atomic(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    os.chmod(tmp, 0o644)
    os.replace(tmp, path)


def query_inactivity_days(db: SqlRunner, default_days: int) -> int:
    """Matches TomYumRankingInactivity::removeDays(): returns days cutoff (0 if disabled or grey mode)."""
    try:
        rows = db.query("SELECT name, value FROM osu.tomyum_site_settings WHERE name IN ('ranking_inactive_days', 'ranking_inactive_mode');")
        settings = {r["name"]: r["value"] for r in rows}
        mode = settings.get("ranking_inactive_mode") or "remove"
        if mode != "remove":
            return 0
        stored = settings.get("ranking_inactive_days")
        if stored is not None and stored.isdigit():
            return int(stored)
    except Exception:
        pass
    return max(0, default_days)


def build_official_live(db: SqlRunner, site_host: str, mode: dict[str, Any], inactive_days: int) -> dict[str, Any]:
    rid = mode["ruleset_id"]
    table = mode["stats_table"]
    active_expr = f"(st.last_played >= UTC_TIMESTAMP() - INTERVAL {inactive_days} DAY)" if inactive_days > 0 else "1"

    player_rows = db.query(f"""
        SELECT u.user_id, u.username, u.country_acronym,
               st.rank_score AS pp, st.playcount, st.accuracy, st.last_played,
               {active_expr} AS in_leaderboard
        FROM {table} st
        JOIN osu.phpbb_users u ON u.user_id = st.user_id
        WHERE u.user_warnings = 0 AND u.user_type = 0 AND u.user_id <> 1
          AND st.rank_score > 0
        ORDER BY st.rank_score DESC, u.user_id ASC
        LIMIT 250;
    """)

    players: list[dict[str, Any]] = []
    active_ids: list[int] = []
    all_ids: list[int] = []
    in_lb_set: set[int] = set()
    for idx, r in enumerate(player_rows, 1):
        uid = parse_int(r["user_id"])
        in_lb = bool(parse_int(r["in_leaderboard"], 1))
        if in_lb:
            in_lb_set.add(uid)
            active_ids.append(uid)
        all_ids.append(uid)
        pp = round(parse_float(r["pp"]), 2)
        players.append({
            "new_rank": idx,
            "old_rank": idx,
            "rank_diff": 0,
            "user_id": uid,
            "username": r["username"] or "",
            "country": (r["country_acronym"] or "XX").upper(),
            "avatar": avatar_url(site_host, uid),
            "in_leaderboard": in_lb,
            "last_played": (r["last_played"] or "")[:19],
            "live_pp": pp,
            "new_pp": pp,
            "pp_diff": 0.0,
            "pp_diff_pct": 0.0,
            "play_count": parse_int(r["playcount"]),
            "accuracy": round(parse_float(r["accuracy"]), 2),
            "top_play_live": 0.0,
            "top_play_new": 0.0,
        })

    # Global top 100 scores (excluding RX/AP)
    score_rows = db.query(f"""
        SELECT s.id, s.user_id, u.username, u.country_acronym, s.beatmap_id,
               b.beatmapset_id, bs.artist, bs.title, b.version, b.difficultyrating,
               b.countNormal + b.countSlider + b.countSpinner AS objects,
               s.pp, s.accuracy, s.ended_at, s.data
        FROM osu.scores s
        JOIN osu.phpbb_users u ON u.user_id = s.user_id
          AND u.user_warnings = 0 AND u.user_type = 0 AND u.user_id <> 1
        JOIN osu.osu_beatmaps b ON b.beatmap_id = s.beatmap_id
        JOIN osu.osu_beatmapsets bs ON bs.beatmapset_id = b.beatmapset_id
        WHERE s.ruleset_id = {rid} AND s.passed = 1 AND s.preserve = 1
          AND s.pp IS NOT NULL AND s.pp > 0 AND bs.approved IN (1, 2)
          AND NOT JSON_CONTAINS(COALESCE(JSON_EXTRACT(s.data, '$.mods[*].acronym'), JSON_ARRAY()), '"RX"')
          AND NOT JSON_CONTAINS(COALESCE(JSON_EXTRACT(s.data, '$.mods[*].acronym'), JSON_ARRAY()), '"AP"')
        ORDER BY s.pp DESC, s.id ASC
        LIMIT 250;
    """)

    def parse_osu_score(r: dict[str, str | None]) -> dict[str, Any]:
        d = json.loads(r["data"] or "{}")
        st = d.get("statistics") or {}
        pp = round(parse_float(r["pp"]), 2)
        sid = parse_int(r["beatmapset_id"])
        bid = parse_int(r["beatmap_id"])
        scid = parse_int(r["id"])
        stars = round(parse_float(r["difficultyrating"]), 2)
        return {
            "score_id": scid,
            "user_id": parse_int(r["user_id"]),
            "username": r["username"] or "",
            "country": (r["country_acronym"] or "XX").upper(),
            "in_leaderboard": parse_int(r["user_id"]) in in_lb_set,
            "beatmap_id": bid,
            "beatmapset_id": sid,
            "artist": r["artist"] or "",
            "title": r["title"] or "",
            "version": r["version"] or "",
            "cover": cover_url(site_host, sid),
            "mods": format_mod_chips(d.get("mods")),
            "mods_all": raw_mod_acronyms(d.get("mods")),
            "accuracy": round(parse_float(r["accuracy"]) * 100.0, 2),
            "misses": parse_int(st.get("miss")),
            "objects": parse_int(r["objects"]),
            "stars_live": stars,
            "stars_new": stars,
            "live_pp": pp,
            "new_pp": pp,
            "pp_diff": 0.0,
            "pp_diff_pct": 0.0,
            "ended_at": (r["ended_at"] or "")[:19],
            "url": f"https://{site_host}/scores/{scid}",
        }

    top_scores = [parse_osu_score(r) for r in score_rows[:250]]

    # Per-player top 30 best-per-map plays for top 50 active + top 30 overall players
    player_scores: dict[str, list[dict[str, Any]]] = {}
    top_player_ids = list(dict.fromkeys(active_ids[:50] + all_ids[:30]))
    if top_player_ids:
        in_clause = ",".join(str(x) for x in top_player_ids)
        ps_rows = db.query(f"""
            SELECT * FROM (
                SELECT s.id, s.user_id, u.username, u.country_acronym, s.beatmap_id,
                       b.beatmapset_id, bs.artist, bs.title, b.version, b.difficultyrating,
                       b.countNormal + b.countSlider + b.countSpinner AS objects,
                       s.pp, s.accuracy, s.ended_at, s.data,
                       ROW_NUMBER() OVER (PARTITION BY s.user_id, s.beatmap_id ORDER BY s.pp DESC, s.id ASC) AS map_rn
                FROM osu.scores s
                JOIN osu.phpbb_users u ON u.user_id = s.user_id
                JOIN osu.osu_beatmaps b ON b.beatmap_id = s.beatmap_id
                JOIN osu.osu_beatmapsets bs ON bs.beatmapset_id = b.beatmapset_id
                WHERE s.user_id IN ({in_clause}) AND s.ruleset_id = {rid}
                  AND s.passed = 1 AND s.preserve = 1 AND s.pp IS NOT NULL AND s.pp > 0
                  AND bs.approved IN (1, 2)
                  AND NOT JSON_CONTAINS(COALESCE(JSON_EXTRACT(s.data, '$.mods[*].acronym'), JSON_ARRAY()), '"RX"')
                  AND NOT JSON_CONTAINS(COALESCE(JSON_EXTRACT(s.data, '$.mods[*].acronym'), JSON_ARRAY()), '"AP"')
            ) per_map
            WHERE map_rn = 1
            ORDER BY user_id, pp DESC;
        """)
        grouped: dict[int, list[dict[str, Any]]] = collections.defaultdict(list)
        for r in ps_rows:
            sc = parse_osu_score(r)
            grouped[sc["user_id"]].append(sc)
        for uid, lst in grouped.items():
            lst.sort(key=lambda x: -x["live_pp"])
            trimmed = lst[:30]
            for i, sc in enumerate(trimmed):
                w = 0.95 ** i
                sc["live_rank"] = i + 1
                sc["new_rank"] = i + 1
                sc["weighted_live_pp"] = round(sc["live_pp"] * w, 2)
                sc["weighted_new_pp"] = sc["weighted_live_pp"]
            player_scores[str(uid)] = trimmed
        for p in players:
            lst = player_scores.get(str(p["user_id"]))
            if lst:
                p["top_play_live"] = lst[0]["live_pp"]
                p["top_play_new"] = lst[0]["new_pp"]

    return {
        "rework_id": "live",
        "mode": mode["key"],
        "mode_name": mode["name"],
        "group": mode["group"],
        "is_changed": False,
        "summary": {
            "players_count": len(players),
            "scores_count": len(top_scores),
            "avg_pp_diff": 0.0,
            "median_pp_diff": 0.0,
            "biggest_gain": None,
            "biggest_loss": None,
            "max_live_pp": players[0]["live_pp"] if players else 0.0,
            "max_new_pp": players[0]["new_pp"] if players else 0.0,
            "max_play_live": top_scores[0]["live_pp"] if top_scores else 0.0,
            "max_play_new": top_scores[0]["new_pp"] if top_scores else 0.0,
        },
        "players": players,
        "top_scores": top_scores,
        "player_scores": player_scores,
        "beatmaps": [],
    }


def build_relax_ap_live(db: SqlRunner, site_host: str, mode: dict[str, Any], inactive_days: int) -> dict[str, Any]:
    tm = mode["tomyum_mode"]
    active_uids: set[int] = set()
    if inactive_days > 0:
        act_rows = db.query(f"""
            SELECT DISTINCT UserId
            FROM tomyum.scores
            WHERE Mode = {tm} AND SubmittedAt >= UTC_TIMESTAMP() - INTERVAL {inactive_days} DAY;
        """)
        active_uids = {parse_int(r["UserId"]) for r in act_rows}

    player_rows = db.query(f"""
        SELECT u.user_id, u.username, u.country_acronym,
               st.Pp AS pp, st.PlayCount AS playcount, st.Accuracy AS accuracy
        FROM tomyum.user_stats st
        JOIN osu.phpbb_users u ON u.user_id = st.UserId
        WHERE u.user_warnings = 0 AND u.user_type = 0 AND u.user_id <> 1
          AND st.Mode = {tm} AND st.Pp > 0
        ORDER BY st.Pp DESC, u.user_id ASC
        LIMIT 250;
    """)

    players: list[dict[str, Any]] = []
    active_ids: list[int] = []
    all_ids: list[int] = []
    in_lb_set: set[int] = set()
    for idx, r in enumerate(player_rows, 1):
        uid = parse_int(r["user_id"])
        in_lb = True if inactive_days == 0 else (uid in active_uids)
        if in_lb:
            in_lb_set.add(uid)
            active_ids.append(uid)
        all_ids.append(uid)
        pp = round(parse_float(r["pp"]), 2)
        players.append({
            "new_rank": idx,
            "old_rank": idx,
            "rank_diff": 0,
            "user_id": uid,
            "username": r["username"] or "",
            "country": (r["country_acronym"] or "XX").upper(),
            "avatar": avatar_url(site_host, uid),
            "in_leaderboard": in_lb,
            "live_pp": pp,
            "new_pp": pp,
            "pp_diff": 0.0,
            "pp_diff_pct": 0.0,
            "play_count": parse_int(r["playcount"]),
            "accuracy": round(parse_float(r["accuracy"]), 2),
            "top_play_live": 0.0,
            "top_play_new": 0.0,
        })

    score_rows = db.query(f"""
        SELECT s.Id, s.OsuWebScoreId, s.UserId, u.username, u.country_acronym,
               s.BeatmapId, b.beatmapset_id, bs.artist, bs.title, b.version, b.difficultyrating,
               b.countNormal + b.countSlider + b.countSpinner AS objects,
               s.Pp, s.Mods, s.Count300, s.Count100, s.Count50, s.CountMiss, s.CountGeki, s.CountKatu,
               s.SubmittedAt
        FROM tomyum.scores s
        JOIN osu.phpbb_users u ON u.user_id = s.UserId
          AND u.user_warnings = 0 AND u.user_type = 0 AND u.user_id <> 1
        JOIN osu.osu_beatmaps b ON b.beatmap_id = s.BeatmapId
        JOIN osu.osu_beatmapsets bs ON bs.beatmapset_id = b.beatmapset_id
        WHERE s.Mode = {tm} AND s.HeldAt IS NULL AND s.PpHeld = 0 AND s.OffBoard = 0
          AND s.Passed = 1 AND s.Status IN (1, 2) AND s.Pp > 0 AND bs.approved IN (1, 2)
        ORDER BY s.Pp DESC, s.Id ASC
        LIMIT 250;
    """)

    def parse_ty_score(r: dict[str, str | None]) -> dict[str, Any]:
        pp = round(parse_float(r["Pp"]), 2)
        sid = parse_int(r["beatmapset_id"])
        bid = parse_int(r["BeatmapId"])
        owid = parse_int(r["OsuWebScoreId"], 0)
        tyid = parse_int(r["Id"])
        stars = round(parse_float(r["difficultyrating"]), 2)
        acc = compute_tomyum_accuracy(
            tm,
            parse_int(r["Count300"]), parse_int(r["Count100"]), parse_int(r["Count50"]),
            parse_int(r["CountMiss"]), parse_int(r["CountGeki"]), parse_int(r["CountKatu"]),
        )
        url = f"https://{site_host}/scores/{owid}" if owid > 0 else f"https://{site_host}/scores/{mode['variant']}/{tyid}"
        return {
            "score_id": owid if owid > 0 else tyid,
            "user_id": parse_int(r["UserId"]),
            "username": r["username"] or "",
            "country": (r["country_acronym"] or "XX").upper(),
            "in_leaderboard": parse_int(r["UserId"]) in in_lb_set,
            "beatmap_id": bid,
            "beatmapset_id": sid,
            "artist": r["artist"] or "",
            "title": r["title"] or "",
            "version": r["version"] or "",
            "cover": cover_url(site_host, sid),
            "mods": decode_mod_bits(parse_int(r["Mods"])),
            "mods_all": decode_mod_bits(parse_int(r["Mods"])),
            "accuracy": round(acc, 2),
            "misses": parse_int(r["CountMiss"]),
            "objects": parse_int(r["objects"]),
            "stars_live": stars,
            "stars_new": stars,
            "live_pp": pp,
            "new_pp": pp,
            "pp_diff": 0.0,
            "pp_diff_pct": 0.0,
            "ended_at": (r["SubmittedAt"] or "")[:19],
            "url": url,
        }

    top_scores = [parse_ty_score(r) for r in score_rows[:250]]

    player_scores: dict[str, list[dict[str, Any]]] = {}
    top_player_ids = list(dict.fromkeys(active_ids[:50] + all_ids[:30]))
    if top_player_ids:
        in_clause = ",".join(str(x) for x in top_player_ids)
        ps_rows = db.query(f"""
            SELECT * FROM (
                SELECT s.Id, s.OsuWebScoreId, s.UserId, u.username, u.country_acronym,
                       s.BeatmapId, b.beatmapset_id, bs.artist, bs.title, b.version, b.difficultyrating,
                       b.countNormal + b.countSlider + b.countSpinner AS objects,
                       s.Pp, s.Mods, s.Count300, s.Count100, s.Count50, s.CountMiss, s.CountGeki, s.CountKatu,
                       s.SubmittedAt,
                       ROW_NUMBER() OVER (PARTITION BY s.UserId, s.BeatmapId ORDER BY s.Pp DESC, s.Id ASC) AS map_rn
                FROM tomyum.scores s
                JOIN osu.phpbb_users u ON u.user_id = s.UserId
                JOIN osu.osu_beatmaps b ON b.beatmap_id = s.BeatmapId
                JOIN osu.osu_beatmapsets bs ON bs.beatmapset_id = b.beatmapset_id
                WHERE s.UserId IN ({in_clause}) AND s.Mode = {tm}
                  AND s.HeldAt IS NULL AND s.PpHeld = 0 AND s.OffBoard = 0
                  AND s.Passed = 1 AND s.Status IN (1, 2) AND s.Pp > 0 AND bs.approved IN (1, 2)
            ) per_map
            WHERE map_rn = 1
            ORDER BY UserId, Pp DESC;
        """)
        grouped: dict[int, list[dict[str, Any]]] = collections.defaultdict(list)
        for r in ps_rows:
            sc = parse_ty_score(r)
            grouped[sc["user_id"]].append(sc)
        for uid, lst in grouped.items():
            lst.sort(key=lambda x: -x["live_pp"])
            trimmed = lst[:30]
            for i, sc in enumerate(trimmed):
                w = 0.95 ** i
                sc["live_rank"] = i + 1
                sc["new_rank"] = i + 1
                sc["weighted_live_pp"] = round(sc["live_pp"] * w, 2)
                sc["weighted_new_pp"] = sc["weighted_live_pp"]
            player_scores[str(uid)] = trimmed
        for p in players:
            lst = player_scores.get(str(p["user_id"]))
            if lst:
                p["top_play_live"] = lst[0]["live_pp"]
                p["top_play_new"] = lst[0]["new_pp"]

    return {
        "rework_id": "live",
        "mode": mode["key"],
        "mode_name": mode["name"],
        "group": mode["group"],
        "is_changed": False,
        "summary": {
            "players_count": len(players),
            "scores_count": len(top_scores),
            "avg_pp_diff": 0.0,
            "median_pp_diff": 0.0,
            "biggest_gain": None,
            "biggest_loss": None,
            "max_live_pp": players[0]["live_pp"] if players else 0.0,
            "max_new_pp": players[0]["new_pp"] if players else 0.0,
            "max_play_live": top_scores[0]["live_pp"] if top_scores else 0.0,
            "max_play_new": top_scores[0]["new_pp"] if top_scores else 0.0,
        },
        "players": players,
        "top_scores": top_scores,
        "player_scores": player_scores,
        "beatmaps": [],
    }


def load_custom_rulesets_and_scores(
    db: SqlRunner,
    site_host: str,
    plara_url: str | None,
    sqrt_rate_url: str | None = None,
    sqrt_rate_stars: dict[str, float] | None = None,
) -> tuple[dict[str, dict[str, Any]], dict[str, list[dict[str, Any]]]]:
    rs_rows = db.query("""
        SELECT id, slug, name, assembly, enabled, ranking, sha256, download_url
        FROM osu.tomyum_custom_rulesets
        WHERE enabled = 1 AND ranking = 'pp' AND slug <> 'sandbox'
        ORDER BY id;
    """)
    rulesets_by_id: dict[int, dict[str, Any]] = {}
    rulesets_by_slug: dict[str, dict[str, Any]] = {}
    for r in rs_rows:
        rid = parse_int(r["id"])
        slug = r["slug"] or ""
        info = {
            "key": slug,
            "id": rid,
            "name": r["name"] or slug,
            "assembly": r["assembly"] or "",
            "sha256": r["sha256"] or "",
            "download_url": r["download_url"] or "",
            "group": "custom",
            "dodging": slug in DODGING_SLUGS,
            "base_scale": PLARA_BASE_SCALES.get(slug, 1.0),
        }
        rulesets_by_id[rid] = info
        rulesets_by_slug[slug] = info

    if not rulesets_by_id:
        return {}, {}

    id_list = ",".join(str(x) for x in rulesets_by_id.keys())
    score_rows = db.query(f"""
        SELECT s.id, s.user_id, u.username, u.country_acronym, s.ruleset_id,
               s.beatmap_id, b.beatmapset_id, b.checksum, bs.artist, bs.title, b.version,
               b.difficultyrating AS osu_stars,
               b.countNormal + b.countSlider + b.countSpinner AS osu_objects,
               s.pp, s.accuracy, s.total_score, s.passed, s.ended_at, s.data
        FROM osu.scores s
        JOIN osu.phpbb_users u ON u.user_id = s.user_id
          AND u.user_warnings = 0 AND u.user_type = 0 AND u.user_id <> 1
        JOIN osu.osu_beatmaps b ON b.beatmap_id = s.beatmap_id
        JOIN osu.osu_beatmapsets bs ON bs.beatmapset_id = b.beatmapset_id
        WHERE s.ruleset_id IN ({id_list})
          AND s.passed = 1 AND s.preserve = 1 AND s.ranked = 1
          AND NOT JSON_CONTAINS(COALESCE(JSON_EXTRACT(s.data, '$.mods[*].acronym'), JSON_ARRAY()), '"RX"')
          AND NOT JSON_CONTAINS(COALESCE(JSON_EXTRACT(s.data, '$.mods[*].acronym'), JSON_ARRAY()), '"AP"')
        ORDER BY s.id ASC;
    """)

    scores_by_slug: dict[str, list[dict[str, Any]]] = {slug: [] for slug in rulesets_by_slug}
    print(f"Loaded {len(score_rows)} public custom-ruleset ranked passes across {len(rulesets_by_slug)} rulesets.", file=sys.stderr)

    for idx, r in enumerate(score_rows, 1):
        rid = parse_int(r["ruleset_id"])
        rs = rulesets_by_id.get(rid)
        if not rs:
            continue
        slug = rs["key"]
        d = json.loads(r["data"] or "{}")
        mods_raw = d.get("mods") or []
        stats = {k: v for k, v in (d.get("statistics") or {}).items() if parse_int(v) > 0}
        max_stats = {k: v for k, v in (d.get("maximum_statistics") or {}).items() if parse_int(v) > 0}
        acronyms = [m["acronym"] for m in mods_raw if isinstance(m, dict) and m.get("acronym")]
        objects = sum(parse_int(max_stats.get(k)) for k in BASIC_RESULTS)
        misses = parse_int(stats.get("miss"))
        acc = parse_float(r["accuracy"])
        live_pp = parse_float(r["pp"]) if r["pp"] is not None else None

        # Evaluate via live Pla-ra v2 sidecar if configured, else recover stars from live v1 pp
        v2_pp: float | None = None
        stars_v1: float | None = None
        if plara_url:
            try:
                ans = call_plara_sidecar(plara_url, {
                    "assembly": rs["assembly"],
                    "download_url": rs["download_url"],
                    "sha256": rs["sha256"],
                    "beatmap_id": parse_int(r["beatmap_id"]),
                    "checksum": r["checksum"],
                    "mods": mods_raw,
                    "statistics": stats,
                    "maximum_statistics": max_stats,
                    "accuracy": acc,
                    "passed": True,
                })
                if ans.get("pp") is not None:
                    v2_pp = float(ans["pp"])
                if ans.get("stars") is not None:
                    stars_v1 = float(ans["stars"])
            except Exception as exc:
                print(f"  warning: sidecar failed for score {r['id']}: {exc}", file=sys.stderr)

        if stars_v1 is None and live_pp is not None and live_pp > 0 and objects > 0:
            unit_pp, _ = plara_calc_formula(slug, 1.0, objects, acc, misses, acronyms, dodging_hit_cost=None, dodging_length_cap=None)
            if unit_pp > 0:
                stars_v1 = round((live_pp / unit_pp) ** (1.0 / 3.0), 4)

        if v2_pp is None and stars_v1 is not None:
            v2_pp, _ = plara_calc_formula(
                slug, stars_v1, objects, acc, misses, acronyms,
                dodging_hit_cost=0.03 if slug in DODGING_SLUGS else None,
                dodging_length_cap=2000 if slug in DODGING_SLUGS else None,
            )

        # √rate proposal (dodging rulesets only): stars from a sidecar built with it, cached by score id.
        rate = mods_rate(mods_raw)
        stars_sqrt: float | None = None
        if slug in DODGING_SLUGS:
            if abs(rate - 1.0) < 1e-9:
                stars_sqrt = stars_v1
            elif sqrt_rate_url:
                try:
                    ans = call_plara_sidecar(sqrt_rate_url, {
                        "assembly": rs["assembly"],
                        "download_url": rs["download_url"],
                        "sha256": rs["sha256"],
                        "beatmap_id": parse_int(r["beatmap_id"]),
                        "checksum": r["checksum"],
                        "mods": mods_raw,
                    }, endpoint="stars")
                    if ans.get("stars") is not None:
                        stars_sqrt = float(ans["stars"])
                except Exception as exc:
                    print(f"  warning: sqrt-rate sidecar failed for score {r['id']}: {exc}", file=sys.stderr)
            if stars_sqrt is None and sqrt_rate_stars is not None:
                stars_sqrt = sqrt_rate_stars.get(str(r["id"]))
            if stars_sqrt is not None and sqrt_rate_stars is not None:
                sqrt_rate_stars[str(r["id"])] = round(stars_sqrt, 4)

        sid = parse_int(r["beatmapset_id"])
        scid = parse_int(r["id"])
        scores_by_slug[slug].append({
            "score_id": scid,
            "user_id": parse_int(r["user_id"]),
            "username": r["username"] or "",
            "country": (r["country_acronym"] or "XX").upper(),
            "in_leaderboard": True,
            "beatmap_id": parse_int(r["beatmap_id"]),
            "beatmapset_id": sid,
            "artist": r["artist"] or "",
            "title": r["title"] or "",
            "version": r["version"] or "",
            "cover": cover_url(site_host, sid),
            "osu_stars": round(parse_float(r["osu_stars"]), 2),
            "osu_objects": parse_int(r["osu_objects"]),
            "mods": format_mod_chips(mods_raw),
            "mods_all": raw_mod_acronyms(mods_raw),
            "acronyms": acronyms,
            "accuracy": acc,
            "misses": misses,
            "objects": objects,
            "stars_v1": round(stars_v1 or 0.0, 2),
            "rate": round(rate, 4),
            "stars_sqrt": round(stars_sqrt, 4) if stars_sqrt is not None else None,
            "live_pp": round(live_pp, 2) if live_pp is not None else 0.0,
            "sidecar_v2_pp": round(v2_pp, 2) if v2_pp is not None else None,
            "ended_at": (r["ended_at"] or "")[:19],
            "url": f"https://{site_host}/scores/{scid}",
        })
        if plara_url and idx % 50 == 0:
            print(f"  sidecar evaluated {idx}/{len(score_rows)} custom passes...", file=sys.stderr)

    return rulesets_by_slug, scores_by_slug


def build_custom_rework_mode(
    rework: dict[str, Any],
    rs: dict[str, Any],
    raw_scores: list[dict[str, Any]],
    site_host: str,
) -> dict[str, Any]:
    slug = rs["key"]
    calc = rework.get("calc") or {}
    is_live = calc.get("kind") == "live"
    is_changed = slug in (rework.get("changed_modes") or [])

    evaluated: list[dict[str, Any]] = []
    for s in raw_scores:
        live_pp = s["live_pp"]
        stars_live = s["stars_v1"]
        if is_live:
            new_pp = live_pp
            stars_new = stars_live
        elif calc.get("use_sidecar") and s["sidecar_v2_pp"] is not None:
            new_pp = s["sidecar_v2_pp"]
            stars_new = stars_live
        else:
            stars_base = stars_live
            if calc.get("sqrt_rate") and slug in DODGING_SLUGS and s.get("stars_sqrt") is not None:
                stars_base = s["stars_sqrt"]
            pp_val, st_val = plara_calc_formula(
                slug,
                stars_base,
                s["objects"],
                s["accuracy"],
                s["misses"],
                s["acronyms"],
                dodging_hit_cost=calc.get("dodging_hit_cost"),
                dodging_length_cap=calc.get("dodging_length_cap"),
                touhosu_scale=calc.get("touhosu_scale"),
            )
            new_pp = round(pp_val, 2)
            stars_new = round(st_val, 2)

        diff = round(new_pp - live_pp, 2)
        pct = round((diff / live_pp) * 100.0, 2) if live_pp > 0 else 0.0
        evaluated.append({
            "score_id": s["score_id"],
            "user_id": s["user_id"],
            "username": s["username"],
            "country": s["country"],
            "in_leaderboard": True,
            "beatmap_id": s["beatmap_id"],
            "beatmapset_id": s["beatmapset_id"],
            "artist": s["artist"],
            "title": s["title"],
            "version": s["version"],
            "cover": s["cover"],
            "mods": s["mods"],
            "mods_all": s.get("mods_all") or s["acronyms"],
            "acronyms": s["acronyms"],
            "accuracy": round(s["accuracy"] * 100.0, 2),
            "misses": s["misses"],
            "objects": s["objects"],
            "osu_stars": s["osu_stars"],
            "stars_live": stars_live,
            "stars_new": stars_new,
            "live_pp": live_pp,
            "new_pp": new_pp,
            "pp_diff": diff,
            "pp_diff_pct": pct,
            "ended_at": s["ended_at"],
            "url": s["url"],
        })

    # Per-player best-per-map for LIVE and NEW independently (matches TomYumCustomRulesetScores::bestPerMapSql)
    users_meta: dict[int, dict[str, Any]] = {}
    best_live_by_user: dict[int, dict[int, dict[str, Any]]] = collections.defaultdict(dict)
    best_new_by_user: dict[int, dict[int, dict[str, Any]]] = collections.defaultdict(dict)

    for sc in evaluated:
        uid = sc["user_id"]
        users_meta[uid] = {"username": sc["username"], "country": sc["country"]}
        bid = sc["beatmap_id"]
        if bid not in best_live_by_user[uid] or sc["live_pp"] > best_live_by_user[uid][bid]["live_pp"]:
            best_live_by_user[uid][bid] = sc
        if bid not in best_new_by_user[uid] or sc["new_pp"] > best_new_by_user[uid][bid]["new_pp"]:
            best_new_by_user[uid][bid] = sc

    live_totals: dict[int, float] = {}
    new_totals: dict[int, float] = {}
    player_scores: dict[str, list[dict[str, Any]]] = {}

    for uid in users_meta:
        live_list = sorted(best_live_by_user[uid].values(), key=lambda x: (-x["live_pp"], x["beatmap_id"]))
        new_list = sorted(best_new_by_user[uid].values(), key=lambda x: (-x["new_pp"], x["beatmap_id"]))
        live_totals[uid] = round(sum(sc["live_pp"] * (0.95 ** i) for i, sc in enumerate(live_list)), 2)
        new_totals[uid] = round(sum(sc["new_pp"] * (0.95 ** i) for i, sc in enumerate(new_list)), 2)

        live_rank_by_map = {sc["beatmap_id"]: (i + 1, sc["live_pp"] * (0.95 ** i)) for i, sc in enumerate(live_list)}
        merged_list: list[dict[str, Any]] = []
        for i, sc in enumerate(new_list[:50]):
            lr, wl = live_rank_by_map.get(sc["beatmap_id"], (i + 1, 0.0))
            wn = sc["new_pp"] * (0.95 ** i)
            item = dict(sc)
            item.pop("acronyms", None)
            item["live_rank"] = lr
            item["new_rank"] = i + 1
            item["weighted_live_pp"] = round(wl, 2)
            item["weighted_new_pp"] = round(wn, 2)
            merged_list.append(item)
        player_scores[str(uid)] = merged_list

    old_order = sorted(users_meta.keys(), key=lambda u: (-live_totals[u], u))
    new_order = sorted(users_meta.keys(), key=lambda u: (-new_totals[u], u))
    old_rank_map = {u: i + 1 for i, u in enumerate(old_order)}

    players: list[dict[str, Any]] = []
    for new_rank, uid in enumerate(new_order, 1):
        old_rank = old_rank_map[uid]
        lpp = live_totals[uid]
        npp = new_totals[uid]
        diff = round(npp - lpp, 2)
        pct = round((diff / lpp) * 100.0, 2) if lpp > 0 else 0.0
        live_list = sorted(best_live_by_user[uid].values(), key=lambda x: -x["live_pp"])
        new_list = sorted(best_new_by_user[uid].values(), key=lambda x: -x["new_pp"])
        avg_acc = round(sum(sc["accuracy"] for sc in new_list) / len(new_list), 2) if new_list else 0.0
        players.append({
            "new_rank": new_rank,
            "old_rank": old_rank,
            "rank_diff": old_rank - new_rank,
            "user_id": uid,
            "username": users_meta[uid]["username"],
            "country": users_meta[uid]["country"],
            "avatar": avatar_url(site_host, uid),
            "in_leaderboard": True,
            "live_pp": lpp,
            "new_pp": npp,
            "pp_diff": diff,
            "pp_diff_pct": pct,
            "play_count": len(new_list),
            "accuracy": avg_acc,
            "top_play_live": live_list[0]["live_pp"] if live_list else 0.0,
            "top_play_new": new_list[0]["new_pp"] if new_list else 0.0,
        })

    # Top scores sorted by new_pp DESC (keep best play per user+beatmap or all plays? Keep all plays up to 100, like Huis!)
    top_scores_clean = []
    for sc in sorted(evaluated, key=lambda x: (-x["new_pp"], -x["live_pp"]))[:250]:
        item = dict(sc)
        item.pop("acronyms", None)
        top_scores_clean.append(item)

    # Unique beatmaps catalog for the interactive Pla-ra Score Calculator
    bms_seen: dict[int, dict[str, Any]] = {}
    for sc in evaluated:
        bid = sc["beatmap_id"]
        if bid not in bms_seen or (not sc["acronyms"] and bms_seen[bid].get("has_mods")):
            bms_seen[bid] = {
                "beatmap_id": bid,
                "beatmapset_id": sc["beatmapset_id"],
                "artist": sc["artist"],
                "title": sc["title"],
                "version": sc["version"],
                "osu_stars": sc["osu_stars"],
                "stars": sc["stars_live"],
                "objects": sc["objects"],
                "mods_sample": sc["mods"],
                "has_mods": bool(sc["acronyms"]),
            }
    beatmaps = sorted(
        [{k: v for k, v in b.items() if k != "has_mods"} for b in bms_seen.values()],
        key=lambda x: (-x["stars"], x["beatmap_id"]),
    )

    diffs = [p["pp_diff"] for p in players]
    biggest_gain = max(players, key=lambda p: p["pp_diff"]) if players else None
    biggest_loss = min(players, key=lambda p: p["pp_diff"]) if players else None

    return {
        "rework_id": rework["id"],
        "mode": slug,
        "mode_name": rs["name"],
        "group": "custom",
        "is_changed": is_changed,
        "dodging": rs["dodging"],
        "base_scale": rs["base_scale"],
        "summary": {
            "players_count": len(players),
            "scores_count": len(evaluated),
            "avg_pp_diff": round(sum(diffs) / len(diffs), 2) if diffs else 0.0,
            "median_pp_diff": round(statistics.median(diffs), 2) if diffs else 0.0,
            "biggest_gain": {
                "username": biggest_gain["username"],
                "pp_diff": biggest_gain["pp_diff"],
                "rank_diff": biggest_gain["rank_diff"],
            } if biggest_gain and biggest_gain["pp_diff"] != 0 else None,
            "biggest_loss": {
                "username": biggest_loss["username"],
                "pp_diff": biggest_loss["pp_diff"],
                "rank_diff": biggest_loss["rank_diff"],
            } if biggest_loss and biggest_loss["pp_diff"] != 0 else None,
            "max_live_pp": max((p["live_pp"] for p in players), default=0.0),
            "max_new_pp": max((p["new_pp"] for p in players), default=0.0),
            "max_play_live": max((s["live_pp"] for s in evaluated), default=0.0),
            "max_play_new": max((s["new_pp"] for s in evaluated), default=0.0),
        },
        "players": players,
        "top_scores": top_scores_clean,
        "player_scores": player_scores,
        "beatmaps": beatmaps,
    }


def query_historic_reworks(db: SqlRunner) -> list[dict[str, Any]]:
    rows = db.query("""
        SELECT Id, Library, FromVersion, ToVersion, Modes, State, Total, WebsiteTotal, Reason, StartedAt, FinishedAt
        FROM tomyum.pp_reworks
        WHERE State = 'done'
        ORDER BY Id DESC
        LIMIT 20;
    """)
    mode_names = {
        "0": "osu!", "1": "taiko", "2": "catch", "3": "mania",
        "4": "osu! RX", "5": "taiko RX", "6": "catch RX", "8": "osu! AP",
    }
    out = []
    for r in rows:
        modes_raw = [m.strip() for m in (r["Modes"] or "").split(",") if m.strip()]
        out.append({
            "id": parse_int(r["Id"]),
            "library": r["Library"] or "manual",
            "from_version": r["FromVersion"] or "",
            "to_version": r["ToVersion"] or "",
            "modes": [mode_names.get(m, m) for m in modes_raw],
            "scores_total": parse_int(r["Total"]),
            "website_total": parse_int(r["WebsiteTotal"]),
            "reason": r["Reason"] or "",
            "started_at": (r["StartedAt"] or "")[:19],
            "finished_at": (r["FinishedAt"] or "")[:19],
        })
    return out


def main() -> int:
    ap = argparse.ArgumentParser(description="Generate static JSON snapshots for Somtum.fun PP Reworks.")
    ap.add_argument("--db-cmd", required=True, help="Shell command reading SQL on stdin and printing TSV (read-only).")
    ap.add_argument("--plara-url", default=None, help="Optional Pla-ra v2 sidecar base URL (e.g. http://127.0.0.1:9100).")
    ap.add_argument("--sqrt-rate-url", default=None, help="Optional sidecar built with the √rate proposal, asked for dodging plays' stars.")
    ap.add_argument("--sqrt-rate-stars", default=None, help="JSON cache of √rate stars by score id (read; written back when --sqrt-rate-url is set).")
    ap.add_argument("--site-host", default="osu.somtum.fun", help="Host for score/profile URLs.")
    ap.add_argument("--inactive-days", type=int, default=180, help="Fallback inactivity cutoff in days (matches TOMYUM_RANKING_INACTIVE_DAYS).")
    ap.add_argument("--data-source", default="somtum.fun (read-only snapshot)", help="Human label for data origin.")
    ap.add_argument("--config", default=str(Path(__file__).parent / "reworks.json"), help="Path to reworks.json.")
    ap.add_argument("--out", default=str(Path(__file__).parent / "web"), help="Output web root (writes <out>/api/...).")
    ap.add_argument("--copy-web", action="store_true", help="Also copy static web assets from repo web/ into --out.")
    args = ap.parse_args()

    cfg = json.loads(Path(args.config).read_text(encoding="utf-8"))
    out_dir = Path(args.out)
    api_dir = out_dir / "api"
    db = SqlRunner(args.db_cmd)

    if args.copy_web:
        src_web = Path(__file__).parent / "web"
        out_dir.mkdir(parents=True, exist_ok=True)
        for item in src_web.iterdir():
            if item.name == "api":
                continue
            dst = out_dir / item.name
            if item.is_file():
                shutil.copy2(item, dst)
                os.chmod(dst, 0o644)

    # 1. Load enabled PP-ranked custom rulesets & scores
    sqrt_cache: dict[str, float] | None = None
    if args.sqrt_rate_stars:
        p = Path(args.sqrt_rate_stars)
        sqrt_cache = json.loads(p.read_text(encoding="utf-8")) if p.exists() else {}
    custom_rulesets, custom_scores = load_custom_rulesets_and_scores(
        db, args.site_host, args.plara_url, args.sqrt_rate_url, sqrt_cache)
    if args.sqrt_rate_url and args.sqrt_rate_stars and sqrt_cache is not None:
        write_json_atomic(Path(args.sqrt_rate_stars), dict(sorted(sqrt_cache.items(), key=lambda kv: int(kv[0]))))
    estimated = fill_missing_sqrt_stars(custom_scores)
    if estimated:
        print(f"  √rate stars estimated for {estimated} plays not in the cache.", file=sys.stderr)
    sqrt_rate_ratios: dict[str, float] = {}
    by_rate: dict[str, list[float]] = {}
    for slug in DODGING_SLUGS:
        for s in custom_scores.get(slug, []):
            if not s.get("stars_sqrt_estimated") and s.get("stars_sqrt") and s["stars_v1"] > 0 and abs(s["rate"] - 1.0) > 1e-9:
                by_rate.setdefault(f"{round(s['rate'], 2):.2f}", []).append(s["stars_sqrt"] / s["stars_v1"])
    for k, v in by_rate.items():
        v.sort()
        sqrt_rate_ratios[k] = round(v[len(v) // 2], 4)

    # 2. Build complete modes catalog
    modes_catalog: dict[str, dict[str, Any]] = {}
    for m in OFFICIAL_MODES:
        modes_catalog[m["key"]] = {"key": m["key"], "name": m["name"], "group": "official"}
    for m in RELAX_AP_MODES:
        modes_catalog[m["key"]] = {"key": m["key"], "name": m["name"], "group": "relax_ap"}
    for slug, rs in custom_rulesets.items():
        modes_catalog[slug] = {
            "key": slug,
            "name": rs["name"],
            "group": "custom",
            "dodging": rs["dodging"],
            "base_scale": rs["base_scale"],
        }

    # 3. Pre-build live data for Official + Relax/AP
    inactive_days = query_inactivity_days(db, args.inactive_days)
    print(f"Ranking inactivity cutoff: {inactive_days} days.", file=sys.stderr)
    live_mode_payloads: dict[str, dict[str, Any]] = {}
    for m in OFFICIAL_MODES:
        print(f"Querying official live mode: {m['key']}...", file=sys.stderr)
        live_mode_payloads[m["key"]] = build_official_live(db, args.site_host, m, inactive_days)
    for m in RELAX_AP_MODES:
        print(f"Querying relax/ap live mode: {m['key']}...", file=sys.stderr)
        live_mode_payloads[m["key"]] = build_relax_ap_live(db, args.site_host, m, inactive_days)

    # 4. Build per-rework, per-supported-mode payloads + compact score lookup index
    reworks_meta: list[dict[str, Any]] = []
    scores_index: dict[str, dict[str, Any]] = {}
    for rw in cfg["reworks"]:
        rw_id = rw["id"]
        # Filter supported_modes to those actually present & PP-enabled in our catalog
        supported = [mk for mk in rw["supported_modes"] if mk in modes_catalog]
        mode_counts: dict[str, dict[str, int]] = {}
        changed_set = set(rw.get("changed_modes") or [])

        for mk in supported:
            if mk in live_mode_payloads:
                payload = dict(live_mode_payloads[mk])
                payload["rework_id"] = rw_id
            else:
                rs = custom_rulesets[mk]
                payload = build_custom_rework_mode(rw, rs, custom_scores.get(mk, []), args.site_host)

            write_json_atomic(api_dir / "reworks" / rw_id / f"{mk}.json", payload)
            mode_counts[mk] = {
                "players": sum(1 for p in payload["players"] if p.get("in_leaderboard", True)),
                "players_all": payload["summary"]["players_count"],
                "scores": payload["summary"]["scores_count"],
                "changed": 1 if mk in changed_set else 0,
            }

            # Index top scores for instant "Recalculate an existing score" lookup by ID or link
            for sc in payload.get("top_scores") or []:
                sid_key = str(sc["score_id"])
                entry = scores_index.get(sid_key)
                if entry is None:
                    entry = {
                        "score_id": sc["score_id"],
                        "mode": mk,
                        "mode_name": payload["mode_name"],
                        "group": payload["group"],
                        "user_id": sc["user_id"],
                        "username": sc["username"],
                        "country": sc["country"],
                        "beatmap_id": sc["beatmap_id"],
                        "artist": sc["artist"],
                        "title": sc["title"],
                        "version": sc["version"],
                        "cover": sc["cover"],
                        "mods": sc["mods"],
                        "accuracy": sc["accuracy"],
                        "misses": sc["misses"],
                        "objects": sc["objects"],
                        "stars_live": sc["stars_live"],
                        "live_pp": sc["live_pp"],
                        "url": sc["url"],
                        "reworks": {},
                    }
                    scores_index[sid_key] = entry
                entry["reworks"][rw_id] = {"pp": sc["new_pp"], "stars": sc["stars_new"]}

        reworks_meta.append({
            "id": rw_id,
            "name": rw["name"],
            "short_name": rw["short_name"],
            "category": rw["category"],
            "status_label": rw["status_label"],
            "is_pinned": bool(rw.get("is_pinned")),
            "engine": rw["engine"],
            "version": rw["version"],
            "author": rw["author"],
            "repo_url": rw.get("repo_url"),
            "pr_url": rw.get("pr_url"),
            "pr_label": rw.get("pr_label"),
            "summary": rw["summary"],
            "banner": rw["banner"],
            "formula_summary": rw["formula_summary"],
            "changelog": rw.get("changelog") or [],
            "supported_modes": supported,
            "changed_modes": [mk for mk in (rw.get("changed_modes") or []) if mk in supported],
            "default_mode": rw.get("default_mode") if rw.get("default_mode") in supported else (supported[0] if supported else None),
            "mode_counts": mode_counts,
            "calc": rw.get("calc") or {},
        })

    # 5. Query historic server reworks
    historic = query_historic_reworks(db)

    meta = {
        "generated_at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "site_host": args.site_host,
        "data_source": args.data_source,
        "inactive_days": inactive_days,
        "repository": cfg.get("repository"),
        "plara_repository": cfg.get("plara_repository"),
        "modes": modes_catalog,
        "reworks": reworks_meta,
        "historic": historic,
        "sqrt_rate_ratios": sqrt_rate_ratios,
    }
    write_json_atomic(api_dir / "scores_index.json", scores_index)
    write_json_atomic(api_dir / "meta.json", meta)
    print(f"Done! Wrote meta.json, {len(scores_index)} indexed scores, and {sum(len(r['supported_modes']) for r in reworks_meta)} rework/mode datasets to {api_dir}.", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
