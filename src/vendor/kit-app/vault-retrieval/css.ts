// vendored from obsidian-kit@0.161.1, src/apps/vault-retrieval/css.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Die Styles der App; `styles.css` des Plugins ist eine Kopie dieser Konstante (reines Literal). */
export const VAULT_RETRIEVAL_CSS = `.okit-hit { display: flex; justify-content: space-between; padding: 4px 8px; cursor: pointer; border-radius: 4px; }
.okit-hit:hover { background: var(--background-modifier-hover); }
.okit-hit-score { color: var(--text-muted); font-variant-numeric: tabular-nums; }
.okit-hit-split { cursor: default; }
.okit-hit-split .okit-hit-title { cursor: pointer; }
.okit-hit:focus-visible, .okit-hit-title:focus-visible { outline: 2px solid var(--interactive-accent); outline-offset: -2px; }
.vault-rag-empty { color: var(--text-muted); padding: 8px; }
.vault-rag-search-input { width: 100%; margin-bottom: 8px; }
.vault-rag-search-state { color: var(--text-muted); padding: 4px 0; }
.vault-rag-chat-host { height: 100%; }
.vault-rag-chat-sources { display: flex; flex-wrap: wrap; gap: 4px; }
.vault-rag-chat-source { display: inline-flex; align-items: center; gap: 4px; height: auto; font-size: var(--font-ui-smaller); padding: 2px 8px; border-radius: 10px; box-shadow: none; background: var(--background-modifier-border); cursor: pointer; }
.vault-rag-chat-source-icon { display: inline-flex; }
.vault-rag-chat-source-icon svg { width: var(--icon-xs); height: var(--icon-xs); }
.vault-rag-cap { display: inline-flex; align-items: center; gap: 4px; margin-right: 10px; }
.vault-rag-cap-icon { display: inline-flex; }
.vault-rag-cap-icon svg { width: 14px; height: 14px; }
.vault-rag-cap.is-dim { opacity: 0.6; }
.vault-rag-info-value { color: var(--text-muted); font-size: 12px; }
/* Status-Icon: Form (check / x / loader) trägt die Bedeutung, Farbe nur sekundär — barrierefrei bei Farbsehschwäche (WCAG 1.4.1). */
.vault-rag-conn-dot { display: inline-flex; align-items: center; margin-right: 6px; vertical-align: middle; color: var(--text-muted); }
.vault-rag-conn-dot svg { width: 14px; height: 14px; }
.vault-rag-conn-dot.is-ok { color: var(--text-success); }
.vault-rag-conn-dot.is-error { color: var(--text-error); }
.vault-rag-conn-dot.is-checking { color: var(--text-muted); }
/* uebernommen aus obsidian-kit/src/obsidian/endpoint-list.ts (ENDPOINT_LIST_CSS, Kit 0.43.0), 2026-09-26
   Verhalten ist vendored (src/vendor/kit-obsidian/endpoint-list.ts), die Darstellung ist laut
   Kit-Vertrag eine KOPIE — Consumer haengen sie in ihre styles.css. Diese Kopie ist deshalb
   Absicht, kein Rueckstand; sie darf nur nicht auseinanderlaufen, und genau das bewacht
   tools/ui_adoption_check.py im Dach. Bei einem Re-Vendoring diesen Block neu aus der
   Konstante ziehen, nicht von Hand nachpflegen. */
/* Pro-Zeile-Status der Endpunkt-Fallback-Liste: Form trägt die Bedeutung, Farbe sekundär (WCAG 1.4.1). */
.okit-ep-status { display: inline-flex; align-items: center; margin-right: 8px; vertical-align: middle; color: var(--text-muted); }
.okit-ep-status svg { width: 14px; height: 14px; }
.okit-ep-status.is-ok { color: var(--text-success); }
.okit-ep-status.is-error { color: var(--text-error); }
/* Die Zeile „weiteren Endpunkt anlegen“ hat kein Status-Symbol: der leere Platz samt Abstand rückte ihr Feld um 16 px gegen die Zeilen darüber ein (gemessen 1.15.1). */
.okit-ep-row > .setting-item-control > .okit-ep-status:empty { display: none; }
.okit-ep-warn { display: inline-flex; align-items: center; margin-right: 8px; vertical-align: middle; color: var(--text-warning); }
.okit-ep-warn svg { width: 14px; height: 14px; }
/* Drittanbieter-Hinweis (Schlüssel gesetzt): sachlicher Hinweis, keine Fehler-Warnung — bewusst
   gedämpfter als .okit-ep-warn, Bedeutung trägt das Dreieck + der Tooltip, nicht die Farbe. */
.okit-ep-thirdparty { display: inline-flex; align-items: center; margin-right: 8px; vertical-align: middle; color: var(--text-muted); }
.okit-ep-thirdparty svg { width: 14px; height: 14px; }
.okit-ep-secret { color: var(--text-muted); font-size: var(--font-ui-small); margin-right: 8px; }
/* Vorlagen und Verbindungstest stehen in einer Reihe: im schmalen Fenster bricht sie um, statt rechts aus der Karte zu ragen (560 px, 1.15.1). */
.okit-ep-presets > .setting-item-control { flex-wrap: wrap; }
/* Der Zusatzcontainer sitzt im Control der Zeile und erbte dessen text-align: end; die Namen der Zusatzzeilen standen im schmalen Fenster rechtsbündig, versetzt zum Schalter (gemessen in llm-endpoint-manager f0d4a69, Fenster 610 px). */
.okit-ep-extra { flex: 0 0 100%; order: 2; display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-top: 4px; text-align: start; }
/* Rolle der Zeile als Text unter den Feldern: „aktiv" / „erreichbar, aber Platz N" / … .
   Erreichbarkeit trägt das Icon (Form), die Rolle dieser Text — keins von beiden über Farbe
   allein (WCAG 1.4.1). Die frühere Auszeichnung saß auf dem Icon-Container und war wirkungslos:
   font-weight greift auf einem SVG nicht.
   flex-basis: 100% erzwingt den Umbruch im ohnehin umbrechenden .setting-item-control.
   stateEl wird VOR warnIcon/thirdPartyIcon angelegt (Erst-Render-Reihenfolge in
   buildEndpointList) — ohne order würden die beiden Icons hinter die volle-Breite-Zeile
   rutschen statt in der Feldreihe zu bleiben. order:1 hält die Rolle visuell zuletzt,
   unabhängig davon, was später noch an controlEl angehängt wird. */
.okit-ep-row > .setting-item-control .okit-ep-state {
  flex: 0 0 100%;
  order: 1;
  font-size: var(--font-ui-smaller);
  color: var(--text-muted);
  margin-top: 2px;
}
/* Kontextlänge des Zeilen-Modells: eigene Zeile unter der Rolle, nur wenn der Server die Zahl nennt. */
.okit-ep-row > .setting-item-control .okit-ep-context {
  flex: 0 0 100%;
  order: 2;
  font-size: var(--font-ui-smaller);
  color: var(--text-muted);
}
.okit-ep-row > .setting-item-control .okit-ep-state.is-active {
  color: var(--text-normal);
  font-weight: var(--font-bold);
}
/* Speicher-/Lösch-Fenster: die gerenderten Zeilen-Indizes sind stale, bis der Re-Render kommt —
   Eingaben und Icon-Buttons (divs, kein disabled) sind solange gesperrt. */
.okit-ep-busy { pointer-events: none; opacity: 0.6; }
/* Endpunkt-Zeile: drei Felder (Adresse · Schlüssel · Modell) brauchen die volle Breite.
   Die Beschriftung steht als eigene Zeile darüber, deshalb ist der Info-Block hier leer und
   darf keinen Platz beanspruchen — sonst quetscht er die Felder (gemeldet 2026-08-04).
   Kindselektor (>), kein Nachkomme: der extraRow-Host sitzt in controlEl, und ein Setting
   darin verlor sonst seine Beschriftung (gemessen 2026-09-25, llm-endpoint-manager). */
.okit-ep-row > .setting-item-info {
  display: none;
}
.okit-ep-row > .setting-item-control {
  flex-wrap: wrap;
  justify-content: flex-start;
  gap: var(--size-4-2);
  width: 100%;
}
.okit-ep-row > .setting-item-control input[type="text"],
.okit-ep-row > .setting-item-control input[type="password"] {
  flex: 1 1 12em;
  min-width: 8em;
}
.okit-ep-row > .setting-item-control input[type="password"] {
  flex-basis: 13em;
  min-width: 13em;
}
/* Modell-Platz, Aktionsknöpfe (nach oben, Papierkorb) und Hinweis-Icons sitzen in einem Block
   (okit-ep-tail, darin okit-ep-actions): die Felder dürfen umbrechen, der Block bleibt zusammen
   und steht beim Umbruch rechtsbündig in Zeile zwei, auch wenn nur der Papierkorb da ist.
   Adresse und Modell-ID sind die Hauptinformation der Zeile: eine abgeschnittene Adresse oder ID
   liest sich wie ein anderer Port oder ein anderes Modell. Deshalb behält die Adresse 12em und
   der Modell-Platz mindestens 12em (Basis 14em, reicht für eine typische ID wie
   qwen/qwen3.8-27b); das Schlüsselfeld bekommt mindestens 13em (rund 170 px bei 13 px Schrift): der
   deutsche Platzhalter „API-Schlüssel (optional)" passt in 10em nicht, der englische lief bei 5em bis
   6em abgeschnitten aus dem Feld; wird die Zeile zu schmal, bricht eher das Feld um, als dass es zuschneidet. Eine längere ID endet mit einer Ellipse, die Auswahlliste zeigt sie voll. */
.okit-ep-row > .setting-item-control > .okit-ep-tail {
  display: flex;
  align-items: center;
  gap: var(--size-4-2);
  flex: 1 1 auto;
  min-width: 0;
  justify-content: flex-end;
}
.okit-ep-row > .setting-item-control > .okit-ep-tail > .okit-ep-actions {
  display: flex;
  align-items: center;
  gap: var(--size-4-1);
  flex: 0 0 auto;
}
.okit-ep-row > .setting-item-control > .okit-ep-tail > .okit-ep-actions > .clickable-icon,
.okit-ep-row > .setting-item-control > .okit-ep-tail > .okit-ep-actions > .okit-ep-warn,
.okit-ep-row > .setting-item-control > .okit-ep-tail > .okit-ep-actions > .okit-ep-thirdparty {
  flex: 0 0 auto;
  margin-right: 0;
}
/* Reservierter Platz für das Modell-Dropdown (Auffüllen der Zeile erst nach dem geladenen
   Promise, siehe buildEndpointList). Selbst ein Flex-Container, damit Dropdown/Freitext + der
   „Modelle abrufen"-Knopf innerhalb genauso mitwachsen wie URL/Schlüssel daneben. */
.okit-ep-row > .setting-item-control .okit-model-slot {
  display: flex;
  align-items: center;
  gap: var(--size-4-1);
  flex: 1 1 14em;
  min-width: 12em;
}
.okit-ep-row > .setting-item-control .okit-model-slot select,
.okit-ep-row > .setting-item-control .okit-model-slot input[type="text"] {
  flex: 1 1 auto;
  min-width: 0;
  text-overflow: ellipsis;
}
.vault-rag-sa-conn-refresh { margin-left: 6px; display: inline-flex; align-items: center; }
.vault-rag-sa-conn-refresh svg { width: 14px; height: 14px; }
.vault-rag-chat-context { border-top: 1px solid var(--background-modifier-border); padding-top: 6px; flex: 0 0 auto; max-height: 30vh; overflow-y: auto; }
.vault-rag-ctx-head { display: flex; flex-wrap: nowrap; align-items: center; gap: 4px; font-size: 11px; color: var(--text-muted); }
.vault-rag-ctx-count { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* Schalter der eingeklappten Liste: ein Textknopf ohne Rahmen, Pfeil davor; auf Mobil 44 px hoch wie die Symbolknöpfe. */
.vault-rag-ctx-toggle { display: inline-flex; align-items: center; gap: 2px; background: none; box-shadow: none; padding: 0 var(--size-4-1); color: var(--text-muted); font-size: inherit; cursor: pointer; }
.is-mobile .vault-rag-ctx-toggle { min-height: calc(var(--size-4-10) + var(--size-4-1)); }
.vault-rag-ctx-toggle-icon { display: inline-flex; }
.vault-rag-ctx-toggle-icon svg { width: var(--icon-xs); height: var(--icon-xs); }
.vault-rag-ctx-list.is-collapsed { display: none; }
.vault-rag-ctx-k, .vault-rag-ctx-add { display: flex; flex: 0 0 auto; align-items: center; gap: 2px; }
.vault-rag-ctx-kval { white-space: nowrap; }
/* Tippfläche auf Mobil: 44 × 44 px, das Symbol bleibt klein (ohne diese Regel zeichnet Obsidian die Knöpfe 30 × 26). */
.is-mobile .vault-rag-ctx-head button.clickable-icon { min-width: calc(var(--size-4-10) + var(--size-4-1)); min-height: calc(var(--size-4-10) + var(--size-4-1)); }
.vault-rag-ctx-list { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 4px; }
/* Auf Mobil spart der Kontext Höhe, wo der Chat sie braucht (bei 390 × 508 trägt jeder Pixel Antwort): kleinerer Abstand unter der Trennlinie. */
.is-mobile .vault-rag-chat-context { padding-top: 2px; }
.vault-rag-ctx-chip { font-size: 11px; padding: 2px 6px; border-radius: 10px; cursor: pointer; background: var(--background-modifier-border); }
.vault-rag-ctx-chip.is-pinned { background: var(--interactive-accent); color: var(--text-on-accent); }
/* ── Smart Apply Cockpit ─────────────────────────────────────────────────── */
.vault-rag-sa-root { display: flex; flex-direction: column; padding: 8px; gap: 8px; height: 100%; overflow: hidden; }
.vault-rag-sa-body { flex: 1 1 auto; overflow-y: auto; min-height: 0; display: flex; flex-direction: column; gap: 8px; }
.vault-rag-sa-header { display: flex; flex-direction: column; gap: 6px; padding-bottom: 8px; border-bottom: 1px solid var(--background-modifier-border); margin-bottom: 8px; }
.vault-rag-sa-header-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.vault-rag-sa-template { flex: 1; min-width: 0; font-size: 12px; }
.vault-rag-sa-conn { font-size: 11px; color: var(--text-muted); cursor: pointer; display: flex; align-items: center; width: 100%; }
.vault-rag-sa-conn-label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* Modus-Segmented-Control (Task 10) — Form (Text) trägt die Bedeutung, nicht nur Farbe (WCAG 1.4.1) */
.vault-rag-sa-mode { display: flex; gap: 4px; }
.vault-rag-sa-mode-btn { flex: 1; font-size: 11px; padding: 4px 6px; border-radius: 4px; background: var(--background-secondary); border: 1px solid var(--background-modifier-border); color: var(--text-muted); cursor: pointer; }
.vault-rag-sa-mode-btn:hover { color: var(--text-normal); background: var(--background-modifier-hover); }
.vault-rag-sa-mode-btn.is-active { color: var(--text-on-accent); background: var(--interactive-accent); border-color: var(--interactive-accent); font-weight: 600; }
.vault-rag-sa-mode-btn.is-disabled { opacity: 0.5; cursor: not-allowed; pointer-events: none; }
/* Anwenden/Stop: dieselbe Sperr-Grammatik wie die Modus-Knoepfe. Ohne diese Regel traegt der
 * Knopf nur die Klasse — und Obsidians Theme rendert '.is-disabled' auf <button> nicht
 * (gemessen 2026-09-11, Gegenprobe-Task): gesperrt sah exakt aus wie aktiv. Form + Cursor,
 * nicht nur Farbe (Rot-Gruen-Schwaeche). */
.vault-rag-sa-run.is-disabled, .vault-rag-sa-stop.is-disabled { opacity: 0.5; cursor: not-allowed; pointer-events: none; }
/* Audit-Trail-Toggle (Task 10) */
.vault-rag-sa-audit { display: flex; align-items: center; gap: 6px; font-size: 11px; color: var(--text-muted); }
.vault-rag-sa-audit-check { cursor: pointer; }
.vault-rag-sa-audit-label { cursor: default; }
.vault-rag-sa-audit-desc { font-size: var(--font-smallest); color: var(--text-muted); }
.vault-rag-sa-idle { color: var(--text-muted); }
.vault-rag-sa-template-hint { color: var(--text-muted); font-size: 12px; font-style: italic; margin-top: 4px; }
.vault-rag-sa-elapsed { font-size: 11px; color: var(--text-accent); }
/* Laufende Karte: Streaming-Antwortbereich aus dem Kit (s. .okit-stream weiter oben).
   Eigene Deckelhoehe, sonst waechst der Roh-Stream waehrend eines langen Laufs unbegrenzt —
   dieselbe Kappung wie vorher (Gedanken 12em per Kit-Default, Roh-Stream 160px). */
.vault-rag-sa-running-stream .okit-stream-body { max-height: 220px; }
.vault-rag-sa-running-stream .okit-stream-tail { color: var(--text-faint); font-size: var(--font-ui-smaller); }
/* Smart Apply v2 — Diff-Gate (semantische 3-Ebenen-Ansicht) */
.vault-rag-sa-diff { display: flex; flex-direction: column; gap: 12px; font-size: var(--font-ui-small); }
.vault-rag-sa-section-title { font-size: var(--font-ui-smaller); text-transform: uppercase; letter-spacing: .04em; color: var(--text-muted); margin-bottom: 4px; }

/* Scan-Kopf */
.vault-rag-sa-guard { display: flex; flex-direction: column; gap: 2px; padding: 8px; border-radius: 6px; background: var(--background-secondary); border-left: 3px solid var(--background-modifier-border); }
.vault-rag-sa-guard.is-ok { border-left-color: var(--text-success); }
.vault-rag-sa-guard.is-error { border-left-color: var(--text-error); }
.vault-rag-sa-scan-status { display: flex; align-items: center; gap: 6px; font-weight: 600; }
.vault-rag-sa-guard.is-ok .vault-rag-sa-scan-status { color: var(--text-success); }
.vault-rag-sa-guard.is-error .vault-rag-sa-scan-status { color: var(--text-error); }
.vault-rag-sa-scan-tpl, .vault-rag-sa-scan-stats { color: var(--text-muted); font-size: var(--font-ui-smaller); }
.vault-rag-sa-guard-list { margin-top: 4px; }
.vault-rag-sa-guard-fail { color: var(--text-error); font-size: var(--font-ui-smaller); }

/* Frontmatter */
.vault-rag-sa-fm-set { display: flex; flex-direction: column; gap: 3px; }
.vault-rag-sa-fm-head { display: flex; align-items: center; gap: 6px; font-size: var(--font-ui-smaller); margin-bottom: 1px; }
.vault-rag-sa-fm-head span { color: var(--text-muted); }
.vault-rag-sa-fm-row { display: flex; align-items: center; gap: 6px; }
.vault-rag-sa-fm-icon { display: inline-flex; color: var(--text-muted); }
.vault-rag-sa-fm-row.is-neu .vault-rag-sa-fm-icon { color: var(--text-success); }
.vault-rag-sa-fm-row.is-entfernt .vault-rag-sa-fm-icon { color: var(--text-error); }
.vault-rag-sa-fm-key { font-weight: 600; min-width: 96px; }
.vault-rag-sa-fm-orig { color: var(--text-muted); flex: 1; }
.vault-rag-sa-fm-prop { color: var(--text-normal); flex: 1; }
.vault-rag-sa-fm-muted { margin-top: 4px; color: var(--text-muted); }
.vault-rag-sa-fm-muted-sum { cursor: pointer; font-size: var(--font-ui-smaller); }
.vault-rag-sa-fm-muted .vault-rag-sa-fm-row { opacity: .75; }

/* Konfidenz-Badges (Task 10) — Symbol+Text trägt die Bedeutung, Farbe ist sekundär (WCAG 1.4.1) */
.vault-rag-sa-conf { font-size: var(--font-ui-smaller); white-space: nowrap; padding: 0 4px; border-radius: 3px; }
.vault-rag-sa-conf.is-hoch { color: var(--text-success); }
.vault-rag-sa-conf.is-mittel { color: var(--text-warning); }
.vault-rag-sa-conf.is-niedrig { color: var(--text-muted); }
.vault-rag-sa-conf-check { cursor: pointer; }

/* Body-Reflow */
.vault-rag-sa-reflow-row { padding: 4px 0; border-bottom: 1px solid var(--background-modifier-border); }
.vault-rag-sa-reflow-row.is-empty { opacity: .55; }
.vault-rag-sa-reflow-head { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; }
.vault-rag-sa-reflow-heading { font-weight: 600; }
.vault-rag-sa-reflow-count { color: var(--text-muted); font-size: var(--font-ui-smaller); white-space: nowrap; }
.vault-rag-sa-reflow-prov { color: var(--text-muted); font-size: var(--font-ui-smaller); margin-top: 2px; padding-left: 8px; border-left: 2px solid var(--background-modifier-border); }
.vault-rag-sa-leftover { display: flex; align-items: center; gap: 6px; margin-top: 6px; font-weight: 600; }
.vault-rag-sa-leftover.is-ok { color: var(--text-success); }
.vault-rag-sa-leftover.is-warn { color: var(--text-warning); }
.vault-rag-sa-leftover-list { margin-top: 2px; }
.vault-rag-sa-leftover-item { color: var(--text-warning); font-size: var(--font-ui-smaller); padding-left: 8px; }

/* Ergänzungen (additiv-Modus, Task 10) — eigene Zeile unter ihrer Ziel-Heading */
.vault-rag-sa-add { display: flex; align-items: center; gap: 6px; margin-top: 4px; padding-left: 8px; border-left: 2px solid var(--text-accent); font-size: var(--font-ui-smaller); }
.vault-rag-sa-add-marker { color: var(--text-accent); font-weight: 600; white-space: nowrap; }
.vault-rag-sa-add-text { flex: 1; min-width: 0; color: var(--text-normal); }

/* Rohtext on-demand */
.vault-rag-sa-raw-sum { cursor: pointer; color: var(--text-muted); font-size: var(--font-ui-smaller); }
.vault-rag-sa-surfaces { display: flex; gap: 8px; margin-top: 6px; }
.vault-rag-sa-surface { flex: 1; min-width: 0; }
.vault-rag-sa-surface-title { font-size: var(--font-ui-smaller); color: var(--text-muted); margin-bottom: 2px; }
.vault-rag-sa-orig, .vault-rag-sa-prop { font-size: var(--font-ui-smaller); white-space: pre-wrap; background: var(--background-secondary); border-radius: 4px; padding: 6px; margin: 0; max-height: 320px; overflow-y: auto; }
.vault-rag-sa-actions { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 6px; }
.vault-rag-sa-applied { color: var(--text-success); display: flex; align-items: center; gap: 4px; }
.vault-rag-sa-stale { color: var(--text-muted); }
.vault-rag-sa-error { color: var(--text-error); }
/* Smart Apply v2 — Relevanz-Rangliste */
.vault-rag-sa-ranklist { display: flex; flex-direction: column; gap: 4px; margin: 6px 0; }
.vault-rag-sa-rank-row { display: flex; align-items: center; gap: 8px; padding: 4px 6px; border-radius: 6px; cursor: pointer; }
.vault-rag-sa-rank-row:hover { background: var(--background-modifier-hover); }
.vault-rag-sa-rank-row.is-selected { background: var(--background-modifier-active-hover); }
.vault-rag-sa-rank-radio { color: var(--text-accent); }
.vault-rag-sa-rank-name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.vault-rag-sa-rank-bar { flex: 0 0 80px; height: 6px; border-radius: 3px; background: var(--background-modifier-border); position: relative; overflow: hidden; }
.vault-rag-sa-rank-bar::after { content: ""; position: absolute; inset: 0 auto 0 0; width: var(--vault-rag-sa-rank-pct, 0%); background: var(--text-accent); }
.vault-rag-sa-rank-pct { flex: 0 0 auto; font-size: var(--font-smallest); color: var(--text-muted); min-width: 3.5em; text-align: right; }
.vault-rag-sa-rank-note, .vault-rag-sa-rank-empty { font-size: var(--font-smallest); color: var(--text-muted); padding: 2px 6px; }
.vault-rag-sa-rank-more { font-size: var(--font-smallest); color: var(--text-accent); cursor: pointer; padding: 2px 6px; }

/* ── Hub-Tab-Leiste — uebernommen aus obsidian-kit@0.27.0 (HUB_CSS, src/obsidian/hub.ts).
   Das Kit injiziert kein CSS; diese Kopie ist die Consumer-Haelfte des Moduls. */
/* Hub-Tab-Leiste (obsidian-kit: buildHubInto). Die vier nummerierten Zutaten gehören
   zusammen — jede einzeln ist wirkungslos, s. Modulkopf von src/obsidian/hub.ts. */
.okit-hub-root { display: flex; flex-direction: column; height: 100%; overflow: hidden; }
.okit-hub-tabs {
  display: flex;
  flex-wrap: wrap;                 /* (1) erlaubt die zweite Zeile */
  gap: var(--size-2-1);
  flex: 0 0 auto;
  border-bottom: 1px solid var(--background-modifier-border);
}
/* box-shadow: none nimmt dem nativen <button> nur seinen Ruhe-Schatten. Obsidians
   Fokusring bleibt: button:focus-visible { box-shadow: 0 0 0 3px … } hat mit (0,1,1) die
   höhere Spezifität als .okit-hub-tab (0,1,0) — geprüft in Obsidians app.css. */
.okit-hub-tab {
  display: flex;
  flex: 1 1 auto;                  /* (2) Basis = Inhaltsbreite, sonst bricht nichts um */
  min-width: 0;                    /* (3) hebt min-width:auto auf, sonst sprengt ein langes Label die Zeile */
  align-items: center;
  justify-content: center;
  gap: var(--size-4-1);
  padding: var(--size-2-3) var(--size-4-2);
  background: transparent;
  border: none;
  border-bottom: 2px solid transparent;
  border-radius: 0;
  box-shadow: none;
  color: var(--text-muted);
  cursor: pointer;
}
.okit-hub-tab-label {              /* (4) ohne eigenes Label-Element kann nichts ellipsieren */
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.okit-hub-tab-icon { display: inline-flex; flex: 0 0 auto; }
/* Option iconOnlyBelow (seit Welle 40): unter der Breite zeigt jeder Tab nur das Icon; das Label-Element ist weg, der Name steht im aria-label am Tab. */
.okit-hub-tabs.is-icon-only .okit-hub-tab-label { display: none; }
.okit-hub-tabs.is-icon-only .okit-hub-tab { min-width: calc(var(--size-4-10) + var(--size-4-1)); padding-inline: var(--size-4-2); }   /* 44 px Tippfläche */
.okit-hub-tab:hover { color: var(--text-normal); background: var(--background-modifier-hover); }
.okit-hub-tab.is-active { color: var(--text-normal); border-bottom-color: var(--interactive-accent); }
/* Menü-Modus (Option overflow "menu", seit 0.107.0): die Leiste bleibt einzeilig, was nicht passt, liegt hinter dem Knopf.
   Die Tabs behalten Flex-Basis auto und dürfen nur schrumpfen, wenn ein einzelner Tab breiter ist als die Zeile (dann kürzt das Label-Span). is-measuring
   zwingt die natürliche Breite, mit der das Skript misst; is-overflow nimmt einen Tab aus der Zeile, er bleibt über das Menü erreichbar. */
.okit-hub-bar {
  display: flex;
  align-items: stretch;
  flex: 0 0 auto;
  border-bottom: 1px solid var(--background-modifier-border);
}
.okit-hub-bar > .okit-hub-tabs {
  flex: 1 1 auto;
  min-width: 0;
  flex-wrap: nowrap;
  gap: 0;
  border-bottom: none;
}
.okit-hub-bar > .okit-hub-tabs.is-measuring .okit-hub-tab { flex: 0 0 auto; }
.okit-hub-tab.is-overflow { display: none; }
button.okit-hub-more {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  min-width: calc(var(--size-4-10) + var(--size-4-1));
  padding: var(--size-2-3) var(--size-4-2);
  background: transparent;
  border: none;
  border-bottom: 2px solid transparent;
  border-radius: 0;
  box-shadow: none;
  color: var(--text-muted);
  cursor: pointer;
}
button.okit-hub-more:hover { color: var(--text-normal); background: var(--background-modifier-hover); }
button.okit-hub-more.is-hidden { display: none; }
.okit-hub-content { flex: 1 1 auto; min-height: 0; position: relative; overflow: hidden; }
.okit-hub-panel { height: 100%; overflow: auto; }
.okit-hub-panel.is-hidden { display: none; }

/* ── Streaming-Antwortbereich — uebernommen aus obsidian-kit@0.92.0 (STREAM_AREA_CSS,
   src/obsidian/stream-area.ts). Das Kit injiziert kein CSS; diese Kopie ist die
   Consumer-Haelfte des Moduls (buildStreamArea in smart_apply_view.ts und
   reformat_preview_modal.ts). */
.okit-stream { display: flex; flex-direction: column; min-height: 0; gap: var(--size-4-2); }
.okit-stream-body {
  flex: 1 1 auto; min-height: 0; overflow-y: auto;
  font-size: var(--font-ui-small); line-height: var(--line-height-normal);
}
/* Rollt der Wirt selbst, ist der Body KEIN eigener Scroll-Container — sonst entstuende
   ein zweiter Rollbereich im ersten. Wird per Wurzelklasse geschaltet, nicht vom Consumer. */
.okit-stream--host-scroll .okit-stream-body { flex: 0 0 auto; min-height: auto; overflow-y: visible; }
.okit-stream-block > :first-child { margin-top: 0; }
.okit-stream-block > :last-child { margin-bottom: 0; }
/* Abstand zwischen zwei Absatzblöcken (Aufgabe aus kuro-gamification, Welle 26: ohne ihn klebten die Absätze einer Antwort aneinander, weil jedem Block der erste und letzte Rand genommen wird). */
.okit-stream-block + .okit-stream-block { margin-top: var(--size-4-3); }
/* Ein gekappter Link (der Wächter hat das href entfernt, Klasse und Pfeil-Icon blieben) sieht nicht mehr nach Link aus: Textfarbe, kein Unterstrich, kein Zeiger, kein Icon. Beide Selektoren
   tragen :not([href]), ein Link mit href ändert sich nicht (gemessen in Welle 28, Pilot link-schutz P13: berechnete Werte mit und ohne die Regel, ohne !important). */
.okit-stream-body a:not([href]) { color: inherit; text-decoration: none; cursor: inherit; }
.okit-stream-body a.external-link:not([href]) { background-image: none; padding-right: 0; }
/* overflow-wrap: eine lange Zeile ohne Leerzeichen (JSON im Antwort-Tail) lief rechts aus dem Panel (3d-codeblocks, Welle 23). */
.okit-stream-tail { white-space: pre-wrap; overflow-wrap: anywhere; color: var(--text-muted); }
.okit-stream-status {
  flex: 0 0 auto;
  display: flex; align-items: center; gap: var(--size-4-1);
  font-size: var(--font-ui-smaller); color: var(--text-muted);
}
.okit-stream-reasoning {
  flex: 0 0 auto;
  font-size: var(--font-ui-smaller); color: var(--text-muted);
}
.okit-stream-reasoning > summary { cursor: var(--cursor); color: var(--text-faint); }
/* Der Kopier-Knopf sitzt IN der Zusammenfassung, bleibt inline und nimmt der Zeile keine Höhe. Sein Aussehen steht in COPY_BUTTON_CSS (Baustein createCopyButton), die der Konsument einmal selbst kopiert. */
.okit-stream-reasoning-copy { display: inline-flex; vertical-align: middle; margin-inline-start: var(--size-4-2); }
.okit-stream-reasoning > pre {
  max-height: 12em; overflow-y: auto; white-space: pre-wrap;
  background: var(--background-secondary); padding: var(--size-4-2);
}
/* Ein leerer Slot bleibt Flex-Item und kostet einen gap — spürbar bei einem Wirt, der die
   Statuszeile nicht nutzt (Befund aus der ersten Adoption, 2026-09-11). */
.okit-stream-status:empty, .okit-stream-reasoning-slot:empty { display: none; }

/* uebernommen aus src/vendor/kit-obsidian/copy-button.ts (COPY_BUTTON_CSS), obsidian-kit 0.92.0 */
.okit-copy-button { color: var(--text-faint); height: auto; padding: var(--size-2-1) var(--size-2-2); }
.okit-copy-button.is-copied { color: var(--text-success); }
.okit-copy-button .svg-icon { width: var(--icon-xs); height: var(--icon-xs); }
.is-mobile .okit-copy-button { position: relative; }
.is-mobile .okit-copy-button::after { content: ""; position: absolute; top: 50%; left: 50%; width: calc(var(--size-4-10) + var(--size-4-1)); height: calc(var(--size-4-10) + var(--size-4-1)); transform: translate(-50%, -50%); }

.vault-rag-mcp-snippet {
  white-space: pre-wrap;
  word-break: break-all;
  font-family: var(--font-monospace);
  font-size: var(--font-ui-smaller);
  background: var(--background-secondary);
  border-radius: var(--radius-s);
  padding: var(--size-4-2);
  margin: var(--size-4-1) 0 var(--size-4-3);
  user-select: text;
}

/* obsidian-kit: collapsible sections */
.okit-collapsible-header {
  display: flex; align-items: center; gap: var(--size-4-2);
  cursor: pointer; padding: var(--size-4-2) 0;
  font-weight: var(--font-semibold); color: var(--text-normal);
  border-bottom: 1px solid var(--background-modifier-border);
}
.okit-collapsible-header:hover { color: var(--text-accent); }
.okit-collapsible-header:focus-visible {
  outline: 2px solid var(--interactive-accent);
  outline-offset: 2px;
  border-radius: var(--radius-s);
}
.okit-collapsible-chevron { display: inline-flex; color: var(--text-muted); }
.okit-collapsible-body { padding-top: var(--size-4-2); }
.okit-collapsible-body.is-collapsed { display: none; }

/* Ein Rollbereich statt drei: vorher trugen Modal, Original-Feld UND Ergebnis-Feld je
   ein eigenes 'overflow: auto' — zwei Teilfenster in einem Hauptfenster. Das Modal ist
   jetzt die einzige Ebene (Quicktask d, Johannes 2026-09-15); der Streaming-Bereich
   des Ergebnisses ('buildStreamArea' mit 'scrollEl: contentEl') schaltet seinen eigenen
   Scroll ueber '.okit-stream--host-scroll' ab, s. '.vault-rag-reformat-stream' unten. */
.vault-rag-reformat-modal { max-height: 80vh; overflow-y: auto; }
.vault-rag-reformat-original,
.vault-rag-reformat-result {
  white-space: pre-wrap;
  background: var(--background-secondary);
  padding: var(--size-4-2);
  border-radius: var(--radius-s);
  user-select: text;
}
.vault-rag-reformat-label {
  font-weight: var(--font-semibold);
  margin-bottom: var(--size-2-1);
}
/* Abschneide-Hinweis (Statuszeile des Kit-Streaming-Bereichs). Leer, solange es nichts zu
   melden gibt — :empty haelt dann auch den Abstand aus dem Layout. */
.vault-rag-reformat-stream .okit-stream-status {
  margin-top: var(--size-2-2);
  color: var(--text-warning);
  font-size: var(--font-ui-smaller);
}
.vault-rag-reformat-stream .okit-stream-status:empty { display: none; }

.vault-rag-reformat-panel {
  padding: var(--size-4-2);
}
.vault-rag-reformat-status {
  margin-bottom: var(--size-4-3);
  padding: var(--size-4-2);
  background: var(--background-secondary);
  border-radius: var(--radius-s);
}
.vault-rag-reformat-sel {
  font-style: italic;
  overflow-wrap: anywhere;
}
.vault-rag-reformat-meta,
.vault-rag-reformat-blocked {
  color: var(--text-muted);
  font-size: var(--font-ui-smaller);
}
.vault-rag-reformat-group-title {
  margin: var(--size-4-3) 0 var(--size-2-2);
  color: var(--text-muted);
  font-size: var(--font-ui-smaller);
  text-transform: uppercase;
}
.vault-rag-reformat-btn {
  display: block;
  width: 100%;
  margin-bottom: var(--size-2-2);
  text-align: left;
}
.vault-rag-reformat-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.vault-rag-reformat-panel-instruction {
  width: 100%;
  margin-bottom: var(--size-2-2);
}



/* ── Integrator-Tab (Spec 2026-09-07 §7) ──
 * Karte: uebernommen aus vault-crews/styles.css (.vault-crews-summary), 2026-09-07
 * Lade-Indikator: uebernommen aus mailstone/styles.css (mailstone-spin), 2026-09-07 */
.vault-rag-int-head { display: flex; align-items: center; gap: var(--size-4-2); flex-wrap: wrap; padding: var(--size-4-1) 0; }
.vault-rag-int-count { flex: 1; font-size: var(--font-ui-small); color: var(--text-muted); }
.vault-rag-int-status.is-checking { color: var(--text-muted); display: inline-flex; }
.vault-rag-int-status.is-checking svg { animation: vault-rag-spin 1s linear infinite; }
@keyframes vault-rag-spin { to { transform: rotate(360deg); } }
.vault-rag-int-card { background: var(--background-secondary); border: 1px solid var(--background-modifier-border); border-radius: var(--radius-m); padding: var(--size-4-2); margin-bottom: var(--size-4-2); }
.vault-rag-int-card-title { margin: 0 0 var(--size-2-1); font-size: var(--font-ui-medium); cursor: pointer; }
.vault-rag-int-card-meta { font-size: var(--font-ui-smaller); color: var(--text-muted); margin-bottom: var(--size-4-1); }
.vault-rag-int-stale { display: flex; align-items: center; gap: var(--size-4-1); font-size: var(--font-ui-small); color: var(--text-warning); margin-bottom: var(--size-4-1); }
.vault-rag-int-row-actions { display: inline-flex; gap: var(--size-2-1); margin-left: var(--size-4-1); }
.vault-rag-int-row-actions button { font-size: var(--font-ui-smaller); padding: 0 var(--size-4-1); height: auto; }
.vault-rag-int-card-actions { display: flex; gap: var(--size-4-1); margin-top: var(--size-4-1); }

/* ── Abschnitt „Anfrage“ (Kit 'request-section', REQUEST_SECTION_CSS @0.43.0, verbatim) ──
   Das Kit injiziert bewusst kein CSS selbst; der Consumer uebernimmt es. */
.okit-request-warning { color: var(--text-warning); margin: var(--size-4-2) 0; }
.okit-request-note { color: var(--text-muted); font-size: var(--font-ui-small); }
.okit-request-own { border-color: var(--interactive-accent); }
.okit-request-last { font-size: var(--font-ui-smaller); background: var(--background-secondary); padding: var(--size-4-2); border-radius: var(--radius-s); white-space: pre-wrap; }
.okit-request-status { display: flex; gap: var(--size-4-2); align-items: center; margin-top: var(--size-4-2); }
.okit-request-status.is-ok { color: var(--text-success); }
.okit-request-status.is-warning { color: var(--text-warning); }
.okit-request-status.is-error { color: var(--text-error); }
.okit-request-deviation-action { margin-inline-start: var(--size-4-2); }
.okit-request-deviation { color: var(--text-muted); font-size: var(--font-ui-small); padding-left: var(--size-4-6); }

/* uebernommen aus obsidian-kit/src/obsidian/status-indicator.ts (STATUS_INDICATOR_CSS), obsidian-kit 0.77.0 */
.okit-status { display: flex; gap: var(--size-2-2); align-items: center; font-size: var(--font-ui-small); color: var(--text-muted); }
.okit-status-icon { display: inline-flex; align-items: center; }
.okit-status-icon svg { width: 14px; height: 14px; }
.okit-status.is-ok .okit-status-icon { color: var(--text-success); }
.okit-status.is-error .okit-status-icon { color: var(--text-error); }
.okit-status.is-warning .okit-status-icon { color: var(--text-warning); }
.okit-status.is-checking .okit-status-icon svg { animation: okit-status-spin 1.2s linear infinite; }
@keyframes okit-status-spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .okit-status.is-checking .okit-status-icon svg { animation: none; } }

/* uebernommen aus src/vendor/kit-obsidian/model-bar.ts (MODEL_BAR_CSS), obsidian-kit 0.77.0 */
.okit-model-bar { position: relative; width: 100%; min-width: 0; container-type: inline-size; container-name: okit-model-bar; }
.okit-model-bar-row { display: flex; flex-wrap: nowrap; align-items: center; gap: var(--size-2-2) var(--size-4-1); min-width: 0; }
.okit-model-bar-label { flex: 0 0 auto; color: var(--text-muted); font-size: var(--font-ui-small); white-space: nowrap; }
.okit-model-bar-select { flex: 1 1 auto; min-width: 6em; max-width: 100%; font-size: var(--font-ui-small); text-overflow: ellipsis; }
.okit-model-bar select:disabled { opacity: 0.6; cursor: not-allowed; }
.okit-model-bar-warn { flex: 0 0 auto; display: inline-flex; color: var(--text-warning); }
.okit-model-bar-warn.is-hidden { display: none; }
.okit-model-bar-warn svg { width: var(--icon-xs); height: var(--icon-xs); }
.okit-model-bar .okit-model-bar-hint { display: flex; align-items: flex-start; gap: var(--size-2-2); margin-top: var(--size-2-2); font-size: var(--font-ui-small); line-height: 1.4; color: var(--text-muted); }
.okit-model-bar .okit-model-bar-hint.is-hidden { display: none; }
.okit-model-bar .okit-model-bar-hint .okit-status-icon { flex: 0 0 auto; display: inline-flex; align-items: center; height: 1.4em; color: var(--text-warning); }
.okit-model-bar .okit-model-bar-hint .okit-status-icon svg { width: var(--icon-xs); height: var(--icon-xs); }
.okit-model-bar .okit-model-bar-hint .okit-status-label { min-width: 0; overflow-wrap: anywhere; }
.okit-model-bar-refresh { flex: 0 0 auto; }
/* Tippfläche auf Mobil (44 px, das Symbol bleibt klein): gemessen 30 × 26 ohne diese Regel. */
.is-mobile button.clickable-icon.okit-model-bar-refresh { min-width: calc(var(--size-4-10) + var(--size-4-1)); min-height: calc(var(--size-4-10) + var(--size-4-1)); display: inline-flex; align-items: center; justify-content: center; }
.okit-model-bar-refresh:disabled { opacity: 0.4; cursor: not-allowed; }
.okit-model-bar-refresh svg { width: var(--icon-xs); height: var(--icon-xs); }
.okit-model-bar-refresh.is-loading svg { animation: okit-model-bar-spin 1s linear infinite; }
@keyframes okit-model-bar-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .okit-model-bar-refresh.is-loading svg { animation: none; } .okit-model-bar-refresh.is-loading { opacity: 0.5; } }
.okit-model-bar .okit-thinking-control { flex: 0 0 auto; }
@container okit-model-bar (width < 340px) { .okit-model-bar .okit-thinking-control select { width: calc(var(--size-2-3) + var(--size-4-6) + 1.2em); min-width: 0; padding-inline: var(--size-2-3) var(--size-4-6); text-overflow: clip; } }
@container okit-model-bar (width < 200px) { .okit-model-bar-row { flex-wrap: wrap; } }
.okit-model-bar-status { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; border: 0; overflow: hidden; white-space: nowrap; }

/* uebernommen aus src/vendor/kit-obsidian/thinking-control.ts (THINKING_CONTROL_CSS), obsidian-kit 0.77.0 */
.okit-thinking-control { display: inline-flex; align-items: center; }
.okit-thinking-toggle {
  display: inline-flex; align-items: center; gap: var(--size-2-1);
  height: auto; font-size: var(--font-ui-small); white-space: nowrap;
}
.okit-thinking-toggle.is-off { color: var(--text-muted); }
.okit-thinking-toggle:disabled { opacity: 0.4; cursor: not-allowed; }
/* Gesperrt „immer an“ (Option locked): lesbarer als ein gewöhnlich deaktivierter Knopf, denn die Beschriftung trägt die Aussage, aber erkennbar nicht bedienbar (kein Zeiger, kein Hover). */
.okit-thinking-toggle.is-locked:disabled { opacity: 0.85; cursor: default; }
.okit-thinking-toggle svg { width: var(--icon-xs); height: var(--icon-xs); }
.okit-thinking-control select { font-size: var(--font-ui-small); }
/* Das Symbol vor dem Dropdown in der Modellzeile (Option inModelBar): es zeigt den Zustand ein zweites Mal, der Name steht am Dropdown (das Symbol ist aria-hidden). */
.okit-thinking-icon { display: inline-flex; align-items: center; margin-inline-end: var(--size-2-1); color: var(--icon-color); }
.okit-thinking-icon svg { width: var(--icon-xs); height: var(--icon-xs); }

/* uebernommen aus src/vendor/kit-obsidian/chat-window.ts (CHAT_WINDOW_CSS), obsidian-kit 0.92.0 */
.okit-chat { display: flex; flex-direction: column; min-height: 0; height: 100%; gap: var(--size-4-2); }
.okit-chat-header:empty { display: none; }
.okit-chat-log { flex: 1 1 auto; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: var(--size-4-3); }
.okit-chat-round { display: flex; flex-direction: column; gap: var(--size-4-2); }
.okit-chat-turn { display: flex; flex-direction: column; gap: var(--size-4-2); min-width: 0; }
.okit-chat-turn.is-user {
  flex-direction: row; align-items: flex-start; justify-content: space-between; gap: var(--size-4-2);
  padding: var(--size-4-2) var(--size-4-3); border-radius: var(--radius-m);
  background: var(--background-secondary);
  /* Zweiter Kanal neben der Fläche: in einer Seitenleiste hat sie dieselbe Farbe wie der Grund (gemessen: Kontrast 1,000:1, hell wie dunkel). Der Rand trägt die Abgrenzung allein, und
     background-modifier-border liegt im Standardtheme bei 1,18:1 (hell) und 1,17:1 (dunkel) zum Grund. Gemessen in Welle 28 (Pilot chat-rand, vier Themes, hell und dunkel, 260/300/520 px):
     text-faint gibt 2,12:1 und 2,57:1, ruhig im Bild; background-modifier-border-hover nur 1,29:1 und 1,40:1 (in Outpost hell sogar weniger als der alte Rand). */
  border: 1px solid var(--text-faint);
}
/* Dieselbe Größe wie der Antwortkörper (okit-stream-body in STREAM_AREA_CSS): vorher erbte die Frage 15 px, die Antwort setzte 13 px. */
.okit-chat-user-col { display: flex; flex-direction: column; gap: var(--size-2-1); min-width: 0; flex: 1 1 auto; }
.okit-chat-name { font-size: var(--font-ui-smaller); font-weight: var(--font-semibold); color: var(--text-muted); }
.okit-chat-text { white-space: pre-wrap; overflow-wrap: anywhere; min-width: 0; font-size: var(--font-ui-small); line-height: var(--line-height-normal); }
.okit-chat-steps:empty { display: none; }
.okit-chat-actions { display: flex; gap: var(--size-4-1); }
.okit-chat-actions:empty { display: none; }
.okit-chat-note { display: flex; flex-wrap: wrap; align-items: center; gap: var(--size-4-2); font-size: var(--font-ui-small); }
.okit-chat-note:empty { display: none; }
.okit-chat-error { color: var(--text-error); }
.okit-chat-aborted, .okit-chat-hint { color: var(--text-muted); }
.okit-chat-after:empty { display: none; }
.okit-chat-composer { flex: 0 0 auto; display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: var(--size-4-2); }
/* Standardanordnung (0.74.0, ein Grid statt der Spalte): jede Zeile des Composers ist eine Gitterzeile über die ganze Breite, Neu/Verlauf links und Senden rechts teilen sich die letzte. Die Reihenfolge steht in order, nicht im DOM. */
.okit-chat-composer > * { grid-column: 1 / -1; min-width: 0; order: 1; }
.okit-chat-composer > .okit-model-bar { order: -1; }
.okit-chat-composer-extra { order: 0; }
.okit-chat-buttons-start { grid-column: 1; order: 2; }
.okit-chat-send { grid-column: 3; order: 3; }
.okit-chat-composer-extra:empty { display: none; }
.okit-chat-input { width: 100%; height: var(--okit-input-height, auto); resize: none; max-height: 12em; overflow-y: auto; }
.okit-chat-buttons-start { display: flex; align-items: center; gap: var(--size-2-2); }
.okit-chat-new svg { width: var(--icon-s); height: var(--icon-s); }
.okit-chat-new:disabled { opacity: 0.4; cursor: not-allowed; }
.okit-chat-archive svg { width: var(--icon-s); height: var(--icon-s); }
.okit-chat-archive:disabled { opacity: 0.4; cursor: not-allowed; }
.okit-chat-statusbar {
  flex: 0 0 auto; display: flex; align-items: center; justify-content: space-between; gap: var(--size-4-2);
  font-size: var(--font-ui-small); color: var(--text-muted);
}
.okit-chat-status:empty, .okit-chat-timer:empty { display: none; }
.okit-chat-empty { display: flex; flex-direction: column; align-items: flex-start; gap: var(--size-4-2); padding: var(--size-4-4); }
.okit-chat-empty-title { font-weight: var(--font-semibold); }
.okit-chat-empty-text { margin: 0; color: var(--text-muted); }
.okit-chat-hint { color: var(--text-faint); font-size: var(--font-ui-small); }
.okit-chat--input-top { flex-direction: column; }
/* Tippfläche auf Mobil: Neu und Verlauf sind 44 px groß (Obsidian setzt ein Symbolknopf dort sonst nur auf Symbolgröße plus Rand, gemessen 30 × 26). Das Symbol bleibt klein und mittig, nur der Knopf wächst. Mit :not(.okit-chat-hidden): die Regel setzt display, und mit ihrer Spezifität schlüge sie das Verbergen (0.76.0: der Verlauf-Knopf stand bei Aufbewahrung 0 am Handy sichtbar da). */
.is-mobile button.clickable-icon.okit-chat-new:not(.okit-chat-hidden), .is-mobile button.clickable-icon.okit-chat-archive:not(.okit-chat-hidden) { min-width: calc(var(--size-4-10) + var(--size-4-1)); min-height: calc(var(--size-4-10) + var(--size-4-1)); display: flex; align-items: center; justify-content: center; }
/* Kompakter Composer bei geringer Höhe. Die Höhe fragt ein @media ab (die Wurzel hat keine feste Höhe, ein Container mit Höhenabfrage bräuchte eine), die Breite ein Container auf der Wurzel; alles in einem Block, damit Neukopieren genügt. */
@media (max-height: 640px) {
  .okit-chat { container-type: inline-size; container-name: okit-chat; }
  .is-mobile .okit-chat:not(.okit-chat--input-top) { position: relative; }
  /* Die Modellzeile in die untere Zeile falten, aber nur, wo sie dort Platz hat (ab 20 em Breite, auch auf einem schmalen Handy mit Denkstufe; darunter, etwa in einer schmalen Seitenleiste, bleibt die Standardanordnung).
     Zeile eins: Eingabe und Senden. Zeile zwei: Neu, Verlauf und die Modellzeile. Senden steht neben der Eingabe, damit es nie neben Neu liegt (Fehlklick) und die Modellzeile mit Denkstufe neben Neu und Verlauf (je 44 px auf Mobil) Platz hat. */
  @container okit-chat (min-width: 20em) {
    .okit-chat-composer > .okit-chat-input { grid-column: 1 / 3; order: 1; }
    .okit-chat-composer > .okit-chat-send { grid-column: 3; order: 2; align-self: end; }
    .okit-chat-composer > .okit-chat-buttons-start { grid-column: 1; order: 3; }
    .okit-chat-composer > .okit-model-bar { grid-column: 2 / -1; order: 4; width: auto; }
    .okit-chat-composer > .okit-model-bar .okit-model-bar-row { flex-wrap: nowrap; }
    .okit-chat-composer > .okit-model-bar .okit-model-bar-select { min-width: 6em; }
    /* Der Modellname behält den Platz, die Denkstufe schrumpft auf ihr Zeichen (0.76.0, Entscheidung Johannes 2026-11-02): der Eintrag des Dropdowns beginnt mit dem Zeichen der Stufe, das geschlossene Dropdown wird
       darauf beschnitten; die aufgeklappte Liste und der Name (aria-label) tragen den vollen Stufennamen. Das Symbol davor bleibt, es sagt, wofür das Zeichen steht.
       Breite = Innenabstand + ein Zeichen (gemessen im Pilot: bei 3,2 em, genau dem Standard-Innenabstand, bleibt kein Platz und das Zeichen verschwindet ganz; mit dem Standard-Innenabstand und Platz für das Zeichen verlöre der Name 20 px und würde gekürzt). */
    .okit-chat-composer > .okit-model-bar .okit-thinking-control select { width: calc(var(--size-2-3) + var(--size-4-6) + 1.2em); min-width: 0; padding-inline: var(--size-2-3) var(--size-4-6); text-overflow: clip; }
    /* Auf Mobil reserviert die Zustandszeile hier keinen Platz mehr: sie ersetzt, solange die Antwort läuft, die Modellzeile (die Zeile ist dann gesperrt) an derselben Stelle der unteren Zeile, ohne Höhensprung
       und ohne ein anderes Element zu überdecken. Fertig, gestoppt und Fehler stehen im Gespräch selbst (Zeile, Hinweis), die Zustandszeile fehlt dann. Die Höhe der unteren Zeile ist die Tippfläche (44 px). */
    .is-mobile .okit-chat:not(.okit-chat--input-top) .okit-chat-statusbar {
      position: absolute; inset-inline-end: 0; bottom: 0; height: calc(var(--size-4-10) + var(--size-4-1)); gap: var(--size-4-2); align-items: center; pointer-events: none;
    }
    .is-mobile .okit-chat:not(.okit-chat--input-top) .okit-chat-statusbar:not(.is-live) { display: none; }
    .is-mobile .okit-chat:not(.okit-chat--input-top) .okit-chat-composer.is-live > .okit-model-bar { visibility: hidden; }
  }
}
/* Host-Abstand im Hauptbereich auf dem Handy (0.76.0, Befund der Realprobe am iPhone: 215 px leere Fläche zwischen Senden und Tastatur). Die schwebende Navigationsleiste liegt über dem unteren Rand und braucht Platz
   (--navbar-height plus die echte Safe-Area); bei offener Tastatur verkleinert Obsidian den App-Container selbst und die Leiste ist weg, dann braucht der Host nichts. Zwei Fallen: Obsidian setzt bei offener Tastatur
   die Variable --safe-area-inset-bottom auf die Tastaturhöhe (328 px, darum env() statt der Variable: es bleibt der echte Wert), und es gibt keine Tastaturklasse, nur --keyboard-height (0px, offen die Tastaturhöhe):
   die Zehn macht daraus einen Schalter (Leiste plus Safe-Area sind unter 100 px, 10 x Tastaturhöhe weit darüber, max() fängt es bei 0 ab). Mit der Host-Klasse und vier Klassen: die Regel schlägt Obsidians
   .workspace-leaf-content .view-content (max(var(--safe-area-inset-bottom), var(--size-4-8))), die bei offener Tastatur selbst 328 px ergäbe. Nur im Hauptbereich; in einer Seitenleiste deckt die Schublade die Leiste ab.
   Ungemessen: eine angedockte (nicht schwebende) Leiste, dort bleibt Obsidians Regel.
   Mindestabstand seit Welle 39 (kw39b Teil C): Obsidian legt die schwebende Leiste um --navbar-bottom-offset minus 2 px über den Rand, und der ist max(var(--safe-area-inset-bottom), var(--size-4-3))
   (gemessen im Paket 1.15.1 und im geladenen CSS der Zweitinstanz). Ohne Home-Leiste (iPhone SE, Android: Safe-Area 0) schwebt die Leiste also 10 px über dem Rand, die Reserve mit env() allein
   war 52 statt 62 px, die Fußzeile lag 10 px unter der Leiste (Pilot model-bar-hinweis, 390 x 760 und 390 x 560). Darum max(env(), --size-4-3): am iPhone mit Home-Leiste (34 px) bleibt die Reserve 86 px wie in der
   Realprobe, ohne Home-Leiste 64 px. Die Emulation setzt nur die Variable auf 34 px (body.emulate-mobile), env() bleibt dort 0: ein Pilot stellt die Variable auf env() zurück, sonst misst er ein Gerät, das es nicht gibt. */
.is-mobile.is-floating-nav .mod-root .view-content.okit-chat-host { box-sizing: border-box; padding-bottom: max(0px, calc(var(--navbar-height) + max(env(safe-area-inset-bottom), var(--size-4-3)) - 10 * var(--keyboard-height, 0px))); }
/* Beim Tippen am Telefon (W46, Realprobe 2026-12-03: über der Tastatur blieb eine Zeile Antwort): solange die Eingabe den Fokus hat, weichen Tab-Leiste des Hubs, Kopf, Modellzeile und alles im Einschub über dem Textfeld
   (Kontextzeile, Chips). Das Fenster setzt okit-chat-typing an sich und am Hub darüber und nimmt es erst nach dem Tipp wieder weg, der den Fokus genommen hat. Nur .is-phone: Desktop und Tablet bleiben, wie sie sind.
   Im Einschub bleibt stehen, was okit-chat-keep trägt oder gerade is-open ist (ein Wirt, der beim Tippen einen eigenen Knopf zum Aufklappen anbietet, settings-assistant). */
.is-phone .okit-hub-root.okit-chat-typing > .okit-hub-tabs, .is-phone .okit-hub-root.okit-chat-typing > .okit-hub-bar { display: none; }
.is-phone .okit-chat.okit-chat-typing > .okit-chat-header, .is-phone .okit-chat.okit-chat-typing > .okit-chat-composer > .okit-model-bar { display: none; }
.is-phone .okit-chat.okit-chat-typing > .okit-chat-composer > .okit-chat-composer-extra > :not(.is-open):not(.okit-chat-keep) { display: none; }
/* Ans Ende UND mit der Wurzelklasse davor: die Regeln oben setzen display auf flex, und bei gleicher Spezifität gewönne die spätere. Im Fake-DOM der Tests
   unsichtbar, im echten Renderer blieb der Verlauf unter dem Leerzustand stehen (Pilot, 2026-10-23). */
.okit-chat .okit-chat-hidden { display: none; }

/* uebernommen aus src/vendor/kit-obsidian/chat-archive-css.ts (CHAT_ARCHIVE_CSS), obsidian-kit 0.77.0 */
.okit-chat-archive-invalid {
  display: flex;
  align-items: center;
  gap: var(--size-4-1);
  margin-top: var(--size-4-1);
  color: var(--text-error);
  font-size: var(--font-ui-smaller);
}
.okit-chat-archive-invalid.is-hidden { display: none; }
.okit-chat-archive-invalid svg { width: var(--icon-s); height: var(--icon-s); flex: none; }
/* Dialog „Vergangene Chats“: die Zeile ist Obsidians Vorschlagszeile, die zwei Symbole stehen rechts und halten die Wahl der Zeile an (Klick und Tastatur laufen über den Dialog). */
.okit-chat-archive-row { display: flex; align-items: center; justify-content: space-between; gap: var(--size-4-2); }
.okit-chat-archive-text { display: flex; flex-direction: column; gap: var(--size-2-1); min-width: 0; flex: 1 1 auto; }
.okit-chat-archive-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.okit-chat-archive-date { color: var(--text-muted); font-size: var(--font-ui-smaller); }
.okit-chat-archive-actions { display: flex; align-items: center; gap: var(--size-2-2); flex: none; }
.okit-chat-archive-actions svg { width: var(--icon-s); height: var(--icon-s); }
.okit-chat-archive-delete { color: var(--text-muted); }
.okit-chat-archive-unreadable { padding: var(--size-4-2) var(--size-4-3); color: var(--text-muted); font-size: var(--font-ui-smaller); border-top: var(--border-width) solid var(--background-modifier-border); }
/* Auf Mobil sind die Symbole mindestens 44 px hoch und breit (Zielgröße): 4 × 12 = 48 px. Die Stufe --size-4-11 gibt es in Obsidian nicht (Pilot 2026-10-27: Zielgröße blieb bei 30 × 26 px); die Zeile wächst mit. */
.is-mobile .okit-chat-archive-actions .clickable-icon { min-width: var(--size-4-12); min-height: var(--size-4-12); display: flex; align-items: center; justify-content: center; }

/* uebernommen aus src/vendor/kit-obsidian/system-prompt-setting.ts (SYSTEM_PROMPT_SETTING_CSS), obsidian-kit 0.111.0 */
.okit-sysprompt-setting { flex-wrap: wrap; }
.okit-sysprompt-setting > .setting-item-control { flex: 1 1 100%; flex-wrap: wrap; justify-content: flex-start; }
.okit-sysprompt-textarea { width: 100%; min-height: 8em; font-family: var(--font-monospace); }
.okit-sysprompt-warnings { flex: 1 1 100%; display: flex; flex-direction: column; gap: var(--size-4-1); margin-top: var(--size-4-1); }
.okit-sysprompt-warnings:empty { display: none; }

/* uebernommen aus src/vendor/kit-obsidian/prompt-text.ts (PROMPT_TEXT_CSS), obsidian-kit 0.111.0 */
/* Ein Feld füllt die Zeile: eine Adresse oder ein Kommentar ist lang, und ein Feld von Standardbreite schnitt den Platzhalter ab (anysource-sideloader, asl-url-field). */
.okit-prompt-field { display: block; width: 100%; box-sizing: border-box; }
textarea.okit-prompt-field { resize: vertical; min-height: calc(var(--size-4-12) * 2); }
/* Mit Fokus gewinnt Obsidians input:focus (Rand und Schein in der Fokusfarbe, gemessen 1.15.1: der Fehlerrand blieb grau), also nennt die Regel den Fokus mit. */
.okit-prompt-field[aria-invalid="true"], .okit-prompt-field[aria-invalid="true"]:focus { border-color: var(--text-error); }
.okit-prompt-field[aria-invalid="true"]:focus { box-shadow: 0 0 0 2px var(--text-error); }
/* Die Meldung ist Text (der zweite Kanal neben der Randfarbe); leer behält sie ihren Platz nicht, der Dialog darf beim ersten Fehler wachsen. */
.okit-prompt-error { margin: var(--size-4-1) 0 0; color: var(--text-error); font-size: var(--font-ui-small); }
.okit-prompt-error:empty { display: none; }

/* obsidian-kit setting-body-host: SETTING_BODY_HOST_CSS (seit obsidian-kit 0.117.0), wortgleich. */
/* Der Wirt steht in der Kartengruppe wie eine Zeile: seitlicher Abstand und Trennlinie wie bei den Nachbarn. flow-root hält die Abstände der Kinder im Wirt. */
.setting-group .okit-setting-body:not(.setting-item) { display: flow-root; position: relative; padding-inline: var(--setting-items-padding-x); }
.setting-group .okit-setting-body:not(.setting-item):not(:first-child)::before {
  content: ""; position: absolute; top: calc(-1 * var(--border-width)); inset-inline: var(--setting-items-padding-x);
  border-top: var(--setting-items-divider-width) solid var(--setting-items-divider-color);
}
/* Eigene Zeilen im Block stehen schon eingerückt: ihr seitlicher Abstand entfällt, auch in einer Hülle. */
.setting-group .okit-setting-body:not(.setting-item) > * { --setting-items-padding-x: 0px; }
/* Eine Überschrift (setHeading) rückt Obsidian mit eigenem seitlichem Innenabstand ein, nicht über die Variable oben: ohne diese Regel stünde sie doppelt eingerückt (gemessen 318 statt 302 px, llm-endpoint-manager). */
.setting-group .okit-setting-body:not(.setting-item) .setting-item.setting-item-heading { padding-inline: 0; }
/* Anderer Inhalt bekommt oben und unten den Zeilenabstand; steht vorn oder hinten eine eigene Zeile, bringt sie ihn mit. */
.setting-group .okit-setting-body:not(.setting-item) > :first-child:not(.setting-item) { margin-top: var(--setting-items-padding-y); }
.setting-group .okit-setting-body:not(.setting-item) > :last-child:not(.setting-item) { margin-bottom: var(--setting-items-padding-y); }
.setting-group .okit-setting-body:not(.setting-item) > :first-child:not(.setting-item) > .setting-item:first-child { padding-top: 0; }
.setting-group .okit-setting-body:not(.setting-item) > :first-child:not(.setting-item) > .setting-item:first-child::before { content: none; }
.setting-group .okit-setting-body:not(.setting-item) > :last-child:not(.setting-item) > .setting-item:last-child { padding-bottom: 0; }
/* Eine geschlossene Klapp-Sektion (collapsibleSection) am Ende des Wirts: unter ihrer Überschrift steht nichts, die Linie trennte nur Leerraum ab. */
.setting-group .okit-setting-body:not(.setting-item) > .okit-collapsible.is-collapsed:last-child > .okit-collapsible-header { border-bottom: 0; }

/* Einstellungs-Angleichung Runde 2 (Welle 43): die Konstanten der Kit-Bausteine wortgleich als Literal (Übersicht, Listen-Editor, Zeilenliste, Zeilenstatus); der Test in einstellungen_runde2.test.ts hält sie gleich. */
.okit-overview-warning .okit-status { font-size: var(--font-ui-medium); color: var(--text-normal); }
.okit-overview-jump { cursor: var(--cursor-link); }
.okit-overview-jump:focus-visible { box-shadow: 0 0 0 2px var(--background-modifier-border-focus); border-radius: var(--radius-s); }
.okit-overview-jump .setting-item-control { flex: 0 0 auto; gap: var(--size-4-2); }
.okit-overview-value { color: var(--text-muted); font-size: var(--font-ui-small); max-width: 9em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.okit-overview-chevron { display: flex; color: var(--text-muted); }
.okit-overview-jump .okit-status-label { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; border: 0; overflow: hidden; white-space: nowrap; }
.setting-item.okit-overview-jump { align-items: center; }
.is-phone .modal .setting-item.okit-overview-jump { flex-direction: row; align-items: center; }
.is-phone .modal .setting-item.okit-overview-jump .setting-item-info { flex: 1 1 0; min-width: 0; }
.is-phone .modal .setting-item.okit-overview-jump .setting-item-control { width: auto; justify-content: flex-end; }

.okit-named-list-row > .setting-item-info { cursor: pointer; }
.okit-named-list-wide { flex-wrap: wrap; }
.okit-named-list-wide > .setting-item-info { flex: 1 1 100%; margin-inline-end: 0; }
.okit-named-list-wide > .setting-item-control { flex: 1 1 100%; }
.okit-named-list-wide > .setting-item-control > input[type="text"], .okit-named-list-wide > .setting-item-control > textarea { width: 100%; box-sizing: border-box; }
.okit-named-list-wide > .setting-item-control > textarea { resize: vertical; }
.okit-named-list-modal [aria-invalid="true"], .okit-named-list-modal [aria-invalid="true"]:focus { border-color: var(--text-error); }
.okit-named-list-error { margin: var(--size-4-1) 0; color: var(--text-error); font-size: var(--font-ui-small); }
.okit-named-list-error:empty { display: none; }

.okit-line-list { flex-wrap: wrap; }
.okit-line-list > .setting-item-info { flex: 1 1 100%; }
.okit-line-list > .setting-item-control { flex: 1 1 100%; justify-content: flex-start; margin-top: var(--size-4-2); }
.okit-line-list-textarea { width: 100%; min-height: 6em; resize: vertical; font-family: var(--font-monospace); }

.okit-setting-status-host { flex-wrap: wrap; }
.okit-setting-status-host > .setting-item-info { flex: 1 1 0; }
.okit-setting-status { flex: 1 1 100%; display: flex; flex-direction: column; gap: var(--size-4-1); margin-top: var(--size-4-1); }
.okit-setting-status:empty { display: none; }
.okit-setting-status .okit-status-label { overflow-wrap: anywhere; }
.vault-rag-ctx-chip:focus-visible, .vault-rag-sa-rank-row:focus-visible, .vault-rag-sa-rank-more:focus-visible, .vault-rag-sa-conn:focus-visible, .vault-rag-sa-conn-refresh:focus-visible { outline: 2px solid var(--interactive-accent); outline-offset: -2px; }
`;
