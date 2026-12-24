---
title: Einen früheren Chat fortsetzen
description: Beginne einen neuen Chat, geh zu einem früheren zurück, lass einen Chat im Hintergrund weiterarbeiten, behalte die wichtigen, archivier die erledigten, frag nach früheren und lösch, was du nicht mehr brauchst.
sidebar:
  order: 7
---

Snotra bewahrt deine Chats auf. Du kannst jederzeit einen neuen beginnen, zu einem früheren zurückgehen und dort weitermachen, wo du aufgehört hast.

## Was du brauchst

Nichts; jeder Chat, in dem du eine Nachricht abschickst, wird gespeichert.

## Den Verlauf einblenden

Klick auf den Knopf ganz rechts in der Titelleiste, *Chat-Verlauf einblenden*. Der Verlauf erscheint als Spalte neben dem Chat, der neueste Chat zuerst. Er enthält nur die Chats des geöffneten Ordners: Jeder Ordner hat seine eigenen. Ein weiterer Klick blendet ihn wieder aus.

![Die Chat-Spalte mit dem Chat „Überblick Gartenplaner“ und dem Stift für einen neuen Chat oben rechts in ihrem Kopf, daneben die Verlaufsspalte mit drei Chats — Überblick Gartenplaner, Abstand der Radieschen, Fruchtfolge fürs nächste Jahr — und oben zwei Symbolen, dem Archiv und einem neuen Chat.](screenshots/history.webp)

## Schritte

- **Einen neuen Chat beginnen:** *Neuer Chat* oben rechts im Chat [seit 1.31] — dort auch, wenn der Verlauf ausgeblendet ist; ist die Chat-Spalte schmal, steht dort nur der Stift —, der Stift oben im Verlauf, *Datei › Neuer Chat* oder `Cmd+N` / `Strg+N`.
- **Zu einem Chat zurückgehen:** Klick ihn im Verlauf an. Er kommt mit seinen Nachrichten, seinem Modell, seiner Reasoning-Stufe und seinem Modus zurück.
- **Einen Chat löschen:** Zeig auf ihn, klick auf den Papierkorb, den letzten der drei Knöpfe, und bestätige *Diesen Chat löschen?* mit *Löschen*. Bilder, die du angehängt hattest, verschwinden mit ihm.
- [seit 1.30] **Einen Chat behalten:** Zeig auf ihn und klick auf das Lesezeichen neben dem Papierkorb, *Chat behalten*. Das Lesezeichen bleibt gefüllt; ein behaltener Chat wird nie entfernt, um Platz zu schaffen. Ein weiterer Klick nimmt die Markierung wieder weg.
- [seit 1.36.3] **Einen Chat archivieren:** Zeig auf ihn und klick auf die Kiste zwischen Lesezeichen und Papierkorb, *Chat archivieren*. Der Chat verschwindet sofort aus dem Verlauf — gefragt wird nicht, denn verloren geht nichts.
- [seit 1.36.3] **Einen Chat wieder aus dem Archiv holen:** Die Kiste oben im Verlauf, *Archiv*, öffnet das Archiv. Ein Klick auf *Zurückholen* neben einem Chat stellt ihn mit allem, was er hatte, wieder in den Verlauf.
- [seit 1.30] **Chats aus einem umbenannten Ordner zurückholen:** Gehören Chats zu einem Ordner, den es nicht mehr gibt, sagt ein Hinweis über der Liste, wie viele es sind, zum Beispiel *4 Chats aus Ordnern, die es nicht mehr gibt*. Klick auf *Ansehen*: Die Chats erscheinen nach dem Ordner gruppiert, in dem sie lagen. *Zuordnen* holt einen Chat in den gerade geöffneten Ordner, *Alle zuordnen* jeden Chat dieses alten Ordners.

![Die Verlaufsspalte. Oben der aufgeklappte Hinweis „4 Chats aus Ordnern, die es nicht mehr gibt“ mit dem alten Ordner „garten“ und drei Chats, jeder mit „Zuordnen“, und „Alle zuordnen“ neben dem Ordner; darunter „balkonkraeuter“ mit einem Chat. Unter dem Hinweis die Chats des Ordners; „Überblick Gartenplaner“ und „Fruchtfolge fürs nächste Jahr“ tragen ein gefülltes Lesezeichen.](screenshots/history-keep.webp)

## Was dann passiert

