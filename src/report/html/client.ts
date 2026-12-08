/**
 * JavaScript del reporte HTML (vanilla, ES2017, sin dependencias).
 * Reglas de seguridad (ADR-007): todo texto que viene del repositorio se inserta
 * con textContent; nunca con innerHTML.
 * Nota: este código vive dentro de un template literal de TypeScript, así que no
 * usa backticks ni la secuencia dólar-llave.
 */
export const CLIENT_SCRIPT = String.raw`
(function () {
  "use strict";
  var data = JSON.parse(document.getElementById("cc-data").textContent);
  var L = data.labels;
  var root = document.getElementById("app");
  var mq = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
  function reduced() { return !!(mq && mq.matches); }

  // ---------- utilidades DOM ----------
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = String(text);
    return e;
  }
  function add(parent) {
    for (var i = 1; i < arguments.length; i++) if (arguments[i]) parent.appendChild(arguments[i]);
    return parent;
  }
  function glyph(c, big) {
    var g = el("span", "glyph k-" + c + (big ? " lg" : ""), L.classification[c].symbol);
    g.setAttribute("aria-hidden", "true");
    return g;
  }
  function labelText(c) { return L.classification[c].text; }
  function pct(n) { return (Math.round(n * 10) / 10).toString().replace(".", ",") + " %"; }
  function shortSha(s) { return s === "STAGED" ? "staged" : s.slice(0, 7); }
  var SVGNS = "http://www.w3.org/2000/svg";

  // ---------- tema: oscuro por defecto; el claro se elige con el botón y se recuerda ----------
  try {
    if (localStorage.getItem("codechess-theme") === "light") document.documentElement.setAttribute("data-theme", "light");
  } catch (e) { /* almacenamiento no disponible */ }

  // ---------- secuencia de jugadas ----------
  var all = [];
  data.game.moves.forEach(function (m, mi) {
    m.plies.forEach(function (p) { all.push({ move: m, mi: mi, ply: p, view: data.views[p.id] || null }); });
  });
  // Precisión acumulada hasta cada jugada (para la barra de evaluación).
  var acc = 0;
  all.forEach(function (e, i) { acc += e.ply.loss; e.running = 100 * (1 - acc / ((i + 1) * 100)); });
  function interesting(e) { return e.ply.classification !== "neutral" || e.ply.findings.length > 0; }
  var showAll = !all.some(interesting);
  var seq = [];
  var cur = 0;
  var frame = "played";
  var fixId = null;
  var timers = [];
  var playing = null;

  // ---------- cabecera ----------
  var top = el("header", "top");
  var left = el("div");
  var g = data.game;
  var brand = el("div", "brand");
  add(brand, document.createTextNode("code"), el("i", null, "chess"), el("span", "what", " · Revisión de partida"));
  add(left,
    brand,
    el("div", "sub", data.meta.range + " · " + g.moves.length + " movimiento(s) · " + all.length + " jugada(s) · " + data.meta.generatedAt));
  var counts = el("div", "counts");
  L.order.forEach(function (c) {
    var n = all.filter(function (e) { return e.ply.classification === c; }).length;
    var chip = el("span", "chip");
    add(chip, glyph(c), el("span", null, labelText(c).toLowerCase() + " " + n));
    counts.appendChild(chip);
  });
  left.appendChild(counts);
  var verdict = el("div", "verdict k-" + data.meta.verdictKey);
  add(verdict, el("span", null, "Veredicto: "), el("b", null, L.verdict[g.verdict]), el("span", "sub", "  ·  " + data.meta.modeNote));
  left.appendChild(verdict);
  if (data.meta.integrations) left.appendChild(el("div", "integrations", data.meta.integrations));
  var accBox = el("div", "accuracy");
  add(accBox, el("span", "sub", "Precisión"), el("b", null, pct(g.accuracy)));
  var themeBtn = el("button", "theme-toggle", "◐");
  themeBtn.type = "button";
  themeBtn.title = "Cambiar tema claro/oscuro";
  themeBtn.setAttribute("aria-label", "Cambiar tema claro u oscuro");
  themeBtn.addEventListener("click", function () {
    var next = document.documentElement.getAttribute("data-theme") === "light" ? "dark" : "light";
    if (next === "light") document.documentElement.setAttribute("data-theme", "light");
    else document.documentElement.removeAttribute("data-theme");
    try { localStorage.setItem("codechess-theme", next); } catch (e) { /* sin almacenamiento */ }
  });
  var soundBtn = el("button", "sound-toggle");
  soundBtn.type = "button";
  function paintSound() {
    var on = sound.isOn();
    soundBtn.textContent = on ? "🔊" : "🔇";
    soundBtn.setAttribute("aria-pressed", String(on));
    soundBtn.title = on ? "Sonido de piezas activado (clic para silenciar)" : "Sonido de piezas silenciado (clic para activar)";
    soundBtn.setAttribute("aria-label", soundBtn.title);
  }
  soundBtn.addEventListener("click", function () { sound.set(!sound.isOn()); paintSound(); });
  add(top, left, accBox, soundBtn, themeBtn);

  // ---------- gráfico de la partida ----------
  var graphCard = el("section", "graph-card");
  graphCard.setAttribute("aria-label", "Gráfico de la partida");
  var gh = el("div", "graph-head");
  add(gh, el("h2", null, "Pérdida por jugada"), el("span", "sub", "Haz clic en una barra para ir a esa jugada"));
  var svg = document.createElementNS(SVGNS, "svg");
  svg.setAttribute("class", "graph");
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("role", "img");
  var moments = el("div", "moments");
  add(graphCard, gh, svg, moments);

  // ---------- disposición ----------
  var layout = el("div", "layout");
  var side = el("nav", "side");
  side.setAttribute("aria-label", "Lista de jugadas");
  var main = el("div", "main");
  var board = el("section", "board");
  board.setAttribute("aria-label", "Tablero");
  var evalbar = el("div", "evalbar");
  evalbar.setAttribute("role", "meter");
  evalbar.setAttribute("aria-label", "Precisión acumulada");
  evalbar.setAttribute("aria-valuemin", "0");
  evalbar.setAttribute("aria-valuemax", "100");
  var evalFill = el("div", "fill");
  var evalVal = el("div", "val");
  add(evalbar, evalFill, evalVal);
  var boardBody = el("div");
  var boardHead = el("div", "board-head");
  var code = el("div", "code");
  code.setAttribute("data-frame", "played");
  var frames = el("div", "frames");
  var tabs = el("div", "tabs");
  tabs.setAttribute("role", "group");
  tabs.setAttribute("aria-label", "Cuadro");
  var tabBtns = {};
  [["before", "Antes"], ["played", "Jugado"], ["suggested", "Sugerido"]].forEach(function (t, i) {
    var b = el("button", null, t[1]);
    b.type = "button";
    b.title = t[1] + " (" + (i + 1) + ")";
    b.addEventListener("click", function () { stopPlay(); setFrame(t[0], true); });
    tabBtns[t[0]] = b;
    tabs.appendChild(b);
  });
  var nav = el("div", "nav");
  function navBtn(txt, label, fn) {
    var b = el("button", null, txt);
    b.type = "button";
    b.title = label;
    b.setAttribute("aria-label", label);
    b.addEventListener("click", fn);
    nav.appendChild(b);
    return b;
  }
  navBtn("⏮", "Primera jugada (Inicio)", function () { stopPlay(); go(0); });
  navBtn("◀", "Jugada anterior (←)", function () { stopPlay(); go(cur - 1); });
  var playBtn = navBtn("⏵", "Reproducir la partida (espacio)", function () { togglePlay(); });
  navBtn("▶", "Jugada siguiente (→)", function () { stopPlay(); go(cur + 1); });
  navBtn("⏭", "Última jugada (Fin)", function () { stopPlay(); go(seq.length - 1); });
  var replayBtn = el("button", "replay", "↻ Repetir");
  replayBtn.type = "button";
  replayBtn.hidden = true;
  replayBtn.title = "Repetir la animación de la jugada sugerida";
  replayBtn.addEventListener("click", function () { stopPlay(); setFrame("suggested", true); });
  add(frames, tabs, replayBtn, nav);
  var frameLabel = el("div", "frame-label");
  frameLabel.setAttribute("aria-live", "polite");
  add(boardBody, boardHead, code, frames, frameLabel);
  add(board, evalbar, boardBody);
  var analysis = el("section", "analysis");
  analysis.setAttribute("aria-label", "Análisis de la jugada");
  analysis.setAttribute("aria-live", "polite");
  add(main, board, analysis);
  add(layout, side, main);

  var footer = el("footer");
  add(footer,
    el("div", null, "Atajos: ← → jugadas · 1 2 3 cuadros · espacio reproducir"),
    el("div", null, "Generado por CodeChess " + data.meta.version + ". Este archivo contiene código de tu repositorio: compártelo con criterio."));

  var wrap = el("div", "wrap");
  add(wrap, top, graphCard, layout, footer);
  root.appendChild(wrap);

  if (all.length === 0) {
    main.replaceChildren(add(el("div", "board"), el("div", "empty-state", "La partida no tiene jugadas TS/JS para revisar.")));
    side.remove();
    graphCard.remove();
    return;
  }

  // ---------- lista de jugadas ----------
  var filterBox = el("label", "filter");
  var filterInput = el("input");
  filterInput.type = "checkbox";
  filterInput.checked = showAll;
  filterInput.addEventListener("change", function () {
    var current = seq[cur];
    showAll = filterInput.checked;
    buildSeq();
    var idx = current ? seq.indexOf(current) : -1;
    renderSide();
    renderGraph();
    go(idx >= 0 ? idx : 0, true);
  });
  add(filterBox, filterInput, el("span", null, "Mostrar también jugadas neutras sin hallazgos"));

  var plyButtons = [];
  function buildSeq() { seq = showAll ? all.slice() : all.filter(interesting); if (seq.length === 0) seq = all.slice(); }

  function renderSide() {
    side.replaceChildren(el("h2", null, "Movimientos"), filterBox);
    plyButtons = [];
    g.moves.forEach(function (m, mi) {
      var entries = seq.filter(function (e) { return e.mi === mi; });
      var box = el("div", "move");
      var head = el("div", "move-head");
      add(head, glyph(m.classification), el("span", "sha", (mi + 1) + ". " + shortSha(m.sha)), el("span", "msg", m.message.split("\n")[0] || "(sin mensaje)"));
      head.title = m.message;
      box.appendChild(head);
      entries.forEach(function (e) {
        var b = el("button", "ply-btn k-" + e.ply.classification);
        b.type = "button";
        add(b, glyph(e.ply.classification), el("span", "sym", e.ply.symbol));
        b.title = e.ply.filePath + " · " + labelText(e.ply.classification);
        b.addEventListener("click", function () { stopPlay(); go(seq.indexOf(e)); });
        plyButtons.push({ entry: e, button: b });
        box.appendChild(b);
      });
      if (m.suppressions.length > 0) {
        var s = el("div", "suppressed", m.suppressions.length + " hallazgo(s) suprimido(s) con codechess-ignore");
        s.title = m.suppressions.map(function (x) { return x.filePath + ":" + x.line + " " + x.ruleId + " — " + x.reason; }).join("\n");
        box.appendChild(s);
      }
      if (entries.length > 0 || showAll) side.appendChild(box);
    });
  }

  // ---------- gráfico ----------
  var cursorRect = null;
  function renderGraph() {
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    var n = seq.length;
    var w = Math.max(n * 12, 120);
    svg.setAttribute("viewBox", "0 0 " + w + " 64");
    var step = w / n;
    var base = document.createElementNS(SVGNS, "line");
    base.setAttribute("x1", "0"); base.setAttribute("x2", String(w));
    base.setAttribute("y1", "62"); base.setAttribute("y2", "62");
    base.setAttribute("stroke", "currentColor"); base.setAttribute("opacity", "0.2");
    svg.appendChild(base);
    seq.forEach(function (e, i) {
      var h = Math.max(3, (e.ply.loss / 100) * 58);
      var r = document.createElementNS(SVGNS, "rect");
      r.setAttribute("class", "bar");
      r.setAttribute("x", String(i * step + step * 0.15));
      r.setAttribute("width", String(step * 0.7));
      r.setAttribute("y", String(62 - h));
      r.setAttribute("height", String(h));
      r.setAttribute("rx", "1.5");
      r.setAttribute("fill", "var(--c-" + e.ply.classification + ")");
      var t = document.createElementNS(SVGNS, "title");
      t.textContent = e.ply.symbol + " · " + labelText(e.ply.classification) + " · pérdida " + e.ply.loss;
      r.appendChild(t);
      r.addEventListener("click", function () { stopPlay(); go(i); });
      svg.appendChild(r);
    });
    cursorRect = document.createElementNS(SVGNS, "rect");
    cursorRect.setAttribute("class", "cursor");
    cursorRect.setAttribute("y", "1");
    cursorRect.setAttribute("height", "62");
    cursorRect.setAttribute("width", String(step));
    cursorRect.setAttribute("rx", "3");
    svg.appendChild(cursorRect);
    svg.setAttribute("aria-label", "Pérdida de cada una de las " + n + " jugadas");

    moments.replaceChildren();
    if (g.keyMoments.length > 0) moments.appendChild(el("span", "sub", "Momentos clave:"));
    g.keyMoments.forEach(function (k) {
      var e = all.find(function (x) { return x.ply.id === k.plyId; });
      if (!e) return;
      var b = el("button", "moment k-" + e.ply.classification);
      b.type = "button";
      add(b, glyph(e.ply.classification), el("span", null, e.ply.symbol));
      b.addEventListener("click", function () {
        stopPlay();
        if (seq.indexOf(e) < 0) { filterInput.checked = true; showAll = true; buildSeq(); renderSide(); renderGraph(); }
        go(seq.indexOf(e));
      });
      moments.appendChild(b);
    });
  }

  // ---------- código ----------
  function decisiveLine(e) {
    return e.view && e.view.decisive ? e.view.decisive.line : null;
  }
  function renderRows(rows, entry, variant) {
    code.replaceChildren();
    code.className = "code variant-" + variant;
    if (!rows || rows.length === 0) {
      code.appendChild(el("div", "empty", "No hay código para mostrar en esta jugada."));
      return;
    }
    var findingLines = {};
    entry.ply.findings.forEach(function (f) { for (var l = f.range.startLine; l <= f.range.endLine; l++) findingLines[l] = true; });
    var decisive = variant === "played" ? decisiveLine(entry) : null;
    var placed = false;
    var hasBefore = rows.some(function (r) { return r.kind === "context" || r.kind === "removed"; });
    if (!hasBefore && variant === "played") {
      var empty = el("div", "empty empty-before", "Este símbolo no existía antes del movimiento.");
      empty.setAttribute("data-only", "before");
      code.appendChild(empty);
    }
    rows.forEach(function (r) {
      var kind = r.kind === "context" ? "ctx" : r.kind === "removed" ? "del" : r.kind === "added" ? "add" : "gap";
      var row = el("div", "row " + kind);
      var inner = el("div", "in");
      if (kind === "gap") {
        inner.appendChild(el("span", "txt", "⋯ " + r.hidden + " líneas sin cambios"));
      } else {
        add(inner,
          el("span", "ln", r.oldNo === undefined ? "" : r.oldNo),
          el("span", "ln", r.newNo === undefined ? "" : r.newNo),
          el("span", "sign"),
          el("span", "txt", r.text));
        var badgeCell = el("span", "badge");
        if (variant === "played" && !placed && decisive !== null && r.newNo === decisive && kind !== "del") {
          badgeCell.appendChild(glyph(entry.ply.classification));
          row.classList.add("hl", "k-" + entry.ply.classification);
          placed = true;
        } else if (variant === "played" && r.newNo !== undefined && kind !== "del" && findingLines[r.newNo]) {
          row.classList.add("hl", "k-neutral");
        }
        inner.appendChild(badgeCell);
      }
      row.appendChild(inner);
      code.appendChild(row);
    });
  }

  function clearTimers() { timers.forEach(clearTimeout); timers = []; }
  function snap(state) {
    code.classList.add("instant");
    code.setAttribute("data-frame", state);
    void code.offsetHeight;
    code.classList.remove("instant");
  }


  // ---------- sonido de piezas (Web Audio, sintetizado: sin archivos ni red) ----------
  var sound = (function () {
    var enabled = true;
    try { enabled = localStorage.getItem("codechess-sound") !== "off"; } catch (err) { /* sin almacenamiento */ }
    var ctx = null;
    var lastWhen = 0;
    var count = { move: 0, capture: 0 };
    var log = [];
    function context() {
      if (!enabled) return null;
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      if (!ctx) { try { ctx = new AC(); } catch (err) { return null; } }
      if (ctx.state === "suspended" && ctx.resume) ctx.resume();
      return ctx;
    }
    function noise(c, seconds) {
      var len = Math.max(1, Math.floor(c.sampleRate * seconds));
      var buf = c.createBuffer(1, len, c.sampleRate);
      var data = buf.getChannelData(0);
      for (var i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
      return buf;
    }
    // Golpe de madera: ruido corto filtrado + un tono grave muy breve.
    function knock(c, when, freq, level) {
      var src = c.createBufferSource();
      src.buffer = noise(c, 0.05);
      var bp = c.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = freq;
      bp.Q.value = 5;
      var g = c.createGain();
      g.gain.setValueAtTime(level, when);
      g.gain.exponentialRampToValueAtTime(0.001, when + 0.09);
      src.connect(bp); bp.connect(g); g.connect(c.destination);
      src.start(when); src.stop(when + 0.1);
      var o = c.createOscillator();
      o.type = "sine";
      o.frequency.setValueAtTime(freq / 9, when);
      o.frequency.exponentialRampToValueAtTime(freq / 18, when + 0.07);
      var og = c.createGain();
      og.gain.setValueAtTime(level * 0.7, when);
      og.gain.exponentialRampToValueAtTime(0.001, when + 0.08);
      o.connect(og); og.connect(c.destination);
      o.start(when); o.stop(when + 0.09);
    }
    function slot(c, delayMs) {
      var when = Math.max(c.currentTime + delayMs / 1000, lastWhen + 0.07);
      lastWhen = when;
      return when;
    }
    return {
      log: log,
      isOn: function () { return enabled; },
      set: function (on) {
        enabled = on;
        try { localStorage.setItem("codechess-sound", on ? "on" : "off"); } catch (err) { /* sin almacenamiento */ }
      },
      reset: function () { count = { move: 0, capture: 0 }; lastWhen = 0; },
      move: function (delayMs) {
        var c = context();
        if (!c || count.move >= 8) return;
        count.move++;
        knock(c, slot(c, delayMs), 1900, 0.35);
        log.push({ type: "move", at: delayMs });
      },
      capture: function (delayMs) {
        var c = context();
        if (!c || count.capture >= 3) return;
        count.capture++;
        var when = slot(c, delayMs);
        knock(c, when, 1300, 0.4);
        knock(c, when + 0.06, 950, 0.3);
        log.push({ type: "capture", at: delayMs });
      },
      best: function (delayMs) {
        var c = context();
        if (!c) return;
        var when = c.currentTime + delayMs / 1000;
        [523.25, 659.25, 783.99].forEach(function (f, i) {
          var o = c.createOscillator();
          o.type = "sine";
          o.frequency.value = f;
          var g = c.createGain();
          g.gain.setValueAtTime(0.0001, when + i * 0.04);
          g.gain.exponentialRampToValueAtTime(0.12, when + i * 0.04 + 0.03);
          g.gain.exponentialRampToValueAtTime(0.0001, when + i * 0.04 + 0.6);
          o.connect(g); g.connect(c.destination);
          o.start(when + i * 0.04); o.stop(when + i * 0.04 + 0.65);
        });
        log.push({ type: "best", at: delayMs });
      },
    };
  })();

  // ---------- reacomodo de piezas: tokenizador y emparejamiento ----------
  var TOKEN_RE = /\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\`(?:\\.|[^\`\\])*\`|[A-Za-z_$][\w$]*|\d[\w.]*|=>|===|!==|==|!=|<=|>=|&&|\|\||\?\?|\?\.|\.\.\.|[\s\S]/g;
  function tokenize(text) {
    var out = [];
    var m;
    TOKEN_RE.lastIndex = 0;
    while ((m = TOKEN_RE.exec(text)) !== null) {
      var t = m[0];
      if (/^\s+$/.test(t)) { out.push({ text: t, space: true }); continue; }
      // Una pieza no ocupa varias líneas: los tokens multilínea se parten por línea.
      var parts = t.split("\n");
      parts.forEach(function (part, i) {
        if (i > 0) out.push({ text: "\n", space: true });
        if (part) out.push({ text: part, space: false });
      });
    }
    return out;
  }
  var MATCH_LIMIT = 1500;
  function matchTokens(a, b) {
    var ai = [], bi = [];
    a.forEach(function (t, i) { if (!t.space) ai.push(i); });
    b.forEach(function (t, j) { if (!t.space) bi.push(j); });
    if (ai.length > MATCH_LIMIT || bi.length > MATCH_LIMIT) return null;
    var n = ai.length, m = bi.length;
    var aToB = a.map(function () { return -1; });
    var bToA = b.map(function () { return -1; });
    var dp = [];
    for (var x = 0; x <= n; x++) dp.push(new Uint16Array(m + 1));
    for (var i = n - 1; i >= 0; i--) {
      for (var j = m - 1; j >= 0; j--) {
        dp[i][j] = a[ai[i]].text === b[bi[j]].text ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
    var p = 0, q = 0;
    while (p < n && q < m) {
      if (a[ai[p]].text === b[bi[q]].text) { aToB[ai[p]] = bi[q]; bToA[bi[q]] = ai[p]; p++; q++; }
      else if (dp[p + 1][q] >= dp[p][q + 1]) p++;
      else q++;
    }
    // Segunda pasada: las palabras iguales que cambiaron de lugar viajan en vez de desaparecer.
    var pool = {};
    bi.forEach(function (jj) {
      if (bToA[jj] !== -1) return;
      var key = "k" + b[jj].text;
      (pool[key] = pool[key] || []).push(jj);
    });
    ai.forEach(function (ii) {
      if (aToB[ii] !== -1) return;
      var list = pool["k" + a[ii].text];
      if (list && list.length) { var jj = list.shift(); aToB[ii] = jj; bToA[jj] = ii; }
    });
    return { aToB: aToB, bToA: bToA };
  }

  function renderTokens(board, tokens) {
    board.replaceChildren();
    return tokens.map(function (t) {
      if (t.space) { board.appendChild(document.createTextNode(t.text)); return null; }
      var sp = el("span", "tok", t.text);
      board.appendChild(sp);
      return sp;
    });
  }
  function rectsOf(spans, origin) {
    return spans.map(function (sp) {
      if (!sp) return null;
      var r = sp.getBoundingClientRect();
      return { x: r.left - origin.left, y: r.top - origin.top };
    });
  }

  // Reacomoda el código jugado (from) hasta la jugada sugerida (to), como piezas de ajedrez.
  function playMorph(s, animate) {
    code.replaceChildren();
    code.className = "code variant-suggested morph";
    var wrap = el("div", "morph-wrap");
    var board = el("pre", "morph-board");
    var layer = el("div", "morph-layer");
    layer.setAttribute("aria-hidden", "true");
    add(wrap, board, layer);
    code.appendChild(wrap);
    board.setAttribute("aria-label", "Código sugerido");

    var A = tokenize(s.from), B = tokenize(s.to);
    var match = matchTokens(A, B);
    var canAnimate = animate && !reduced() && match !== null && typeof board.animate === "function";

    function markNew(spans) {
      if (!match) return;
      spans.forEach(function (sp, j) { if (sp && match.bToA[j] === -1) sp.classList.add("tok-new"); });
    }

    if (!canAnimate) {
      markNew(renderTokens(board, B));
      if (animate) { sound.reset(); sound.best(0); }
      return;
    }

    sound.reset();
    var fromSpans = renderTokens(board, A);
    var fromRects = rectsOf(fromSpans, wrap.getBoundingClientRect());
    timers.push(setTimeout(function () {
      var toSpans = renderTokens(board, B);
      var toRects = rectsOf(toSpans, wrap.getBoundingClientRect());
      var STAGGER = 70, DUR = 550, MAX_DELAY = 1300;
      var order = 0;

      // Capturas: las piezas que sobran salen del tablero.
      var captured = 0;
      A.forEach(function (t, i) {
        if (t.space || match.aToB[i] !== -1) return;
        var r = fromRects[i];
        var ghost = el("span", "tok captured", t.text);
        ghost.style.left = r.x + "px";
        ghost.style.top = r.y + "px";
        layer.appendChild(ghost);
        var delay = Math.min(captured * 45, 450);
        captured++;
        var anim = ghost.animate(
          [{ transform: "none", opacity: 1 }, { transform: "translate(-28px, 14px) rotate(-14deg)", opacity: 0 }],
          { duration: 480, delay: delay, easing: "ease-in", fill: "forwards" },
        );
        anim.onfinish = function () { ghost.remove(); };
        sound.capture(delay);
      });

      // Piezas que se mueven (se levantan, viajan en arco y aterrizan) y piezas nuevas.
      B.forEach(function (t, j) {
        var sp = toSpans[j];
        if (!sp) return;
        var i = match.bToA[j];
        if (i === -1) {
          sp.classList.add("tok-new");
          var dNew = Math.min(300 + order * STAGGER, MAX_DELAY);
          order++;
          sp.animate(
            [
              { transform: "translateY(-26px) scale(1.25)", opacity: 0 },
              { transform: "translateY(3px) scale(1)", opacity: 1, offset: 0.8 },
              { transform: "none", opacity: 1 },
            ],
            { duration: DUR, delay: dNew, easing: "ease-out", fill: "backwards" },
          );
          sound.move(dNew + DUR * 0.8);
          return;
        }
        var from = fromRects[i], to = toRects[j];
        var dx = from.x - to.x, dy = from.y - to.y;
        if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;
        var dMove = Math.min(order * STAGGER, MAX_DELAY);
        order++;
        sp.animate(
          [
            { transform: "translate(" + dx + "px, " + dy + "px)", boxShadow: "0 0 0 rgba(0,0,0,0)" },
            { transform: "translate(" + dx / 2 + "px, " + (dy / 2 - 18) + "px) scale(1.15)", boxShadow: "0 8px 12px rgba(0,0,0,.28)", offset: 0.5 },
            { transform: "translate(0px, 0px) scale(0.96)", boxShadow: "0 1px 2px rgba(0,0,0,.2)", offset: 0.88 },
            { transform: "none", boxShadow: "0 0 0 rgba(0,0,0,0)" },
          ],
          { duration: DUR, delay: dMove, easing: "ease-in-out", fill: "backwards" },
        );
        sound.move(dMove + DUR * 0.88);
      });

      var total = Math.min(MAX_DELAY, order * STAGGER) + DUR + 120;
      sound.best(total);
    }, 400));
  }

  function noSuggestionReason(e) {
    if (e.ply.bestMove && !e.ply.bestMove.code) return "La IA no propuso código para esta jugada.";
    var anyAi = all.some(function (x) { return !!x.ply.bestMove; });
    if (anyAi) return "Sin jugada sugerida para esta jugada.";
    return "Sin jugada sugerida: ninguna regla propone un arreglo automático y no hay evaluación con IA (usa --ai, Ollama o /codechess-review).";
  }

  function setFrame(f, animate) {
    var e = seq[cur];
    clearTimers();
    var suggestions = e.view ? e.view.suggestions : [];
    if (f === "suggested" && suggestions.length === 0) f = "played";
    frame = f;
    Object.keys(tabBtns).forEach(function (k) { tabBtns[k].setAttribute("aria-pressed", String(k === f)); });
    tabBtns.suggested.disabled = suggestions.length === 0;
    var sugTitle = suggestions.length === 0 ? noSuggestionReason(e) : "Sugerido (3): la mejor jugada, con animación";
    tabBtns.suggested.title = sugTitle;
    tabBtns.suggested.setAttribute("aria-label", sugTitle);
    replayBtn.hidden = f !== "suggested";

    var emptyBefore;
    if (f === "suggested") {
      var s = suggestions.find(function (x) { return x.id === fixId; }) || suggestions[0];
      fixId = s.id;
      frameLabel.textContent = (s.source === "ai" ? "Jugada sugerida (IA): " : "Arreglo automático (regla): ") + s.description;
      playMorph(s, animate);
      return;
    } else {
      renderRows(e.view ? e.view.rows : [], e, "played");
      frameLabel.textContent = f === "before"
        ? "Antes del movimiento: el código tal como estaba."
        : "Jugado: en rojo lo que se quitó, en verde lo que se añadió.";
    }
    emptyBefore = code.querySelector(".empty-before");

    var target = f === "before" ? "before" : "played";
    if (emptyBefore) emptyBefore.hidden = target !== "before";
    if (!animate || reduced() || target === "before") { snap(target); return; }
    snap("before");
    if (emptyBefore) emptyBefore.hidden = false;
    timers.push(setTimeout(function () {
      if (emptyBefore) emptyBefore.hidden = true;
      code.setAttribute("data-frame", "played");
    }, 450));
  }

  // ---------- panel de análisis ----------
  function renderAnalysis(e) {
    var p = e.ply;
    analysis.replaceChildren();
    var h = el("h2");
    add(h, glyph(p.classification, true), el("span", "tag k-" + p.classification, labelText(p.classification)), el("span", null, p.symbol));
    analysis.appendChild(h);
    var natures = p.natures.map(function (n) { return L.nature[n]; }).join(" + ");
    analysis.appendChild(el("p", "lead", p.filePath + " · " + natures + (p.loss > 0 ? " · pérdida " + p.loss : "")));

    if (p.bestMove) {
      var bm = el("article", "finding best-move");
      var bmTitle = el("div");
      add(bmTitle, el("span", "rule", "★ IA"), el("span", "title", "Mejor jugada · " + L.gap[p.bestMove.gap]));
      bm.appendChild(bmTitle);
      bm.appendChild(el("div", null, p.bestMove.description));
      if (p.bestMove.code) {
        bm.appendChild(el("pre", null, p.bestMove.code));
        var bmBtn = el("button", "fix-btn", "▶ Ver la jugada sugerida");
        bmBtn.type = "button";
        bmBtn.addEventListener("click", function () { stopPlay(); fixId = "best-move"; setFrame("suggested", true); });
        bm.appendChild(bmBtn);
      }
      analysis.appendChild(bm);
    }
    if (p.findings.length === 0 && !p.bestMove) {
      analysis.appendChild(el("p", null, "Sin hallazgos en esta jugada."));
    }
    var negativesWithoutFix = 0;
    p.findings.forEach(function (f) {
      var neg = f.kind === "negative";
      var card = el("article", "finding " + (neg ? "neg-" + f.severity : "pos"));
      var title = el("div");
      add(title, el("span", "rule", (neg ? "−" : "+") + " " + (f.ruleId || "IA")), el("span", "title", data.ruleTitles[f.ruleId] || f.ruleId || "Hallazgo"));
      card.appendChild(title);
      var where = f.range.startLine === f.range.endLine ? "línea " + f.range.startLine : "líneas " + f.range.startLine + "–" + f.range.endLine;
      card.appendChild(el("div", "meta", neg
        ? where + " · severidad " + L.severity[f.severity] + " · confianza " + f.confidence.toFixed(2) + " · impacto " + f.impact.toFixed(1)
        : where));
      card.appendChild(el("div", null, f.explanation));
      card.appendChild(el("pre", null, f.evidence));
      if (f.suggestion) {
        var todo = el("div", "todo");
        add(todo, el("b", null, "Qué hacer: "), el("span", null, f.suggestion));
        card.appendChild(todo);
      }
      if (f.fix) {
        var b = el("button", "fix-btn", "▶ Ver la jugada sugerida");
        b.type = "button";
        b.addEventListener("click", function () { stopPlay(); fixId = f.id; setFrame("suggested", true); });
        card.appendChild(b);
      } else if (neg) {
        negativesWithoutFix++;
      }
      analysis.appendChild(card);
    });
    if (negativesWithoutFix > 0 && !p.bestMove) {
      analysis.appendChild(el("p", "note", "La jugada sugerida con código para estos hallazgos llegará con la evaluación por IA (fase 2). Por ahora, guíate por \"Qué hacer\"."));
    }
  }

  // ---------- navegación ----------
  function renderHead(e) {
    boardHead.replaceChildren();
    var where = el("div", "where");
    add(where,
      el("div", "file", e.ply.filePath + " · movimiento " + (e.mi + 1) + " (" + shortSha(e.move.sha) + ")"),
      el("div", "symbol", e.ply.symbol),
      el("div", "natures", e.ply.natures.map(function (n) { return L.nature[n]; }).join(" + ")));
    add(boardHead, glyph(e.ply.classification, true), where);
  }

  function go(i, keepFrame) {
    if (seq.length === 0) return;
    cur = Math.max(0, Math.min(seq.length - 1, i));
    var e = seq[cur];
    fixId = null;
    renderHead(e);
    renderAnalysis(e);
    plyButtons.forEach(function (x) {
      var on = x.entry === e;
      x.button.setAttribute("aria-current", String(on));
      if (on && x.button.scrollIntoView) x.button.scrollIntoView({ block: "nearest" });
    });
    if (cursorRect) cursorRect.setAttribute("x", String(cur * (Number(svg.getAttribute("viewBox").split(" ")[2]) / seq.length)));
    var v = Math.max(0, Math.min(100, e.running));
    evalFill.style.height = v + "%";
    evalVal.textContent = Math.round(v) + "";
    evalbar.setAttribute("aria-valuenow", String(Math.round(v)));
    setFrame(keepFrame ? frame : "played", true);
  }

  function stopPlay() {
    if (playing) { clearInterval(playing); playing = null; playBtn.textContent = "⏵"; }
  }
  function togglePlay() {
    if (playing) { stopPlay(); return; }
    playBtn.textContent = "⏸";
    if (cur >= seq.length - 1) go(0);
    playing = setInterval(function () {
      if (cur >= seq.length - 1) { stopPlay(); return; }
      go(cur + 1);
    }, reduced() ? 2000 : 3200);
  }

  document.addEventListener("keydown", function (ev) {
    if (ev.target && (ev.target.tagName === "INPUT" || ev.target.tagName === "TEXTAREA")) return;
    var k = ev.key;
    if (k === "ArrowRight") { stopPlay(); go(cur + 1); }
    else if (k === "ArrowLeft") { stopPlay(); go(cur - 1); }
    else if (k === "Home") { stopPlay(); go(0); }
    else if (k === "End") { stopPlay(); go(seq.length - 1); }
    else if (k === "1") { stopPlay(); setFrame("before", true); }
    else if (k === "2") { stopPlay(); setFrame("played", true); }
    else if (k === "3") { stopPlay(); setFrame("suggested", true); }
    else if (k === " " && ev.target === document.body) { togglePlay(); }
    else return;
    ev.preventDefault();
  });

  paintSound();
  // Solo para tests automáticos: no afecta al usuario.
  window.__codechess = { tokenize: tokenize, matchTokens: matchTokens, soundLog: sound.log };
  buildSeq();
  renderSide();
  renderGraph();
  go(0);
})();
`;
