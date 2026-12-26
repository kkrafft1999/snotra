---
title: Eine Nachricht schreiben
description: Schick eine Nachricht ab, brich eine Antwort ab, häng einen Screenshot an, diktiere und sieh nach, was eine Anfrage kostet.
sidebar:
  order: 1
---

Alles, worum du Snotra bittest, geht über das Eingabefeld unten im Chat. Es zeigt außerdem Modell, Modus und die Größe der letzten Anfrage.

## Was du brauchst

Einen geöffneten Ordner und ein angebundenes Modell — siehe [Einen Ordner öffnen](../../getting-started/open-a-folder/) und [Ein Modell anbinden](../../getting-started/connect-a-model/).

## Eine Nachricht abschicken

1. Klick ins Eingabefeld und tipp deine Frage oder Aufgabe.
2. Drück `Enter`, um sie abzuschicken. Mit `Shift+Enter` beginnst du stattdessen eine neue Zeile.

Während Snotra antwortet, wird der Senden-Knopf zum Stopp-Knopf. Ein Klick darauf bricht die Antwort ab; was sie bis dahin getan hat, bleibt getan.

Auf eine bestimmte Datei verweist du mit `@`: [Auf eine Datei verweisen](../refer-to-a-file/).

## Einen Screenshot anhängen

1. Kopier ein Bild in die Zwischenablage — einen Screenshot zum Beispiel (`Cmd+Ctrl+Shift+4` unter macOS, das Snipping Tool unter Windows).
2. Klick ins Eingabefeld und füg es mit `Cmd+V` / `Strg+V` ein.

Das Bild erscheint über der Eingabezeile, mit Vorschau, Größe und einem Knopf zum Entfernen. Du kannst es mit einer Frage oder für sich allein abschicken. PNG, JPEG, GIF und WebP gehen (Gemini nimmt kein GIF, siehe unten), bis zu vier Bilder pro Nachricht und je 5 MB; größere Bilder werden vor dem Senden verkleinert.

Ob ein Bild mitgeht, hängt am Anbieter, nicht nur am Modell:

- *OpenAI* — ja.
- *OpenAI-kompatibel* — nur, wenn für den Eintrag unter *Einstellungen › Modelle und Schlüssel* *Bild-Anhänge erlauben* eingeschaltet ist. Sonst sagt Snotra, dass für diese Verbindung Bild-Anhänge ausgeschaltet sind.
- *Anthropic (Claude)* [seit 1.27] — ja.
- *Google (Gemini)* [seit 1.27] — ja, als PNG, JPEG oder WebP. Gemini nimmt kein GIF; Snotra sagt das, statt das Bild einzufügen.
- *Ollama (lokal)* [seit 1.27] — ja, wenn das Modell Bilder versteht, etwa `gemma3`, `qwen2.5vl` oder `llava`.

