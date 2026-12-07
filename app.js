/* Hamza Signals — public GitHub Pages mirror (no backend).
   Hash routes: #/ (dashboard) #/tf/<TF> #/history #/performance #/signal/<id>
   Data comes from a single same-origin data.json, refreshed by the engine
   every ~5 minutes and polled here every 10 s. Sound + in-app Notification
   on new signals while the page is open. No Web Push on this public page
   (no backend) — Telegram alerts are the backup. No external libs. */
"use strict";

const SYMBOLS = ["EURUSD", "GBPUSD", "USDJPY", "AUDUSD", "USDCAD", "NZDUSD", "USDCHF", "XAUUSD"];
const TFS = ["M1", "M5", "M15", "M30", "H1", "H4"];
const DEC = { USDJPY: 3, XAUUSD: 2 };
const POLL_MS = 10000;
const $ = (s) => document.querySelector(s);
const view = $("#view");

let DATA = null;            // whole data.json payload
let latestSignals = [];     // DATA.signals, newest first
let prices = {};            // DATA.prices.symbols
let knownIds = new Set();
let soundOn = (localStorage.getItem("hs-sound") || "on") === "on";
let notifyOn = localStorage.getItem("hs-notify") === "on";
let deferredInstall = null;
let audioCtx = null;
let pollTimer = null;

/* ---------- helpers ---------- */
function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function dec(sym) { return DEC[sym] || 5; }
function fmtPrice(sym, v) {
  if (v == null || v === "" || isNaN(v)) return "—";
  return Number(v).toFixed(dec(sym));
}
function relTime(iso) {
  if (!iso) return "";
  const t = new Date(iso).getTime();
  if (isNaN(t)) return String(iso);
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  if (s < 60) return s + "s ago";
  if (s < 3600) return Math.floor(s / 60) + "m ago";
  if (s < 86400) return Math.floor(s / 3600) + "h ago";
  return Math.floor(s / 86400) + "d ago";
}
function scoreClass(score) {
  return score >= 8 ? "high" : (score >= 6 ? "mod" : "low");
}
function dirBadge(sig) {
  if (sig.direction === "BUY") return '<span class="badge buy">BUY</span>';
  if (sig.direction === "SELL") return '<span class="badge sell">SELL</span>';
  return '<span class="badge no">NO TRADE</span>';
}

/* ---------- data loading ---------- */
async function loadData() {
  const r = await fetch("data.json?ts=" + Date.now(), { cache: "no-store" });
  if (!r.ok) throw new Error("data.json -> " + r.status);
  const d = await r.json();
  const isFirstLoad = knownIds.size === 0;
  const fresh = [];
  for (const s of (d.signals || [])) {
    if (!knownIds.has(s.id)) fresh.push(s);
  }
  DATA = d;
  latestSignals = d.signals || [];
  prices = (d.prices && d.prices.symbols) || {};
  for (const s of fresh) knownIds.add(s.id);
  if (isFirstLoad) { updatePill(); return d; } // never toast the backlog on first load
  // Newest first in the file; notify oldest-first so the latest stays on top.
  fresh.sort((a, b) => String(a.timestamp || "").localeCompare(String(b.timestamp || "")));
  for (const s of fresh) {
    if (s.direction === "BUY" || s.direction === "SELL") onNewSignal(s);
  }
  updatePill();
  return d;
}
function updatePill() {
  const pill = $("#connPill");
  if (!DATA) { pill.textContent = "connecting…"; pill.className = "pill"; return; }
  const age = DATA.generated_at ? relTime(DATA.generated_at) : "";
  pill.textContent = "updated " + (age || "just now") + " · polls every 10s";
  pill.className = "pill live";
}
async function pollOnce() {
  try {
    await loadData();
    const route = currentRoute();
    if (route === "") renderDashboard();
  } catch (e) {
    const pill = $("#connPill");
    pill.textContent = "update failed — retrying…";
    pill.className = "pill poll";
  }
}

