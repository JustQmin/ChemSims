/* ============================================================
 * Java-Labor – Hauptprogramm der Oberfläche
 * ------------------------------------------------------------
 * Verbindet Editor, Compiler, Runner und Anzeige-Bereiche.
 * Erweiterungen können sich über JL.Events einklinken:
 *   JL.Events.on('compile', ({result}) => …)
 *   JL.Events.on('start' | 'pause' | 'finish', (info) => …)
 *   JL.Events.on('ready', ({app}) => …)
 * ============================================================ */
(function (JL) {
  'use strict';
  const $ = (id) => document.getElementById(id);

  // ---------- Ereignis-Bus ----------
  const handlers = {};
  JL.Events = {
    on(name, fn) { (handlers[name] = handlers[name] || []).push(fn); },
    off(name, fn) { handlers[name] = (handlers[name] || []).filter((f) => f !== fn); },
    emit(name, data) { for (const f of handlers[name] || []) { try { f(data); } catch (e) { console.error(e); } } },
  };

  // ---------- Einstellungen ----------
  const store = {
    get(k, d) { try { const v = localStorage.getItem('javalab.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('javalab.' + k, JSON.stringify(v)); } catch (e) { /* kein Speicher verfügbar */ } },
  };
  JL.Settings = Object.assign({
    live: true,            // Fehler schon beim Tippen prüfen
    autocomplete: true,    // Autovervollständigung
    warnungen: true,       // Hinweise wie "Strings mit == vergleichen" zeigen
    original: true,        // "So meldet es Java" anzeigen
    rueckgabe: true,       // Rückgabewerte anzeigen
    einruecken: false,     // Enter rückt automatisch ein
  }, store.get('settings', {}));
  JL.Vis.enabled = store.get('vis', {});

  // Einfache Ansicht: feste, ruhige Voreinstellungen. Profi-Ansicht: eigene Einstellungen.
  const EINFACH = { live: false, autocomplete: false, warnungen: true, original: false, rueckgabe: true, einruecken: false };
  /** Wirksame Einstellung – abhängig von der Ansicht. */
  JL.opt = (k) => (JL.App && JL.App.profi ? JL.Settings[k] : EINFACH[k]);

  const SPEEDS = [1, 2, 4, 8, 15, 30, 60, Infinity];
  const SPEED_LABEL = (s) => (s === Infinity ? 'sofort' : s <= 2 ? `langsam (${s}/s)` : s <= 8 ? `mittel (${s}/s)` : `schnell (${s}/s)`);

  const App = {
    compileResult: null,
    lastProgram: null,
    lastDiags: [],
    exception: null,
    info: null,
    fontSize: store.get('font', 15),
    profi: store.get('profi', false),
    mode: store.get('mode', 'java'), // 'java' oder 'processing'
    errorsRequested: false,  // Fehler wurden beim Start angefordert -> bis zur Behebung live zeigen
    showWarnings: false,
  };
  JL.App = App;

  const isProc = () => App.mode === 'processing';
  const codeKey = () => (isProc() ? 'code.processing' : 'code');
  const examples = () => JL.Beispiele.map((b, i) => Object.assign({ i }, b)).filter((b) => (b.modus || 'java') === App.mode);

  // Leeres Grundgerüst zum direkten Loslegen; cursor = [Zeile, Spalte] (0-basiert)
  const VORLAGE = {
    java: { code: 'public class Main {\n    public static void main(String[] args) {\n        \n    }\n}\n', cursor: [2, 8] },
    processing: { code: 'void setup() {\n  size(400, 400);\n}\n\nvoid draw() {\n  \n}\n', cursor: [5, 2] },
  };
  // Gespeicherten Code laden – unveränderte Beispiele zählen nicht als eigener Code
  function startCode() {
    const saved = store.get(codeKey(), null);
    if (saved && saved.trim() && !JL.Beispiele.some((b) => b.code === saved)) return saved;
    return null;
  }
  function loadTemplate() {
    const v = VORLAGE[App.mode];
    App.editor.value = v.code;
    store.set(codeKey(), v.code);
    App.editor.cm.setCursor({ line: v.cursor[0], ch: v.cursor[1] });
  }

  function init() {
    JL.Sketch.init(store);
    document.body.classList.toggle('proc', isProc());
    // Editor
    const ed = App.editor = new JL.Editor($('code'), {
      onChange: onEdit,
      onRun: () => runClicked(),
      onFormat: () => formatClicked(),
      onStepInto: () => stepClicked(),
      onStepOver: () => App.runner.state === 'paused' && App.runner.stepOver(),
      onBreakpoints: (bps) => { App.runner.breakpoints = new Set(bps); },
    });
    App.runner = new JL.Runner({
      onState: updateButtons,
      onPause: onPause,
      onOutput: (it) => { JL.Panels.renderConsole(it); updateStatus(); },
      onFinish: onFinish,
      onInput: onInputWanted,
      onStop: () => { ed.clearRun(); App.info = { text: 'Programm gestoppt' }; renderMessages(); updateStatus(); },
      proc: JL.Sketch.proc,
      onFrame: onFrame,
    });
    JL.Panels.bindVars((keep) => rerenderPaused(keep));
    JL.Splitter.init(store);

    // Code laden
    const own = startCode();
    if (own) ed.value = own; else loadTemplate();
    applyFont();
    ed.setIndentUnit(isProc() ? 2 : 4);

    // Beispiele
    const sel = $('beispiele');
    fillExamples();
    sel.addEventListener('change', () => {
      if (sel.value === '') return;
      const b = JL.Beispiele[Number(sel.value)];
      if (ed.value.trim() && ed.value !== b.code && !confirmReplace()) { sel.value = ''; return; }
      App.runner.stop(true);
      ed.value = b.code;
      sel.value = '';
      resetRunView();
      check();
    });

    // Sprache umschalten (Java / Processing)
    $('mode-java').addEventListener('click', () => setMode('java'));
    $('mode-proc').addEventListener('click', () => setMode('processing'));
    syncModeButtons();

    // Werkzeugleiste
    $('btn-run').addEventListener('click', runClicked);
    $('btn-format').addEventListener('click', formatClicked);
    $('btn-frame').addEventListener('click', frameClicked);
    $('btn-stop').addEventListener('click', () => { App.runner.stop(); resetRunView(); App.info = { text: 'Programm gestoppt' }; updateStatus(); });
    $('btn-step').addEventListener('click', stepClicked);
    $('btn-over').addEventListener('click', () => App.runner.stepOver());
    $('btn-out').addEventListener('click', () => App.runner.stepOut());
    $('btn-back').addEventListener('click', () => { App.exception = null; App.runner.stepBack(); });
    const sp = $('speed');
    sp.max = SPEEDS.length - 1;
    sp.value = store.get('speed', SPEEDS.length - 1);
    const setSpeed = () => { const s = SPEEDS[Number(sp.value)]; App.runner.setSpeed(s); $('speed-label').textContent = SPEED_LABEL(s); store.set('speed', Number(sp.value)); };
    sp.addEventListener('input', setSpeed);
    setSpeed();

    // Konsole: Eingabe
    $('in-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const v = $('in-field').value;
      $('in-field').value = '';
      App.runner.provideInput(v);
    });

    // Ansicht umschalten
    const pr = $('profi');
    pr.checked = App.profi;
    document.body.classList.toggle('profi', App.profi);
    pr.addEventListener('change', () => {
      App.profi = pr.checked;
      store.set('profi', App.profi);
      document.body.classList.toggle('profi', App.profi);
      App.editor.syncIndent();
      check();
      rerenderPaused(true);
      updateButtons();
    });
    // Menü schließen, wenn man daneben klickt
    document.addEventListener('click', (e) => {
      for (const d of document.querySelectorAll('details.menu[open]')) if (!d.contains(e.target)) d.open = false;
    });

    // Datei-Funktionen
    $('btn-open').addEventListener('click', () => $('file').click());
    $('file').addEventListener('change', async () => {
      const f = $('file').files[0];
      if (!f) return;
      const text = await f.text();
      App.runner.stop(true);
      ed.value = text;
      resetRunView();
      check();
      $('file').value = '';
    });
    $('btn-new').addEventListener('click', () => {
      App.runner.stop(true);
      loadTemplate();
      resetRunView();
      check();
      $('btn-new').closest('details').open = false;
      App.editor.cm.focus();
    });
    initSave();
    $('btn-copy').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(ed.value); flash($('btn-copy'), 'Kopiert'); }
      catch (e) { flash($('btn-copy'), 'Nicht möglich'); }
    });
    $('btn-font-minus').addEventListener('click', () => { App.fontSize = Math.max(11, App.fontSize - 1); applyFont(); });
    $('btn-font-plus').addEventListener('click', () => { App.fontSize = Math.min(32, App.fontSize + 2); applyFont(); });

    // Einstellungen
    const setBox = $('settings-list');
    const labels = { live: 'Fehler schon beim Tippen zeigen', autocomplete: 'Vorschläge schon beim Tippen von Namen', warnungen: 'Hinweise zeigen (z. B. == bei Strings)', original: 'Original-Meldung von Java zeigen', rueckgabe: 'Rückgabewerte von Methoden zeigen', einruecken: 'Nach { automatisch weiter einrücken' };
    setBox.innerHTML = Object.entries(labels).map(([k, l]) => `<label><input type="checkbox" data-k="${k}"${JL.Settings[k] ? ' checked' : ''}> ${l}</label>`).join('');
    setBox.addEventListener('change', (e) => {
      const k = e.target.dataset.k;
      if (!k) return;
      JL.Settings[k] = e.target.checked;
      store.set('settings', JL.Settings);
      App.editor.syncIndent();
      check();
      rerenderPaused(true);
    });
    // Visualisierungs-Schalter
    const vt = $('vis-toggles');
    vt.innerHTML = JL.Vis.list.map((v) => `<label><input type="checkbox" data-v="${v.id}"${JL.Vis.isOn(v) ? ' checked' : ''}> ${JL.Show.esc(v.titel)}</label>`).join('');
    vt.addEventListener('change', (e) => {
      const id = e.target.dataset.v;
      if (!id) return;
      JL.Vis.enabled[id] = e.target.checked;
      store.set('vis', JL.Vis.enabled);
      rerenderPaused(true);
    });

    // Tastenkürzel außerhalb des Editors
    document.addEventListener('keydown', (e) => {
      if (e.key === 'F10') { e.preventDefault(); if (App.runner.state === 'paused') App.runner.stepOver(); }
      if (e.key === 'F11') { e.preventDefault(); stepClicked(); }
      if (e.key === 'F8') { e.preventDefault(); runClicked(); }
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 's') { e.preventDefault(); if (!$('btn-save').hidden) saveFile(); }
    });

    updateButtons();
    JL.Panels.renderVars(null);
    check();
    JL.Events.emit('ready', { app: App });
  }

  function fillExamples() {
    const groups = {};
    for (const b of examples()) (groups[b.gruppe] = groups[b.gruppe] || []).push(`<option value="${b.i}">${JL.Show.esc(b.titel)}</option>`);
    $('beispiele').innerHTML = '<option value="">Beispiel laden …</option>' + Object.entries(groups).map(([g, o]) => `<optgroup label="${JL.Show.esc(g)}">${o.join('')}</optgroup>`).join('');
  }
  function syncModeButtons() {
    $('mode-java').setAttribute('aria-checked', String(!isProc()));
    $('mode-proc').setAttribute('aria-checked', String(isProc()));
  }
  /** Zwischen Java und Processing wechseln – jeder Modus behält seinen eigenen Code. */
  function setMode(mode) {
    if (mode === App.mode) return;
    App.runner.stop(true);
    store.set(codeKey(), App.editor.value);
    App.mode = mode;
    store.set('mode', mode);
    document.body.classList.toggle('proc', isProc());
    syncModeButtons();
    App.editor.setIndentUnit(isProc() ? 2 : 4);
    fillExamples();
    const own = startCode();
    if (own) App.editor.value = own; else loadTemplate();
    App.lastProgram = null;
    App.editor.program = null;
    resetRunView();
    App.info = { text: isProc() ? 'Processing-Modus' : 'Java-Modus' };
    updateStatus();
    JL.Sketch.fit();
    check();
    JL.Events.emit('mode', { mode });
  }

  function confirmReplace() {
    // window.confirm ist in eingebetteten Ansichten blockiert – der alte Code bleibt im Verlauf (Strg+Z)
    return true;
  }
  function flash(btn, text) {
    const old = btn.textContent;
    btn.textContent = text;
    setTimeout(() => { btn.textContent = old; }, 1400);
  }
  function applyFont() {
    App.editor.setFontSize(App.fontSize);
    document.documentElement.style.setProperty('--code-size', App.fontSize + 'px');
    store.set('font', App.fontSize);
  }
  // ---------- Formatieren ----------
  function formatClicked() {
    const r = App.editor.format(isProc());
    App.info = !r.ok ? { kind: 'bad', text: r.grund } : r.changed ? { text: 'Code formatiert (Strg+Z macht es rückgängig)' } : { text: 'Code ist schon ordentlich formatiert' };
    updateStatus();
    App.editor.focus();
  }

  // ---------- Speichern ----------
  // Offline-Datei: Speichern-Dialog des Browsers (falls vorhanden) oder normaler Download.
  // Im Claude-Artifact sind Downloads nur über die Fähigkeit "downloads" erlaubt (mit Rückfrage).
  const inFrame = (() => { try { return window.self !== window.top; } catch (e) { return true; } })();
  let hostDownloads = null;
  function initSave() {
    const btn = $('btn-save');
    btn.addEventListener('click', saveFile);
    if (inFrame) {
      btn.hidden = true;
      const use = window.claude && window.claude.use;
      if (use) window.claude.use('downloads').then((d) => { hostDownloads = d; btn.hidden = !d; }).catch(() => {});
    }
  }
  function fileName() {
    if (isProc()) return 'sketch.pde';
    const m = /public\s+class\s+(\w+)/.exec(App.editor.value) || /class\s+(\w+)/.exec(App.editor.value);
    return (m ? m[1] : 'Main') + '.java';
  }
  function saved(ok, text) {
    App.info = ok ? { kind: 'ok', text } : { text };
    updateStatus();
    flash($('btn-save'), ok ? 'Gespeichert' : 'Nicht gespeichert');
  }
  async function saveFile() {
    const code = App.editor.value;
    const name = fileName();
    if (inFrame) {
      if (!hostDownloads) return;
      // .java/.pde lässt die Vorschau nicht zu -> notfalls als .txt (beim Öffnen egal)
      for (const fn of [name, name + '.txt']) {
        try { await hostDownloads.save({ filename: fn, data: code }); return saved(true, 'Gespeichert als ' + fn); }
        catch (e) {
          if (e && e.code === 'rejected_extension') continue;
          return saved(false, e && e.code === 'declined' ? 'Speichern abgebrochen' : 'Speichern hier nicht möglich');
        }
      }
      return;
    }
    if (window.showSaveFilePicker) {
      try {
        const h = await window.showSaveFilePicker({
          suggestedName: name,
          types: [{ description: isProc() ? 'Processing-Sketch' : 'Java-Datei', accept: { 'text/plain': [isProc() ? '.pde' : '.java'] } }],
        });
        const w = await h.createWritable();
        await w.write(code);
        await w.close();
        return saved(true, 'Gespeichert als ' + h.name);
      } catch (e) {
        if (e && e.name === 'AbortError') return;
        // sonst: normaler Download
      }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([code], { type: 'text/plain' }));
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    saved(true, 'Heruntergeladen: ' + name);
  }

  // ---------- Prüfen ----------
  let checkTimer = null;
  let lastEdit = { line: -1, time: 0 };
  function onEdit() {
    store.set(codeKey(), App.editor.value);
    lastEdit = { line: App.editor.cm.getCursor().line + 1, time: Date.now() };
    App.showWarnings = false;
    if (App.runner.state !== 'idle') {
      App.runner.stop(true);
      resetRunView();
      App.info = { text: 'Code geändert – Programm beendet' };
      updateStatus();
    } else if (App.exception) { App.exception = null; App.editor.clearRun(); renderMessages(); }
    clearTimeout(checkTimer);
    checkTimer = setTimeout(check, 700);
  }

  /** Kompiliert den Code (ohne Ausführung) und zeigt Fehler an. */
  function check(force) {
    const res = JL.Checker.compile(App.editor.value, { processing: isProc() });
    App.compileResult = res;
    if (res.program) { App.lastProgram = res.program; App.editor.setProgram(res.program); }
    App.lastDiags = res.diags;
    JL.Events.emit('compile', { result: res });
    if (!res.diags.some((d) => d.severity === 'error')) App.errorsRequested = false;
    if (JL.opt('live') || force || App.errorsRequested) {
      // Fehler in der Zeile, in der gerade getippt wird, erst etwas später zeigen
      const typing = !force && Date.now() - lastEdit.time < 2500;
      if (typing && res.diags.some((d) => d.line === lastEdit.line)) {
        App.lastDiags = res.diags.filter((d) => d.line !== lastEdit.line);
        clearTimeout(checkTimer);
        checkTimer = setTimeout(check, 2600 - (Date.now() - lastEdit.time));
      }
      App.shownDiags = App.lastDiags;
      App.editor.showDiagnostics(App.lastDiags.filter((d) => d.severity === 'error' || (JL.opt('warnungen') && (App.profi || App.showWarnings))));
    } else {
      App.shownDiags = [];
      App.editor.clearDiagnostics();
    }
    renderMessages();
    return res;
  }

  /** Meldungen als Kästen direkt unter den Codezeilen. */
  function renderMessages() {
    const list = JL.Panels.messages({
      diags: App.shownDiags || [],
      exception: App.exception,
      world: App.runner.interp ? App.runner.interp.world : null,
      hints: App.runner.interp && App.runner.state !== 'idle' ? App.runner.interp.hints : [],
      showWarnings: JL.opt('warnungen') && (App.showWarnings || (App.profi && JL.opt('live'))),
    });
    App.editor.showWidgets(list);
  }

  function resetRunView() {
    App.exception = null;
    App.info = null;
    App.editor.clearRun();
    JL.Panels.resetVars();
    JL.Panels.renderVars(null);
    $('out').innerHTML = '';
    renderMessages();
    hideInput();
    updateButtons();
  }

  // ---------- Starten / Schritte ----------
  function compileForRun() {
    App.errorsRequested = true;
    App.showWarnings = true;
    const res = check(true);
    if (!res.ok) {
      const errs = res.diags.filter((d) => d.severity === 'error');
      if (errs.length) App.editor.gotoLine(errs[0].line, errs[0].col);
      App.info = { kind: 'bad', text: errs.length ? 'Fehler im Code – siehe Markierung' : 'Das Programm kann nicht starten' };
      updateStatus();
      return null;
    }
    return res.program;
  }

  function runClicked() {
    const r = App.runner;
    if (r.state === 'running' || r.state === 'sleeping') { r.pauseNow(); return; }
    if (r.state === 'paused') { App.info = null; r.resume(); return; }
    if (r.state === 'input') return;
    startProgram('run');
  }
  /** Processing: bis zum Ende des nächsten Bildes (draw) laufen */
  function frameClicked() {
    const r = App.runner;
    if (r.state === 'paused' || r.state === 'running') { App.info = null; r.stepFrame(); return; }
    if (r.state === 'idle' || r.state === 'finished') startProgram('frame');
  }
  let lastFrameRender = 0;
  function onFrame(interp) {
    // Während der Animation die Anzeige nur ein paarmal pro Sekunde aktualisieren
    const now = performance.now();
    if (now - lastFrameRender < 200) return;
    lastFrameRender = now;
    JL.Panels.renderConsole(interp);
    JL.Panels.renderVars(interp, { frames: interp.sketchObj ? [{ id: -1, title: 'draw()', mname: 'draw', thisObj: interp.sketchObj, scope: { vars: new Map(), parent: null }, cls: interp.p.main.cls }] : [] });
    updateStatus();
  }
  function stepClicked() {
    const r = App.runner;
    if (r.state === 'paused') { r.stepInto(); return; }
    if (r.state === 'idle' || r.state === 'finished') startProgram('step');
  }
  function startProgram(mode) {
    const program = compileForRun();
    if (!program) return;
    resetRunView();
    App.info = null;
    App.runner.start(program, mode);
  }

  // ---------- Anzeige während des Laufs ----------
  function onPause(interp, ev, reason) {
    App.lastEvent = ev;
    App.editor.showRun(interp.frames, ev, JL.Panels.selectedFrame());
    JL.Panels.clearFrameSelection();
    JL.Panels.renderVars(interp);
    JL.Panels.renderConsole(interp);
    if (reason === 'haltepunkt') App.info = { text: `Haltepunkt in Zeile ${ev.loc.line}` };
    else if (reason === 'bild') App.info = { text: interp.sketchObj && interp.sketchObj.fields.frameCount ? `Bild ${interp.sketchObj.fields.frameCount} fertig` : 'setup() fertig – nächstes Bild: draw()' };
    else if (reason === 'lang') App.info = { kind: 'warn', text: 'Läuft sehr lange – angehalten. Endlosschleife?' };
    else App.info = null;
    renderMessages();
    updateStatus();
  }
  function rerenderPaused(keep) {
    const r = App.runner;
    if (!r.interp || r.state === 'idle') return;
    const frames = App.exception ? App.exception.frames : (r.state === 'finished' ? (r.interp.finalFrame ? [r.interp.finalFrame] : []) : r.interp.frames);
    App.editor.showRun(frames, App.exception ? null : r.lastEvent, JL.Panels.selectedFrame());
    JL.Panels.renderVars(r.interp, { frames, ended: r.state === 'finished' && !App.exception });
    renderMessages();
  }

  function onFinish(interp, result) {
    hideInput();
    JL.Panels.renderConsole(interp);
    App.editor.clearRun();
    if (result.kind === 'exception') {
      App.exception = result;
      App.info = null;
      App.editor.showRun(result.frames.length ? result.frames : [], null);
      App.editor.showErrorLine(result.loc);
      JL.Panels.renderVars(interp, { frames: result.frames });
    } else {
      App.exception = null;
      const fin = interp.finalFrame ? [interp.finalFrame] : [];
      JL.Panels.renderVars(interp, { frames: fin, ended: true });
      if (result.kind === 'exit') App.info = { text: isProc() ? 'Sketch beendet' : `Beendet mit System.exit(${result.code})` };
      else if (result.kind === 'internal') App.info = { kind: 'bad', text: 'Interner Fehler im Java-Labor (nicht dein Code): ' + (result.error && result.error.message) };
      else App.info = { kind: 'ok', text: 'Fertig' };
    }
    renderMessages();
    updateStatus();
  }

  function onInputWanted() {
    const row = $('in-form');
    row.hidden = false;
    $('console').classList.add('wartet');
    const f = $('in-field');
    setTimeout(() => f.focus(), 0);
    updateStatus();
  }
  function hideInput() { $('in-form').hidden = true; $('console').classList.remove('wartet'); }

  // ---------- Knöpfe & Status ----------
  function updateButtons() {
    const s = App.runner ? App.runner.state : 'idle';
    const run = $('btn-run');
    const label = s === 'running' || s === 'sleeping' ? 'Pause' : s === 'paused' ? 'Weiter' : 'Ausführen';
    run.querySelector('.lbl').textContent = label;
    $('sk-run').textContent = label;
    $('sk-run').disabled = s === 'input';
    run.dataset.mode = label;
    run.disabled = s === 'input';
    // Nur zeigen, was gerade sinnvoll ist
    $('btn-stop').hidden = s === 'idle' || s === 'finished';
    $('btn-step').disabled = !(s === 'idle' || s === 'finished' || s === 'paused');
    $('btn-over').disabled = s !== 'paused';
    $('btn-frame').disabled = s === 'input' || s === 'sleeping';
    JL.Sketch.paused = s === 'paused';
    JL.Sketch.drawOverlay();
    $('btn-out').disabled = s !== 'paused';
    $('btn-back').hidden = !((s === 'paused' || s === 'finished' || s === 'input') && App.runner.interp && App.runner.interp.steps > 1);
    if (s !== 'input') hideInput();
    document.body.dataset.state = s;
    updateStatus();
  }
  function updateStatus() {
    const r = App.runner;
    if (!r) return;
    const it = r.interp;
    const steps = it ? it.steps.toLocaleString('de-DE') : 0;
    const line = r.lastEvent ? r.lastEvent.loc.line : null;
    const t = {
      idle: '',
      running: r.speed === Infinity ? (isProc() && it && it.sketchObj ? `Läuft … Bild ${it.sketchObj.fields.frameCount}` : 'Läuft …') : `Zeile ${line || '–'}`,
      sleeping: 'Wartet …',
      paused: `Als Nächstes: Zeile ${line}`,
      input: 'Wartet auf deine Eingabe unten',
      finished: App.exception ? `Absturz in Zeile ${App.exception.loc ? App.exception.loc.line : '?'}` : 'Fertig',
    }[r.state];
    const info = App.info && (r.state === 'idle' || r.state === 'finished' || r.state === 'paused') ? App.info : null;
    const el = $('status');
    el.textContent = info ? info.text : t;
    el.dataset.kind = info ? info.kind || '' : (r.state === 'finished' && App.exception ? 'bad' : r.state === 'finished' ? 'ok' : '');
    el.title = App.profi && it ? `${steps} Schritte` : '';
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
  }
})(typeof window !== 'undefined' ? (window.JL = window.JL || {}) : (globalThis.JL = globalThis.JL || {}));
