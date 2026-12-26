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
- **Geänderte Dateien** [seit 1.37] steht zwischen den Schritten und der Antwort und listet, was die Aufgabe im Ordner geschrieben hat – jede Datei einmal, höchstens zwanzig, der Rest gezählt als *und N weitere Dateien*. Eine Aufgabe, die nur gelesen hat, hat keine solche Liste. Sie erscheint, während die Aufgabe läuft: Du siehst also schon vorher, was sie angefasst hat.

![Eine Antwort mit dem Tool-Protokoll „Aufgabe „Verfolgen, welche Pflanzen in den Kalender kommen“ beendet“. Darunter die Aufgabenkarte: die Pill „Fertig“, der Titel, die Zeile „gpt-5-mini · 3 Schritte · 3,1 Sek. · ~0,00 $“ und aufgeklappt die drei Dateien, die der Sub-Agent gelesen hat – pflanzen.csv, src/pflanzen.js, src/kalender.js – und sein Ergebnis. Unter der Karte die Antwort: Der Kalender lässt Bohne und Basilikum weg.](screenshots/delegated-task.webp)

Die Antwort im Chat stützt sich auf die Antwort des Sub-Agenten. Willst du sie prüfen, klapp *Schritte und Ergebnis* auf und sieh nach, was er gelesen hat.

Dieselbe Dateiliste bekommt das Modell mit der Antwort der Aufgabe – auch dann, wenn du die Aufgabe mittendrin stoppst oder sie fehlschlägt, nachdem sie schon etwas geschrieben hat [seit 1.37]. Ohne sie findet das Modell Änderungen im Ordner, die es nicht zuordnen kann, und fragt dich, wer sie gemacht hat.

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

## Eine Aufgabe im Hintergrund laufen lassen

[seit 1.36] Eine lange Aufgabe – etwa einen ganzen Ordner durchgehen – würde den Chat warten lassen, bis sie fertig ist. Das Modell kann so eine Aufgabe stattdessen **im Hintergrund** laufen lassen: Der Chat antwortet sofort, und du kannst weiterschreiben, während die Aufgabe arbeitet. Bitte in deiner Nachricht darum, etwa *Mach das im Hintergrund*, oder lass das Modell entscheiden.

- **Die Karte** der Aufgabe bleibt in der Antwort, die sie gestartet hat, mit *Im Hintergrund* in ihrer Zeile, und folgt dort den Schritten der Aufgabe.
- **Das Modell weiß, dass sie läuft** [seit 1.37]: Solange eine Aufgabe dieses Chats im Hintergrund arbeitet, erfährt das Modell mit jeder Nachricht, welche Aufgaben gerade im Ordner werkeln. Änderungen, über die es stolpert, sind dann die der Aufgabe und kein Rätsel.
- **Die Leiste über dem Eingabefeld** sagt, wie viele Aufgaben im Hintergrund laufen und wie viele auf dich warten. *Anzeigen* öffnet die Liste: jede Aufgabe mit ihrem Stand und ihrer Zeit, *Stoppen* für eine laufende, *Zur Freigabe ↓* für eine, die auf deine Antwort wartet. Ein Klick auf einen Titel bringt dich zur Karte der Aufgabe.

![Die Antwort „Beides läuft im Hintergrund“, darunter die Leiste „2 Aufgaben im Hintergrund · 1 wartet auf dich“, geöffnet: 1 „Beete sichten“ läuft, mit Stoppen, und 2 „Notizen abhaken“ mit der Pill „Wartet auf dich“ und dem Link „Zur Freigabe ↓“. Unter der Leiste das Eingabefeld.](screenshots/background-tasks.webp)

Ist eine Aufgabe fertig, übergibt Snotra ihre Antwort dem Modell, und das Modell antwortet von selbst noch einmal – nach der Antwort, die es gerade schreibt, wenn es beschäftigt ist. Die Übergabe steht als stille Zeile im Chat; klapp sie auf, um zu lesen, was die Aufgabe zurückgegeben hat:

