/* Somtum.fun PP Reworks — Interactive Frontend */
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
  var OFFICIAL_MODES = { osu: true, taiko: true, catch: true, mania: true };
  var EQUIV_MODS = { NC: "DT", PF: "SD", DC: "HT" };

  var state = {
    meta: null,
    scoresIndex: null,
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
    calcMods: { NF: true, DT: true, HD: true },
    modalUserId: null,
    lastWinWidth: window.innerWidth,
  };

  var charts = {};
  var resizeObservers = {};
  var regionNames = null;
  try {
    if (typeof Intl !== "undefined" && Intl.DisplayNames) {
      regionNames = new Intl.DisplayNames(["en"], { type: "region" });
    }
  } catch (e) { /* ignore */ }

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
  function countryName(code) {
    if (!code || code === "XX") return "Unknown";
    try { return (regionNames && regionNames.of(code.toUpperCase())) || code.toUpperCase(); }
    catch (e) { return code.toUpperCase(); }
  }
  function flagUrl(code) {
    if (!code || !/^[A-Za-z]{2}$/.test(code) || code.toUpperCase() === "XX") return null;
    var u = code.toUpperCase();
    var c1 = (0x1f1e6 + u.charCodeAt(0) - 65).toString(16);
    var c2 = (0x1f1e6 + u.charCodeAt(1) - 65).toString(16);
    var host = (location.hostname || "").indexOf("blueskychan.dev") !== -1 ? "osu.blueskychan.dev" : "osu.somtum.fun";
    return "https://" + host + "/assets/images/flags/" + c1 + "-" + c2 + ".svg";
  }
  function makeFlagEl(code, small) {
    var cc = (code || "XX").toUpperCase();
    var url = flagUrl(cc);
    if (!url) {
      return el("span", "country-tag", cc);
    }
    var img = el("img", "flag-img" + (small ? " flag-sm" : ""));
    img.src = url;
    img.alt = cc;
    img.title = countryName(cc) + " (" + cc + ")";
    img.loading = "lazy";
    img.onerror = function () {
      var tag = el("span", "country-tag", cc);
      if (img.parentNode) img.parentNode.replaceChild(tag, img);
    };
    return img;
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
      grey: "#8e888c",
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
    if (!list.length) {
      var empty = el("div", "rework-empty");
      empty.appendChild(el("span", "muted", "No open community pull requests right now."));
      var link = el("a", "pr-link m3-press", "Open a PR on GitHub");
      link.href = (state.meta && state.meta.plara_repository ? state.meta.plara_repository + "/pulls" : "https://github.com/somtum-fun/plara/pulls");
      link.target = "_blank";
      link.rel = "noopener";
      empty.appendChild(link);
      wrap.appendChild(empty);
      return;
    }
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

  function getVisibleScores(data) {
    var raw = (data && data.top_scores) || [];
    return state.hideOffLeaderboard
      ? raw.filter(function (s) { return s.in_leaderboard !== false; })
      : raw.slice();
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
    var visScores = getVisibleScores(data);
    var topPlayLive = visScores.length ? Math.max.apply(null, visScores.map(function (sc) { return sc.live_pp; })) : (s.max_play_live || 0);
    var topPlayNew = visScores.length ? Math.max.apply(null, visScores.map(function (sc) { return sc.new_pp; })) : (s.max_play_new || 0);
    var diffs = players.map(function (p) { return p.pp_diff; });
    var avgDiff = diffs.length ? diffs.reduce(function (a, b) { return a + b; }, 0) / diffs.length : 0;
    var sortedDiffs = diffs.slice().sort(function (a, b) { return a - b; });
    var medDiff = sortedDiffs.length ? sortedDiffs[Math.floor(sortedDiffs.length / 2)] : 0;

    $("k-players").textContent = fmtInt(players.length);
    $("k-scores").textContent = fmtInt(visScores.length) + " ranked plays";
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
      var opt = el("option", "", countryName(c) + " (" + counts[c] + ")");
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
      pCell.appendChild(makeFlagEl(p.country, false));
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
    var list = getVisibleScores(data);
    $("scores-sub").textContent = "Top ranked plays in " + data.mode_name + " (" + list.length + " loaded)";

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
      meta.appendChild(makeFlagEl(s.country, true));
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

  /* ==================== 6 HUIS-STYLE CHARTS ==================== */
  function buildHistogram(diffs) {
    if (!diffs.length) return { labels: ["0"], counts: [0], step: 10, mins: [0] };
    var minV = Math.min.apply(null, diffs);
    var maxV = Math.max.apply(null, diffs);
    var span = Math.max(maxV - minV, 10);
    var niceSteps = [5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000];
    var step = niceSteps[niceSteps.length - 1];
    for (var i = 0; i < niceSteps.length; i++) {
      if (span / niceSteps[i] <= 18) { step = niceSteps[i]; break; }
    }
    var lo = Math.floor(minV / step) * step;
    var hi = Math.floor(maxV / step) * step;
    if (lo === hi) hi = lo + step;
    var buckets = [];
    for (var b = lo; b <= hi; b += step) buckets.push({ lo: b, hi: b + step, count: 0 });
    diffs.forEach(function (v) {
      var idx = Math.floor((v - lo) / step);
      idx = Math.max(0, Math.min(buckets.length - 1, idx));
      buckets[idx].count++;
    });
    return {
      labels: buckets.map(function (b) { return String(b.lo); }),
      counts: buckets.map(function (b) { return b.count; }),
      mins: buckets.map(function (b) { return b.lo; }),
      step: step,
    };
  }

  function normalizeModsForChart(score, ignoreCl, combineEquiv) {
    var src = (score.mods_all && score.mods_all.length)
      ? score.mods_all.slice()
      : (score.mods || []).map(function (m) { return String(m).split(" ")[0].toUpperCase(); });
    var out = [];
    var seen = {};
    src.forEach(function (m) {
      var up = String(m).toUpperCase();
      if (ignoreCl && up === "CL") return;
      if (combineEquiv && EQUIV_MODS[up]) up = EQUIV_MODS[up];
      if (!seen[up]) {
        seen[up] = true;
        out.push(up);
      }
    });
    out.sort();
    return out;
  }

  function renderModsDistChart(data, visScores) {
    var ch = initChart("chart-mods-dist");
    if (!ch) return;
    var c = themeColors();
    var ignoreCl = $("dist-ignore-cl").checked;
    var combine = $("dist-combine").checked;
    var pct = $("dist-pct").checked;

    var liveTop = visScores.slice().sort(function (a, b) { return b.live_pp - a.live_pp; }).slice(0, 250);
    var newTop = visScores.slice().sort(function (a, b) { return b.new_pp - a.new_pp; }).slice(0, 250);
    var liveMap = {}, newMap = {}, allKeys = {};

    liveTop.forEach(function (s) {
      var k = normalizeModsForChart(s, ignoreCl, combine).join("") || "NM";
      liveMap[k] = (liveMap[k] || 0) + 1; allKeys[k] = true;
    });
    newTop.forEach(function (s) {
      var k = normalizeModsForChart(s, ignoreCl, combine).join("") || "NM";
      newMap[k] = (newMap[k] || 0) + 1; allKeys[k] = true;
    });

    var sorted = Object.keys(allKeys).sort(function (a, b) {
      return ((newMap[b] || 0) + (liveMap[b] || 0)) - ((newMap[a] || 0) + (liveMap[a] || 0));
    });
    var keys = sorted.slice(0, 12);
    var otherLive = 0, otherNew = 0;
    if (sorted.length > 12) {
      sorted.slice(12).forEach(function (k) { otherLive += liveMap[k] || 0; otherNew += newMap[k] || 0; });
      keys.push("Other");
    }
    var nLive = Math.max(1, liveTop.length), nNew = Math.max(1, newTop.length);
    var liveVals = keys.map(function (k) {
      var v = k === "Other" ? otherLive : (liveMap[k] || 0);
      return pct ? Number(((v / nLive) * 100).toFixed(1)) : v;
    });
    var newVals = keys.map(function (k) {
      var v = k === "Other" ? otherNew : (newMap[k] || 0);
      return pct ? Number(((v / nNew) * 100).toFixed(1)) : v;
    });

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
          return "<strong>" + escHtml(items[0].name) + "</strong><br>" + items.map(function (it) {
            return escHtml(it.seriesName) + ": <strong>" + escHtml(it.value) + (pct ? "%" : "") + "</strong>";
          }).join("<br>");
        },
      },
      legend: { top: 0, textStyle: { color: c.muted } },
      grid: { left: 48, right: 14, top: 34, bottom: 52 },
      xAxis: { type: "category", data: keys, axisLabel: { color: c.muted, interval: 0, rotate: keys.length > 7 ? 28 : 0 } },
      yAxis: { type: "value", axisLabel: { color: c.muted, formatter: pct ? "{value}%" : "{value}" }, splitLine: { lineStyle: { color: c.grid } } },
      series: [
        { name: "Live", type: "bar", data: liveVals, itemStyle: { color: c.grey, borderRadius: [4, 4, 0, 0] } },
        { name: "Rework", type: "bar", data: newVals, itemStyle: { color: c.pink, borderRadius: [4, 4, 0, 0] } },
      ],
    });
  }

  function renderModsPresChart(data, visScores) {
    var ch = initChart("chart-mods-pres");
    if (!ch) return;
    var c = themeColors();
    var ignoreCl = $("pres-ignore-cl").checked;
    var combine = $("pres-combine").checked;
    var pct = $("pres-pct").checked;

    var liveTop = visScores.slice().sort(function (a, b) { return b.live_pp - a.live_pp; }).slice(0, 250);
    var newTop = visScores.slice().sort(function (a, b) { return b.new_pp - a.new_pp; }).slice(0, 250);
    var liveMap = {}, newMap = {}, allMods = {};

    liveTop.forEach(function (s) {
      var list = normalizeModsForChart(s, ignoreCl, combine);
      if (!list.length) { liveMap.NM = (liveMap.NM || 0) + 1; allMods.NM = true; }
      list.forEach(function (m) { liveMap[m] = (liveMap[m] || 0) + 1; allMods[m] = true; });
    });
    newTop.forEach(function (s) {
      var list = normalizeModsForChart(s, ignoreCl, combine);
      if (!list.length) { newMap.NM = (newMap.NM || 0) + 1; allMods.NM = true; }
      list.forEach(function (m) { newMap[m] = (newMap[m] || 0) + 1; allMods[m] = true; });
    });

    var keys = Object.keys(allMods).sort(function (a, b) {
      return ((newMap[b] || 0) + (liveMap[b] || 0)) - ((newMap[a] || 0) + (liveMap[a] || 0));
    }).slice(0, 12);
    var nLive = Math.max(1, liveTop.length), nNew = Math.max(1, newTop.length);
    var liveVals = keys.map(function (k) {
      var v = liveMap[k] || 0;
      return pct ? Number(((v / nLive) * 100).toFixed(1)) : v;
    });
    var newVals = keys.map(function (k) {
      var v = newMap[k] || 0;
      return pct ? Number(((v / nNew) * 100).toFixed(1)) : v;
    });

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
          return "<strong>" + escHtml(items[0].name) + "</strong><br>" + items.map(function (it) {
            return escHtml(it.seriesName) + ": <strong>" + escHtml(it.value) + (pct ? "%" : "") + "</strong>";
          }).join("<br>");
        },
      },
      legend: { top: 0, textStyle: { color: c.muted } },
      grid: { left: 48, right: 14, top: 34, bottom: 36 },
      xAxis: { type: "category", data: keys, axisLabel: { color: c.muted, interval: 0 } },
      yAxis: { type: "value", axisLabel: { color: c.muted, formatter: pct ? "{value}%" : "{value}" }, splitLine: { lineStyle: { color: c.grid } } },
      series: [
        { name: "Live", type: "bar", data: liveVals, itemStyle: { color: c.grey, borderRadius: [4, 4, 0, 0] } },
        { name: "Rework", type: "bar", data: newVals, itemStyle: { color: c.pink, borderRadius: [4, 4, 0, 0] } },
      ],
    });
  }

  function renderCharts(data, visPlayers) {
    if (typeof echarts === "undefined") return;
    var c = themeColors();
    var players = visPlayers || getVisiblePlayers(data);
    var scores = getVisibleScores(data);

    // 1. Top players: total pp (line curve Live vs Rework)
    var pLiveSorted = players.slice().sort(function (a, b) { return b.live_pp - a.live_pp; });
    var pNewSorted = players.slice().sort(function (a, b) { return b.new_pp - a.new_pp; });
    var pDiffs = players.map(function (p) { return p.pp_diff; });
    var pAvg = pDiffs.length ? pDiffs.reduce(function (a, b) { return a + b; }, 0) / pDiffs.length : 0;
    $("sub-chart-p-total").textContent = "Average pp change: " + fmtSignedPp(pAvg) + " pp (" + players.length + " players)";

    var chPTot = initChart("chart-players-total");
    if (chPTot) {
      chPTot.setOption({
        backgroundColor: "transparent",
        tooltip: {
          trigger: "axis",
          backgroundColor: c.tooltipBg,
          borderColor: c.outline,
          textStyle: { color: c.text },
          formatter: function (items) {
            if (!items || !items.length) return "";
            var idx = items[0].dataIndex;
            var lp = pLiveSorted[idx], np = pNewSorted[idx];
            return "<strong>Rank #" + (idx + 1) + "</strong><br>" +
              "Live: <strong>" + escHtml(fmtPp(lp ? lp.live_pp : 0)) + " pp</strong> (" + escHtml(lp ? lp.username : "") + ")<br>" +
              "Rework: <strong>" + escHtml(fmtPp(np ? np.new_pp : 0)) + " pp</strong> (" + escHtml(np ? np.username : "") + ")";
          },
        },
        legend: { top: 0, textStyle: { color: c.muted } },
        grid: { left: 58, right: 16, top: 34, bottom: 32 },
        xAxis: { type: "category", data: pNewSorted.map(function (_, i) { return "#" + (i + 1); }), axisLabel: { color: c.muted } },
        yAxis: { type: "value", axisLabel: { color: c.muted }, splitLine: { lineStyle: { color: c.grid } } },
        series: [
          { name: "Live", type: "line", smooth: false, showSymbol: players.length <= 20, data: pLiveSorted.map(function (p) { return p.live_pp; }), lineStyle: { color: c.grey, width: 2 }, itemStyle: { color: c.grey } },
          { name: "Rework", type: "line", smooth: false, showSymbol: players.length <= 20, data: pNewSorted.map(function (p) { return p.new_pp; }), lineStyle: { color: c.pink, width: 2.5 }, itemStyle: { color: c.pink } },
        ],
      });
    }

    // 2. Top players: pp change histogram (red negative, green positive)
    var pHist = buildHistogram(pDiffs);
    $("sub-chart-p-change").textContent = "Each bar displays a range of " + fmtInt(pHist.step) + " pp (x-axis values are lower bounds)";
    var chPChg = initChart("chart-players-change");
    if (chPChg) {
      chPChg.setOption({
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
            var lo = pHist.mins[idx], hi = lo + pHist.step;
            return "<strong>pp change between " + escHtml(lo) + " and " + escHtml(hi) + "</strong><br>Count: <strong>" + escHtml(pHist.counts[idx]) + "</strong>";
          },
        },
        grid: { left: 42, right: 14, top: 20, bottom: 42 },
        xAxis: { type: "category", data: pHist.labels, axisLabel: { color: c.muted, rotate: pHist.labels.length > 10 ? 35 : 0 } },
        yAxis: { type: "value", minInterval: 1, axisLabel: { color: c.muted }, splitLine: { lineStyle: { color: c.grid } } },
        series: [{
          type: "bar",
          data: pHist.counts.map(function (cnt, i) {
            return { value: cnt, itemStyle: { color: pHist.mins[i] < 0 ? c.coral : c.lime, borderRadius: [4, 4, 0, 0] } };
          }),
        }],
      });
    }

    // 3. Top scores: total pp (line curve Live vs Rework)
    var sLiveSorted = scores.slice().sort(function (a, b) { return b.live_pp - a.live_pp; });
    var sNewSorted = scores.slice().sort(function (a, b) { return b.new_pp - a.new_pp; });
    var sDiffs = scores.map(function (s) { return s.pp_diff; });
    var sAvg = sDiffs.length ? sDiffs.reduce(function (a, b) { return a + b; }, 0) / sDiffs.length : 0;
    $("sub-chart-s-total").textContent = "Average pp change: " + fmtSignedPp(sAvg) + " pp (" + scores.length + " scores)";

    var chSTot = initChart("chart-scores-total");
    if (chSTot) {
      chSTot.setOption({
        backgroundColor: "transparent",
        tooltip: {
          trigger: "axis",
          backgroundColor: c.tooltipBg,
          borderColor: c.outline,
          textStyle: { color: c.text },
          formatter: function (items) {
            if (!items || !items.length) return "";
            var idx = items[0].dataIndex;
            var ls = sLiveSorted[idx], ns = sNewSorted[idx];
            return "<strong>Score #" + (idx + 1) + "</strong><br>" +
              "Live: <strong>" + escHtml(fmtPp(ls ? ls.live_pp : 0)) + " pp</strong> (" + escHtml(ls ? ls.username : "") + ")<br>" +
              "Rework: <strong>" + escHtml(fmtPp(ns ? ns.new_pp : 0)) + " pp</strong> (" + escHtml(ns ? ns.username : "") + ")";
          },
        },
        legend: { top: 0, textStyle: { color: c.muted } },
        grid: { left: 58, right: 16, top: 34, bottom: 32 },
        xAxis: { type: "category", data: sNewSorted.map(function (_, i) { return "#" + (i + 1); }), axisLabel: { color: c.muted } },
        yAxis: { type: "value", axisLabel: { color: c.muted }, splitLine: { lineStyle: { color: c.grid } } },
        series: [
          { name: "Live", type: "line", smooth: false, showSymbol: false, data: sLiveSorted.map(function (s) { return s.live_pp; }), lineStyle: { color: c.grey, width: 2 }, itemStyle: { color: c.grey } },
          { name: "Rework", type: "line", smooth: false, showSymbol: false, data: sNewSorted.map(function (s) { return s.new_pp; }), lineStyle: { color: c.pink, width: 2.5 }, itemStyle: { color: c.pink } },
        ],
      });
    }

    // 4. Top scores: pp change histogram
    var sHist = buildHistogram(sDiffs);
    $("sub-chart-s-change").textContent = "Each bar displays a range of " + fmtInt(sHist.step) + " pp (x-axis values are lower bounds)";
    var chSChg = initChart("chart-scores-change");
    if (chSChg) {
      chSChg.setOption({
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
            var lo = sHist.mins[idx], hi = lo + sHist.step;
            return "<strong>pp change between " + escHtml(lo) + " and " + escHtml(hi) + "</strong><br>Count: <strong>" + escHtml(sHist.counts[idx]) + "</strong>";
          },
        },
        grid: { left: 42, right: 14, top: 20, bottom: 42 },
        xAxis: { type: "category", data: sHist.labels, axisLabel: { color: c.muted, rotate: sHist.labels.length > 10 ? 35 : 0 } },
        yAxis: { type: "value", minInterval: 1, axisLabel: { color: c.muted }, splitLine: { lineStyle: { color: c.grid } } },
        series: [{
          type: "bar",
          data: sHist.counts.map(function (cnt, i) {
            return { value: cnt, itemStyle: { color: sHist.mins[i] < 0 ? c.coral : c.lime, borderRadius: [4, 4, 0, 0] } };
          }),
        }],
      });
    }

    // 5 & 6. Mods distribution & Mods presence
    renderModsDistChart(data, scores);
    renderModsPresChart(data, scores);

    // 7. Dodging hit penalty curve (shown on custom rulesets)
    var curveCard = $("card-curve");
    var showCurve = data.group === "custom";
    curveCard.hidden = !showCurve;
    if (showCurve) {
      var curve = initChart("chart-curve");
      if (curve) {
        var xs = [], v1 = [], v2 = [], pr5 = [];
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
          xAxis: { type: "category", name: "Hits taken (misses)", nameLocation: "middle", nameGap: 26, data: xs, axisLabel: { color: c.muted }, nameTextStyle: { color: c.muted } },
          yAxis: { type: "value", min: 0, max: 100, axisLabel: { color: c.muted, formatter: "{value}%" }, splitLine: { lineStyle: { color: c.grid } } },
          series: [
            { name: "Live v1 (27k bullets)", type: "line", smooth: true, showSymbol: false, data: v1, lineStyle: { color: c.coral, width: 2.5 } },
            { name: "Upcoming v2 (3%/hit)", type: "line", smooth: true, showSymbol: false, data: v2, lineStyle: { color: c.pink, width: 3 } },
          ],
        });
      }
    }
  }

  /* ==================== SCORE CALCULATOR (Existing + Imaginary) ==================== */
  function extractId(input) {
    var s = String(input || "").trim();
    if (!s) return null;
    if (/^\d+$/.test(s)) return s;
    var m = s.match(/\/scores\/(?:rx\/|ap\/)?(\d+)/i) ||
            s.match(/\/beatmaps\/(\d+)/i) ||
            s.match(/\/b\/(\d+)/i) ||
            s.match(/#[a-z]+\/(\d+)/i) ||
            s.match(/(\d{3,})/);
    return m ? m[1] : null;
  }

  function ensureScoresIndex() {
    if (state.scoresIndex) return Promise.resolve(state.scoresIndex);
    return fetch("/api/scores_index.json")
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (d) { state.scoresIndex = d; return d; });
  }

  function runExistingScoreCalc() {
    var out = $("calc-existing-out");
    var sid = extractId($("calc-score-id").value);
    if (!sid) {
      out.hidden = false;
      out.innerHTML = "";
      out.appendChild(el("p", "calc-error", "Enter a valid Somtum score link or numeric score ID."));
      return;
    }
    out.hidden = false;
    out.innerHTML = '<p class="muted">Looking up score #' + escHtml(sid) + "…</p>";
    ensureScoresIndex()
      .then(function (idx) {
        var sc = idx[sid];
        out.innerHTML = "";
        if (!sc) {
          out.appendChild(el("p", "calc-error", "Score #" + sid + " was not found in the ranked top-scores snapshot."));
          return;
        }
        var banner = el("div", "calc-score-banner");
        var cov = el("img", "score-cover");
        cov.src = sc.cover || "/favicon-32x32.png";
        cov.alt = "";
        banner.appendChild(cov);

        var info = el("div", "score-main");
        var a = el("a", "score-title", sc.artist + " - " + sc.title + " [" + sc.version + "]");
        a.href = sc.url; a.target = "_blank"; a.rel = "noopener";
        info.appendChild(a);
        var meta = el("div", "score-meta");
        meta.appendChild(makeFlagEl(sc.country, true));
        meta.appendChild(el("strong", "", sc.username));
        meta.appendChild(el("span", "", sc.mode_name));
        meta.appendChild(el("span", "", sc.accuracy.toFixed(2) + "%"));
        meta.appendChild(el("span", "", sc.misses + " miss"));
        meta.appendChild(makeModChips(sc.mods));
        info.appendChild(meta);
        banner.appendChild(info);
        out.appendChild(banner);

        var grid = el("div", "calc-results");
        var rws = (state.meta && state.meta.reworks) || [];
        rws.forEach(function (rw) {
          var val = sc.reworks && sc.reworks[rw.id];
          if (!val) return;
          var diff = val.pp - sc.live_pp;
          var pct = sc.live_pp > 0 ? (diff / sc.live_pp) * 100 : 0;
          var pillCls = rw.category === "live" ? "pill-live" : rw.category === "confirmed" ? "pill-confirmed" : "pill-community";
          var card = el("article", "calc-res-card" + (rw.category === "confirmed" ? " is-confirmed" : ""));
          var head = el("div", "rw-opt-head");
          head.appendChild(el("span", "status-pill " + pillCls, rw.status_label));
          if (val.stars) head.appendChild(el("span", "muted num", Number(val.stars).toFixed(2) + "★"));
          card.appendChild(head);
          card.appendChild(el("div", "rw-opt-title", rw.short_name));
          card.appendChild(el("div", "calc-res-pp", fmtPp(val.pp, 1) + " pp"));
          card.appendChild(makeDiffPill(diff, pct));
          grid.appendChild(card);
        });
        out.appendChild(grid);
      })
      .catch(function (err) {
        out.innerHTML = "";
        out.appendChild(el("p", "calc-error", "Could not load score index: " + err.message));
      });
  }

  function populateCalcPresets(data) {
    var sel = $("calc-preset");
    var bms = data.beatmaps || [];
    if (!bms.length) return;
    sel.innerHTML = "";
    sel.appendChild(el("option", "", "Choose a played " + data.mode_name + " map…")).value = "";
    bms.slice(0, 80).forEach(function (b, idx) {
      var opt = el("option", "", b.artist + " - " + b.title + " [" + b.version + "] (" + b.stars.toFixed(2) + "★, " + fmtInt(b.objects) + " notes)");
      opt.value = String(idx);
      sel.appendChild(opt);
    });
    if (PLARA_MOD_MULTS[data.mode]) {
      $("calc-ruleset").value = data.mode;
    }
    renderLocalPlaraCards();
  }

  // Clock rate of the calculator's mods (custom speed field, else DT/NC 1.5, HT/DC 0.75).
  function calcRate(modsMap) {
    var speed = parseFloat(($("calc-speed") || {}).value);
    var custom = isFinite(speed) && speed >= 0.5 && speed <= 2.0;
    if (modsMap.DT || modsMap.NC) return custom ? speed : 1.5;
    if (modsMap.HT || modsMap.DC) return custom ? speed : 0.75;
    return 1;
  }

  // Live stars at a rate -> √rate proposal stars: median ratio of played scores at that rate (meta), else √r / r.
  function sqrtRateRatio(rate) {
    var table = (state.meta && state.meta.sqrt_rate_ratios) || {};
    var key = (Math.round(rate * 100) / 100).toFixed(2);
    return table[key] || Math.sqrt(rate) / rate;
  }

  function calcPlara(slug, stars, objects, accPct, misses, modsMap, opts) {
    if (!isFinite(stars) || stars <= 0 || !isFinite(objects) || objects <= 0) return { pp: 0, stars: 0 };
    var effStars = stars;
    if (opts.sqrtRate && DODGING[slug]) {
      var r = calcRate(modsMap);
      if (Math.abs(r - 1) > 1e-9) effStars = stars * sqrtRateRatio(r);
    }
    if (slug === "touhosu" && opts.touhosuScale && Math.abs(opts.touhosuScale - 0.071) > 1e-9) {
      effStars = effStars * (opts.touhosuScale / 0.071);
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

  function renderLocalPlaraCards(overrideStars, overrideObjects, statusNote) {
    var slug = $("calc-ruleset").value;
    if (OFFICIAL_MODES[slug]) return;
    var stars = overrideStars != null ? overrideStars : (parseFloat($("calc-stars").value) || 0);
    var objects = overrideObjects != null ? overrideObjects : (parseInt($("calc-objects").value, 10) || 1);
    var acc = parseFloat($("calc-acc").value);
    if (!isFinite(acc)) acc = 100;
    var misses = parseInt($("calc-misses").value, 10) || 0;

    var base = calcPlara(slug, stars, objects, acc, misses, state.calcMods, {});
    var rws = (state.meta && state.meta.reworks) || [];
    var scenarios = rws
      .filter(function (rw) { return (rw.supported_modes || []).indexOf(slug) !== -1; })
      .map(function (rw) {
        var c = rw.calc || {};
        return {
          label: rw.short_name,
          pill: rw.status_label,
          pillCls: rw.category === "live" ? "pill-live" : rw.category === "confirmed" ? "pill-confirmed" : "pill-community",
          confirmed: rw.category === "confirmed",
          note: rw.formula_summary || rw.summary,
          opts: c.kind === "plara_custom" ? {
            dodgingHitCost: c.dodging_hit_cost,
            dodgingLengthCap: c.dodging_length_cap,
            touhosuScale: c.touhosu_scale,
            sqrtRate: !!c.sqrt_rate,
          } : {},
        };
      });

    var wrap = $("calc-results");
    wrap.innerHTML = "";
    if (statusNote) $("calc-imag-status").textContent = statusNote;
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
      if (sc.opts.sqrtRate && DODGING[slug] && Math.abs(calcRate(state.calcMods) - 1) > 1e-9) {
        card.appendChild(el("div", "calc-res-meta", "Stars with a speed mod are estimated from played scores at that speed."));
      }
      wrap.appendChild(card);
    });
  }

  function runImaginaryScoreCalc() {
    var slug = $("calc-ruleset").value;
    var bid = extractId($("calc-beatmap").value);
    var accInput = parseFloat($("calc-acc").value);
    var acc = isFinite(accInput) ? Math.max(0, Math.min(100, accInput)) : 100;
    var misses = Math.max(0, parseInt($("calc-misses").value, 10) || 0);
    var combo = parseInt($("calc-combo").value, 10);
    var speed = parseFloat($("calc-speed").value);
    var n100 = parseInt($("calc-100").value, 10);
    var n50 = parseInt($("calc-50").value, 10);

    var activeMods = Object.keys(state.calcMods).filter(function (m) { return state.calcMods[m]; });
    var statusEl = $("calc-imag-status");

    if (!bid) {
      if (!OFFICIAL_MODES[slug]) {
        renderLocalPlaraCards(null, null, "Calculated from manual stars / notes.");
      } else {
        statusEl.textContent = "Enter a beatmap link or ID for official modes.";
      }
      return;
    }

    statusEl.textContent = "Calculating beatmap #" + bid + "…";
    var qs;
    if (OFFICIAL_MODES[slug]) {
      var modeMap = { osu: "osu", taiko: "taiko", catch: "fruits", mania: "mania" };
      qs = "mode=" + encodeURIComponent(modeMap[slug]) +
        "&mods=" + encodeURIComponent(activeMods.join(",")) +
        "&acc=" + encodeURIComponent((acc / 100).toFixed(4)) +
        "&misses=" + encodeURIComponent(misses);
      if (isFinite(combo) && combo > 0) qs += "&combo=" + encodeURIComponent(combo);
    } else {
      var modObjs = activeMods.map(function (a) {
        if ((a === "DT" || a === "NC" || a === "HT" || a === "DC") && isFinite(speed) && speed >= 0.5 && speed <= 2.0) {
          return { acronym: a, settings: { speed_change: speed } };
        }
        return { acronym: a };
      });
      qs = "custom=" + encodeURIComponent(slug) +
        "&mods=" + encodeURIComponent(JSON.stringify(modObjs)) +
        "&acc=" + encodeURIComponent((acc / 100).toFixed(4)) +
        "&misses=" + encodeURIComponent(misses);
    }

    fetch("/api/calc/beatmaps/" + encodeURIComponent(bid) + "/tomyum-pp?" + qs)
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (ans) {
        if (!OFFICIAL_MODES[slug]) {
          var st = Number(ans.stars || 0);
          var obj = Number(ans.objects || 0);
          if (st > 0 && obj > 0) {
            $("calc-stars").value = st.toFixed(2);
            $("calc-objects").value = obj;
            // Derive accuracy from 100/50/miss counts if provided
            if (isFinite(n100) || isFinite(n50)) {
              var c100 = isFinite(n100) ? n100 : 0;
              var c50 = isFinite(n50) ? n50 : 0;
              var c300 = Math.max(0, obj - c100 - c50 - misses);
              var derivedAcc = ((300 * c300 + 100 * c100 + 50 * c50) / (300 * obj)) * 100;
              $("calc-acc").value = derivedAcc.toFixed(2);
            }
            renderLocalPlaraCards(st, obj, "Live beatmap #" + bid + ": " + st.toFixed(2) + "★, " + fmtInt(obj) + " notes");
          } else {
            renderLocalPlaraCards(null, null, ans.reason || "Using manual stars / notes.");
          }
          return;
        }
        // Official mode result card
        var wrap = $("calc-results");
        wrap.innerHTML = "";
        var res0 = (ans.results && ans.results[0]) || null;
        var pp = res0 && res0.pp != null ? Number(res0.pp) : 0;
        var card = el("article", "calc-res-card is-confirmed");
        var head = el("div", "rw-opt-head");
        head.appendChild(el("span", "status-pill pill-live", "Live Server PP"));
        if (ans.stars) head.appendChild(el("span", "muted num", Number(ans.stars).toFixed(2) + "★"));
        card.appendChild(head);
        card.appendChild(el("div", "rw-opt-title", slug + " · Beatmap #" + bid));
        card.appendChild(el("div", "calc-res-pp", fmtPp(pp, 1) + " pp"));
        card.appendChild(el("div", "calc-res-meta", "Max combo: " + fmtInt(ans.maxCombo || 0) + " · Objects: " + fmtInt(ans.objects || 0)));
        wrap.appendChild(card);
        statusEl.textContent = "Calculated live for beatmap #" + bid;
      })
      .catch(function (err) {
        if (!OFFICIAL_MODES[slug]) {
          renderLocalPlaraCards(null, null, "Live lookup unavailable (" + err.message + "); using manual stars / notes.");
        } else {
          statusEl.textContent = "Calculation failed: " + err.message;
        }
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
    var flagWrap = $("pm-flag-wrap");
    flagWrap.innerHTML = "";
    flagWrap.appendChild(makeFlagEl(player.country, false));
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
          var sc = top[items[0].dataIndex];
          return "<strong>" + escHtml(sc.title + " [" + sc.version + "]") + "</strong><br>" +
            "Live: <strong>" + escHtml(fmtPp(sc.live_pp)) + " pp</strong><br>" +
            "New: <strong>" + escHtml(fmtPp(sc.new_pp)) + " pp</strong> (" + escHtml(fmtSignedPp(sc.pp_diff)) + " pp)";
        },
      },
      legend: { top: 0, textStyle: { color: c.muted } },
      grid: { left: 54, right: 14, top: 32, bottom: 26 },
      xAxis: { type: "category", data: top.map(function (_, i) { return "#" + (i + 1); }), axisLabel: { color: c.muted } },
      yAxis: { type: "value", axisLabel: { color: c.muted }, splitLine: { lineStyle: { color: c.grid } } },
      series: [
        { name: "Live PP", type: "bar", data: top.map(function (s) { return s.live_pp; }), itemStyle: { color: c.grey, borderRadius: [5, 5, 0, 0] } },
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
      if (state.view === "calculator") renderLocalPlaraCards();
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

    // Mods chart switches
    ["dist-ignore-cl", "dist-combine", "dist-pct"].forEach(function (id) {
      $(id).addEventListener("change", function () {
        if (state.currentData) renderModsDistChart(state.currentData, getVisibleScores(state.currentData));
      });
    });
    ["pres-ignore-cl", "pres-combine", "pres-pct"].forEach(function (id) {
      $(id).addEventListener("change", function () {
        if (state.currentData) renderModsPresChart(state.currentData, getVisibleScores(state.currentData));
      });
    });

    // Existing score calculator
    $("calc-existing-run").addEventListener("click", runExistingScoreCalc);
    $("calc-score-id").addEventListener("keydown", function (e) {
      if (e.key === "Enter") runExistingScoreCalc();
    });
    $("calc-existing-reset").addEventListener("click", function () {
      $("calc-score-id").value = "";
      $("calc-existing-out").hidden = true;
      $("calc-existing-out").innerHTML = "";
    });

    // Imaginary score calculator
    $("calc-imag-run").addEventListener("click", runImaginaryScoreCalc);
    $("calc-imag-reset").addEventListener("click", function () {
      $("calc-beatmap").value = "";
      $("calc-combo").value = "";
      $("calc-acc").value = "100";
      $("calc-misses").value = "0";
      $("calc-100").value = "";
      $("calc-50").value = "";
      $("calc-large-tick").value = "";
      $("calc-slider-tail").value = "";
      $("calc-speed").value = "";
      $("calc-imag-status").textContent = "";
      state.calcMods = {};
      $("calc-mods").querySelectorAll(".filter-chip").forEach(function (b) {
        b.classList.remove("is-selected");
        b.setAttribute("aria-pressed", "false");
      });
      renderLocalPlaraCards();
    });
    ["calc-ruleset", "calc-stars", "calc-objects", "calc-acc", "calc-misses"].forEach(function (id) {
      $(id).addEventListener("input", function () { renderLocalPlaraCards(); });
      $(id).addEventListener("change", function () { renderLocalPlaraCards(); });
    });
    $("calc-preset").addEventListener("change", function (e) {
      var idx = parseInt(e.target.value, 10);
      var bms = (state.currentData && state.currentData.beatmaps) || [];
      if (!isNaN(idx) && bms[idx]) {
        $("calc-beatmap").value = bms[idx].beatmap_id;
        $("calc-stars").value = bms[idx].stars;
        $("calc-objects").value = bms[idx].objects;
        renderLocalPlaraCards(bms[idx].stars, bms[idx].objects, "Loaded preset beatmap #" + bms[idx].beatmap_id);
      }
    });
    $("calc-mods").addEventListener("click", function (e) {
      var btn = e.target.closest(".filter-chip");
      if (!btn) return;
      var mod = btn.getAttribute("data-mod");
      state.calcMods[mod] = !state.calcMods[mod];
      btn.classList.toggle("is-selected", state.calcMods[mod]);
      btn.setAttribute("aria-pressed", state.calcMods[mod] ? "true" : "false");
      renderLocalPlaraCards();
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
        $("footer-meta").textContent = "Snapshot " + (meta.generated_at || "").replace("T", " ").replace("Z", " UTC");
        renderHistoricTable();
        renderViewTabs();
        var initRw = getRework(state.reworkId) || meta.reworks[0];
        selectRework(initRw.id, state.mode);
        renderLocalPlaraCards();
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
