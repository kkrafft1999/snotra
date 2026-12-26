---
title: Snotra Regeln geben
description: Schreib Regeldateien — „wenn das passiert, mach das" —, an die sich Snotra in diesem Projekt oder überall hält, immer oder wenn sie greifen.
sidebar:
  order: 4.5
---

[seit 1.30] Eine Regel sagt, was in einer Situation zu tun ist: *Wenn du eine Commit-Nachricht schreibst, schreib sie auf Englisch.* Snotra hält Regeln in **Regeldateien** fest — kleinen Markdown-Dateien, die es mit jeder Nachricht liest und befolgt, sobald die Situation eintritt, in diesem Projekt oder in jedem Ordner.

Eine Tatsache gehört ins [Gedächtnis](../memory/), ein Ablauf Schritt für Schritt in einen [Skill](../write-a-skill/). Eine Regel liegt dazwischen: Sie ist nichts, was stimmt, und keine ganze Aufgabe — sie ist eine Bedingung und was dann zu tun ist.

## Was du brauchst

Einen Texteditor. Für Regeln eines Projekts einen geöffneten Ordner.

## Schritte

1. Leg einen Ordner `rules` an und darin eine Datei, deren Name der Name der Regel ist — Kleinbuchstaben, Ziffern und Bindestriche, mit der Endung `.md`:
   - für dieses Projekt: `.agents/rules/commit-messages.md` im geöffneten Ordner,
   - für jeden Ordner: `~/.snotra/rules/commit-messages.md` in deinem Benutzerordner.
2. Schreib oben hin, wann die Regel greift, und darunter die Regel:

   ```markdown
   ---
   description: Wenn du eine Commit-Nachricht schreibst
   ---

   - Schreib sie auf Englisch, im Imperativ.
   - Verknüpf das Issue mit „Closes #…".
   ```

3. Für eine Regel, deren Bedingung immer gilt — *wenn du mir antwortest, antworte auf Deutsch* —, ergänze `always: true` unter der Beschreibung.

Ab der nächsten Nachricht gilt die Regel.

Du musst die Datei nicht selbst schreiben: Bitte Snotra, sich eine Regel zu merken — *merk dir: wenn du eine Commit-Nachricht schreibst, schreib sie auf Englisch* —, und es schlägt die Regeldatei, ihre Beschreibung und ob sie immer gilt auf einer Karte vor, die du freigibst. Siehe [Snotra etwas merken lassen](../memory/).

## Eine Regel aus dem Chat ändern oder entfernen

[seit 1.36.1] Eine Regel hat in der falschen Situation gegriffen oder wird nicht mehr gebraucht: Sag es Snotra im Chat. Es ändert deine eigenen Regeln (`~/.snotra/rules/`) und die des Projekts (`.agents/rules/`), nie die in `~/.agents/rules/`.

1. Sag, was sich ändern soll — *die Regel github-ssh soll nur gelten, wenn ich im VPN bin*, *lass die Sprachregel immer gelten*, *streich die Regel zu ~/.ssh/config*, *entfern die Regeldatei github-ssh*.
2. Snotra zeigt eine Karte:
   - *Änderung bestätigen* nennt die Regeldatei und wer sie liest und zeigt *Gilt* und *Immer* als bisher → neu. Sonst ändert sich nichts an der Datei.
   - *Entfernen bestätigen* nennt die Regeldatei und zeigt durchgestrichen, was wegfällt: die eine Regel oder bei einer ganzen Datei ihre Beschreibung und jede Regel darin.
3. Wähl *Ändern* oder *Entfernen* — oder *Ablehnen*, dann wird nichts geschrieben.

Die Karte kommt in jedem Modus, auch in *Auto*. Jede Änderung und jedes Entfernen steht unter *Letzte Änderungen* am Ende von *Ausstattung › Regeln*, bei deinen eigenen von *Ausstattung › Global › Regeln*, wo *Rückgängig* die Datei zurückholt — auch eine entfernte.