![Die Zeile „Antwort der Aufgabe „Maiaussaat finden“, ans Modell übergeben“, aufgeklappt: „Bohne und Basilikum werden zuerst im Mai gesät; die anderen drei Pflanzen früher.“ Darunter die Antwort des Modells: Die Aufgabe ist fertig, Bohne und Basilikum sind die Maiaussaat.](screenshots/background-task-handover.webp)

- Eine Aufgabe, die du **stoppst**, übergibt nichts: Ihre Karte sagt *Gestoppt*, und das Modell wird nicht noch einmal gefragt.
- Eine Aufgabe, die **fehlschlägt**, übergibt ihren Fehler, damit das Modell dir sagen kann, was schiefging.
- Aufgaben im Hintergrund laufen weiter, wenn du **in einen anderen Chat wechselst**. Braucht eine dort deine Freigabe, ist der Chat im Verlauf markiert, und eine Benachrichtigung sagt es dir. Sie **stoppen, wenn das Fenster schließt oder neu lädt**, und überleben keinen Neustart von Snotra: Ihre Karten sagen dann *Gestoppt*.
- **Öffnest du einen anderen Ordner**, während eine Aufgabe läuft, wird sie in ihrem eigenen Ordner fertig, und ihre Antwort bleibt auf ihrer Karte: In einem anderen Ordner als dem des Chats startet keine neue Antwort.

## Das Modell für Aufgaben wählen

[seit 1.36] Eine Aufgabe läuft auf dem Modell des Chats, solange du kein anderes wählst. Das meiste, was abgegeben wird – einen Ordner durchsuchen, ein Dutzend Dateien lesen, Seiten zusammenfassen –, braucht kein Spitzenmodell, und in den Runden des Sub-Agenten entstehen die Kosten.

1. Öffne *Einstellungen › Modelle und Schlüssel*.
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

- Der Chat wartet, während seine Aufgaben laufen, wie bei jedem anderen Tool-Schritt – außer eine Aufgabe läuft im Hintergrund [seit 1.36]. Mehrere Aufgaben einer Antwort laufen nebeneinander, drei auf einmal [seit 1.36]; die anderen Tool-Schritte dieser Antwort behalten ihre Reihenfolge drumherum. Aufgaben im Hintergrund teilen sich ebenfalls drei Plätze, übers ganze Fenster.
- Die Antwort des Sub-Agenten kommt beim Modell auf 8.000 Zeichen gekürzt an; deshalb bittet das Modell um ein kurzes Ergebnis.
- Was die Aufgabe gekostet hat, zählt zum Chat, berechnet für das Modell, auf dem sie lief: Die Schätzung in der Eingabeleiste enthält es, und die Karte zeigt den Anteil der Aufgabe. Mehr unter [Was ein Chat kostet](../chat-cost/).
- Die Karte bleibt bei der Antwort, auch im Chatverlauf. Eine Aufgabe, die noch lief – oder noch auf ihren Start wartete –, als Snotra geschlossen wurde, steht dort als *Gestoppt*.

## Wenn es nicht klappt

- **Das Modell gibt nie etwas ab.** Es entscheidet selbst, und bei kurzen Fragen erledigt es die Arbeit direkt – das ist günstiger. Bitte in deiner Nachricht darum, oder prüfe, ob `delegate_task` in diesem Arbeitsraum an ist: Unter *Ausstattung › Dateien* gehört es zu *Weitere Werkzeuge*. Siehe [Die eingebauten Tools](../../customising/built-in-tools/).
- **Eine Aufgabe zeigt *Fehlgeschlagen*.** Die Karte sagt, warum – etwa wenn der Modelldienst nicht erreichbar war oder die Aufgabe keine Schritte mehr übrig hatte. Das Modell sieht denselben Grund und sagt meist, wie es weitergemacht hat.
- **Eine Aufgabe wartet, und nichts passiert.** Steht in ihrer Pill *Wartet auf dich*, klick auf *Zur Freigabe ↓*: Ein Schritt der Aufgabe wartet auf deine Antwort. Steht dort *Wartet*, laufen noch drei andere Aufgaben; sie startet, sobald eine davon fertig ist.
