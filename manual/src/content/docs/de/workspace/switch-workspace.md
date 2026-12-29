---
title: Einen Arbeitsraum finden und wechseln
description: Eine Liste aller deiner Arbeitsräume, mit einem Satz dazu, wo du jeweils aufgehört hast. Durchsuch sie, mach weiter, und wähl das Zeichen, an dem du einen Arbeitsraum erkennst.
sidebar:
  order: 9
---

[seit 2.0] Jeder Ordner, den du öffnest, wird zum Arbeitsraum. Die Liste der Arbeitsräume zeigt sie alle und dazu, wo du jeweils aufgehört hast. So findest du zurück, ohne einen nach dem anderen zu öffnen.

![Die Liste der Arbeitsräume über dem Fenster. Links die Suche und „Neuer Arbeitsraum …“, darunter drei Arbeitsräume unter „Letzte 7 Tage“, jeder mit Zeichen, Name, einem Satz wie „Du hast die Sommeraussaat für Beet 3 geplant.“ und der Zeit, ältere unter ihrem Monat. Rechts die Vorschau des ersten: sein Zeichen und Name, der Satz und die letzte Frage und ganz unten „Weitermachen“ und „Aus der Liste nehmen“.](screenshots/workspace-list.webp)

## Was du brauchst

Mindestens einen Ordner, den du schon einmal geöffnet hast. Siehe [Einen Ordner öffnen](../../getting-started/open-a-folder/).

## Schritte

1. [seit 2.0] Klick auf die vier Quadrate oben in der Leiste am linken Rand des Fensters.
2. Tipp ein Wort oder zeig auf einen Arbeitsraum. Rechts siehst du ihn in der Vorschau.
3. Klick auf den Arbeitsraum oder drück `Enter` für den gewählten. Sein Ordner öffnet sich, mit dem Chat, den die Liste gezeigt hat.

*Neuer Arbeitsraum …* neben der Suche ist für einen, der noch nicht in der Liste steht: Wähl einen Ordner oder leg einen neuen an, und er wird zum Arbeitsraum.

**Nur mit der Tastatur:** Mit `↑` und `↓` wählst du einen Arbeitsraum, während du tippst, und `Enter` öffnet ihn. `Esc` leert die Suche und schließt dann die Liste.

## Mit einem Klick wechseln

[seit 2.0] Die schmale Leiste am linken Rand des Fensters ist die zusammengeklappte Liste: bis zu neun Arbeitsräume als Zeichen. Klick auf eines, und sein Ordner öffnet sich mit dem Chat, in dem du dort warst. Zeig auf ein Zeichen, um den Namen zu sehen.

Den Wechsel sollst du sehen: Die Spalten des Arbeitsraums, den du verlässt, schieben sich hinaus, die des nächsten herein – nach oben, wenn sein Zeichen weiter unten steht, nach unten, wenn es weiter oben steht. Wünscht dein System weniger Bewegung, wechseln sie sofort.

- **Das gefüllte Zeichen** mit der Marke am Rand ist der geöffnete Arbeitsraum.
- **Ein laufender Rand** heißt, dass Snotra dort arbeitet, **eine Sprechblase**, dass es auf deine Antwort wartet.
- **Ein gestricheltes Zeichen** ist ein Ordner, der fehlt. Klick darauf, um zu sagen, wo er jetzt liegt.
- **Eine Zahl** unter den Zeichen, etwa *31 weitere*, öffnet die übrigen neben der Leiste. Der Knopf ganz oben öffnet die ganze Liste mit der Suche, das Plus ist *Neuer Arbeitsraum …*.
- **`Cmd+1` bis `Cmd+9`** / `Strg+1` bis `Strg+9` öffnen das erste bis neunte Zeichen.

Die Zeichen beginnen in der Reihenfolge der Liste und behalten dann ihren Platz, solange Snotra geöffnet ist. Ein Arbeitsraum, der nicht dabei ist, steht unter einer Linie, solange er geöffnet ist. Verlässt du ihn, bekommt er den Platz dessen, den du am längsten nicht benutzt hast. In einem niedrigen Fenster sind es weniger Zeichen und eine größere Zahl.

Mit der Tastatur drückst du `Tab`, bis die Leiste den Fokus hat, dann `↑` und `↓` und `Enter`.

Die Leiste bleibt, wenn du die Seitenleiste ausblendest. Willst du auf sie verzichten, wähl *Ansicht › Arbeitsraum-Leiste ein-/ausblenden*. Die Liste geht von der Leiste aus auf; hol sie auf demselben Weg zurück, wenn du wechseln willst.

## Was dann passiert