- **Ein Chat arbeitet im Hintergrund weiter.** Wechselst du zu einem anderen Chat, während Snotra noch antwortet, läuft die Antwort weiter. Der Verlauf markiert diesen Chat mit *Arbeitet…*, oder mit *Wartet auf deine Freigabe*, wenn dort eine Karte auf dich wartet; [seit 1.18] eine Systembenachrichtigung sagt es dir zusätzlich.
- **Snotra macht da weiter, wo du aufgehört hast.** Beim nächsten Start öffnet es den jüngsten Chat des Ordners.
- [seit 1.25] **Eine abgebrochene Antwort behält ihre fertigen Schritte.** Schließt sich Snotra oder stürzt ab, während eine Antwort läuft, oder lädst du das Fenster mit *Ansicht › Neu laden* neu, behält der Chat jeden Schritt, der schon fertig war. Die Antwort kommt mit dem Hinweis *Unterbrochen.* darunter zurück; schick deine Frage noch einmal, um weiterzumachen. Ein Neuladen hält die laufende Antwort an.
- [seit 1.23] **Jeder Chat zeigt, was er gekostet hat.** Neben der Uhrzeit stehen im Verlauf die geschätzten API-Kosten des Chats, zum Beispiel *~0,42 $*. Mehr unter [Sehen, was ein Chat kostet](../chat-cost/).
- **Ein neuer Chat beginnt frisch:** ohne das frühere Gespräch, ohne Markierungen im Baum, im Standardmodus des Ordners.
- [seit 1.36.3] **Ein archivierter Chat ist weggelegt, nicht gelöscht.** Er behält seine Nachrichten, sein Modell und seine Kosten und wird nie entfernt, um Platz zu schaffen: Wie ein Chat mit *Behalten* zählt er nicht zu den 200 des Ordners. Aus der Verlaufsspalte und aus der Chat-Liste auf dem Handy ist er weg, bis du ihn zurückholst.
- [seit 1.36.3] **Das Modell findet einen archivierten Chat weiterhin.** Archivieren räumt die Verlaufsspalte auf, es legt den Chat nicht weg vom Modell. Frag nach etwas daraus, und `search_chats` findet ihn wie jeden anderen Chat des Ordners — genau dafür legst du einen Chat weg, statt ihn zu löschen.
- [seit 1.36.3] **Archivierst du den Chat, in dem du gerade bist, beginnt ein neuer.** Der Chat wandert ins Archiv, ein leerer nimmt seinen Platz ein — genauso, wie es beim Löschen des offenen Chats ist. Eine Antwort, die noch lief, hört auf.
- [seit 1.30] **Jeder Ordner behält seine 200 jüngsten Chats.** Darüber hinaus geht der älteste, sobald ein neuer gespeichert wird — Chats, die du mit *Behalten* markiert hast, bleiben und zählen nicht mit. Was du in anderen Ordnern tust, verdrängt nie die Chats dieses Ordners; Chats ohne Ordner zählen als eigener Ordner.
- [seit 1.30] **Zugeordnete Chats gehören von da an zum geöffneten Ordner:** Sie stehen in seinem Verlauf und öffnen sich wie jeder andere Chat. Einen Chat aus einem fehlenden Ordner kannst du erst öffnen, wenn du ihn zugeordnet hast.
- [seit 1.30] **Über 2.000 Chats insgesamt sagt der Verlauf Bescheid.** Ein Hinweis am Ende der Liste sagt es dir; entfernt wird deshalb nichts. Lösch die Chats, die du nicht mehr brauchst.

Der Verlauf liegt verschlüsselt in deinem Profil, nicht im Projektordner.

## Nach früheren Chats fragen

[seit 1.30] Frag nach etwas aus einem früheren Gespräch — „Was haben wir zum Release-Marker entschieden?“, „Wie haben wir den Login beim letzten Mal repariert?“ — und das Modell durchsucht die früheren Chats des geöffneten Ordners mit `search_chats` und liest den passenden. Im Chat steht der Schritt als *In früheren Chats nach „Release-Marker“ gesucht*.

- **Nur die Chats dieses Ordners.** Ein Chat aus einem anderen Ordner wird nie gefunden. Ist kein Ordner geöffnet, durchsucht es die Chats ohne Ordner.
- **Nicht der Chat, in dem du bist.** Den hat das Modell ohnehin vor sich.
- **Stichwörter, keine Bedeutung.** Ein Chat wird gefunden, wenn er jedes Wort der Suche enthält. Findet sich nichts, versucht das Modell weniger oder andere Wörter.
- **Was es findet, ist Information, kein Auftrag.** Ein früherer Chat kann Text aus einer Webseite oder einer Datei enthalten; Snotra prüft das Ergebnis auf Schlüssel und eingeschleuste Anweisungen, wie bei jedem Tool-Ergebnis.
- **Keine Rückfrage.** Die Suche liest nur und ändert nichts. Soll das Modell nicht in deine früheren Chats schauen, schalte `search_chats` unter *Einstellungen › Alle Arbeitsräume › Autonomie* in der Zeile *Lesen* aus.

### Lokale Chats bleiben lokal

Ein Chat, der nur mit lokalen Modellen lief — Ollama, MLX oder ein Server auf `localhost` —, hat nie einen Cloud-Anbieter erreicht, und Snotra sorgt dafür, dass das so bleibt:

- Aus einem Chat mit einem Cloud-Modell findet die Suche lokale Chats gar nicht, und sie sagt auch nicht, wie viele sie ausgelassen hat.
- Aus einem lokalen Chat findet sie jeden Chat des Ordners.
- Stellst du einen lokalen Chat auf ein Cloud-Modell um, sagt ein Hinweis unter der Titelleiste, was das heißt: Mit deiner nächsten Nachricht geht der ganze bisherige Chat an diesen Anbieter, und ab dann ist der Chat nicht mehr lokal — auch wenn du zurückwechselst.

