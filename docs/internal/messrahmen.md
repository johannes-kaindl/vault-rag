---
plugin: vault-retrieval
bereich: internal
summary: "Messrahmen für die Trefferqualität von Suche, Chat-Kontext und verwandten Notizen."
---

# Messrahmen Suche, Chat-Kontext und verwandte Notizen

Seit Welle 38 (2026-11-25). Code unter `scripts/messrahmen/`, Tests in `tests/messrahmen.test.ts`. Anlass ist der Abgleich mit dem Stand der Technik vom 2026-11-25 (Cockpit, `_SDD/`): vault-rag hatte keine Messung der Trefferqualität, nur Selbstfindung (`scripts/index-probe.ts`) und Format-Wächter.

## Zweck

Der Rahmen misst drei gleich gewichtete Teile, je eine Zeile in der Tabelle:

- **Suche**: eine kurze Suchanfrage, die Trefferliste des Such-Panels (k und minSim aus den Einstellungen).
- **Chat-Kontext**: eine Frage als Satz, die Notizen, die der Chat automatisch in den Kontext nimmt (`chatK`).
- **Verwandte Notizen**: das Panel zu Notiz A; die Wahrheit sind Wikilinks A → B aus dem Vault (Entscheidung Johannes, Welle 38).

Die Auswahl rechnet der Rahmen nicht nach, er ruft den Code des Plugins: `RetrievalFacade` (`embedQuery` plus `searchVector` mit k und minSim, gleich `search()`, ein Test hält das fest), das `ContextPanel` des Chats mit denselben Anschlüssen wie `main.ts`, und `related()`. Der Index wird über code-kit `loadContainerIndex` geladen wie im Plugin.

## Maße

- Recall@1, @5, @10: Anteil der Fälle, in denen eine erwartete Notiz unter den ersten k der gezeigten Liste steht.
- MRR: Mittel von 1/Rang der ersten erwarteten Notiz, 0, wenn sie nicht in der Liste steht.
- Laufzeit je Anfrage: Einbetten (HTTP am Endpunkt) und Durchlauf (Kosinus über den Index) getrennt, als Median.
- Indexgröße: Datei, int8-Matrix, Arbeitsgedächtnis der entpackten float32-Matrix.

Der Prüfer bewertet jeden Fall als bestanden, nicht bestanden oder ungültig, mit Grund. Bestanden heißt: Suche und Verwandte unter den ersten 10, Chat-Kontext in der automatischen Auswahl. Ein Fehlschlag nennt den vollen Rang ohne k, minSim und Ausschluss, und ob die Mindestähnlichkeit oder das Listenende die Notiz abgeschnitten hat. Ungültig (erwartete Notiz nicht im Index, kein Text für den Teil, Endpunkt-Fehler) zählt nicht in die Maße.

## Aufruf

Alle Skripte laufen über `node scripts/messrahmen/start.mjs <name> [--argumente]` aus dem Repo-Wurzelordner (esbuild bündelt nach `node_modules/.cache/messrahmen/`).

| Skript | tut | braucht ein Modell |
|---|---|---|
| `trockenlauf` | Attrappe, Fixture-Index, alle Wege, Gegenprobe; Exit 1 bei einem roten Prüfpunkt | nein |
| `wikilink-paare` | Paare A → B aus einem Vault, Stichprobe mit festem Seed, je Ziel höchstens 3 | nein |
| `messlauf` | die Messung über eine Index-Kopie; `--ohne-endpunkt` misst nur Verwandte | Embedding-Modell des Index |
| `fragen-vorschlag` | Fragen aus zufälligen Notizen als Streichliste | lokales Chat-Modell |
| `varianten-index` | Dokument-Varianten: Korpus einmal einbetten (Zwischenspeicher), je Variante messen; `--nur-zaehlen` ohne Modell | Embedding-Modell des Index |
| `attrappe` | den Attrappen-Endpunkt von Hand starten | nein |

Wichtige Schalter von `messlauf`: `--index` (Ordner der Kopie), `--endpunkt`, `--modell`, `--fragen`, `--paare`, `--einstellungen` (die `data.json` des Plugins: k, minSim, exclude, chatK), `--arme basis,praefix`, `--praefix`, `--ohne-tote-zeilen <vault>` (Zeilen, deren Notiz im Vault fehlt, nur für die Messung weglassen: misst einen gefegten Index), `--aus` (Markdown), `--json`. Die vollständige Liste steht im Kopf jeder Datei.

