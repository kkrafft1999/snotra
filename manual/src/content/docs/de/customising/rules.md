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

Die Karte kommt in jedem Modus, auch in *Auto*. Jede Änderung und jedes Entfernen steht unter *Einstellungen › Alle Arbeitsräume › Wissen › Letzte Änderungen*, wo *Rückgängig* die Datei zurückholt — auch eine entfernte.

[seit 1.36.1] Snotra kann eine Regeldatei unter `~/.snotra/rules/` auch direkt mit seinen Datei-Tools bearbeiten — etwa für eine größere Überarbeitung. Auch dann zeigt jedes Schreiben eine Karte, in jedem Modus, mit der Datei und dem, was sie danach enthält. Befehle können dort gar nicht schreiben.

## Was dann passiert

- Eine Regel mit `always: true` geht mit jeder Nachricht vollständig mit.
- Jede andere Regel geht als eine Zeile mit: ihr Name und ihre Beschreibung. Kommt Snotra an einen Schritt, auf den die Beschreibung passt, holt es die Regel und befolgt sie — vor diesem Schritt, nicht nur zu Beginn. Der Chat zeigt dann *Regel commit-messages (Projekt)*.
- Eine Datei ohne Beschreibung zählt trotzdem: Snotra nimmt ihre erste Überschrift oder ihre erste Zeile als Beschreibung. Eine Beschreibung, die sagt, *wann*, wirkt besser als eine, die sagt, *was*.
- Jeder Listenpunkt ist eine Regel. Ein Datum am Zeilenanfang — `- 2026-10-31 — …` — sagt, wie alt sie ist.
- Regeldateien werden auch aus `~/.agents/rules/` gelesen, wo andere Werkzeuge ihre ablegen. Eine gleichnamige Datei in `~/.snotra/rules/` hat Vorrang.
- [seit 1.30] *Einstellungen › Alle Arbeitsräume › Wissen* markiert Regeln, die sich wie eine Episode lesen, die fast gleich mit einer anderen Regel oder einem Gedächtniseintrag sind oder älter als 180 Tage, und zwei Dateien einer Ebene, deren Namen sich nur wenig unterscheiden (`commit`, `commits`). Die Regeln einer Datei mit Hinweisen stehen hinter *1 Eintrag mit Hinweis* in ihrer Zeile; *Zusammenführen…* holt die Regeln der einen Datei in die andere, ohne die, die dort schon stehen, und entfernt die geleerte Datei. Dateien in `~/.agents/rules/` gehören den anderen Werkzeugen und werden nicht geändert. Siehe [Hinweise an Einträgen](../memory/#hinweise-an-einträgen).

### Wenn sich Regeln widersprechen

Was du im Chat sagst, geht jeder Regel vor. Zwischen zwei Regeln gewinnt die mit der genaueren Bedingung, dann die neuere. Sagen eine Regel des Projekts und eine deiner eigenen in derselben Situation Verschiedenes, sagt Snotra dir das und fragt — es sucht sich nicht still eine aus. Die Regeln eines Projekts können mit einem geklonten Repository kommen; sie wiegen nie mehr als das, was du sagst.

## Regeln sehen und ausschalten

*Einstellungen › Alle Arbeitsräume › Wissen › Regeln* zeigt die Regeldateien beider Ebenen — *Projekt* für den geöffneten Ordner, *Global · in jedem Ordner* für deine eigenen —, jede mit ihrer Beschreibung, ihrem Pfad und wie viele Zeichen sie hat.

- Der Schalter in der Zeile einer Datei, *Regeldatei commit-messages verwenden*, lässt diese eine weg, ohne sie zu löschen. Der Schalter neben *Global · in jedem Ordner* lässt alle deine eigenen auf einmal weg.
- [seit 1.43] Für die Regeln eines Projekts gibt es keinen Schalter für alle zusammen; schalte die Dateien aus, die du nicht willst, oder lösch sie. Hattest du *Projekt* früher ausgeschaltet, bleiben die Regeln aus, und die Karte sagt *Die Regeln aller Projekte sind ausgeschaltet*, mit dem Knopf *Wieder einschalten*. Solange du ihn nicht klickst, kann ein einzelner Arbeitsraum seine Regeln trotzdem nutzen: Wähl *Nur hier an* im ⋯-Menü von *Regeln dieses Raums*, unter *Regeln* in seiner [Ausstattung](../../workspace/workspace-page/#festlegen-was-nur-in-diesem-arbeitsraum-gilt).
- *Öffnen* öffnet die Datei in deinem Editor. [seit 1.43] Um sie in Snotra zu ändern, klick in der [Ausstattung in der Seitenleiste](../../workspace/workspace-page/#die-ausstattung-in-der-seitenleiste-nutzen) auf *Regeln* und dann auf *Regeln dieses Raums* oder *Globale Regeln*. Die Vorschau listet sie auf, jede mit ihrem Satz und ihrem Schalter; ein Klick auf den Namen öffnet die Datei, *Regel hinzufügen* legt eine neue an, der Papierkorb legt eine in den Papierkorb (mit *Rückgängig*). Eine globale Regel, die du dort abschaltest, ist in jedem Arbeitsraum aus.
- *Neue Regeldatei* fragt nach *Name* und *Wann gilt sie?*, mit einem Kästchen für *Gilt in jedem Zug (always)*, schreibt dann die Datei mit dieser Beschreibung und öffnet sie in deinem Editor.

Die Etiketten in einer Zeile sagen, was Snotra mit der Datei macht: *Immer*; *Beschreibung abgeleitet*, wenn die Datei keine eigene Beschreibung hat; *Gekürzt*, wenn sie über 20.000 Zeichen hat; *Über dem Immer-Budget — wird geholt, wenn sie greift* und *Dem Wissensbudget gewichen*, wenn nicht für alles Platz war; *Verdeckt von ~/.snotra/rules* für eine Datei in `~/.agents/rules/`, die in `~/.snotra/rules/` eine gleichnamige hat. Dateien, die nicht gelesen werden, stehen unter ihrer Ebene: in Unterordnern, über der Grenze von 50 oder mit einem Namen, der kein Regelname ist. Eine Regeldatei des Projekts, die aussieht, als verberge sie dir etwas, trägt den Hinweis *Prüf diese Datei: Sie könnte Anweisungen vor dir verbergen*.

Schalter und neue Dateien wirken ab der nächsten Nachricht.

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
