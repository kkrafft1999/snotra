---
title: Deine Modelle verwalten
description: Halte mehrere Modelle nebeneinander, binde einen Server mit OpenAI-kompatibler Schnittstelle an und bearbeite, verstecke oder entferne einen Eintrag.
sidebar:
  order: 2
---

*Einstellungen › Modelle* enthält jedes Modell, mit dem Snotra chatten kann: Cloud-Modelle mit deinem eigenen Schlüssel und Modelle auf deinem Rechner oder auf einem Server deiner Organisation, nebeneinander. Pro Chat wählst du eines.

Das erste richtest du unter [Ein Modell anbinden](../../getting-started/connect-a-model/) ein. Hier geht es darum, mehrere zu führen.

## Was du brauchst

Für jedes Modell entweder einen Schlüssel seines Anbieters oder die Adresse eines Servers, auf dem es läuft.

## Die Liste

![Einstellungen › Modelle mit drei Einträgen — OpenAI · gpt-5-mini, OpenAI · gpt-5 und LM Studio · qwen3-coder mit seiner Serveradresse —, jeder mit Stift, Schalter und Papierkorb, oben der Knopf „Modell hinzufügen“.](screenshots/models-list.webp)

Jede Zeile ist ein Eintrag: ein Anbieter mit einem Modell. Jede Zeile hat

- einen **Stift** zum Bearbeiten — der Dialog heißt dann *Modell bearbeiten*, und *Änderungen übernehmen* ersetzt die Zeile;
- einen **Schalter**, der entscheidet, ob der Eintrag im Modell-Menü des Chats erscheint, damit du ein Modell behalten kannst, ohne es anzubieten;
- einen **Papierkorb** zum Entfernen.

Änderungen wirken, wenn du unten in den Einstellungen auf *Übernehmen* klickst.

## Die Anbieter