- **Was dich braucht, steht oben.** Unter *Jetzt* stehen die Arbeitsräume, in denen Snotra auf deine Antwort wartet, dann die, in denen es arbeitet. Die übrigen folgen danach, wann du zuletzt dort warst.
- **Die Zeile unter dem Namen sagt, wo du aufgehört hast:** ein Satz zu deiner letzten Frage dort und ihrer Antwort. Gibt es keinen Satz, steht deine letzte Frage in Anführungszeichen da, oder der Titel des Chats, wenn du nur ein, zwei Wörter wie *ja* geschrieben hast.
- **Die Vorschau zeigt den gewählten Arbeitsraum** mit seinem Ordner, dem Satz und deiner letzten Frage in voller Länge. Womit er ausgestattet ist, siehst und änderst du, sobald er offen ist, in der [Ausstattung](../workspace-page/) in der Seitenleiste.
- **Die Suche schaut nicht nur auf den Namen,** sondern auch auf den Pfad, den Satz, deine letzte Frage und die Namen von allem, was der Arbeitsraum Eigenes hat. *gitlab* findet die Arbeitsräume mit diesem Server. Steht der Grund nicht im Namen, sagt die Zeile, was gefunden wurde.
- **Etwas fehlt.** *1 fehlt* heißt, dass etwas, das für diesen Arbeitsraum eingerichtet ist, auf diesem Computer nicht funktioniert. Öffne ihn: Ein Warndreieck in seiner Ausstattung zeigt, wo.
- **Bis zu 100 Arbeitsräume** bleiben in der Liste. Danach fällt der heraus, den du am längsten nicht geöffnet hast.

## Der Satz dazu, wo du aufgehört hast

Nach einer Antwort bittet Snotra das Modell um einen kurzen Satz dazu.

- **Was geschickt wird:** deine letzte Frage und die Antwort, eine lange nur mit Anfang und Ende. Keine Dateien, kein Gedächtnis, keine anderen Nachrichten.
- **Wohin es geht:** an das Modell, das geantwortet hat. Ein Chat mit einem Modell auf deinem Computer bleibt auf deinem Computer.
- **Was es kostet:** eine kleine Anfrage je Antwort. Sie zählt zu den [Kosten des Chats](../../chatting/chat-cost/) und zum [Verbrauchsbericht](../../chatting/usage-report/).
- **Wann es keinen gibt:** bei einer Antwort, die du abgebrochen hast oder die fehlgeschlagen ist, bei einem Chat von vor 2.0 oder ohne Verbindung. Dann steht deine letzte Frage oder der Titel des Chats da.

Wenn du darauf verzichten willst, schalt unter *Einstellungen › Allgemein* den Schalter *Nach jeder Antwort einen Satz schreiben lassen* aus. Dann wird nichts zusätzlich geschickt, und ein Chat zeigt ab der nächsten Frage diese Frage.

## Ein anderes Zeichen wählen

[seit 2.0] Jeder Arbeitsraum hat ein Zeichen: einen Gegenstand — einen Globus, ein Fahrrad, einen Schreibtisch — auf einer Form. Es steht in der Leiste am linken Rand, in der Titelleiste neben dem Namen des Ordners und in dieser Liste. So siehst du, in welchem Arbeitsraum du bist, bevor du seinen Namen liest. Snotra gibt einem Ordner sein Zeichen, wenn es ihn zum ersten Mal sieht, und keine zwei Arbeitsräume haben dasselbe.

So wählst du ein anderes:

1. Öffne die Liste und zeig auf den Arbeitsraum.
2. Klick in der Vorschau auf das große Zeichen. Es trägt einen kleinen Stift.
3. Wähl einen *Gegenstand*, eine *Form* oder beides. Das Zeichen ändert sich sofort, überall im Fenster.
4. Schließ die Auswahl mit `Esc` oder einem Klick daneben.

![Die Auswahl des Zeichens in der Vorschau der Liste: unter dem Zeichen und dem Namen des Arbeitsraums in einer Reihe die Formen Kreis, Bogen, Quadrat, Sechseck, Anhänger und Wappen, darunter 36 Gegenstände wie Pflanze, Globus, Schreibtisch und Dartscheibe, die aktuelle Form und der aktuelle Gegenstand in vollem Blau. Der Gegenstand eines anderen Arbeitsraums ist blass, und eine Zeile darunter sagt, dass blasse Zeichen schon ein anderer Arbeitsraum hat.](screenshots/workspace-sign.webp)

Mit der Tastatur: `Tab` von der Suche zum Zeichen, `Enter` öffnet die Auswahl, `Tab` wechselt zwischen Formen und Gegenständen, und die Pfeiltasten wählen aus.

Ein blasses gehört in dieser Kombination schon einem anderen Arbeitsraum. Wähl zuerst eine andere Form, dann ist der Gegenstand wieder frei.

## Wenn es nicht klappt

- **Ein Arbeitsraum zeigt *Ordner fehlt*.** Der Ordner wurde verschoben, umbenannt oder gelöscht, oder sein Laufwerk ist nicht verbunden. Ist er zurück, öffnet er sich wieder. Ist er für immer umgezogen, wähl *Suchen …* und den Ordner dort, wo er jetzt liegt: siehe [Die Einrichtung eines verschobenen Ordners mitnehmen](../moved-folder/).
- **Du brauchst einen Arbeitsraum nicht mehr in der Liste.** Zeig auf ihn und klick auf das Kreuz am Ende der Zeile, oder wähl in der Vorschau *Aus der Liste nehmen*. Mit der Tastatur drückst du `Tab`, bis die Liste den Fokus hat, und dann `Entf` oder die Rücktaste. Der Ordner, seine Chats und seine Einrichtung bleiben, wie sie sind.
- **Die Suche findet nichts.** Sie schaut nicht in die Chats selbst. Dafür kannst du [nach früheren Chats fragen](../../chatting/chat-history/#nach-früheren-chats-fragen).
