/* ============================================================
 * Java-Labor – Processing-Laufzeit (Zeichenfläche, Stil, Eingabe)
 * ------------------------------------------------------------
 * Ein Objekt dieser Klasse gehört zur Zeichenfläche der Seite.
 * Der Interpreter ruft über die PApplet-Funktionen (papplet.js)
 * die Methoden hier auf. Ohne Canvas (z. B. in Tests) wird nur
 * der Zustand verwaltet und nichts gezeichnet.
 * ============================================================ */
(function (JL) {
  'use strict';

  const C = { // Konstanten wie in Processing
    CORNER: 0, CORNERS: 1, RADIUS: 2, CENTER: 3, LEFT: 37, RIGHT: 39, UP: 38, DOWN: 40, TOP: 101, BOTTOM: 102, BASELINE: 0,
    RGB: 1, HSB: 3, CLOSE: 2, OPEN: 1, CHORD: 2, PIE: 3, POINTS: 3, LINES: 5, TRIANGLES: 9, TRIANGLE_FAN: 11, TRIANGLE_STRIP: 10, QUADS: 17,
    CODED: 65535, SHIFT: 16, CONTROL: 17, ALT: 18, BACKSPACE: 8, TAB: 9, ENTER: 10, RETURN: 13, ESC: 27, DELETE: 127,
  };

  class ProcessingRuntime {
    constructor() {
      this.canvas = null;     // sichtbare Zeichenfläche
      this.g = null;          // 2D-Kontext
      this.scale = 1;         // Anzeigefaktor (Zoom)
      this.dpr = 1;
      this.listeners = [];    // z. B. Overlay neu zeichnen
      this.input = { mx: 0, my: 0, pressed: false, button: 0, keyDown: false, key: 0, keyCode: 0, events: [] };
      this.startTime = 0;
      this.reset();
    }

    // ---------- Zeichenfläche anbinden ----------
    attach(canvas) {
      this.canvas = canvas;
      this.g = canvas.getContext('2d');
      this.applySize();
    }
    setScale(s) {
      if (Math.abs(s - this.scale) < 1e-3) return;
      // Bisherigen Inhalt mitnehmen, damit nichts verloren geht
      let old = null;
      if (this.canvas && this.canvas.width) { old = document.createElement('canvas'); old.width = this.canvas.width; old.height = this.canvas.height; old.getContext('2d').drawImage(this.canvas, 0, 0); }
      this.scale = s;
      this.applySize(old);
    }
    applySize(old) {
      if (!this.canvas) return;
      this.dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
      const f = this.scale * this.dpr;
      const t = this.g.getTransform ? this.g.getTransform() : null;
      this.canvas.width = Math.max(1, Math.round(this.width * f));
      this.canvas.height = Math.max(1, Math.round(this.height * f));
      this.canvas.style.width = Math.round(this.width * this.scale) + 'px';
      this.canvas.style.height = Math.round(this.height * this.scale) + 'px';
      if (old) { this.g.setTransform(1, 0, 0, 1, 0, 0); this.g.imageSmoothingEnabled = true; this.g.drawImage(old, 0, 0, this.canvas.width, this.canvas.height); }
      this.g.lineCap = 'round';
      this.g.lineJoin = 'miter';
      if (t && old) {
        // Benutzer-Transformation relativ zur Basis erhalten
        this.g.setTransform(f, 0, 0, f, 0, 0);
      } else this.baseTransform();
      this.emit('size');
    }
    baseTransform() { if (this.g) { const f = this.scale * this.dpr; this.g.setTransform(f, 0, 0, f, 0, 0); } }
    on(fn) { this.listeners.push(fn); }
    emit(what) { for (const f of this.listeners) { try { f(what, this); } catch (e) { console.error(e); } } }

    // ---------- Start eines Sketches ----------
    reset() {
      this.width = 100;
      this.height = 100;
      this.style = this.defaultStyle();
      this.styleStack = [];
      this.colorModeV = { mode: C.RGB, max: [255, 255, 255, 255] };
      this.looping = true;
      this.redrawRequested = false;
      this.exitRequested = false;
      this.targetFps = 60;
      this.shape = null;
      this.lastShape = null;
      this.lastMouse = { x: 0, y: 0 };
      this.noiseSeed(0);
      this.startTime = (typeof performance !== 'undefined' ? performance.now() : Date.now());
      this.calls = 0;
      if (this.canvas) this.applySize();
      this.clearBg();
      this.emit('reset');
    }
    defaultStyle() {
      return { fill: [255, 255, 255, 255], stroke: [0, 0, 0, 255], sw: 1, rectMode: C.CORNER, ellipseMode: C.CENTER, textSize: 12, alignX: C.LEFT, alignY: C.BASELINE };
    }
    clearBg() { this.background([204, 204, 204, 255]); }

    size(w, h) {
      this.width = Math.max(1, w | 0);
      this.height = Math.max(1, h | 0);
      if (this.canvas) this.applySize();
      this.clearBg();
    }

    // ---------- Farben ----------
    /** Liefert [r,g,b,a] (0–255) aus Processing-Farbargumenten. isIntColor: erstes Argument war ein int. */
    color(args, isIntColor) {
      const cm = this.colorModeV;
      const clamp = (v, max) => Math.max(0, Math.min(255, (v / max) * 255));
      if (args.length <= 2) {
        const v = args[0];
        const alpha = args.length === 2 ? clamp(args[1], cm.max[3]) : 255;
        if (isIntColor && !((v & 0xFF000000) === 0 && v <= cm.max[0])) {
          // ARGB-Farbe (z. B. aus color() oder #FF0000)
          const a = (v >>> 24) & 255;
          return [(v >> 16) & 255, (v >> 8) & 255, v & 255, args.length === 2 ? alpha : a];
        }
        const g = clamp(v, cm.max[0]);
        return [g, g, g, alpha];
      }
      const a = args.length >= 4 ? clamp(args[3], cm.max[3]) : 255;
      if (cm.mode === C.HSB) {
        const [r, g, b] = hsbToRgb(args[0] / cm.max[0], args[1] / cm.max[1], args[2] / cm.max[2]);
        return [r * 255, g * 255, b * 255, a];
      }
      return [clamp(args[0], cm.max[0]), clamp(args[1], cm.max[1]), clamp(args[2], cm.max[2]), a];
    }
    toInt(c) { return ((Math.round(c[3]) << 24) | (Math.round(c[0]) << 16) | (Math.round(c[1]) << 8) | Math.round(c[2])) | 0; }
    fromInt(v) { return [(v >> 16) & 255, (v >> 8) & 255, v & 255, (v >>> 24) & 255]; }
    css(c) { return `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${(c[3] / 255).toFixed(3)})`; }
    colorMode(mode, maxes) {
      this.colorModeV = { mode, max: maxes || (mode === C.HSB ? [255, 255, 255, 255] : [255, 255, 255, 255]) };
    }

    // ---------- Stil ----------
    fill(c) { this.style.fill = c; }
    noFill() { this.style.fill = null; }
    stroke(c) { this.style.stroke = c; }
    noStroke() { this.style.stroke = null; }
    strokeWeight(w) { this.style.sw = w; }

    background(c) {
      this.calls++;
      if (!this.g) return;
      const g = this.g;
      g.save();
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, this.canvas.width, this.canvas.height);
      g.fillStyle = this.css(c);
      g.fillRect(0, 0, this.canvas.width, this.canvas.height);
      g.restore();
      this.lastShape = null;
    }

    // ---------- Formen ----------
    /** Zeichnet einen Pfad mit aktuellem Stil und merkt sich die Umrandung (für die Markierung). */
    paint(build, pts, noFill) {
      this.calls++;
      this.recordBox(pts);
      if (!this.g) return;
      const g = this.g, st = this.style;
      g.beginPath();
      build(g);
      if (st.fill && !noFill) { g.fillStyle = this.css(st.fill); g.fill(); }
      if (st.stroke && st.sw > 0) { g.strokeStyle = this.css(st.stroke); g.lineWidth = st.sw; g.stroke(); }
    }
    recordBox(pts) {
      if (!pts || !pts.length) return;
      const m = this.g ? this.g.getTransform() : null;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const [x, y] of pts) {
        let X = x, Y = y;
        if (m) { X = (m.a * x + m.c * y + m.e) / this.dpr; Y = (m.b * x + m.d * y + m.f) / this.dpr; }
        x0 = Math.min(x0, X); y0 = Math.min(y0, Y); x1 = Math.max(x1, X); y1 = Math.max(y1, Y);
      }
      const pad = (this.style.stroke ? this.style.sw / 2 : 0) * (m ? Math.hypot(m.a, m.b) / this.dpr : 1);
      this.lastShape = { x: x0 - pad, y: y0 - pad, w: x1 - x0 + 2 * pad, h: y1 - y0 + 2 * pad };
    }
    rectBox(x, y, w, h, mode) {
      if (mode === C.CENTER) return [x - w / 2, y - h / 2, w, h];
      if (mode === C.RADIUS) return [x - w, y - h, 2 * w, 2 * h];
      if (mode === C.CORNERS) return [Math.min(x, w), Math.min(y, h), Math.abs(w - x), Math.abs(h - y)];
      return [x, y, w, h];
    }
    rect(x, y, w, h, r) {
      [x, y, w, h] = this.rectBox(x, y, w, h, this.style.rectMode);
      const pts = [[x, y], [x + w, y + h]];
      this.paint((g) => { if (r && g.roundRect) g.roundRect(x, y, w, h, r); else g.rect(x, y, w, h); }, pts);
    }
    ellipse(x, y, w, h) {
      const m = this.style.ellipseMode;
      let cx = x, cy = y, rx = w / 2, ry = h / 2;
      if (m === C.RADIUS) { rx = w; ry = h; }
      else if (m === C.CORNER) { cx = x + w / 2; cy = y + h / 2; }
      else if (m === C.CORNERS) { cx = (x + w) / 2; cy = (y + h) / 2; rx = Math.abs(w - x) / 2; ry = Math.abs(h - y) / 2; }
      rx = Math.abs(rx); ry = Math.abs(ry);
      this.paint((g) => g.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2), [[cx - rx, cy - ry], [cx + rx, cy + ry], [cx - rx, cy + ry], [cx + rx, cy - ry]]);
    }
    arc(x, y, w, h, a0, a1, mode) {
      const m = this.style.ellipseMode;
      let cx = x, cy = y, rx = w / 2, ry = h / 2;
      if (m === C.RADIUS) { rx = w; ry = h; } else if (m === C.CORNER) { cx = x + w / 2; cy = y + h / 2; }
      const st = this.style;
      this.calls++;
      this.recordBox([[cx - rx, cy - ry], [cx + rx, cy + ry]]);
      if (!this.g) return;
      const g = this.g;
      if (st.fill) { g.beginPath(); g.moveTo(cx, cy); g.ellipse(cx, cy, rx, ry, 0, a0, a1); g.closePath(); g.fillStyle = this.css(st.fill); g.fill(); }
      if (st.stroke && st.sw > 0) {
        g.beginPath();
        if (mode === C.PIE) { g.moveTo(cx, cy); g.ellipse(cx, cy, rx, ry, 0, a0, a1); g.closePath(); }
        else { g.ellipse(cx, cy, rx, ry, 0, a0, a1); if (mode === C.CHORD) g.closePath(); }
        g.strokeStyle = this.css(st.stroke); g.lineWidth = st.sw; g.stroke();
      }
    }
    line(x1, y1, x2, y2) {
      this.paint((g) => { g.moveTo(x1, y1); g.lineTo(x2, y2); }, [[x1, y1], [x2, y2]], true);
    }
    point(x, y) {
      const st = this.style;
      this.calls++;
      this.recordBox([[x, y]]);
      if (!this.g || !st.stroke) return;
      const g = this.g;
      g.beginPath();
      g.arc(x, y, Math.max(0.5, st.sw / 2), 0, Math.PI * 2);
      g.fillStyle = this.css(st.stroke);
      g.fill();
    }
    poly(pts, close) {
      this.paint((g) => { pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); if (close) g.closePath(); }, pts);
    }
    beginShape(kind) { this.shape = { kind: kind || 0, pts: [] }; }
    vertex(x, y) { if (this.shape) this.shape.pts.push([x, y]); }
    endShape(mode) {
      const s = this.shape;
      this.shape = null;
      if (!s || !s.pts.length) return;
      const pts = s.pts;
      if (s.kind === C.POINTS) { for (const [x, y] of pts) this.point(x, y); return; }
      if (s.kind === C.LINES) { for (let i = 0; i + 1 < pts.length; i += 2) this.line(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]); return; }
      if (s.kind === C.TRIANGLES) { for (let i = 0; i + 2 < pts.length; i += 3) this.poly(pts.slice(i, i + 3), true); return; }
      if (s.kind === C.QUADS) { for (let i = 0; i + 3 < pts.length; i += 4) this.poly(pts.slice(i, i + 4), true); return; }
      this.poly(pts, mode === C.CLOSE);
    }

    // ---------- Text ----------
    font() { return `${this.style.textSize}px "Inter", "Helvetica Neue", Arial, sans-serif`; }
    text(s, x, y) {
      const st = this.style;
      this.calls++;
      const lines = String(s).split('\n');
      const w = this.textWidth(s);
      const h = st.textSize * 1.2 * lines.length;
      const bx = st.alignX === C.CENTER ? x - w / 2 : st.alignX === C.RIGHT ? x - w : x;
      const by = st.alignY === C.TOP ? y : st.alignY === C.CENTER ? y - h / 2 : st.alignY === C.BOTTOM ? y - h : y - st.textSize * 0.8;
      this.recordBox([[bx, by], [bx + w, by + h]]);
      if (!this.g || !st.fill) return;
      const g = this.g;
      g.font = this.font();
      g.fillStyle = this.css(st.fill);
      g.textAlign = st.alignX === C.CENTER ? 'center' : st.alignX === C.RIGHT ? 'right' : 'left';
      g.textBaseline = st.alignY === C.TOP ? 'top' : st.alignY === C.CENTER ? 'middle' : st.alignY === C.BOTTOM ? 'bottom' : 'alphabetic';
      lines.forEach((l, i) => g.fillText(l, x, y + i * st.textSize * 1.2));
    }
    textWidth(s) {
      if (!this.g) return String(s).length * this.style.textSize * 0.55;
      this.g.font = this.font();
      return Math.max(...String(s).split('\n').map((l) => this.g.measureText(l).width));
    }

    // ---------- Transformationen ----------
    translate(x, y) { if (this.g) this.g.translate(x, y); }
    rotate(a) { if (this.g) this.g.rotate(a); }
    scaleXY(x, y) { if (this.g) this.g.scale(x, y); }
    pushMatrix() { this.styleStack.push({ t: this.g ? this.g.getTransform() : null }); }
    popMatrix() { const s = this.styleStack.pop(); if (s && s.t && this.g) this.g.setTransform(s.t); }
    push() { this.styleStack.push({ t: this.g ? this.g.getTransform() : null, style: Object.assign({}, this.style) }); }
    pop() { const s = this.styleStack.pop(); if (!s) return; if (s.t && this.g) this.g.setTransform(s.t); if (s.style) this.style = s.style; }
    resetMatrix() { this.baseTransform(); }

    /** Vor jedem draw(): Transformation zurücksetzen (wie in Processing). */
    beginFrame() { this.baseTransform(); this.styleStack = []; }

    // ---------- Eingabe (von der Seite) ----------
    pointer(type, x, y, button) {
      const inp = this.input;
      inp.mx = x; inp.my = y;
      if (type === 'down') { inp.pressed = true; inp.button = button; inp.events.push({ type: 'mousePressed', x, y, button }); }
      else if (type === 'up') { if (inp.pressed) { inp.events.push({ type: 'mouseReleased', x, y, button: inp.button }); inp.events.push({ type: 'mouseClicked', x, y, button: inp.button }); } inp.pressed = false; }
      else if (type === 'move') inp.events.push({ type: inp.pressed ? 'mouseDragged' : 'mouseMoved', x, y, button: inp.button });
      if (inp.events.length > 200) inp.events.splice(0, inp.events.length - 200);
    }
    keyEvent(type, key, keyCode) {
      const inp = this.input;
      if (type === 'down') { inp.keyDown = true; inp.key = key; inp.keyCode = keyCode; inp.events.push({ type: 'keyPressed', key, keyCode }); if (key !== C.CODED) inp.events.push({ type: 'keyTyped', key, keyCode }); }
      else { inp.keyDown = false; inp.events.push({ type: 'keyReleased', key, keyCode }); }
    }
    /** Momentaufnahme für einen Frame (wird beim Zurückspulen wieder abgespielt). */
    takeInput() {
      const inp = this.input;
      const snap = { mx: inp.mx, my: inp.my, pressed: inp.pressed, button: inp.button, keyDown: inp.keyDown, key: inp.key, keyCode: inp.keyCode, events: inp.events };
      inp.events = [];
      return snap;
    }

    // ---------- Rauschen (Perlin noise) ----------
    noiseSeed(seed) {
      // Permutationstabelle deterministisch aus dem Startwert
      let s = (seed | 0) ^ 0x5bd1e995;
      const rnd = () => { s = (Math.imul(s ^ (s >>> 15), 2246822507) ^ Math.imul(s ^ (s >>> 13), 3266489909)) >>> 0; s ^= s >>> 16; return s / 4294967296; };
      const p = Array.from({ length: 256 }, (_, i) => i);
      for (let i = 255; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
      this.perm = p.concat(p);
    }
    noise(x, y = 0, z = 0) {
      let total = 0, amp = 0.5, freq = 1, norm = 0;
      for (let o = 0; o < 4; o++) { total += amp * (perlin(this.perm, x * freq, y * freq, z * freq) * 0.5 + 0.5); norm += amp; amp *= 0.5; freq *= 2; }
      return total / norm;
    }
  }

  function fade(t) { return t * t * t * (t * (t * 6 - 15) + 10); }
  function lerp(a, b, t) { return a + t * (b - a); }
  function grad(h, x, y, z) { const u = h < 8 ? x : y, v = h < 4 ? y : (h === 12 || h === 14 ? x : z); return ((h & 1) ? -u : u) + ((h & 2) ? -v : v); }
  function perlin(p, x, y, z) {
    const X = Math.floor(x) & 255, Y = Math.floor(y) & 255, Z = Math.floor(z) & 255;
    x -= Math.floor(x); y -= Math.floor(y); z -= Math.floor(z);
    const u = fade(x), v = fade(y), w = fade(z);
    const A = p[X] + Y, AA = p[A] + Z, AB = p[A + 1] + Z, B = p[X + 1] + Y, BA = p[B] + Z, BB = p[B + 1] + Z;
    return lerp(lerp(lerp(grad(p[AA] & 15, x, y, z), grad(p[BA] & 15, x - 1, y, z), u), lerp(grad(p[AB] & 15, x, y - 1, z), grad(p[BB] & 15, x - 1, y - 1, z), u), v),
      lerp(lerp(grad(p[AA + 1] & 15, x, y, z - 1), grad(p[BA + 1] & 15, x - 1, y, z - 1), u), lerp(grad(p[AB + 1] & 15, x, y - 1, z - 1), grad(p[BB + 1] & 15, x - 1, y - 1, z - 1), u), v), w);
  }
  function hsbToRgb(h, s, v) {
    h = ((h % 1) + 1) % 1 * 6;
    const i = Math.floor(h), f = h - i, p = v * (1 - s), q = v * (1 - s * f), t = v * (1 - s * (1 - f));
    return [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][i % 6];
  }
  function rgbToHsb(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    let h = 0;
    if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [((h / 6) + 1) % 1, max ? d / max : 0, max];
  }

  ProcessingRuntime.C = C;
  ProcessingRuntime.rgbToHsb = rgbToHsb;
  JL.ProcessingRuntime = ProcessingRuntime;
})(typeof window !== 'undefined' ? (window.JL = window.JL || {}) : (globalThis.JL = globalThis.JL || {}));
