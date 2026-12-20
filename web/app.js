/* Somtum.fun PP Reworks — Material 3 Expressive Interactive Frontend
   Loads static /api/meta.json and /api/reworks/<rework>/<mode>.json on demand. */
"use strict";

(function () {
  var PLARA_MOD_MULTS = {
    sentakki: { HD: 1.05 },
    tau: { EZ: 0.5, LN: 0.8, LT: 0.8, FO: 1.05, FI: 1.05, FL: 1.1 },
    rush: { FL: 1.1 },
    hishigata: { HD: 1.05, TW: 0.8 },
    soyokaze: { EZ: 0.5, HD: 1.05 },
    osufps: { HD: 1.05, TC: 1.05, BL: 1.1, SO: 0.95 },
    fpsosu: { HD: 1.05, TC: 1.05, BL: 1.1, SO: 0.95 },
    swing: { EZ: 0.5 },
    bosu: { EZ: 0.5, HD: 1.05 },
    touhosu: { EZ: 0.5, HD: 1.05 },
    keybosu: { EZ: 0.5, HD: 1.05 },
    osuspace: {},
  };
  var DODGING = { bosu: true, touhosu: true };

  var state = {
    meta: null,
    category: "confirmed",
    reworkId: "plara-v2",
    mode: "touhosu",
    view: "players",
    cache: {},
    currentData: null,
    playerSearch: "",
    playerCountry: "",
    playerSort: "new_pp",
    hideOffLeaderboard: true,
    scoreSearch: "",
    scoreModFilter: "",
    scoreSort: "new_pp",
    calcMods: { NF: true, HD: true, EZ: false, FL: false },
    modalUserId: null,
    lastWinWidth: window.innerWidth,
  };

  var charts = {};
  var resizeObservers = {};

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }
  function escHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }
  function fmtPp(v, decimals) {
    if (typeof v !== "number" || !isFinite(v)) return "—";
    var d = decimals === undefined ? (Math.abs(v) >= 1000 ? 0 : 1) : decimals;
    return v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  }
  function fmtSignedPp(v) {
    if (typeof v !== "number" || !isFinite(v)) return "—";
    if (Math.abs(v) < 0.05) return "0";
    var sign = v > 0 ? "+" : "−";
    return sign + fmtPp(Math.abs(v), Math.abs(v) >= 100 ? 0 : 1);
  }
  function fmtInt(v) {
    return typeof v === "number" && isFinite(v) ? Math.round(v).toLocaleString("en-US") : "—";
  }
  function cssVar(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  }
  function themeColors() {
    return {
      text: cssVar("--md-on-surface"),
      muted: cssVar("--md-on-surface-variant"),
      outline: cssVar("--md-outline-variant"),
      grid: cssVar("--c-grid"),
      tooltipBg: cssVar("--c-tooltip-bg"),
      pink: cssVar("--c-pink"),
      sky: cssVar("--c-sky"),
      lime: cssVar("--c-lime"),
      amber: cssVar("--c-amber"),
      violet: cssVar("--c-violet"),
      coral: cssVar("--c-coral"),
    };
  }

  function wireCrossLinks() {
    var host = location.hostname || "";
    var isDev = host.indexOf("blueskychan.dev") !== -1;
    var hubUrl = isDev ? "https://hub.blueskychan.dev" : "https://hub.somtum.fun";
    var osuUrl = isDev ? "https://osu.blueskychan.dev" : "https://osu.somtum.fun";
    var statsUrl = isDev ? "https://stats.blueskychan.dev" : "https://stats.somtum.fun";
    var statusUrl = "https://status.somtum.fun";
    ["pill-hub", "foot-hub"].forEach(function (id) {
      var a = $(id);
      if (a) a.href = hubUrl;
    });
    ["nav-home", "pill-osu", "foot-osu"].forEach(function (id) {
      var a = $(id);
      if (a) a.href = osuUrl;
    });
    if ($("foot-osu")) $("foot-osu").textContent = isDev ? "osu.blueskychan.dev" : "osu.somtum.fun";
    ["pill-stats", "foot-stats"].forEach(function (id) {
      var a = $(id);
      if (a) a.href = statsUrl;
    });
    ["pill-status", "foot-status"].forEach(function (id) {
      var a = $(id);
      if (a) a.href = statusUrl;
    });
  }

  function initTheme() {
    var saved = null;
    try {
      saved = localStorage.getItem("somtum-rework-theme") || localStorage.getItem("somtum-stats-theme");
    } catch (e) { /* ignore */ }
    var theme = saved || (window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark");
    applyTheme(theme, false);
    $("theme-toggle").addEventListener("click", function () {
      var cur = document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark";
      applyTheme(cur === "dark" ? "light" : "dark", true);
    });
  }

  function applyTheme(theme, rerender) {
    document.documentElement.setAttribute("data-theme", theme);
    try { localStorage.setItem("somtum-rework-theme", theme); } catch (e) { /* ignore */ }
    $("theme-icon-sun").hidden = theme !== "dark";
    $("theme-icon-moon").hidden = theme === "dark";
    if (rerender) {
      if (state.view === "charts" && state.currentData) renderCharts(state.currentData);
      if (state.modalUserId && state.currentData) renderPlayerChart(state.modalUserId);
    }
  }

  function getRework(id) {
    if (!state.meta) return null;
    return state.meta.reworks.find(function (r) { return r.id === id; }) || state.meta.reworks[0];
  }

  function parseHash() {
    var h = (location.hash || "").replace(/^#\/?/, "");
    if (!h) return;
    var parts = h.split("/").filter(Boolean);
    if (!parts.length) return;
    if (parts[0] === "player" && parts[1]) {
      if (parts[2]) state.reworkId = parts[2];
      if (parts[3]) state.mode = parts[3];
      state.modalUserId = parseInt(parts[1], 10) || null;
      state.view = "players";
      return;
    }
    if (["players", "scores", "charts", "calculator", "info"].indexOf(parts[0]) !== -1) {
      state.view = parts[0];
      if (parts[1]) state.reworkId = parts[1];
      if (parts[2]) state.mode = parts[2];
    }
  }

  function syncHash() {
    var target = state.modalUserId
      ? "#/player/" + state.modalUserId + "/" + state.reworkId + "/" + state.mode
      : "#/" + state.view + "/" + state.reworkId + "/" + state.mode;
    if (location.hash !== target) {
      try { history.replaceState(null, "", target); } catch (e) { location.hash = target; }
    }
  }

  function initChart(containerId) {
    var dom = $(containerId);
    if (!dom || typeof echarts === "undefined") return null;
    if (charts[containerId]) {
      charts[containerId].dispose();
    }
    var inst = echarts.init(dom, null, { renderer: "canvas" });
    charts[containerId] = inst;
    if (typeof ResizeObserver !== "undefined") {
      if (resizeObservers[containerId]) resizeObservers[containerId].disconnect();
      var ro = new ResizeObserver(function () {
        if (charts[containerId]) charts[containerId].resize();
      });
      ro.observe(dom);
      resizeObservers[containerId] = ro;
    }
    return inst;
  }

  function renderCategoryTabs() {
    var btns = $("cat-tabs").querySelectorAll(".seg-btn");
    btns.forEach(function (b) {
      var active = b.getAttribute("data-cat") === state.category;
      b.classList.toggle("is-selected", active);
      b.setAttribute("aria-selected", active ? "true" : "false");
      var ic = b.querySelector(".msr");
      if (ic) ic.setAttribute("data-fill", active ? "1" : "0");
    });
  }

  function renderReworkPicker() {
    var wrap = $("rework-picker");
    wrap.innerHTML = "";
    var list = state.meta.reworks.filter(function (r) { return r.category === state.category; });
    list.forEach(function (rw) {
      var btn = el("button", "rework-option m3-press" + (rw.id === state.reworkId ? " is-selected" : ""));
      btn.type = "button";
      var head = el("div", "rw-opt-head");
      var pillCls = rw.category === "live" ? "pill-live" : rw.category === "confirmed" ? "pill-confirmed" : "pill-community";
      head.appendChild(el("span", "status-pill " + pillCls, rw.status_label));
      head.appendChild(el("span", "muted num", rw.supported_modes.length + (rw.supported_modes.length === 1 ? " mode" : " modes")));
      btn.appendChild(head);
      btn.appendChild(el("div", "rw-opt-title", rw.name));
      var meta = el("div", "rw-opt-meta");
      meta.appendChild(el("span", "", rw.engine));
      meta.appendChild(el("span", "", "·"));
      meta.appendChild(el("span", "", rw.author));
      btn.appendChild(meta);
      btn.addEventListener("click", function () {
        selectRework(rw.id, null);
      });
      wrap.appendChild(btn);
    });
  }

  function renderReworkHeader(rw) {
    var shape = $("rework-shape");
    shape.className = "m3-shape-badge " + (rw.category === "live" ? "is-live" : rw.category === "community" ? "is-community" : "");
    $("rework-shape-icon").textContent = rw.category === "live" ? "sensors" : rw.category === "confirmed" ? "verified" : "fork_right";
    $("rework-status-kicker").textContent = rw.status_label;
    $("rework-status-name").textContent = rw.short_name;
    $("rework-status-meta").textContent = rw.engine + " · " + rw.supported_modes.length + " supported " + (rw.supported_modes.length === 1 ? "mode" : "modes");

    var pill = $("banner-pill");
    pill.textContent = rw.status_label;
    pill.className = "status-pill " + (rw.category === "live" ? "pill-live" : rw.category === "confirmed" ? "pill-confirmed" : "pill-community");
    $("banner-name").textContent = rw.name;
    $("banner-desc").textContent = rw.banner || rw.summary;
    $("banner-formula").textContent = rw.formula_summary || "";
    $("banner-formula").hidden = !rw.formula_summary;

    var prLink = $("banner-pr-link");
    if (rw.pr_url) {
      prLink.href = rw.pr_url;
      $("banner-pr-text").textContent = rw.pr_label || "View on GitHub";
      prLink.hidden = false;
    } else {
      prLink.hidden = true;
    }
  }

  function renderSupportedModes(rw) {
    var wrap = $("modes-groups");
    wrap.innerHTML = "";
    var supported = rw.supported_modes || [];
    var changedSet = {};
    (rw.changed_modes || []).forEach(function (m) { changedSet[m] = true; });

    $("modes-hint").textContent = "Showing only the " + supported.length + " supported " +
      (supported.length === 1 ? "gamemode" : "gamemodes") + " for " + rw.short_name;

    var groupOrder = [
      { key: "official", label: "Official" },
      { key: "relax_ap", label: "Relax / AP" },
      { key: "custom", label: "Custom (Pla-ra)" },
    ];

    var byGroup = { official: [], relax_ap: [], custom: [] };
    supported.forEach(function (mk) {
      var m = state.meta.modes[mk];
      if (!m) return;
      (byGroup[m.group] || byGroup.custom).push(m);
    });

    var activeGroupCount = groupOrder.filter(function (g) { return byGroup[g.key].length > 0; }).length;

    groupOrder.forEach(function (g) {
      var list = byGroup[g.key];
      if (!list.length) return;
      var row = el("div", "mode-group-row");
      if (activeGroupCount > 1) {
        row.appendChild(el("span", "mode-group-label", g.label));
      }
      var chipRow = el("div", "mode-chip-row");
      list.forEach(function (m) {
        var cnt = (rw.mode_counts && rw.mode_counts[m.key]) || { players: 0, scores: 0 };
        var isSel = m.key === state.mode;
        var cls = "filter-chip m3-press" + (isSel ? " is-selected" : "") + (cnt.players === 0 ? " is-empty" : "");
        var btn = el("button", cls);
        btn.type = "button";
        btn.setAttribute("aria-pressed", isSel ? "true" : "false");
        if (changedSet[m.key]) {
          var dot = el("span", "chip-changed-dot");
          dot.title = "PP formula modified in this rework";
          btn.appendChild(dot);
        }
        btn.appendChild(el("span", "", m.name));
        btn.appendChild(el("span", "chip-count", "(" + cnt.players + ")"));
        btn.addEventListener("click", function () {
          selectMode(m.key);
        });
        chipRow.appendChild(btn);
      });
      row.appendChild(chipRow);
      wrap.appendChild(row);
    });
  }

  function renderViewTabs() {
    var btns = $("view-tabs").querySelectorAll(".view-tab");
    btns.forEach(function (b) {
      var active = b.getAttribute("data-view") === state.view;
      b.classList.toggle("is-active", active);
      b.setAttribute("aria-selected", active ? "true" : "false");
      var ic = b.querySelector(".msr");
      if (ic) ic.setAttribute("data-fill", active ? "1" : "0");
    });
    $("view-players").hidden = state.view !== "players";
    $("view-scores").hidden = state.view !== "scores";
    $("view-charts").hidden = state.view !== "charts";
    $("view-calculator").hidden = state.view !== "calculator";
    $("view-info").hidden = state.view !== "info";
    $("mode-kpi-grid").hidden = state.view === "calculator" || state.view === "info";
  }

  function selectCategory(cat) {
    state.category = cat;
    var matching = state.meta.reworks.filter(function (r) { return r.category === cat; });
    if (matching.length && !matching.some(function (r) { return r.id === state.reworkId; })) {
      selectRework(matching[0].id, null);
    } else {
      renderCategoryTabs();
      renderReworkPicker();
    }
  }

  function selectRework(reworkId, preferredMode) {
    var rw = getRework(reworkId);
    if (!rw) return;
    state.reworkId = rw.id;
    state.category = rw.category;
    var nextMode = preferredMode || state.mode;
    if (rw.supported_modes.indexOf(nextMode) === -1) {
      nextMode = rw.default_mode || rw.supported_modes[0];
    }
    state.mode = nextMode;
    renderCategoryTabs();
    renderReworkPicker();
    renderReworkHeader(rw);
    renderSupportedModes(rw);
    renderInfoTab(rw);
    loadModeData(rw.id, state.mode);
    syncHash();
  }

  function selectMode(modeKey) {
    var rw = getRework(state.reworkId);
    if (!rw || rw.supported_modes.indexOf(modeKey) === -1) return;
    state.mode = modeKey;
    renderSupportedModes(rw);
    loadModeData(rw.id, modeKey);
    syncHash();
  }

  function loadModeData(reworkId, modeKey) {
    var key = reworkId + "/" + modeKey;
    if (state.cache[key]) {
      applyModeData(state.cache[key]);
      return;
    }
    $("players-tbody").innerHTML = '<tr><td colspan="9" class="empty-cell">Loading ' + escHtml(modeKey) + ' rankings…</td></tr>';
    fetch("/api/reworks/" + encodeURIComponent(reworkId) + "/" + encodeURIComponent(modeKey) + ".json")
      .then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      })
      .then(function (data) {
        state.cache[key] = data;
        if (state.reworkId === reworkId && state.mode === modeKey) {
          applyModeData(data);
        }
      })
      .catch(function (err) {
        $("players-tbody").innerHTML = '<tr><td colspan="9" class="empty-cell">Failed to load data: ' + escHtml(err.message) + "</td></tr>";
      });
  }

  function getVisiblePlayers(data) {
    var raw = (data && data.players) || [];
    var filtered = state.hideOffLeaderboard
      ? raw.filter(function (p) { return p.in_leaderboard !== false; })
      : raw.slice();

    // Recompute old/new ranks within the visible set so #1 matches the live leaderboard when filtered.
    var byOld = filtered.slice().sort(function (a, b) {
      return (b.live_pp - a.live_pp) || (a.user_id - b.user_id);
    });
    var oldMap = {};
    byOld.forEach(function (p, i) { oldMap[p.user_id] = i + 1; });

    var byNew = filtered.slice().sort(function (a, b) {
      return (b.new_pp - a.new_pp) || (a.user_id - b.user_id);
    });
    return byNew.map(function (p, i) {
      var nr = i + 1;
      var or = oldMap[p.user_id] || nr;
      return Object.assign({}, p, {
        new_rank: nr,
        old_rank: or,
        rank_diff: or - nr,
      });
    });
  }

  function updateHideToggleLabel(data) {
    var raw = (data && data.players) || [];
    var offCount = raw.filter(function (p) { return p.in_leaderboard === false; }).length;
    var lbl = $("hide-unlisted-label");
    var icon = $("hide-unlisted-icon");
    var txt = $("hide-unlisted-text");
    if (!lbl || !icon || !txt) return;
    lbl.classList.toggle("is-checked", state.hideOffLeaderboard);
    icon.textContent = state.hideOffLeaderboard ? "check_box" : "check_box_outline_blank";
    icon.setAttribute("data-fill", state.hideOffLeaderboard ? "1" : "0");
    txt.textContent = offCount > 0
      ? ("Hide off-leaderboard (" + offCount + ")")
      : "Hide off-leaderboard";
  }

  function applyModeData(data) {
    state.currentData = data;
    updateHideToggleLabel(data);
    var visPlayers = getVisiblePlayers(data);
    renderKpis(data, visPlayers);
    populateCountryFilter(visPlayers);
    renderPlayersTable(data, visPlayers);
    renderTopScores(data);
    populateCalcPresets(data);
    if (state.view === "charts") renderCharts(data, visPlayers);
    if (state.modalUserId) openPlayerModal(state.modalUserId, false);
  }

  function renderKpis(data, visPlayers) {
    var players = visPlayers || getVisiblePlayers(data);
    var s = data.summary || {};
    var isLive = data.rework_id === "live";
    var topLive = players.length ? Math.max.apply(null, players.map(function (p) { return p.live_pp; })) : 0;
    var topNew = players.length ? Math.max.apply(null, players.map(function (p) { return p.new_pp; })) : 0;
    var visScores = (data.top_scores || []).filter(function (sc) {
      return !state.hideOffLeaderboard || sc.in_leaderboard !== false;
    });
    var topPlayLive = visScores.length ? Math.max.apply(null, visScores.map(function (sc) { return sc.live_pp; })) : (s.max_play_live || 0);
    var topPlayNew = visScores.length ? Math.max.apply(null, visScores.map(function (sc) { return sc.new_pp; })) : (s.max_play_new || 0);
    var diffs = players.map(function (p) { return p.pp_diff; });
    var avgDiff = diffs.length ? diffs.reduce(function (a, b) { return a + b; }, 0) / diffs.length : 0;
    var sortedDiffs = diffs.slice().sort(function (a, b) { return a - b; });
    var medDiff = sortedDiffs.length ? sortedDiffs[Math.floor(sortedDiffs.length / 2)] : 0;

    $("k-players").textContent = fmtInt(players.length);
    $("k-scores").textContent = fmtInt(s.scores_count || 0) + " ranked plays";
    $("k-top-player").textContent = fmtPp(topNew, 0) + " pp";
    $("k-top-player-sub").textContent = isLive ? "Current #1 total" : ("Live #1: " + fmtPp(topLive, 0) + " pp");
    $("k-top-play").textContent = fmtPp(topPlayNew, 0) + " pp";
    $("k-top-play-sub").textContent = isLive ? "Current highest play" : ("Live top: " + fmtPp(topPlayLive, 0) + " pp");
    if (isLive || !data.is_changed) {
      $("k-avg-diff").textContent = "0 pp";
      $("k-med-diff").textContent = isLive ? "Live baseline" : "Unchanged in this rework";
    } else {
      $("k-avg-diff").textContent = fmtSignedPp(avgDiff) + " pp";
      $("k-med-diff").textContent = "Median: " + fmtSignedPp(medDiff) + " pp";
    }
  }

  function populateCountryFilter(players) {
    var sel = $("player-country");
    var prev = state.playerCountry;
    var counts = {};
    players.forEach(function (p) {
      var c = p.country || "XX";
      counts[c] = (counts[c] || 0) + 1;
    });
    sel.innerHTML = "";
    sel.appendChild(el("option", "", "All countries")).value = "";
    Object.keys(counts).sort().forEach(function (c) {
      var opt = el("option", "", c + " (" + counts[c] + ")");
      opt.value = c;
      sel.appendChild(opt);
    });
    if (counts[prev]) {
      sel.value = prev;
    } else {
      state.playerCountry = "";
      sel.value = "";
    }
  }

  function makeDiffPill(diff, pct) {
    var cls = diff > 0.05 ? "delta-gain" : diff < -0.05 ? "delta-loss" : "delta-flat";
    var text = fmtSignedPp(diff) + " pp";
    if (Math.abs(diff) >= 0.05 && typeof pct === "number" && isFinite(pct)) {
      text += " (" + (pct > 0 ? "+" : "") + pct.toFixed(1) + "%)";
    }
    return el("span", "delta-pill " + cls, text);
  }

  function makeRankDelta(diff) {
    if (diff > 0) return el("span", "rank-up", "▲ +" + diff);
    if (diff < 0) return el("span", "rank-down", "▼ " + diff);
    return el("span", "rank-same", "—");
  }

  function renderPlayersTable(data, visPlayers) {
    var tbody = $("players-tbody");
    tbody.innerHTML = "";
    var rw = getRework(state.reworkId);
    $("players-sub").textContent = data.mode_name + " · " + (rw ? rw.short_name : "") + " · Click any player for score breakdown";

    var list = (visPlayers || getVisiblePlayers(data)).slice();
    var q = state.playerSearch.trim().toLowerCase();
    if (q) {
      list = list.filter(function (p) { return p.username.toLowerCase().indexOf(q) !== -1; });
    }
    if (state.playerCountry) {
      list = list.filter(function (p) { return p.country === state.playerCountry; });
    }

    if (state.playerSort === "live_pp") list.sort(function (a, b) { return b.live_pp - a.live_pp; });
    else if (state.playerSort === "pp_gain") list.sort(function (a, b) { return b.pp_diff - a.pp_diff; });
    else if (state.playerSort === "pp_loss") list.sort(function (a, b) { return a.pp_diff - b.pp_diff; });
    else if (state.playerSort === "rank_gain") list.sort(function (a, b) { return b.rank_diff - a.rank_diff; });
    else list.sort(function (a, b) { return a.new_rank - b.new_rank; });

    if (!list.length) {
      var trEmpty = el("tr");
      var tdEmpty = el("td", "empty-cell", (data.players || []).length ? "No matching players." : "No ranked PP passes recorded in " + data.mode_name + " yet.");
      tdEmpty.colSpan = 9;
      trEmpty.appendChild(tdEmpty);
      tbody.appendChild(trEmpty);
      return;
    }

    list.forEach(function (p) {
      var tr = el("tr", "is-clickable");
      tr.appendChild(el("td", "col-rank", "#" + p.new_rank));
      var tdDelta = el("td", "col-delta");
      tdDelta.appendChild(makeRankDelta(p.rank_diff));
      tr.appendChild(tdDelta);

      var tdPlayer = el("td");
      var pCell = el("div", "player-cell");
      var img = el("img", "avatar-sm");
      img.src = p.avatar;
      img.alt = "";
      img.loading = "lazy";
      pCell.appendChild(img);
      pCell.appendChild(el("span", "country-tag", p.country || "XX"));
      pCell.appendChild(el("span", "player-name", p.username));
      if (p.in_leaderboard === false) {
        var tag = el("span", "inactive-tag", "Inactive");
        tag.title = "Not currently listed on the live leaderboard";
        pCell.appendChild(tag);
      }
      tdPlayer.appendChild(pCell);
      tr.appendChild(tdPlayer);

      tr.appendChild(el("td", "col-num hide-sm pp-muted", "#" + p.old_rank));
      tr.appendChild(el("td", "col-num pp-muted", fmtPp(p.live_pp) + " pp"));
      tr.appendChild(el("td", "col-num pp-strong", fmtPp(p.new_pp) + " pp"));

      var tdDiff = el("td", "col-num");
      tdDiff.appendChild(makeDiffPill(p.pp_diff, p.pp_diff_pct));
      tr.appendChild(tdDiff);

      tr.appendChild(el("td", "col-num hide-md pp-muted", fmtInt(p.play_count)));

      var topText = p.top_play_new > 0
        ? (Math.abs(p.top_play_new - p.top_play_live) >= 0.5
          ? fmtPp(p.top_play_live, 0) + " → " + fmtPp(p.top_play_new, 0) + " pp"
          : fmtPp(p.top_play_new, 0) + " pp")
        : "—";
      tr.appendChild(el("td", "col-num hide-md pp-muted", topText));

      tr.addEventListener("click", function () {
        openPlayerModal(p.user_id, true);
      });
      tbody.appendChild(tr);
    });
  }

  function makeModChips(mods) {
    var wrap = el("span", "mod-chips");
    if (!mods || !mods.length) {
      wrap.appendChild(el("span", "mod-chip", "NM"));
      return wrap;
    }
    mods.forEach(function (m) {
      var up = String(m).toUpperCase();
      var cls = "mod-chip";
      if (up.indexOf("NF") === 0) cls += " mod-nf";
      else if (up.indexOf("DT") === 0 || up.indexOf("NC") === 0) cls += " mod-dt";
      else if (up.indexOf("HD") === 0) cls += " mod-hd";
      else if (up.indexOf("SD") === 0 || up.indexOf("PF") === 0) cls += " mod-sd";
      wrap.appendChild(el("span", cls, m));
    });
    return wrap;
  }

  function renderTopScores(data) {
    var wrap = $("scores-list");
    wrap.innerHTML = "";
    $("scores-sub").textContent = "Top ranked plays in " + data.mode_name + " (" + (data.top_scores || []).length + " loaded)";

    var list = (data.top_scores || []).slice();
    if (state.hideOffLeaderboard) {
      list = list.filter(function (s) { return s.in_leaderboard !== false; });
    }
    var q = state.scoreSearch.trim().toLowerCase();
    if (q) {
      list = list.filter(function (s) {
        return (s.title + " " + s.artist + " " + s.version + " " + s.username).toLowerCase().indexOf(q) !== -1;
      });
    }
    if (state.scoreModFilter === "nf") {
      list = list.filter(function (s) { return (s.mods || []).some(function (m) { return m === "NF"; }); });
    } else if (state.scoreModFilter === "no_nf") {
      list = list.filter(function (s) { return !(s.mods || []).some(function (m) { return m === "NF"; }); });
    } else if (state.scoreModFilter === "dt") {
      list = list.filter(function (s) { return (s.mods || []).some(function (m) { return m.indexOf("DT") === 0 || m.indexOf("NC") === 0; }); });
    }

    if (state.scoreSort === "live_pp") list.sort(function (a, b) { return b.live_pp - a.live_pp; });
    else if (state.scoreSort === "pp_loss") list.sort(function (a, b) { return a.pp_diff - b.pp_diff; });
    else if (state.scoreSort === "pp_gain") list.sort(function (a, b) { return b.pp_diff - a.pp_diff; });
    else list.sort(function (a, b) { return b.new_pp - a.new_pp; });

    if (!list.length) {
      wrap.appendChild(el("p", "empty-cell", "No matching plays found."));
      return;
    }

    list.forEach(function (s, idx) {
      var row = el("div", "score-row");
      row.appendChild(el("div", "score-rank", "#" + (idx + 1)));

      var cov = el("img", "score-cover");
      cov.src = s.cover || "/favicon-32x32.png";
      cov.alt = "";
      cov.loading = "lazy";
      row.appendChild(cov);

      var main = el("div", "score-main");
      var titleLink = el("a", "score-title", s.artist + " - " + s.title + " [" + s.version + "]");
      titleLink.href = s.url;
      titleLink.target = "_blank";
      titleLink.rel = "noopener";
      main.appendChild(titleLink);

      var meta = el("div", "score-meta");
      var pBtn = el("button", "score-player-btn", s.username);
      pBtn.type = "button";
      pBtn.addEventListener("click", function () { openPlayerModal(s.user_id, true); });
      meta.appendChild(pBtn);
      meta.appendChild(el("span", "", s.accuracy.toFixed(2) + "%"));
      meta.appendChild(el("span", "", s.misses === 0 ? "0 miss" : (s.misses + (data.dodging ? " hits" : " miss"))));
      if (s.stars_new > 0) {
        var stText = Math.abs(s.stars_new - s.stars_live) >= 0.01
          ? s.stars_live.toFixed(2) + "★ → " + s.stars_new.toFixed(2) + "★"
          : s.stars_new.toFixed(2) + "★";
        meta.appendChild(el("span", "", stText));
      }
      meta.appendChild(makeModChips(s.mods));
      main.appendChild(meta);
      row.appendChild(main);

      var ppCol = el("div", "score-pp-col");
      ppCol.appendChild(el("div", "score-pp-main", fmtPp(s.new_pp) + " pp"));
      if (Math.abs(s.pp_diff) >= 0.05) {
        ppCol.appendChild(el("div", "score-pp-sub", "Live " + fmtPp(s.live_pp) + " pp"));
      }
      ppCol.appendChild(makeDiffPill(s.pp_diff, s.pp_diff_pct));
      row.appendChild(ppCol);

      wrap.appendChild(row);
    });
  }

  function renderCharts(data, visPlayers) {
    if (typeof echarts === "undefined") return;
    var c = themeColors();
    var players = visPlayers || getVisiblePlayers(data);

    // 1. Live vs Rework Scatter
    var scatter = initChart("chart-scatter");
    if (scatter) {
      var maxVal = Math.max(100, Math.max.apply(null, players.map(function (p) { return Math.max(p.live_pp, p.new_pp); }).concat([0]))) * 1.08;
      scatter.setOption({
        backgroundColor: "transparent",
        tooltip: {
          trigger: "item",
          backgroundColor: c.tooltipBg,
          borderColor: c.outline,
          textStyle: { color: c.text },
          formatter: function (params) {
            var p = params.data && params.data.raw;
            if (!p) return "";
            return "<strong>" + escHtml(p.username) + "</strong> (#" + p.old_rank + " → #" + p.new_rank + ")<br>" +
              "Live: <strong>" + escHtml(fmtPp(p.live_pp)) + " pp</strong><br>" +
              "New: <strong>" + escHtml(fmtPp(p.new_pp)) + " pp</strong><br>" +
              "Diff: <strong>" + escHtml(fmtSignedPp(p.pp_diff)) + " pp (" + p.pp_diff_pct.toFixed(1) + "%)</strong>";
          },
        },
        grid: { left: 58, right: 20, top: 20, bottom: 44 },
        xAxis: {
          type: "value",
          name: "Live PP",
          nameLocation: "middle",
          nameGap: 28,
          min: 0,
          max: Math.ceil(maxVal),
          axisLabel: { color: c.muted },
          nameTextStyle: { color: c.muted },
          splitLine: { lineStyle: { color: c.grid } },
        },
        yAxis: {
          type: "value",
          name: "Rework PP",
          min: 0,
          max: Math.ceil(maxVal),
          axisLabel: { color: c.muted },
          nameTextStyle: { color: c.muted },
          splitLine: { lineStyle: { color: c.grid } },
        },
        series: [
          {
            type: "line",
            data: [[0, 0], [Math.ceil(maxVal), Math.ceil(maxVal)]],
            showSymbol: false,
            silent: true,
            lineStyle: { type: "dashed", color: c.outline, width: 1.5 },
          },
          {
            type: "scatter",
            symbolSize: 11,
            data: players.slice(0, 60).map(function (p) {
              return {
                value: [p.live_pp, p.new_pp],
                raw: p,
                itemStyle: { color: p.pp_diff > 0.05 ? c.lime : p.pp_diff < -0.05 ? c.pink : c.sky },
              };
            }),
          },
        ],
      });
    }

    // 2. Top Players Live vs Rework Bars
    var bars = initChart("chart-bars");
    if (bars) {
      var top = players.slice(0, 12);
      bars.setOption({
        backgroundColor: "transparent",
        tooltip: {
          trigger: "axis",
          axisPointer: { type: "shadow" },
          backgroundColor: c.tooltipBg,
          borderColor: c.outline,
          textStyle: { color: c.text },
          formatter: function (items) {
            if (!items || !items.length) return "";
            var head = "<strong>" + escHtml(items[0].name) + "</strong><br>";
            return head + items.map(function (it) {
              return escHtml(it.seriesName) + ": <strong>" + escHtml(fmtPp(it.value)) + " pp</strong>";
            }).join("<br>");
          },
        },
        legend: { top: 0, textStyle: { color: c.muted } },
        grid: { left: 60, right: 16, top: 36, bottom: 56 },
        xAxis: {
          type: "category",
          data: top.map(function (p) { return p.username; }),
          axisLabel: { color: c.muted, interval: 0, rotate: top.length > 6 ? 28 : 0 },
        },
        yAxis: {
          type: "value",
          axisLabel: { color: c.muted },
          splitLine: { lineStyle: { color: c.grid } },
        },
        series: [
          { name: "Live PP", type: "bar", data: top.map(function (p) { return p.live_pp; }), itemStyle: { color: c.sky, borderRadius: [6, 6, 0, 0] } },
          { name: "Rework PP", type: "bar", data: top.map(function (p) { return p.new_pp; }), itemStyle: { color: c.pink, borderRadius: [6, 6, 0, 0] } },
        ],
      });
    }

    // 3. Dodging Hit Penalty Curve (shown on dodging modes / custom reworks)
    var curveCard = $("card-curve");
    var showCurve = data.group === "custom";
    curveCard.hidden = !showCurve;
    if (showCurve) {
      var curve = initChart("chart-curve");
      if (curve) {
        var xs = [];
        var v1 = [], v2 = [], pr5 = [];
        for (var h = 0; h <= 100; h += 2) {
          xs.push(h);
          v1.push(Number((Math.pow(1 - h / 27769, 4) * 100).toFixed(2)));
          v2.push(Number((Math.pow(0.97, h) * 100).toFixed(2)));
          pr5.push(Number((Math.pow(0.95, h) * 100).toFixed(2)));
        }
        curve.setOption({
          backgroundColor: "transparent",
          tooltip: {
            trigger: "axis",
            backgroundColor: c.tooltipBg,
            borderColor: c.outline,
            textStyle: { color: c.text },
            formatter: function (items) {
              if (!items || !items.length) return "";
              return "<strong>" + escHtml(items[0].axisValue) + " hits taken</strong><br>" + items.map(function (it) {
                return escHtml(it.seriesName) + ": <strong>" + escHtml(it.value) + "% pp kept</strong>";
              }).join("<br>");
            },
          },
          legend: { top: 0, textStyle: { color: c.muted } },
          grid: { left: 56, right: 20, top: 38, bottom: 42 },
          xAxis: {
            type: "category",
            name: "Hits taken (misses)",
            nameLocation: "middle",
            nameGap: 26,
            data: xs,
            axisLabel: { color: c.muted },
            nameTextStyle: { color: c.muted },
          },
          yAxis: {
            type: "value",
            min: 0,
            max: 100,
            axisLabel: { color: c.muted, formatter: "{value}%" },
            splitLine: { lineStyle: { color: c.grid } },
          },
          series: [
            { name: "Live v1 (27k bullets)", type: "line", smooth: true, showSymbol: false, data: v1, lineStyle: { color: c.coral, width: 2.5 } },
            { name: "Confirmed v2 (3%/hit)", type: "line", smooth: true, showSymbol: false, data: v2, lineStyle: { color: c.pink, width: 3 } },
            { name: "Community PR (5%/hit)", type: "line", smooth: true, showSymbol: false, data: pr5, lineStyle: { color: c.lime, width: 2.5, type: "dashed" } },
          ],
        });
      }
    }
  }

  function populateCalcPresets(data) {
    var sel = $("calc-preset");
    var bms = data.beatmaps || [];
    if (!bms.length) return;
    sel.innerHTML = "";
    sel.appendChild(el("option", "", "Custom values (or pick a " + data.mode_name + " map)…")).value = "";
    bms.slice(0, 80).forEach(function (b, idx) {
      var opt = el("option", "", b.artist + " - " + b.title + " [" + b.version + "] (" + b.stars.toFixed(2) + "★, " + fmtInt(b.objects) + " notes)");
      opt.value = String(idx);
      sel.appendChild(opt);
    });
    if (PLARA_MOD_MULTS[data.mode]) {
      $("calc-ruleset").value = data.mode;
    }
    renderCalculator();
  }

  function calcPlara(slug, stars, objects, accPct, misses, modsMap, opts) {
    if (!isFinite(stars) || stars <= 0 || !isFinite(objects) || objects <= 0) return { pp: 0, stars: 0 };
    var effStars = stars;
    if (slug === "touhosu" && opts.touhosuScale && Math.abs(opts.touhosuScale - 0.071) > 1e-9) {
      effStars = stars * (opts.touhosuScale / 0.071);
    }
    var mults = PLARA_MOD_MULTS[slug] || {};
    var mult = 1;
    Object.keys(modsMap).forEach(function (m) {
      if (modsMap[m] && mults[m]) mult *= mults[m];
    });
    var missed = Math.max(0, Math.min(misses, objects));
    var acc = Math.max(0, Math.min(1, accPct / 100));
    var isDodging = !!DODGING[slug] && opts.dodgingHitCost != null;
    var pp = 1.2 * Math.pow(effStars, 3) * Math.pow(acc, 5);
    if (isDodging) {
      pp *= Math.pow(1 - opts.dodgingHitCost, missed);
    } else {
      pp *= Math.pow(1 - missed / objects, 4);
    }
    var lenN = isDodging && opts.dodgingLengthCap ? Math.min(objects, opts.dodgingLengthCap) : objects;
    pp *= 0.95 + 0.4 * Math.min(1, lenN / 2000) + (lenN > 2000 ? 0.5 * Math.log10(lenN / 2000) : 0);
    if (objects < 50) pp *= objects / 50;
    if (modsMap.NF) pp *= Math.max(0.9, 1 - 0.02 * missed);
    var total = pp * mult;
    return { pp: isFinite(total) && total > 0 ? total : 0, stars: effStars };
  }

  function renderCalculator() {
    var slug = $("calc-ruleset").value;
    var stars = parseFloat($("calc-stars").value) || 0;
    var objects = parseInt($("calc-objects").value, 10) || 1;
    var acc = parseFloat($("calc-acc").value) || 0;
    var misses = parseInt($("calc-misses").value, 10) || 0;

    var base = calcPlara(slug, stars, objects, acc, misses, state.calcMods, {});
    var scenarios = [
      { label: "Live (Pla-ra v1)", pill: "Live", pillCls: "pill-live", note: "Current production formula", opts: {} },
      { label: "Upcoming: Pla-ra v2", pill: "Confirmed", pillCls: "pill-confirmed", confirmed: true, note: "Dodging 3%/hit + 2,000-note length cap", opts: { dodgingHitCost: 0.03, dodgingLengthCap: 2000 } },
      { label: "PR: Touhosu Scale 0.055", pill: "Community / PR", pillCls: "pill-community", note: "Pla-ra v2 + touhosu scale 0.055", opts: { dodgingHitCost: 0.03, dodgingLengthCap: 2000, touhosuScale: 0.055 } },
      { label: "PR: Dodging 5%/hit", pill: "Community / PR", pillCls: "pill-community", note: "Dodging 5%/hit + 2,000-note length cap", opts: { dodgingHitCost: 0.05, dodgingLengthCap: 2000 } },
      { label: "PR: Scale 0.055 + 5%/hit", pill: "Community / PR", pillCls: "pill-community", note: "Combined touhosu 0.055 scale + 5%/hit", opts: { dodgingHitCost: 0.05, dodgingLengthCap: 2000, touhosuScale: 0.055 } },
    ];

    var wrap = $("calc-results");
    wrap.innerHTML = "";
    scenarios.forEach(function (sc) {
      var res = calcPlara(slug, stars, objects, acc, misses, state.calcMods, sc.opts);
      var diff = res.pp - base.pp;
      var pct = base.pp > 0 ? (diff / base.pp) * 100 : 0;

      var card = el("article", "calc-res-card" + (sc.confirmed ? " is-confirmed" : ""));
      var head = el("div", "rw-opt-head");
      head.appendChild(el("span", "status-pill " + sc.pillCls, sc.pill));
      head.appendChild(el("span", "muted num", res.stars.toFixed(2) + "★"));
      card.appendChild(head);
      card.appendChild(el("div", "rw-opt-title", sc.label));
      card.appendChild(el("div", "calc-res-pp", fmtPp(res.pp, 1) + " pp"));
      card.appendChild(makeDiffPill(diff, pct));
      card.appendChild(el("div", "calc-res-meta", sc.note));
      wrap.appendChild(card);
    });
  }

  function renderInfoTab(rw) {
    var body = $("info-active-body");
    body.innerHTML = "";
    $("h-info-active").textContent = rw.name;
    $("info-subtitle").textContent = rw.status_label + " · " + rw.engine + " · Author: " + rw.author;

    body.appendChild(el("p", "", rw.summary));
    if (rw.formula_summary) {
      body.appendChild(el("code", "formula-code", rw.formula_summary));
    }

    var ul = el("ul", "changelog-list");
    (rw.changelog || []).forEach(function (item) {
      ul.appendChild(el("li", "", item));
    });
    body.appendChild(ul);

    var modeNames = rw.supported_modes.map(function (mk) {
      return (state.meta.modes[mk] && state.meta.modes[mk].name) || mk;
    }).join(", ");
    var pModes = el("p", "muted");
    pModes.innerHTML = "<strong>Supported gamemodes (" + rw.supported_modes.length + "):</strong> " + escHtml(modeNames);
    body.appendChild(pModes);
  }

  function renderHistoricTable() {
    var tbody = $("historic-tbody");
    tbody.innerHTML = "";
    var hist = (state.meta && state.meta.historic) || [];
    if (!hist.length) {
      var trE = el("tr");
      var tdE = el("td", "empty-cell", "No historic server reworks recorded.");
      tdE.colSpan = 7;
      trE.appendChild(tdE);
      tbody.appendChild(trE);
      return;
    }
    hist.forEach(function (h) {
      var tr = el("tr");
      tr.appendChild(el("td", "col-rank", "#" + h.id));
      tr.appendChild(el("td", "", h.library));
      var ver = (h.from_version || h.to_version) ? ((h.from_version || "—") + " → " + (h.to_version || "—")) : "—";
      tr.appendChild(el("td", "pp-muted", ver));
      tr.appendChild(el("td", "", (h.modes || []).join(", ")));
      tr.appendChild(el("td", "col-num", fmtInt(h.scores_total + h.website_total)));
      tr.appendChild(el("td", "", h.reason));
      tr.appendChild(el("td", "pp-muted", h.finished_at || h.started_at));
      tbody.appendChild(tr);
    });
  }

  function openPlayerModal(userId, pushHash) {
    var data = state.currentData;
    if (!data) return;
    var visPlayers = getVisiblePlayers(data);
    var player = visPlayers.find(function (p) { return p.user_id === userId; }) ||
      (data.players || []).find(function (p) { return p.user_id === userId; });
    if (!player) return;

    state.modalUserId = userId;
    if (pushHash) syncHash();

    var host = location.hostname.indexOf("blueskychan.dev") !== -1 ? "osu.blueskychan.dev" : "osu.somtum.fun";
    $("pm-avatar").src = player.avatar;
    $("pm-name").textContent = player.username;
    $("pm-country").textContent = player.country || "XX";
    $("pm-profile-link").href = "https://" + host + "/users/" + player.user_id;
    var rw = getRework(state.reworkId);
    $("pm-sub").textContent = data.mode_name + " · " + (rw ? rw.name : "");

    $("pm-rank").textContent = "#" + player.new_rank;
    $("pm-rank-sub").textContent = "Was #" + player.old_rank + " (" + (player.rank_diff > 0 ? "+" + player.rank_diff : player.rank_diff === 0 ? "unchanged" : player.rank_diff) + ")";
    $("pm-pp").textContent = fmtPp(player.new_pp) + " pp";
    $("pm-pp-sub").textContent = "Live " + fmtPp(player.live_pp) + " pp (" + fmtSignedPp(player.pp_diff) + " pp)";
    $("pm-top").textContent = fmtPp(player.top_play_new) + " pp";
    $("pm-top-sub").textContent = "Live top: " + fmtPp(player.top_play_live) + " pp";
    $("pm-maps").textContent = fmtInt(player.play_count);
    $("pm-acc").textContent = "Avg accuracy: " + (player.accuracy ? player.accuracy.toFixed(2) + "%" : "—");

    var scores = (data.player_scores && data.player_scores[String(userId)]) || [];
    var tbody = $("pm-scores-tbody");
    tbody.innerHTML = "";
    if (!scores.length) {
      var trE = el("tr");
      var tdE = el("td", "empty-cell", "Individual score breakdown is available for the top 50 players in this mode.");
      tdE.colSpan = 9;
      trE.appendChild(tdE);
      tbody.appendChild(trE);
    } else {
      scores.forEach(function (s) {
        var tr = el("tr");
        tr.appendChild(el("td", "col-rank", "#" + s.new_rank));
        var tdD = el("td", "col-delta");
        tdD.appendChild(makeRankDelta((s.live_rank || s.new_rank) - s.new_rank));
        tr.appendChild(tdD);

        var tdMap = el("td");
        var a = el("a", "map-cell-title", s.artist + " - " + s.title + " [" + s.version + "]");
        a.href = s.url;
        a.target = "_blank";
        a.rel = "noopener";
        a.style.display = "block";
        tdMap.appendChild(a);
        tr.appendChild(tdMap);

        var tdMods = el("td");
        tdMods.appendChild(makeModChips(s.mods));
        tr.appendChild(tdMods);

        tr.appendChild(el("td", "col-num pp-muted", s.accuracy.toFixed(2) + "% · " + s.misses + "m"));
        tr.appendChild(el("td", "col-num pp-muted", fmtPp(s.live_pp)));
        tr.appendChild(el("td", "col-num pp-strong", fmtPp(s.new_pp)));
        var tdDiff = el("td", "col-num");
        tdDiff.appendChild(makeDiffPill(s.pp_diff, s.pp_diff_pct));
        tr.appendChild(tdDiff);
        tr.appendChild(el("td", "col-num hide-sm pp-muted", fmtPp(s.weighted_new_pp)));
        tbody.appendChild(tr);
      });
    }

    $("player-modal").hidden = false;
    document.body.style.overflow = "hidden";
    renderPlayerChart(userId);
  }

  function renderPlayerChart(userId) {
    var data = state.currentData;
    var scores = (data && data.player_scores && data.player_scores[String(userId)]) || [];
    var wrap = $("pm-chart-wrap");
    wrap.hidden = scores.length < 2;
    if (scores.length < 2 || typeof echarts === "undefined") return;
    var c = themeColors();
    var ch = initChart("chart-player");
    if (!ch) return;
    var top = scores.slice(0, 15);
    ch.setOption({
      backgroundColor: "transparent",
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        backgroundColor: c.tooltipBg,
        borderColor: c.outline,
        textStyle: { color: c.text },
        formatter: function (items) {
          if (!items || !items.length) return "";
          var idx = items[0].dataIndex;
          var sc = top[idx];
          return "<strong>" + escHtml(sc.title + " [" + sc.version + "]") + "</strong><br>" +
            "Live: <strong>" + escHtml(fmtPp(sc.live_pp)) + " pp</strong><br>" +
            "New: <strong>" + escHtml(fmtPp(sc.new_pp)) + " pp</strong> (" + escHtml(fmtSignedPp(sc.pp_diff)) + " pp)";
        },
      },
      legend: { top: 0, textStyle: { color: c.muted } },
      grid: { left: 54, right: 14, top: 32, bottom: 26 },
      xAxis: {
        type: "category",
        data: top.map(function (_, i) { return "#" + (i + 1); }),
        axisLabel: { color: c.muted },
      },
      yAxis: {
        type: "value",
        axisLabel: { color: c.muted },
        splitLine: { lineStyle: { color: c.grid } },
      },
      series: [
        { name: "Live PP", type: "bar", data: top.map(function (s) { return s.live_pp; }), itemStyle: { color: c.sky, borderRadius: [5, 5, 0, 0] } },
        { name: "New PP", type: "bar", data: top.map(function (s) { return s.new_pp; }), itemStyle: { color: c.pink, borderRadius: [5, 5, 0, 0] } },
      ],
    });
  }

  function closePlayerModal() {
    state.modalUserId = null;
    $("player-modal").hidden = true;
    document.body.style.overflow = "";
    syncHash();
  }

  function wireEvents() {
    $("cat-tabs").addEventListener("click", function (e) {
      var btn = e.target.closest(".seg-btn");
      if (!btn) return;
      selectCategory(btn.getAttribute("data-cat"));
    });

    $("view-tabs").addEventListener("click", function (e) {
      var btn = e.target.closest(".view-tab");
      if (!btn) return;
      state.view = btn.getAttribute("data-view");
      renderViewTabs();
      if (state.view === "charts" && state.currentData) renderCharts(state.currentData);
      if (state.view === "calculator") renderCalculator();
      syncHash();
    });

    $("hide-unlisted").addEventListener("change", function (e) {
      state.hideOffLeaderboard = !!e.target.checked;
      if (state.currentData) applyModeData(state.currentData);
    });
    $("player-search").addEventListener("input", function (e) {
      state.playerSearch = e.target.value;
      if (state.currentData) renderPlayersTable(state.currentData);
    });
    $("player-country").addEventListener("change", function (e) {
      state.playerCountry = e.target.value;
      if (state.currentData) renderPlayersTable(state.currentData);
    });
    $("player-sort").addEventListener("change", function (e) {
      state.playerSort = e.target.value;
      if (state.currentData) renderPlayersTable(state.currentData);
    });

    $("score-search").addEventListener("input", function (e) {
      state.scoreSearch = e.target.value;
      if (state.currentData) renderTopScores(state.currentData);
    });
    $("score-mod-filter").addEventListener("change", function (e) {
      state.scoreModFilter = e.target.value;
      if (state.currentData) renderTopScores(state.currentData);
    });
    $("score-sort").addEventListener("change", function (e) {
      state.scoreSort = e.target.value;
      if (state.currentData) renderTopScores(state.currentData);
    });

    ["calc-ruleset", "calc-stars", "calc-objects", "calc-acc", "calc-misses"].forEach(function (id) {
      $(id).addEventListener("input", renderCalculator);
      $(id).addEventListener("change", renderCalculator);
    });
    $("calc-preset").addEventListener("change", function (e) {
      var idx = parseInt(e.target.value, 10);
      var bms = (state.currentData && state.currentData.beatmaps) || [];
      if (!isNaN(idx) && bms[idx]) {
        $("calc-stars").value = bms[idx].stars;
        $("calc-objects").value = bms[idx].objects;
        renderCalculator();
      }
    });
    $("calc-mods").addEventListener("click", function (e) {
      var btn = e.target.closest(".filter-chip");
      if (!btn) return;
      var mod = btn.getAttribute("data-mod");
      state.calcMods[mod] = !state.calcMods[mod];
      btn.classList.toggle("is-selected", state.calcMods[mod]);
      btn.setAttribute("aria-pressed", state.calcMods[mod] ? "true" : "false");
      renderCalculator();
    });

    $("pm-close").addEventListener("click", closePlayerModal);
    $("player-modal").addEventListener("click", function (e) {
      if (e.target === $("player-modal")) closePlayerModal();
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && !$("player-modal").hidden) closePlayerModal();
    });

    window.addEventListener("resize", function () {
      if (window.innerWidth === state.lastWinWidth) return;
      state.lastWinWidth = window.innerWidth;
      Object.keys(charts).forEach(function (k) {
        if (charts[k]) charts[k].resize();
      });
    });
  }

  function boot() {
    wireCrossLinks();
    initTheme();
    wireEvents();
    parseHash();

    fetch("/api/meta.json")
      .then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      })
      .then(function (meta) {
        state.meta = meta;
        $("snap-chip-text").textContent = "Snapshot " + (meta.generated_at || "").replace("T", " ").replace("Z", " UTC");
        $("footer-meta").textContent = (meta.data_source || "Public unrestricted rankings") + " · Snapshot " + (meta.generated_at || "");
        renderHistoricTable();
        renderViewTabs();
        var initRw = getRework(state.reworkId) || meta.reworks[0];
        selectRework(initRw.id, state.mode);
        renderCalculator();
      })
      .catch(function (err) {
        $("snap-chip-text").textContent = "Load failed";
        $("players-tbody").innerHTML = '<tr><td colspan="9" class="empty-cell">Could not load /api/meta.json: ' + escHtml(err.message) + "</td></tr>";
      });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
