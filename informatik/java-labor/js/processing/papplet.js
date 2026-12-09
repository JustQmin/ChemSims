/* ============================================================
 * Java-Labor – Processing-Funktionen (PApplet, PVector)
 * ------------------------------------------------------------
 * Im Processing-Modus erbt der Sketch von PApplet. Alle Funktionen
 * hier (size, fill, rect, random …) sind darum direkt aufrufbar.
 * Die eigentliche Zeichenarbeit macht JL.ProcessingRuntime (c.proc).
 * Neue Funktionen:  JL.Lib.addMethod('PApplet', 'name', {...})
 * ============================================================ */
(function (JL) {
  'use strict';
  const T = JL.Types;
  const R = JL.Runtime;
  const C = JL.ProcessingRuntime.C;
  const fr = Math.fround;

  // m = Methode des Sketches (nicht static), Ergebnis-Typ ret
  const m = (params, ret, fn, info, extra) => Object.assign({ params, ret, fn, info: info || '' }, extra || {});
  const P = (c) => c.proc;
  const F = 'float';

  /** Überladungen für Farbangaben wie fill(255), fill(255, 0, 0), fill(#FF0000) */
  function colorArgs(ret, apply, info) {
    const mk = (params, isInt) => m(params, ret, (c, s, a) => apply(c, P(c).color(a, isInt)), info);
    return [mk(['int'], true), mk(['int', F], true), mk([F], false), mk([F, F], false), mk([F, F, F], false), mk([F, F, F, F], false)];
  }
  const f1 = (fn, info) => [m([F], F, (c, s, [x]) => fr(fn(x)), info)];

  const fields = {
    width: { type: 'int', info: 'Breite der Zeichenfläche' },
    height: { type: 'int', info: 'Höhe der Zeichenfläche' },
    mouseX: { type: 'int', info: 'x-Position der Maus' },
    mouseY: { type: 'int', info: 'y-Position der Maus' },
    pmouseX: { type: 'int', info: 'x-Position der Maus im vorigen Bild' },
    pmouseY: { type: 'int', info: 'y-Position der Maus im vorigen Bild' },
    mousePressed: { type: 'boolean', info: 'Ist gerade eine Maustaste gedrückt?' },
    mouseButton: { type: 'int', info: 'Welche Maustaste (LEFT, RIGHT, CENTER)' },
    key: { type: 'char', info: 'Zuletzt gedrückte Taste' },
    keyCode: { type: 'int', info: 'Code der Sondertaste (UP, DOWN, LEFT, RIGHT …)' },
    keyPressed: { type: 'boolean', info: 'Ist gerade eine Taste gedrückt?' },
    frameCount: { type: 'int', info: 'Wie oft draw() schon lief' },
    frameRate: { type: F, info: 'Tatsächliche Bilder pro Sekunde' },
    focused: { type: 'boolean', info: 'Hat die Zeichenfläche den Fokus?' },
  };
  for (const k in fields) fields[k].final = true;
  const consts = { PI: Math.PI, HALF_PI: Math.PI / 2, QUARTER_PI: Math.PI / 4, TWO_PI: Math.PI * 2, TAU: Math.PI * 2 };
  for (const [k, v] of Object.entries(consts)) fields[k] = { type: F, static: true, value: fr(v), info: 'Kreiszahl-Konstante' };
  for (const [k, v] of Object.entries(C)) fields[k] = { type: 'int', static: true, value: v, info: 'Processing-Konstante' };
  fields.CODED.type = 'char';

  function* printArgs(c, arr, types) {
    const parts = [];
    for (let i = 0; i < arr.data.length; i++) parts.push(yield* c.str(arr.data[i], (types && types[i]) || null));
    return parts.join(' ');
  }
  function now(c, fn) { return c.nondet(() => fn(new Date())); }

  JL.Lib.def('PApplet', {
    processing: true, pkg: 'processing.core', info: 'Processing-Grundfunktionen',
    fields,
    methods: {
      // ---- Zeichenfläche ----
      size: [m(['int', 'int'], 'void', (c, s, [w, h]) => { P(c).size(w, h); s.fields.width = P(c).width; s.fields.height = P(c).height; }, 'Größe der Zeichenfläche festlegen (in setup)')],
      background: colorArgs('void', (c, col) => P(c).background(col), 'Ganze Fläche mit einer Farbe füllen'),
      fill: colorArgs('void', (c, col) => P(c).fill(col), 'Füllfarbe für folgende Formen'),
      stroke: colorArgs('void', (c, col) => P(c).stroke(col), 'Linienfarbe für folgende Formen'),
      noFill: [m([], 'void', (c) => P(c).noFill(), 'Formen nicht füllen')],
      noStroke: [m([], 'void', (c) => P(c).noStroke(), 'Keine Umrandung zeichnen')],
      strokeWeight: [m([F], 'void', (c, s, [w]) => P(c).strokeWeight(w), 'Linienstärke in Pixeln')],
      color: colorArgs('int', (c, col) => P(c).toInt(col), 'Farbe als Wert speichern, z. B. color(255, 0, 0)'),
      colorMode: [
        m(['int'], 'void', (c, s, [md]) => P(c).colorMode(md), 'Farbmodell: RGB oder HSB'),
        m(['int', F], 'void', (c, s, [md, mx]) => P(c).colorMode(md, [mx, mx, mx, mx])),
        m(['int', F, F, F], 'void', (c, s, [md, a, b, d]) => P(c).colorMode(md, [a, b, d, 255])),
      ],
      red: [m(['int'], F, (c, s, [v]) => fr(((v >> 16) & 255) / 255 * P(c).colorModeV.max[0]), 'Rotanteil einer Farbe')],
      green: [m(['int'], F, (c, s, [v]) => fr(((v >> 8) & 255) / 255 * P(c).colorModeV.max[1]), 'Grünanteil einer Farbe')],
      blue: [m(['int'], F, (c, s, [v]) => fr((v & 255) / 255 * P(c).colorModeV.max[2]), 'Blauanteil einer Farbe')],
      alpha: [m(['int'], F, (c, s, [v]) => fr(((v >>> 24) & 255) / 255 * P(c).colorModeV.max[3]), 'Deckkraft einer Farbe')],
      hue: [m(['int'], F, (c, s, [v]) => fr(JL.ProcessingRuntime.rgbToHsb((v >> 16) & 255, (v >> 8) & 255, v & 255)[0] * P(c).colorModeV.max[0]), 'Farbton')],
      saturation: [m(['int'], F, (c, s, [v]) => fr(JL.ProcessingRuntime.rgbToHsb((v >> 16) & 255, (v >> 8) & 255, v & 255)[1] * P(c).colorModeV.max[1]), 'Sättigung')],
      brightness: [m(['int'], F, (c, s, [v]) => fr(JL.ProcessingRuntime.rgbToHsb((v >> 16) & 255, (v >> 8) & 255, v & 255)[2] * P(c).colorModeV.max[2]), 'Helligkeit')],
      lerpColor: [m(['int', 'int', F], 'int', (c, s, [a, b, t]) => { const p = P(c), x = p.fromInt(a), y = p.fromInt(b); return p.toInt(x.map((v, i) => v + (y[i] - v) * Math.max(0, Math.min(1, t)))); }, 'Mischfarbe zwischen zwei Farben')],

      // ---- Formen ----
      rect: [m([F, F, F, F], 'void', (c, s, [x, y, w, h]) => P(c).rect(x, y, w, h), 'Rechteck: x, y, Breite, Höhe'), m([F, F, F, F, F], 'void', (c, s, [x, y, w, h, r]) => P(c).rect(x, y, w, h, r), 'Rechteck mit runden Ecken')],
      square: [m([F, F, F], 'void', (c, s, [x, y, d]) => P(c).rect(x, y, d, d), 'Quadrat: x, y, Seitenlänge')],
      ellipse: [m([F, F, F, F], 'void', (c, s, [x, y, w, h]) => P(c).ellipse(x, y, w, h), 'Ellipse: Mitte x, y, Breite, Höhe')],
      circle: [m([F, F, F], 'void', (c, s, [x, y, d]) => P(c).ellipse(x, y, d, d), 'Kreis: Mitte x, y, Durchmesser')],
      line: [m([F, F, F, F], 'void', (c, s, [a, b, d, e]) => P(c).line(a, b, d, e), 'Linie von (x1|y1) nach (x2|y2)')],
      point: [m([F, F], 'void', (c, s, [x, y]) => P(c).point(x, y), 'Punkt (Größe = strokeWeight)')],
      triangle: [m([F, F, F, F, F, F], 'void', (c, s, a) => P(c).poly([[a[0], a[1]], [a[2], a[3]], [a[4], a[5]]], true), 'Dreieck aus drei Eckpunkten')],
      quad: [m([F, F, F, F, F, F, F, F], 'void', (c, s, a) => P(c).poly([[a[0], a[1]], [a[2], a[3]], [a[4], a[5]], [a[6], a[7]]], true), 'Viereck aus vier Eckpunkten')],
      arc: [m([F, F, F, F, F, F], 'void', (c, s, a) => P(c).arc(...a), 'Kreisbogen (Winkel im Bogenmaß)'), m([F, F, F, F, F, F, 'int'], 'void', (c, s, a) => P(c).arc(...a))],
      beginShape: [m([], 'void', (c) => P(c).beginShape(0), 'Eigene Form beginnen'), m(['int'], 'void', (c, s, [k]) => P(c).beginShape(k))],
      vertex: [m([F, F], 'void', (c, s, [x, y]) => P(c).vertex(x, y), 'Eckpunkt der eigenen Form')],
      endShape: [m([], 'void', (c) => P(c).endShape(0), 'Eigene Form beenden'), m(['int'], 'void', (c, s, [md]) => P(c).endShape(md), 'endShape(CLOSE) schließt die Form')],
      rectMode: [m(['int'], 'void', (c, s, [md]) => { P(c).style.rectMode = md; }, 'Bezugspunkt für rect: CORNER, CENTER …')],
      ellipseMode: [m(['int'], 'void', (c, s, [md]) => { P(c).style.ellipseMode = md; }, 'Bezugspunkt für ellipse: CENTER, CORNER …')],

      // ---- Text ----
      text: [
        m(['String', F, F], 'void', (c, s, [t, x, y]) => P(c).text(t === null ? 'null' : t, x, y), 'Text an Position x, y'),
        m(['char', F, F], 'void', (c, s, [ch, x, y]) => P(c).text(String.fromCharCode(ch), x, y)),
        m(['int', F, F], 'void', (c, s, [v, x, y]) => P(c).text(String(v), x, y)),
        m([F, F, F], 'void', (c, s, [v, x, y]) => P(c).text(R.formatFloat(v), x, y)),
        m(['Object', F, F], 'void', function* (c, s, [v, x, y], call) { P(c).text(yield* c.str(v, call.argTypes[0]), x, y); }, '', { gen: true }),
      ],
      textSize: [m([F], 'void', (c, s, [v]) => { P(c).style.textSize = v; }, 'Schriftgröße')],
      textAlign: [m(['int'], 'void', (c, s, [a]) => { P(c).style.alignX = a; }, 'Ausrichtung: LEFT, CENTER, RIGHT'), m(['int', 'int'], 'void', (c, s, [a, b]) => { P(c).style.alignX = a; P(c).style.alignY = b; })],
      textWidth: [m(['String'], F, (c, s, [t]) => fr(P(c).textWidth(t)), 'Breite eines Textes in Pixeln')],

      // ---- Transformationen ----
      translate: [m([F, F], 'void', (c, s, [x, y]) => P(c).translate(x, y), 'Koordinatensystem verschieben')],
      rotate: [m([F], 'void', (c, s, [a]) => P(c).rotate(a), 'Koordinatensystem drehen (Bogenmaß)')],
      scale: [m([F], 'void', (c, s, [k]) => P(c).scaleXY(k, k), 'Koordinatensystem vergrößern'), m([F, F], 'void', (c, s, [x, y]) => P(c).scaleXY(x, y))],
      pushMatrix: [m([], 'void', (c) => P(c).pushMatrix(), 'Koordinatensystem merken')],
      popMatrix: [m([], 'void', (c) => P(c).popMatrix(), 'Gemerktes Koordinatensystem zurückholen')],
      push: [m([], 'void', (c) => P(c).push(), 'Koordinatensystem und Stil merken')],
      pop: [m([], 'void', (c) => P(c).pop(), 'Gemerkten Zustand zurückholen')],
      resetMatrix: [m([], 'void', (c) => P(c).resetMatrix(), 'Transformationen aufheben')],

      // ---- Ablauf ----
      frameRate: [m([F], 'void', (c, s, [f]) => { P(c).targetFps = Math.max(0.1, Math.min(120, f)); }, 'Bilder pro Sekunde einstellen')],
      noLoop: [m([], 'void', (c) => { P(c).looping = false; }, 'draw() nicht mehr wiederholen')],
      loop: [m([], 'void', (c) => { P(c).looping = true; }, 'draw() wieder wiederholen')],
      redraw: [m([], 'void', (c) => { P(c).redrawRequested = true; }, 'draw() einmal ausführen')],
      exit: [m([], 'void', (c) => c.exit(0), 'Sketch beenden')],
      delay: [m(['int'], 'void', function* (c, s, [ms]) { yield* c.sleep(ms); }, 'Kurz warten (Millisekunden)', { gen: true })],
      millis: [m([], 'int', (c) => c.nondet(() => Math.round(performance.now() - P(c).startTime)), 'Millisekunden seit dem Start')],
      second: [m([], 'int', (c) => now(c, (d) => d.getSeconds()), 'Sekunde der Uhrzeit')],
      minute: [m([], 'int', (c) => now(c, (d) => d.getMinutes()), 'Minute der Uhrzeit')],
      hour: [m([], 'int', (c) => now(c, (d) => d.getHours()), 'Stunde der Uhrzeit')],
      day: [m([], 'int', (c) => now(c, (d) => d.getDate()), 'Tag des Monats')],
      month: [m([], 'int', (c) => now(c, (d) => d.getMonth() + 1), 'Monat')],
      year: [m([], 'int', (c) => now(c, (d) => d.getFullYear()), 'Jahr')],
      cursor: [m([], 'void', (c) => P(c).emit('cursor-on'), 'Mauszeiger zeigen')],
      noCursor: [m([], 'void', (c) => P(c).emit('cursor-off'), 'Mauszeiger verstecken')],
      smooth: [m([], 'void', () => {}, 'Kantenglättung (immer an)')],
      noSmooth: [m([], 'void', () => {})],

      // ---- Ausgabe ----
      println: [m(['Object...'], 'void', function* (c, s, [a], call) { c.out((yield* printArgs(c, a, call.varargTypes || call.argTypes)) + '\n'); }, 'Ausgabe in der Konsole mit Zeilenumbruch', { gen: true })],
      print: [m(['Object...'], 'void', function* (c, s, [a], call) { c.out(yield* printArgs(c, a, call.varargTypes || call.argTypes)); }, 'Ausgabe in der Konsole', { gen: true })],

      // ---- Mathematik ----
      random: [m([F], F, (c, s, [h]) => fr(c.random() * h), 'Zufallszahl von 0 bis unter high'), m([F, F], F, (c, s, [lo, hi]) => fr(lo + c.random() * (hi - lo)), 'Zufallszahl von low bis unter high')],
      randomGaussian: [m([], F, (c) => { let u = 0, v = 0; while (u === 0) u = c.random(); while (v === 0) v = c.random(); return fr(Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)); }, 'Normalverteilte Zufallszahl')],
      randomSeed: [m(['int'], 'void', (c, s, [seed]) => c.reseed(seed), 'Zufall wiederholbar machen')],
      noise: [m([F], F, (c, s, [x]) => fr(P(c).noise(x)), 'Sanfter Zufall (Perlin-Rauschen), 0 bis 1'), m([F, F], F, (c, s, [x, y]) => fr(P(c).noise(x, y))), m([F, F, F], F, (c, s, [x, y, z]) => fr(P(c).noise(x, y, z)))],
      noiseSeed: [m(['int'], 'void', (c, s, [seed]) => P(c).noiseSeed(seed))],
      map: [m([F, F, F, F, F], F, (c, s, [v, a, b, d, e]) => fr(d + (e - d) * ((v - a) / (b - a))), 'Wert von einem Bereich in einen anderen umrechnen')],
      constrain: [m(['int', 'int', 'int'], 'int', (c, s, [v, lo, hi]) => Math.min(hi, Math.max(lo, v)), 'Wert begrenzen'), m([F, F, F], F, (c, s, [v, lo, hi]) => Math.min(hi, Math.max(lo, v)), 'Wert begrenzen')],
      dist: [m([F, F, F, F], F, (c, s, [a, b, d, e]) => fr(Math.hypot(d - a, e - b)), 'Abstand zweier Punkte')],
      mag: [m([F, F], F, (c, s, [a, b]) => fr(Math.hypot(a, b)), 'Länge eines Vektors')],
      lerp: [m([F, F, F], F, (c, s, [a, b, t]) => fr(a + (b - a) * t), 'Zwischenwert')],
      norm: [m([F, F, F], F, (c, s, [v, a, b]) => fr((v - a) / (b - a)), 'Wert auf 0 bis 1 umrechnen')],
      sq: f1((x) => x * x, 'Quadrat'), sqrt: f1(Math.sqrt, 'Wurzel'),
      pow: [m([F, F], F, (c, s, [a, b]) => fr(Math.pow(a, b)), 'Potenz')],
      abs: [m(['int'], 'int', (c, s, [x]) => Math.abs(x) | 0, 'Betrag'), m([F], F, (c, s, [x]) => Math.abs(x), 'Betrag')],
      min: [m(['int', 'int'], 'int', (c, s, [a, b]) => Math.min(a, b), 'Kleinerer Wert'), m([F, F], F, (c, s, [a, b]) => Math.min(a, b), 'Kleinerer Wert')],
      max: [m(['int', 'int'], 'int', (c, s, [a, b]) => Math.max(a, b), 'Größerer Wert'), m([F, F], F, (c, s, [a, b]) => Math.max(a, b), 'Größerer Wert')],
      round: [m([F], 'int', (c, s, [x]) => R.toInt(Math.floor(x + 0.5)), 'Runden (Ergebnis int)')],
      floor: [m([F], 'int', (c, s, [x]) => R.toInt(Math.floor(x)), 'Abrunden (Ergebnis int)')],
      ceil: [m([F], 'int', (c, s, [x]) => R.toInt(Math.ceil(x)), 'Aufrunden (Ergebnis int)')],
      sin: f1(Math.sin, 'Sinus (Bogenmaß)'), cos: f1(Math.cos, 'Kosinus (Bogenmaß)'), tan: f1(Math.tan, 'Tangens'),
      asin: f1(Math.asin), acos: f1(Math.acos), atan: f1(Math.atan),
      atan2: [m([F, F], F, (c, s, [y, x]) => fr(Math.atan2(y, x)), 'Winkel zum Punkt (x|y)')],
      radians: f1((d) => d * Math.PI / 180, 'Grad -> Bogenmaß'), degrees: f1((r) => r * 180 / Math.PI, 'Bogenmaß -> Grad'),
      exp: f1(Math.exp), log: f1(Math.log),

      // ---- Umwandlungen wie in Processing ----
      int: [
        m([F], 'int', (c, s, [x]) => R.toInt(x), 'In ganze Zahl umwandeln (schneidet ab)'),
        m(['double'], 'int', (c, s, [x]) => R.toInt(x)),
        m(['char'], 'int', (c, s, [x]) => x),
        m(['boolean'], 'int', (c, s, [b]) => (b ? 1 : 0)),
        m(['String'], 'int', (c, s, [t]) => { const v = parseInt(String(t).trim(), 10); return Number.isNaN(v) ? 0 : v | 0; }, 'Text in ganze Zahl umwandeln'),
      ],
      float: [m([F], F, (c, s, [x]) => x, 'In Kommazahl umwandeln'), m(['String'], F, (c, s, [t]) => { const v = parseFloat(t); return Number.isNaN(v) ? NaN : fr(v); }, 'Text in Kommazahl umwandeln')],
      char: [m(['int'], 'char', (c, s, [x]) => x & 0xFFFF, 'Zahl in Zeichen umwandeln')],
      boolean: [m(['int'], 'boolean', (c, s, [x]) => x !== 0), m(['String'], 'boolean', (c, s, [t]) => String(t).toLowerCase() === 'true')],
      str: [m(['Object'], 'String', function* (c, s, [v], call) { return yield* c.str(v, call.argTypes[0]); }, 'In Text umwandeln', { gen: true })],
      nf: [m([F, 'int', 'int'], 'String', (c, s, [v, l, r]) => { const t = Math.abs(v).toFixed(r).split('.'); return (v < 0 ? '-' : '') + t[0].padStart(l, '0') + (r ? '.' + t[1] : ''); }, 'Zahl formatieren: Stellen vor/nach dem Komma'), m(['int', 'int'], 'String', (c, s, [v, l]) => (v < 0 ? '-' : '') + String(Math.abs(v)).padStart(l, '0'))],
    },
  });

  // ---------------- PVector ----------------
  const vec = (c, x, y, z) => { const o = c.makeObject('PVector'); o.fields.x = fr(x); o.fields.y = fr(y); o.fields.z = fr(z || 0); return o; };
  const X = (v) => v.fields;
  const nn = (c, v) => { if (v === null) c.throw('NullPointerException', null); return v; };
  JL.Lib.def('PVector', {
    processing: true, pkg: 'processing.core', info: 'Vektor mit x, y (und z)',
    fields: { x: { type: F, final: false, info: 'x-Anteil' }, y: { type: F, final: false, info: 'y-Anteil' }, z: { type: F, final: false, info: 'z-Anteil' } },
    ctors: [{ params: [], fn: (c) => vec(c, 0, 0, 0) }, { params: [F, F], fn: (c, [x, y]) => vec(c, x, y, 0) }, { params: [F, F, F], fn: (c, [x, y, z]) => vec(c, x, y, z) }],
    methods: {
      set: [m([F, F], 'PVector', (c, v, [x, y]) => { X(v).x = fr(x); X(v).y = fr(y); return v; }, 'Werte setzen'), m(['PVector'], 'PVector', (c, v, [o]) => { Object.assign(X(v), X(nn(c, o))); return v; })],
      add: [m(['PVector'], 'PVector', (c, v, [o]) => { X(v).x = fr(X(v).x + X(nn(c, o)).x); X(v).y = fr(X(v).y + X(o).y); X(v).z = fr(X(v).z + X(o).z); return v; }, 'Vektor addieren (verändert diesen Vektor)'),
        m([F, F], 'PVector', (c, v, [x, y]) => { X(v).x = fr(X(v).x + x); X(v).y = fr(X(v).y + y); return v; }),
        m(['PVector', 'PVector'], 'PVector', (c, _, [a, b]) => vec(c, X(a).x + X(b).x, X(a).y + X(b).y, X(a).z + X(b).z), 'Summe als neuer Vektor', { static: true })],
      sub: [m(['PVector'], 'PVector', (c, v, [o]) => { X(v).x = fr(X(v).x - X(nn(c, o)).x); X(v).y = fr(X(v).y - X(o).y); X(v).z = fr(X(v).z - X(o).z); return v; }, 'Vektor abziehen'),
        m([F, F], 'PVector', (c, v, [x, y]) => { X(v).x = fr(X(v).x - x); X(v).y = fr(X(v).y - y); return v; }),
        m(['PVector', 'PVector'], 'PVector', (c, _, [a, b]) => vec(c, X(a).x - X(b).x, X(a).y - X(b).y, X(a).z - X(b).z), 'Differenz als neuer Vektor', { static: true })],
      mult: [m([F], 'PVector', (c, v, [k]) => { X(v).x = fr(X(v).x * k); X(v).y = fr(X(v).y * k); X(v).z = fr(X(v).z * k); return v; }, 'Mit Zahl multiplizieren')],
      div: [m([F], 'PVector', (c, v, [k]) => { X(v).x = fr(X(v).x / k); X(v).y = fr(X(v).y / k); X(v).z = fr(X(v).z / k); return v; }, 'Durch Zahl teilen')],
      mag: [m([], F, (c, v) => fr(Math.hypot(X(v).x, X(v).y, X(v).z)), 'Länge des Vektors')],
      magSq: [m([], F, (c, v) => fr(X(v).x ** 2 + X(v).y ** 2 + X(v).z ** 2))],
      normalize: [m([], 'PVector', (c, v) => { const l = Math.hypot(X(v).x, X(v).y, X(v).z); if (l) { X(v).x = fr(X(v).x / l); X(v).y = fr(X(v).y / l); X(v).z = fr(X(v).z / l); } return v; }, 'Auf Länge 1 bringen')],
      setMag: [m([F], 'PVector', (c, v, [len]) => { const l = Math.hypot(X(v).x, X(v).y, X(v).z) || 1; X(v).x = fr(X(v).x / l * len); X(v).y = fr(X(v).y / l * len); X(v).z = fr(X(v).z / l * len); return v; }, 'Länge festlegen')],
      limit: [m([F], 'PVector', (c, v, [mx]) => { const l = Math.hypot(X(v).x, X(v).y, X(v).z); if (l > mx) { X(v).x = fr(X(v).x / l * mx); X(v).y = fr(X(v).y / l * mx); X(v).z = fr(X(v).z / l * mx); } return v; }, 'Länge begrenzen')],
      heading: [m([], F, (c, v) => fr(Math.atan2(X(v).y, X(v).x)), 'Richtungswinkel')],
      rotate: [m([F], 'PVector', (c, v, [a]) => { const { x, y } = X(v); X(v).x = fr(x * Math.cos(a) - y * Math.sin(a)); X(v).y = fr(x * Math.sin(a) + y * Math.cos(a)); return v; }, 'Drehen')],
      copy: [m([], 'PVector', (c, v) => vec(c, X(v).x, X(v).y, X(v).z), 'Kopie erzeugen')],
      dist: [m(['PVector'], F, (c, v, [o]) => fr(Math.hypot(X(v).x - X(nn(c, o)).x, X(v).y - X(o).y, X(v).z - X(o).z)), 'Abstand zu anderem Vektor'), m(['PVector', 'PVector'], F, (c, _, [a, b]) => fr(Math.hypot(X(a).x - X(b).x, X(a).y - X(b).y, X(a).z - X(b).z)), '', { static: true })],
      dot: [m(['PVector'], F, (c, v, [o]) => fr(X(v).x * X(o).x + X(v).y * X(o).y + X(v).z * X(o).z), 'Skalarprodukt')],
      fromAngle: [m([F], 'PVector', (c, _, [a]) => vec(c, Math.cos(a), Math.sin(a), 0), 'Einheitsvektor in Richtung a', { static: true })],
      random2D: [m([], 'PVector', (c) => { const a = c.random() * Math.PI * 2; return vec(c, Math.cos(a), Math.sin(a), 0); }, 'Zufällige Richtung, Länge 1', { static: true })],
      toString: [m([], 'String', (c, v) => `[ ${R.formatFloat(X(v).x)}, ${R.formatFloat(X(v).y)}, ${R.formatFloat(X(v).z)} ]`)],
    },
  });
  // Konstruktoren von PVector liefern Objekte – PVector ist eine "normale" Klasse mit Feldern
  JL.Lib.classes.get('PVector').objectFields = true;
})(typeof window !== 'undefined' ? (window.JL = window.JL || {}) : (globalThis.JL = globalThis.JL || {}));
