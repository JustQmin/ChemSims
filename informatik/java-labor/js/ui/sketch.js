/* ============================================================
 * Java-Labor – Zeichenfläche für den Processing-Modus
 * ------------------------------------------------------------
 * Verbindet die Processing-Laufzeit mit dem Canvas auf der Seite und
 * zeichnet darüber eine zweite Ebene (Overlay) mit Extras:
 *   - Koordinatensystem (Raster mit Beschriftung)
 *   - Mausposition (Fadenkreuz + Koordinaten)
 *   - Markierung der zuletzt gezeichneten Form (beim Schritt-für-Schritt)
 *   - Zoom: anpassen, 100 %, 200 %
 * Weitere Overlay-Extras:  JL.Sketch.addLayer((g, info) => { … })
 * ============================================================ */
(function (JL) {
  'use strict';
  const $ = (id) => document.getElementById(id);

  const Sketch = {
    proc: null,
    opts: { grid: false, mouse: true, mark: true, zoom: 'fit' },
    hover: null,      // Mausposition in Sketch-Koordinaten (oder null)
    paused: false,
    layers: [],
    addLayer(fn) { this.layers.push(fn); },
  };

  Sketch.init = function (store) {
    const proc = Sketch.proc = new JL.ProcessingRuntime();
    Object.assign(Sketch.opts, store.get('sketch', {}));
    const canvas = $('sk-canvas'), ov = $('sk-overlay'), box = $('sk-box'), stage = $('sk-stage');
    proc.attach(canvas);
    Sketch.ov = ov;
    Sketch.og = ov.getContext('2d');

    // Schalter
    const tog = (id, key) => {
      const b = $(id);
      b.setAttribute('aria-pressed', String(!!Sketch.opts[key]));
      b.addEventListener('click', () => {
        Sketch.opts[key] = !Sketch.opts[key];
        b.setAttribute('aria-pressed', String(Sketch.opts[key]));
        store.set('sketch', Sketch.opts);
        Sketch.drawOverlay();
      });
    };
    tog('sk-grid', 'grid'); tog('sk-mouse', 'mouse'); tog('sk-mark', 'mark');
    const zoom = $('sk-zoom');
    zoom.value = Sketch.opts.zoom;
    zoom.addEventListener('change', () => { Sketch.opts.zoom = zoom.value; store.set('sketch', Sketch.opts); Sketch.fit(); });

    proc.on((what) => {
      if (what === 'size' || what === 'reset') { Sketch.fit(); Sketch.syncOverlay(); }
      if (what === 'cursor-off') box.style.cursor = 'none';
      if (what === 'cursor-on') box.style.cursor = '';
    });
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => Sketch.fit()).observe(stage);

    // Maus -> Sketch-Koordinaten
    const pos = (e) => {
      const r = canvas.getBoundingClientRect();
      return { x: (e.clientX - r.left) / proc.scale, y: (e.clientY - r.top) / proc.scale };
    };
    const btn = (e) => (e.button === 2 ? 39 : e.button === 1 ? 3 : 37);
    box.addEventListener('pointerdown', (e) => { const p = pos(e); canvas.focus({ preventScroll: true }); box.setPointerCapture(e.pointerId); proc.pointer('down', p.x, p.y, btn(e)); });
    box.addEventListener('pointerup', (e) => { const p = pos(e); proc.pointer('up', p.x, p.y, btn(e)); });
    box.addEventListener('pointermove', (e) => {
      const p = pos(e);
      proc.pointer('move', p.x, p.y, btn(e));
      Sketch.hover = (p.x >= 0 && p.y >= 0 && p.x < proc.width && p.y < proc.height) ? p : null;
      Sketch.showPos();
      if (Sketch.opts.mouse) Sketch.drawOverlay();
    });
    box.addEventListener('pointerleave', () => { Sketch.hover = null; Sketch.showPos(); Sketch.drawOverlay(); });
    box.addEventListener('contextmenu', (e) => e.preventDefault());
    // Tastatur (nur wenn die Zeichenfläche den Fokus hat)
    const CODES = { ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39, Shift: 16, Control: 17, Alt: 18 };
    const keyOf = (e) => {
      if (CODES[e.key]) return { key: 65535, code: CODES[e.key] };
      const special = { Enter: 10, Backspace: 8, Tab: 9, Escape: 27, Delete: 127 };
      if (special[e.key] !== undefined) return { key: special[e.key], code: special[e.key] };
      if (e.key.length === 1) return { key: e.key.charCodeAt(0), code: e.key.toUpperCase().charCodeAt(0) };
      return null;
    };
    canvas.addEventListener('keydown', (e) => { const k = keyOf(e); if (!k) return; e.preventDefault(); if (!e.repeat || true) proc.keyEvent('down', k.key, k.code); });
    canvas.addEventListener('keyup', (e) => { const k = keyOf(e); if (!k) return; e.preventDefault(); proc.keyEvent('up', k.key, k.code); });
    canvas.addEventListener('focus', () => box.classList.add('fokus'));
    canvas.addEventListener('blur', () => box.classList.remove('fokus'));

    // Vollbild: Zeichenfläche füllt den Bildschirm (Esc oder „Schließen“ beendet)
    $('sk-full').addEventListener('click', () => Sketch.setFull(!Sketch.voll));
    $('sk-run').addEventListener('click', () => $('btn-run').click());
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && Sketch.voll) { e.preventDefault(); Sketch.setFull(false); } });
    document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && Sketch.voll && Sketch.echtesVollbild) Sketch.setFull(false); });
    Sketch.fit();
  };

  Sketch.voll = false;
  Sketch.setFull = function (on) {
    Sketch.voll = on;
    document.body.classList.toggle('sk-voll', on);
    const b = $('sk-full');
    b.textContent = on ? 'Schließen' : 'Vollbild';
    b.setAttribute('aria-pressed', String(on));
    if (on) {
      // echtes Browser-Vollbild, falls erlaubt – sonst füllt die Fläche nur das Fenster
      Sketch.echtesVollbild = false;
      const el = document.documentElement;
      try {
        const p = el.requestFullscreen && el.requestFullscreen();
        if (p && p.then) p.then(() => { Sketch.echtesVollbild = true; }, () => {});
      } catch (e) { /* nicht erlaubt */ }
      $('sk-canvas').focus({ preventScroll: true });
    } else {
      Sketch.echtesVollbild = false;
      if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
    }
    requestAnimationFrame(() => Sketch.fit());
  };

  /** Zoomfaktor bestimmen und Zeichenfläche anpassen. */
  Sketch.fit = function () {
    const proc = Sketch.proc;
    if (!proc) return;
    const stage = $('sk-stage');
    let s;
    if (Sketch.voll) {
      s = Math.min((stage.clientWidth - 4) / proc.width, (stage.clientHeight - 20) / proc.height, 10);
    } else if (Sketch.opts.zoom === 'fit') {
      const availW = Math.max(80, stage.clientWidth - 2);
      // Höhe: per Trennlinie eingestellt (Sketch.maxH) oder automatisch
      const availH = Sketch.maxH ? Math.max(40, Sketch.maxH - 18) : Math.max(120, Math.min(window.innerHeight * 0.55, 640));
      s = Math.min(availW / proc.width, availH / proc.height, 4);
    } else s = Number(Sketch.opts.zoom) || 1;
    s = Math.max(0.1, Math.round(s * 100) / 100);
    proc.setScale(s);
    Sketch.syncOverlay();
    $('sk-size').textContent = `${proc.width} × ${proc.height}${Math.abs(s - 1) > 0.01 ? ` · ${Math.round(s * 100)} %` : ''}`;
  };

  Sketch.syncOverlay = function () {
    const proc = Sketch.proc, ov = Sketch.ov;
    if (!ov) return;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.round(proc.width * proc.scale), h = Math.round(proc.height * proc.scale);
    ov.width = w * dpr; ov.height = h * dpr;
    ov.style.width = w + 'px'; ov.style.height = h + 'px';
    Sketch.drawOverlay();
  };

  Sketch.showPos = function () {
    const h = Sketch.hover;
    $('sk-pos').textContent = h ? `Maus: x = ${Math.floor(h.x)}, y = ${Math.floor(h.y)}` : '';
  };

  /** Overlay zeichnen: Raster, Formmarkierung, Mauskreuz. */
  Sketch.drawOverlay = function () {
    const proc = Sketch.proc, g = Sketch.og, ov = Sketch.ov;
    if (!g) return;
    const dpr = window.devicePixelRatio || 1;
    const s = proc.scale;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, ov.width, ov.height);
    const W = proc.width * s, H = proc.height * s;
    const dark = matchMedia('(prefers-color-scheme: dark)').matches && document.documentElement.dataset.theme !== 'light';
    if (Sketch.opts.grid) drawGrid(g, proc, s, W, H);
    if (Sketch.opts.mark && Sketch.paused && proc.lastShape) {
      const b = proc.lastShape;
      g.save();
      g.setLineDash([5, 4]);
      g.lineWidth = 2;
      g.strokeStyle = '#ffffff';
      g.strokeRect(b.x - 3, b.y - 3, b.w + 6, b.h + 6);
      g.lineDashOffset = 4.5;
      g.strokeStyle = '#0b8a4c';
      g.strokeRect(b.x - 3, b.y - 3, b.w + 6, b.h + 6);
      g.restore();
    }
    for (const fn of Sketch.layers) { try { g.save(); fn(g, { proc, scale: s, width: W, height: H }); g.restore(); } catch (e) { console.error(e); } }
    const h = Sketch.hover;
    if (Sketch.opts.mouse && h) {
      const x = Math.floor(h.x) * s + s / 2, y = Math.floor(h.y) * s + s / 2;
      g.save();
      g.strokeStyle = 'rgba(11,138,76,.55)';
      g.lineWidth = 1;
      g.setLineDash([3, 3]);
      g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.moveTo(0, y); g.lineTo(W, y); g.stroke();
      g.restore();
      const label = `(${Math.floor(h.x)}|${Math.floor(h.y)})`;
      g.font = '600 12px Inter, system-ui, sans-serif';
      const tw = g.measureText(label).width + 10;
      let lx = x + 10, ly = y + 10;
      if (lx + tw > W) lx = x - tw - 8;
      if (ly + 20 > H) ly = y - 28;
      g.fillStyle = 'rgba(17,19,18,.82)';
      roundRect(g, lx, ly, tw, 20, 5); g.fill();
      g.fillStyle = '#b8f5d0';
      g.fillText(label, lx + 5, ly + 14);
    }
    void dark;
  };

  function drawGrid(g, proc, s, W, H) {
    const steps = [5, 10, 20, 25, 50, 100, 200, 250, 500, 1000];
    const minor = steps.find((st) => st * s >= 9) || 1000;
    const major = steps.find((st) => st * s >= 46 && st % minor === 0) || minor * 5;
    g.save();
    g.lineWidth = 1;
    // "difference": Linien sind auf hellem und dunklem Hintergrund sichtbar
    g.globalCompositeOperation = 'difference';
    for (let v = 0; v <= Math.max(proc.width, proc.height); v += minor) {
      const isMajor = v % major === 0;
      g.strokeStyle = isMajor ? 'rgba(255,255,255,.45)' : 'rgba(255,255,255,.16)';
      const p = Math.round(v * s) + 0.5;
      g.beginPath();
      if (v <= proc.width) { g.moveTo(p, 0); g.lineTo(p, H); }
      if (v <= proc.height) { g.moveTo(0, p); g.lineTo(W, p); }
      g.stroke();
    }
    g.globalCompositeOperation = 'source-over';
    // Beschriftung
    g.font = '600 10.5px Inter, system-ui, sans-serif';
    g.lineWidth = 3;
    g.strokeStyle = 'rgba(255,255,255,.9)';
    g.fillStyle = '#111312';
    g.textBaseline = 'top';
    for (let v = major; v < proc.width; v += major) { const p = v * s; g.textAlign = 'center'; g.strokeText(v, p, 3); g.fillText(v, p, 3); }
    g.textAlign = 'left';
    for (let v = major; v < proc.height; v += major) { const p = v * s; g.textBaseline = 'middle'; g.strokeText(v, 4, p); g.fillText(v, 4, p); }
    // Ursprung und Achsen-Pfeile
    g.fillStyle = '#0b8a4c';
    g.strokeStyle = '#0b8a4c';
    g.lineWidth = 2;
    const L = Math.max(18, Math.min(major * s * 0.7, W / 3, H / 3));
    g.beginPath(); g.moveTo(1, 1); g.lineTo(L, 1); g.moveTo(1, 1); g.lineTo(1, L); g.stroke();
    g.beginPath(); g.moveTo(L + 6, 1); g.lineTo(L - 2, -3); g.lineTo(L - 2, 5); g.fill();
    g.beginPath(); g.moveTo(1, L + 6); g.lineTo(-3, L - 2); g.lineTo(5, L - 2); g.fill();
    g.font = '700 11px Inter, system-ui, sans-serif';
    g.lineWidth = 3; g.strokeStyle = 'rgba(255,255,255,.9)';
    g.textBaseline = 'top'; g.textAlign = 'left';
    g.strokeText('x', L - 5, 8); g.fillText('x', L - 5, 8);
    g.strokeText('y', 8, L - 9); g.fillText('y', 8, L - 9);
    if (L > 40) { g.font = '600 10px Inter, system-ui, sans-serif'; g.strokeText('(0|0)', 7, 7); g.fillText('(0|0)', 7, 7); }
    g.restore();
  }
  function roundRect(g, x, y, w, h, r) { g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, h, r); else g.rect(x, y, w, h); }

  JL.Sketch = Sketch;
})(typeof window !== 'undefined' ? (window.JL = window.JL || {}) : (globalThis.JL = globalThis.JL || {}));