/* ---------- signal card ---------- */
function signalCard(sig, opts) {
  opts = opts || {};
  const reasons = (sig.reasons || "").split(" | ").filter(Boolean);
  const rr = sig.risk_reward != null ? Number(sig.risk_reward).toFixed(1) + "R" : "—";
  const outcome = sig.outcome ? (
    `<div class="meta">Outcome: <b>${esc(sig.outcome.outcome)}</b> ` +
    `<span class="num">${sig.outcome.r_multiple > 0 ? "+" : ""}${sig.outcome.r_multiple}R</span></div>`) : "";
  return `<article class="card clickable" data-sid="${esc(sig.id)}">
    <h3><span class="sym">${esc(sig.symbol)}</span> ${dirBadge(sig)}
      <span class="badge score">${sig.score}/10</span>
      <span class="badge">${esc(sig.timeframe)}</span>
      ${sig.status === "ACTIVE" ? '<span class="badge active">ACTIVE</span>' : ""}
    </h3>
    <div class="meta">${esc(sig.classification || "")} &middot; ${esc(sig.htf_trend || "")}</div>
    <div class="scorebar"><i class="${scoreClass(sig.score)}" style="width:${(sig.score || 0) * 10}%"></i></div>
    <div class="kv">
      <div><span>Entry</span><b>${fmtPrice(sig.symbol, sig.entry_low)}${sig.entry_high !== sig.entry_low ? " – " + fmtPrice(sig.symbol, sig.entry_high) : ""}</b></div>
      <div><span>Stop loss</span><b class="sell">${fmtPrice(sig.symbol, sig.stop_loss)}</b></div>
      <div><span>TP1</span><b class="buy">${fmtPrice(sig.symbol, sig.tp1)}</b></div>
      <div><span>TP2</span><b class="buy">${fmtPrice(sig.symbol, sig.tp2)}</b></div>
      <div><span>TP3</span><b class="buy">${fmtPrice(sig.symbol, sig.tp3)}</b></div>
      <div><span>Risk:Reward</span><b>${rr}</b></div>
    </div>
    ${outcome}
    ${opts.full && reasons.length ? `<ul class="reasons">${reasons.map((r) => "<li>" + esc(r) + "</li>").join("")}</ul>` : ""}
    ${sig.invalidation ? `<div class="meta">Invalidation: ${esc(sig.invalidation)}</div>` : ""}
    ${sig.expiry ? `<div class="meta">Expires: ${esc(sig.expiry)}</div>` : ""}
    <div class="time">${esc(sig.timestamp_local || sig.timestamp || "")} &middot; ${relTime(sig.timestamp)} &middot; ${esc(sig.strategy || "")}</div>
  </article>`;
}

/* ---------- sound ---------- */
function beep(dir) {
  if (!soundOn) return;
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === "suspended") audioCtx.resume();
    const freq = dir === "BUY" ? 880 : (dir === "SELL" ? 440 : 660);
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.type = "sine"; o.frequency.value = freq;
    g.gain.setValueAtTime(0.12, audioCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.22);
    o.connect(g); g.connect(audioCtx.destination);
    o.start(); o.stop(audioCtx.currentTime + 0.24);
  } catch (e) { /* audio unavailable */ }
}

