# Aufnahme-Vertrag — README-Bilder

Dieser Ordner hält die Bilder, die `README.md` und `README.de.md` einbetten. Diese Datei ist der **Vertrag** dafür: welche Bilder es gibt, was jedes zeigen muss, in welcher Klasse es steht — und wie man sie reproduzierbar neu aufnimmt.

Geprüft wird der Vertrag automatisch: `readme_lint.py` (Workspace-Werkzeug) gleicht **Vertrag ↔ Dateien ↔ README-Einbettungen** in alle Richtungen ab. Ein Eintrag ohne Datei, eine Datei ohne Eintrag und eine Einbettung ohne Vertragszeile sind je ein Befund.

> **Warum überhaupt Bilder:** CORE-META-03 war für dieses Repo die letzte offene Goldstandard-Lücke — `readme_lint` meldete sonst null Befunde. Die Begründung dafür lautete jahrelang „Screenshots brauchen eine laufende GUI und sind agentenseitig nicht erzeugbar". Mit `npm run shots` ist das ein Kommando.

## Status

**Stand 2026-10-24: alle neun Bilder stehen; `chat.png`, `thinking.png` und `smart-apply.png` zeigen seit Welle 26 den Kopf mit der Modellzeile (Kit 0.67.1, echte Modelle).** `npm run shots:check` ist die Wahrheit über den Bestand: was hier in Prosa steht, kann veralten, die Prüfung nicht.

**2026-10-25 (Welle 27):** `integrator.png` neu aufgenommen (Fensterhöhe 620 statt 900: das alte Bild trug 38 % Weissraum, `readme_lint` meldete es als Warnung; das Rezept räumt vor der Aufnahme auch Meldungen weg). Offen und bewusst nicht neu aufgenommen: `chat.png` und `thinking.png` stammen aus Welle 26 (Kit 0.67.1) und zeigen die Frage noch in der alten Schrift und ohne Rand (Kit 0.70.0 ändert sie); der Inhalt stimmt, eine Neuaufnahme braucht die echten Modelle (RAM-Slot). Die Modellzeile im Umformatier-Tab hat kein README-Bild.

**2026-11-01 (Welle 29, Kit 0.74.0): `chat.png`, `thinking.png` und `smart-apply.png` zeigen die neue Chat-Zeile.** Aufnahme in zwei Läufen mit `qwen/qwen3.6-27b`, Obsidian 1.15.0, Index mit dem echten Embedding-Modell: `chat.png` und `smart-apply.png` 14:04 bis 14:05, `chat.png` und `thinking.png` erneut 15:11 bis 15:14 (Modell danach entladen). Die Modellzeile steht einzeilig ohne Beschriftung (Modell, Denk-Dropdown, Neu als Symbol, kein Verlauf-Knopf, weil die Aufbewahrung 0 ist). `thinking.png` stellt die Denkstufe selbst auf „medium“ (im Auslieferungszustand ist sie aus, dann sendet das Plugin `none` und es gibt keinen Denkblock); das Bild zeigt die Zeile oberhalb des Kontexts, weil das Fenster dort höher als 640 px ist. `chat.png` ist mit `fensterHoehe` 600 aufgenommen (vorher 720: 32 % Weißraum, `image-whitespace`); unter 640 px greift der kompakte Composer des Kits, die Modellzeile steht dort unter dem Eingabefeld mit dem Neu-Symbol links. `npm run shots:check` meldet keine Befunde.

**2026-12-02 (Welle 40): `chat.png`, `thinking.png` und `settings.png` neu aufgenommen** (`qwen/qwen3.6-35b-a3b` auf LM Studio, Obsidian 1.15.1, Index mit `qwen3-embedding:8b`): sie zeigen die neue Kontextzeile („5 notes“, Symbolknöpfe) und in den Einstellungen die Zeile „Preview before applying“. In `thinking.png` passt jetzt auch die Antwort ins Bild (H/B 1,46), die Zeile unten gilt damit nicht mehr streng. `smart-apply.png` bleibt vorerst der Stand vom 2026-11-01: die Vorlagen-Rangliste wählt seither für die Notiz mit `type: meeting` „Project note“ vor „Meeting note“ (100 zu 98 %, vorher 100 zu 89 % für Meeting), das Bild soll nicht eine fragwürdige Vorwahl zeigen (Task im Cockpit).

**2026-12-23: Im Kopf der README steht jetzt der Clip `hero-clip.webp` statt `hero.png`;** `hero.png` und sein Motiv in `shots.ts` sind entfallen. Die Angaben oben über „neun Bilder“ gelten für die Stände davor.