Die Übersicht je Anbieter steht unter [Modelle](../../customising/models/#die-anbieter).

Das Bild gehört zum Chat und ist wieder da, wenn du ihn aus dem Verlauf öffnest.

## Diktieren

1. Klick auf das Mikrofon im Eingabefeld oder drück `Cmd+D` (`Strg+D` unter Windows und Linux) und sprich.
2. Was du sagst, erscheint schon während des Sprechens im Eingabefeld, dort, wo der Cursor stand — grau und schräg, solange die Aufnahme läuft [seit 1.20]. Ein roter Pegel neben dem Mikrofon zeigt, dass es dich hört, eine Uhr, wie lange die Aufnahme schon läuft.
3. Ein Wort falsch verstanden? Korrigier es gleich: Ein Satz ist fertig, sobald du eine Pause machst, und ab dann kannst du ihn ändern, während du weitersprichst. Nur der Satz, in dem du gerade bist, lässt sich noch nicht bearbeiten.
4. Klick noch einmal auf das Mikrofon oder drück `Cmd+D` / `Strg+D`, um aufzuhören. Snotra schließt den letzten Satz ab, und alles wird zu normalem Text, den du ändern oder abschicken kannst.

![Das Eingabefeld während einer Aufnahme: getippt „Notiz für den Aussaatkalender:“ und dahinter, grau und schräg, die diktierten Sätze. Darunter das rote Mikrofon, ein Pegel, „Aufnahme läuft …“ und die Zeit.](screenshots/dictation.webp)

Während du diktierst, machen die Pillen neben dem Mikrofon und die Token-Anzeige der Aufnahme Platz; beim Stoppen kommen sie zurück. Schickst du die Nachricht ab, endet die Aufnahme, und was diktiert ist, geht mit. Das Kürzel steht auch im Menü, *Bearbeiten › Spracheingabe*.

Das Diktat nutzt die Spracherkennung von OpenAI: Die Aufnahme geht an OpenAI, und das sagt auch der Tooltip des Mikrofons. Es braucht einen OpenAI-Schlüssel unter *Einstellungen › Modelle und Schlüssel*, auch wenn der Chat bei einem anderen Anbieter läuft; OpenAI rechnet nach Minuten ab. Eine Aufnahme hört nach fünf Minuten von selbst auf; eine halbe Minute vorher sagt es die Zeile neben dem Mikrofon.

Ist der Live-Text nicht zu haben — weil ein Netzwerk die Verbindung sperrt, zum Beispiel —, läuft die Aufnahme ohne ihn weiter, und der Text kommt beim Stoppen. Woran du das erkennst und was du tun kannst: [Wenn das Diktat nicht klappt](../../troubleshooting/voice-input/).

## Sehen, was eine Anfrage kostet

Neben dem Senden-Knopf zeigt das Eingabefeld die Größe der letzten Anfrage in Tokens: alles, was das Modell bekommen hat — das Gespräch, die Anweisungen, die Beschreibungen der Tools. Ein Klick darauf zeigt, woraus sie besteht: jeden Skill, die Tools, den Rest der Anweisungen und das Gespräch. Die Summe ist die Zahl des Anbieters. [seit 1.40] Das Gespräch ebenso, soweit Snotra es zählen konnte: Zwischen zwei Anfragen eines Chats ist der Unterschied in der Zahl des Anbieters genau das, was das Gespräch gewachsen ist. Die übrigen Teile — Anweisungen, Skills, Tools — sind aus ihrer Länge geschätzt. Der Hinweis unter der Aufschlüsselung sagt, welche Zahlen gezählt sind und wie viel des Gesprächs noch geschätzt ist, etwa was schon im Chat stand, als Snotra gestartet wurde.

## Entscheiden, wie viel vom Gespräch mitreist

[seit 1.38] Nicht jede Nachricht eines langen Chats geht mit jeder Anfrage hinaus. Snotra hält dafür ein Budget, und ist es voll, bleiben die ältesten Nachrichten zurück — der Chat selbst behält jede von ihnen, nur die Anfrage wird kleiner.

[seit 1.41] Mit einem Cloud-Modell bleiben sie nicht mehr einfach zurück: Das Modell des Chats verdichtet sie zu einer Zusammenfassung, und die geht an ihrer Stelle hinaus — das Ziel des Chats, was entschieden wurde und warum, die Namen, Pfade und Zahlen, um die es ging, was noch offen ist. Während sie entsteht, sagt die Statuszeile der Antwort *Verdichte frühere Nachrichten …*. Im Chat markiert eine Linie, wo die Zusammenfassung endet, etwa *24 frühere Nachrichten verdichtet*; ein Klick darauf zeigt die Zusammenfassung, die das Modell jetzt bekommt. Die nächsten Anfragen nehmen sie wieder, und fallen weitere Nachrichten heraus, wird sie ergänzt statt neu geschrieben. Die Zusammenfassung ist eine eigene Anfrage und zählt zu den Kosten des Chats. Lässt sie sich nicht schreiben, bleiben die ältesten Nachrichten wie bisher zurück, und der Zähler sagt das. Ein Modell auf dem eigenen Rechner lässt sie weiter zurück: Verdichten hieße dort, den ganzen Anfang noch einmal zu lesen, und das dauert Minuten.

Der Zähler sagt, wie voll das Budget ist: *25 K / 200 K*. [seit 1.40] Die erste Zahl ist die Zählung des Anbieters für die letzte Anfrage, wann immer er eine meldet; eine Schätzung ist in der Aufschlüsselung mit *≈* markiert. Ab drei Vierteln wechselt er die Farbe und sagt, dass es knapp wird; ab neun Zehnteln sagt er, dass das Budget fast voll ist.

1. Klick auf den Zähler. Oben steht *Budget für den Verlauf*, mit einem Balken für die letzte Anfrage; die Aufschlüsselung darunter ist zugeklappt.
2. Wähl eine Stufe: 50 K, 100 K, 200 K oder 500 K Tokens. Die kleineren Stufen halten jede Anfrage schlank; 500 K ist für eine sehr lange Sitzung mit einem Cloud-Modell.
3. Die Stufe gilt für diesen Chat, ab der nächsten Anfrage. Nichts, was schon draußen war, geht noch einmal hinaus.
4. Der Zähler zeigt das neue Budget sofort, gemessen an dem, was die letzte Anfrage mitgenommen hat. Eine kleinere Stufe kann ihn gleich voll zeigen: Die nächste Anfrage verdichtet dann die ältesten Nachrichten oder lässt sie, mit einem Modell auf dem eigenen Rechner, zurück.

Ein Chat, für den du nie ein Budget gesetzt hast, folgt dem Standard: [seit 1.40.1] 200 K bei einem Anbieter im Netz, bei einem Modell auf dem eigenen Rechner ein viel kleinerer, 10 K. Eine eigene Zahl für alle Chats setzt du in `ui-preferences.json`; siehe [Dateien und Ordner](../../reference/files-and-folders/).

Ein größeres Budget heißt ein größerer Prompt, und ein größerer Prompt kostet bei einem Cloud-Anbieter mehr: [Sehen, was ein Chat kostet](../chat-cost/).

## Wenn es nicht klappt

- **Der Senden-Knopf bleibt gesperrt.** Es ist kein Modell angebunden, oder dem angebundenen fehlt sein Schlüssel: siehe [Ein Modell anbinden](../../getting-started/connect-a-model/).
- **Ein Bild einzufügen, zeigt nur einen Hinweis.** Das Modell dieses Chats nimmt keine Bilder. Wechsle zu einem, das es tut — [Das Modell wechseln](../model-and-reasoning/) —, oder schalte *Bild-Anhänge erlauben* für einen OpenAI-kompatiblen Server ein, dessen Modell Bilder versteht.
- **Ein Ollama-Modell geht nicht auf das Bild ein.** Nicht jedes Ollama-Modell versteht Bilder. `ollama show <Modell>` führt bei denen, die es tun, *vision* unter *Capabilities*; wechsle zu einem davon — [Das Modell wechseln](../model-and-reasoning/).
- **Ein GIF wird abgelehnt, solange Gemini aktiv ist.** Gemini nimmt PNG, JPEG und WebP, aber kein GIF. Speichere das Bild als PNG oder wechsle das Modell. Hing das GIF schon an, bevor du zu Gemini gewechselt hast, sagt Snotra es beim Senden; entferne das Bild und schick die Nachricht noch einmal.
- ***Nicht gesendet*** neben dem Senden-Knopf. In Snotra ist etwas schiefgegangen, bevor die Nachricht losging. Text und Bilder stehen wieder im Eingabefeld; schick sie noch einmal ab. Passiert das wiederholt, drück direkt danach `Cmd+Shift+D` / `Ctrl+Shift+D` und häng das Ergebnis an einen Bericht: [Logs finden und ein Problem melden](../../troubleshooting/logs-and-reports/).
- ***Kein OpenAI-Key hinterlegt (die Spracheingabe braucht einen).*** Das Diktat braucht einen OpenAI-Schlüssel, auch wenn der Chat bei einem anderen Anbieter läuft. Ohne ihn geht das Mikrofon gar nicht erst an.
- **Das Diktat zeigt beim Sprechen keinen Text, oder gar keinen.** Siehe [Wenn das Diktat nicht klappt](../../troubleshooting/voice-input/).