/* ---------- toast + notify ---------- */
function toast(sig) {
  const box = $("#toasts");
  const el = document.createElement("div");
  el.className = "toast " + (sig.direction === "SELL" ? "sell" : (sig.direction === "BUY" ? "" : "no"));
  el.innerHTML = `<b>${esc(sig.direction)} ${esc(sig.symbol)} ${esc(sig.timeframe)}</b> — score ${sig.score}/10, entry ${fmtPrice(sig.symbol, sig.entry_low)}, SL ${fmtPrice(sig.symbol, sig.stop_loss)}`;
  el.onclick = () => { location.hash = "#/signal/" + sig.id; el.remove(); };
  box.appendChild(el);
  setTimeout(() => el.remove(), 9000);
  while (box.children.length > 3) box.firstChild.remove();
}
function notify(sig) {
  if (!notifyOn || Notification.permission !== "granted") return;
  try {
    new Notification(`${sig.direction} ${sig.symbol} ${sig.timeframe} — Hamza Signals`, {
      body: `Score ${sig.score}/10 · Entry ${fmtPrice(sig.symbol, sig.entry_low)} · SL ${fmtPrice(sig.symbol, sig.stop_loss)} · TP1 ${fmtPrice(sig.symbol, sig.tp1)}`,
      tag: sig.id,
      icon: "icon.svg"
    });
  } catch (e) { /* notifications blocked */ }
}
function onNewSignal(sig) {
  toast(sig);
  beep(sig.direction);
  notify(sig);
  const route = currentRoute();
  if (route === "" || route.startsWith("tf/") || route === "history") render();
}