## Daten liegen nicht im Repo

Fragenset, Wikilink-Paare und Berichte enthalten Pfade und Inhalte aus dem Vault: sie liegen im Cockpit (`$VAULT/25_Coding/obsidian-plugins/vault-rag/_SDD/messrahmen/`). Das Repo trägt nur die erfundenen Fixture-Notizen. Die Streichliste nennt Pfade in Backticks, nicht als Wikilink: sie liegt im Vault und würde sonst die Wikilink-Messlatte ändern. Steht eine Messdatei selbst im Index, schließt der Messlauf sie aus (sie würde jede ihrer Fragen auf Rang 1 beantworten).

## Sperren

- Der Messlauf liest nur Kopien: einen Index-Ordner neben `.obsidian/` lehnt er ab, der Speicheradapter kann nicht schreiben, Ausgaben in den Index-Ordner sind verweigert.
- Ein Embedding-Modell, das nicht im Index-Kopf steht, bricht den Lauf ab (`--modell-abweichung-erlaubt` hebt das auf).
- `fragen-vorschlag` schickt Notizinhalte nur an localhost oder ein privates Netz (RFC 1918, Link-local, IPv6 ULA, 100.64/10 für VPNs); ein Hostname muss mit jeder Adresse dorthin auflösen.
- Vorhandene Ausgabedateien werden nur mit `--ueberschreiben` ersetzt (Johannes' Streichungen).

## Varianten-Arme

- `praefix`: ein Text vor jeder Anfrage (Suche und Chat), Dokumente bleiben ohne. Vorgabe ist die Vorlage der Modellkarte von Qwen3-Embedding-8B (huggingface.co, Abschnitt Usage, `get_detailed_instruct`): `Instruct: Given a web search query, retrieve relevant passages that answer the query` plus Zeilenumbruch und `Query:`. Ob Ollama oder LM Studio für das Modell selbst eine Vorlage anwendet, ist nicht geprüft. Verwandte Notizen betten nichts ein und laufen nur im Arm `basis`.
- Dokument-Arme (`varianten-index`): Chunks roh, mit Titel und Überschriftenpfad oder der ganze Text; Mittel oder bester Chunk; 256, 512, 1024 Dimensionen. Die Befehle je Lauf stehen im Kopf von `scripts/messrahmen/varianten-index.ts`.

## Trockenlauf und Gegenprobe

Die Attrappe ist ein Wortbeutel: jedes Wort fällt per Hash auf eine der ersten 256 Stellen eines 4096-Vektors. Der Fixture-Index entsteht aus `scripts/messrahmen/fixture/vault/` über dieselbe Kette wie im Plugin (Chunker, `toIndexVector`, int8, Container). Weil er nur neun Notizen hat, verlangt der Trockenlauf Rang 1 (sonst bestünde „unter den ersten 10“ immer) und minSim 0 (eine Anfrage aus drei Wörtern liegt gegen das Mittel einer langen Notiz bei Kosinus 0,25). Prüfpunkte: richtige Zuordnung besteht in Suche, Chat und Verwandten; vertauschte Zuordnung fällt in jedem Fall durch; die Attrappe mit verkehrtem Vorzeichen (falsche Antwort) fällt durch; der Präfix kommt am Endpunkt an, die Basis-Anfragen tragen ihn nicht; das Original wird nicht gelesen; die Fragenvorschläge sind lesbar, zurückschreibbar und messbar, eine öffentliche Adresse wird verweigert. Belegt durch eine Mutationsprobe (Welle 38): ein Prüfer ohne Schwelle macht die Gegenprobe rot, ein Arm ohne Präfix den Präfix-Punkt.

## Grenzen

- Die Wahrheit ist so gut wie das Fragenset; bei 40 Fragen ist eine Frage 2,5 Prozentpunkte, Unterschiede unter 5 Punkten sind Rauschen.
- Wikilinks sind eine Näherung für „verwandt“: Übersichten und Tagesnotizen verlinken viel; darum höchstens drei Paare je Ziel.
- Die Laufzeit gilt für den Rechner, auf dem der Lauf fährt, nicht für das iPhone.
- Fragen im Chat werden hier ohne Gepinntes und ohne aktive Notiz gestellt.
