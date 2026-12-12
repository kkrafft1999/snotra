---
title: Snotra Arbeit an einen Sub-Agenten abgeben lassen
description: Breite Aufgaben gibt das Modell an einen Sub-Agenten ab; seine Schritte stehen auf einer Karte unter dem Tool-Protokoll, und nur seine Antwort geht im Chat weiter.
sidebar:
  order: 4.5
---

[seit 1.36] Manche Fragen brauchen viel Lesen, bevor die Antwort kurz ist: den ganzen Ordner durchsuchen, ein Dutzend Dateien durchgehen, um die eine zu finden, auf die es ankommt, Fakten von mehreren Seiten sammeln. Jede gelesene Datei bleibt im Chat und geht mit jeder folgenden Nachricht mit, obwohl nur das Fazit zählt. Für solche Aufgaben kann das Modell die Arbeit an einen **Sub-Agenten** abgeben: einen zweiten Lauf im selben Ordner, der den Chat nicht sieht. Er arbeitet die Aufgabe ab, und nur seine Antwort kommt zurück.

## Was du brauchst

Einen Chat, in dem das Tool `delegate_task` eingeschaltet ist – das ist es von Anfang an. Mehr nicht: Das Modell entscheidet selbst, wann sich das Abgeben lohnt. Du kannst auch darum bitten, etwa mit *Gib die Suche an einen Sub-Agenten ab und sag mir nur das Ergebnis.*

## Eine Aufgabe verfolgen

Gibt das Modell eine Aufgabe ab, erscheint unter dem Tool-Protokoll eine Karte:

- **Die Pill** sagt, wo die Aufgabe steht: *Läuft*, *Fertig*, *Gestoppt* oder *Fehlgeschlagen*.
- **Der Titel** ist der Kurzname, den das Modell der Aufgabe gegeben hat.
- **Die Zeile darunter** nennt das Modell, auf dem die Aufgabe läuft, den Schritt, den der Sub-Agent gerade macht, wie viele Schritte er gemacht hat, wie lange er schon läuft und was das bisher gekostet hat.
- **Schritte und Ergebnis** klappt die Schritte des Sub-Agenten auf, je eine Zeile wie im Tool-Protokoll, und die Antwort, die er zurückgegeben hat.

![Eine Antwort mit dem Tool-Protokoll „Aufgabe „Verfolgen, welche Pflanzen in den Kalender kommen“ beendet“. Darunter die Aufgabenkarte: die Pill „Fertig“, der Titel, die Zeile „gpt-5-mini · 3 Schritte · 3,1 Sek. · ~0,00 $“ und aufgeklappt die drei Dateien, die der Sub-Agent gelesen hat – pflanzen.csv, src/pflanzen.js, src/kalender.js – und sein Ergebnis. Unter der Karte die Antwort: Der Kalender lässt Bohne und Basilikum weg.](screenshots/delegated-task.webp)

Die Antwort im Chat stützt sich auf die Antwort des Sub-Agenten. Willst du sie prüfen, klapp *Schritte und Ergebnis* auf und sieh nach, was er gelesen hat.

## Eine Aufgabe stoppen

Solange eine Aufgabe läuft, trägt die Karte den Knopf *Aufgabe stoppen*. Er stoppt nur den Sub-Agenten: Das Modell erfährt, dass du die Aufgabe gestoppt hast, und macht mit dem weiter, was es hat – ohne die Aufgabe neu zu starten, außer du bittest darum. Der Stopp-Knopf des Chats stoppt alles, die Aufgabe eingeschlossen.

## Das Modell für Aufgaben wählen

[seit 1.36] Eine Aufgabe läuft auf dem Modell des Chats, solange du kein anderes wählst. Das meiste, was abgegeben wird – einen Ordner durchsuchen, ein Dutzend Dateien lesen, Seiten zusammenfassen –, braucht kein Spitzenmodell, und in den Runden des Sub-Agenten entstehen die Kosten.

1. Öffne *Einstellungen › Modelle*.
2. Wähle unter *Delegierte Aufgaben* bei *Modell* ein Modell. Die Liste enthält *Wie der Chat* und die Einträge, die oben unter *Präferierte Modelle* eingeschaltet sind.
3. Soll das Modell des Chats pro Aufgabe entscheiden – ein kleines Modell fürs bloße Lesen, ein stärkeres, wo eine Aufgabe Urteilsvermögen braucht –, schalte *Der Chat darf pro Aufgabe ein anderes Modell wählen* ein. Es wählt nur unter den oben eingeschalteten Einträgen.
4. Klick auf *Übernehmen*.

Die Aufgabenkarte nennt das Modell, auf dem die Aufgabe lief, und ihre Kosten sind für dieses Modell berechnet. Schaltest du einen Modelleintrag aus oder entfernst ihn, laufen Aufgaben wieder auf dem Modell des Chats.

Läuft die Aufgabe auf einem Modell, das nicht auf diesem Computer läuft, während das Modell des Chats es tut, gilt der Chat von da an als in die Cloud gesendet – wie nach einem Wechsel im Modellmenü.

## Was ein Sub-Agent darf

Ein Sub-Agent hat nie mehr Rechte als der Chat, aus dem er kommt:

- Er nutzt **dieselben Tools** und **denselben Modus** wie der Chat – [*Smart*, *Immer fragen* oder *Auto*](../../safety/choose-a-mode/).
- Braucht einer seiner Schritte deine Freigabe, erscheint im Chat **dieselbe Karte** wie immer, mit der Zeile *Aus Aufgabe*, die die Aufgabe nennt. Bis du antwortest, wartet die Aufgabe.
- Er kann keine Aufgaben an eigene Sub-Agenten weitergeben.

## Was passiert

- Aufgaben laufen nacheinander, und der Chat wartet, während eine läuft – wie bei jedem anderen Tool-Schritt.
- Die Antwort des Sub-Agenten kommt beim Modell auf 8.000 Zeichen gekürzt an; deshalb bittet das Modell um ein kurzes Ergebnis.
- Was die Aufgabe gekostet hat, zählt zum Chat, berechnet für das Modell, auf dem sie lief: Die Schätzung in der Eingabeleiste enthält es, und die Karte zeigt den Anteil der Aufgabe. Mehr unter [Was ein Chat kostet](../chat-cost/).
- Die Karte bleibt bei der Antwort, auch im Chatverlauf. Eine Aufgabe, die noch lief, als Snotra geschlossen wurde, steht dort als *Gestoppt*.

## Wenn es nicht klappt

- **Das Modell gibt nie etwas ab.** Es entscheidet selbst, und bei kurzen Fragen erledigt es die Arbeit direkt – das ist günstiger. Bitte in deiner Nachricht darum, oder prüfe unter *Einstellungen › Tools › Autonomie*, ob `delegate_task` eingeschaltet ist, siehe [Die eingebauten Tools](../../customising/built-in-tools/).
- **Eine Aufgabe zeigt *Fehlgeschlagen*.** Die Karte sagt, warum – etwa wenn der Modelldienst nicht erreichbar war oder die Aufgabe keine Schritte mehr übrig hatte. Das Modell sieht denselben Grund und sagt meist, wie es weitergemacht hat.
- **Eine Aufgabe wartet, und nichts passiert.** Sieh im Chat nach einer Karte: Ein Schritt der Aufgabe wartet auf deine Freigabe.