/* ---------- router ---------- */
function currentRoute() {
  return (location.hash || "#/").replace(/^#\/?/, "");
}
window.addEventListener("hashchange", render);
document.addEventListener("click", (e) => {
  const card = e.target.closest("[data-sid]");
  if (card) location.hash = "#/signal/" + card.dataset.sid;
});

async function render() {
  const route = currentRoute();
  document.querySelectorAll("#nav a").forEach((a) => {
    a.classList.toggle("active", a.dataset.route === route ||
      (route === "" && a.dataset.route === "") ||
      (route.startsWith("tf/") && a.dataset.route === route));
  });
  if (!DATA) {
    try { await loadData(); } catch (e) {
      view.innerHTML = `<p class="empty">Could not load data (${esc(e.message)}). Check your connection and reload.</p>`;
      return;
    }
  }
  try {
    if (route === "" ) renderDashboard();
    else if (route.startsWith("tf/")) renderTimeframe(route.split("/")[1]);
    else if (route === "history") renderHistory();
    else if (route === "performance") renderPerformance();
    else if (route.startsWith("signal/")) renderSignal(route.split("/")[1]);
    else view.innerHTML = '<p class="empty">Unknown page.</p>';
  } catch (e) {
    view.innerHTML = `<p class="empty">Could not load data (${esc(e.message)}).</p>`;
  }
}

/* ---------- views ---------- */
function renderDashboard() {
  const sigs = latestSignals;
  const openActive = sigs.filter((s) => s.status === "ACTIVE" && s.direction !== "NO_TRADE");
  const latestBySym = {};
  for (const s of sigs) if (!latestBySym[s.symbol]) latestBySym[s.symbol] = s;

  let html = `<h1>Dashboard</h1>
  <p class="sub">Live prices &amp; latest signal per pair. New signals arrive automatically — no refresh needed. Data refreshes about every 5 minutes.</p>
  <div class="warn"><strong>Research only.</strong> SC-06 has no demonstrated edge out-of-sample. Scores are confluence scores, not win probabilities. Never trade real money on these signals.</div>`;

  html += `<h2>Open active signals (${openActive.length})</h2>`;
  html += openActive.length
    ? `<div class="grid">${openActive.slice(0, 8).map((s) => signalCard(s)).join("")}</div>`
    : `<p class="empty">No open ACTIVE signals right now. NO TRADE is a valid outcome.</p>`;

  html += `<h2>All pairs</h2><div class="grid">`;
  for (const sym of SYMBOLS) {
    const p = prices[sym] || {};
    const ls = latestBySym[sym];
    const trend = p.h1_trend ? (p.h1_trend === "uptrend" ? "🟢 Uptrend" : (p.h1_trend === "downtrend" ? "🔴 Downtrend" : "⚪ Range")) : "—";
    html += `<div class="card">
      <h3><span class="sym">${sym}</span></h3>
      <div class="price" id="price-${sym}">${p.price != null ? fmtPrice(sym, p.price) : "—"}</div>
      <div class="meta">H1 trend: <b>${trend}</b> &middot; RSI ${p.h1_rsi ?? "—"} &middot; ADX ${p.h1_adx ?? "—"}</div>
      <div class="meta">Data: <b>${p.fresh === false ? "⚠ " + esc(p.status || "STALE") : "🟢 FRESH"}</b>${p.last_bar_utc ? " &middot; " + esc(p.last_bar_utc) : ""}</div>
      ${ls ? `<div style="margin-top:9px">${dirBadge(ls)} <span class="badge score">${ls.score}/10</span> <span class="badge">${esc(ls.timeframe)}</span></div>
      <div class="meta">Latest: ${esc(ls.timestamp_local || "")} (${relTime(ls.timestamp)}) — <a href="#/signal/${esc(ls.id)}">details</a></div>`
        : `<div class="meta" style="margin-top:9px">No signal yet.</div>`}
    </div>`;
  }
  html += `</div>`;
  html += `<h2>Latest signals</h2><div class="grid">${sigs.slice(0, 6).map((s) => signalCard(s)).join("")}</div>`;
  if (DATA && DATA.generated_at) {
    html += `<p class="sub" style="margin-top:12px">Data generated ${esc(DATA.generated_at)} UTC &middot; engine ${DATA.monitor_running ? "running" : "NOT RUNNING"}${DATA.last_scan ? " &middot; last scan " + esc(DATA.last_scan) : ""}.</p>`;
  }
  view.innerHTML = html;
}

function renderTimeframe(tf) {
  if (!TFS.includes(tf)) { view.innerHTML = '<p class="empty">Unknown timeframe.</p>'; return; }
  const sigs = latestSignals.filter((s) => s.timeframe === tf).slice(0, 50);
  view.innerHTML = `<h1>${tf} signals</h1>
  <p class="sub">Newest first. BUY / SELL / NO TRADE as the engine scores them.</p>
  ${sigs.length ? `<div class="grid">${sigs.map((s) => signalCard(s)).join("")}</div>` : '<p class="empty">No signals on this timeframe yet.</p>'}`;
}

let histFilters = { symbol: "", timeframe: "", direction: "", offset: 0 };
function filteredHistory() {
  return latestSignals.filter((s) =>
    (!histFilters.symbol || s.symbol === histFilters.symbol) &&
    (!histFilters.timeframe || s.timeframe === histFilters.timeframe) &&
    (!histFilters.direction || s.direction === histFilters.direction));
}
function renderHistory() {
  const all = filteredHistory();
  const sigs = all.slice(0, 50 + histFilters.offset);
  const sel = (name, opts, cur) =>
    `<select id="f-${name}"><option value="">${name === "symbol" ? "All pairs" : (name === "timeframe" ? "All timeframes" : "All directions")}</option>` +
    opts.map((o) => `<option ${o === cur ? "selected" : ""}>${o}</option>`).join("") + `</select>`;
  view.innerHTML = `<h1>Signal history</h1>
  <p class="sub">Every recent signal the engine generated, newest first — including NO TRADE records. This public page keeps the latest ${latestSignals.length} signals.</p>
  <div class="filters">
    ${sel("symbol", SYMBOLS, histFilters.symbol)}
    ${sel("timeframe", TFS, histFilters.timeframe)}
    ${sel("direction", ["BUY", "SELL", "NO_TRADE"], histFilters.direction)}
    <button class="btn" id="histMore" ${sigs.length >= all.length ? "disabled" : ""}>Load more</button>
  </div>
  <div class="grid" id="histGrid">${sigs.map((s) => signalCard(s)).join("") || '<p class="empty">No signals match.</p>'}</div>`;
  ["symbol", "timeframe", "direction"].forEach((n) => {
    document.getElementById("f-" + n).onchange = (e) => {
      histFilters[n] = e.target.value; histFilters.offset = 0; renderHistory();
    };
  });
  document.getElementById("histMore").onclick = () => {
    histFilters.offset += 50;
    renderHistory();
  };
}

function renderPerformance() {
  const perf = DATA.performance || {};
  const bt = DATA.backtest || {};
  const v = (x, suffix) => (x == null ? "—" : x + (suffix || ""));
  const oos = bt.headline_out_of_sample || [];
  view.innerHTML = `<h1>Performance</h1>
  <p class="sub">Paper signals only. Unresolved signals are never counted as wins or losses.</p>
  <div class="warn"><strong>Honest verdict:</strong> ${esc(bt.verdict || "")}</div>
  <div class="stats">
    <div class="stat"><div class="lbl">Resolved trades</div><div class="val">${perf.resolved_trades}</div></div>
    <div class="stat"><div class="lbl">Win rate</div><div class="val">${v(perf.win_rate, "%")}</div></div>
    <div class="stat"><div class="lbl">Expectancy</div><div class="val ${perf.expectancy_r > 0 ? "green" : (perf.expectancy_r < 0 ? "red" : "")}">${v(perf.expectancy_r, " R")}</div></div>
    <div class="stat"><div class="lbl">Profit factor</div><div class="val">${v(perf.profit_factor)}</div></div>
    <div class="stat"><div class="lbl">Total R</div><div class="val ${perf.total_r > 0 ? "green" : (perf.total_r < 0 ? "red" : "")}">${v(perf.total_r, " R")}</div></div>
    <div class="stat"><div class="lbl">Max drawdown</div><div class="val ${perf.max_drawdown_r < 0 ? "red" : ""}">${v(perf.max_drawdown_r, " R")}</div></div>
    <div class="stat"><div class="lbl">Open ACTIVE</div><div class="val">${perf.unresolved_active}</div></div>
  </div>
  <h2>By pair</h2>
  <div class="table-wrap"><table><tr><th>Pair</th><th class="num">Trades</th><th class="num">Wins</th><th class="num">Win%</th><th class="num">Total R</th></tr>
  ${Object.entries(perf.by_pair || {}).map(([k, x]) => `<tr><td>${esc(k)}</td><td class="num">${x.trades}</td><td class="num">${x.wins}</td><td class="num">${x.trades ? Math.round(x.wins / x.trades * 1000) / 10 + "%" : "—"}</td><td class="num">${x.r}</td></tr>`).join("") || '<tr><td colspan="5">No resolved trades yet.</td></tr>'}
  </table></div>
  <h2>By timeframe</h2>
  <div class="table-wrap"><table><tr><th>Timeframe</th><th class="num">Trades</th><th class="num">Wins</th><th class="num">Win%</th><th class="num">Total R</th></tr>
  ${Object.entries(perf.by_timeframe || {}).map(([k, x]) => `<tr><td>${esc(k)}</td><td class="num">${x.trades}</td><td class="num">${x.wins}</td><td class="num">${x.trades ? Math.round(x.wins / x.trades * 1000) / 10 + "%" : "—"}</td><td class="num">${x.r}</td></tr>`).join("") || '<tr><td colspan="5">No resolved trades yet.</td></tr>'}
  </table></div>
  <h2>Recently resolved</h2>
  <div class="table-wrap"><table><tr><th>Pair</th><th>Dir</th><th>TF</th><th>Outcome</th><th class="num">R</th></tr>
  ${(perf.recent_resolved || []).slice(0, 15).map((r) => `<tr><td>${esc(r.symbol)}</td><td>${esc(r.direction)}</td><td>${esc(r.timeframe)}</td><td>${esc(r.outcome)}</td><td class="num">${r.r_multiple > 0 ? "+" : ""}${r.r_multiple}</td></tr>`).join("") || '<tr><td colspan="5">Nothing resolved yet.</td></tr>'}
  </table></div>
  <h2>Backtest — ${esc(bt.strategy || "")} (out-of-sample)</h2>
  <p class="sub">Chronological replay, closed-bar signals only, spread + slippage charged. Read the out-of-sample rows first.</p>
  <div class="table-wrap"><table><tr><th>Symbol</th><th>TF</th><th class="num">Trades</th><th class="num">Win%</th><th class="num">Expectancy</th><th class="num">Profit factor</th><th class="num">Total R</th><th class="num">Max DD</th></tr>
  ${oos.map((r) => `<tr><td>${esc(r.symbol)}</td><td>${esc(r.timeframe)}</td><td class="num">${r.trades}</td><td class="num">${r.win_rate == null ? "—" : r.win_rate + "%"}</td><td class="num">${r.expectancy_r == null ? "—" : r.expectancy_r + " R"}</td><td class="num">${r.profit_factor == null ? "—" : r.profit_factor}</td><td class="num">${r.total_r} R</td><td class="num">${r.max_drawdown_r} R</td></tr>`).join("")}
  </table></div>
  ${bt.interpretation ? `<p class="sub" style="margin-top:10px">${esc(bt.interpretation)}</p>` : ""}`;
}

function renderSignal(id) {
  const sig = latestSignals.find((s) => String(s.id) === String(id));
  if (!sig) { view.innerHTML = '<p class="empty">Signal not found (this page keeps the latest signals only).</p>'; return; }
  view.innerHTML = `<h1>${esc(sig.symbol)} — ${esc(sig.direction)}</h1>
  <p class="sub"><a href="#/tf/${esc(sig.timeframe)}">← Back to ${esc(sig.timeframe)}</a> &middot; <a href="#/history">History</a></p>
  <div class="grid">${signalCard(sig, { full: true })}</div>
  <h2>How to read this</h2>
  <p class="sub">Entry is a zone between the two prices shown. The trade is invalid if price closes beyond the invalidation level. Targets are staged exits: one third at each TP. Expiry is shown above — an expired signal is not traded.</p>`;
}

/* ---------- sound / notify / install ---------- */
function syncToggles() {
  const sb = $("#soundBtn");
  sb.textContent = soundOn ? "🔔 Sound on" : "🔕 Sound off";
  sb.classList.toggle("on", soundOn);
  const nb = $("#notifyBtn");
  nb.textContent = notifyOn ? "📲 Notify on" : "📲 Notify off";
  nb.classList.toggle("on", notifyOn);
  nb.disabled = !("Notification" in window);
  nb.title = "In-app notifications while this page is open. Background push is not available on this public page — Telegram alerts are the backup.";
}
$("#soundBtn").onclick = () => {
  soundOn = !soundOn;
  localStorage.setItem("hs-sound", soundOn ? "on" : "off");
  syncToggles();
  if (soundOn) beep("BUY");
};
$("#notifyBtn").onclick = async () => {
  if (notifyOn) {
    notifyOn = false;
    localStorage.setItem("hs-notify", "off");
    syncToggles();
    return;
  }
  if (Notification.permission === "default") await Notification.requestPermission();
  if (Notification.permission !== "granted") { alert("Notifications are blocked. Allow them in the browser site settings, then try again."); return; }
  notifyOn = true;
  localStorage.setItem("hs-notify", "on");
  syncToggles();
  new Notification("Hamza Signals", { body: "In-app alerts enabled. You will be notified of new BUY/SELL signals while this page is open.", icon: "icon.svg" });
};
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredInstall = e;
  $("#installBtn").hidden = false;
});
$("#installBtn").onclick = async () => {
  if (!deferredInstall) return;
  deferredInstall.prompt();
  await deferredInstall.userChoice;
  deferredInstall = null;
  $("#installBtn").hidden = true;
};

/* ---------- boot ---------- */
(async function boot() {
  if ("serviceWorker" in navigator) {
    try { await navigator.serviceWorker.register("sw.js"); } catch (e) { /* offline use limited */ }
  }
  syncToggles();
  try { await loadData(); } catch (e) { /* render() shows the error */ }
  await render();
  pollTimer = setInterval(pollOnce, POLL_MS);
  document.addEventListener("click", () => { if (audioCtx && audioCtx.state === "suspended") audioCtx.resume(); }, { once: true });
})();