## Die Bilder

| Datei | Klasse | referenziert von | muss zeigen |
| --- | --- | --- | --- |
| `hero-clip.webp` | hero-video | README.md, README.de.md | Der README-Clip aus clipwerk (`plugins/vault-retrieval`, gebaut mit `bin/plugin-stueck vault-retrieval`) aus der Aufnahme `suche-oeffnen` (§ Store listing; Aufnahme-Commit `b94b5a1b`, Vault Retrieval 0.60.3, Obsidian 1.16.2, `qwen3-embedding:8b` in Ollama, Apple M5 Pro): Frage tippen, fünf Treffer, Klick auf den obersten, die Notiz öffnet sich. Jede Handlung wird angesagt, bevor sie geschieht. Die Wartezeit bis zu den Treffern steht im Clip wie gemessen (523 ms, 400 ms Pause des Panels inbegriffen) und in der Unterschrift. 11 s, 1280 px breit, animiertes WebP. Nicht von `npm run shots` aufgenommen. |
| `search.png` | feature | README § Features | Den Tab **Search** mit einer Anfrage, die *nach Bedeutung* trifft: die Suchzeile enthält keine der Wörter, die in den Titeln der Treffer stehen. Genau das ist die Aussage — sonst zeigt das Bild eine Volltextsuche. |
| `chat.png` | feature | README § Features | Den Tab **Chat** mit einer fertigen, gestreamten Antwort *und* dem Live-Kontext-Panel darüber: welche Notizen die Antwort tragen, als anklickbare Chips. Beide Hälften müssen im Bild sein — die Antwort allein wäre ein beliebiges Chat-Fenster. Seit Welle 26 (Kit-Chat-Fenster) steht oben die Modellzeile (Modell, Neu laden, Thinking-Schalter), unten die Zustandszeile mit der Dauer. |
| `thinking.png` | feature | README § Features | Den aufgeklappten `💭 Thoughts`-Block **von oben** — Label sichtbar, Gedanken lesbar — **und** den Thinking-Schalter in der Modellzeile der Kopfzeile. Aussage: das Denken ist sichtbar, und es ist abschaltbar. Bewusst **ohne** die Antwort: beides zusammen passt nicht unter `max_ratio`, und `chat.png` trägt Antwort und Quellen bereits. Zwei Bilder, zwei Aussagen. |
| `reformat.png` | feature | README § Features | Die Reformat-Vorschau: oben der Ur-Text, darunter das gestreamte Ergebnis, dazu die Knöpfe zum Anwenden/Neu/Verwerfen. Das Bild trägt die Kernzusage „ansehen, bevor es ersetzt wird". |
| `integrator.png` | feature | README § Usage (Schritt 7) | Das ganze Fenster nach einem angenommenen Vorschlag: links die Notiz mit dem neuen Abschnitt „Verwandte Notizen“ und dem Link, rechts der Integrator-Tab mit den **übrigen** Vorschlägen je Notiz (Ähnlichkeitswert, Annehmen/Ablehnen). Aussage: nichts wird ohne Klick geschrieben, und es braucht kein Sprachmodell — beides zusammen zeigt nur Notiz plus Panel. |
| `endpoints.png` | feature | README § Configuration | Die Endpunkt-Liste mit **mindestens zwei Zeilen unterschiedlicher Rolle** — eine *active — this one is used*, eine andere *reachable — fallback 2* oder *not reachable — skipped*. Ein Bild mit nur einer Zeile zeigt die Aussage nicht: dass Erreichbarkeit und Verwendung zwei verschiedene Dinge sind. |
| `smart-apply.png` | feature | README § Features | Das Diff-Gate **vor** dem Anwenden: die relevanz-sortierte Vorlagenliste (die beste Vorlage vorgewählt, die anderen mit ihrem Wert daneben) und darunter die Gegenüberstellung, welcher Block unter welche Überschrift wandert. Es muss erkennbar sein, dass hier **verschoben** und nicht neu geschrieben wird — die Zeile „N/N blocks assigned · 0 remaining" und die Original-Textzeile unter jeder Überschrift tragen genau diese Aussage. |
| `settings.png` | detail | README § Configuration | Den Einstellungs-Tab **ganz**, als klickbare 380-px-Vorschau auf die Vollauflösung. Zweck ist der Umfangs-Eindruck, nicht die Lesbarkeit einzelner Zeilen. |

### Warum `smart-apply.png` als letztes entstand

