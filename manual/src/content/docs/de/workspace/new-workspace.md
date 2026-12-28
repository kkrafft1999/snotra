---
title: Einen neuen Arbeitsraum einrichten
description: Ein Ordner, den du zum ersten Mal öffnest, ist sofort ein Arbeitsraum. Womit er beginnt und wie du ergänzt, was fehlt.
sidebar:
  order: 10
---

[seit 1.42] Ein Ordner, den du zum ersten Mal öffnest, ist sofort ein Arbeitsraum: Alles, was [global](../workspace-page/) ist, geht dort ohne Einrichtung. [seit 1.43] Du legst gleich los und ergänzt in der Ausstattung, was fehlt, sobald du es brauchst.

## Schritte

1. Klick auf das Plus in der Leiste am linken Rand und wähl den Ordner. Hat er eine `README.md`, zeigt die mittlere Spalte sie.
2. Schreib deine erste Frage in den Chat, oder sieh erst nach, was schon da ist: Öffne die [Ausstattung](../workspace-page/#die-ausstattung-in-der-seitenleiste-nutzen) über dem Dateibaum.
3. Fehlt etwas, drück `Cmd+J` / `Strg+J` und tipp in das Feld ***Was brauchst du hier?***, was du brauchst — zum Beispiel *Termine*. `Enter` schaltet den besten Treffer ein, nur in diesem Arbeitsraum.

Die Ausstattung ist der eine Ort, an dem du einen Arbeitsraum einrichtest. Das Feld erklärt [Finden, was du brauchst, und es einschalten](../workspace-page/#finden-was-du-brauchst-und-es-einschalten); alles Weitere zur Ausstattung steht auf derselben Seite.

Snotra gibt jedem Arbeitsraum ein Zeichen. Wie du ein anderes nimmst, steht unter [Ein anderes Zeichen wählen](../switch-workspace/#ein-anderes-zeichen-wählen).

## Womit ein neuer Arbeitsraum beginnt

[seit 1.43] Ein neuer Arbeitsraum beginnt mit den Schaltern des Raums, den du zuletzt benutzt hast: ob er das globale Gedächtnis, die globalen Regeln und Skills mitnutzt, welche Werkzeuge und MCP-Server an sind, mit welchem Anbieter er sucht.

Drei Dinge kommen nicht mit, egal wie der letzte Raum eingestellt war:

- **Python und die Shell sind aus.** Snotra [fragt auf einer Karte danach](../workspace-page/#wenn-snotra-etwas-braucht-das-hier-aus-ist), wenn die Arbeit sie braucht.
- **Die Chats anderer Arbeitsräume sind aus**, genauso.
- **Die Sandbox ist an.** Ausschalten kannst du sie erst danach, in der Ausstattung.

Auch was du dem letzten Raum gewährt hast — Ordner außerhalb, Programme, Hosts, Umgebungsvariablen —, bleibt dort. Was jeder Raum haben soll, [machst du global](../workspace-page/#etwas-entfernen-oder-überall-verfügbar-machen).

## Was passiert

- Was du unter *Dieser Raum* einschaltest oder hinzufügst, gilt nur in diesem Arbeitsraum, und du änderst es jederzeit. Jeder andere bleibt, wie er ist.
- Ein Ordner mit [Einrichtungsliste](../setup-list/) zeigt die Liste, wenn du ihn öffnest. Ein Ordner, den du verschoben hast, kann [seine Einrichtung mitnehmen](../moved-folder/).

## Wenn es nicht klappt

- **Die mittlere Spalte bleibt zu.** Der Ordner hat keine `README.md`. Siehe [Dich im Fenster zurechtfinden](../the-window/).
- **Etwas, das im letzten Raum ging, geht hier nicht.** Es war nur jenem Raum gewährt, oder es ist eines der drei Dinge, die nie mitkommen. Schalte es in der Ausstattung ein oder füg es dort hinzu.
- **Die Begrüßung mit ihren Vorschlägen ist weg, und *Einrichten wie …* auch.** Beides gab es nur in Version 1.42. [seit 1.43] Ein neuer Ordner öffnet sich wie jeder andere, und du richtest ihn in der Ausstattung ein.