[seit 1.36.1] Snotra kann eine Regeldatei unter `~/.snotra/rules/` auch direkt mit seinen Datei-Tools bearbeiten — etwa für eine größere Überarbeitung. Auch dann zeigt jedes Schreiben eine Karte, in jedem Modus, mit der Datei und dem, was sie danach enthält. Befehle können dort gar nicht schreiben.

## Was dann passiert

- Eine Regel mit `always: true` geht mit jeder Nachricht vollständig mit.
- Jede andere Regel geht als eine Zeile mit: ihr Name und ihre Beschreibung. Kommt Snotra an einen Schritt, auf den die Beschreibung passt, holt es die Regel und befolgt sie — vor diesem Schritt, nicht nur zu Beginn. Der Chat zeigt dann *Regel commit-messages (Projekt)*.
- Eine Datei ohne Beschreibung zählt trotzdem: Snotra nimmt ihre erste Überschrift oder ihre erste Zeile als Beschreibung. Eine Beschreibung, die sagt, *wann*, wirkt besser als eine, die sagt, *was*.
- Jeder Listenpunkt ist eine Regel. Ein Datum am Zeilenanfang — `- 2026-10-31 — …` — sagt, wie alt sie ist.
- Regeldateien werden auch aus `~/.agents/rules/` gelesen, wo andere Werkzeuge ihre ablegen. Eine gleichnamige Datei in `~/.snotra/rules/` hat Vorrang.
- [seit 1.30] Die Liste der Regeln in der [Ausstattung](#regeln-in-der-ausstattung-sehen-und-ändern) markiert Regeln, die sich wie eine Episode lesen, die fast gleich mit einer anderen Regel oder einem Gedächtniseintrag sind oder älter als 180 Tage, und zwei Dateien einer Ebene, deren Namen sich nur wenig unterscheiden (`commit`, `commits`). Die Regeln einer Datei mit Hinweisen stehen hinter *1 Eintrag mit Hinweis* in ihrer Zeile; *Zusammenführen…* holt die Regeln der einen Datei in die andere, ohne die, die dort schon stehen, und entfernt die geleerte Datei. Dateien in `~/.agents/rules/` gehören den anderen Werkzeugen und werden nicht geändert. Siehe [Hinweise an Einträgen](../memory/#hinweise-an-einträgen).

### Wenn sich Regeln widersprechen

Was du im Chat sagst, geht jeder Regel vor. Zwischen zwei Regeln gewinnt die mit der genaueren Bedingung, dann die neuere. Sagen eine Regel des Projekts und eine deiner eigenen in derselben Situation Verschiedenes, sagt Snotra dir das und fragt — es sucht sich nicht still eine aus. Die Regeln eines Projekts können mit einem geklonten Repository kommen; sie wiegen nie mehr als das, was du sagst.

## Regeln in der Ausstattung sehen und ändern

[seit 1.43] Klick in der [Ausstattung](../../workspace/workspace-page/#die-ausstattung-in-der-seitenleiste-nutzen) auf *Regeln*. Unter *Dieser Raum* stehen die Regeln des Ordners, unter *Global* deine eigenen, jede mit ihrem Satz und die [`AGENTS.md`](../project-instructions/) zuerst. Was in der Liste steht, gilt; einen Schalter je Regel gibt es nicht.

- **In einem Raum auf deine eigenen Regeln verzichten.** Schalte dort *Globale Regeln mitnutzen* aus: alle zusammen, mit deiner eigenen `AGENTS.md`. Eine einzelne lässt sich nicht für einen Raum ausschalten. Nimm sie aus *Global* und leg sie in die Räume, die sie haben sollen.
- **Bearbeiten.** Klick auf den Namen; die Datei öffnet sich in der Vorschau.
- **Hinzufügen.** *Regel hinzufügen* fragt nach *Name* und *Wann gilt sie?* und öffnet dann die neue Datei. Für eine Regel, die immer gilt, ergänze oben `always: true`.
- **Herausnehmen.** Der Papierkorb fragt: *Nicht mehr benutzen* lässt die Datei, wo sie ist, unten unter *Nicht benutzt*, und *Hinzufügen* holt sie zurück; *In den Papierkorb* legt sie in den Papierkorb deines Systems, mit *Rückgängig*.

Eine Zeile unter dem Satz sagt, was Snotra mit einer Datei macht, die es nicht nehmen kann, wie sie ist: *Gekürzt*, wenn sie über 20.000 Zeichen hat; *Über dem Immer-Budget — wird geholt, wenn sie greift* und *Dem Wissensbudget gewichen*, wenn nicht für alles Platz war; *Verdeckt von ~/.snotra/rules* für eine Datei in `~/.agents/rules/`, die in `~/.snotra/rules/` eine gleichnamige hat. Dateien, die nicht gelesen werden, stehen unter der Liste: in Unterordnern, über der Grenze von 50 oder mit einem Namen, der kein Regelname ist. Eine Regeldatei des Ordners, die aussieht, als verberge sie dir etwas, trägt den Hinweis *Prüf diese Datei: Sie könnte Anweisungen vor dir verbergen*.

Am Ende steht unter *Letzte Änderungen*, was Snotra an diesen Dateien geändert hat, mit *Rückgängig*. Alles hier wirkt ab der nächsten Nachricht.

## Grenzen

| Was | Grenze |
| --- | --- |
| Dateien je Ordner | 50; weitere werden nicht gelesen |
| Name | 64 Zeichen: `a–z`, `0–9`, `-` |
| Beschreibung | 200 Zeichen |
| Eine Regeldatei | 20.000 Zeichen; eine längere wird sichtbar gekürzt |
| Alle `always`-Regeln einer Ebene | 8.000 Zeichen; die neueste Datei darüber wird stattdessen geholt, wenn sie greift |

Gedächtnis, `always`-Regeln, `AGENTS.md` und die Liste der Regeln nehmen zusammen höchstens ein Viertel des Platzes ein, den eine Anfrage hat. Brauchen sie mehr, zeigt die Liste der Regeln zuerst nur noch Namen, dann werden die `always`-Regeln des Projekts erst geholt, wenn sie greifen, dann wird `AGENTS.md` gekürzt, und zuletzt werden deine eigenen `always`-Regeln erst geholt, wenn sie greifen. Dein Gedächtnis geht immer vollständig mit. Die Aufschlüsselung hinter der Token-Anzeige im Eingabefeld zeigt jeden Schritt — siehe [Eine Nachricht schreiben](../../chatting/write-a-message/#sehen-was-eine-anfrage-kostet).

## Wenn es nicht klappt

- **Snotra sagt, es gebe diese Regeldatei nicht.** Eine Änderung braucht eine Datei, die es gibt, auf der Ebene, die du meinst: deine eigenen Regeln oder die des Projekts. Eine neue Regeldatei beginnt mit einer ersten Regel — bitte Snotra, sich eine zu merken.

- **Snotra beachtet die Datei nicht.** Prüf ihren Namen: Kleinbuchstaben, keine Leerzeichen, Endung `.md`, direkt im Ordner `rules`. Dateien in Unterordnern werden nicht gelesen.
- **Snotra befolgt eine Regel auf Abruf nicht.** Lass die Beschreibung die Situation nennen: *Wenn du einen Pull Request öffnest* statt *Pull Requests*.
- **Die Regeln eines Projekts überraschen dich.** Ein Ordner, den du nicht geschrieben hast, kann eigene Regeln mitbringen, wie seine `AGENTS.md`. Snotra prüft sie auf Anzeichen, dass sie dir etwas verschweigen, und markiert eine solche Datei in der Aufschlüsselung — siehe [Projektanweisungen](../project-instructions/#anweisungen-aus-einem-ordner-den-du-nicht-geschrieben-hast).
