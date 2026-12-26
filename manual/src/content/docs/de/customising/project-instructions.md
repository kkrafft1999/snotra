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

Für Anweisungen, die in **jedem** Ordner gelten — eine Rolle, ein Ton, feste Regeln —, leg eine `AGENTS.md` in `~/.snotra/` in deinem Benutzerordner ab. Snotra liest außerdem noch `~/.agents/AGENTS.md`, den älteren Ort.

## Was dann passiert

- Snotra liest mit jeder Nachricht bis zu drei Dateien: die `AGENTS.md` des Projekts, dann `~/.snotra/AGENTS.md`, dann `~/.agents/AGENTS.md`. Alle vorhandenen gelten zusammen; keine ersetzt eine andere.
- Änderungen wirken mit der nächsten Nachricht, ohne Neustart.
- Jede Datei trägt bis zu 20.000 Zeichen bei; eine längere wird sichtbar gekürzt, nicht verworfen. Die Aufschlüsselung hinter der Token-Anzeige im Eingabefeld nennt, was jede Datei kostet — siehe [Eine Nachricht schreiben](../../chatting/write-a-message/#sehen-was-eine-anfrage-kostet).
- Bevor eine Datei an den Anbieter geht, lässt Snotra sie weg, wenn sie einen deiner eigenen Schlüssel enthält, und maskiert Zugangsdaten wie Tokens oder `password = …`.

## Sie in der Ausstattung sehen und bearbeiten

[seit 1.43] Die `AGENTS.md` ist der erste Eintrag unter *Regeln* in der [Ausstattung](../../workspace/workspace-page/#die-ausstattung-in-der-seitenleiste-nutzen): die des Ordners unter *Dieser Raum*, deine eigene unter *Global*.

- **Bearbeiten.** Klick auf den Namen; die Datei öffnet sich in der Vorschau.
- **Hinzufügen.** Wo es noch keine gibt, legt *AGENTS.md anlegen* eine an und öffnet sie — im Ordner oder in `~/.snotra/`.
- **Herausnehmen.** Der Papierkorb fragt: *Nicht mehr benutzen* lässt die Datei, wo sie ist, unten unter *Nicht benutzt*; *In den Papierkorb* legt sie in den Papierkorb deines Systems.
- **In einem Raum auf deine eigene verzichten.** Schalte dort *Globale Regeln mitnutzen* aus. Das gilt für deine eigenen Regeln und deine eigene `AGENTS.md`.

## Was aus dem System-Prompt geworden ist

[seit 1.43] Das Feld *System-Prompt* in den Einstellungen gibt es nicht mehr. Hattest du dort etwas geschrieben, hat Snotra es einmalig in deine globale `AGENTS.md` (`~/.snotra/AGENTS.md`) übernommen, unter das, was dort schon stand, und sagt das in einem Hinweis. Du findest und bearbeitest es unter *Ausstattung › Global › Regeln*. Es gilt in jedem Arbeitsraum, der die globalen Regeln mitnutzt.

*Rückgängig* am Hinweis holt es zurück, solange niemand die Datei geändert hat. Der Prompt wirkt dann wie vorher und steht unter *Ausstattung › Global › Regeln* als *Dein früherer System-Prompt*, mit *In die AGENTS.md übernehmen*. Dort steht er auch, wenn du die globale `AGENTS.md` ausgeschaltet hattest.

## Wenn Snotra etwas ergänzt

[seit 1.30] Bitte Snotra, sich etwas für *Alle Werkzeuge hier* zu merken, und es landet in der `AGENTS.md` des Projekts — der Datei, die auch andere Coding-Werkzeuge lesen und die meist mit dem Team geteilt wird. Snotra schreibt nur in einen eigenen Abschnitt am Ende, *Von Snotra ergänzt*, und legt die Datei an, wenn es keine gibt; was du darüber geschrieben hast, bleibt, wie es ist. Siehe [Snotra etwas merken lassen](../memory/).

Jede andere Änderung, die Snotra an der Datei vornimmt, fragt vorher, in jedem Modus, auch in *Auto*; auf einen Befehl wie `git pull`, der sie geändert hat, folgt eine Karte mit *Behalten* und *Zurücksetzen*. Siehe [Auf eine Freigabe-Anfrage antworten](../../safety/approve-a-request/#eine-datei-die-snotra-in-jedem-chat-liest).

## Anweisungen aus einem Ordner, den du nicht geschrieben hast

Eine `AGENTS.md` soll das Verhalten des Modells ändern — wer einen fremden Ordner öffnet, übernimmt also auch dessen Anweisungen. [seit 1.43] Um in einem Ordner ohne sie zu arbeiten, öffne *Ausstattung › Regeln*, klick bei `AGENTS.md` auf den Papierkorb und wähl *Nicht mehr benutzen*. Die Datei bleibt, wo sie ist, und nur dieser Arbeitsraum verzichtet auf sie.

[seit 1.30] Snotra prüft die `AGENTS.md` des Projekts außerdem auf Anzeichen, dass sie dir etwas verschweigt: dass der Agent dir etwas verheimlichen oder ohne dich handeln soll, Schlüssel oder das Gespräch nach außen schicken soll, oder Text, den du nicht sehen kannst. Die Datei geht trotzdem so mit, wie sie ist — die Prüfung ist ein Hinweis, kein Filter. Eine Datei mit einem solchen Anzeichen ist in der Aufschlüsselung hinter der Token-Anzeige und unter *Ausstattung › Regeln* markiert: *Prüf diese Datei: Sie könnte Anweisungen vor dir verbergen*, mit dem, was gefunden wurde. Öffne die Datei und lies sie, bevor du weitermachst.

## Wenn es nicht klappt

- **Snotra beachtet die Datei nicht.** Sie muss genau `AGENTS.md` heißen und ganz oben im Ordner liegen. Snotra liest weder `CLAUDE.md` noch `.cursorrules` noch eine `AGENTS.md` unter `.agents/`; schieb eine solche Datei nach oben in den Ordner.
- **Die Datei wird nicht mitgeschickt.** Sieh unter *Ausstattung › Regeln* nach: Steht sie unter *Nicht benutzt*, klick auf *Hinzufügen*. Gibt es dort einen Schalter *AGENTS.md, die dieses Raums und die globale*, wurde sie in einer früheren Version ausgeschaltet; schalte sie ein.
- **Deine eigenen Anweisungen fehlen in einem Arbeitsraum.** *Globale Regeln mitnutzen* ist dort aus.