**Aufgenommen am 2026-08-22.** Bis dahin stand hier ein Befund am Prüfling: Smart Apply ordnete auf `Team sync 2026-03-12.md` gegen `Templates/Meeting note.md` **0 von 8 Blöcken** zu, mit zwei Modellen reproduziert, und ein Bild davon hätte die README-Zusage widerlegt statt sie zu zeigen.

**Die Ursache lag im Fixture — nicht am Modell und nicht an der Prompt-Sprache.** Die drei Vorlagen unter `Templates/` waren einzeilig angelegt: sämtliche `##`-Überschriften und `%%`-Anleitungen standen auf **einer** Zeile. `parseTemplate` erkennt Überschriften zeilenweise (`^(#{1,6})\s+…`), fand also keine einzige, und `reconcileAssignment` verwarf mangels Ziel-Überschriften jede Zuordnung des Modells — auch eine fehlerfreie.

Gemessen am 2026-08-22 gegen dieselben zwei Modelle, vorher gegen nachher:

| Vorlage | `tpl.sections` | zugeordnet |
| --- | --- | --- |
| einzeilig (Stand `92ad5ed`) | 0 | **0/8** |
| repariert | 6 | **8/8** |

Die Vorlagen sind repariert. Zusätzlich bricht Smart Apply eine Vorlage ohne erkennbare Überschriften jetzt **vor** dem Modell ab und nennt den Grund (`template-no-sections`), statt eine Null zu zeigen, die von einem Modell-Versagen nicht zu unterscheiden ist — genau diese Anzeige hatte die Fehldiagnose ausgelöst.

**Der Aufnahme-Lauf brachte danach zwei Befunde — beide im Rezept, beide mit derselben Signatur wie der Fixture-Defekt darüber: der Lauf meldet nichts, und das Nichts liest sich als Modell-Versagen.**

1. **Die Frist war zu kurz.** Sie stand auf 300 s; `qwen/qwen3.6-27b` mit Thinking braucht für das Zuordnungs-JSON gemessen **560–590 s**. Der Abbruch sah aus wie ein Fehlschlag (»kein Diff-Gate«, leerer Stream, keine Fehlerbox), während der Lauf noch dachte und Minuten später sauber mit 8/8 endete. Die Frist steht jetzt auf 900 s.
2. **Der Klick kam zu früh — das war der eigentliche Fehlschlag.** Der Knopf ist bereits bedienbar, während die Vorlagen-Erkennung noch läuft. `runSmartApply` wirft dann `vorlage-waehlen`, und die View stellt daraufhin **still** auf `idle` zurück (`smart_apply_view.ts:789` — kein Fehler, keine Notice, nur ein Hinweistext). Der Treiber wartete danach die volle Frist auf ein Diff-Gate, das in der ersten Sekunde unmöglich geworden war. Das Rezept wartet jetzt **vor** dem Klick positiv auf die vorgewählte Vorlage (das gefüllte Radio der Rangliste) und bricht den Diff-Poll ab, sobald es den stillen Rückfall erkennt — mit dem Hinweistext des Panels im Klartext.

## Was der Lauf voraussetzt

Anders als in den meisten Nachbar-Repos ist die Aufnahme hier nicht mit einem laufenden Obsidian getan. Mehrere Bilder brauchen echte Server, und zwar aus einem Grund, der auch für den Nutzer gilt: **dieses Plugin rechnet nichts vor, es ruft ab.**

1. **Ein Embedding-Endpunkt** (`http://localhost:11434`, Ollama, Modell `qwen3-embedding:8b`). Ohne ihn gibt es keinen Index, und ohne Index sind `search.png`, `chat.png` und `smart-apply.png` leere Panels. Der Aufnahme-Lauf baut den Index selbst (`--setup` legt die Notizen, der Reindex-Befehl embedded sie) — bei achtzehn Fixture-Notizen dauert das Sekunden.
2. **Ein Chat-Endpunkt** (`http://localhost:1234`, LM Studio) **mit aktiviertem CORS**:
   ```bash
   lms server start --cors
   ```
   Das ist keine Bequemlichkeit. `ChatClient.stream` läuft als `XMLHttpRequest` **im Renderer** und sendet damit zwingend `Origin: app://obsidian.md`; ein Server ohne CORS weist den Preflight ab, während der Verbindungstest der Einstellungen weiter grün meldet (der nimmt `requestUrl` im Hauptprozess und sendet keinen `Origin`). Dieselbe Falle hat in `yijing-oracle` und `vault-crews` je einen halben Tag gekostet. **Nach der Aufnahme zurückstellen** — sonst dokumentiert das Bild eine Umgebung, die es beim Leser nicht gibt.
