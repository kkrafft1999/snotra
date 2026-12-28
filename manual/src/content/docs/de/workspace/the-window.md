---
title: Dich im Fenster zurechtfinden
description: Die vier Spalten des Snotra-Fensters, die Schalter, die sie ein- und ausblenden, und was die mittlere Spalte zeigt, wenn du einen Ordner öffnest.
sidebar:
  order: 1
---

Das Snotra-Fenster hat bis zu vier Spalten nebeneinander: den Dateibaum, die Vorschau, den Chat und den Chat-Verlauf. Welche davon du siehst, entscheidest du.

![Das Snotra-Fenster: links die Ausstattung als eine Zeile und der Dateibaum eines Projekts, in der Mitte seine README, rechts ein Chat, in dem Snotra die README gelesen und das Projekt zusammengefasst hat.](screenshots/overview.webp)

## Die vier Spalten

| Spalte | Was darin steht |
| --- | --- |
| **Seitenleiste** | [seit 1.43] Die [Ausstattung](../workspace-page/#die-ausstattung-in-der-seitenleiste-nutzen) als Zeile, die du öffnen kannst — was Snotra in diesem Raum und global nutzen kann —, und der Dateibaum. Siehe [Im Dateibaum arbeiten](../file-tree/). [seit 1.43] Unten in der Arbeitsraum-Leiste am linken Rand stehen [Feedback senden](../../troubleshooting/send-feedback/), Verbrauch und Kosten und die [Einstellungen](../../customising/settings/); ohne die Leiste stehen sie unten in der Seitenleiste. |
| **Mittlere Spalte** | Die Vorschau der Datei, die du gewählt hast, eine Liste der Ausstattung oder die Willkommensseite. Siehe [Eine Datei ansehen](../preview/). |
| **Chat** | Das Gespräch, unten mit dem Eingabefeld. Siehe [Eine Nachricht schreiben](../../chatting/write-a-message/). |
| **Verlauf** | Deine früheren Chats. Siehe [Einen früheren Chat fortsetzen](../../chatting/chat-history/). |

[seit 1.43] Links neben den Spalten steht eine schmale Leiste mit den Zeichen deiner Arbeitsräume: Ein Klick [wechselt in einen anderen](../switch-workspace/#mit-einem-klick-wechseln).

Die Titelleiste nennt in jedem Layout zuerst den geöffneten Ordner, und auch der Fenstertitel trägt ihn — so zeigen Dock, Fenstermenü und App-Umschalter, welcher Ordner das ist. [seit 1.43] Vor dem Namen steht das [Zeichen des Arbeitsraums](../switch-workspace/#ein-anderes-zeichen-wählen), an dem du Ordner auf einen Blick unterscheidest.

## Eine Spalte ein- und ausblenden

Jede Spalte hat ihren eigenen Schalter in der Titelleiste, und [seit 1.25] zeigt jeder, was seine Spalte enthält:

- Links der Ordnerbaum für *Seitenleiste einblenden* / *ausblenden* und das Auge für *Mittlere Vorschau einblenden* / *ausblenden*.
- Rechts, gespiegelt, die Sprechblase für *Chat einblenden* / *ausblenden* und die Uhr mit Rückpfeil für *Chat-Verlauf einblenden* / *ausblenden*.

`Cmd+B` / `Strg+B` oder *Ansicht › Seitenleiste ein-/ausblenden* blenden die Seitenleiste ebenfalls ein und aus. Eine Spalte kommt von selbst zurück, wenn du sie brauchst: Ein Klick auf eine Datei im Baum öffnet die mittlere Spalte, ein Klick auf einen Chat im Verlauf öffnet den Chat.

Die Breite einer Spalte änderst du, indem du die Linie zwischen zwei Spalten ziehst. Mit der Tastatur fokussierst du die Linie und nimmst `←` und `→`, mit `Shift` für größere Schritte, und `Pos1` / `Ende` für ihre Endstellungen.

## Was die mittlere Spalte zeigt, wenn du einen Ordner öffnest

- **Der Ordner hat eine `README.md`:** Die mittlere Spalte geht auf und zeigt sie, formatiert — worum es im Projekt geht, bevor du fragst. Das passiert jedes Mal, wenn du einen Ordner öffnest oder zu ihm wechselst.
- **Er hat keine:** Die mittlere Spalte bleibt zu, und der Chat bekommt den Platz. [seit 1.43] Hast du die Spalte eingeschaltet, bietet sie dir an, [eine README zu erstellen](#eine-readme-erstellen).
- **Du landest in einem Chat, den du verlassen hast:** Nach einem Neustart holt Snotra den jüngsten Chat des Ordners zurück, und die mittlere Spalte bleibt zu, damit das Gespräch den Platz hat.
- **Du hast den Schalter benutzt:** Sobald du die mittlere Spalte mit ihrem Schalter ein- oder ausgeblendet hast, gilt diese Wahl, auch beim nächsten Start.

Die README wird angezeigt, nicht ausgewählt; der Baum bleibt, wie er war. Ist gar kein Ordner geöffnet, steht in der mittleren Spalte die Willkommensseite, und die Ausstattung zeigt, was *Global* ist.

## Eine README erstellen

[seit 1.43] Eine README sagt, worum es in einem Ordner geht — für dich, für andere und für Snotra. Hat der geöffnete Ordner keine, steht in der mittleren Spalte der Knopf *README erstellen*. Er öffnet einen Chat:

- **Im Ordner liegen Dateien:** Snotra sieht sich die Ordnerstruktur und die wichtigsten Dateien an und hält fest, worum es in dem Arbeitsraum geht. Wird das nicht klar, fragt es dich.
- **Der Ordner ist leer:** Snotra fragt dich zuerst, worum es hier gehen soll, und schreibt die README aus deiner Antwort.

Ob Snotra vor dem Schreiben der Datei fragt, hängt vom [Modus](../../safety/choose-a-mode/) ab. Sobald die README da ist, zeigt die mittlere Spalte sie. Hast du eine README geschlossen, holt *README öffnen* sie zurück.

## Was dann passiert

Der Zustand jeder Spalte, ihre Breite und das Fenster selbst — Größe, Position, ob es maximiert oder im Vollbild war — kommen beim nächsten Start zurück. Stand das Fenster zuletzt auf einem Bildschirm, der nicht mehr angeschlossen ist, kommt es mittig auf dem Hauptbildschirm zurück.

## Wenn es nicht klappt

- **Die Verlaufsspalte verschwindet.** Das Fenster ist zu schmal für alle vier Spalten; der Verlauf weicht und kommt zurück, sobald Platz ist.
- **Die README geht nicht auf.** Nur eine Datei namens `README.md` direkt im Ordner zählt — keine `README.txt`, keine in einem Unterordner —, und nur, wenn du die mittlere Spalte nicht ausgeschaltet hast.