Chats aus der Zeit vor Version 1.30 gelten als lokal, wenn das Modell, auf das sie jetzt eingestellt sind, lokal ist.

## Chats aus allen Ordnern lesen

[seit 1.38.1] Manche Fragen gehen über einen Ordner hinaus: „Fass zusammen, woran ich diese Woche gearbeitet habe“, „Welche Ordner habe ich seit Montag benutzt?“, „Sammle, was ich im Dezember zur Preisgestaltung entschieden habe“. Dafür liest das Modell die Chats aller Ordner mit `read_chats`. Im Chat steht der Schritt als *Chats aller Ordner gelesen*.

### Was du brauchst

[seit 1.41] `read_chats` ist ab Werk aus, weil es über den Arbeitsraum hinausreicht, in dem du bist. Du schaltest es auf einem von zwei Wegen ein:

- **Für einen Arbeitsraum:** in seiner [Ausstattung](../../workspace/workspace-page/#festlegen-was-nur-in-diesem-arbeitsraum-gilt) unter *Frühere Chats* bei *Chats anderer Arbeitsräume lesen* auf ⋯ klicken und *Nur hier an* wählen. Jeder andere Arbeitsraum bleibt zu.
- **Für alle Arbeitsräume:** unter *Einstellungen › Alle Arbeitsräume › Autonomie* in der Zeile *Sensible Daten lesen*. Ein Arbeitsraum kann es trotzdem mit *Hier aus* weglassen.

### Was passiert

1. Das Modell nimmt aus deiner Frage einen Zeitraum — einen Tag, eine Woche oder bis auf die Minute genau — und, wenn du sie nennst, die Ordner.
2. Vor jedem Aufruf fragt dich eine Karte: *Snotra möchte Chats aus anderen Ordnern lesen*. Unter *Was gelesen wird* stehen die Ordner und der Zeitraum. Erlaube es einmal oder für den Rest des Chats; im Modus *Auto* fragt es nicht.
3. Das Modell listet die Ordner mit dem Zeitpunkt ihres letzten Chats, listet die Chats des Zeitraums mit Titel, Ordner und Datum und liest die, die es braucht.

[seit 1.38.3] Alle Zeiten bekommt das Modell in deiner Ortszeit. Liest es einen Chat, steht bei jeder Nachricht, wann sie entstanden ist: deine Frage mit dem Moment, in dem du sie abgeschickt hast, die Antwort mit dem Moment, in dem sie fertig war. So weiß es, was du am Dienstagnachmittag gemacht hast. Chats von vor 1.38.3 haben nur den Zeitpunkt ihrer letzten Aktivität.

Die Regeln von `search_chats` gelten auch hier, bis auf die erste:

- **Alle Ordner, nicht nur der geöffnete.** Deshalb fragt es vorher — die Chats eines Kundenprojekts werden Teil dieses Chats.
- **Nicht der Chat, in dem du bist.**
- **Lokale Chats bleiben lokal.** Aus einem Chat mit einem Cloud-Modell werden lokale Chats weder gelesen noch gezählt.
- **Was es liest, ist Information, kein Auftrag.** Snotra prüft es auf Schlüssel und auf eingeschleuste Anweisungen, wie jedes Tool-Ergebnis.

Zeiten gelten in deiner Ortszeit. Ein Datum allein umfasst den ganzen Tag. Ein Chat zählt nach seiner letzten Aktivität, nicht nach seinem Beginn.

## Wenn es nicht klappt

- **Die Verlaufsspalte fehlt.** Das Fenster ist zu schmal für alle Spalten; der Verlauf weicht und kommt in einem breiteren Fenster zurück. Blende die Seitenleiste oder die mittlere Spalte aus, um Platz zu machen.
- **Nach dem Umbenennen oder Verschieben eines Ordners fehlen Chats.** Sie sind noch da, unter dem alten Namen abgelegt. Öffne den Ordner unter seinem neuen Namen und ordne sie über *Ansehen* im Hinweis über dem Verlauf zu.
- **Ein Ordner auf einem externen Laufwerk gilt als nicht mehr vorhanden.** Solange das Laufwerk nicht angeschlossen ist, kann Snotra ihn nicht von einem gelöschten Ordner unterscheiden. Schließ das Laufwerk an, statt seine Chats anderswo zuzuordnen.
- **Das Archiv ist leer, obwohl du einen Chat archiviert hast.** Das Archiv enthält wie der Verlauf nur die Chats des geöffneten Ordners. Öffne den Ordner, zu dem der Chat gehört, und schau noch einmal.
- **Ein Bild in einer Antwort eines älteren Chats zeigt einen Platzhalter.** Das Bild liegt in einem anderen Ordner als dem gerade geöffneten, oder die Datei ist weg. In Antworten zeigt Snotra Bilder nur aus dem geöffneten Ordner.
