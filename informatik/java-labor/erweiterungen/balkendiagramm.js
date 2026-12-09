/* ============================================================
 * Beispiel-Erweiterung: Balkendiagramm für Zahlen-Arrays
 * ------------------------------------------------------------
 * Zeigt, wie man eine eigene Visualisierung ergänzt.
 * Gut für Sortieralgorithmen: Man sieht, wie die Balken wandern.
 * Einschalten: „Mehr“ → Profi-Ansicht → „Bilder bei Variablen“.
 * ============================================================ */
(function (JL) {
  'use strict';
  const T = JL.Types;

  JL.Vis.register({
    id: 'balken',
    titel: 'Zahlen-Arrays als Balken',
    an: false,
    // vor der normalen Array-Darstellung prüfen
    passt: (wert) => wert instanceof JL.Runtime.JArray && T.isPrim(wert.elemType) && T.isNumeric(wert.elemType) && wert.elemType.name !== 'char' && wert.data.length <= 60,
    zeichne(ziel, info) {
      const daten = info.wert.data;
      const max = Math.max(1, ...daten.map(Math.abs));
      const gelesen = new Set(), geschrieben = new Set();
      for (const z of info.zugriffe) if (z.arr === info.wert) (z.w ? geschrieben : gelesen).add(z.i);
      const zeiger = {};
      for (const [name, wert] of Object.entries(info.indexVars)) (zeiger[wert] = zeiger[wert] || []).push(name);
      ziel.innerHTML = `<div class="balken">${daten.map((v, i) => `
        <div class="b${geschrieben.has(i) ? ' w' : gelesen.has(i) ? ' r' : ''}" title="[${i}] = ${v}">
          <span class="bal-v">${JL.Show.esc(JL.Runtime.formatPrim(v, info.wert.elemType))}</span>
          <span class="bal-b" style="height:${Math.max(2, Math.abs(v) / max * 100)}%"></span>
          <span class="bal-i">${i}</span>
          <span class="bal-p">${(zeiger[i] || []).join(', ')}</span>
        </div>`).join('')}</div>`;
    },
  });
  // Die Balken-Darstellung soll vor der normalen Array-Darstellung gewählt werden
  const l = JL.Vis.list;
  l.unshift(l.splice(l.findIndex((v) => v.id === 'balken'), 1)[0]);

  // Passende Stile direkt mitliefern
  const css = document.createElement('style');
  css.textContent = `
    .balken{display:flex;align-items:flex-end;gap:3px;height:170px;padding:0 0 34px;position:relative}
    .balken .b{flex:1;max-width:46px;height:100%;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;position:relative}
    .balken .bal-b{width:100%;background:light-dark(#1d1f1e,#d5dbd8);border-radius:4px 4px 0 0;transition:height .25s}
    .balken .b.r .bal-b{background:light-dark(#5b8def,#7aa7ff)}
    .balken .b.w .bal-b{background:#3fcf86}
    .balken .bal-v{font:12px "JetBrains Mono",monospace;margin-bottom:2px}
    .balken .bal-i{position:absolute;bottom:-18px;font-size:11px;color:var(--mut)}
    .balken .bal-p{position:absolute;bottom:-34px;font:700 11px "JetBrains Mono",monospace;color:var(--mint-ink);white-space:nowrap}`;
  document.head.appendChild(css);
})(window.JL);
