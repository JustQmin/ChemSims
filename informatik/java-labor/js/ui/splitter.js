/* ============================================================
 * Java-Labor – Bereiche mit der Maus vergrößern/verkleinern
 * ------------------------------------------------------------
 * Drei Trennlinien:  Code | rechte Spalte,  Code / Ausgabe,
 * Zeichenfläche / Variablen (Processing). Die Größen werden im
 * Browser gespeichert. Doppelklick setzt eine Linie zurück.
 * ============================================================ */
(function (JL) {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const root = document.documentElement;

  const Splitter = {};

  Splitter.init = function (store) {
    const sizes = store.get('layout', {});
    const save = () => store.set('layout', sizes);
    let raf = 0;
    const refresh = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => { if (JL.App && JL.App.editor) JL.App.editor.refresh(); if (JL.Sketch) JL.Sketch.fit(); });
    };
    const apply = () => {
      setVar('--side-w', sizes.side ? sizes.side + 'px' : null);
      setVar('--con-h', sizes.con ? sizes.con + 'px' : null);
      setVar('--sk-h', sizes.sk ? sizes.sk + 'px' : null);
      if (JL.Sketch) JL.Sketch.maxH = sizes.sk || 0;
      refresh();
    };
    apply();

    // Code | rechte Spalte
    handle($('split-main'), 'v', {
      start: () => $('vars').closest('.col-side').getBoundingClientRect().width,
      move: (w0, dx) => {
        const total = document.querySelector('.work').getBoundingClientRect().width;
        sizes.side = Math.round(clamp(w0 - dx, 240, total - 300));
        apply();
      },
      reset: () => { delete sizes.side; apply(); },
      end: save,
    });
    // Code / Ausgabe
    handle($('split-con'), 'h', {
      start: () => $('console').getBoundingClientRect().height,
      move: (h0, dy) => {
        const total = document.querySelector('.col-code').getBoundingClientRect().height;
        sizes.con = Math.round(clamp(h0 - dy, 60, total - 100));
        apply();
      },
      reset: () => { delete sizes.con; apply(); },
      end: save,
    });
    // Zeichenfläche / Variablen
    handle($('split-sk'), 'h', {
      start: () => ({ h: $('sk-stage').getBoundingClientRect().height, w: document.querySelector('.col-side').getBoundingClientRect().width }),
      move: (st, dy) => {
        sizes.sk = Math.round(clamp(st.h + dy, 80, 1600));
        // Wird die Fläche höher als die Spalte breit ist, wächst die Spalte mit,
        // damit das Bild wirklich größer wird (zurückziehen stellt die Breite wieder her).
        const p = JL.Sketch && JL.Sketch.proc;
        if (p && JL.Sketch.opts.zoom === 'fit' && window.innerWidth > 900) {
          const pad = st.w - $('sk-stage').clientWidth + 4;
          const need = (sizes.sk - 18) / p.height * p.width + pad;
          const total = document.querySelector('.work').getBoundingClientRect().width;
          const w = Math.round(clamp(Math.max(st.w, need), 240, total - 300));
          if (w !== Math.round(st.w) || sizes.side) sizes.side = w;
        }
        apply();
      },
      reset: () => { delete sizes.sk; apply(); },
      end: save,
    });
  };

  /** Macht ein Element zur ziehbaren Trennlinie (Maus, Touch und Pfeiltasten). */
  function handle(el, axis, h) {
    if (!el) return;
    el.tabIndex = 0;
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      const start = h.start();
      const p0 = axis === 'v' ? e.clientX : e.clientY;
      el.classList.add('ziehen');
      document.body.classList.add('ziehen-' + axis);
      const move = (ev) => h.move(start, (axis === 'v' ? ev.clientX : ev.clientY) - p0);
      const up = () => {
        el.removeEventListener('pointermove', move);
        el.removeEventListener('pointerup', up);
        el.removeEventListener('pointercancel', up);
        el.classList.remove('ziehen');
        document.body.classList.remove('ziehen-' + axis);
        h.end();
      };
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
    });
    el.addEventListener('dblclick', () => { h.reset(); h.end(); });
    el.addEventListener('keydown', (e) => {
      const d = { ArrowLeft: -20, ArrowUp: -20, ArrowRight: 20, ArrowDown: 20 }[e.key];
      if (!d) return;
      e.preventDefault();
      h.move(h.start(), d);
      h.end();
    });
  }

  function setVar(name, v) { if (v == null) root.style.removeProperty(name); else root.style.setProperty(name, v); }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(Math.max(lo, hi), v)); }

  JL.Splitter = Splitter;
})(typeof window !== 'undefined' ? (window.JL = window.JL || {}) : (globalThis.JL = globalThis.JL || {}));
