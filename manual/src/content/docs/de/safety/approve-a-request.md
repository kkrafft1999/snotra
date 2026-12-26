---
title: Auf eine Freigabe-Anfrage antworten
description: Was die Freigabekarte im Chat zeigt und was jeder ihrer Knöpfe erlaubt.
sidebar:
  order: 2
---

Braucht ein Tool-Aufruf deine Freigabe, hält Snotra an und zeigt eine Karte im Chat. Der Lauf wartet, bis du entscheidest; es gibt kein Zeitlimit, und kein Knopf ist vorausgewählt. [seit 1.18] Bist du in einer anderen App oder einem anderen Chat, wenn die Karte erscheint, sagt es dir eine Systembenachrichtigung, und ein Klick darauf öffnet den Chat — der Schalter steht unter [*Einstellungen › Allgemein*](../../customising/settings/#der-bereich-allgemein).

## Was du brauchst

Einen Chat in *Intelligent* oder *Immer fragen* und eine Anfrage des Modells, die eine Freigabe braucht, zum Beispiel eine Änderung an einer Datei. Welche Aufrufe nachfragen, erklärt [Warum Snotra fragt, bevor es handelt](../why-snotra-asks/).

## Was die Karte zeigt

![Eine Freigabekarte mit dem Titel „Änderung bestätigen“: Snotra möchte notizen/fruehjahr-2026.md mit edit_file ändern. Darunter Wirkung, Zieldatei, Grund, Sitzungsumfang und Modus, eine Vorschau der Ersetzung von alt nach neu und die Knöpfe „Einmal erlauben“, „Für diese Sitzung erlauben“ und „Ablehnen“.](screenshots/approval-card.webp)

- **Der Titel** nennt die Art der Anfrage: *Änderung bestätigen*, *Ausführung bestätigen*, *Dateizugriff bestätigen* oder *Externen Zugriff bestätigen*.
- **Die Überschrift** sagt, was Snotra tun möchte, an welchem Ziel und mit welchem Tool.
- **Die Angaben** nennen die Wirkung, jedes Ziel, den Grund der Rückfrage und den Modus. Bei einer sensiblen Datei nennt die Karte den Anbieter, an den der Inhalt ginge. Bei einem Befehl kommen Shell, Arbeitsordner, Netzwerkzugriff und die Angabe dazu, ob der Lauf isoliert ist — siehe [Befehle in der Sandbox ausführen](../sandbox/).
- **Die Vorschau** zeigt genau, was passieren würde: den neuen Inhalt, die Ersetzung von alt nach neu, den Patch, den Python-Quelltext oder den vollständigen Befehl. Zeichen, die man nicht sieht, etwa Richtungsmarken, erscheinen als `⟨U+202E⟩` an ihrer Stelle, mit einer Warnung.

## Schritte

Lies die Karte und wähle dann einen ihrer Knöpfe:

- ***Einmal erlauben*** führt diesen einen Aufruf aus.
- ***Für diese Sitzung erlauben*** führt ihn aus und lässt dasselbe Tool auf genau denselben Zielen für den Rest dieses Chats ohne Rückfrage laufen. Die Zeile *Sitzungsumfang* auf der Karte sagt, was das umfasst. Es endet, wenn du den Chat verlässt, seinen Modus oder eine Regel änderst oder Snotra neu startest.
- ***Diesen Befehl immer erlauben*** erscheint stattdessen auf einer Karte für einen Shell-Befehl. Es merkt sich genau diese Befehlszeile, in diesem Arbeitsordner und mit diesem Netzwerkzugriff, für den geöffneten Ordner. Das Betriebssystem lässt dich das einmal bestätigen. Jede andere Schreibweise des Befehls fragt wieder nach.
- ***Ablehnen*** — oder `Esc` — weist den Aufruf zurück. Das Modell erfährt, dass du Nein gesagt hast, und kann ohne ihn antworten.
- [seit 1.43] ***In diesem Raum nur lesen*** steht unter einer Linie auf einer Karte für ein MCP-Tool, das etwas ändern könnte — siehe [Den Server künftig nur lesen lassen](#den-server-künftig-nur-lesen-lassen).

## Was dann passiert

[seit 1.20] Sobald entschieden ist, klappt die Karte zu einer Zeile zusammen: deine Entscheidung und die Frage, auf die sie antwortet, zum Beispiel *Einmal erlaubt · Snotra möchte `notizen/fruehjahr-2026.md` ändern*. Ein Klick auf die Zeile öffnet die ganze Karte wieder — die Angaben, die Vorschau und was deine Entscheidung bedeutet —, ein zweiter klappt sie wieder zu. [seit 1.21] Die Zeile bleibt bei ihrer Antwort, wenn du die nächste Frage stellst, bis du einen anderen Chat öffnest.

Die Tool-Zeile im Chat zeigt, wie es ausgegangen ist, zum Beispiel *abgelehnt* oder *blockiert*, auch später im Verlauf. [seit 1.43] Was länger gilt als für einen Aufruf, steht in *Ausstattung › Autonomie & Sicherheit*: eine Freigabe für die Sitzung unter *Sitzungsfreigaben*, wo du sie widerrufen kannst, ein gemerkter Befehl unter *Freigaben und Sperren dieses Raums*, wo ihn der Papierkorb entfernt. Siehe [Sehen und ändern, was Snotra darf](../tools-and-security/).

## Den Server künftig nur lesen lassen

[seit 1.43] Bittet ein MCP-Tool um deine Freigabe, das etwas ändern könnte, hat die Karte unter *Und künftig in diesem Arbeitsraum?* eine dritte Antwort: ***In diesem Raum nur lesen***. Sie tut zwei Dinge auf einmal: Sie lehnt diesen Aufruf ab, und sie stellt den Server für diesen ganzen Arbeitsraum auf *Nur lesen*, auch für seine anderen Chats. Unter dem Knopf sagt die Karte, wie viele Tools ausgehen und wie viele bleiben.

Snotra arbeitet mit den übrigen Tools weiter und fragt nach wie vor vor jedem ihrer Aufrufe. In deinen anderen Arbeitsräumen ändert sich nichts. Um es zurückzunehmen, stell den Server in *Ausstattung › MCP-Server* auf *Lesen & schreiben*.

## Etwas, das in diesem Arbeitsraum aus ist

[seit 1.43] Braucht Snotra ein Tool oder einen MCP-Server, der in diesem Arbeitsraum aus ist, sagt es die Karte, zum Beispiel *Befehle ausführen ist hier aus*:

- ***Hier einschalten*** schaltet es für diesen ganzen Arbeitsraum ein, auch für seine anderen Chats. Bei Befehlen und Python fragt vorher das Betriebssystem. *Rückgängig* neben der zugeklappten Karte nimmt es zurück.
- ***Weiter ohne*** — oder `Esc` — lässt es aus. Snotra fragt in diesem Chat nicht noch einmal danach.

Ohne eine Antwort wird nichts eingeschaltet, in *Auto* so wenig wie in jedem anderen Modus. Selbst schalten kannst du es jederzeit: siehe [Ein Tool ein- oder ausschalten](../tools-and-security/#ein-tool-ein--oder-ausschalten).

## Eine Datei außerhalb des geöffneten Ordners

[seit 1.18] Will ein Datei-Tool eine Datei oder einen Ordner außerhalb des geöffneten Ordners lesen oder schreiben — eine Notiz in `~/notizen`, einen Datensatz in `/opt/daten` —, erscheint vor dem Aufruf eine Karte *Außerhalb des Projekts · Freigabe nötig*, in jedem Modus, auch in *Auto*. Sie steht für die Karte oben: eine Karte, mit der Vorschau, wenn etwas geschrieben würde.

1. Sieh nach, welches Tool es ist, welches Ziel und bei einer Änderung die Vorschau.
2. Wähle unter *Freigeben für* genau diese Datei oder diesen Ordner oder den Ordner darum. [seit 1.35] Beim Lesen bietet die Karte auch die Ordner weiter oben an, Ebene für Ebene — ein Ordner immer mit allem darunter. Sie hält unterhalb deines Home-Ordners an und vor einem Ordner, den sich viele Programme teilen, etwa `~/Documents`; so ein Ordner wird nie als Ganzes angeboten.
3. Wähle unter *Wie lange* *Nur dieser Aufruf* oder *Für diese Sitzung*. [seit 1.35] Beim Lesen gibt es außerdem *Immer für diesen Arbeitsraum*, [seit 1.36.4] und bei einer Karte, die nur schreibt — siehe unten.
4. Klick auf *Freigeben* — bei einer Änderung *Freigeben und schreiben* — oder auf *Ablehnen*. *Esc* lehnt ebenfalls ab.

Freigegeben läuft der Aufruf mit genau dieser Freigabe; alles andere außerhalb bleibt zu. Für *diese Sitzung* freigegeben erreichen spätere Aufrufe im selben Chat das Ziel ohne diese Karte, und der Modus entscheidet über sie wie im geöffneten Ordner; die Freigabe steht unter *Sitzungsfreigaben* in *Ausstattung › Autonomie & Sicherheit*. Abgelehnt läuft der Aufruf nicht, und das Modell hat die Ansage, nicht auszuweichen; derselbe Aufruf noch einmal beendet den Lauf.

[seit 1.35] ***Immer für diesen Arbeitsraum*** hält das Gewählte für den geöffneten Ordner frei. Das Betriebssystem fragt vorher nach und nennt Pfad und Ordner. Ab dann dürfen die Datei-Tools und jeder Befehl und Python-Lauf in diesem Ordner dorthin — in jedem Chat und jedem Modus, auch nach einem Neustart —, und keine Karte fragt mehr. [seit 1.36.4] Eine Karte, die nur schreibt, hält es schreibbar, und ihr Systemdialog sagt das auch: Dateien dort können überschrieben und gelöscht werden. Die Wahl gibt es nie für einen Ort mit Zugangsdaten, nie auf einer Karte, die zugleich liest und schreibt, nicht in *Immer fragen* und nur, wo Snotra sie verschlüsselt speichern kann. Der Ordner steht in *Ausstattung › Dateien*, wo ihn der Papierkorb wieder wegnimmt; siehe [Einen Ordner außerhalb des Projekts freigeben](../sandbox/#einen-ordner-außerhalb-des-projekts-freigeben).

[seit 1.21] Ist der Aufruf durch, weicht die Karte einer einzigen Zeile unter den Tool-Schritten, zum Beispiel *Bei 1 Pfad außerhalb des Projektordners nachgefragt · freigegeben · Datei ~/notizen/todo.md gelesen*. Ein Klick darauf zeigt alles, was die Karte gesagt hat: welches Tool was wollte, den Pfad und was du freigegeben hast, was deine Entscheidung bedeutet und warum Snotra gefragt hat. Die Zeile bleibt beim Chat, auch wenn du ihn später wieder öffnest.

Nie angeboten: dein Home-Ordner als Ganzes, das Wurzelverzeichnis eines Laufwerks, Snotras eigener Speicher, die globalen Skill-Ordner und zum Schreiben Orte mit Zugangsdaten wie `~/.ssh` und Startdateien der Shell wie `.zshrc`. Eine Datei an einem Ort mit Zugangsdaten lässt sich lesen; die Karte markiert sie als *sensibel* und nennt den Anbieter, an den ihr Inhalt ginge.

## Eine Datei, die Snotra in jedem Chat liest

[seit 1.30] Manche Dateien prägen jeden späteren Chat: `AGENTS.md`, das Projektgedächtnis `.agents/memory.md`, die [Regeldateien](../../customising/rules/) in `.agents/rules/` und die Skills in `.agents/skills/`. Eine Änderung daran überdauert den Chat, in dem sie entstand. Deshalb fragt Snotra vor jeder Änderung an ihnen — in *Intelligent* und *Immer fragen*, jede Änderung einzeln: *Für diese Sitzung* wird nicht angeboten, und keine gespeicherte Freigabe deckt sie ab.

[seit 1.31.1] In *Auto* legt Snotra sie ohne Karte an und ändert sie: Sie gehören zum geöffneten Ordner wie jede andere Datei darin. Jede Änderung siehst du trotzdem — die Antwort nennt jede Wissensdatei, die angelegt oder geändert wurde, der Dateibaum markiert sie, und in der Ausstattung steht sie in ihrer Liste — *Gedächtnis*, *Regeln* oder *Skills* — unter *Letzte Änderungen*, mit *Rückgängig*. Trägt der Chat eine Warnung (siehe unten), kommt die Karte auch in *Auto* wieder.

[seit 1.42] Eine Datei des Ordners behält ihre Karte in jedem Modus, auch in *Auto*: die Einrichtungsliste `.agents/workspace.json`. Snotra liest sie in keinen Chat ein; worum sie bittet, legt Snotra dir beim Öffnen des Ordners zur Freigabe vor — Hosts, Programme, Ordner außerhalb. Ein Chat, der sie ungefragt umschreibt, würde dich in eigener Sache fragen. Deshalb wartet ein Datei-Tool auf deine Antwort, und nach einem Befehl, der sie geändert hat, wählst du wie unten *Behalten* oder *Zurücksetzen*.

- **Ein Datei-Tool will eine schreiben.** Die Karte nennt die Datei und was sie ist — *Regeldatei — Snotra liest sie in jedem Chat in diesem Ordner* — und bei einer Regel mit `always`, dass sie mit jeder Nachricht mitgeht.
- **Ein Befehl hat eine geändert.** `git pull` oder `git checkout` ändern `AGENTS.md` absichtlich, deshalb werden Befehle nicht blockiert. Hat einer eine Wissensdatei geändert, hält Snotra danach an und zeigt *Ein Befehl hat eine Wissensdatei geändert*, mit der Änderung. *Behalten* lässt sie stehen; *Zurücksetzen* stellt wieder her, was vor dem Befehl in den Dateien stand; auch `Esc` setzt zurück. Der Chat wartet auf deine Antwort. [seit 1.31.1] In *Auto* bleibt die Änderung ohne diesen Halt stehen, und die Antwort nennt die Dateien.
- **Eine Warnung auf der Karte.** Klang früher im Chat ein Tool-Ergebnis wie Anweisungen an den Agenten, oder sah der eigene Text des Ordners so aus, als verschweige er dir etwas, sagt die Karte das — und in *Auto* erscheint die Karte schon allein deswegen. Snotra blockiert die Änderung nicht — prüf, ob du sie willst.

[seit 1.36.1] Dein eigenes Gedächtnis, `AGENTS.md`, deine Regeldateien und Skills unter `~/.snotra` gelten in jedem Ordner. Die Datei-Tools schreiben sie nur hinter einer Karte, in **jedem** Modus — auch in *Auto*, und keine Freigabe und kein *Für diese Sitzung* deckt das ab. Die Karte sagt *gilt in jedem Ordner, in jedem Gespräch*, und wenn der geöffnete Ordner eigene Anweisungen mitbringt, sagt sie auch das: Ein Ordner, den du nicht geschrieben hast, ist der wahrscheinlichste Ort für eine Anweisung, die in alle anderen wandern will. Jedes Schreiben steht in der globalen Liste unter *Letzte Änderungen*, mit *Rückgängig*. Die Dateien unter `~/.agents` gehören anderen Werkzeugen und lassen sich gar nicht schreiben, und ein Befehl in der Sandbox erreicht keinen der beiden Orte; wo ein Befehl ohne Sandbox läuft, deckt die Prüfung nach dem Befehl sie mit ab. Du kannst Snotra auch bitten, sich etwas zu merken oder [eine Regel zu ändern oder zu entfernen](../../customising/rules/#eine-regel-aus-dem-chat-ändern-oder-entfernen).

## Wenn es nicht klappt

- ***Für diese Sitzung erlauben* fehlt.** Das gibt es nur für Lesen, das Lesen sensibler Daten und gewöhnliche Änderungen, und nicht in *Immer fragen*. Überschreiben ohne Rückweg, Befehle und externe Dienste lassen sich nur Aufruf für Aufruf erlauben.
- ***Diesen Befehl immer erlauben* geht nicht.** Die Zeile unter den Knöpfen sagt, warum: Merken lässt sich nur ein einfacher Befehl — ein Programm mit schlichten Argumenten, ohne Verkettung, Pipes, Umleitungen, Variablen oder Anführungszeichen. Außerdem braucht es einen geöffneten Ordner und den verschlüsselten Speicher des Systems.
- **Die Karte sagt *Anfrage verfallen*.** Chat, Ordner, Modus oder eine Regel haben sich geändert, während die Karte offen war. Der Lauf endet; frag noch einmal, wenn du es weiterhin willst.
- **Ein Pfad außerhalb des geöffneten Ordners wird ohne Karte abgelehnt.** Er gehört zu dem, was nie angeboten wird — der Home-Ordner als Ganzes, das Wurzelverzeichnis, Snotras Speicher oder zum Schreiben ein Ort mit Zugangsdaten. Nenne einen Ordner darin, oder öffne diesen Ordner in Snotra.
