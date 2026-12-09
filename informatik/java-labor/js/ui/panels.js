/* ============================================================
 * Java-Labor – Anzeige: Variablen, Konsole, Meldungen
 * ------------------------------------------------------------
 * Grundidee (geringe kognitive Belastung):
 *  - Alles zu einer Variable steht in EINER Zeile – Arrays und Listen
 *    werden direkt dort gezeichnet, nicht in einem zweiten Bereich.
 *  - Meldungen erscheinen direkt unter der betroffenen Codezeile.
 *  - Details (Typen, Objekt-Nummern, Aufklappen) nur in der Profi-Ansicht.
 * ============================================================ */
(function (JL) {
  'use strict';
  const T = JL.Types;
  const R = JL.Runtime;
  const S = JL.Show;
  const $ = (id) => document.getElementById(id);

  const Panels = {};
  let prevKeys = new Map();     // "frameId|name" -> Wert-Schlüssel (für "geändert")
  let selectedFrame = null;     // angeklickter Frame (null = oberster)
  const openRows = new Set();   // aufgeklappte Objekte (Profi-Ansicht)

  const profi = () => !!(JL.App && JL.App.profi);

  // ---------------- Variablen ----------------
  Panels.resetVars = function () { prevKeys = new Map(); selectedFrame = null; openRows.clear(); };

  Panels.renderVars = function (interp, opts = {}) {
    const box = $('vars-body');
    const path = $('stack');
    if (!interp) {
      box.innerHTML = '<p class="empty">Sobald das Programm läuft, siehst du hier alle Variablen und ihre Werte.</p>';
      path.innerHTML = '';
      return;
    }
    const frames = (opts.frames || interp.frames).filter((f, i, all) => !f.isInit || all.length === 1);
    const world = interp.world;
    const top = frames[frames.length - 1];
    const sel = frames.find((f) => f.id === selectedFrame) || top;

    // Aufrufpfad nur zeigen, wenn wir in einer Methode stecken
    if (frames.length > 1) {
      const btn = (f) => `<button class="frame${f === sel ? ' sel' : ''}" data-id="${f.id}" title="Variablen dieser Methode zeigen">${S.esc(f.title || f.mname)}</button>`;
      const parts = frames.length > 6 ? [btn(frames[0]), `<span class="dim">… ${frames.length - 4} Aufrufe …</span>`, ...frames.slice(-3).map(btn)] : frames.map(btn);
      path.innerHTML = parts.join('<span class="sep">›</span>');
    } else path.innerHTML = '';

    if (!sel) { box.innerHTML = '<p class="empty">Programm beendet.</p>'; return; }

    // Index-Variablen (i, j, links …) werden unter Arrays als Zeiger gezeigt
    const vars = interp.frameVars(sel).filter((v) => !(v.param && v.name === 'args' && v.value && v.value.data && !v.value.data.length));
    const indexVars = {};
    for (const v of vars) {
      if (typeof v.value === 'number' && v.type && T.isPrim(v.type) && T.isIntegral(v.type) && v.type.name !== 'char' && JL.Vis.INDEX_NAMES.test(v.name)) indexVars[v.name] = v.value;
    }
    const ctx = { ended: !!opts.ended, interp, world, sel, top, indexVars, seen: new Map(), drawings: [], newKeys: new Map() };
    const rows = [];
    for (const v of vars) rows.push(row(ctx, v.name, v.value, v.type, v.param ? 'param' : 'local', v.name));
    const sketch = interp.sketchObj;
    const userFields = (o) => world.allFields(o.cls).filter((f) => !f.isStatic && !f.builtin);
    if (sel.thisObj && !(sel.thisObj instanceof R.JEnum)) {
      if (sel.thisObj === sketch) {
        // Processing: Variablen oben im Sketch sind "globale Variablen"
        const fs = userFields(sketch);
        if (fs.length) rows.push('<tr class="grp"><td colspan="3">Globale Variablen</td></tr>');
        for (const f of fs) rows.push(row(ctx, f.name, sketch.fields[f.name], f.type, 'field', 'global.' + f.name));
      } else if (profi()) rows.push(row(ctx, 'this', sel.thisObj, T.cls(sel.thisObj.cls.name), 'this', 'this'));
      else {
        // Einfache Ansicht: Attribute des Objekts direkt als Zeilen
        const fs = world.allFields(sel.thisObj.cls).filter((f) => !f.isStatic && !f.builtin);
        if (fs.length) rows.push(`<tr class="grp"><td colspan="3">Attribute von <code>this</code> (${S.esc(sel.thisObj.cls.name)})</td></tr>`);
        for (const f of fs) rows.push(row(ctx, f.name, sel.thisObj.fields[f.name], f.type, 'field', 'this.' + f.name));
      }
      if (sketch && sel.thisObj !== sketch) {
        const fs = userFields(sketch);
        if (fs.length) rows.push('<tr class="grp"><td colspan="3">Globale Variablen</td></tr>');
        for (const f of fs) rows.push(row(ctx, f.name, sketch.fields[f.name], f.type, 'field', 'global.' + f.name));
      }
    }
    // Klassenvariablen (static)
    const statics = [];
    for (const ci of interp.p.classes) {
      if (ci.isEnum) continue;
      for (const f of ci.fields.values()) if (f.isStatic && !f.enumConst) statics.push({ ci, f });
    }
    if (statics.length) {
      rows.push('<tr class="grp"><td colspan="3">static</td></tr>');
      for (const { ci, f } of statics) {
        const name = (interp.p.classes.length > 1 && !ci.implicit && !(interp.p.main && ci === interp.p.main.cls) ? ci.name + '.' : '') + f.name;
        rows.push(row(ctx, name, interp.staticStore(ci)[f.name], f.type, 'static', 'static.' + ci.name + '.' + f.name));
      }
    }

    let h = opts.ended ? '<p class="ended">Endzustand nach Programmende</p>' : '';
    if (sketch && profi()) {
      const f = sketch.fields;
      h += `<p class="sysline">mouseX ${f.mouseX} · mouseY ${f.mouseY} · frameCount ${f.frameCount} · width ${f.width} · height ${f.height}${f.key ? ' · key ' + S.esc(S.charShow(f.key)) : ''}</p>`;
    }
    h += rows.length ? `<table class="vars${profi() ? ' mit-typ' : ''}"><tbody>${rows.join('')}</tbody></table>` : '<p class="empty">Noch keine Variablen.</p>';
    // Rückgabewert nur direkt nach dem return zeigen
    const lr = interp.lastReturn;
    if (lr && JL.opt('rueckgabe') && !opts.ended && interp.steps - lr.step <= 1) {
      h += `<p class="ret"><code>${S.esc(lr.name)}(…)</code> hat <b>${valueText(lr.value, lr.type, world)}</b> zurückgegeben</p>`;
    }
    box.innerHTML = h;
    // Bilder (Arrays, Listen …) in ihre Zeilen zeichnen
    for (const d of ctx.drawings) {
      const el = box.querySelector(`.vis-inline[data-i="${d.i}"]`);
      try {
        d.vis.zeichne(el, { wert: d.value, typ: d.type, namen: [d.name], interp, zugriffe: sel === top ? interp.lastAccess : [], indexVars, world });
      } catch (e) { el.textContent = 'Fehler in der Darstellung: ' + e.message; console.error(e); }
    }
    for (const [k, v] of ctx.newKeys) prevKeys.set(k, v);
  };

  /** Eine Tabellenzeile für eine Variable. */
  function row(ctx, name, value, type, kind, path) {
    const id = (kind === 'static' ? 'static' : ctx.sel.id) + '|' + path;
    const k = S.key(value);
    const changed = !ctx.ended && prevKeys.has(id) && prevKeys.get(id) !== k;
    const isNew = !ctx.ended && !prevKeys.has(id) && prevKeys.size > 0;
    ctx.newKeys.set(id, k);
    const cls = changed ? 'neu' : isNew ? 'neu2' : '';
    const typeCell = profi() ? `<td class="ty">${S.esc(type ? T.toString(type) : '')}</td>` : '';
    let val;
    // Gleiches Objekt schon weiter oben? Dann nur darauf verweisen
    if (value && typeof value === 'object' && ctx.seen.has(value)) {
      val = `<span class="alias">dasselbe ${value instanceof R.JArray ? 'Array' : 'Objekt'} wie <code>${S.esc(ctx.seen.get(value))}</code></span>`;
      if (profi()) val = S.short(value, type, ctx.world) + ' ' + val;
    } else {
      if (value && typeof value === 'object') ctx.seen.set(value, name);
      const vis = value && typeof value === 'object' || typeof value === 'string' ? JL.Vis.list.find((v) => JL.Vis.isOn(v) && v.passt(value, type)) : null;
      if (vis) {
        const i = ctx.drawings.length;
        ctx.drawings.push({ i, vis, value, type, name });
        const label = profi() ? `<div class="vis-lbl">${S.short(value, type, ctx.world)}</div>` : (value instanceof R.JArray && !value.data.length ? '<div class="vis-lbl">leeres Array</div>' : '');
        val = `${label}<div class="vis-inline" data-i="${i}"></div>`;
      } else val = profi() ? S.short(value, type, ctx.world) : valueText(value, type, ctx.world);
    }
    const tog = profi() && value && typeof value === 'object' && !(value instanceof R.JArray) && S.children(value, ctx.world) && S.children(value, ctx.world).length;
    const open = tog && openRows.has(path);
    const toggle = tog ? `<button class="tog" data-path="${S.esc(path)}" aria-expanded="${open}">${open ? '▾' : '▸'}</button>` : '';
    let h = `<tr class="${cls}"><td class="nm">${toggle}${S.esc(name)}</td>${typeCell}<td class="va">${val}</td></tr>`;
    if (open) {
      for (const c of S.children(value, ctx.world)) {
        h += `<tr class="kid"><td class="nm">${S.esc(c.name)}</td><td class="ty">${S.esc(c.type ? T.toString(c.type) : '')}</td><td class="va">${S.short(c.value, c.type, ctx.world)}</td></tr>`;
      }
    }
    return h;
  }

  /** Einfache, gut lesbare Wertdarstellung (ohne Objekt-Nummern). */
  function valueText(v, t, world, depth = 0) {
    if (v === undefined) return '<span class="leer">–</span>';
    if (v === null) return '<span class="null">null</span>';
    if (typeof v !== 'object') return S.short(v, t, world);
    if (v instanceof R.JEnum) return `<span class="enum">${S.esc(v.name)}</span>`;
    if (v instanceof R.JStringBuilder) return `<span class="str">"${S.esc(S.cut(v.s, 60))}"</span>`;
    if (v instanceof R.JObject) {
      if (world.isSubclass(v.cls, world.get('Throwable'))) return `${S.esc(v.cls.name)}${v.fields.message != null ? ': ' + S.esc(S.cut(String(v.fields.message), 40)) : ''}`;
      const fs = world.allFields(v.cls).filter((f) => !f.isStatic);
      if (depth > 0 || !fs.length) return `<span class="obj">${S.esc(v.cls.name)}</span>${fs.length ? '(…)' : ''}`;
      const inner = fs.slice(0, 4).map((f) => `${S.esc(f.name)} = ${valueText(v.fields[f.name], f.type, world, depth + 1)}`).join(', ');
      return `<span class="obj">${S.esc(v.cls.name)}</span>(${inner}${fs.length > 4 ? ', …' : ''})`;
    }
    if (v instanceof R.JArray) return `${S.esc(T.toString(v.elemType))}[${v.data.length}]`;
    if (v instanceof R.JList) return `Liste mit ${v.data.length} Element${v.data.length === 1 ? '' : 'en'}`;
    return S.short(v, t, world);
  }
  Panels.valueText = valueText;

  Panels.bindVars = function (rerender) {
    $('vars-body').addEventListener('click', (e) => {
      const b = e.target.closest('.tog');
      if (!b) return;
      const p = b.dataset.path;
      if (openRows.has(p)) openRows.delete(p); else openRows.add(p);
      rerender(true);
    });
    $('stack').addEventListener('click', (e) => {
      const b = e.target.closest('.frame');
      if (!b) return;
      selectedFrame = Number(b.dataset.id);
      rerender(true);
      JL.Events.emit('frame-select', { id: selectedFrame });
    });
  };
  Panels.selectedFrame = () => selectedFrame;
  Panels.clearFrameSelection = () => { selectedFrame = null; };

  // ---------------- Konsole ----------------
  Panels.renderConsole = function (interp) {
    const out = $('out');
    if (!interp) { out.innerHTML = ''; return; }
    let total = 0;
    const parts = [];
    for (let i = interp.output.length - 1; i >= 0 && total < 200000; i--) {
      const s = interp.output[i];
      const text = total + s.text.length > 200000 ? '…' + s.text.slice(s.text.length - (200000 - total)) : s.text;
      total += text.length;
      parts.unshift(`<span class="o-${s.kind}">${S.esc(text)}</span>`);
    }
    out.innerHTML = parts.join('');
    const wrap = $('console-scroll');
    wrap.scrollTop = wrap.scrollHeight;
  };

  // ---------------- Meldungen (erscheinen unter der Codezeile) ----------------
  function box(kind, r, extra, opts = {}) {
    const label = { error: 'Fehler', warning: 'Hinweis', exception: 'Laufzeitfehler', hint: 'Hinweis' }[kind];
    const tipp = r.tipp ? (opts.tippOffen
      ? `<p class="lw-tipp"><b>Tipp:</b> ${S.md(r.tipp)}</p>`
      : `<details class="lw-tipp-zu"><summary>Tipp anzeigen</summary><p>${S.md(r.tipp)}</p></details>`) : '';
    return `<div class="lw ${kind}"><p class="lw-t"><span class="lw-k">${label}</span> ${S.md(r.titel)}</p><p>${S.md(r.text)}</p>${tipp}${extra || ''}</div>`;
  }
  function original(text) {
    if (!text || !JL.opt('original')) return '';
    return `<details class="orig"><summary>So meldet es Java</summary><pre>${S.esc(text)}</pre></details>`;
  }

  /** Liefert die Meldungen als [{line, html}] für Zeilen-Widgets im Editor. */
  Panels.messages = function (state) {
    const res = [];
    const p = profi();
    const tippOffen = p;
    const diags = state.diags || [];
    const errors = diags.filter((d) => d.severity === 'error');
    const warns = diags.filter((d) => d.severity === 'warning');
    const shownErrors = p ? errors.slice(0, 8) : errors.slice(0, 1);
    shownErrors.forEach((d, i) => {
      const r = JL.Fehler.render(d);
      let extra = original(r.original ? `Main.java:${d.line}: error: ${r.original}` : null);
      if (!p && i === 0 && errors.length > 1) extra += `<p class="lw-more">Es gibt noch ${errors.length - 1} weitere${errors.length === 2 ? 'n' : ''} Fehler. Behebe zuerst diesen – oft verschwinden die anderen dann von selbst.</p>`;
      res.push({ line: d.line, html: box('error', r, extra, { tippOffen }) });
    });
    if (state.exception && state.exception.loc) {
      const ex = state.exception;
      const r = JL.Fehler.renderException(ex.obj.cls.name, ex.obj.fields.message, ex.info, state.world);
      const javaText = `Exception in thread "main" ${state.world.qualifiedName(ex.obj.cls)}${ex.obj.fields.message != null ? ': ' + ex.obj.fields.message : ''}\n` + (ex.obj.stack || []).map((s) => '\tat ' + s).join('\n');
      res.push({ line: ex.loc.line, html: box('exception', r, original(javaText), { tippOffen }) });
    }
    for (const h of state.hints || []) if (h.line) res.push({ line: h.line, html: box('hint', JL.Fehler.renderHint(h), '', { tippOffen }) });
    if (!errors.length && state.showWarnings) for (const w of warns.slice(0, p ? 5 : 1)) res.push({ line: w.line, html: box('warning', JL.Fehler.render(w), '', { tippOffen }) });
    return res;
  };

  JL.Panels = Panels;
})(typeof window !== 'undefined' ? (window.JL = window.JL || {}) : (globalThis.JL = globalThis.JL || {}));
