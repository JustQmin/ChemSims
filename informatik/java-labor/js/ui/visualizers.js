/* ============================================================
 * Java-Labor – Visualisierungen
 * ------------------------------------------------------------
 * Eigene Visualisierungen lassen sich so ergänzen:
 *
 *   JL.Vis.register({
 *     id: 'meine',                     // eindeutig
 *     titel: 'Meine Darstellung',      // erscheint als Schalter
 *     an: true,                        // standardmäßig eingeschaltet?
 *     passt: (wert, typ) => …,         // true, wenn diese Darstellung den Wert zeigen kann
 *     zeichne: (ziel, info) => …,      // HTML in das DOM-Element "ziel" schreiben
 *   });
 *
 * info = {wert, typ, namen[], interp, zugriffe[], indexVars{name: zahl}, world}
 * ============================================================ */
(function (JL) {
  'use strict';
  const T = JL.Types;
  const R = JL.Runtime;
  const S = JL.Show;

  const list = [];
  const Vis = {
    list,
    register(v) { const i = list.findIndex((x) => x.id === v.id); if (i >= 0) list[i] = v; else list.push(v); },
    enabled: {},
    isOn(v) { return this.enabled[v.id] !== undefined ? this.enabled[v.id] : v.an; },
  };

  // Namen, die typischerweise Indizes sind (werden als Zeiger unter Arrays gezeigt)
  Vis.INDEX_NAMES = /^(i|j|k|l|r|m|n|lo|hi|low|high|mid|mitte|links|rechts|left|right|min|max|minIndex|maxIndex|minPos|maxPos|pos|position|idx|index|start|ende|end|anfang|stelle|x|y|zeile|spalte|row|col|kopf|ende)$/i;

  function cellValue(v, t) {
    if (v === null) return '<span class="null">null</span>';
    if (v === undefined) return '';
    if (typeof v !== 'object') {
      const p = t && T.unboxed(t);
      if (typeof v === 'string') return `<span class="str">${S.esc(S.cut(v, 12))}</span>`;
      if (p && p.name === 'char') return `<span class="chr">${S.esc(S.charShow(v))}</span>`;
      if (typeof v === 'boolean') return `<span class="bool">${v ? 'true' : 'false'}</span>`;
      return S.esc(R.formatPrim(v, t || R.guessType(v)));
    }
    if (v instanceof R.JEnum) return S.esc(v.name);
    // Einfache Ansicht: Klassenname statt Objekt-Nummer
    if (!(JL.App && JL.App.profi) && v.cls) return `<span class="obj">${S.esc(v.cls.name)}</span>`;
    if (!(JL.App && JL.App.profi) && v instanceof R.JArray) return S.esc(T.toString(v.elemType)) + '[]';
    return S.chip(v);
  }

  function accessFor(info, arr) {
    const rd = new Set(), wr = new Set();
    for (const a of info.zugriffe || []) if (a.arr === arr) (a.w ? wr : rd).add(a.i);
    return { rd, wr };
  }

  /** Eindimensionale Arrays und Listen als Kästchenreihe mit Index-Zeigern */
  function drawRow(el, info, data, elemType, total) {
    const MAX = 120;
    const shown = data.slice(0, MAX);
    const { rd, wr } = accessFor(info, info.wert);
    const ptr = {};
    for (const [name, val] of Object.entries(info.indexVars || {})) {
      if (val >= 0 && val <= data.length) (ptr[val] = ptr[val] || []).push(name);
    }
    let h = `<div class="arr-wrap"><div class="arr${Object.keys(ptr).length ? ' mit-zeiger' : ''}">`;
    shown.forEach((v, i) => {
      const cls = wr.has(i) ? ' w' : rd.has(i) ? ' r' : '';
      h += `<div class="cell${cls}"><div class="val">${cellValue(v, elemType)}</div><div class="idx">${i}</div>${ptr[i] ? `<div class="ptr">${ptr[i].map(S.esc).join(', ')}</div>` : ''}</div>`;
    });
    if (data.length > MAX) h += `<div class="cell more"><div class="val">…</div><div class="idx">+${data.length - MAX}</div></div>`;
    if (ptr[data.length] && data.length <= MAX) h += `<div class="cell ghost"><div class="val"></div><div class="idx">${data.length}</div><div class="ptr">${ptr[data.length].map(S.esc).join(', ')}</div></div>`;
    h += '</div></div>';
    if (total != null) h += `<div class="vis-note">${total} Element${total === 1 ? '' : 'e'}</div>`;
    el.innerHTML = h;
  }

  Vis.register({
    id: 'array', titel: 'Arrays', an: true,
    passt: (v) => v instanceof R.JArray && !(v.elemType.kind === 'array'),
    zeichne(el, info) { drawRow(el, info, info.wert.data, info.wert.elemType, null); },
  });

  Vis.register({
    id: 'array2d', titel: '2D-Arrays', an: true,
    passt: (v) => v instanceof R.JArray && v.elemType.kind === 'array',
    zeichne(el, info) {
      const a = info.wert;
      const rows = a.data.slice(0, 40);
      const cols = Math.min(40, Math.max(0, ...rows.map((r) => (r ? r.data.length : 0))));
      const acc = new Map();
      for (const z of info.zugriffe || []) { if (!acc.has(z.arr)) acc.set(z.arr, { rd: new Set(), wr: new Set() }); (z.w ? acc.get(z.arr).wr : acc.get(z.arr).rd).add(z.i); }
      const outer = acc.get(a) || { rd: new Set(), wr: new Set() };
      let h = `<div class="grid-wrap"><table class="grid"><tr><th></th>${Array.from({ length: cols }, (_, j) => `<th>${j}</th>`).join('')}</tr>`;
      rows.forEach((r, i) => {
        const rowCls = outer.rd.has(i) || outer.wr.has(i) ? ' class="row-r"' : '';
        h += `<tr${rowCls}><th>${i}</th>`;
        if (!r) h += `<td colspan="${cols || 1}" class="null">null</td>`;
        else {
          const ra = acc.get(r) || { rd: new Set(), wr: new Set() };
          for (let j = 0; j < cols; j++) {
            if (j >= r.data.length) { h += '<td class="none"></td>'; continue; }
            const cls = ra.wr.has(j) ? 'w' : ra.rd.has(j) ? 'r' : '';
            h += `<td class="${cls}">${cellValue(r.data[j], r.elemType)}</td>`;
          }
        }
        h += '</tr>';
      });
      h += '</table></div>';
      if (a.data.length > 40) h += `<div class="vis-note">nur die ersten 40 Zeilen</div>`;
      el.innerHTML = h;
    },
  });

  Vis.register({
    id: 'liste', titel: 'Listen', an: true,
    passt: (v) => v instanceof R.JList || v instanceof R.JSet,
    zeichne(el, info) { drawRow(el, info, info.wert.data, info.wert.elemType, info.wert.data.length); },
  });

  Vis.register({
    id: 'map', titel: 'Maps', an: true,
    passt: (v) => v instanceof R.JMap,
    zeichne(el, info) {
      const m = info.wert;
      const rows = m.ordered().slice(0, 60);
      el.innerHTML = `<table class="maptab">${rows.map((e) => `<tr><td>${cellValue(e.key, m.keyType)}</td><td class="arrow">→</td><td>${cellValue(e.value, m.valType)}</td></tr>`).join('') || '<tr><td class="dim">leer</td></tr>'}</table>`;
    },
  });

  Vis.register({
    id: 'string', titel: 'Strings als Zeichen', an: false,
    passt: (v, t) => typeof v === 'string' && t && T.isString(t) && v.length <= 60,
    zeichne(el, info) {
      const chars = [...info.wert].map((c) => c.charCodeAt(0));
      drawRow(el, Object.assign({}, info, { zugriffe: [] }), chars, T.CHAR, null);
    },
  });

  JL.Vis = Vis;
})(typeof window !== 'undefined' ? (window.JL = window.JL || {}) : (globalThis.JL = globalThis.JL || {}));
