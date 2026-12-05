/* 골프날씨 — static single-page app. Data: data/courses.json, data/meta.json, data/fc/{id}.json, reliability.json */
(function () {
  "use strict";
  const $ = (s, el) => (el || document).querySelector(s);
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const app = $("#app");
  const CHO = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ", DOW = "일월화수목금토";
  const MODELS = [["blend", "추천(블렌드)"], ["icon", "독일 ICON"], ["ifs", "유럽 ECMWF"], ["aifs", "유럽 AI"], ["ukmo", "영국 UKMO"], ["gfs", "미국 GFS"], ["kma", "기상청"]];
  const FULL = { icon: "DWD ICON (독일)", blend: "블렌드 (5개 모델 성적 가중)", ifs: "ECMWF IFS (유럽)", aifs: "ECMWF AIFS (유럽, AI)", ukmo: "UKMO (영국)", gfs: "NCEP GFS (미국)", kma: "기상청 단기예보" };
  const VOTERS = ["icon", "ifs", "aifs", "gfs", "ukmo"];
  const ROUND_H = 5, WET_MM = 0.5;

  // ---------------- storage (per device)
  const store = {
    get(k, d) { try { const v = localStorage.getItem("gw." + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem("gw." + k, JSON.stringify(v)); } catch (e) { /* private mode */ } }
  };
  const S = { courses: [], byId: new Map(), meta: null, rel: null, model: store.get("model2", "blend"), tee: store.get("tee", 7), step: store.get("step", 3), date: null, fc: null, cur: null, hour: null, cache: new Map() };

  // ---------------- helpers
  const fmt = (v, n = 0) => v == null || Number.isNaN(v) ? "—" : v.toFixed(n);
  const mm = v => v == null || Number.isNaN(v) ? "—" : v < 0.1 ? "–" : v.toFixed(1) + "㎜";      // "–" = no rain
  const hh2 = h => String(h).padStart(2, "0");
  const tl = t => hh2(Math.floor(t)) + ":" + (t % 1 ? "30" : "00");                 // tee label 07:30
  const tcode = t => hh2(Math.floor(t)) + (t % 1 ? "30" : "");                       // tee in the URL: 07 or 0730
  const tparse = s => { const m = /^(\d{1,2})(?::?(\d{2}))?$/.exec(s || ""); if (!m) return null; const t = +m[1] + (+(m[2] || 0) >= 30 ? 0.5 : 0); return t >= 5 && t <= 19 ? t : null; };
  const TEES = []; for (let t = 5; t <= 19; t += 0.5) TEES.push(t);
  const dirName = d => d == null ? "" : ["북", "북동", "동", "남동", "남", "남서", "서", "북서"][Math.round(d / 45) % 8];
  const dow = d => new Date(d + "T12:00:00Z").getUTCDay();
  const dlabel = d => +d.slice(5, 7) + "/" + +d.slice(8, 10) + " (" + DOW[dow(d)] + ")";
  const todayKST = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
  const norm = s => s.toLowerCase().replace(/\s+/g, "");
  // Hangul initial consonants of a string (other characters kept as they are)
  const choOf = s => [...s].map(ch => { const k = ch.charCodeAt(0) - 0xac00; return k >= 0 && k < 11172 ? CHO[Math.floor(k / 588)] : ch; }).join("");
  // Course-type suffixes people type at the end of a name; the data's search key (c.norm) already has them removed.
  const SUFFIX = /(컨트리클럽|골프클럽|골프앤리조트|골프&리조트|골프리조트|골프장|골프코스|리조트|클럽|골프|c\.?c\.?|g\.?c\.?|cc|gc|countryclub|golfclub|golf|club|resort)+$/;
  const CHO_SUFFIX = /(ㅋㅌㄹㅋㄹ|ㄱㅍㅋㄹ|ㄱㅍㅇㄹㅈㅌ|ㄱㅍㅈ|ㄹㅈㅌ|ㅋㄹ|ㄱㅍ)+$/;
  // Display name: one spelling for the CC / GC marks ("남서울cc", "경남C.C" → "남서울CC", "경남CC")
  const dname = n => String(n).replace(/(^|[^A-Za-z])([cg])\.?\s?c\.?(?![A-Za-z])/gi, (m, a, b) => a + b.toUpperCase() + "C").replace(/\s*&\s*/g, "&").trim();
  // "성남시분당구" → "성남시 분당구"
  const sgg = s => String(s || "").replace(/^(\S+?시)(\S+[구군])$/, "$1 $2");
  const place = c => c.sido + " " + sgg(c.sigungu);
  function wx(code, p, hour) {
    const wet = (p != null && p >= 0.1) || (code >= 51 && code < 70) || (code >= 80 && code < 83) || code >= 95, snow = code >= 71 && code < 78;
    const night = hour != null && (hour < 6 || hour >= 19);
    return PX.icon(snow ? "snow" : wet ? "rain" : code === 0 || code == null ? (night ? "moon" : "sun") : code <= 2 ? (night ? "partn" : "part") : "cloud");
  }
  // ---------------- pixel art (same style as icon.svg / tools/make_icon.py): weather icons and the golf-ball mascot
  const PX = (() => {
    const grid = n => Array.from({ length: n }, () => Array(n).fill(null));
    const put = (G, x, y, c) => { if (y >= 0 && y < G.length && x >= 0 && x < G.length) G[y][x] = c; };
    const disc = (n, cx, cy, r) => { const o = []; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) o.push([x, y]); return o; };
    const rect = (x0, y0, x1, y1) => { const o = []; for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) o.push([x, y]); return o; };
    function shape(G, pts, fill, line) {
      const k = new Set(pts.map(([x, y]) => x + "," + y));
      pts.forEach(([x, y]) => put(G, x, y, fill));
      if (line) pts.forEach(([x, y]) => [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dy]) => { if (!k.has((x + dx) + "," + (y + dy))) put(G, x + dx, y + dy, line); }));
    }
    function svg(G, cls, label) {
      let s = ""; G.forEach((row, y) => { for (let x = 0; x < row.length;) { const c = row[x]; let w = 1; while (x + w < row.length && row[x + w] === c) w++; if (c) s += '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="1" fill="' + c + '"/>'; x += w; } });
      return '<svg class="' + cls + '" viewBox="0 0 ' + G.length + " " + G.length + '" shape-rendering="crispEdges" role="img" aria-label="' + label + '">' + s + "</svg>";
    }
    const N = 16, Y = "#ffcf33", O = "#ef9f00", K = "#5a3a10", P = "#ff9a7a";
    function sun(G, cx, cy, r, face) {
      shape(G, disc(N, cx, cy, r), Y, O);
      const d = Math.round(r + 2.4); [[0, -d], [0, d], [-d, 0], [d, 0]].forEach(([dx, dy]) => put(G, Math.round(cx + dx), Math.round(cy + dy), Y));
      const e = Math.round(r * 0.72) + 1; [[-e, -e], [e, e], [e, -e], [-e, e]].forEach(([dx, dy]) => put(G, Math.round(cx + dx), Math.round(cy + dy), Y));
      if (face) { const x = Math.round(cx), y = Math.round(cy); [[x - 2, y - 1], [x + 1, y - 1], [x - 2, y + 1], [x - 1, y + 2], [x, y + 2], [x + 1, y + 1]].forEach(([a, b]) => put(G, a, b, K)); put(G, x - 3, y + 1, P); put(G, x + 2, y + 1, P); }
    }
    function cloud(G, oy, fill, line, face) {
      shape(G, disc(N, 5, 9 + oy, 2.6).concat(disc(N, 8.6, 7 + oy, 3.3), disc(N, 12, 9.3 + oy, 2.4), rect(3, 9 + oy, 13, 11 + oy)), fill, line);
      if (face) { put(G, 6, 9 + oy, K); put(G, 10, 9 + oy, K); put(G, 7, 10 + oy, K); put(G, 8, 10 + oy, K); put(G, 9, 10 + oy, K); put(G, 5, 10 + oy, P); put(G, 11, 10 + oy, P); }
    }
    function moon(G, cx, cy, r) {
      const cut = new Set(disc(N, cx + r * 0.55, cy - r * 0.45, r * 0.82).map(([x, y]) => x + "," + y));
      shape(G, disc(N, cx, cy, r).filter(([x, y]) => !cut.has(x + "," + y)), "#ffe58a", "#d9a93a");
      put(G, Math.round(cx - r * 0.45), Math.round(cy + r * 0.1), P);
    }
    const cache = new Map();
    function icon(kind) {
      if (cache.has(kind)) return cache.get(kind);
      const G = grid(N), W = "#ffffff", B = "#a9c8e2", GR = "#e3e9ee", GL = "#93a5b3";
      if (kind === "sun") sun(G, 7.5, 7.5, 4.3, true);
      else if (kind === "moon") { moon(G, 8, 8, 5.2); put(G, 13, 3, "#ffe58a"); put(G, 2, 4, "#ffe58a"); put(G, 13, 12, "#ffe58a"); }
      else if (kind === "part") { sun(G, 5, 5, 3, false); cloud(G, 2, W, B, true); }
      else if (kind === "partn") { moon(G, 5, 5, 3.6); cloud(G, 2, W, B, true); }
      else if (kind === "cloud") cloud(G, 1, GR, GL, true);
      else if (kind === "rain") { cloud(G, -2, GR, GL, true); [[4, 13], [8, 12], [12, 13]].forEach(([x, y]) => { put(G, x, y, "#7fbdf7"); put(G, x, y + 1, "#2a78d6"); put(G, x - 1, y + 1, "#2a78d6"); put(G, x, y + 2, "#1f55b5"); put(G, x - 1, y + 2, "#1f55b5"); }); }
      else if (kind === "snow") { cloud(G, -2, W, B, true); [[4, 13], [8, 12], [12, 13]].forEach(([x, y]) => { put(G, x, y, "#8cc4f2"); put(G, x - 1, y + 1, "#8cc4f2"); put(G, x + 1, y + 1, "#8cc4f2"); put(G, x, y + 2, "#8cc4f2"); put(G, x, y + 1, W); }); }
      const lab = { sun: "맑음", moon: "맑은 밤", part: "구름 조금", partn: "구름 조금", cloud: "흐림", rain: "비", snow: "눈" }[kind];
      const out = svg(G, "wx px", lab); cache.set(kind, out); return out;
    }
    // golf-ball mascot, 24 px: moods sunny (sunglasses), rainy (umbrella), windy (squint + wind lines), mixed, hello
    function ball(mood) {
      const key = "b" + mood; if (cache.has(key)) return cache.get(key);
      const M = 24, G = grid(M), cx = 12, cy = 13;
      shape(G, disc(M, cx, cy, 9.3), "#ffffff", "#7f948a");
      [[6, 9], [17, 8], [5, 14], [19, 14], [8, 20], [16, 20], [12, 6], [12, 21]].forEach(([x, y]) => put(G, x, y, "#d6e0db"));
      [[6, 7], [7, 6], [8, 5]].forEach(([x, y]) => put(G, x, y, "#eef3f0"));
      const smile = () => [[9, 16], [10, 17], [11, 17], [12, 17], [13, 17], [14, 16]].forEach(([x, y]) => put(G, x, y, K));
      const blush = () => { put(G, 7, 15, P); put(G, 8, 15, P); put(G, 15, 15, P); put(G, 16, 15, P); };
      if (mood === "sunny") { for (let x = 7; x <= 16; x++) put(G, x, 12, "#1f2a1a"); [[8, 13], [9, 13], [10, 13], [13, 13], [14, 13], [15, 13]].forEach(([x, y]) => put(G, x, y, "#1f2a1a")); put(G, 8, 12, "#5d7a8c"); put(G, 13, 12, "#5d7a8c"); smile(); blush(); }
      else if (mood === "rainy") {
        [[9, 13], [14, 13]].forEach(([x, y]) => put(G, x, y, K)); [[10, 17], [11, 16], [12, 16], [13, 17]].forEach(([x, y]) => put(G, x, y, K)); blush();
        const can = []; for (let y = 1; y <= 4; y++) for (let x = 12 - y * 2 - 1; x <= 12 + y * 2; x++) can.push([x, y + 1]);
        shape(G, can, "#ff5c5c", "#c63b3b"); for (let y = 6; y <= 6; y++) put(G, 12, y, "#5a3a10"); put(G, 6, 3, "#ff8f8f");
        [[2, 9], [3, 11], [21, 10], [20, 12], [22, 14]].forEach(([x, y]) => put(G, x, y, "#2a78d6"));
      } else if (mood === "windy") {
        [[8, 12], [9, 13], [8, 14], [15, 12], [14, 13], [15, 14]].forEach(([x, y]) => put(G, x, y, K)); [[10, 17], [11, 17], [12, 17], [13, 17]].forEach(([x, y]) => put(G, x, y, K)); blush();
        [[0, 8, 4], [1, 12, 3], [0, 18, 4]].forEach(([x, y, w]) => { for (let k = 0; k < w; k++) put(G, x + k, y, "#7fbdf7"); });
        [[19, 6, 4], [20, 22, 3]].forEach(([x, y, w]) => { for (let k = 0; k < w; k++) put(G, x + k, y, "#7fbdf7"); });
      } else if (mood === "mixed") { [[9, 13], [14, 13]].forEach(([x, y]) => put(G, x, y, K)); [[10, 17], [11, 17], [12, 17], [13, 17]].forEach(([x, y]) => put(G, x, y, K)); blush(); shape(G, disc(M, 18, 4, 2).concat(disc(M, 21, 3.5, 2.3), [[17, 6], [22, 6]]), "#e3e9ee", "#93a5b3"); }
      else { [[9, 12], [9, 13], [14, 12], [14, 13]].forEach(([x, y]) => put(G, x, y, K)); smile(); blush(); for (let y = 2; y <= 6; y++) put(G, 19, y, "#ffffff"); shape(G, [[20, 2], [21, 2], [22, 2], [20, 3], [21, 3], [20, 4]], "#ff5c5c"); }
      const out = svg(G, "ball", ""); cache.set(key, out); return out;
    }
    return { icon, ball };
  })();
  const mascot = (mood, cls) => '<span class="mascot ' + (cls || "") + '" aria-hidden="true">' + PX.ball(mood) + "</span>";
  const loadingHtml = msg => '<div class="loading">' + mascot("hello", "bounce") + '<p class="muted">' + msg + "</p></div>";
  async function getFc(id) {
    if (S.cache.has(id)) return S.cache.get(id);
    const r = await fetch("data/fc/" + encodeURIComponent(id) + ".json"); if (!r.ok) throw new Error("fc");
    const j = await r.json(); S.cache.set(id, j); return j;
  }
  const dates = fc => [...new Set(fc.time.map(t => t.slice(0, 10)))];
  const idxOf = (fc, date) => fc.time.reduce((a, t, i) => (t.slice(0, 10) === date && a.push(i), a), []);
  function dayStats(fc, m, date) {
    const ix = idxOf(fc, date), pick = k => ix.map(i => m[k] ? m[k][i] : null).filter(v => v != null);
    const t = pick("t"), p = pick("p"), w = pick("w");
    const dayIx = ix.filter(i => { const h = +fc.time[i].slice(11, 13); return h >= 6 && h <= 18; });
    const wcs = dayIx.map(i => m.wc ? m.wc[i] : null).filter(v => v != null).sort((a, b) => a - b);
    const pd = dayIx.map(i => m.p[i]).filter(v => v != null).reduce((a, b) => a + b, 0);
    return { n: t.length, tmin: t.length ? Math.min(...t) : null, tmax: t.length ? Math.max(...t) : null, p: p.length ? p.reduce((a, b) => a + b, 0) : null, w: w.length ? Math.max(...w) : null,
      wc: wcs.length ? (pd >= 1 ? 61 : wcs[wcs.length >> 1]) : null };
  }
  // Round = tee .. tee + 5 h (tee may be on the half hour). Hourly rain p[i] is the hour ending at time[i];
  // a half-covered hour counts half.
  function roundStats(fc, m, date, tee) {
    const h0 = Math.floor(tee), i0 = fc.time.indexOf(date + "T" + String(h0).padStart(2, "0") + ":00"); if (i0 < 0) return null;
    const end = tee + ROUND_H, n = Math.ceil(end) - h0;
    const ix = []; for (let i = i0; i <= i0 + n && i < fc.time.length; i++) ix.push(i);
    const pick = k => ix.map(i => m[k] ? m[k][i] : null).filter(v => v != null);
    const t = pick("t"); if (!t.length) return null;
    const p = [], pw = [];
    ix.slice(1).forEach(i => { const he = h0 + (i - i0), wt = Math.min(he, end) - Math.max(he - 1, tee); if (wt > 0 && m.p[i] != null) { p.push(m.p[i]); pw.push(m.p[i] * wt); } });
    const w = pick("w"), g = pick("g"), ap = pick("ap");
    const wds = ix.map(i => [m.wd[i], m.w[i]]).filter(x => x[0] != null && x[1] != null);
    const x = wds.reduce((a, [d, s]) => a + s * Math.sin(d * Math.PI / 180), 0), y = wds.reduce((a, [d, s]) => a + s * Math.cos(d * Math.PI / 180), 0);
    return { p: pw.length ? pw.reduce((a, b) => a + b, 0) : null, pmax: p.length ? Math.max(...p) : null, tmin: Math.min(...t), tmax: Math.max(...t), ap: ap.length ? Math.min(...ap) : null,
      w: w.length ? w.reduce((a, b) => a + b, 0) / w.length : null, wmax: w.length ? Math.max(...w) : null, g: g.length ? Math.max(...g) : null,
      wd: wds.length ? (Math.atan2(x, y) * 180 / Math.PI + 360) % 360 : null };
  }
  function votes(fc, date, tee) {
    let wet = 0, n = 0;
    VOTERS.forEach(k => { const m = fc.models[k]; if (!m) return; const r = roundStats(fc, m, date, tee); if (!r || r.p == null) return; n++; if (r.p >= WET_MM) wet++; });
    return [wet, n];
  }
  // How much the models agree for this round: rain vote and spread of the mean round temperature.
  // One "how much to trust this" level (0 낮음, 1 보통, 2 높음): model agreement on rain and temperature,
  // the model's past score for this lead time, and how far ahead the date is.
  function trust(fc, date, tee, v, model) {
    const ts = VOTERS.map(k => fc.models[k] && roundStats(fc, fc.models[k], date, tee)).filter(Boolean).map(r => (r.tmin + r.tmax) / 2);
    const spread = ts.length >= 2 ? Math.max(...ts) - Math.min(...ts) : 0, split = Math.min(v[0], v[1] - v[0]);
    let lvl = split === 0 && spread <= 2 ? 2 : split >= 2 || spread > 4 ? 0 : 1;
    const lead = leadDay(date), rel = S.cur ? relFor(model, lead, regionOf(S.cur)) : null;
    if (rel && rel.r.stars <= 2) lvl = Math.min(lvl, 1); if (rel && rel.r.stars <= 1) lvl = 0;
    if (lead > 5) lvl = Math.min(lvl, 1); if (lead > 8) lvl = 0;
    return { lvl, label: ["낮음", "보통", "높음"][lvl], spread, rel, lead };
  }
  const leadDay = date => Math.max(1, Math.round((Date.parse(date + "T00:00:00Z") - Date.parse(todayKST() + "T00:00:00Z")) / 864e5) + 1);
  // next Saturday; on a Saturday afternoon the rounds are over, so the one after
  function nextSaturday(ds) { const t = todayKST(), late = new Date(Date.now() + 9 * 3600e3).getUTCHours() >= 14; return ds.find(d => dow(d) === 6 && !(late && d === t)) || ds.find(d => dow(d) === 6) || ds[0]; }

  // ---------------- search
  function search(raw, limit) {
    const q0 = norm(raw); if (!q0) return [];
    const choLike = [...q0].every(c => CHO.includes(c) || /[0-9a-z]/.test(c)) && [...q0].some(c => CHO.includes(c));
    const q = (choLike ? q0.replace(CHO_SUFFIX, "") : q0.replace(SUFFIX, "")) || q0;     // "남서울cc" → "남서울"
    const out = [];
    for (const c of S.courses) {
      let s = 0, hit = "";
      if (c.norm === q || c._full === q0) s = 100; else if (c.norm.startsWith(q) || c._full.startsWith(q0)) s = 90; else if (choLike && (c.cho.startsWith(q) || c._fcho.startsWith(q0))) s = 80;
      else if (c.norm.includes(q) || c._full.includes(q0)) s = 60; else if (choLike && (c.cho.includes(q) || c._fcho.includes(q0))) s = 50;
      else { const a = c.aliases.find(a => norm(a).includes(q0) || norm(a).replace(SUFFIX, "").includes(q)); if (a) { s = 55; hit = a; } else if (norm(c.sido + c.sigungu).includes(q0)) s = 20; }
      if (s) out.push({ s, c, hit });
    }
    out.sort((a, b) => b.s - a.s || a.c.name.localeCompare(b.c.name, "ko"));
    out.total = out.length; const r = out.slice(0, limit || 10); r.total = out.length; return r;
  }
  const itemHtml = (c, extra) => '<li><a class="item" href="#c/' + encodeURIComponent(c.id) + '"><span><b>' + esc(c.name) + "</b></span><small>" + esc(place(c)) + (extra ? " · " + esc(extra) : "") + "</small></a></li>";

  // ---------------- home
  const REGIONS = ["수도권", "강원", "충청", "영남", "호남", "제주"];
  // Round verdict for a course, date and tee (the shown model falls back like on the course page).
  function roundOf(fc, d, t) {
    const m = fc.models[viewModel(fc, d)], rs = m && roundStats(fc, m, d, t); if (!rs) return null;
    return { vd: verdict(fc, m, rs, votes(fc, d, t), d, t), rs };
  }
  const roundLink = (c, d, t) => "#c/" + encodeURIComponent(c.id) + "/" + d + "/" + tcode(t);
  const roundCard = (c, key, when) => '<a class="fav" href="#c/' + encodeURIComponent(c.id) + '" data-rc="' + esc(key) + '"><span class="rc-top"><b>' + esc(c.name) + '</b><small class="muted">' + esc(sgg(c.sigungu)) + "</small></span>" + (when ? '<span class="rc-when small">' + when + "</span>" : "") + '<span class="rc-body muted small">불러오는 중…</span></a>';
  async function fillRound(el, c, d, t) {
    const body = $(".rc-body", el); if (!body) return;
    try {
      const fc = await getFc(c.id), ds = dates(fc);
      if (!d || !ds.includes(d) || d < todayKST()) d = nextSaturday(ds);
      const r = roundOf(fc, d, t); el.href = roundLink(c, d, t);
      const w = $(".rc-when", el); if (w) w.textContent = dlabel(d) + " " + tl(t) + " 티업";
      if (!r) { body.textContent = "이 날은 예보가 아직 없어요"; return; }
      el.classList.add("v-" + r.vd.k);
      body.className = "rc-body";
      body.innerHTML = '<span class="rc-vd">' + r.vd.icon + " " + esc(r.vd.title) + '</span><span class="num small muted">강수 ' + (r.rs.p >= 0.1 ? r.rs.p.toFixed(1) + "㎜" : "없음") + " · " + fmt(r.rs.tmin) + "~" + fmt(r.rs.tmax) + "°" + (leadDay(d) > 8 ? " · 참고" : "") + "</span>";
    } catch (e) { body.textContent = "예보를 불러오지 못했어요"; }
  }
  const dist = (a, b, c, d) => { const r = Math.PI / 180, x = (d - b) * r * Math.cos((a + c) / 2 * r), y = (c - a) * r; return 6371 * Math.hypot(x, y); };
  function renderHome() {
    document.title = "골프날씨";
    const favs = store.get("favs", []).map(id => S.byId.get(id)).filter(Boolean), last = store.get("last", {});
    const rounds = store.get("rounds", []).filter(r => r.d >= todayKST() && S.byId.get(r.id)).sort((a, b) => a.d.localeCompare(b.d) || a.t - b.t);
    store.set("rounds", rounds);
    const rec = store.get("recent", []).map(id => S.byId.get(id)).filter(Boolean).filter(c => !favs.includes(c)).slice(0, 5);
    app.innerHTML = '<input class="search" id="q" type="search" placeholder="골프장 이름 또는 초성, 예: ㅂㅇㅋㄹㅋ" autocomplete="off" aria-label="골프장 검색">' +
      '<ul class="list" id="results"></ul><div id="home-rest" class="stack">' +
      (rounds.length ? '<section class="card"><h2>📌 내 라운드</h2><div class="fav-grid">' + rounds.map((r, i) => roundCard(S.byId.get(r.id), "r" + i, dlabel(r.d) + " " + tl(r.t) + " 티업")).join("") + "</div></section>" : "") +
      (favs.length ? '<section class="card"><h2>⭐ 즐겨찾기</h2><div class="fav-grid">' + favs.map((c, i) => roundCard(c, "f" + i, " ")).join("") + "</div></section>" : "") +
      '<section class="card"><h2>골프장 둘러보기</h2><div class="row"><button class="act near" id="near">📍 내 주변 골프장</button></div><ul class="list" id="near-list" hidden></ul>' +
      '<div class="chips wrap" role="group" aria-label="지역">' + REGIONS.map(r => '<button class="chip" data-region="' + r + '" aria-pressed="false">' + r + "</button>").join("") + '</div><ul class="list" id="reg-list" hidden></ul></section>' +
      '<section class="card" id="wkend"><h2>☂️ 이번 주말 비 소식</h2><div class="small muted" id="wk-body">불러오는 중…</div></section>' +
      (rec.length ? '<section class="card"><h2>최근 본 골프장</h2><ul class="list">' + rec.map(c => itemHtml(c)).join("") + "</ul></section>" : "") +
      (!favs.length && !rounds.length ? '<section class="card hello">' + mascot("sunny", "hello-ball") + '<div><h2>이렇게 써 보세요</h2><ul class="small"><li>골프장 이름이나 초성(<b>ㅂㅇㅋㄹㅋ</b>)으로 찾으세요.</li><li>날짜와 티업을 고르면 “비 와요?”에 한 줄로 답해 드려요.</li><li>☆ 즐겨찾기와 📌 내 라운드는 이 화면에 모여요.</li><li>앱처럼 설치하는 방법은 <a href="#info">안내</a>에 있어요.</li></ul></div></section>' : "") + "</div>";
    const q = $("#q"), res = $("#results");
    let all = false;
    const show = () => {
      const r = search(q.value, all ? 999 : 10); $("#home-rest").hidden = !!q.value.trim();
      res.innerHTML = r.length ? r.map(x => itemHtml(x.c, x.hit ? "다른 이름: " + x.hit : "")).join("") + (r.total > r.length ? '<li><button class="item more-btn" id="q-all">' + r.total + "곳 모두 보기 ›</button></li>" : "") : q.value.trim() ? '<li class="empty">' + mascot("mixed") + '<span class="muted small">찾는 골프장이 없어요. 이름의 일부나 초성으로 다시 찾아보세요.</span></li>' : "";
    };
    q.addEventListener("input", () => { all = false; show(); });
    res.addEventListener("click", ev => { if (ev.target.closest("#q-all")) { all = true; show(); } });
    rounds.forEach((r, i) => fillRound($('[data-rc="r' + i + '"]'), S.byId.get(r.id), r.d, r.t));
    favs.forEach((c, i) => { const l = last[c.id] || {}; fillRound($('[data-rc="f' + i + '"]'), c, l.d, l.t != null ? l.t : S.tee); });
    // near me
    $("#near").addEventListener("click", () => {
      const ul = $("#near-list"); ul.hidden = false; ul.innerHTML = '<li class="muted small">위치를 찾는 중…</li>';
      if (!navigator.geolocation) { ul.innerHTML = '<li class="muted small">이 브라우저는 위치를 쓸 수 없어요.</li>'; return; }
      navigator.geolocation.getCurrentPosition(pos => {
        const { latitude: la, longitude: lo } = pos.coords;
        const near = S.courses.map(c => [dist(la, lo, c.lat, c.lon), c]).sort((a, b) => a[0] - b[0]).slice(0, 5);
        ul.innerHTML = near.map(([d, c]) => itemHtml(c, (d < 10 ? d.toFixed(1) : Math.round(d)) + "km")).join("");
      }, () => { ul.innerHTML = '<li class="muted small">위치를 쓸 수 없어요. 브라우저 설정에서 위치 권한을 확인해 주세요.</li>'; }, { timeout: 10000, maximumAge: 600000 });
    });
    // region chips
    let regAll = false;
    app.querySelectorAll("[data-region]").forEach(b => b.addEventListener("click", () => {
      const on = b.getAttribute("aria-pressed") !== "true"; regAll = false;
      app.querySelectorAll("[data-region]").forEach(x => x.setAttribute("aria-pressed", x === b && on));
      const ul = $("#reg-list"); ul.hidden = !on; if (!on) return;
      const list = () => { const cs = S.courses.filter(c => regionOf(c) === b.dataset.region).sort((a, c) => a.name.localeCompare(c.name, "ko"));
        ul.innerHTML = '<li class="small muted">' + b.dataset.region + " 골프장 " + cs.length + "곳</li>" + cs.slice(0, regAll ? 999 : 12).map(c => itemHtml(c)).join("") + (!regAll && cs.length > 12 ? '<li><button class="item more-btn" id="reg-all">' + cs.length + "곳 모두 보기 ›</button></li>" : ""); };
      list(); ul.onclick = ev => { if (ev.target.closest("#reg-all")) { regAll = true; list(); } };
    }));
    weekendSummary($("#wk-body"));
  }
  // Weekend rain by region from the map grid (one PNG): a region "has rain" in a half-day when 40% of its courses get 1 ㎜+.
  async function weekendSummary(box) {
    try {
      let key = "ifs"; try { const ix = await (await fetch("data/map/index.json")).json(); if (ix.models && ix.models.length && !ix.models.includes(key)) key = ix.models[0]; } catch (e) { /* keep ifs */ }
      const meta = await fetch("data/map/" + key + ".json").then(r => { if (!r.ok) throw new Error("map"); return r.json(); });
      const p = await decodePng("data/map/" + meta.vars.p.file + "?" + encodeURIComponent(meta.init), meta, meta.vars.p);
      if (!box.isConnected) return;
      const times = meta.times.map(x => Date.parse(x + ":00+09:00")), T = (d, h) => Date.parse(d + "T" + hh2(h) + ":00:00+09:00");
      const days = []; for (let k = 0; k < 8 && days.length < 2; k++) { const d = new Date(Date.parse(todayKST() + "T12:00:00Z") + k * 864e5).toISOString().slice(0, 10); if (dow(d) === 6 || (dow(d) === 0 && days.length)) days.push(d); else if (dow(d) === 0 && !k) { days.push(d); break; } }
      const groups = REGIONS.map(r => S.courses.filter(c => regionOf(c) === r));
      const win = (d, a, b) => { const out = []; for (let i = 0; i <= meta.last_valid; i++) if (times[i] > T(d, a) && times[i] <= T(d, b)) out.push(i); return out; };
      const share = (cs, ix) => cs.filter(c => ix.reduce((a, i) => a + (sample(p, meta, i, c.lat, c.lon) || 0), 0) >= 1).length / Math.max(1, cs.length);
      box.innerHTML = days.map(d => {
        const head = '<b class="wk-d">' + dlabel(d) + "</b> ";
        if (times[meta.last_valid] < T(d, 18)) return "<p>" + head + '<span class="muted">아직 지도 예보 전이에요</span></p>';
        const am = win(d, 6, 12), pm = win(d, 12, 18);
        const wet = REGIONS.map((r, k) => { const a = share(groups[k], am) >= 0.4, b = share(groups[k], pm) >= 0.4; return a && b ? r + " 종일" : a ? r + " 오전" : b ? r + " 오후" : ""; }).filter(Boolean);
        return "<p>" + head + (wet.length ? "☔ " + wet.join(" · ") + " 비" : "☀️ 비 소식 없어요") + "</p>";
      }).join("") + '<p class="muted">골프장이 많은 낮 시간(06~18시) 기준 · 지도 예보</p>';
      box.className = "wk small";
    } catch (e) { const c = $("#wkend"); if (c) c.hidden = true; }
  }

  // ---------------- detail
  async function renderCourse(arg) {
    const [id, hd, ht] = arg.split("/"), c = S.byId.get(id);
    if (!c) { app.innerHTML = '<p>골프장을 찾지 못했습니다. <a href="#/">처음으로</a></p>'; return; }
    S.cur = c; document.title = c.name + " · 골프날씨";
    app.innerHTML = loadingHtml("예보를 불러오는 중…");
    try { S.fc = await getFc(id); } catch (e) { app.innerHTML = '<p>이 골프장의 예보를 불러오지 못했습니다. 잠시 뒤 다시 열어 주세요. <a href="#/">처음으로</a></p>'; return; }
    const rec = store.get("recent", []).filter(x => x !== id); rec.unshift(id); store.set("recent", rec.slice(0, 8));
    if (!S.fc.models[S.model]) S.model = "blend";
    const ds = dates(S.fc), last = (store.get("last", {}))[id] || {};
    // date and tee: from the link, else the last ones used for this course, else next Saturday
    const pd = /^\d{4}-\d{2}-\d{2}$/.test(hd || "") ? hd : last.d;
    S.date = pd && ds.includes(pd) && pd >= todayKST() ? pd : nextSaturday(ds); S.hour = null;
    const pt = tparse(ht); if (pt != null) S.tee = pt; else if (last.t != null && pd === last.d) S.tee = last.t;
    if (!TEES.includes(S.tee)) S.tee = 7;
    drawCourse();
  }
  const REGION = [["서울", "수도권"], ["인천", "수도권"], ["경기", "수도권"], ["강원", "강원"], ["대전", "충청"], ["세종", "충청"], ["충청", "충청"], ["부산", "영남"], ["대구", "영남"], ["울산", "영남"], ["경상", "영남"], ["전남", "호남"], ["전북", "호남"], ["광주", "호남"], ["제주", "제주"]];
  const regionOf = c => (REGION.find(([k]) => c.sido.startsWith(k)) || [0, "전국"])[1];
  // Reliability for a model and lead day: the course's region when it has enough cases, otherwise nationwide.
  function relFor(model, lead, region) {
    const R = S.rel && S.rel.regions; if (!R) return null;
    const loc = R[region] && R[region][model] && R[region][model][lead];
    if (loc && region !== "전국" && loc.n_t >= 300 && loc.wet >= 20) return { r: loc, region };
    const nat = R["전국"] && R["전국"][model] && R["전국"][model][lead];
    return nat ? { r: nat, region: "전국" } : null;
  }
  function relBadge(model, date) {
    const d = leadDay(date), reg = regionOf(S.cur);
    const x = relFor(model, d, reg);
    if (!x && model === "kma") return '<div class="badge"><b>신뢰도 검증 준비 중</b><span class="small muted">기상청 단기예보는 2026-11-10부터 예보를 모으고 있습니다. 며칠 뒤부터 점수가 나옵니다.</span></div>';
    if (!x) return '<div class="badge"><b>이 리드타임의 검증 자료 없음</b></div>';
    const r = x.r;
    return '<details class="badge"><summary><span class="stars" aria-label="별 ' + r.stars + '개">' + "★".repeat(r.stars) + "☆".repeat(5 - r.stars) + "</span> <b>과거 성적 " + r.score + "점</b> <span class=\"small muted\">" + leadName(d) + " 예보 · " + esc(x.region) + " 기준</span></summary>" +
      '<span class="small">기온 평균오차 ' + r.t_mae.toFixed(1) + "°C (" + (r.t_bias >= 0 ? "+" : "") + r.t_bias.toFixed(1) + " 치우침) · 풍속 평균오차 " + r.w_mae.toFixed(1) + " m/s · 비 맞힘 점수 " + r.ets.toFixed(2) + "(1에 가까울수록 좋음)" + (r.fbi != null ? " · 비 예보 빈도 " + r.fbi.toFixed(1) + "배" : "") + "</span>" +
      '<span class="small muted">최근 ' + S.rel.init_dates + "일(" + esc(S.rel.period) + ") 검증 · " + (x.region === "전국" && reg !== "전국" ? esc(reg) + " 표본이 적어 전국 값 · " : "") + '<a href="#info">산출 방법과 성적표</a></span></details>';
  }
  // The model shown for a date: the chosen one, or — when it has no forecast that far ahead — the first that has.
  const FALLBACK = ["blend", "ifs", "aifs", "gfs", "icon", "ukmo"];
  const hasDay = (fc, k, d) => fc.models[k] && dayStats(fc, fc.models[k], d).n >= 6;
  const viewModel = (fc, d) => hasDay(fc, S.model, d) ? S.model : FALLBACK.find(k => hasDay(fc, k, d)) || S.model;
  const short = k => (MODELS.find(x => x[0] === k) || [k, k])[1];
  function lastDay(fc, k) { const ds = dates(fc).filter(d => hasDay(fc, k, d)); return ds.length ? leadDay(ds[ds.length - 1]) : 0; }
  // Big one-line answer to "will it rain on my round?" — round total (shown model) plus how many models say rain.
  function verdict(fc, m, rs, v, date, tee) {
    const p = rs.p || 0, n = v[1], wet = v[0], few = n < 2;
    const i0 = fc.time.indexOf(date + "T" + hh2(Math.floor(tee)) + ":00"), snow = i0 >= 0 && m.wc && m.wc.slice(i0, i0 + ROUND_H + 1).some(c => c >= 71 && c < 78);
    const windy = (rs.wmax != null && rs.wmax >= 7) || (rs.g != null && rs.g >= 12);
    let k, icon, title, tip;
    if (snow && p >= 0.5) { k = "wet"; icon = "❄️"; title = "눈 소식이 있어요"; tip = "길이 미끄러울 수 있어요. 골프장에 운영 여부를 물어보세요"; }
    else if (p >= 10) { k = "wet"; icon = "☔"; title = "비가 많이 와요"; tip = "라운드가 힘들 수 있어요. 일정을 다시 생각해 보세요"; }
    else if (p >= 3 || (p >= 1 && (few || wet * 2 > n))) { k = "wet"; icon = "☔"; title = "비 올 가능성 높아요"; tip = "우의·우산 꼭 챙기세요"; }
    else if (p < 0.5 && (few || wet <= 1)) {
      if (windy) { k = "windy"; icon = "💨"; title = "비 걱정은 없지만 바람이 세요"; tip = "한 클럽 길게, 낮은 탄도로 공략해 보세요"; }
      else if (rs.tmax >= 25) { k = "good"; icon = "☀️"; title = "비 걱정 없어요"; tip = "반팔 골프 ⛳ 선크림 챙기세요"; }
      else if ((rs.ap != null ? rs.ap : rs.tmin) <= 0) { k = "good"; icon = "🧤"; title = "비 걱정 없어요"; tip = "쌀쌀해요. 따뜻하게 입고 핫팩도 챙기세요"; }
      else { k = "good"; icon = "🌤️"; title = "비 걱정 없어요"; tip = "즐거운 라운드 되세요 ⛳"; }
    } else { k = "mixed"; icon = "🌦️"; title = "오락가락해요"; tip = p < 1 ? "와도 1㎜ 미만, 거의 못 느끼는 비예요. 출발 전 다시 확인하세요" : "출발 전에 다시 확인하세요"; }
    return { k, icon, title, tip, p };
  }
  function drawCourse() {
    const c = S.cur, fc = S.fc, ds = dates(fc).filter(d => FALLBACK.concat("kma").some(k => hasDay(fc, k, d)));
    if (!ds.includes(S.date)) S.date = ds[0];
    const vk = S.view = viewModel(fc, S.date), m = fc.models[vk];
    const favs = store.get("favs", []), isFav = favs.includes(c.id);
    const rs = roundStats(fc, m, S.date, S.tee), v = votes(fc, S.date, S.tee), init = S.meta.models[vk] && S.meta.models[vk].init;
    const st = dayStats(fc, m, S.date), noData = st.n < 6, far = leadDay(S.date) > 8;
    const native = nativeStep(vk, S.date);
    // 1. name
    let h = '<a class="back" href="#/">← 검색</a><div class="row between nowrap"><div class="ttl"><h1>' + esc(c.name) + '</h1><p class="muted small">' + esc(place(c)) + " · 해발 " + c.elev + " m" + (c.type.length ? " · " + esc(c.type.join("·")) : "") + '</p></div><button class="star-btn" id="fav" aria-pressed="' + isFav + '">' + (isFav ? "★ 즐겨찾기" : "☆ 즐겨찾기") + "</button></div>";
    // 2. date strip
    h += '<div class="days" role="group" aria-label="날짜">' + ds.map(d => { const s = dayStats(fc, fc.models[viewModel(fc, d)], d), w = dow(d), fr = leadDay(d) > 8;
      return '<button class="day' + (fr ? " far" : "") + '" data-date="' + d + '" aria-pressed="' + (d === S.date) + '"><span class="dow ' + (w === 6 ? "sat" : w === 0 ? "sun" : "") + '">' + DOW[w] + (fr ? '<i class="ref">참고</i>' : "") + '</span><span class="muted small">' + +d.slice(5, 7) + "/" + +d.slice(8, 10) + "</span>" + (s.n >= 6 ? wx(s.wc, null) + '<span class="num">' + fmt(s.tmax) + "° <span class=\"muted\">" + fmt(s.tmin) + '°</span></span><span class="pr' + (s.p >= 1 ? "" : " dry") + '">' + mm(s.p) + "</span>" : '<span class="muted small">예보<br>없음</span>') + "</button>"; }).join("") + "</div>";
    // 3. tee time and verdict
    const vd = rs ? verdict(fc, m, rs, v, S.date, S.tee) : null;
    h += '<section class="card round' + (vd ? " v-" + vd.k : "") + '"><div class="row between"><h2>' + dlabel(S.date) + ' 라운드</h2><label class="tee">티업 <select class="plain" id="tee">' + TEES.map(t => '<option value="' + t + '"' + (t === S.tee ? " selected" : "") + ">" + tl(t) + "</option>").join("") + "</select></label></div>";
    if (!rs) h += '<p class="muted">' + (noData ? "이 날짜의 예보가 없습니다." : "이 시각의 예보가 없습니다.") + "</p>";
    else {
      h += '<div class="vd" role="status">' + mascot({ good: "sunny", wet: "rainy", windy: "windy", mixed: "mixed" }[vd.k], "vd-ball") + '<div><b class="vd-t">' + vd.icon + " " + esc(vd.title) + '</b><span class="vd-tip">' + esc(vd.tip) + "</span></div></div>";
      h += '<p class="vd-sub small">' + tl(S.tee) + "~" + tl((S.tee + ROUND_H) % 24) + " 강수 합계 <b>" + (rs.p != null && rs.p >= 0.1 ? rs.p.toFixed(1) + "㎜" : "비 없음") + "</b>" + (v[1] >= 2 ? " · " + v[1] + "개 모델 중 <b>" + v[0] + "개</b>가&nbsp;비" : "") + (far ? " · 8일 뒤라 참고만 하세요" : "") + "</p>";
      if (vk !== S.model) h += '<p class="note">' + esc(short(S.model)) + " 예보는 " + (lastDay(fc, S.model) ? lastDay(fc, S.model) + "일까지라 " : "이 날짜가 없어 ") + esc(short(vk)) + " 예보로 보여 드려요.</p>";
      const wet = rs.p != null && rs.p >= WET_MM;
      h += '<div class="summary"><div class="stat' + (wet ? " rainy" : "") + '"><span>강수 (' + ROUND_H + "시간 합)</span><b>" + mm(rs.p) + "</b><span>" + (rs.pmax >= 0.1 ? "시간당 최대 " + mm(rs.pmax) : "비 없음") + '</span></div><div class="stat"><span>기온</span><b>' + fmt(rs.tmin) + "~" + fmt(rs.tmax) + '°</b><span>체감 최저 ' + fmt(rs.ap) + '°</span></div><div class="stat"><span>바람</span><b>' + fmt(rs.w, 1) + ' m/s</b><span>' + dirName(rs.wd) + "풍 · 최대 " + fmt(rs.wmax, 1) + '</span></div><div class="stat"><span>돌풍</span><b>' + (rs.g == null ? "—" : fmt(rs.g, 1) + " m/s") + "</b><span>" + (rs.g == null ? "이 모델은 자료 없음" : "순간 최대") + "</span></div></div>";
      const tr = trust(fc, S.date, S.tee, v, vk), r = tr.rel && tr.rel.r;
      h += '<details class="trust t' + tr.lvl + '"><summary>예보 믿음도 <b><i class="dot" aria-hidden="true"></i>' + tr.label + '</b></summary><ul class="small">' +
        (v[1] >= 2 ? "<li>모델 " + v[1] + "개 중 " + v[0] + "개가 비를 예보해요. " + (v[0] === 0 || v[0] === v[1] ? "모두 같은 말이라 믿을 만해요." : "의견이 갈려요.") + "</li>" : "") +
        "<li>모델끼리 기온 차 " + tr.spread.toFixed(1) + "°</li>" +
        (r ? '<li>이 예보의 과거 성적 <span class="stars" aria-label="별 ' + r.stars + '개">' + "★".repeat(r.stars) + "☆".repeat(5 - r.stars) + "</span> " + r.score + "점 (" + leadName(tr.lead) + " 예보 · " + esc(tr.rel.region) + ")</li>" : "") +
        (tr.lead > 8 ? "<li>8일 뒤 예보는 비 오는 날과 시각이 거의 맞지 않아요.</li>" : tr.lead > 5 ? "<li>6일 뒤부터는 예보가 자주 바뀌어요.</li>" : "") + "</ul></details>";
      const saved = store.get("rounds", []).some(r => r.id === c.id && r.d === S.date && r.t === S.tee);
      h += '<div class="acts"><button class="act" id="save-round" aria-pressed="' + saved + '">' + (saved ? "📌 내 라운드에 저장됨" : "📌 내 라운드 저장") + '</button><button class="act" id="share">🔗 공유</button></div>';
      S.shareText = c.name + " " + dlabel(S.date) + " " + tl(S.tee) + " 티업 — " + vd.icon + " " + vd.title;
    }
    h += "</section>";
    // 4. hourly
    h += '<section class="card"><div class="row between"><h2>시간별</h2><span class="seg" role="group" aria-label="시간 간격"><button data-step="1" aria-pressed="' + (S.step === 1) + '">1시간</button><button data-step="3" aria-pressed="' + (S.step === 3) + '">3시간</button></span></div>' +
      (native > 1 ? '<p class="note">이 날짜는 원자료가 ' + native + "시간 간격이라 사이 시각은 계산한 값이에요.</p>" : "") +
      (noData ? '<p class="muted">이 날짜의 예보가 없습니다.</p>' : '<div class="chart" id="chart"></div><div class="readout" id="readout"></div><h3 class="small" style="margin:12px 0 4px">시간별 표</h3><div class="scroll" id="htable"></div>') + "</section>";
    // 5. models and reliability (collapsed)
    h += '<details class="card more" id="mdl"' + (S.mdlOpen ? " open" : "") + '><summary>예보 모델·신뢰도 <span class="small muted">' + esc(short(vk)) + "</span></summary>" +
      '<div class="chips" role="group" aria-label="날씨 모델">' + MODELS.filter(([k]) => fc.models[k]).map(([k, l]) => '<button class="chip" data-model="' + k + '" aria-pressed="' + (k === vk) + '">' + l + "</button>").join("") + "</div>" +
      '<p class="small muted">' + esc(FULL[vk]) + (init ? " · " + esc(initLabel(init)) + " 실행" : "") + "</p>" + relBadge(vk, S.date) +
      '<h3 class="small">' + dlabel(S.date) + ' 모델 비교</h3><div class="scroll">' + compareTable() + '</div><p class="small muted">라운드 강수는 티업 뒤 ' + ROUND_H + "시간 합계예요. 모델 이름을 누르면 그 모델로 바뀌어요. 잘 모르겠으면 <b>추천</b>을 보세요.</p></details>";
    // location
    h += '<section class="card"><h2>위치</h2><div id="map" aria-label="골프장 위치 지도"></div><p class="small muted">' + esc(c.addr || place(c)) + (c.tel ? " · " + esc(c.tel) : "") + '</p><div class="links"><a target="_blank" rel="noopener" href="https://map.naver.com/p/search/' + encodeURIComponent(c.name) + '">네이버 지도</a><a target="_blank" rel="noopener" href="https://map.kakao.com/link/to/' + encodeURIComponent(c.name.replace(/,/g, " ")) + "," + c.lat + "," + c.lon + '">카카오맵 길찾기</a><a target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=' + c.lat + "," + c.lon + '">구글 지도</a><a href="#map/' + encodeURIComponent(c.id) + "/" + S.date + "/" + tcode(S.tee) + '">날씨 지도에서 보기</a></div></section>';
    app.innerHTML = h;
    const hash = "#c/" + encodeURIComponent(c.id) + "/" + S.date + "/" + tcode(S.tee);
    if (location.hash !== hash) history.replaceState(null, "", hash);       // shareable link, no re-render
    const last = store.get("last", {}); last[c.id] = { d: S.date, t: S.tee }; store.set("last", last);
    const md = $("#mdl"); if (md) md.addEventListener("toggle", () => { S.mdlOpen = md.open; fadeHints(); });
    if (!noData) { drawChart(); drawTable(); }
    fadeHints();
    const sel = $('.day[aria-pressed="true"]'); if (sel && sel.scrollIntoView) sel.scrollIntoView({ block: "nearest", inline: "center" });
    drawMap();
  }
  const initLabel = s => { if (s.endsWith("Z")) { const d = new Date(Date.parse(s.replace("Z", ":00Z")) + 9 * 3600e3); return (d.getUTCMonth() + 1) + "/" + d.getUTCDate() + " " + String(d.getUTCHours()).padStart(2, "0") + "시"; } return +s.slice(5, 7) + "/" + +s.slice(8, 10) + " " + s.slice(11, 13) + "시"; };
  function nativeStep(model, date) {
    const mm = S.meta.models[model]; if (!mm || !mm.native_steps || !mm.init) return 1;
    const lead = (Date.parse(date + "T12:00:00+09:00") - Date.parse(mm.init.replace("Z", ":00Z"))) / 3600e3; let st = 1;
    mm.native_steps.forEach(([from, s]) => { if (lead >= from) st = s; }); return st;
  }
  function compareTable() {
    const fc = S.fc; let rows = "", maxP = 1;
    const data = MODELS.filter(([k]) => fc.models[k]).map(([k, l]) => { const d = dayStats(fc, fc.models[k], S.date), r = roundStats(fc, fc.models[k], S.date, S.tee); if (r && r.p > maxP) maxP = r.p; return { k, l, d, r }; });
    data.forEach(({ k, l, d, r }) => {
      rows += '<tr class="' + (k === S.view ? "sel" : "") + '"><td><button class="chip" data-model="' + k + '" aria-pressed="' + (k === S.view) + '">' + l + "</button></td>" +
        (d.n < 6 ? '<td colspan="4" class="muted nofc">예보 없음</td>' : '<td><span class="barcell"><i style="width:' + (r && r.p ? Math.max(3, 60 * r.p / maxP) : 0) + 'px"></i><span class="' + (r && r.p >= WET_MM ? "wet" : "") + '">' + (r ? mm(r.p) : "—") + "</span></span></td><td>" + fmt(d.tmin) + "° / " + fmt(d.tmax) + '°</td><td class="' + (d.p >= 1 ? "wet" : "") + '">' + mm(d.p) + "</td><td>" + (r ? fmt(r.w, 1) : "—") + "</td>") + "</tr>";
    });
    return '<table><thead><tr><th>모델</th><th>라운드 강수</th><th>최저/최고</th><th>하루 강수</th><th>라운드 바람 m/s</th></tr></thead><tbody>' + rows + "</tbody></table>";
  }

  // ---------------- chart
  function hourRows() {
    const fc = S.fc, m = fc.models[S.view], out = [];
    idxOf(fc, S.date).forEach(i => {
      const hh = +fc.time[i].slice(11, 13); if (hh % S.step) return;
      let p = null; for (let k = i - S.step + 1; k <= i; k++) if (k >= 0 && m.p[k] != null) p = (p || 0) + m.p[k];
      let g = null; if (m.g) for (let k = i - S.step + 1; k <= i; k++) if (k >= 0 && m.g[k] != null) g = Math.max(g ?? 0, m.g[k]);
      out.push({ i, h: hh, t: m.t[i], ap: m.ap ? m.ap[i] : null, p, w: m.w[i], wd: m.wd[i], g, wc: m.wc ? m.wc[i] : null, pop: m.pop ? m.pop[i] : null });
    });
    return out.filter(r => r.t != null);
  }
  const span3 = h => h === 0 ? "00시" : hh2(h - 3) + "–" + hh2(h) + "시";       // 3-hour total ending at h, e.g. "09–12시"
  // Drawn at the box's real pixel width, so text keeps its CSS size (12px+) on phones and does not grow on desktop.
  function drawChart() {
    const rows = hourRows(), box = $("#chart"); if (!rows.length) { box.innerHTML = '<p class="muted">예보 없음</p>'; return; }
    const W = Math.max(280, Math.min(720, Math.round(box.clientWidth || 340))), L = 34, R = 10, PAD = 12, T1 = 22, H1 = 96, G = 40, H2 = 52, G2 = 24, H3 = 38, H = T1 + H1 + G + H2 + G2 + H3 + 20;
    const x = h => L + PAD + (h / 24) * (W - L - R - PAD), bw = (W - L - R - PAD) / 24 * S.step;
    const ts = rows.map(r => r.t), tmin = Math.floor(Math.min(...ts) - 1), tmax = Math.ceil(Math.max(...ts) + 2), y1 = v => T1 + (tmax - v) / (tmax - tmin) * H1;
    const pmax = Math.max(2, ...rows.map(r => r.p || 0)), P0 = T1 + H1 + G + H2, y2 = v => P0 - (v / pmax) * H2, W0 = P0 + G2;
    let s = '<svg viewBox="0 0 ' + W + " " + H + '" width="' + W + '" height="' + H + '" role="img" aria-label="' + dlabel(S.date) + ' 시간별 기온, 강수, 바람 그래프">';
    s += '<rect class="band" x="' + x(S.tee) + '" y="' + (T1 - 10) + '" width="' + (x(Math.min(24, S.tee + ROUND_H)) - x(S.tee)) + '" height="' + (H - T1 - 8) + '" rx="4"/>';
    const step = (tmax - tmin) > 12 ? 5 : (tmax - tmin) > 5 ? 2 : 1;
    for (let v = Math.ceil(tmin / step) * step; v <= tmax; v += step) s += '<line class="gridl" x1="' + L + '" x2="' + (W - R) + '" y1="' + y1(v) + '" y2="' + y1(v) + '"/><text class="ax" x="' + (L - 5) + '" y="' + (y1(v) + 4) + '" text-anchor="end">' + v + "°</text>";
    s += '<line class="gridl" x1="' + L + '" x2="' + (W - R) + '" y1="' + P0 + '" y2="' + P0 + '"/><text class="ax" x="' + (L - 5) + '" y="' + (P0 + 4) + '" text-anchor="end">0</text><text class="ax" x="' + (L - 5) + '" y="' + (y2(pmax) + 4) + '" text-anchor="end">' + Math.round(pmax) + "</text>";
    s += '<text class="ax" x="' + L + '" y="' + (T1 - 12) + '">기온 °C</text><text class="ax" x="' + L + '" y="' + (P0 - H2 - 20) + '">강수 ㎜ (' + (S.step > 1 ? "3시간 합" : "1시간") + ')</text><text class="ax" x="' + L + '" y="' + (W0 - 2) + '">바람 m/s</text>';
    // rain labels: every bar in the 3-hour view; in the 1-hour view only the biggest bars, at least 3 hours apart
    const lab = new Set(), minGap = Math.max(S.step, Math.ceil(34 / (bw / S.step)));
    rows.filter(r => r.p >= 0.3 && r.h >= S.step).sort((a, b) => b.p - a.p).forEach(r => { if (S.step === 1 && lab.size >= 3) return; if ([...lab].every(o => Math.abs(o.h - r.h) >= minGap)) lab.add(r); });
    rows.forEach(r => { if (r.p > 0.04 && r.h >= S.step) { const bx = x(r.h) - bw + 1, by = y2(Math.min(r.p, pmax)); s += '<rect class="pbar" x="' + bx + '" y="' + by + '" width="' + Math.max(1, bw - 2) + '" height="' + (P0 - by) + '" rx="2"/>' + (lab.has(r) ? '<text class="plab" x="' + (bx + (bw - 2) / 2) + '" y="' + (by - 4) + '" text-anchor="middle">' + r.p.toFixed(1) + "</text>" : ""); } });
    s += '<path class="tline" d="' + rows.map((r, k) => (k ? "L" : "M") + x(r.h).toFixed(1) + " " + y1(r.t).toFixed(1)).join(" ") + '"/>';
    rows.forEach(r => { if (r.h % 3 === 0) s += '<circle class="tdot" cx="' + x(r.h) + '" cy="' + y1(r.t) + '" r="3"/><text class="lab" x="' + x(r.h) + '" y="' + (y1(r.t) - 8) + '" text-anchor="middle">' + Math.round(r.t) + "</text>"; });
    rows.forEach(r => { if (r.h % 3 || r.w == null) return; const cx = x(r.h), cy = W0 + 11, a = (r.wd + 180) % 360;
      s += '<g transform="translate(' + cx + " " + cy + ") rotate(" + a + ')"><path class="arrow" d="M0 7V-7M-3.6 -2.6L0 -7L3.6 -2.6"/></g><text class="lab" x="' + cx + '" y="' + (W0 + 34) + '" text-anchor="middle">' + r.w.toFixed(1) + "</text>"; });
    for (let hh = 0; hh <= 21; hh += 3) s += '<text class="ax" x="' + x(hh) + '" y="' + (H - 3) + '" text-anchor="middle">' + hh + "시</text>";
    s += '<line class="cursor" id="cur" x1="0" x2="0" y1="' + (T1 - 10) + '" y2="' + (H - 18) + '" visibility="hidden"/><rect id="hit" x="' + L + '" y="0" width="' + (W - L - R) + '" height="' + H + '" fill="transparent"/></svg>';
    box.innerHTML = s; box._w = box.clientWidth;
    const svg = $("svg", box), cur = $("#cur", box), show = hh => {
      const r = rows.reduce((a, b) => Math.abs(b.h - hh) < Math.abs(a.h - hh) ? b : a); S.hour = r.h;
      cur.setAttribute("x1", x(r.h)); cur.setAttribute("x2", x(r.h)); cur.setAttribute("visibility", "visible");
      const rv = S.fc.rain_votes || [], v = Array.from({ length: S.step }, (_, j) => r.i - j).reduce((a, k) => { const x = rv[k]; return x && (!a || x[0] > a[0]) ? x : a; }, null);   // most models saying rain in the interval
      const span = S.step > 1 ? span3(r.h) : hh2(r.h) + "시";
      $("#readout").innerHTML = "<b>" + span + "</b> " + wx(r.wc, r.p, r.h) + " 강수 <b>" + (r.p >= 0.1 ? mm(r.p) : "없음") + "</b>" + (r.pop != null ? " (확률 " + r.pop + "%)" : "") + (v && v[1] >= 2 ? " · 모델 " + v[1] + "개 중 " + v[0] + "개 비" : "") + "<br>" + (S.step > 1 ? hh2(r.h) + "시 " : "") + "기온 " + fmt(r.t, 1) + "°" + (r.ap != null ? " (체감 " + fmt(r.ap) + "°)" : "") + " · 바람 " + dirName(r.wd) + " " + fmt(r.w, 1) + " m/s" + (r.g != null ? " (돌풍 " + fmt(r.g, 1) + ")" : "");
    };
    const at = ev => { const b = svg.getBoundingClientRect(); show(((ev.clientX - b.left) / b.width * W - L - PAD) / (W - L - R - PAD) * 24); };
    $("#hit", box).addEventListener("pointermove", at); $("#hit", box).addEventListener("pointerdown", at);
    const first = rows.find(r => r.h > S.tee) || rows[rows.length - 1];      // start inside the round
    show(S.hour != null ? S.hour : first.h);
  }
  window.addEventListener("resize", () => { const b = $("#chart"); if (b && b._w && Math.abs(b.clientWidth - b._w) > 8 && S.cur) drawChart(); });
  const narrow = () => window.matchMedia("(max-width:559px)").matches;
  function drawTable() {
    const rows = hourRows(), n = narrow();      // phones: gust goes into the wind cell instead of its own column
    $("#htable").innerHTML = '<table class="htab"><thead><tr><th>시각</th><th>기온</th><th>체감</th><th>강수' + (S.step > 1 ? "<small> 3시간 합</small>" : "") + "</th><th>바람 m/s</th>" + (n ? "" : "<th>돌풍</th>") + "</tr></thead><tbody>" + rows.map(r => '<tr class="' + (r.h > S.tee && r.h <= S.tee + ROUND_H ? "sel" : "") + '"><td>' + (S.step > 1 ? span3(r.h) : hh2(r.h) + "시") + " " + wx(r.wc, r.p, r.h) + "</td><td>" + fmt(r.t, 1) + "°</td><td>" + fmt(r.ap) + '°</td><td class="' + (r.p >= 0.1 ? "wet" : "") + '">' + mm(r.p) + "</td><td>" + dirName(r.wd) + " " + fmt(r.w, 1) + (n && r.g != null ? '<small class="gust">돌풍 ' + fmt(r.g, 1) + "</small>" : "") + "</td>" + (n ? "" : "<td>" + fmt(r.g, 1) + "</td>") + "</tr>").join("") + "</tbody></table>";
  }

  // ---------------- map (Leaflet, loaded on demand)
  // Base map: OpenStreetMap, or VWorld satellite + labels when a VWorld key is deployed (data/config.json).
  function addBase(L, map, onFail) {
    const useSat = S.vworld && store.get("base", "osm") === "sat", layers = [];
    if (useSat) {
      const u = "https://api.vworld.kr/req/wmts/1.0.0/" + S.vworld + "/";
      const att = '© <a href="https://www.vworld.kr" target="_blank" rel="noopener">VWorld</a> 국토교통부';
      const sat = L.tileLayer(u + "Satellite/{z}/{y}/{x}.jpeg", { minZoom: 6, maxZoom: 18, attribution: att }), hyb = L.tileLayer(u + "Hybrid/{z}/{y}/{x}.png", { minZoom: 6, maxZoom: 18 });
      let bad = 0, ok = 0; sat.on("tileload", () => ok++); sat.on("tileerror", () => { if (++bad === 4 && !ok && onFail) onFail(); });
      layers.push(sat.addTo(map), hyb.addTo(map));
    } else layers.push(L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map));
    layers.forEach(l => l.setZIndex(1));
    return layers;
  }
  let leaflet = null;
  function loadLeaflet() {
    if (!leaflet) leaflet = new Promise((res, rej) => {
      const l = document.createElement("link"); l.rel = "stylesheet"; l.href = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css"; document.head.appendChild(l);
      const s = document.createElement("script"); s.src = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js"; s.onload = () => res(window.L); s.onerror = rej; document.head.appendChild(s);
    });
    return leaflet;
  }
  async function drawMap() {
    const el = $("#map"), c = S.cur; if (!el) return;
    try {
      const L = await loadLeaflet(); if (!$("#map") || S.cur !== c) return;
      const map = L.map(el, { scrollWheelZoom: false, attributionControl: true }).setView([c.lat, c.lon], S.vworld && store.get("base", "osm") === "sat" ? 14 : 12);
      addBase(L, map, () => { store.set("base", "osm"); if (S.cur === c) { map.remove(); $("#map").innerHTML = ""; drawMap(); } });
      L.circleMarker([c.lat, c.lon], { radius: 5, color: "#14201a", weight: 1.5, fillColor: "#2f9e7d", fillOpacity: 1 }).addTo(map).bindTooltip(c.name);
    } catch (e) { el.outerHTML = '<p class="muted small">지도를 불러오지 못했습니다. 아래 링크로 위치를 확인하세요.</p>'; }
  }


  // ---------------- weather map
  const MAPMODELS = [["ifs", "유럽 ECMWF"], ["icon", "독일 ICON"], ["gfs", "미국 GFS"]];
  const LAYERS = {
    p: { label: "강수", icon: "☔", unit: "㎜/3시간", stepped: true, stops: [[0.1, "#9ccfff"], [0.5, "#7fbcf5"], [1, "#4a97e8"], [2, "#2a78d6"], [5, "#1f55b5"], [10, "#5b3fb5"], [20, "#8e2fa8"], [40, "#c0267e"]] },
    t: { label: "기온", icon: "🌡️", unit: "°C", stops: [[-15, "#2b3f9e"], [-5, "#4f8fd6"], [0, "#9fd0ea"], [5, "#d9eef0"], [10, "#f3f1d5"], [15, "#f6d98a"], [20, "#f1a652"], [25, "#e36a35"], [30, "#c6352b"], [35, "#8f1a2b"]] },
    w: { label: "바람", icon: "💨", unit: "m/s", stepped: true, stops: [[2, "#d9f0e3"], [4, "#a3dcb8"], [6, "#f2e37c"], [8, "#f5b54d"], [10, "#ee7f3d"], [14, "#d8473c"], [18, "#a3257c"], [24, "#5c1b8c"]] }
  };
  const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  Object.values(LAYERS).forEach(l => l.rgb = l.stops.map(([v, c]) => [v, hex(c)]));
  function colorOf(layer, v) {
    const st = layer.rgb; if (v == null || Number.isNaN(v)) return null;
    if (layer.stepped) { let c = null; for (const [th, rgb] of st) if (v >= th) c = rgb; return c; }
    if (v <= st[0][0]) return st[0][1]; if (v >= st[st.length - 1][0]) return st[st.length - 1][1];
    for (let i = 1; i < st.length; i++) if (v <= st[i][0]) { const f = (v - st[i - 1][0]) / (st[i][0] - st[i - 1][0]), a = st[i - 1][1], b = st[i][1]; return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]; }
  }
  const M = { map: null, model: store.get("mapModel", "ifs"), layer: store.get("mapLayer", "p"), ti: 0, fi: 0, step: store.get("mapStep", 3), frames: [], pidx: [0], meta: null, data: {}, cache: new Map(), overlay: null, timer: null, raf: null, parts: [], pcanvas: null, alive: false };
  function decodePng(url, meta, v) {
    return new Promise((res, rej) => { const im = new Image(); im.onload = () => {
      const c = document.createElement("canvas"); c.width = im.width; c.height = im.height; const x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(im, 0, 0);
      const d = x.getImageData(0, 0, im.width, im.height).data, out = new Float32Array(im.width * im.height);
      for (let i = 0, j = 0; i < out.length; i++, j += 4) { const raw = d[j] * 256 + d[j + 1]; out[i] = raw === 65535 ? NaN : raw * v.scale + v.offset; }
      res(out); }; im.onerror = rej; im.src = url; });
  }
  async function loadMapModel(key) {
    if (M.cache.has(key)) return M.cache.get(key);
    const meta = await fetch("data/map/" + key + ".json").then(r => { if (!r.ok) throw new Error("map"); return r.json(); });
    const data = {}; await Promise.all(["t", "p", "u", "v"].map(async k => { data[k] = await decodePng("data/map/" + meta.vars[k].file + "?" + encodeURIComponent(meta.init), meta, meta.vars[k]); }));
    const r = { meta, data }; M.cache.set(key, r); return r;
  }
  function sample(arr, meta, ti, lat, lon) {       // bilinear; NaN outside the grid
    const fx = (lon - meta.west) / meta.step, fy = (meta.north - lat) / meta.step;
    if (fx < 0 || fy < 0 || fx > meta.nx - 1 || fy > meta.ny - 1) return NaN;
    const x0 = Math.min(meta.nx - 2, Math.floor(fx)), y0 = Math.min(meta.ny - 2, Math.floor(fy)), ax = fx - x0, ay = fy - y0, o = ti * meta.nx * meta.ny + y0 * meta.nx + x0;
    return (arr[o] * (1 - ax) + arr[o + 1] * ax) * (1 - ay) + (arr[o + meta.nx] * (1 - ax) + arr[o + meta.nx + 1] * ax) * ay;
  }
  function fieldAt(k, lat, lon) {
    if (k === "w") return Math.hypot(sample(M.data.u, M.meta, M.ti, lat, lon), sample(M.data.v, M.meta, M.ti, lat, lon));
    if (k === "p") { let s = 0; for (const i of M.pidx) s += sample(M.data.p, M.meta, i, lat, lon); return s; }      // 3 h view adds up hourly frames
    return sample(M.data[k], M.meta, M.ti, lat, lon);
  }
  // Frames for the chosen step. 1 h: every stored frame (hourly for 3 days, 3-hourly after). 3 h: frames on 3 h marks,
  // with the precipitation frames that make up the preceding 3 h.
  function buildFrames() {
    const m = M.meta, t = m.times.map(x => Date.parse(x + ":00+09:00")), out = [];
    for (let i = 0; i <= m.last_valid; i++) {
      if (M.step === 1) { out.push({ i, pidx: [i], span: m.step_h[i] }); continue; }
      if (new Date(t[i] + 9 * 3600e3).getUTCHours() % 3) continue;
      const pidx = []; for (let k = i; k >= 0 && t[k] > t[i] - 3 * 3600e3; k--) pidx.push(k);
      const covered = pidx.reduce((a, k) => a + m.step_h[k], 0);
      if (covered === 3) out.push({ i, pidx, span: 3 });
    }
    M.frames = out; M.fi = Math.max(0, Math.min(M.fi, out.length - 1)); setFrame();
  }
  function setFrame() { const f = M.frames[M.fi]; if (f) { M.ti = f.i; M.pidx = f.pidx; } }
  function drawField() {
    const m = M.meta, layer = LAYERS[M.layer], W = m.nx * 5, merc = la => Math.log(Math.tan(Math.PI / 4 + la * Math.PI / 360));
    const mN = merc(m.north), mS = merc(m.south), H = Math.round(W * (mN - mS) / ((m.east - m.west) * Math.PI / 180));
    const c = document.createElement("canvas"); c.width = W; c.height = H; const x = c.getContext("2d"), img = x.createImageData(W, H), d = img.data;
    for (let r = 0; r < H; r++) {
      const lat = (2 * Math.atan(Math.exp(mN - (r + 0.5) / H * (mN - mS))) - Math.PI / 2) * 180 / Math.PI;
      for (let q = 0; q < W; q++) {
        const col = colorOf(layer, fieldAt(M.layer, lat, m.west + (q + 0.5) / W * (m.east - m.west))), o = (r * W + q) * 4;
        if (col) { d[o] = col[0]; d[o + 1] = col[1]; d[o + 2] = col[2]; d[o + 3] = 255; }
      }
    }
    x.putImageData(img, 0, 0);
    const url = c.toDataURL();
    if (M.overlay) M.overlay.setUrl(url); else M.overlay = window.L.imageOverlay(url, [[m.south, m.west], [m.north, m.east]], { opacity: 0.72, interactive: false }).addTo(M.map);
  }
  const frameMs = f => Date.parse(M.meta.times[f.i] + ":00+09:00");
  function frameAt(ms) { const k = M.frames.findIndex(f => frameMs(f) >= ms); return k < 0 ? M.frames.length - 1 : k; }
  const dayWord = d => { const k = Math.round((Date.parse(d + "T00:00:00Z") - Date.parse(todayKST() + "T00:00:00Z")) / 864e5); return k === 0 ? "오늘" : k === 1 ? "내일" : k === 2 ? "모레" : dlabel(d); };
  function mapTimeLabel() { const t = M.meta.times[M.ti]; return dayWord(t.slice(0, 10)) + " " + +t.slice(11, 13) + "시"; }
  function relLabel() {
    const f = M.frames[M.fi]; if (!f) return "";
    if (M.fi === frameAt(Date.now())) return "지금";
    const dh = Math.round((frameMs(f) - Date.now()) / 3600e3);
    return dh > 0 ? "+" + dh + "시간" : "지난 시각";
  }
  function drawTicks() {
    const box = $("#mt-ticks"); if (!box || !M.frames.length) return;
    const n = Math.max(1, M.frames.length - 1); let h = "", lastPos = -99, prev = "";
    M.frames.forEach((f, k) => { const d = M.meta.times[f.i].slice(0, 10); if (d === prev) return; prev = d; const pos = k / n * 100;
      if (pos > 96) return; if (pos - lastPos < 11) h = h.slice(0, h.lastIndexOf('<span class="tick"')); lastPos = pos;      // too close: the later day wins
      const w = dayWord(d), lab = w.length > 2 ? DOW[dow(d)] + " " + +d.slice(8, 10) : w;
      h += '<span class="tick" style="left:' + pos.toFixed(2) + '%">' + lab + "</span>"; });
    box.innerHTML = h;
  }
  // Course dots: rain at this frame turns them blue, dry ones are sunny yellow; favourites are bigger with a name label.
  function colorDots() {
    if (!M.dots || !M.meta) return;
    M.dots.forEach(([k, mk]) => { const p = fieldAt("p", k.lat, k.lon), wet = p >= 0.5; if (mk._wet === wet) return; mk._wet = wet; mk.setStyle({ fillColor: wet ? "#2a78d6" : "#ffd23f" }); });
  }
  function drawMapUi() {
    if (!M.alive || !M.meta) return;
    drawField();
    const f = M.frames[M.fi] || { span: 3 }, l = LAYERS[M.layer], rel = relLabel();
    $("#mt-label").innerHTML = esc(mapTimeLabel()) + (rel ? ' <span class="rel">' + rel + "</span>" : "");
    $("#mt").max = M.frames.length - 1; $("#mt").value = M.fi;
    $("#m-stepnote").hidden = !(M.step === 1 && f.span > 1);
    document.querySelectorAll("[data-mstep]").forEach(b => b.setAttribute("aria-pressed", +b.dataset.mstep === M.step));
    $("#m-run").textContent = (MAPMODELS.find(m => m[0] === M.model) || [, M.meta.label])[1] + " 모델 · " + initLabel(M.meta.init) + " 실행";
    const mb = $("#m-badge"); if (mb) mb.innerHTML = "<b>" + l.icon + " " + l.label + "</b> · " + esc(mapTimeLabel()) + (M.layer === "p" ? " <span>(" + f.span + "시간 합)</span>" : "");
    const txt = c => { const [r, g, b] = hex(c); return r * 0.299 + g * 0.587 + b * 0.114 > 150 ? "#14201a" : "#fff"; };
    $("#m-legend").innerHTML = '<span class="lg-t">' + l.label + " " + (M.layer === "p" ? "㎜/" + f.span + "시간" : l.unit) + '</span><span class="lg-bar">' + l.stops.map(([v, c]) => '<i style="background:' + c + ";color:" + txt(c) + '">' + v + "</i>").join("") + "</span>";
    document.querySelectorAll("[data-mlayer]").forEach(b => b.setAttribute("aria-pressed", b.dataset.mlayer === M.layer));
    document.querySelectorAll("[data-mmodel]").forEach(b => b.setAttribute("aria-pressed", b.dataset.mmodel === M.model));
    if (M.probe) probe(M.probe);
    colorDots(); drawWind();
  }
  function probe(ll) {
    M.probe = ll; const t = fieldAt("t", ll.lat, ll.lng), p = fieldAt("p", ll.lat, ll.lng), u = sample(M.data.u, M.meta, M.ti, ll.lat, ll.lng), v = sample(M.data.v, M.meta, M.ti, ll.lat, ll.lng);
    $("#m-probe").innerHTML = Number.isNaN(t) ? "지도 범위 밖입니다." : "<b>" + esc(mapTimeLabel()) + "</b> 고른 곳 · 기온 " + fmt(t, 1) + "° · 강수 " + (p >= 0.1 ? p.toFixed(1) + "㎜" : "없음") + " (" + (M.frames[M.fi] ? M.frames[M.fi].span : 3) + "시간 합) · 바람 " + dirName((Math.atan2(-u, -v) * 180 / Math.PI + 360) % 360) + " " + fmt(Math.hypot(u, v), 1) + " m/s";
    if (!M.pin) M.pin = window.L.circleMarker(ll, { radius: 6, color: "#14201a", weight: 2, fillColor: "#fff", fillOpacity: 1, interactive: false }).addTo(M.map); else M.pin.setLatLng(ll);
  }
  function drawWind() {              // wind layer: arrows on a screen grid, length and number show the speed
    const cv = M.pcanvas, map = M.map; if (!cv || !map || !M.meta) return;
    const x = cv.getContext("2d"), dpr = cv.width / cv.clientWidth; x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, cv.width, cv.height);
    if (M.layer !== "w" && M.layer !== "t") return;
    x.setTransform(dpr, 0, 0, dpr, 0, 0); x.lineCap = "round"; x.lineJoin = "round"; x.font = "600 11px system-ui, sans-serif"; x.textAlign = "center"; x.textBaseline = "middle";
    const gap = 52, W = cv.clientWidth, H = cv.clientHeight, cb = map.getContainer().getBoundingClientRect();
    // keep the zoom buttons, attribution and badge readable: no labels in (or next to) them
    const avoid = [...(map.getContainer().closest(".mapbox") || map.getContainer()).querySelectorAll(".leaflet-control, .mapbadge")].map(el => { const r = el.getBoundingClientRect(); return [r.left - cb.left - 30, r.top - cb.top - 26, r.right - cb.left + 32, r.bottom - cb.top + 30]; }).filter(r => r[2] > r[0] + 44);
    const clear = (px, py) => !avoid.some(r => px > r[0] && px < r[2] && py > r[1] && py < r[3]);
    if (M.layer === "t") {           // temperature layer: semi-transparent degree labels on the same screen grid
      x.font = "600 13px system-ui, sans-serif";
      for (let py = gap / 2; py < H; py += gap) for (let px = gap / 2; px < W; px += gap) {
        if (!clear(px, py)) continue;
        const ll = map.containerPointToLatLng([px, py]), t = sample(M.data.t, M.meta, M.ti, ll.lat, ll.lng);
        if (Number.isNaN(t)) continue;
        const txt = Math.round(t) + "°";
        x.strokeStyle = "rgba(255,255,255,0.55)"; x.lineWidth = 3; x.strokeText(txt, px, py); x.fillStyle = "rgba(20,32,26,0.7)"; x.fillText(txt, px, py);
      }
      return;
    }
    for (let py = gap / 2; py < H; py += gap) for (let px = gap / 2; px < W; px += gap) {
      if (!clear(px, py)) continue;
      const ll = map.containerPointToLatLng([px, py]), u = sample(M.data.u, M.meta, M.ti, ll.lat, ll.lng), v = sample(M.data.v, M.meta, M.ti, ll.lat, ll.lng);
      if (Number.isNaN(u)) continue;
      const sp = Math.hypot(u, v), len = Math.min(30, 9 + sp * 2.2), ang = Math.atan2(u, v);     // direction the wind blows towards, clockwise from north
      x.save(); x.translate(px, py - 6); x.rotate(ang);
      const shaft = () => { x.beginPath(); x.moveTo(0, len / 2); x.lineTo(0, -len / 2); x.moveTo(-4.5, -len / 2 + 5.5); x.lineTo(0, -len / 2); x.lineTo(4.5, -len / 2 + 5.5); x.stroke(); };
      x.strokeStyle = "rgba(255,255,255,0.95)"; x.lineWidth = 4.6; shaft(); x.strokeStyle = "#14201a"; x.lineWidth = sp >= 8 ? 2.6 : 2; shaft(); x.restore();
      const txt = sp.toFixed(sp < 10 ? 1 : 0);
      x.strokeStyle = "rgba(255,255,255,0.95)"; x.lineWidth = 3.2; x.strokeText(txt, px, py + 15); x.fillStyle = "#14201a"; x.fillText(txt, px, py + 15);
    }
  }
  function stopMap() {
    M.alive = false; if (M.timer) clearInterval(M.timer); M.timer = null;
    if (M.map) { M.map.remove(); M.map = null; } M.overlay = M.pin = M.pcanvas = M.probe = M.base = null;
  }
  async function setMapModel(key) {
    const st = $("#m-status"); st.hidden = false; st.textContent = "지도 자료를 불러오는 중…";
    const keep = M.meta && M.frames[M.fi] ? frameMs(M.frames[M.fi]) : null;
    try {
      const r = await loadMapModel(key); if (!M.alive) return; M.model = key; store.set("mapModel", key); M.meta = r.meta; M.data = r.data; if (!r.meta.step_h) r.meta.step_h = r.meta.times.map(() => 3);
      buildFrames(); st.hidden = true;
      // first time: the course's tee time when opened from a course, otherwise now; after a model change: the same time
      let ms = keep != null ? keep : M.want != null ? M.want : Date.now();
      M.fi = frameAt(ms); setFrame(); drawTicks();
      if (keep == null && M.want != null && ms > frameMs(M.frames[M.frames.length - 1])) { st.hidden = false; st.textContent = "지도 예보는 " + dayWord(M.meta.times[M.frames[M.frames.length - 1].i].slice(0, 10)) + "까지라 마지막 시각을 보여 드려요."; }
      M.want = null; drawMapUi();
    } catch (e) { st.textContent = "이 모델의 지도 자료를 불러오지 못했습니다."; }
  }
  async function renderMap(arg) {
    document.title = "날씨 지도 · 골프날씨";
    const [cid, cd, ct] = (arg || "").split("/"), c = cid ? S.byId.get(cid) : null;
    const tee = tparse(ct); M.want = c && /^\d{4}-\d{2}-\d{2}$/.test(cd || "") ? Date.parse(cd + "T" + tl(tee != null ? tee : 7) + ":00+09:00") + 1 : null;
    const favs = store.get("favs", []);
    app.innerHTML = '<div class="msearch"><input class="search" id="mq" type="search" placeholder="골프장 이름 또는 초성으로 지도에서 찾기" autocomplete="off" aria-label="지도에서 골프장 검색"><ul class="list" id="mresults"></ul></div>' +
      '<div class="mapbox"><div id="wmap" aria-label="날씨 지도"></div><canvas id="wparts"></canvas><div class="mapbadge" id="m-badge" aria-live="polite"></div></div>' +
      '<section class="card mapctl"><span class="seg big" role="group" aria-label="표시할 날씨">' + Object.entries(LAYERS).map(([k, l]) => '<button data-mlayer="' + k + '"><span aria-hidden="true">' + l.icon + "</span> " + l.label + "</button>").join("") + "</span>" +
      '<div class="row between"><div class="row"><button class="chip" id="m-play" aria-pressed="false">▶ 재생</button><b id="mt-label" class="num"></b></div></div>' +
      '<div class="slider"><input id="mt" type="range" min="0" max="56" step="1" value="0" aria-label="시각"><div class="ticks" id="mt-ticks" aria-hidden="true"></div></div>' +
      '<div class="chips wrap" role="group" aria-label="빠른 시각"><button class="chip" data-jump="now">지금</button><button class="chip" data-jump="3">+3시간</button><button class="chip" data-jump="morning">내일 아침</button></div>' +
      '<p class="small muted" id="m-stepnote" hidden>3일 뒤부터는 자료가 3시간 간격입니다.</p>' +
      '<div class="legend" id="m-legend"></div><p class="small muted dotkey"><i class="dk-dry"></i>비 없음 <i class="dk-wet"></i>이 시각 비 · 점은 골프장' + (favs.length ? ", 이름표는 즐겨찾기" : "") + '</p><div class="readout" id="m-probe">지도를 누르면 그 지점의 값이 나옵니다.</div><p class="note" id="m-status" hidden></p>' +
      '<details class="mset"><summary>⚙️ 설정</summary><div class="stack"><span class="segwrap"><span class="seglabel">예보 모델</span><span class="seg" role="group" aria-label="날씨 모델">' + MAPMODELS.map(([k, l]) => '<button data-mmodel="' + k + '">' + l + "</button>").join("") + '</span></span><span class="segwrap"><span class="seglabel">시간 간격</span><span class="seg" role="group" aria-label="시간 간격"><button data-mstep="1">1시간</button><button data-mstep="3">3시간</button></span></span>' + (S.vworld ? '<span class="segwrap"><span class="seglabel">배경</span><span class="seg" role="group" aria-label="배경 지도"><button data-base="osm">기본 지도</button><button data-base="sat">위성</button></span></span>' : "") + '<p class="small muted" id="m-run"></p></div></details></section>';
    stopMap(); M.alive = true; M.dark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    if (M.dark) $(".mapbox").classList.add("dk");
    let L; try { L = await loadLeaflet(); } catch (e) { $("#m-status").hidden = false; $("#m-status").textContent = "지도를 불러오지 못했습니다."; return; }
    if (!M.alive || !$("#wmap")) return;
    const map = M.map = L.map("wmap", { minZoom: 6, maxZoom: 12, maxBounds: [[31, 121], [40.5, 135]], preferCanvas: true }).setView(c ? [c.lat, c.lon] : [36.0, 127.8], c ? 10 : 7);
    const setBase = () => {
      (M.base || []).forEach(l => map.removeLayer(l));
      M.base = addBase(L, map, () => { store.set("base", "osm"); setBase(); const st = $("#m-status"); if (st) { st.hidden = false; st.textContent = "VWorld 위성 지도를 불러오지 못해 기본 지도로 돌아왔습니다. VWorld 인증키에 이 사이트 주소가 등록돼 있는지 확인해 주세요."; } });
      document.querySelectorAll("[data-base]").forEach(b => b.setAttribute("aria-pressed", b.dataset.base === (S.vworld ? store.get("base", "osm") : "osm")));
    };
    setBase(); map.attributionControl.addAttribution("날씨: Open-Meteo");
    app.querySelectorAll("[data-base]").forEach(b => b.addEventListener("click", () => { store.set("base", b.dataset.base); const st = $("#m-status"); if (st) st.hidden = true; setBase(); }));
    map.createPane("courses").style.zIndex = 450; const cren = L.canvas({ pane: "courses", tolerance: 8 });   // small dots, generous tap area
    const byCourse = new Map(), marks = [], rad = () => { const z = map.getZoom(); return z >= 11 ? 3.6 : z >= 10 ? 3 : z >= 9 ? 2.5 : z >= 8 ? 2.1 : 1.8; };
    M.dots = [];
    S.courses.forEach(k => { const me = c && k.id === c.id, fav = favs.includes(k.id), big = me || fav;
      const mk = L.circleMarker([k.lat, k.lon], { pane: "courses", renderer: cren, radius: me ? 7 : fav ? 5.5 : rad(), color: "#14201a", weight: big ? 2 : 0.6, fillColor: "#ffd23f", fillOpacity: 1 }).addTo(map);
      if (!big) marks.push(mk);
      if (big) mk.bindTooltip((fav ? "★ " : "") + esc(k.name), { permanent: true, direction: "top", offset: [0, -6], className: "favtip" + (me ? " me" : "") });
      M.dots.push([k, mk]); byCourse.set(k.id, mk);
      mk.bindPopup(() => { const f = M.meta && M.frames[M.fi], d = f ? M.meta.times[f.i].slice(0, 10) : ""; return "<b>" + esc(k.name) + "</b><br>" + esc(place(k)) + '<br><a href="#c/' + encodeURIComponent(k.id) + (d ? "/" + d : "") + '">이날 라운드 예보 보기 ›</a>'; }); });
    const cv = M.pcanvas = $("#wparts"); map.getContainer().appendChild(cv);      // under Leaflet's controls (they sit above every pane)
    const fit = () => { const r = cv.getBoundingClientRect(), d = Math.min(2, window.devicePixelRatio || 1); cv.width = Math.round(r.width * d); cv.height = Math.round(r.height * d); };
    map.on("zoomend", () => { const r = rad(); marks.forEach(m => m.setRadius(r)); });
    fit(); map.on("move zoom", () => { if (cv.width) { const x = cv.getContext("2d"); x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, cv.width, cv.height); } });
    map.on("moveend zoomend", drawWind); map.on("resize", () => { fit(); drawWind(); });
    map.on("click", ev => { if (M.meta) probe(ev.latlng); });
    $("#mt").addEventListener("input", ev => { M.fi = +ev.target.value; setFrame(); drawMapUi(); });
    app.querySelectorAll("[data-jump]").forEach(b => b.addEventListener("click", () => {
      if (!M.meta) return; const j = b.dataset.jump, tmr = new Date(Date.parse(todayKST() + "T12:00:00Z") + 864e5).toISOString().slice(0, 10);
      M.fi = frameAt(j === "now" ? Date.now() : j === "3" ? Date.now() + 3 * 3600e3 : Date.parse(tmr + "T09:00:00+09:00")); setFrame(); drawMapUi();
    }));
    app.querySelectorAll("[data-mstep]").forEach(b => b.addEventListener("click", () => {
      const t = M.meta && M.frames[M.fi] ? frameMs(M.frames[M.fi]) : null; M.step = +b.dataset.mstep; store.set("mapStep", M.step); if (!M.meta) return;
      buildFrames(); M.fi = frameAt(t); setFrame(); drawTicks(); drawMapUi();      // stay near the same time
    }));
    $("#m-play").addEventListener("click", () => {
      const b = $("#m-play");
      if (M.timer) { clearInterval(M.timer); M.timer = null; b.textContent = "▶ 재생"; b.setAttribute("aria-pressed", "false"); return; }
      b.textContent = "❚❚ 멈춤"; b.setAttribute("aria-pressed", "true");
      M.timer = setInterval(() => { M.fi = M.fi >= M.frames.length - 1 ? 0 : M.fi + 1; setFrame(); drawMapUi(); }, M.step === 1 ? 450 : 700);
    });
    app.querySelectorAll("[data-mlayer]").forEach(b => b.addEventListener("click", () => { M.layer = b.dataset.mlayer; store.set("mapLayer", M.layer); drawMapUi(); }));
    app.querySelectorAll("[data-mmodel]").forEach(b => b.addEventListener("click", () => setMapModel(b.dataset.mmodel)));
    const mq = $("#mq"), mres = $("#mresults");
    mq.addEventListener("input", () => {
      const r = search(mq.value);
      mres.innerHTML = r.length ? r.slice(0, 6).map(x => '<li><button class="item" data-go="' + esc(x.c.id) + '"><span><b>' + esc(x.c.name) + "</b></span><small>" + esc(place(x.c)) + (x.hit ? " · 다른 이름: " + esc(x.hit) : "") + "</small></button></li>").join("") + (r.total > 6 ? '<li class="muted small">' + r.total + "곳 중 6곳 · 이름을 더 입력해 보세요</li>" : "") : mq.value.trim() ? '<li class="muted small">찾는 골프장이 없습니다.</li>' : "";
    });
    mres.addEventListener("click", ev => {
      const b = ev.target.closest("[data-go]"); if (!b) return; const k = S.byId.get(b.dataset.go); if (!k) return;
      mq.value = k.name; mres.innerHTML = ""; mq.blur();
      map.setView([k.lat, k.lon], Math.max(map.getZoom(), 10)); const mk = byCourse.get(k.id); if (mk) mk.openPopup();
      if (M.meta) probe({ lat: k.lat, lng: k.lon });
    });
    let avail = MAPMODELS.map(m => m[0]);
    try { const ix = await (await fetch("data/map/index.json", { cache: "no-cache" })).json(); if (ix.models && ix.models.length) avail = ix.models; } catch (e) {}
    app.querySelectorAll("[data-mmodel]").forEach(b => { b.hidden = !avail.includes(b.dataset.mmodel); });   // a model the source stopped updating is not built
    M.fi = 0; M.meta = null; await setMapModel(avail.includes(M.model) ? M.model : avail.includes("ifs") ? "ifs" : avail[0]);
    if (c && M.meta && M.alive) { probe({ lat: c.lat, lng: c.lon }); const mk = byCourse.get(c.id); if (mk) mk.openPopup(); }
  }

  // ---------------- info
  // lead day 1 is today (0–24 h ahead), so the label counts days from today
  function leadName(d) { return d <= 1 ? "오늘" : d === 2 ? "내일" : (d - 1) + "일 뒤"; }
  function scoreTable(region) {
    const R = S.rel && S.rel.regions && S.rel.regions[region]; if (!R) return '<p class="muted small">검증 자료가 없습니다.</p>';
    const ks = ["icon", "blend", "ifs", "aifs", "ukmo", "gfs", "kma"].filter(k => R[k]), leads = []; for (let d = 1; d <= 15; d++) if (ks.some(k => R[k][d])) leads.push(d);
    const cell = (k, d, f) => { const r = R[k][d]; return "<td>" + (r ? f(r) : "—") + "</td>"; };
    const tbl = (title, f) => '<h3 class="small" style="margin-top:6px">' + title + '</h3><div class="scroll"><table><thead><tr><th>모델</th>' + leads.map(d => "<th>" + leadName(d) + "</th>").join("") + "</tr></thead><tbody>" + ks.map(k => "<tr><td>" + MODELS.find(m => m[0] === k)[1] + "</td>" + leads.map(d => cell(k, d, f)).join("") + "</tr>").join("") + "</tbody></table></div>";
    return tbl("신뢰도 점수 (100점 만점)", r => r.score) + tbl("기온 평균오차 (°C)", r => r.t_mae.toFixed(1)) + tbl("풍속 평균오차 (m/s)", r => r.w_mae.toFixed(1)) + tbl("12시간 강수 적중 ETS (1에 가까울수록 좋음)", r => r.ets.toFixed(2));
  }
  function renderInfo() {
    document.title = "안내 · 골프날씨";
    const rel = S.rel, regs = rel && rel.regions ? ["전국", "수도권", "강원", "충청", "영남", "호남", "제주"].filter(r => rel.regions[r]) : [];
    const tbl = rel ? '<div class="chips" id="reg-chips">' + regs.map((r, i) => '<button class="chip" data-reg="' + r + '" aria-pressed="' + (i === 0) + '">' + r + '</button>').join("") + '</div><div id="scoreboard">' + scoreTable("전국") + "</div>" : "";
    const D = (title, body, open) => '<details class="card more"' + (open ? " open" : "") + "><summary>" + title + '</summary><div class="prose">' + body + "</div></details>";
    app.innerHTML = '<section class="hero"><img src="icon.svg" alt=""><div><h1>골프날씨</h1><p>라운딩 가는 골프장의 비·기온·바람을 15일 뒤까지 한눈에.</p></div></section>' +
      '<section class="card"><h2>처음이라면 이렇게</h2><ol class="steps">' +
      "<li><div><b>골프장을 찾습니다</b><span>위쪽 <b style=\"display:inline\">골프장 검색</b>에서 이름을 입력합니다. 초성만 눌러도 됩니다. 예: ㅂㅇㅋㄹㅋ</span></div></li>" +
      "<li><div><b>날짜를 고릅니다</b><span>날짜 줄에서 라운딩 날을 누릅니다. 숫자는 최고·최저 기온과 하루 강수량(㎜)입니다.</span></div></li>" +
      "<li><div><b>티업 시간을 맞춥니다</b><span>티업 시각을 고르면 그때부터 " + ROUND_H + "시간 동안의 비, 기온, 바람을 요약해 줍니다.</span></div></li>" +
      "<li><div><b>한 줄 판정을 봅니다</b><span>라운드 카드 맨 위에 “비 걱정 없어요”, “비 올 가능성 높아요”처럼 결론이 나옵니다. 아래 <b style=\"display:inline\">예보 믿음도</b>(높음·보통·낮음)는 모델들이 같은 말을 하는지, 과거에 얼마나 맞았는지를 합친 것입니다.</span></div></li>" +
      "<li><div><b>자주 가는 곳은 즐겨찾기</b><span>골프장 화면의 ☆ 즐겨찾기를 누르면 첫 화면에 바로 나옵니다.</span></div></li>" +
      "<li><div><b>넓게 보고 싶으면 날씨 지도</b><span>비구름이 언제 지나가는지, 바람이 어디서 센지를 지도에서 시간대별로 볼 수 있습니다.</span></div></li></ol></section>" +
      '<section class="card"><h2>휴대폰에 앱처럼 설치하기</h2><p class="muted" style="margin:0">앱스토어 없이 홈 화면에 아이콘을 만들 수 있습니다. 무료이고, 지울 때는 일반 앱처럼 지우면 됩니다.</p><div class="install">' +
      "<div><h3>아이폰 · 아이패드</h3><ol><li><b>Safari</b>로 이 사이트를 엽니다.</li><li>아래쪽(또는 위쪽) <b>공유 버튼</b>(네모에서 화살표가 위로 나가는 모양)을 누릅니다.</li><li>목록을 내려 <b>홈 화면에 추가</b>를 누릅니다.</li><li>오른쪽 위 <b>추가</b>를 누르면 끝입니다.</li></ol><p class='small muted' style='margin:0'>카카오톡·네이버 앱 안에서 열었다면 먼저 Safari로 열어 주세요.</p></div>" +
      "<div><h3>안드로이드(갤럭시 등)</h3><ol><li><b>Chrome</b>으로 이 사이트를 엽니다.</li><li>오른쪽 위 <b>점 세 개(⋮)</b> 메뉴를 누릅니다.</li><li><b>홈 화면에 추가</b> 또는 <b>앱 설치</b>를 누릅니다.</li><li><b>설치</b>(또는 추가)를 누르면 끝입니다.</li></ol><p class='small muted' style='margin:0'>삼성 인터넷에서는 아래 메뉴(≡) → <b>현재 페이지 추가</b> → <b>홈 화면</b>입니다.</p></div></div></section>" +
      '<section class="card"><h2>화면 읽는 법</h2><ul style="margin:0;padding-left:1.2em;display:grid;gap:6px">' +
      "<li><b>라운드 강수 ㎜</b>(라운드 " + ROUND_H + "시간 합계 기준) — 1㎜ 미만은 거의 못 느끼는 비, 1~3㎜는 우산이 필요한 비, 그 이상은 라운딩이 불편한 비입니다. 판정 문구도 이 기준을 씁니다. 비가 없으면 “–”로 표시합니다.</li>" +
      "<li><b>바람 m/s</b> — 3 이하는 약함, 4~6은 클럽 선택에 영향, 7 이상은 강풍입니다. 화살표는 바람이 불어 가는 방향입니다.</li>" +
      "<li><b>돌풍 m/s</b> — 바람은 10분쯤의 평균이고, 돌풍은 그 사이 순간적으로 가장 세게 부는 바람입니다. 둘의 차이가 크면 잠잠하다가 갑자기 세게 부는 날이라 거리 맞추기가 어렵습니다. 돌풍 10 이상이면 바람 센 날로 보세요. 돌풍은 예보가 어려워 참고용입니다.</li>" +
      "<li><b>5개 모델 중 몇 개가 비</b> — 많을수록 비 올 가능성이 높습니다.</li>" +
      "<li><b>점선 테두리와 “참고” 표시가 있는 날짜</b>(8일 뒤부터) — 참고만 하세요. 날짜가 가까워지면 다시 확인하는 것이 좋습니다.</li></ul></section>" +
      D("날씨 모델 설명", "<ul>" + MODELS.map(([k]) => "<li><b>" + esc(FULL[k]) + "</b>" + ({ icon: " — 1~3일 예보에서 한국 검증 성적이 가장 좋았습니다. 7일차는 신뢰도가 크게 떨어집니다.", blend: " — 기온·바람은 5개 모델을 최근 90일 성적으로 가중 평균하고, 모델마다 평균적으로 높거나 낮게 예보하는 만큼을 예보 기간별로 보정합니다. 강수량은 ICON·AIFS·ECMWF·UKMO의 중앙값입니다.", ifs: " — 4일 이후에 강합니다.", aifs: " — AI 모델. 4~7일 기온·강수에서 가장 좋았습니다. 돌풍 자료가 없습니다.", ukmo: " — 1~3일 강수 적중이 좋습니다.", gfs: " — 참고용. 한국 검증 성적은 낮은 편입니다. 돌풍 자료가 없습니다.", kma: " — 예보관이 보정한 공식 예보. 약 4일까지 제공됩니다. 05시·17시 발표분을 2026-11-10부터 모아 채점하고 있어, 다른 모델보다 표본이 적습니다." }[k] || "") + "</li>").join("") + "</ul>") +
      D("신뢰도 성적표", "<p>과거 예보를 기상청 관측과 매일 자동으로 대조합니다(" + (rel ? "최근 " + rel.init_dates + "일, " + esc(rel.period) + ", " + esc(rel.note) : "") + "). 점수 = 강수 적중 45% + 기온 오차 35% + 풍속 오차 20%. 골프장 화면의 배지는 그 골프장이 속한 지역의 값을 쓰고, 지역 표본이 적으면 전국 값을 씁니다. 리드타임이 긴 칸은 관측이 쌓일 때까지 표본이 적습니다.</p>" + tbl + tbl) +
      D("날씨 지도 자세히", "<p>강수, 기온, 바람을 7일까지 보여줍니다. 1시간 간격은 3일까지이고 그 뒤는 3시간 간격입니다. 기온 지도에는 지점별 기온(°C)이 반투명 숫자로 함께 나옵니다. 바람은 화살표가 불어 가는 방향, 길이와 숫자가 풍속(m/s)입니다. ICON·ECMWF·GFS의 원래 격자를 0.1° 간격으로 다시 계산한 것이라, 골프장 상세 화면의 값(고도 보정)과 조금 다를 수 있습니다.</p>") +
      D("계산 방식", "<ul><li><b>라운드 강수</b>는 티업 시각부터 " + ROUND_H + "시간 동안의 합계입니다.</li><li><b>비 예보 모델 수</b>는 5개 모델(ICON, ECMWF, AIFS, UKMO, GFS) 중 라운드 시간에 " + WET_MM + " mm 이상을 예보한 수입니다.</li><li>기온은 골프장 고도에 맞춰 보정했습니다(100 m당 0.65°C).</li><li>원자료가 3·6시간 간격인 구간은 사이 시각을 보간했습니다.</li><li>예보는 15일까지 나옵니다. ICON과 UKMO는 7일까지만 있고, 8일 뒤부터는 ECMWF·AIFS·GFS와 블렌드(기온·바람은 ECMWF·AIFS·GFS, 강수는 ECMWF·AIFS)만 나옵니다. 점선 테두리 날짜는 참고용입니다.</li></ul>") +
      D("자료 출처", "<ul><li>모델 예보: Open-Meteo 오픈데이터 (CC BY 4.0) — DWD, ECMWF, NOAA NCEP, UK Met Office</li><li>기상청 단기예보: 공공데이터포털</li><li>골프장: 행정안전부 인허가 데이터, © OpenStreetMap contributors (ODbL)</li><li>고도: Copernicus DEM</li></ul>") +
      '<p class="muted small" style="margin:0">개인용으로 만든 개발 중 서비스입니다.</p>';
  }

  // Right-edge fade on tables that scroll sideways, so it is clear there is more to the right.
  function fadeHints() {
    app.querySelectorAll(".scroll").forEach(el => {
      const upd = () => el.classList.toggle("more-r", el.scrollWidth - el.clientWidth - el.scrollLeft > 4);
      if (!el._fade) { el._fade = 1; el.addEventListener("scroll", upd, { passive: true }); }
      upd();
    });
  }
  window.addEventListener("resize", () => fadeHints());

  let toastT = null;
  function toast(msg) {
    let el = $("#toast"); if (!el) { el = document.createElement("div"); el.id = "toast"; el.className = "toast"; el.setAttribute("role", "status"); document.body.appendChild(el); }
    el.textContent = msg; el.classList.add("on"); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove("on"), 2600);
  }
  async function shareRound() {
    const url = location.href, text = S.shareText || document.title;
    if (navigator.share) { try { await navigator.share({ title: "골프날씨", text, url }); return; } catch (e) { if (e && e.name === "AbortError") return; } }
    try { await navigator.clipboard.writeText(text + "\n" + url); toast("링크를 복사했어요. 단톡방에 붙여 넣으세요"); }
    catch (e) { window.prompt("이 링크를 복사하세요", url); }
  }

  // ---------------- events and routing
  app.addEventListener("click", ev => {
    const rg = ev.target.closest("[data-reg]");
    if (rg) { document.querySelectorAll("[data-reg]").forEach(b => b.setAttribute("aria-pressed", b === rg)); $("#scoreboard").innerHTML = scoreTable(rg.dataset.reg); return; }
    const t = ev.target.closest("[data-model],[data-date],[data-step],#fav,#save-round,#share"); if (!t || !S.cur) return;
    if (t.id === "share") { shareRound(); return; }
    if (t.id === "save-round") {
      let r = store.get("rounds", []); const has = r.some(x => x.id === S.cur.id && x.d === S.date && x.t === S.tee);
      r = r.filter(x => !(x.id === S.cur.id && x.d === S.date)); if (!has) r.push({ id: S.cur.id, d: S.date, t: S.tee });
      store.set("rounds", r.filter(x => x.d >= todayKST()).slice(-12)); toast(has ? "내 라운드에서 뺐어요" : "내 라운드에 저장했어요. 첫 화면에서 볼 수 있어요");
    }
    if (t.dataset.model) { S.model = t.dataset.model; store.set("model2", S.model); }
    else if (t.dataset.date) { S.date = t.dataset.date; S.hour = null; }
    else if (t.dataset.step) { S.step = +t.dataset.step; store.set("step", S.step); }
    else if (t.id === "fav") { let f = store.get("favs", []); f = f.includes(S.cur.id) ? f.filter(x => x !== S.cur.id) : [S.cur.id].concat(f); store.set("favs", f); }
    const y = window.scrollY; drawCourse(); window.scrollTo(0, y);
  });
  app.addEventListener("change", ev => { if (ev.target.id === "tee") { S.tee = parseFloat(ev.target.value); store.set("tee", S.tee); S.hour = null; const y = window.scrollY; drawCourse(); window.scrollTo(0, y); } });
  function route() {
    const h = decodeURIComponent(location.hash || "");
    S.cur = null; window.scrollTo(0, 0); stopMap();
    const page = h.startsWith("#c/") ? "" : h === "#info" ? "info" : h.startsWith("#map") ? "map" : "home";
    document.querySelectorAll("[data-nav]").forEach(l => { if (l.dataset.nav === page) l.setAttribute("aria-current", "page"); else l.removeAttribute("aria-current"); });
    if (h.startsWith("#c/")) renderCourse(h.slice(3)); else if (h === "#info") renderInfo(); else if (h.startsWith("#map")) renderMap(h.slice(5)); else renderHome();
  }
  (async function init() {
    try {
      const [c, m, r] = await Promise.all([fetch("data/courses.json").then(x => x.json()), fetch("data/meta.json").then(x => x.json()), fetch("reliability.json").then(x => x.json()).catch(() => null)]);
      c.courses.forEach(k => { k._full = norm(k.name); k._fcho = choOf(k._full); k.name = dname(k.name); });
      S.courses = c.courses; S.byId = new Map(c.courses.map(x => [x.id, x])); S.meta = m; S.rel = r;
      S.vworld = await fetch("data/config.json").then(x => x.ok ? x.json() : {}).then(x => /^[A-Za-z0-9-]{8,80}$/.test(x.vworld || "") ? x.vworld : null).catch(() => null);
      $("#foot-meta").textContent = "골프장 " + c.courses.length + "곳 · 예보 생성 " + m.generated.replace("T", " ").slice(0, 16) + " (한국 시간) · 약 3시간마다 갱신";
    } catch (e) { app.innerHTML = "<p>예보 자료를 불러오지 못했습니다. 잠시 뒤 다시 열어 주세요.</p>"; return; }
    window.addEventListener("hashchange", route); route();
  })();
})();
