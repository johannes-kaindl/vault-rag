# Vault Retrieval

> [🇬🇧 English](https://github.com/johannes-kaindl/vault-rag/blob/main/README.md) · 🇩🇪 Deutsch

**Retrieval über dein eigenes Vault — verwandte Notizen offline aus einem lokalen Index, semantische Suche über deinen Embedding-Endpunkt — dazu gegroundeter Chat mit dem LLM-Endpunkt, den du einträgst.**

[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue.svg)](https://github.com/johannes-kaindl/vault-rag/blob/main/LICENSE) [![Docs: CC BY-SA 4.0](https://img.shields.io/badge/docs-CC%20BY--SA%204.0-lightgrey.svg)](https://github.com/johannes-kaindl/vault-rag/blob/main/LICENSE-DOCS) [![Release](https://img.shields.io/github/v/release/johannes-kaindl/vault-rag?label=release)](https://github.com/johannes-kaindl/vault-rag/releases) ![Platform](https://img.shields.io/badge/platform-Obsidian%201.16.2%2B%20·%20Desktop%20%26%20Mobil-7c3aed)

<p align="center"><img src="https://raw.githubusercontent.com/johannes-kaindl/vault-rag/main/docs/images/hero-clip.webp" width="800" alt="Eine Notiz mit dem Such-Tab daneben (englische Oberfläche): die Frage „why do I forget books“ wird getippt, fünf Notizen erscheinen nach Ähnlichkeit sortiert, und ein Klick auf den besten Treffer öffnet die Notiz Reading workflow"></p>

Frage in eigenen Worten tippen und den besten Treffer öffnen. Die Treffer standen 0,5 s nach der letzten Taste da (Embeddings: `qwen3-embedding:8b` in Ollama, Apple M5 Pro).

Vault Retrieval macht deine Notizen durchsuchbar. Verwandte Notizen kommen direkt aus einem lokalen Index und funktionieren offline. Die semantische Suche bewertet denselben Index auf deinem Gerät, schickt deine Anfrage aber zuerst an den Embedding-Endpunkt. Das Plugin hält einen kleinen Embedding-Index **im Vault** — synct mit ihm, lesbar auf jedem Gerät — und beantwortet drei Fragen: *Was habe ich sonst dazu geschrieben? Wo habe ich sowas mal gesagt? Was weiß mein Vault über X?* Embedding und Chat sprechen den LLM-Endpunkt an, den du einträgst — standardmäßig einen unter deiner Kontrolle, lokal oder im eigenen Netz. Zeigt ein Endpunkt auf einen gehosteten Anbieter, gehen diese Inhalte an ihn.

> **Sprache der Oberfläche:** die UI folgt Obsidians eigener Spracheinstellung — Deutsch bei deutschem Obsidian, sonst Englisch. Eine Handvoll Diagnose-Texte (Endpunkt-Tooltips, Smart-Apply-Guard-Details) ist noch fest deutsch; das wird nachgezogen.

## Features

Alles lebt in **einer Sidebar-Ansicht** mit Tabs: Ähnlich, Suche, Chat, Umformatieren — dazu Smart Apply, sobald du es aktivierst. Die Panels bleiben gemountet: ein laufender Chat-Stream oder ein offener Smart-Apply-Vorgang überlebt den Tab-Wechsel.

- **Verwandte Notizen** — ein Panel zeigt die Notizen, die der gerade geöffneten am ähnlichsten sind. Cosinus-Ähnlichkeit über einen kompakten Notiz-Index, on-device gerechnet — vollständig offline, auch mobil.
- **Semantische Suche** — Notizen nach *Bedeutung* finden, nicht nach Stichwort.

<img src="https://raw.githubusercontent.com/johannes-kaindl/vault-rag/main/docs/images/search.png" width="820" alt="Der Suche-Tab: die Anfrage „how do I stop forgetting what I read“ findet Spaced repetition und Reading workflow, die beide keines dieser Wörter enthalten">

- **Gegroundeter RAG-Chat** — eine Frage ans Vault stellen und eine Antwort bekommen, die in den gefundenen Notizen verankert ist, Token für Token gestreamt vom Chat-LLM. Ein editierbares Kontext-Panel zeigt, welche Notizen die Antwort speisen, mit Quellen-Chips zum Zurückspringen. Antworten erscheinen schon während des Schreibens als Markdown, und eine Modellzeile über dem Gespräch wechselt Modell und Denken (dieselbe Zeile steht über Smart Apply und kann dort mit einem LLM Endpoint Manager auch einen eigenen Endpunkt wählen).

<img src="https://raw.githubusercontent.com/johannes-kaindl/vault-rag/main/docs/images/chat.png" width="820" alt="Der Chat-Tab: eine gestreamte Antwort darüber, wie ein Index klein genug zum Syncen bleibt, darunter die tragenden Notizen als anklickbare Quellen-Chips">

- **Sichtbares Denken, mit Ausschalter** — bei Reasoning-Modellen erscheint der „💭 thinking"-Strom in einem einklappbaren Block über der Antwort und klappt weg, sobald sie da ist (und geht nie zurück in den Verlauf). Ein Schalter unterdrückt das Denken für schnellere Antworten — über servertyp-übergreifende Hinweise —, und ein Test in den Einstellungen sagt dir, ob dein Modell sich daran hält.

<img src="https://raw.githubusercontent.com/johannes-kaindl/vault-rag/main/docs/images/thinking.png" width="820" alt="Der Chat-Tab mit aufgeklapptem Thoughts-Block: das Modell arbeitet sich sichtbar durch die gefundenen Notizen, oben der Thinking-Schalter">

- **Modell-Fähigkeiten auf einen Blick** — die Einstellungen zeigen nach bestem Wissen, ob das gewählte Chat-Modell Vision und/oder Thinking beherrscht. Jeder Endpunkt hat einen Verbindungstest, die Modell-Auswahl füllt sich vom Server.
- **Geheimnisse bleiben aus dem Prompt** — bevor eine Chat-, Smart-Apply- oder Umformatieren-Anfrage deinen Rechner verlässt, ersetzt das Plugin Tokens, Bearer-Header, Private-Key-Blöcke und ähnliche Geheimnisse im Text durch Platzhalter wie `[redacted-token-1]`. Das Modell arbeitet mit den Platzhaltern, du bekommst deinen Originaltext zurück — in der Antwort, im Smart-Apply-Ergebnis und in der Umformatieren-Vorschau. Das LLM-Lab-Log zeigt den Text, der tatsächlich gesendet wurde.
- **Die Endpunkt-Liste ist eine sichtbare, änderbare Rangfolge** — der erste erreichbare Endpunkt gewinnt, die Reihenfolge entscheidet also. Jede Zeile sagt im Klartext, welche Rolle sie spielt (*aktiv — dieser wird genutzt* / *erreichbar — Reserve N* / *nicht erreichbar — wird übersprungen* / *übersprungen — Modell passt nicht zum Index*), und ein Klick holt einen Endpunkt nach vorn. Eine erreichbare Zeile mit Modell zeigt außerdem die Kontextlänge des Modells, wenn der Server sie nennt (*Context: loaded N · max M tokens*). Erreichbar heißt nicht benutzt — jetzt ist der Unterschied auch zu sehen.

<img src="https://raw.githubusercontent.com/johannes-kaindl/vault-rag/main/docs/images/endpoints.png" width="820" alt="Zwei Embedding-Endpunkt-Zeilen: die erste mit grünem Haken als aktiv markiert und der Kontextlänge des Modells, die zweite mit rotem Kreuz als nicht erreichbar, dazu ein Knopf, sie nach vorn zu holen">

- **Embedding-Pause** — ein Schalter (Befehl, Einstellung oder Statusleisten-Knopf) hält jede Embedding-Anfrage auf dem Gerät an, damit das Modell entladen bleiben kann; Änderungen warten und werden beim Fortsetzen nachgezogen.
- **Live-Indizierung** — Notizen werden beim Speichern neu eingebettet; offline entstandene Änderungen sammeln sich und werden bei Wiederverbindung nachgezogen. Ein Voll-Reindex baut den Index komplett aus dem Vault — du kannst also bei Null anfangen, ein Embedding-Endpunkt genügt.
- **Ein Index, der sich wehrt** — der Index ist deine Arbeit, und ihn zu verlieren kostet eine Stunde Rechenzeit. Also: Schreibvorgänge, die ihn schrumpfen würden, werden verweigert statt ausgeführt; ein abgeschnittener Index (halb fertiger Sync-Download) wird beim Laden erkannt und schaltet das Plugin auf Nur-Lesen, statt gute Daten zu überschreiben; geräte-lokale Backups rotieren automatisch und lassen sich aus der Befehlspalette zurückholen; ein Selbstheilungs-Befehl bettet nur die Notizen ein, die dem Index tatsächlich fehlen. Das schützt auch vor einer subtileren Gefahr: ein Embedding-Index ist an das Modell gebunden, mit dem er gebaut wurde — ein Embedding-Endpunkt mit einem anderen Modell wird automatisch übersprungen, und jeder Schreibvorgang, der Vektoren zweier Modelle mischen würde, wird verweigert; ein bewusster Modellwechsel verlangt einen vollständigen Neuaufbau des Index. Leere Notizen zählen dabei nie als fehlend.
- **Smart Apply — eine Notiz in ein Template umbauen** *(opt-in)* — Template wählen, und das Chat-LLM sortiert eine unaufgeräumte Notiz in dessen Abschnitte ein, wobei deine *originalen* Blöcke unter die passenden Überschriften wandern. In der Voreinstellung fügt es nichts Eigenes hinzu; der Modus *Additiv* schlägt auch Werte für Eigenschaften und kurze Ergänzungen vor. Ein Diff-Gate zeigt vorher, was wohin geht, und der Fließtext wird aus deinen eigenen Bytes wieder zusammengesetzt. Templates beschreiben sich selbst über `%%`-Kommentare, einen `# Kommentar` hinter einem Frontmatter-Schlüssel und den optionalen Schlüssel `smartapply_modus` ([Anleitung, englisch](https://github.com/johannes-kaindl/vault-rag/blob/main/docs/how-to/index.md#tell-the-model-what-a-template-means)), und eine nach Relevanz sortierte Template-Liste (Cosinus über denselben Index, ohne neu zu embedden) schlägt die beste Passung vor und aktualisiert sich beim Notizwechsel.

  > Die Eigenschaften der Notiz bleiben erhalten, auch verschachtelte und mehrzeilige samt Kommentaren dazwischen. Bliebe eine Eigenschaft nicht, wie sie ist, schreibt Smart Apply nichts und nennt sie samt dem, was zu ändern ist.

<img src="https://raw.githubusercontent.com/johannes-kaindl/vault-rag/main/docs/images/smart-apply.png" width="820" alt="Das Smart-Apply-Diff-Gate vor dem Anwenden: die relevanz-sortierte Vorlagenliste mit vorgewählter Meeting note bei 100 Prozent, darunter jeder Block der unaufgeräumten Notiz unter der Überschrift, unter die er wandert, mit 8 von 8 zugeordneten Blöcken und nichts Übrigem">

- **Auswahl umformatieren** — einen Abschnitt markieren und den Umformatieren-Befehl ausführen (Befehlspalette oder Kontextmenü). Mechanische Transformationen (Tabelle kippen, Tabelle → Liste, in Callout einpacken) laufen sofort und ohne LLM. Formverändernde (→ Liste, → Fließtext, → Tabelle, → Mermaid oder eine eigene Freitext-Anweisung) streamen eine Vorschau vom Chat-LLM, die du prüfst und neu erzeugen lassen kannst (oder setzen das Ergebnis sofort ein, wenn du die Vorschau in den Einstellungen ausschaltest). Die fertige Vorschau zeigt genau den Text, der geschrieben wird, und **Kopieren** legt denselben Text in die Zwischenablage. Alle Transformationen gibt es auch im Umformatieren-Tab, der die aktuelle Auswahl anzeigt und die Buttons mit Begründung ausgraut, wenn gerade nichts geht.

<img src="https://raw.githubusercontent.com/johannes-kaindl/vault-rag/main/docs/images/reformat.png" width="820" alt="Die Umformatieren-Vorschau: oben der ursprüngliche Fließtext, darunter die erzeugte Markdown-Tabelle, mit den Knöpfen Verwerfen, Neu erzeugen und Anwenden">

## Voraussetzungen

- **Obsidian 1.16.2+** (Desktop oder Mobil). Der Einstellungs-Tab rendert über Obsidians native, durchsuchbare Settings-API.
- Ein **Embedding-Endpunkt** — ein OpenAI-kompatibler Server, lokal wie [Ollama](https://ollama.com) oder ein gehosteter Anbieter, wenn du einen API-Schlüssel einträgst — um den Index zu bauen und zu pflegen. Einmal `Vault neu indizieren` ausführen, und das Plugin bettet dein Vault selbst nach `<vault>/_vaultrag/` ein; danach wird beim Speichern nachgezogen. Alternativ einen extern erzeugten Index desselben Formats ins Vault legen.
- **Sonst nichts für verwandte Notizen.** Sobald der Index existiert, kommen sie direkt aus ihm — kein Server, kein Daemon, offline, auch mobil. Die **semantische Suche** braucht zusätzlich einen erreichbaren Embedding-Endpunkt: Jede Anfrage wird dort eingebettet, nur die Bewertung läuft auf deinem Gerät.
- Für **Chat**, **Smart Apply** und LLM-gestütztes Umformatieren: ein **OpenAI-kompatibler LLM-Endpunkt** — ein lokaler Server wie [LM Studio](https://lmstudio.ai), oder ein gehosteter Anbieter, wenn du einen API-Schlüssel einträgst. Neu bei lokalen LLMs? Der **[Setup-Guide](https://jkaindl.de/uplink/llm-setup/)** führt dich durch. In den Einstellungen konfigurierbar — spricht den Endpunkt an, den du einträgst, und erreicht einen Drittanbieter nur, wenn ein von dir gewählter Endpunkt seiner ist.

## Installation

### Community-Plugins (empfohlen)

**Einstellungen → Community-Plugins → Durchsuchen**, nach **Vault Retrieval** suchen, **Installieren**, **Aktivieren**.

### Plugin-Katalog

Das Plugin gibt es außerdem über den eigenen Katalog des Autors. [AnySource Sideloader](https://github.com/johannes-kaindl/anysource-sideloader) installieren, den Katalog `https://git.jkaindl.de/jkaindl/obsidian-catalog/raw/branch/main/catalog.json` eintragen, daraus **Vault Retrieval** installieren und unter **Einstellungen → Community-Plugins** aktivieren.

### Manuell

`main.js`, `manifest.json` und `styles.css` aus dem [letzten Release](https://github.com/johannes-kaindl/vault-rag/releases) nach `<vault>/.obsidian/plugins/vault-retrieval/` legen, dann unter **Einstellungen → Community-Plugins** aktivieren.

### Aus dem Quellcode

```bash
git clone https://git.jkaindl.de/jkaindl/vault-rag
cd vault-rag
npm install
npm run build      # → main.js
# main.js, manifest.json, styles.css nach <vault>/.obsidian/plugins/vault-retrieval/ kopieren
```

## Benutzung

1. Den **Embedding-Endpunkt** in den Einstellungen auf deinen lokalen Server zeigen lassen, dann `Vault neu indizieren` aus der Befehlspalette ausführen. (Entfällt, wenn schon ein Index in `_vaultrag/` liegt.)
2. Auf das **layers**-Symbol in der Ribbon-Leiste klicken. Eine Notiz öffnen — der Ähnlich-Tab füllt sich automatisch.
3. In den Suche-Tab wechseln, um das Vault nach Bedeutung zu durchsuchen.
4. In den Chat-Tab wechseln, den Chat-Endpunkt in den Einstellungen setzen und fragen. Über die Kontext-Liste steuerst du, welche Notizen die Antwort tragen.
5. *(Optional)* **Smart Apply** in den Einstellungen aktivieren — es erscheint dann als weiterer Tab. Template aus der Relevanz-Liste wählen, auf die aktive Notiz anwenden, Diff prüfen, dann übernehmen, neu erzeugen oder ein anderes Template nehmen.
6. Einen Textblock markieren, dann `Abschnitt umformatieren` aus der Befehlspalette oder dem Rechtsklick-Menü — oder den Umformatieren-Tab benutzen. Mechanische Transformationen greifen sofort; LLM-gestützte öffnen eine gestreamte Vorschau. Umformatieren braucht den Bearbeitungsmodus; im Lesemodus bleiben die Buttons deaktiviert und sagen warum. Wird die Notiz geändert, während eine Vorschau offen ist, wird die Ersetzung verweigert statt an der falschen Stelle angewendet.
7. *(Optional)* Den **Integrator** in den Einstellungen aktivieren — ein sechster Tab sammelt **Verlinkungs-Vorschläge** für deine Notizen. `Links für aktive Notiz vorschlagen` ausführen, oder in den Einstellungen Ordner eintragen, dann bekommen Notizen darunter nach jeder Änderung automatisch Vorschläge (und `Links für Ordner vorschlagen` läuft über den Altbestand). **Annehmen** schreibt einen Wikilink in die Notiz — in einen Abschnitt am Ende (Überschrift `Verwandte Notizen`, einstellbar) oder in eine Frontmatter-Listen-Eigenschaft wie `related`, nach Wahl; **Ablehnen** merkt sich das Ziel für diese Notiz. Geschrieben wird erst beim Klick, und kein Sprachmodell ist nötig: die Vorschläge kommen direkt aus dem Index.

<img src="https://raw.githubusercontent.com/johannes-kaindl/vault-rag/main/docs/images/integrator.png" width="820" alt="Der Integrator-Tab nach dem Annehmen eines Vorschlags: links trägt die Notiz am Ende einen Abschnitt Verwandte Notizen mit dem neuen Link, rechts listet der Tab die übrigen Verlinkungs-Vorschläge je Notiz mit Ähnlichkeitswert sowie Annehmen- und Ablehnen-Knöpfen">

### Befehle

Die Namen unten sind die deutschen — auf einem englischen Obsidian heißen die Befehle entsprechend englisch.

| Befehl | Wirkung |
|---|---|
| `Ähnliche Notizen öffnen` · `Semantische Suche öffnen` · `Vault Chat öffnen` · `Umformatieren öffnen` | Öffnet die Sidebar auf dem jeweiligen Tab |
| `Abschnitt umformatieren` | Formt die aktuelle Auswahl um (siehe Schritt 6) |
| `Smart Apply öffnen` | Baut die aktive Notiz in ein Template um |
| `Vorlage annotieren` (nur mit Smart Apply) | Das Modell ergänzt je Überschrift einen `%%`-Hinweis und je Eigenschaft einen `# Kommentar`; dein Vorlagentext bleibt (mit Vorschau und Rückgängig) |
| `Vorlage aus Notizen ableiten` | Baut aus Überschriften und Eigenschaften der Notizen mit demselben `type` eine Vorlage, ohne Modell |
| `Integrator öffnen` · `Links für aktive Notiz vorschlagen` · `Links für Ordner vorschlagen` | Sammelt Verlinkungs-Vorschläge (opt-in); Annehmen schreibt den Link, Ablehnen merkt sich das Ziel |
| `Vault neu indizieren` | Baut den kompletten Index neu aus dem Vault |
| `Index vervollständigen (fehlende Notizen)` | Bettet nur ein, was dem Index fehlt |
| `Index aus Backup wiederherstellen` | Holt ein geräte-lokales Backup zurück |

### Konfiguration

<a href="https://github.com/johannes-kaindl/vault-rag/blob/main/docs/images/settings.png"><img src="https://raw.githubusercontent.com/johannes-kaindl/vault-rag/main/docs/images/thumbs/settings.png" width="380" alt="Der vollständige Einstellungs-Tab, von Suche und Live-Embedding über Index-Robustheit, MCP-Server und Chat bis Smart Apply"></a>

<sub>Für den vollständigen Einstellungs-Tab auf die Vorschau klicken.</sub>

| Einstellung | Wirkung | Default |
|---|---|---|
| Embedding-Endpunkt / Modell | Bettet Notizen beim Speichern neu ein; eine Fallback-Liste, jede Zeile mit eigenem Modell und optional einem API-Schlüssel | `http://localhost:11434` · `qwen3-embedding:8b` |
| Chat-Endpunkt / Modell | LLM für Chat, Smart Apply und Umformatieren; dieselbe Fallback-Listen-Form wie Embedding | `http://localhost:1234` · `qwen3` |
| Index-Ordner | Wo der gesyncte Index liegt. Geräteübergreifender Sync (auch iPhone) braucht die Obsidian-Sync-Option „Alle anderen Dateitypen synchronisieren" | `_vaultrag` |
| Index-Ordner ausblenden | Versteckt den Ordner im Datei-Explorer (kosmetisch; Daten und Sync bleiben unberührt) | an |
| Ähnlichkeit / Top-k | Retrieval-Schwellen | `0.3` · `20` |
| Ausschluss-Pfade | Pfade, die nicht indiziert werden (Dot-Ordner immer). Nur diese Liste zählt: Obsidians eigene Einstellung „Ausgeschlossene Dateien“ wird nicht gelesen | `Templates/`, `Archive/` |
| Fortschritt in Statusleiste | Zeigt den Embedding-Fortschritt; beim Reindex und während der Pause automatisch eingeblendet, auch wenn ausgeschaltet | an |
| Meldung bei Ausfall des Endpunkts | Zeigt eine Meldung, wenn der Endpunkt für die Suche nicht antwortet oder nicht nutzbar ist; der Embedding-Status unter „Verbindung“ zeigt es in jedem Fall | an |
| Debounce | Wie lange nach dem Speichern neu eingebettet wird | `3000` ms |
| Pause zwischen Embedding-Anfragen | Beim Aufbau des Index wartet das Plugin so viel Mal die Dauer der letzten Anfrage (0, 0,5, 1 oder 2 ×), bevor es die nächste schickt, damit ein geteilter Server (Ollama bedient sein Embedding-Modell eine Anfrage nach der anderen) für kurze Anfragen anderer Geräte frei bleibt. Ein Voll-Reindex dauert bei 1 × bis zu doppelt so lang; 0 = keine Pause. Suchen und Chat-Fragen werden nie verzögert | `1 ×` |
| Vorschau vor dem Einsetzen (LLM-Ergebnisse) | Beim Umformatieren mit dem Modell zeigt ein Fenster zuerst das Ergebnis. Aus setzt ein fertiges Ergebnis sofort ein (ein abgeschnittenes oder eines, das Links verloren hat, öffnet die Vorschau trotzdem) | an |
| Smart Apply | Standardmäßig aus; aktiviert Tab, Befehl und Template-Einstellungen | aus |
| Kontext-Budget | Maximale Zeichenzahl als Kontext (Obergrenze folgt dem Modellfenster) | `12000` |
| Modell-Anfragen | Einklappbarer Abschnitt *Anfrage*: was je Modus (Chat, Smart Apply, Umformatieren) gesendet wird, Überschreibungen je Modellfamilie, Denkstufe, letzte Anfrage und Abweichungen; ersetzt die alten Regler für Temperatur und Denken | nach Modellfamilie |
| Enter sendet | An: Enter sendet, Shift+Enter für Zeilenumbruch · Aus: umgekehrt | an |

> **Endpunkt-Tipp:** die Basis-URL *ohne* abschließendes `/v1` eintragen — das Plugin hängt es an. Beide Formen werden akzeptiert.
>
> **Windows:** Meldet das Plugin einen laufenden Server als nicht erreichbar, trage `127.0.0.1` statt `localhost` ein (zum Beispiel `http://127.0.0.1:11434`). `localhost` kann zuerst zur IPv6-Adresse `::1` aufgelöst werden, auf der ein Server, der nur IPv4 bedient, nicht antwortet.

> **Externe Anbieter:** jede Endpunkt-Zeile kann einen API-Schlüssel und einen Modellnamen tragen — damit wird sie zu einem gehosteten OpenAI-kompatiblen Anbieter (OpenRouter, Groq, Together, Mistral, OpenAI, …), der in derselben Fallback-Liste wie lokale Server steht. Schlüssel der **Chat**- und der **Embedding**-Endpunkte liegen im Obsidian-Schlüsselbund (**Einstellungen → Schlüsselbund**), nicht in der `data.json`, und wandern nicht mit dem Einstellungs-Sync — auf jedem Gerät neu eintragen.

## Wie es funktioniert

Der Index in `<vault>/_vaultrag/` ist ein portabler **Matryoshka-256-int8-Mini-Index** auf Notiz-Ebene — ein 256-dimensionaler int8-Vektor pro Notiz, rund 1,4 MB für einige tausend Notizen. Klein genug, um mit dem Vault zu synchronisieren, und genau darum geht es: das Plugin lädt ihn und rechnet **Brute-Force-Cosinus lokal**, sodass Retrieval auf jedem gesyncten Gerät identisch funktioniert — kein Daemon, kein VPN, kein On-Device-LLM. Was das Gerät verlässt, ist Text: jede gespeicherte Notiz geht zum Neu-Einbetten an den **Embedding-Endpunkt**, ebenso jede Suchanfrage, und Chat, Smart Apply und LLM-Umformatierung schicken Prompt und Kontext an den **Chat-Endpunkt**. Beides sind Endpunkte, die du einträgst — standardmäßig welche unter deiner Kontrolle — und bei einem Drittanbieter landet davon nur etwas, wenn ein von dir gewählter Endpunkt seiner ist.

Das Plugin schreibt diesen Index selbst, als eine einzige Container-Datei (`_vaultrag/index.bin`, bei jedem Laden per CRC geprüft — eine Datei statt mehrerer heißt: ein Sync-Dienst kann nie eine gemischte Generation ausliefern), und liest jeden Index desselben Formats (in der Referenz dokumentiert), egal wer ihn geschrieben hat.

Architektur, Modul-Layout und Mitwirkenden-Konventionen stehen in [`AGENTS.md`](https://github.com/johannes-kaindl/vault-rag/blob/main/AGENTS.md).

## Dokumentation

Die ausführlichen Guides liegen in [`docs/`](https://github.com/johannes-kaindl/vault-rag/blob/main/docs/README.md) — auf Englisch, Einstieg ist der [Dokumentations-Index](https://github.com/johannes-kaindl/vault-rag/blob/main/docs/README.md). Neu hier? → [Getting started](https://github.com/johannes-kaindl/vault-rag/blob/main/docs/tutorial.md). Etwas läuft nicht? → [Troubleshooting](https://github.com/johannes-kaindl/vault-rag/blob/main/docs/troubleshooting.md). Gegliedert nach [Diátaxis](https://diataxis.fr):

| | |
|---|---|
| **[Tutorial](https://github.com/johannes-kaindl/vault-rag/blob/main/docs/tutorial.md)** | Von Null zu den ersten verwandten Notizen — hier anfangen |
| **[How-to](https://github.com/johannes-kaindl/vault-rag/blob/main/docs/how-to/index.md)** | Chat einrichten, Umformatieren, Smart Apply, Index reparieren, MCP, Geräte-Sync |
| **[Referenz](https://github.com/johannes-kaindl/vault-rag/blob/main/docs/reference/index.md)** | Alle Befehle, Einstellungen, Defaults, MCP-Tools und das Index-Format |
| **[Troubleshooting](https://github.com/johannes-kaindl/vault-rag/blob/main/docs/troubleshooting.md)** | Die genaue Meldung, ihre Ursache und die Abhilfe |
| **[Hintergrund](https://github.com/johannes-kaindl/vault-rag/blob/main/docs/explanation/index.md)** | Warum der Index so aussieht, wie er aussieht — und wo seine Garantien enden |

## MCP-Server (Index aus Claude Code & anderen Agenten nutzen, nur Desktop)

Der Embedding-Index taugt auch als Retrieval-Backend für MCP-Clients. Ein Plugin-interner HTTP-Server (Streamable HTTP, nur Loopback) stellt sechs nur-lesende Tools bereit:

| Tool | Wirkung | Braucht Endpunkt? |
|---|---|---|
| `search` | Semantische Suche über das Vault (Query → `{path, score}`) | ja (bettet die Anfrage ein) |
| `related` | Notizen, die einer gegebenen ähneln (direkt aus dem Index) | nein — offline |
| `read_note` | Volltext einer Notiz (`.md`, Ausschlüsse werden respektiert) | nein — offline |
| `note_links` | Verweise aus und auf eine Notiz, mit Anzahl | nein — offline |
| `orphan_notes` | Notizen ohne Verweise, auf Wunsch in einem Ordner | nein — offline |
| `central_notes` | Die am stärksten verbundenen Notizen eines Themas oder Ordners | nur mit `query` |

In den Einstellungen unter „MCP-Server" aktivieren (nur Desktop). Der Server bindet an `127.0.0.1` auf einem konfigurierbaren Port (Default `8123`) und verlangt bei jeder Anfrage einen Bearer-Token. Ein Knopf erzeugt den fertigen Registrierungs-Befehl; ist der Port beim Einschalten belegt, wird der nächste freie genommen:

```bash
claude mcp add --transport http vault-retrieval http://127.0.0.1:8123/mcp \
  --header "Authorization: Bearer <token>"
```

Die Konfiguration kommt aus den Plugin-Einstellungen — keine zweite Config-Datei. Der Server läuft nur, solange Obsidian offen ist, zieht Index-Änderungen live nach und **schreibt nie** ins Vault.

## Plugin-API (für andere Obsidian-Plugins)

Retrieval steht auch **innerhalb von Obsidian** bereit — ohne MCP-Server und ohne Netzwerkweg. Jedes Plugin kann dieses hier nach semantischen Treffern fragen, statt einen eigenen Embedding-Index aufzubauen:

```js
const api = app.plugins.plugins["vault-retrieval"]?.api;   // undefined, wenn nicht installiert/aktiv
if (api?.apiVersion === 1 && api.status().indexed) {
  const r = await api.search("was hatte ich zum Index-Format entschieden?");
  if (r.ok) for (const hit of r.hits) console.log(hit.path, hit.score);
  else console.log("nicht verfügbar:", r.reason);          // "no-index" | "offline"
}
```

| Element | Signatur | Anmerkung |
|---|---|---|
| `apiVersion` | `number` | `1`. Vor jedem Verlass auf die Form darunter prüfen. |
| `status()` | `{ apiVersion, indexed, noteCount }` | Synchron und **netzfrei** — gedacht für „kann ich Retrieval überhaupt anbieten?". Sagt nichts über die Erreichbarkeit des Endpunkts; das ginge nur mit einer Anfrage. |
| `search(query, opts?)` | `Promise<Result>` | Text → semantisch ähnliche Notizen. Braucht einen erreichbaren Embedding-Endpunkt. |
| `related(path, opts?)` | `Promise<Result>` | Notiz → verwandte Notizen. Direkt aus dem Index: kein Netz, offline und mobil nutzbar. |
| `proposeLinks(path)` | `Promise<LinkResult>` | Link-Kandidaten für eine Notiz (Integrator, opt-in): nur aus dem Index, ohne schon verlinkte und abgelehnte Ziele. **Rechnet nur** — nichts landet in der Inbox; der Aufrufer entscheidet. Das Ergebnis trägt einen `noteHash` der Notiz, aus der gerechnet wurde. |
| `applyLink(path, target, opts?)` | `Promise<ApplyResult>` | Schreibt **einen** Wikilink im eingestellten Modus (Abschnitt oder Frontmatter-Eigenschaft) in die Notiz — sofort. Mit `{ noteHash }` aus `proposeLinks` schreibt er nur, wenn die Notiz noch in diesem Stand ist, und antwortet sonst mit `stale`; ohne ihn gibt es keinen Stale-Guard. Der Aufrufer muss den Link vorher vom Menschen bestätigen lassen. Idempotent: `changed: false`, wenn der Link schon da ist. |

`Result` ist entweder `{ ok: true, hits: [{ path, score }] }` oder `{ ok: false, reason }` mit `reason` aus `"no-index"`, `"offline"` oder `"not-indexed"` (letzteres trägt den `path` mit). **Diese Aufrufe werfen nie** — erwartbare Zustände sind Werte, und `reason` ist ein maschinenlesbarer Code, nie übersetzter Fließtext: die Formulierung gehört dem Aufrufer.

`LinkResult` ist `{ ok: true, links: [{ path, score }] }` oder `{ ok: false, reason }` mit `reason` aus `"no-index"`, `"not-indexed"`, `"nothing-new"` oder `"disabled"` (Integrator ausgeschaltet). `ApplyResult` ist `{ ok: true, changed }` oder `{ ok: false, reason }` mit `reason` aus `"disabled"`, `"excluded"`, `"not-found"`, `"unlinkable"`, `"block-scalar"`, `"not-a-list"`, `"frontmatter-unparseable"` oder `"write-failed"`. Die beiden gibt es, damit etwas *außerhalb* dieses Plugins — etwa ein geplanter Ablauf — das Verlinken automatisieren kann; das Plugin selbst schreibt nie ungefragt.

`opts` nimmt `k` (Trefferzahl) und `minSim` (Ähnlichkeits-Untergrenze), beide mit deinen Einstellungen als Vorgabe. Die **Ausschluss-Liste ist nicht überschreibbar** — sie ist eine Grenze, die du setzt, kein Tuning-Regler für ein fremdes Plugin. Scores kommen roh und ungerundet zurück; die Darstellung entscheidet der Aufrufer.

Bewusst **nicht** enthalten sind Notiz-Lesen und rohe Embedding-Vektoren: ein Plugin liest das Vault über Obsidians eigene API, und Vektoren würden Aufrufer an Index-Dimension, Modell und Quantisierung binden — genau die Interna, die dieses Plugin frei ändern können muss.

*Stand: der Vertrag ist versioniert, aber jung. Version 1 gilt als experimentell, bis ein zweiter Konsument ihre Form bestätigt hat.*

## Kommandozeile

Das Plugin meldet Befehle an Obsidians Kommandozeile an (Obsidian 1.12.2 oder neuer, Kommandozeile in Obsidians Einstellungen eingeschaltet). Aufruf als `obsidian <befehl>` oder, wer obsidian-shell benutzt, als `obsidian-shell run -- <befehl>`; den Vault wählt `vault=<name>` vor dem Befehl. Jeder Befehl nimmt `format=json` und antwortet dann mit einem JSON-Umschlag (`ok`, `effect`, `paths`, `data` oder `error.code`: `usage`, `not-found`, `refused`, `failed`). Maßgeblich ist `ok` in der Antwort, nicht der Exit-Code. Die Antworten sind Englisch. Die Antworten folgen Fassung 1 des Befehlsvertrags (`contract: 1`).

| Befehl | Parameter | Was er tut, auch außerhalb von `paths` |
|---|---|---|
| `vault-retrieval:status` | | Listet die Befehle und den Zustand: Index, Notizen, laufender Neuaufbau (`reindexing`, `reindex_done`, `reindex_total`), Ausgang des letzten (`last_reindex`: `ok`, `incomplete`, `failed`, `cancelled` oder `never`, wenn seit dem Laden des Plugins keiner geendet hat; während eines Laufs steht dort weiter der vorige), `paused`, `queued_notes`, Index-Ordner, Embedding-Modell. |
| `vault-retrieval:related` | `path=` oder `file=` (sonst die aktive Notiz), `limit=` (1 bis 100, Standard 10), `min-similarity=` (-1 bis 1) | Verwandte Notizen zu einer Notiz, aus dem lokalen Index gelesen. Kein Netz. |
| `vault-retrieval:search` | `query=` (Pflicht), `limit=`, `min-similarity=` | Semantische Suche. Schickt die Anfrage an deinen Embedding-Endpunkt und wartet auf die Antwort; diese Anfrage hat keine eigene Frist. |
| `vault-retrieval:pause` | `dry-run` | Hält alle Embedding-Anfragen an. Eine Einstellung dieses Rechners für alle Vaults darauf; keine Vault-Datei ändert sich. |
| `vault-retrieval:resume` | `dry-run` | Hebt die Pause auf. Aufgelaufene Notizen werden dann eingebettet, ein wartender Neuaufbau läuft weiter: Das ruft den Endpunkt und schreibt nach der Antwort den Index. Die Antwort nennt den Index-Ordner in `data.writes_to` (nicht, wenn sich nichts ändert). |
| `vault-retrieval:reindex` | `overwrite` (nötig, um zu starten), `dry-run` | Startet einen vollständigen Neuaufbau und antwortet sofort (`effect: "started"`, keine Pfade). Der Lauf überschreibt danach die Dateien im Index-Ordner, ein fertiger Lauf legt eine Sicherung im Plugin-Ordner ab. |
| `vault-retrieval:reindex-cancel` | `dry-run` | Bittet den laufenden Neuaufbau anzuhalten; er endet an der nächsten Notizgruppe. Das Nachziehen fehlender Notizen („Index vervollständigen“) stoppt er nicht; das tut in Obsidian der Befehl „Vault-Indizierung stoppen“. |

Antwortet der Embedding-Endpunkt während eines Neuaufbaus nicht mehr, behalten die gescheiterten Notizen ihren bisherigen Eintrag und warten auf einen späteren Versuch. Wo sich der Eintrag nicht behalten lässt (anderes Embedding-Modell, Index-Datei nicht lesbar), wird nichts geschrieben und der bisherige Index bleibt in Gebrauch; nach einem Modellwechsel den Neuaufbau wiederholen, sobald der Endpunkt wieder arbeitet. `status` zeigt dann `last_reindex: "incomplete"`, oder `"failed"`, wenn keine Notiz eingebettet werden konnte. Antwortet der Endpunkt schon vor dem Start nicht, antwortet `reindex` mit `failed` und ändert nichts. Nach einem in Obsidian gestarteten Neuaufbau bietet dann ein Fenster an, ihn ohne die gescheiterten Notizen zu schreiben, sofern mindestens eine Notiz eingebettet wurde (Vorgabe: bisherigen Index behalten); ein Lauf von der Kommandozeile fragt nie.

Beispiele, aufgezeichnet in einem Wegwerf-Vault mit erfundenen Notizen und einem Platzhalter als Embedding-Endpunkt (Listen mit `…` gekürzt):

```console
$ obsidian vault-retrieval:related path=probe/Rosen.md limit=3 min-similarity=0.2 format=json
{"contract":1,"ok":true,"command":"vault-retrieval:related","effect":"none","paths":[],"data":{"note":"probe/Rosen.md","active_note":false,"limit":3,"min_similarity":0.2,"hits":[{"path":"probe/Tulpen.md","similarity":0.5999999856314382},{"path":"viele/N22.md","similarity":0.22360679507255554},…]}}

$ obsidian vault-retrieval:related path=probe/Rosen.md limit=2 min-similarity=0.2
2 notes related to probe/Rosen.md.
0.600  probe/Tulpen.md
0.224  viele/N22.md

$ obsidian vault-retrieval:search "query=Rosen Garten Beet" limit=3 min-similarity=0.2 format=json
{"contract":1,"ok":true,"command":"vault-retrieval:search","effect":"none","paths":[],"data":{"query":"Rosen Garten Beet","limit":3,"min_similarity":0.2,"hits":[{"path":"probe/Rosen.md","similarity":0.7745966460639764},{"path":"probe/Tulpen.md","similarity":0.5163977640426509},…]}}

$ obsidian vault-retrieval:reindex format=json
{"contract":1,"ok":false,"command":"vault-retrieval:reindex","error":{"code":"refused","message":"\"vault-retrieval:reindex\" runs only with the switch overwrite; it would do this: Would start a full reindex: 43 notes embedded again with stub-embed, the index files are overwritten.","hint":"Add overwrite to run it, or dry-run to get the preview as an ordinary answer."},"data":{"notes":43,"model":"stub-embed","planned":{"effect":"started","paths":[]}}}

$ obsidian vault-retrieval:reindex overwrite format=json
{"contract":1,"ok":true,"command":"vault-retrieval:reindex","effect":"started","paths":[],"data":{"notes":43,"model":"stub-embed"}}

$ obsidian vault-retrieval:reindex-cancel format=json
{"contract":1,"ok":true,"command":"vault-retrieval:reindex-cancel","effect":"changed","paths":[],"state_only":true,"data":{"done":0,"total":43}}

$ obsidian vault-retrieval:pause format=json
{"contract":1,"ok":true,"command":"vault-retrieval:pause","effect":"changed","paths":[],"state_only":true,"data":{"paused":true,"was_paused":false}}

$ obsidian vault-retrieval:search query=Rosen format=json
{"contract":1,"ok":false,"command":"vault-retrieval:search","error":{"code":"refused","message":"embedding is paused on this machine, so no query is sent","hint":"Run vault-retrieval:resume first."}}
```

## Verwandt

Bild-Transkription (Handschrift/Screenshots → Markdown) liegt im Schwester-Plugin **[image-to-markdown](https://github.com/johannes-kaindl/image-to-markdown)**.

Ist das Plugin **LLM Lab** installiert, meldet Vault Retrieval seine LLM-Aufrufe dorthin — Chat, Umformatieren und Smart Apply —, damit du nachlesen kannst, was rausging und was zurückkam. Fehlt das Plugin, wird nichts gemeldet; der Endpunkt-Testknopf ist bewusst ausgenommen.

## Mitwirken

Issues und Pull Requests gerne auf [Forgejo](https://git.jkaindl.de/jkaindl/vault-rag) (kanonisch; GitHub ist ein Mirror). Das Projekt ist testgetrieben — jede Änderung kommt mit Tests (`npm test`), größere Features laufen über brainstorming → Spec → Plan → TDD. Konventionen in [`AGENTS.md`](https://github.com/johannes-kaindl/vault-rag/blob/main/AGENTS.md).

## Lizenz

- **Code:** GNU Affero General Public License v3.0 oder später ([`LICENSE`](https://github.com/johannes-kaindl/vault-rag/blob/main/LICENSE)). Eine kommerzielle Dual-Lizenz gibt es auf Anfrage, falls die AGPL-Copyleft nicht passt — siehe [`LICENSING.md`](https://github.com/johannes-kaindl/vault-rag/blob/main/LICENSING.md).
- **Dokumentation & Texte:** Creative Commons Attribution-ShareAlike 4.0 ([`LICENSE-DOCS`](https://github.com/johannes-kaindl/vault-rag/blob/main/LICENSE-DOCS)).

Copyright © 2026 Johannes Kaindl.
