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

- **Die Pill** sagt, wo die Aufgabe steht: *Läuft*, *Fertig*, *Gestoppt* oder *Fehlgeschlagen* – und wenn mehrere Aufgaben laufen, *Wartet* [seit 1.36] für eine Aufgabe, die noch nicht an der Reihe ist, und *Wartet auf dich* [seit 1.36], solange einer ihrer Schritte auf deine Freigabe wartet.
- **Der Titel** ist der Kurzname, den das Modell der Aufgabe gegeben hat. Gibt das Modell mehrere Aufgaben auf einmal ab, steht vor jeder eine Nummer.
- **Die Zeile darunter** nennt das Modell, auf dem die Aufgabe läuft, den Schritt, den der Sub-Agent gerade macht, wie viele Schritte er gemacht hat, wie lange er schon läuft und was das bisher gekostet hat.
- **Schritte und Ergebnis** klappt die Schritte des Sub-Agenten auf, je eine Zeile wie im Tool-Protokoll, und die Antwort, die er zurückgegeben hat.

![Eine Antwort mit dem Tool-Protokoll „Aufgabe „Verfolgen, welche Pflanzen in den Kalender kommen“ beendet“. Darunter die Aufgabenkarte: die Pill „Fertig“, der Titel, die Zeile „gpt-5-mini · 3 Schritte · 3,1 Sek. · ~0,00 $“ und aufgeklappt die drei Dateien, die der Sub-Agent gelesen hat – pflanzen.csv, src/pflanzen.js, src/kalender.js – und sein Ergebnis. Unter der Karte die Antwort: Der Kalender lässt Bohne und Basilikum weg.](screenshots/delegated-task.webp)

Die Antwort im Chat stützt sich auf die Antwort des Sub-Agenten. Willst du sie prüfen, klapp *Schritte und Ergebnis* auf und sieh nach, was er gelesen hat.

## Eine Aufgabe stoppen

Solange eine Aufgabe läuft, trägt die Karte den Knopf *Aufgabe stoppen*. Er stoppt nur den Sub-Agenten: Das Modell erfährt, dass du die Aufgabe gestoppt hast, und macht mit dem weiter, was es hat – ohne die Aufgabe neu zu starten, außer du bittest darum. Der Stopp-Knopf des Chats stoppt alles, die Aufgabe eingeschlossen.

## Mehrere Aufgaben gleichzeitig

[seit 1.36] Gibt das Modell in einer Antwort mehrere Aufgaben ab – etwa drei Suchen, die nicht aufeinander aufbauen –, laufen sie gleichzeitig, höchstens drei. Eine vierte zeigt *Wartet* und startet, sobald eine der anderen fertig ist. Jede Aufgabe behält ihre eigene Karte, ihre eigenen Schritte und ihre eigenen Kosten; der Chat geht weiter, wenn alle fertig sind, mit ihren Antworten in der Reihenfolge, in der das Modell sie angefragt hat.

Jede Karte trägt eine Nummer – 1, 2, 3 –, und die Freigabekarten einer Aufgabe tragen oben dieselbe Nummer mit dem Namen der Aufgabe:

![Zwei Aufgabenkarten mit der Pill „Wartet auf dich“: 1 „Kalender erweitern“ und 2 „Notizen abhaken“, jede mit dem Link „Zur Freigabe ↓“. Darunter eine Freigabekarte mit der Marke „1 Aufgabe „Kalender erweitern““ oben: Snotra möchte src/kalender.js ändern, mit den Knöpfen „Einmal erlauben“, „Für diese Sitzung erlauben“ und „Ablehnen“.](screenshots/parallel-tasks.webp)

- **Welche Karte zu welcher Aufgabe gehört:** Die Nummer auf der Freigabekarte ist die Nummer der Aufgabenkarte. Sie unterscheidet zwei Aufgaben auch dann, wenn ihre Titel sich ähneln.
- **Zur Freigabe ↓** auf einer Aufgabenkarte mit *Wartet auf dich* bringt dich zu ihrer Freigabekarte und setzt den Fokus dorthin.
- **Eine Antwort, eine Karte.** Erlauben oder Ablehnen beantwortet nur diese Karte. Die andere Aufgabe wartet weiter, bis du ihre eigene Karte beantwortest; die Aufgaben, die nichts brauchen, laufen derweil weiter.
- **Aufgabe stoppen** geht auch bei einer wartenden Aufgabe: Sie startet dann gar nicht, und das Modell erfährt, dass du sie gestoppt hast.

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
- Braucht einer seiner Schritte deine Freigabe, erscheint im Chat **dieselbe Karte** wie immer, oben mit dem Namen der Aufgabe – und ihrer Nummer, wenn mehrere Aufgaben laufen [seit 1.36]. Bis du antwortest, wartet die Aufgabe; ihre Karte zeigt *Wartet auf dich*.
- Er kann keine Aufgaben an eigene Sub-Agenten weitergeben.

## Was passiert

- Der Chat wartet, während seine Aufgaben laufen, wie bei jedem anderen Tool-Schritt. Mehrere Aufgaben einer Antwort laufen nebeneinander, drei auf einmal [seit 1.36]; die anderen Tool-Schritte dieser Antwort behalten ihre Reihenfolge drumherum.
- Die Antwort des Sub-Agenten kommt beim Modell auf 8.000 Zeichen gekürzt an; deshalb bittet das Modell um ein kurzes Ergebnis.
- Was die Aufgabe gekostet hat, zählt zum Chat, berechnet für das Modell, auf dem sie lief: Die Schätzung in der Eingabeleiste enthält es, und die Karte zeigt den Anteil der Aufgabe. Mehr unter [Was ein Chat kostet](../chat-cost/).
- Die Karte bleibt bei der Antwort, auch im Chatverlauf. Eine Aufgabe, die noch lief – oder noch auf ihren Start wartete –, als Snotra geschlossen wurde, steht dort als *Gestoppt*.

## Wenn es nicht klappt

- **Das Modell gibt nie etwas ab.** Es entscheidet selbst, und bei kurzen Fragen erledigt es die Arbeit direkt – das ist günstiger. Bitte in deiner Nachricht darum, oder prüfe unter *Einstellungen › Tools › Autonomie*, ob `delegate_task` eingeschaltet ist, siehe [Die eingebauten Tools](../../customising/built-in-tools/).
- **Eine Aufgabe zeigt *Fehlgeschlagen*.** Die Karte sagt, warum – etwa wenn der Modelldienst nicht erreichbar war oder die Aufgabe keine Schritte mehr übrig hatte. Das Modell sieht denselben Grund und sagt meist, wie es weitergemacht hat.
- **Eine Aufgabe wartet, und nichts passiert.** Steht in ihrer Pill *Wartet auf dich*, klick auf *Zur Freigabe ↓*: Ein Schritt der Aufgabe wartet auf deine Antwort. Steht dort *Wartet*, laufen noch drei andere Aufgaben; sie startet, sobald eine davon fertig ist.
