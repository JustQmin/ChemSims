/* ============================================================
 * Java-Labor – Werte für die Anzeige aufbereiten
 * ============================================================ */
(function (JL) {
  'use strict';
  const T = JL.Types;
  const R = JL.Runtime;

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  /** Text mit `Code` in HTML umwandeln (für Fehlermeldungen). */
  const md = (s) => s == null ? '' : esc(s).replace(/`([^`]+)`/g, '<code>$1</code>');

  /** Farbton für eine Objekt-Identität – gleiche Objekte = gleiche Farbe. */
  const hue = (id) => (id * 137.508) % 360;
  const chip = (o) => `<span class="chip" style="--h:${hue(o.id).toFixed(0)}" title="Objekt-Nummer ${o.id}">#${o.id}</span>`;

  /** Kurzdarstellung eines Wertes als HTML. */
  function short(v, t, world) {
    if (v === undefined) return '<span class="leer">–</span>';
    if (v === null) return '<span class="null">null</span>';
    if (typeof v !== 'object') {
      const p = t && T.unboxed(t);
      if (typeof v === 'string' && (!t || T.isString(t) || t.kind === 'class')) return `<span class="str">"${esc(cut(v, 80))}"</span>`;
      if (p && p.name === 'char') return `<span class="chr">'${esc(charShow(v))}'</span>`;
      if (typeof v === 'boolean') return `<span class="bool">${v}</span>`;
      return `<span class="num">${esc(R.formatPrim(v, t || R.guessType(v)))}</span>`;
    }
    if (v instanceof R.JArray) return `${esc(T.toString(v.elemType))}[${v.data.length}] ${chip(v)}`;
    if (v instanceof R.JList) return `${v.immutable ? 'List' : 'ArrayList'} <span class="dim">(${v.data.length})</span> ${chip(v)}`;
    if (v instanceof R.JSet) return `HashSet <span class="dim">(${v.data.length})</span> ${chip(v)}`;
    if (v instanceof R.JMap) return `HashMap <span class="dim">(${v.size})</span> ${chip(v)}`;
    if (v instanceof R.JEnum) return `<span class="enum">${esc(v.cls.name)}.${esc(v.name)}</span>`;
    if (v instanceof R.JObject) {
      const msg = v.fields && 'message' in v.fields && world && world.isSubclass(v.cls, world.get('Throwable')) ? ` <span class="dim">${esc(cut(String(v.fields.message), 40))}</span>` : '';
      return `${esc(v.cls.name)} ${chip(v)}${msg}`;
    }
    if (v instanceof R.JStringBuilder) return `StringBuilder <span class="str">"${esc(cut(v.s, 60))}"</span>`;
    if (v instanceof R.JEntry) return `${short(v.key, v.keyType, world)} = ${short(v.value, v.valType, world)}`;
    if (v instanceof R.JScanner) return 'Scanner';
    if (v instanceof R.JRandom) return 'Random';
    if (v.kind === 'out') return 'System.out';
    if (v.kind === 'in') return 'System.in';
    return esc(String(v));
  }
  function cut(s, n) { return s.length > n ? s.slice(0, n) + '…' : s; }
  function charShow(c) {
    const m = { 10: '\\n', 9: '\\t', 13: '\\r', 0: '\\0' };
    return m[c] || String.fromCharCode(c);
  }

  /** Text-Schlüssel eines Wertes, um Änderungen zu erkennen. */
  function key(v) {
    if (v === null || v === undefined) return String(v);
    if (typeof v !== 'object') return typeof v + ':' + String(v);
    if (v instanceof R.JArray || v instanceof R.JList) return 'ref' + v.id + ':' + v.data.length + ':' + v.data.map((x) => (x && typeof x === 'object' ? 'r' + x.id : String(x))).join(',');
    if (v instanceof R.JMap) return 'map' + v.id + ':' + [...v.entries.values()].map((e) => key(e.key) + '=' + key(e.value)).join(',');
    if (v instanceof R.JStringBuilder) return 'sb' + v.id + v.s;
    if (v instanceof R.JObject) return 'obj' + v.id + ':' + Object.keys(v.fields).map((k) => k + '=' + (v.fields[k] && typeof v.fields[k] === 'object' ? 'r' + v.fields[k].id : String(v.fields[k]))).join(',');
    return 'x' + (v.id || '');
  }

  /** Kinder eines Wertes für die aufklappbare Anzeige: [{name, value, type}] */
  function children(v, world) {
    if (v instanceof R.JArray) return v.data.slice(0, 200).map((x, i) => ({ name: `[${i}]`, value: x, type: v.elemType }));
    if (v instanceof R.JList || v instanceof R.JSet) return v.data.slice(0, 200).map((x, i) => ({ name: `[${i}]`, value: x, type: v.elemType }));
    if (v instanceof R.JMap) return v.ordered().slice(0, 200).map((e) => ({ name: plain(e.key, v.keyType), value: e.value, type: v.valType }));
    if (v instanceof R.JObject && !(v instanceof R.JEnum)) {
      const fs = world ? world.allFields(v.cls).filter((f) => !f.isStatic && !(f.builtin && f.cls.name === 'PApplet')) : [];
      const res = fs.map((f) => ({ name: f.name, value: v.fields[f.name], type: f.type }));
      if (!res.length && 'message' in v.fields) res.push({ name: 'message', value: v.fields.message, type: T.STRING });
      return res;
    }
    return null;
  }
  function plain(v, t) {
    if (v === null) return 'null';
    if (typeof v === 'string') return '"' + v + '"';
    if (typeof v !== 'object') return R.formatPrim(v, t);
    if (v instanceof R.JEnum) return v.name;
    return '#' + v.id;
  }

  JL.Show = { esc, md, short, key, children, chip, hue, cut, charShow, plain };
})(typeof window !== 'undefined' ? (window.JL = window.JL || {}) : (globalThis.JL = globalThis.JL || {}));