3. **Ein denkendes Modell** für `thinking.png` und ein zügiges für den Rest. Das Modell ist deshalb ein Argument des Rezepts (`--modell`), keine Konstante: nicht jede Maschine lädt jedes.

4. **Geduld für `smart-apply.png`.** Smart Apply schickt Notiz *und* Vorlage an das Modell und wartet auf **ein** vollständiges Zuordnungs-JSON — mit einem denkenden 27B sind das rund zehn Minuten, in denen das Panel nichts anzeigt. Das ist kein Hänger. Wer hier zu früh abbricht, hält die Rechenzeit für einen Fehlschlag (siehe oben).

Fehlt eine dieser Voraussetzungen, bricht das betroffene Rezept **mit Klartext** ab, statt ein leeres Panel aufzunehmen.

## Das Fixture

`fixture/notes/` ist ein kleiner Wissens-Vault zum Thema Notizarbeit und Retrieval — achtzehn Notizen in zwei semantischen Inseln (Zettelkasten-Praxis · Embeddings/RAG), die sich gegenseitig verlinken, plus drei Vorlagen und eine bewusst unaufgeräumte Besprechungsnotiz.

Drei Eigenschaften sind **load-bearing**, nicht Dekoration:

- **Zwei Inseln, die sich berühren.** Related Notes und semantische Suche zeigen nur dann etwas, wenn es Nähe *und* Ferne gibt. Ein Vault, in dem alles gleich ähnlich ist, liefert eine Trefferliste ohne Aussage.
- **Eine Anfrage ohne Wortüberlappung.** `Semantic search.md` und `Spaced repetition.md` beantworten „how do I stop forgetting what I read", ohne die Wörter zu enthalten. Genau daran hängt `search.png`.
- **Eine unaufgeräumte Notiz mit `type: meeting`.** `Team sync 2026-03-12.md` ist absichtlich Fließtext ohne Struktur, in dem Entscheidungen, Offenes und Geplaudertes durcheinander stehen — das Material, das Smart Apply in `Templates/Meeting note.md` einsortiert. Eine bereits saubere Notiz hätte kein Diff.

Alles darin ist **englisch und erfunden**: keine echten Personen, Firmen, Werke oder Zahlen. Die Beispiel-Namen in der Besprechungsnotiz sind Vornamen ohne Bezug.

`Templates/` bleibt im Auslieferungszustand **von der Indizierung ausgeschlossen** — die Vorlagen-Rangliste embedded nicht-indexierte Vorlagen on-the-fly (`template_ranker.ts`), das Bild zeigt also den Zustand, den ein neuer Nutzer bekommt.

## Reproduzieren

