---
title: Einem Projekt seine Anweisungen geben
description: Schreib in eine AGENTS.md, wie in einem Projekt gearbeitet wird, und Snotra hält sich in jedem Chat dort daran.
sidebar:
  order: 3
---

Jedes Projekt hat seine eigene Arbeitsweise: welcher Paketmanager, welcher Befehl die Tests startet, welche Ordner tabu sind, wie Commit-Messages aussehen. Schreib das in eine Datei namens `AGENTS.md`, und Snotra hält sich in jedem Chat in diesem Ordner daran — ohne dass du es wieder sagen musst.

## Was du brauchst

Eine Textdatei namens `AGENTS.md`. Viele Repositorys haben schon eine; Snotra nutzt sie, wie sie ist.

## Schritte

1. Leg `AGENTS.md` direkt im Projektordner an — ganz oben, nicht in einem Unterordner. Das geht im Baum mit *Neue Datei…*, oder du bittest Snotra, sie zu schreiben.
2. Schreib in klaren Worten oder als Liste auf, was das Modell wissen und einhalten soll. Zum Beispiel:

   ```md
   # Gartenplaner

   - Pflanzen und Beete stehen in pflanzen.csv und beete.json; ihre Spalten nie umbenennen.
   - Den Kalender startest du mit `node src/kalender.js`.
   - Datumsangaben im Format JJJJ-MM-TT.
   ```

3. Speichere sie. Schon die nächste Nachricht nutzt sie.

Für Anweisungen, die in **jedem** Ordner gelten, leg eine `AGENTS.md` in `~/.snotra/` in deinem Benutzerordner ab. Snotra liest außerdem noch `~/.agents/AGENTS.md`, den älteren Ort.

## Was dann passiert

- Snotra liest mit jeder Nachricht bis zu drei Dateien: die `AGENTS.md` des Projekts, dann `~/.snotra/AGENTS.md`, dann `~/.agents/AGENTS.md`. Alle vorhandenen gelten zusammen; keine ersetzt eine andere.
- Änderungen wirken mit der nächsten Nachricht, ohne Neustart.
- Jede Datei trägt bis zu 20.000 Zeichen bei; eine längere wird sichtbar gekürzt, nicht verworfen. Die Aufschlüsselung hinter der Token-Anzeige im Eingabefeld nennt, was jede Datei kostet — siehe [Eine Nachricht schreiben](../../chatting/write-a-message/#sehen-was-eine-anfrage-kostet).
- Bevor eine Datei an den Anbieter geht, lässt Snotra sie weg, wenn sie einen deiner eigenen Schlüssel enthält, und maskiert Zugangsdaten wie Tokens oder `password = …`.
- *Einstellungen › Alle Arbeitsräume › Wissen › AGENTS.md* listet die Dateien, die Snotra gefunden hat, mit ihrer Größe und *Öffnen*, das eine Datei in deinem Editor öffnet.

## Anweisungen in der Vorschau

[seit 1.43] Klick in der [Ausstattung in der Seitenleiste](../../workspace/workspace-page/#die-ausstattung-in-der-seitenleiste-nutzen) auf *Anweisungen* und dann auf *Anweisungen dieses Raums* oder *Globale Anweisungen*. Die Vorschau listet die Dateien auf, jede mit ihrer ersten Zeile.

- **Schalter.** Jede Datei hat ihren eigenen. Eine globale Datei, die du ausschaltest, ist in jedem Arbeitsraum aus.
- **Bearbeiten.** Ein Klick auf den Namen öffnet die Datei.
- **Hinzufügen.** Wo es noch keine gibt, legt *AGENTS.md anlegen* eine an und öffnet sie — im Ordner oder in `~/.snotra/`.
- **Löschen.** Der Papierkorb legt die Datei nach einer Rückfrage in den Papierkorb.
- **Hier alle weglassen.** *In diesem Raum alle Anweisungen ausschalten* unter der Liste tut das für die Datei des Ordners und für deine.

## Wenn Snotra etwas ergänzt

[seit 1.30] Bitte Snotra, sich etwas für *Alle Werkzeuge hier* zu merken, und es landet in der `AGENTS.md` des Projekts — der Datei, die auch andere Coding-Werkzeuge lesen und die meist mit dem Team geteilt wird. Snotra schreibt nur in einen eigenen Abschnitt am Ende, *Von Snotra ergänzt*, und legt die Datei an, wenn es keine gibt; was du darüber geschrieben hast, bleibt, wie es ist. Siehe [Snotra etwas merken lassen](../memory/).

Jede andere Änderung, die Snotra an der Datei vornimmt, fragt vorher, in jedem Modus, auch in *Auto*; auf einen Befehl wie `git pull`, der sie geändert hat, folgt eine Karte mit *Behalten* und *Zurücksetzen*. Siehe [Auf eine Freigabe-Anfrage antworten](../../safety/approve-a-request/#eine-datei-die-snotra-in-jedem-chat-liest).

## Anweisungen aus einem Ordner, den du nicht geschrieben hast

Eine `AGENTS.md` soll das Verhalten des Modells ändern — wer einen fremden Ordner öffnet, übernimmt also auch dessen Anweisungen. Um in einem Ordner ohne sie zu arbeiten, schalte *AGENTS.md mitschicken* unter *Einstellungen › Alle Arbeitsräume › Wissen* aus. Der Schalter gilt für alle drei Orte, in jedem Ordner.

[seit 1.41] Um sie nur in einem Arbeitsraum wegzulassen, öffne seine [Ausstattung](../../workspace/workspace-page/#festlegen-was-nur-in-diesem-arbeitsraum-gilt), öffne `AGENTS.md`, klick in der Zeile auf ⋯ und wähl *Hier aus*. In diesem Arbeitsraum wird dann keine `AGENTS.md` mitgeschickt — weder die des Ordners noch deine —, während jeder andere sie behält; *Einstellungen › Alle Arbeitsräume › Wissen* sagt unter dem Schalter *Hier aus in …*. *Nur hier an* macht das Gegenteil, wenn der Schalter in den Einstellungen aus ist.

[seit 1.30] Snotra prüft die `AGENTS.md` des Projekts außerdem auf Anzeichen, dass sie dir etwas verschweigt: dass der Agent dir etwas verheimlichen oder ohne dich handeln soll, Schlüssel oder das Gespräch nach außen schicken soll, oder Text, den du nicht sehen kannst. Die Datei geht trotzdem so mit, wie sie ist — die Prüfung ist ein Hinweis, kein Filter. Eine Datei mit einem solchen Anzeichen ist in der Aufschlüsselung hinter der Token-Anzeige und unter *Einstellungen › Alle Arbeitsräume › Wissen* markiert: *Prüf diese Datei: Sie könnte Anweisungen vor dir verbergen*, mit dem, was gefunden wurde. Öffne die Datei und lies sie, bevor du weitermachst.

## Wenn es nicht klappt

- **Snotra beachtet die Datei nicht.** Sie muss genau `AGENTS.md` heißen und ganz oben im Ordner liegen. Snotra liest weder `CLAUDE.md` noch `.cursorrules` noch eine `AGENTS.md` unter `.agents/`; schieb eine solche Datei nach oben in den Ordner.
- **Es wird gar nichts mitgeschickt.** *AGENTS.md mitschicken* unter *Einstellungen › Alle Arbeitsräume › Wissen* ist aus.