| Anbieter | Zugang | Bilder | Gut zu wissen |
| --- | --- | --- | --- |
| *OpenAI* | API-Schlüssel | Ja | GPT-5 und neuer, mit Bildern und Reasoning-Stufen. Ein Schlüssel für alle OpenAI-Einträge. |
| *Anthropic (Claude)* | API-Schlüssel | Ja [seit 1.27] | Ein Schlüssel für alle Anthropic-Einträge. Reasoning-Stufen für die Modelle, die nachdenken — [welche](../../chatting/model-and-reasoning/#welche-modelle-stufen-haben). |
| *Google (Gemini)* | API-Schlüssel | Ja, PNG, JPEG und WebP — kein GIF [seit 1.27] | Ein Schlüssel für alle Google-Einträge. Reasoning-Stufen ab Gemini 2.5. |
| *Ollama (lokal)* | Server-URL | Ja, mit einem Modell, das Bilder versteht [seit 1.27] | Die eigene Schnittstelle von Ollama, standardmäßig `http://localhost:11434`. Reasoning-Stufen für gpt-oss, aus und an für andere nachdenkende Modelle. |
| *OpenAI-kompatibel* | Server-URL, Schlüssel optional | Wenn für den Eintrag *Bild-Anhänge erlauben* eingeschaltet ist | Alles andere mit einer Schnittstelle nach OpenAI-Muster. Jeder Eintrag hat seine eigene Adresse, seinen eigenen Schlüssel und Namen. Reasoning-Stufen, wenn für den Eintrag *Reasoning-Level anbieten* eingeschaltet ist. |
| *Claude Code (deine Installation)* | Deine Anmeldung bei Claude Code | Ja | [seit 1.34] Experimentell. Nutzt das Claude Code, das du installiert hast, über dein eigenes Claude-Abo — ohne Schlüssel. Siehe [Claude Code über dein Claude-Abo nutzen](#claude-code-über-dein-claude-abo-nutzen). |

## Einen Server mit OpenAI-kompatibler Schnittstelle anbinden

LM Studio, MLX-LM, llama.cpp, vLLM, ein Gateway deiner Organisation oder ein Router-Dienst wie OpenRouter:

1. Klick auf *Modell hinzufügen* und wähle unter *Anbieter* den Eintrag *OpenAI-kompatibel*.
2. Wähle unter *Vorlage* die Art des Servers. Sie füllt *Server-URL* und *API-Stil* aus; alles bleibt änderbar, und die Vorlage selbst wird nicht gespeichert. Für alles, was nicht aufgeführt ist, wählst du *Eigener Endpunkt*.
3. Gib dem Eintrag einen *Anzeigenamen*, wenn du mehrere Server nutzt — er unterscheidet sie im Menü.
4. Füll aus, was dein Server braucht (siehe unten), und klick dann auf *Modelle laden* oder tipp den Modellnamen.
5. Klick auf *Übernehmen* und dann unten in den Einstellungen noch einmal auf *Übernehmen*.

![Der Dialog „Modell hinzufügen“ für einen OpenAI-kompatiblen Server: Anbieter OpenAI-kompatibel, Vorlage LM Studio, Anzeigename LM Studio, Server-URL http://localhost:1234/v1, ein leeres Feld für den API-Schlüssel, zusätzliche Header und der API-Stil „Nur Chat Completions“.](screenshots/add-compatible.webp)

| Feld | Wofür es da ist |
| --- | --- |
| *Server-URL* | Die Wurzel der Schnittstelle, zum Beispiel `http://localhost:1234/v1`. |
| *API-Schlüssel* | Optional. Für einen Server auf deinem Rechner leer lassen; dann geht kein `Authorization`-Header hinaus. |
| *Zusätzliche Header* | Ein `Name: Wert` pro Zeile, für ein Gateway-Token oder einen Mandanten-Header. Verschlüsselt gespeichert wie ein Schlüssel und nicht mehr angezeigt. |
| *API-Stil* | *Nur Chat Completions* passt zu fast jedem Server. Wähle den mit `/responses` nur, wenn der Dienst ihn anbietet; Snotra fällt sonst einmal zurück. |
| *TLS-Zertifikat ignorieren (insecure)* | Nur für ein selbst signiertes oder internes Zertifikat, dem du vertraust. |
| *Modell* | Der Modellname, wie der Server ihn kennt. Tipp ihn ein oder klick auf *Modelle laden*: [seit 1.29.1] Der Pfeil am Ende des Felds öffnet dann die ganze Liste, egal welcher Name schon drinsteht, und Tippen grenzt die Liste ein. Per Tastatur öffnet ↓ sie, Enter übernimmt das markierte Modell, Esc schließt die Liste. Ein Name, der nicht in der Liste steht, gilt trotzdem. |
| *Tools mitschicken* | Standardmäßig an. Schalte es für einen Server aus, der an Tool-Beschreibungen scheitert — dann bleibt es ein reiner Chat, ohne Dateien und Befehle. [seit 1.24] Solange so ein Modell gewählt ist, steht in der Pille neben dem Eingabefeld *Keine Tools*. |
| *Bild-Anhänge erlauben* | Standardmäßig aus. Schalte es nur ein, wenn das Modell Bilder versteht. |
| *Reasoning-Level anbieten* | [seit 1.27.2] Standardmäßig aus. Schalte es ein, wenn der Server eine Reasoning-Stufe annimmt — vLLM, OpenRouter oder LM Studio und llama.cpp mit gpt-oss. Das Modell-Menü des Chats bietet dann für diesen Eintrag `low`, `medium` und `high` an, und Snotra schickt die Stufe als `reasoning_effort` (Chat Completions) oder `reasoning.effort` (Responses) mit. Ist es aus, geht nichts mit. Siehe [Modell oder Reasoning-Stufe wechseln](../../chatting/model-and-reasoning/). |
| *Max. Ausgabe-Tokens* | [seit 1.21.1] Standardmäßig leer: Der Server entscheidet, wie lang eine Antwort werden darf. Trag eine Zahl ein, wenn Antworten zu früh abbrechen oder ein Modell gar nicht aufhört. Snotra schickt sie mit jeder Anfrage mit, als `max_tokens` (Chat Completions) oder `max_output_tokens` (Responses). |

Schlüssel und zusätzliche Header gehen nur an die Adresse, mit der sie gespeichert wurden. Änderst du die Adresse, gib den Schlüssel neu ein.

## Claude Code über dein Claude-Abo nutzen

[seit 1.34] Hast du Claude Code installiert und mit einem Claude-Abo angemeldet, kann Snotra darüber chatten statt über einen API-Schlüssel. Dieser Anbieter ist **experimentell**.

### Was du brauchst

- Claude Code auf diesem Rechner, angemeldet: Starte `claude` einmal im Terminal und melde dich dort an. Snotra meldet dich nie selbst an.
- Ein Claude-Abo, das Claude Code enthält.

### Schritte

1. Klick auf *Modell hinzufügen* und wähle unter *Anbieter* *Claude Code (deine Installation)*. Der Dialog sagt, was die Nutzung bedeutet.
2. Klick auf *Modelle laden*. Snotra prüft, ob Claude Code da und angemeldet ist, und bietet dann `fable`, `opus`, `sonnet` und `haiku` an — Claude Code wählt jeweils das aktuelle Modell der Familie.
3. Klick auf *Übernehmen*, dann unten in den Einstellungen auf *Übernehmen*.

### Was dann passiert

- Snotra startet für jeden Chat dein eigenes, unverändertes Claude Code im Hintergrund. Es liest keine Anmeldedaten von Claude Code; die Anmeldung bleibt bei Claude Code.
- Die eigenen Tools von Claude Code bleiben ausgeschaltet. Es arbeitet nur mit Snotras Tools, also gelten dein [Berechtigungsmodus](../../safety/tools-and-security/), deine Freigaben und die [Sandbox](../../safety/sandbox/) genau wie bei jedem anderen Anbieter.
- Claude Code legt für diese Chats keine eigenen Sitzungen an.
- Die Nutzung zählt auf dein Claude-Abo, und es gelten Anthropics Bedingungen für dieses Abo. Die Kostenansicht des Chats zeigt *Über dein Abo abgedeckt – keine API-Rechnung.*
- Die Reasoning-Stufen `low` bis `max` gehen als Effort-Stufe an Claude Code.

### Was beim Modell ankommt

Claude Code ist nur der Zugang: Das Modell ist Claude, und die Anweisungen kommen von Snotra.

- **Snotras Anweisungen ersetzen die von Claude Code.** Das Modell bekommt denselben System-Prompt, den Snotra jedem anderen Anbieter gibt; der eigene System-Prompt von Claude Code wird nicht mitgeschickt. Deine Einstellungen, Hooks, Skills, Subagenten und `CLAUDE.md`-Dateien von Claude Code werden ebenfalls nicht geladen.
- **Nur Snotras Tools,** mit unveränderten Beschreibungen. Ihre Namen tragen das Präfix `mcp__snotra__`, zum Beispiel `mcp__snotra__read_file_text`.
- **Ein kurzer Block, den Claude Code immer ergänzt.** Claude Code setzt in jede Unterhaltung ein paar Zeilen eigenen Kontext, und Snotra kann sie nicht abschalten:
  - das heutige Datum sowie Name und Wissensstand des Modells;
  - das Betriebssystem, die Shell und den temporären Ordner, in dem Snotra Claude Code startet — nicht deinen Arbeitsordner —, samt der Angabe, ob er ein Git-Repository ist;
  - die E-Mail-Adresse deines Claude-Kontos, mit dem Hinweis, sie vertraulich zu behandeln;
  - zwei allgemeine Sicherheitshinweise: zum Umgang mit heruntergeladenen Dateien und zum Senden von Werten mit `curl`;
  - wenn Snotra Tools anbietet, ein paar allgemeine Hinweise zu ihrer Nutzung, etwa unabhängige Tools gleichzeitig aufzurufen.

  Zusammen sind das etwa 600 Token, mit Tools etwa 1.000. Der Block geht mit jeder Anfrage mit und zählt wie der Rest des Chats auf dein Abo. Geprüft mit Claude Code 2.1; eine spätere Version kann den Block ändern.

### Wenn es nicht klappt

| Meldung | Was du tun kannst |
| --- | --- |
| *Claude Code wurde auf diesem Rechner nicht gefunden* | Installiere Claude Code, starte `claude` einmal im Terminal und klick dann noch einmal auf *Modelle laden*. |
| *Claude Code ist nicht angemeldet* | Starte `claude` im Terminal und melde dich an. |
| *Das Nutzungslimit deines Claude-Abos ist erreicht* | Warte bis zur genannten Uhrzeit oder stell den Chat auf ein anderes Modell um. |
| *Claude Code meldet einen Fehler* oder *wurde unerwartet beendet* | Die Meldung enthält die Worte von Claude Code. Bei einer veralteten Version hilft ein Update (`claude update`). |

## Was dann passiert

Die Einträge erscheinen im Modell-Menü des Chats, in der Reihenfolge der Liste. Schlüssel und Header liegen verschlüsselt auf diesem Rechner und werden nicht mehr angezeigt — lass das Feld leer, um zu behalten, was gespeichert ist, oder entferne es mit dem Papierkorb neben dem Feld.

Ein Server gilt als lokal, wenn seine Adresse `localhost`, `127.0.0.x` oder `::1` ist oder auf `.local` endet. Snotra wartet dann länger auf seine Modellliste und schickt mit jeder Anfrage einen kürzeren Teil des Gesprächs.

## Wenn es nicht klappt

- **Die Modellliste bleibt leer.** Bei einem OpenAI-kompatiblen Server kein Fehler: Die Zeile unter dem Feld sagt warum, und ein getippter Name funktioniert genauso.
- ***… steht schon in der Liste.*** Anbieter und Modell stehen schon in der Liste, unter dem Namen aus der Meldung; bearbeite stattdessen diese Zeile. Die Ausnahme ist ein Eintrag, dem nur der Schlüssel fehlt: Fügst du ihn mit Schlüssel noch einmal hinzu, wird er ergänzt.
- ***Die Antwort wurde abgeschnitten: Das Modell hat seine Ausgabegrenze erreicht.*** Der Server hat die Antwort an seiner Ausgabegrenze gestoppt, und viele lokale Server setzen eine kleine. Erhöhe *Max. Ausgabe-Tokens* für diesen Eintrag; ein paar Tausend reichen meist.
- ***Gib eine ganze Zahl von 1 bis 1.000.000 ein*** unter *Max. Ausgabe-Tokens*: Das Feld nimmt nur Ziffern oder gar nichts, und der Dialog bleibt offen, bis der Wert passt.
- ***Der Server hat das Reasoning-Level … nicht angenommen.*** Der Server hat die Stufe abgelehnt; seine eigenen Worte stehen in der Meldung dahinter. Wähle im Modell-Menü eine andere Stufe — manche Modelle nehmen nur einige davon — oder schalte *Reasoning-Level anbieten* für den Eintrag aus, wenn der Server gar keine nimmt.
- **Ein Modell antwortet immer nur mit Text.** Entweder ist *Tools mitschicken* aus — die Pille neben dem Eingabefeld zeigt dann *Keine Tools* —, oder das Modell kann keine Tools benutzen. Snotra braucht Tools, um Dateien zu lesen und zu ändern.