`STAGING_VAULTS_DIR` muss gesetzt sein (in `~/.zshenv`, nicht `.zshrc` — npm-Scripts laufen in nicht-interaktiven Shells). Hier steht bewusst **kein Beispielwert**: genau so ist die Konvention schon einmal gegabelt worden — eine `export`-Zeile lief durch ~20 Rezept-Köpfe und wurde dabei aus einem Beispiel zur Anweisung, bis die Vaults in zwei konkurrierenden Verzeichnissen lagen (Dach-`AGENTS.md`, „Staging-Vaults: ein Ort, eine Variable").

Aufgenommen wird in einer **Zweitinstanz** mit eigenem Profil und eigenem Port; die reguläre Instanz (9222) wird nie angefasst und nie beendet. Der Port ist Pflicht (`--port`, Wert dieses Rezepts: 9399), es gibt keinen Standardport. Das Rezept steht im Kopf von `scripts/shots.ts`.

```bash
npm run build && npm run shots -- --setup         # Vault aus dem Fixture bauen
UD=/tmp/obs-test-vault-rag; mkdir -p "$UD"
lsof -nP -iTCP:9399 -sTCP:LISTEN && echo "Port belegt — anderen nehmen"
/Applications/Obsidian.app/Contents/MacOS/Obsidian --user-data-dir="$UD" --remote-debugging-port=9399 &
#   ... den Aufnahme-Vault öffnen und einmalig als vertrauenswürdig markieren, Reindex laufen lassen

npm run shots -- --port 9399                      # alles aufnehmen
npm run shots -- --port 9399 --only search.png    # ein Bild nachziehen
npm run shots -- --list                           # Vertrag anzeigen
npm run shots:check                               # Bild-Standard pruefen
```

**Vor jedem Aufnahme-Lauf `npm run build` und das Plugin im laufenden Obsidian neu laden.** `npm run shots` nimmt auf, was im Vault installiert ist, nicht was im Arbeitsbaum liegt — und der Lauf meldet dabei Erfolg. Die beiden Stände laufen genau dann auseinander, wenn man gerade etwas geändert hat, also immer, wenn man Bilder neu aufnimmt.

Die CDP-Brücke liegt zentral im Dach (`tools/obsidian-cdp/`) und wird importiert, nicht kopiert. Was ihr fehlt, wird **dort** ergänzt.

## Wenn ein Bild nicht zustande kommt

Dann gehört es **mit Begründung** hierher, nicht stillschweigend gestrichen — `shots:check` meldet es dann bei jedem Lauf. Und die Frage davor lohnt sich: *antwortet der Prüfling gerade?* Ein Bild verlangt, dass ein Feature wirklich durchläuft; Unit-Tests, Endpunkt-Proben und Hand-Smokes können das alle umgehen. Wer beim Aufnehmen auf einen leeren Kasten stößt, hat deshalb vermutlich keinen Aufnahme-Fehler gefunden, sondern einen Befund.

## Store listing

`npm run listing` (`scripts/listing.ts`, reine Teile in `scripts/listing-kern.ts`) nimmt die Rohbilder und die Sequenz für die Store-Bilder und den README-Clip auf; clipwerk setzt daraus die Bilder. Sie landen unter `out/listing/` und gehören nicht ins Git. Die README-Bilder oben bleiben bei `shots.ts`.

Die Notizen unter `fixture/listing/notes/` sind erfunden. Der Treiber legt sie für den Lauf in den Staging-Vault (`npm run shots -- --setup`) und stellt danach dessen Inhalt und den Plugin-Ordner wieder her. Keine Notiz enthält „forget“ oder „book“: Die Frage „why do I forget books“ hat damit für Obsidians Wortsuche keinen Treffer (geprüft in `tests/listing-kern.test.ts` und im Lauf).

Voraussetzungen: Ollama mit `qwen3-embedding:8b` läuft. Für `chat`, `reformat` und `smart-apply` lädt der Treiber ein Modell in LM Studio (`VAULT_RAG_MODELL`, Standard `qwen/qwen3.8-27b`) und entlädt es wieder; ist ein fremdes Sprachmodell geladen, bricht er ab.

`npm run listing -- --port <p> --only messung` schreibt ohne Bilder und ohne Sprachmodell Rangfolge, Ähnlichkeitswerte und Wartezeiten nach `messung.json` (in `LISTING_DIAGNOSE`, sonst `out/listing/`).

| Motiv | muss zeigen | geprüft wird |
| --- | --- | --- |
| `ergebnis` | offene Notiz, darunter ihre verwandten Notizen mit Werten | Tab-Leiste und mindestens vier Treffer liegen ganz im Ausschnitt |
| `vorher` | Obsidians Wortsuche ohne Treffer | „No matches found“ steht da |
| `nachher` | dieselbe Frage in der Bedeutungssuche | oben steht eine der erwarteten Notizen, fünf Treffer ganz im Ausschnitt |
| `bedienung` | angenommener Link in der Notiz, weitere Vorschläge | nach echtem Klick auf „Accept“ steht `## Related notes` in der Datei |
| `chat` | Antwort mit Quellen | Antwort ohne Fehler, 20 bis 420 Zeichen, mindestens zwei Quellen |
| `reformat` | Vorschau Prosa zu Tabelle | das Ergebnis enthält eine Tabelle |
| `smart-apply` | Vorschlag mit Unterschieden | die Besprechungsvorlage ist vorgewählt, ein Unterschied erscheint |
| `suche-oeffnen` | Frage tippen, Treffer erscheinen, oberster wird geöffnet | Rangfolge, fünf Treffer im Ausschnitt, der Klick öffnet die Notiz |
| `ergebnis-mobil`, `nachher-mobil` | verwandte Notizen am Telefon | mindestens vier Treffer im Bild |
| `vorher-mobil` | die Notiz zu `nachher-mobil` | die Notiz ist geöffnet |
| `bedienung-mobil` | Vorschläge nach „Accept“ | wie `bedienung` |
| `umformatieren-mobil` | aus der markierten Tabelle wird eine Liste, ohne Modell | der Befehl ersetzt die Tabelle |

Erkennt der Treiber einen Zustand nicht, bricht er den Lauf ab und schreibt die Stelle als `<name>-unbekannt.html` in den Diagnose-Ordner. Ein erkannter, aber unbrauchbarer Zustand (falsche Rangfolge, keine Tabelle) macht nur das Motiv rot; dann wird kein Bild geschrieben.
