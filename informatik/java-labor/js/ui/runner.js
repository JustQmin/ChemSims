/* ============================================================
 * Java-Labor – Ablaufsteuerung (Controller)
 * ------------------------------------------------------------
 * Startet den Interpreter und steuert Tempo, Einzelschritte,
 * Haltepunkte, Eingaben und "Schritt zurück".
 *
 * Zustände: idle | running | paused | input | sleeping | finished
 * Callbacks (opts): onState, onPause, onOutput, onFinish, onInput
 * ============================================================ */
(function (JL) {
  'use strict';

  const LONG_RUN_STEPS = 10000000; // danach automatische Pause (Endlosschleife?)

  class Runner {
    constructor(opts) {
      this.opts = opts;
      this.state = 'idle';
      this.speed = Infinity;      // Schritte pro Sekunde (Infinity = sofort)
      this.breakpoints = new Set();
      this.program = null;
      this.interp = null;
      this.driver = null;
      this.inputHistory = [];
      this.nondetLog = [];
      this.seed = 1;
      this.goal = null;           // {type:'into'|'over'|'out'|'run', depth}
      this.timer = null;
      this.lastEvent = null;
      this.longRunWarned = 0;
    }

    setState(s) { this.state = s; if (this.opts.onState) this.opts.onState(s); }

    /** Programm (bereits kompiliert) laden und starten. mode: 'run' oder 'step' */
    start(program, mode) {
      this.stop(true);
      this.program = program;
      this.inputHistory = [];
      this.nondetLog = [];
      this.seed = (Math.random() * 2 ** 31) | 0;
      this.longRunWarned = 0;
      this.newInterpreter();
      this.goal = mode === 'step' ? { type: 'into' } : mode === 'frame' ? { type: 'frame' } : { type: 'run' };
      this.setState('running');
      JL.Events.emit('start', { runner: this });
      this.schedule(0);
    }
    newInterpreter() {
      this.interp = new JL.Interpreter(this.program, { inputs: this.inputHistory.slice(), nondetLog: this.nondetLog, seed: this.seed, proc: this.opts.proc || null });
      this.stepsAtFrame = 0;
      this.nextFrameAt = 0;
      this.driver = this.interp.run();
      this.lastEvent = null;
    }

    schedule(ms) {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.loop(), ms);
    }

    /** Hauptschleife: führt Schritte aus, bis das Ziel erreicht ist oder Zeit um ist. */
    loop() {
      if (this.state !== 'running') return;
      const animated = this.goal.type === 'run' && this.speed !== Infinity;
      const t0 = performance.now();
      const startDepth = this.goal.depth;
      let n = 0;
      for (;;) {
        let r;
        try { r = this.driver.next(); }
        catch (e) { console.error(e); this.interp.finished = { kind: 'internal', error: e }; return this.finish(); }
        if (r.done) return this.finish();
        const ev = r.value;
        if (ev.kind === 'input') {
          this.setState('input');
          this.notifyPause();
          if (this.opts.onInput) this.opts.onInput();
          return;
        }
        if (ev.kind === 'frame') {
          // Processing: ein Bild ist fertig
          this.stepsAtFrame = this.interp.steps;
          if (this.goal.type === 'frame') { this.goal = { type: 'into' }; return this.pause('bild'); }
          if (this.goal.type === 'run') {
            const now = performance.now();
            const gap = 1000 / (ev.fps || 60);
            this.nextFrameAt = Math.max(now, (this.nextFrameAt || now) + gap);
            if (this.nextFrameAt - now > gap) this.nextFrameAt = now + gap;
            if (this.opts.onFrame) this.opts.onFrame(this.interp);
            if (animated) { this.schedule(1000 / this.speed); return; } // Bildwechsel: Anzeige vom letzten Schritt stehen lassen
            this.schedule(Math.max(0, this.nextFrameAt - now));
            return;
          }
          continue;
        }
        if (ev.kind === 'sleep') {
          if (this.goal.type === 'run') {
            this.notifyOutput();
            this.setState('sleeping');
            this.timer = setTimeout(() => { if (this.state === 'sleeping') { this.setState('running'); this.loop(); } }, Math.min(ev.ms, 10000));
            return;
          }
          continue;
        }
        // Schritt-Ereignis
        const prev = this.lastEvent;
        this.lastEvent = ev;
        n++;
        // Haltepunkt? (nur beim Betreten einer neuen Zeile)
        if (this.breakpoints.has(ev.loc.line) && (!prev || prev.loc.line !== ev.loc.line || prev.depth !== ev.depth)) {
          return this.pause('haltepunkt');
        }
        const g = this.goal;
        if (g.type === 'into') return this.pause();
        if (g.type === 'over' && ev.depth <= startDepth) return this.pause();
        if (g.type === 'out' && ev.depth < startDepth) return this.pause();
        if (animated) {
          this.notifyPause();
          this.schedule(1000 / this.speed);
          return;
        }
        if (this.interp.steps - Math.max(this.longRunWarned, this.stepsAtFrame || 0) > LONG_RUN_STEPS) {
          this.longRunWarned = this.interp.steps;
          this.interp.hints.push({ code: 'endlosschleife', params: { schritte: this.interp.steps.toLocaleString('de-DE') }, line: ev.loc.line });
          return this.pause('lang');
        }
        if ((n & 1023) === 0 && performance.now() - t0 > 25) {
          this.notifyOutput();
          this.schedule(0);
          return;
        }
      }
    }

    pause(reason) {
      clearTimeout(this.timer);
      this.setState('paused');
      this.notifyPause(reason);
    }
    notifyPause(reason) { if (this.opts.onPause) this.opts.onPause(this.interp, this.lastEvent, reason); JL.Events.emit('pause', { interp: this.interp, event: this.lastEvent, reason }); }
    notifyOutput() { if (this.opts.onOutput) this.opts.onOutput(this.interp); }
    finish() {
      clearTimeout(this.timer);
      this.setState('finished');
      if (this.opts.onFinish) this.opts.onFinish(this.interp, this.interp.finished);
      JL.Events.emit('finish', { interp: this.interp, result: this.interp.finished });
    }

    // ---------- Steuerung ----------
    resume() {
      if (this.state !== 'paused') return;
      this.goal = { type: 'run', fromBreak: true };
      this.setState('running');
      this.loop();
    }
    stepInto() { this.stepWith({ type: 'into' }); }
    /** Processing: bis zum Ende des aktuellen Bildes (draw) laufen */
    stepFrame() {
      if (this.state === 'paused') this.stepWith({ type: 'frame' });
      else if (this.state === 'running') { this.goal = { type: 'frame' }; }
    }
    stepOver() { this.stepWith({ type: 'over', depth: this.lastEvent ? this.lastEvent.depth : 1 }); }
    stepOut() { this.stepWith({ type: 'out', depth: this.lastEvent ? this.lastEvent.depth : 1 }); }
    stepWith(goal) {
      if (this.state !== 'paused') return;
      goal.fromBreak = true;
      this.goal = goal;
      this.setState('running');
      this.loop();
    }
    pauseNow() {
      if (this.state !== 'running' && this.state !== 'sleeping') return;
      this.pause();
    }
    stop(silent) {
      clearTimeout(this.timer);
      if (this.state === 'idle') return;
      this.setState('idle');
      if (!silent && this.opts.onStop) this.opts.onStop(this.interp);
    }
    setSpeed(s) { this.speed = s; }

    /** Eingabezeile für Scanner/IO.readln */
    provideInput(line) {
      if (this.state !== 'input') return;
      this.inputHistory.push(line);
      this.interp.inputs.push(line);
      this.setState('running');
      this.loop();
    }

    /** Einen Schritt zurück: Programm bis zum vorherigen Schritt neu abspielen. */
    stepBack() {
      if (!this.interp || (this.state !== 'paused' && this.state !== 'finished' && this.state !== 'input')) return false;
      const target = this.state === 'finished' ? this.interp.steps : this.interp.steps - 1;
      if (target < 1) return false;
      return this.replayTo(target);
    }
    replayTo(target) {
      this.newInterpreter();
      let last = null;
      for (;;) {
        let r;
        try { r = this.driver.next(); } catch (e) { console.error(e); return false; }
        if (r.done) break;
        const ev = r.value;
        if (ev.kind === 'input') break; // sollte nicht passieren
        if (ev.kind === 'sleep' || ev.kind === 'frame') continue;
        last = ev;
        if (this.interp.steps >= target) break;
      }
      this.lastEvent = last;
      this.setState('paused');
      this.notifyPause('zurueck');
      return true;
    }
  }

  JL.Runner = Runner;
})(typeof window !== 'undefined' ? (window.JL = window.JL || {}) : (globalThis.JL = globalThis.JL || {}));
