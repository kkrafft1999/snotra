---
title: Sehen, was ein Arbeitsraum hat
description: Die Ausstattung listet alles, was Snotra im offenen Ordner nutzen kann — sein Wissen, seine Werkzeuge und Daten und die Einstellungen —, sagt, was hier anders ist und was fehlt, fügt hinzu und entfernt, was nur in diesem Arbeitsraum gilt, macht es überall verfügbar und führt zu der Einstellung, die den Rest ändert.
sidebar:
  order: 11
---

[seit 1.41] Ein Arbeitsraum ist der offene Ordner mit allem, was Snotra darin nutzen darf. Die Ausstattung zeigt das alles an einer Stelle. [seit 1.42] Sie öffnet sich als Dialog über dem Fenster, und die Datei, die du gerade angesehen hast, bleibt, wo sie war.

[seit 1.43] Sie zeigt alles in einer Ansicht, in zwei Spalten: was Snotra weiß und womit es arbeitet.

![Die Ausstattung des Demoprojekts in ihrem Dialog: in der Kopfzeile Zeichen, Name und Pfad des Ordners und der Knopf zum Schließen; oben die Zeile, dass glab auf diesem Computer nicht installiert ist, mit dem Knopf Zeigen; darunter zwei Spalten mit Fächern, in jedem ein gezeichneter Gegenstand. Wissen: Fakten, Regeln, Abläufe und AGENTS.md. Werkzeuge & Daten: Dateien, Befehle mit den blauen Worten Nur hier: 2 Programme, 1 Host, Web, MCP-Server, Bilder mit Hier aus: Bilder erzeugen in gestricheltem Rand und Frühere Chats. Unter beiden eine Zeile mit den Einstellungen Modus, Modell und Sandbox. Unten der Knopf Schließen.](screenshots/workspace-page.webp)

## Was du brauchst

Einen offenen Ordner. Ohne ihn gibt es keinen Arbeitsraum, und der Menüeintrag ist nicht zu sehen.

## Schritte

1. Klick auf die vier Quadrate oben in der Leiste am linken Rand, wähl den Arbeitsraum in der Liste und klick auf *Ausstattung ändern*.
2. Lies zuerst oben. Dort steht eine Zeile für alles, was eingerichtet ist, aber nicht funktioniert — ein Programm mit mehr Spielraum, das auf diesem Computer nicht mehr installiert ist, ein MCP-Server, der nicht erreichbar war. *Einstellung öffnen* führt dorthin, wo du es behebst; [seit 1.42] bei etwas, das dieser Arbeitsraum selbst hält, öffnet *Zeigen* sein Fach und springt zu seiner Zeile. Fehlt nichts, sagt die Seite das.
   [seit 1.42] Bringt der Ordner eine Einrichtungsliste mit, sagt eine Zeile darüber, wann der Arbeitsraum aus ihr eingerichtet wurde oder wie viele ihrer Anfragen neu sind — mit *Liste zeigen …* oder *Ansehen …*, um sie zu öffnen. Siehe [Einen Arbeitsraum aus seiner Einrichtungsliste einrichten](../setup-list/).
3. [seit 1.43] Lies die Ansicht. Jede Art von Ding hat ihr Fach, immer an derselben Stelle. Was in diesem Arbeitsraum anders ist, ist markiert: *Nur hier: …* in Blau, *Hier aus: …* mit gestricheltem Rand. *12 wie überall* zählt den Rest. Siehe [Was die Ansicht zeigt](#was-die-ansicht-zeigt).
4. Klick auf ein Fach, um es neben der Ansicht zu öffnen: jede Zeile mit ihrer Beschreibung, wo sie gilt, ihrem Zustand und ihrem Menü. Klick auf ein anderes, um zu wechseln, oder auf *Alle Fächer*, um zur ganzen Ansicht zurückzukehren. In einem schmalen Fenster tritt das Fach an die Stelle der Ansicht.
5. Um eine Zeile zu ändern, klick auf ⋯ an ihrem Ende. Eine Zeile, die in den Einstellungen geändert wird, hat einen Pfeil: Er öffnet die Einstellungsseite, die sie ändert, am richtigen Abschnitt, über der Seite. Schließt du die Einstellungen, zeigt die Seite, was du geändert hast.
6. Schließ die Seite mit *Schließen*, mit `Esc` oder mit × oben rechts. Die Tastatur kehrt dorthin zurück, wo du sie geöffnet hast.

Mit der Tastatur: `Tab` springt zu einem Fach, die Pfeiltasten wechseln zwischen den Fächern, und `Enter` öffnet eines.

## Die Ausstattung in der Seitenleiste nutzen

[seit 1.43] Die Ausstattung steht auch über dem Dateibaum, damit du nebenbei etwas ändern kannst. Zugeklappt ist sie eine Zeile: das Wort *Ausstattung* und ein Symbol für jedes Fach, das in diesem Arbeitsraum anders ist, durchgestrichen, wo hier etwas aus ist. Ist nichts anders, steht dort *wie überall*. Halt den Mauszeiger auf ein Symbol, um zu lesen, wofür es steht.

1. Klick auf die Zeile. Die Ausstattung geht auf und hat die ganze Seitenleiste; von den Dateien bleibt nur die Zeile *Dateibaum*. Klick stattdessen auf ein Symbol, um sie an diesem Fach zu öffnen.
2. Klick auf ein Fach. Es klappt darunter auf; ein weiterer Klick klappt es zu. Die Fächer stehen in zwei Gruppen, *Wissen* und *Werkzeuge & Daten*, die Einstellungen darunter. Neben einem Namen steht nur, was eine Ausnahme ist: *Aus*, *Hier aus* oder *Sandbox hier aus*. Jedes Fach sind wenige Zeilen, und jede Zeile öffnet ihre Liste in der Vorschau. *Web* hat nur eine Liste und öffnet sie sofort. Wo etwas deinen Blick braucht, steht ein Warndreieck an der betroffenen Zeile und in der Vorschau am Eintrag selbst, oben in seiner Liste und mit dem Grund. Die Zeilen sind:

   | Fach | Zeilen |
   | --- | --- |
   | *Gedächtnis* | des Raums, global |
   | *Regeln*, *Skills*, *Anweisungen* | dieses Raums, global |
   | *Dateien* | *Freigaben dieses Raums*, *Globale Freigaben* |
   | *Befehle*, *MCP-Server* | dieses Raums, global |
   | *Bilder* | *Erzeugen*, *Ansehen* |
   | *Frühere Chats* | *Aus diesem Raum*, *Aus anderen Räumen* |
   | *Einstellungen* | dieses Raums, global |

   In einer Liste schaltest, ergänzt, bearbeitest und entfernst du: siehe [Skills in der Vorschau](../../customising/skills/#skills-in-der-vorschau), [Anweisungen in der Vorschau](../../customising/project-instructions/#anweisungen-in-der-vorschau), [Ordner und Befehle in der Vorschau](#ordner-und-befehle-in-der-vorschau), [Web, MCP-Server, Bilder und Chats in der Vorschau](#web-mcp-server-bilder-und-chats-in-der-vorschau) und [Einstellungen in der Vorschau](#einstellungen-in-der-vorschau). Ein Name, der eine Datei öffnet, ist ein Link; ein Gedächtnis öffnet sich als Liste seiner Einträge, siehe [Snotra etwas merken lassen](../../customising/memory/#sehen-und-ändern-was-es-behält).
3. Klick auf die Zeile *Dateibaum*, um die Dateien zurückzuholen, oder auf die Zeile *Ausstattung*, um sie zu schließen.

Mit der Tastatur: Geh mit `Tab` zum Pfeil am Ende einer Zeile und drück `Enter`.

Bei jedem Start ist die Ausstattung zu, und du siehst deine Dateien.

## Ordner und Befehle in der Vorschau

[seit 1.43] Unter *Dateien* und *Befehle* steht, was in diesem Arbeitsraum gilt und was in jedem. Zum Hinzufügen dienen dieselben Dialoge wie sonst auch, und Snotra fragt, bevor irgendetwas mehr darf.

- **Dateien.** *Freigaben dieses Raums* nennt die Ordner und einzelnen Dateien, die Snotra hier benutzt, zuerst den Ordner des Arbeitsraums selbst, der immer dazugehört. *Globale Freigaben* nennt die für alle Arbeitsräume. *Ordner hinzufügen* und *Datei hinzufügen* ergänzen die Liste, in der du gerade bist, zunächst nur zum Lesen.
- **Nur lesen oder Lesen & schreiben.** Der Schalter neben einem Ordner oder einer Datei stellt ein, wie weit Snotra dort gehen darf. Bevor es schreiben darf, fragt der Dialog des Systems; zurück auf *Nur lesen* gilt sofort. An einem geschützten Ort, etwa einem Ordner mit Skills, ist der Schalter gesperrt. Steht ein Ordner weiter oben auf *Lesen & schreiben*, gilt das, und der Eintrag sagt es.
- **Die Datei-Werkzeuge** stehen unter der Liste. *Hier ausschalten* schaltet eine Gruppe von ihnen in diesem Arbeitsraum aus.
- **Python und Shell** stehen oben in *Befehle dieses Raums* und *Globale Befehle*, jeweils mit dem Schalter, der sie laufen lässt. Neben Python steht *Anderen Interpreter wählen …*: Damit bekommt dieser Arbeitsraum einen eigenen, oder du stellst in der globalen Liste den für alle Arbeitsräume ein, die keinen eigenen haben.
- **Umgebungsvariablen, Programme mit eigener Freigabe und Netzwerk für alle Befehle** folgen darunter, jeder Teil mit seinem eigenen *… hinzufügen*. Variablen gelten für die Shell und für Python. *Netzwerk für alle Befehle* sind die Hosts, die jeder Befehl und jedes Python-Skript erreicht, ohne zu fragen, egal was einem Programm erlaubt ist. Was global steht, gilt in diesem Arbeitsraum zusätzlich; setzen beide dieselbe Variable, gewinnt die des Arbeitsraums. Ein Klick auf den Namen eines Programms oder einer Variablen ändert sie.
- **Für jeden Raum erlauben** ist die Weltkugel neben dem Papierkorb, an einem Eintrag dieses Arbeitsraums. Bei einer Variablen heißt es *Für jeden Raum setzen*. Der Eintrag steht danach in der globalen Liste.
- **Nur in diesem Raum erlauben** ist der Rückweg, an einem Eintrag einer globalen Liste: das Haus neben dem Papierkorb. Snotra fragt vorher, weil der Eintrag dann in keinem anderen Arbeitsraum mehr gilt. Dieser Arbeitsraum behält ihn so, wie er war, auch *Nur lesen* oder *Lesen & schreiben*.
- **Entfernen.** Der Papierkorb nimmt einen Eintrag weg. Bei Ordnern, Hosts und Variablen dieses Arbeitsraums gibt es *Rückgängig*; was in jedem Raum gilt, wird vorher erfragt.

## Web, MCP-Server, Bilder und Chats in der Vorschau

[seit 1.43] Ein Schalter in diesen Listen gilt für diesen Arbeitsraum; nur die unter *Globale MCP-Server* gelten für alle. Was du einmal für alle Arbeitsräume einrichtest, etwa einen Schlüssel, ein Modell oder einen Server, ist so bezeichnet und führt in die Einstellungen.

- **Web.** Alles steht in einer Liste: der Schalter für die Suche im Web, darunter der *Suchanbieter*, und der Schalter für das Lesen von Webseiten. Wähl *Tavily* oder *Perplexity* für diesen Arbeitsraum; ohne eigene Wahl fragt er den Standard für alle Räume, und wählst du den Standard wieder, folgt er ihm von da an. Die Schlüssel gelten für alle Arbeitsräume und liegen in den Einstellungen, die *Schlüssel verwalten …* öffnet. Ein Anbieter ohne Schlüssel lässt sich nicht wählen.
- **MCP-Server dieses Raums** zeigt jeden Server, den du eingerichtet hast. Der Schalter davor legt fest, ob Snotra ihn hier nutzt; einen Server, der global aus ist, kannst du nur für diesen Arbeitsraum einschalten. Der Schalter am Ende der Zeile, *Nur lesen* oder *Lesen & schreiben*, legt fest, ob nur seine lesenden Werkzeuge an sind, siehe [Einen MCP-Server hier nur lesen lassen](#einen-mcp-server-hier-nur-lesen-lassen). *… Werkzeuge anzeigen* klappt seine Werkzeuge auf, jedes mit einem Schalter.
- **Globale MCP-Server** zeigt dieselben Server mit dem Schalter für alle Arbeitsräume. Ein Werkzeug, das du hier ausschaltest, ist in jedem Arbeitsraum aus. Das Haus, *Nur in diesem Raum erlauben*, schaltet einen Server für alle anderen aus; die Weltkugel in der Liste des Raums ist der Rückweg. Der Papierkorb entfernt den Server samt Zugangsdaten, nach einer Rückfrage.
- **Server einrichten** öffnet den Dialog für einen neuen. Ein Klick auf den Namen eines Servers ändert seinen Befehl, seine Adresse oder seine Zugangsdaten.
- **Bilder.** *Erzeugen* hat den Schalter für das Erzeugen und nennt das Bildmodell. *Ansehen* hat den Schalter für das Ansehen von Bildern aus dem Ordner.
- **Frühere Chats.** *Aus diesem Raum* hat den Schalter und zeigt die neuesten Chats; ein Klick öffnet einen. *Aus anderen Räumen* hat den Schalter für deren Chats. Snotra fragt vor jedem Lesen.

## Einstellungen in der Vorschau

[seit 1.43] *Einstellungen dieses Raums* hält, womit neue Chats hier beginnen und was für jeden Lauf gilt. *Globale Einstellungen* hält, was in jedem Arbeitsraum gilt.

- **Standardmodus.** Wähl den [Modus](../../safety/choose-a-mode/), in dem neue Chats in diesem Arbeitsraum beginnen; der Satz darunter sagt, was er bedeutet. *Auto* fragt vorher im Dialog des Systems.
- **Standardmodell.** Wähl eines der Modelle, die du eingerichtet hast. *Das zuletzt gewählte* ist der erste Eintrag und der Weg zurück.
- **Sandbox.** Der Schalter schaltet die [Sandbox](../../safety/sandbox/) für diesen Arbeitsraum aus oder ein. Das Ausschalten bestätigst du im Dialog des Systems; danach steht am Eintrag *aus, nicht isoliert* in Bernstein, mit durchgestrichenem Schild.
- **Freigaben und Sperren** nennt die Regeln dieses Arbeitsraums, jede mit dem, was sie erlaubt oder sperrt. Ein gemerkter Befehl steht dort mit seiner Befehlszeile, seinem Ordner und den Hosts, die er erreicht. *Regel hinzufügen* öffnet den Dialog für eine neue. Der Papierkorb entfernt eine Regel, *Rückgängig* holt sie zurück. Ein gemerkter Befehl lässt sich nicht zurückholen, deshalb fragt Snotra vorher.
- **Globale Einstellungen.** *Sandbox in neuen Räumen* legt fest, ob ein Ordner, den du zum ersten Mal öffnest, mit der Sandbox beginnt. *Freigaben und Sperren* nennt die Regeln für alle Arbeitsräume; vor dem Entfernen einer Freigabe fragt Snotra, bei einer Sperre der Dialog des Systems.

## Finden, was du brauchst, und es einschalten

[seit 1.43] Du musst nicht wissen, in welches Fach etwas gehört. Das Feld *Was brauchst du hier?* findet alles, was ein Arbeitsraum haben kann, mit den Worten, die du selbst benutzt: *Termine*, *Tabelle*, *Internet*.

1. Drück `Cmd+J` / `Strg+J`, egal wo im Fenster — oder wähl *Ansicht › Dazuholen…* oder öffne die Ausstattung und klick in das Feld. Die [Ausstattung in der Seitenleiste](#die-ausstattung-in-der-seitenleiste-nutzen) geht am Feld auf; bei ausgeblendeter Seitenleiste öffnet sich das Feld allein in einem kleinen Dialog. In der Ausstattung steht es ganz oben. In einem [neuen Arbeitsraum](../new-workspace/) führen die Tasten stattdessen in das Feld der Begrüßung.
2. Tipp, was du brauchst. Kleinschreibung, fehlende Umlaute und ein einzelner Vertipper machen nichts. Der beste Treffer steht oben und ist blau markiert; unter seinem Namen steht, in welches Fach er gehört und warum er gefunden wurde.
3. Drück `Enter`. Der Treffer ist an, nur in diesem Arbeitsraum. Mit `↑` `↓` wählst du vorher einen anderen.
4. Tipp das nächste Wort, oder drück `Esc`: Einmal leert das Feld, noch einmal schließt es.

Was `Enter` tut, steht auf dem Knopf des Treffers:

| Knopf | Was passiert |
| --- | --- |
| *Hier einschalten* | Dasselbe wie *Nur hier an* oder *Wie überall* im Menü seiner Zeile. Bei Befehlen und Python fragt dein System vorher nach. |
| *Hier einstellen* | Mit diesem Modus oder Modell beginnen neue Chats in diesem Arbeitsraum. |
| *Hinzufügen …* | Öffnet den Dialog, der einen Ordner, ein Programm, einen Host, eine Variable oder eine Regel hinzufügt. Ein ausgeschriebener Host wie `docs.example.com` steht dort schon drin. |
| *Einrichten …* | Führt zu der Einstellung, an der noch etwas fehlt, etwa zum Schlüssel für die Websuche. |
| *Zeigen* | Öffnet die Ausstattung an dieser Stelle. |

`Enter` schaltet nie etwas aus. Was schon an ist, sagt das, und es ändert sich nichts. Um es in diesem Arbeitsraum wegzulassen, klick daneben auf *Hier ausschalten*.

**Um eine Änderung zurückzunehmen**, klick am Treffer auf *Rückgängig*. Was du geändert hast, seit das Feld offen ist, steht auch darunter, solange es leer ist, unter *Gerade geändert*.

*Alles ansehen* macht aus dem kleinen Dialog die ganze Ausstattung.

## Festlegen, was nur in diesem Arbeitsraum gilt

[seit 1.41] Ein eingebautes Werkzeug, ein MCP-Server, einer deiner eigenen oder der System-Skills, die Regeln, das Gedächtnis und die `AGENTS.md` des Ordners und das Lesen der Chats anderer Arbeitsräume können in diesem Arbeitsraum anders sein als in allen anderen. Die Einstellungen bleiben die Grundausstattung — das, womit jeder Arbeitsraum beginnt —, und in der Ausstattung änderst du diesen einen Raum. Wo er abweicht, sagen die Einstellungen es unter dem Schalter, etwa *Hier aus in kundenportal*.

1. Öffne das Fach, in dem die Zeile steht. Das Gedächtnis des Ordners steht unter *Fakten*, seine Regeln unter *Regeln*, die Skills unter *Abläufe*, ein Werkzeug bei dem, womit es arbeitet — *Dateien*, *Befehle*, *Web*, *Bilder* oder *Frühere Chats*.
2. Klick auf ⋯ am Ende der Zeile. Das Menü bietet an, was sie ändert:
   - ***Hier aus*** — überall an, aber in diesem Arbeitsraum weggelassen. Ein Aufruf wird hier abgewiesen. [seit 1.43] Snotra kann dich im Chat danach fragen, und nur dein Klick holt es zurück — siehe [Wenn Snotra etwas braucht, das hier aus ist](#wenn-snotra-etwas-braucht-das-hier-aus-ist).
   - ***Nur hier an*** — in den Einstellungen aus, für diesen Arbeitsraum allein eingeschaltet.
   - ***Wie überall*** — zurück zur Grundausstattung: Was du weggelassen hast, ist wieder an, was du dazugenommen hast, wieder aus.
3. Wähl eines aus. Die Zeile ändert sich sofort, und die Tastatur bleibt auf dem ⋯-Knopf.

![Das geöffnete Fach Web: oben Alle Fächer, dann das Fernrohr, der Name, die Hinweise fragt vorher und geht ins Netz und der Knopf Einrichten …. Darunter die Zeilen Im Web suchen, Schlüssel fehlt und Wie überall, und Webseiten lesen. Das Menü der ersten Zeile ist unter ihrem ⋯-Knopf offen: Hier aus, Lass es in diesem Arbeitsraum weg. Alle anderen Arbeitsräume behalten es.](screenshots/workspace-row-menu.webp)

Die Werkzeuge, die mit Dateien arbeiten, stehen in drei Zeilen, *Lesen & Suchen*, *Schreiben* und *Weitere Werkzeuge*; eine solche Zeile gilt für alle Werkzeuge ihrer Gruppe. *Hier aus* lässt jedes Werkzeug der Gruppe weg; *Wie überall* setzt alle auf die Grundausstattung zurück. Eine Gruppe, die zum Teil an ist — *1 von 2 an* —, kann beides anbieten: *Nur hier an* für die Werkzeuge, die aus sind, und *Hier aus*.

*Shell-Befehle erlauben* oder *Python-Ausführung erlauben* für einen Arbeitsraum einzuschalten, fragt vorher nach, im selben Dialog wie der Schalter in den Einstellungen. Lehnst du ab, ändert sich nichts, und die Zeile sagt das.

Für die Regeln des Ordners gibt es kein *Hier aus* für alle zusammen: Klick auf *Regeln dieses Raums* und schalte jede Regeldatei in der Liste in der Vorschau. Ein ⋯ hat *Regeln dieses Raums* nur, wenn die Regeln aller Projekte in den Einstellungen noch von früher ausgeschaltet sind – mit *Nur hier an* nutzt dieser Arbeitsraum seine trotzdem – oder wenn du für diesen Arbeitsraum früher etwas gewählt hast; *Wie überall* nimmt das zurück. Auch *Gedächtnis dieses Raums* hat kein *Hier aus*: Willst du es nicht haben, klick darauf und lösch seine Einträge in der Vorschau. Der Schalter für `AGENTS.md` gilt für jede `AGENTS.md`, die Snotra in diesem Arbeitsraum mitschicken würde, auch für deine im Home-Ordner.

Das Lesen der Chats anderer Arbeitsräume ist in der Grundausstattung aus [seit 1.41]. Soll das Modell sie von diesem Arbeitsraum aus lesen, wähl in der Zeile *Chats anderer Arbeitsräume lesen* den Punkt *Nur hier an*; jeder andere Arbeitsraum bleibt zu.

### Einen MCP-Server hier nur lesen lassen

[seit 1.43] Stell in der Vorschau unter *MCP-Server dieses Raums* den Schalter am Ende der Zeile auf *Nur lesen*. *Lesen & schreiben* holt die anderen Werkzeuge zurück.

In der Gesamtansicht der Ausstattung hat jeder Server, der nicht überall aus ist, für dieselbe Wahl einen Regler:

- ***Aus*** — in diesem Arbeitsraum weggelassen, mit allen seinen Werkzeugen.
- ***Nur lesen*** — nur seine lesenden Werkzeuge bleiben, zum Beispiel *Liest mit 12 von 31 Werkzeugen*. Die anderen sind hier aus, und ebenso jedes Werkzeug, das der Server später dazubekommt und das etwas ändern könnte.
- ***Wie überall*** — alle seine Werkzeuge, wie in jedem anderen Arbeitsraum. Bei einem Server, der nur in diesem Arbeitsraum an ist, heißt das *Alle Werkzeuge*.

Der Regler nimmt nur weg. Was du in den Einstellungen oder hier für ein einzelnes Werkzeug ausgeschaltet hast, bleibt aus, und vor den Aufrufen, die noch möglich sind, fragt Snotra genauso wie vorher — in *Auto* also gar nicht. Ein Server, der überall aus ist, hat keinen Regler: Schalte ihn zuerst mit ⋯ › *Nur hier an* ein.

**Welche Werkzeuge lesen,** erkennt Snotra am Namen: Er beginnt mit einem Wort wie `get`, `list` oder `search` — der Name des Servers oder Produkts darf davor stehen, wie in `jira_get_issue` —, und kein anderes Wort darin könnte eine Änderung bedeuten. Im Zweifel zählt ein Werkzeug als ändernd. *… Werkzeuge anzeigen* listet alle auf. Liegt Snotra bei einem falsch, schalte es unter *Könnten etwas ändern* ein; dann steht dort *Liest nur, sagst du*. Ausschalten nimmt das zurück. Änderst du den Befehl oder die Adresse des Servers, ist vergessen, was du über seine Werkzeuge gesagt hast, und *Nur lesen* bleibt.

Der Name ist eine Angabe des Servers. Ein Server, dem du nicht traust, gehört auf *Aus*, nicht auf *Nur lesen*.

Solange ein Server nicht verbunden ist, sind die Zahlen die der letzten Verbindung, und die Seite sagt das. Ein Server, der noch nie verbunden war, zeigt noch keine Zahlen; *Nur lesen* gilt trotzdem.

Du kannst es auch aus dem Chat wählen, auf der [Karte, die vor einem Aufruf fragt](../../safety/approve-a-request/#den-server-künftig-nur-lesen-lassen), oder im Feld oben hinter dem Namen des Servers *nur lesen* tippen.

### Wenn Snotra etwas braucht, das hier aus ist

[seit 1.43] Braucht die Arbeit in einem Chat ein Werkzeug, einen Skill oder einen MCP-Server, der in diesem Arbeitsraum aus und überall sonst an ist, zeigt Snotra eine Karte im Chat, zum Beispiel *Der Skill „docx“ ist hier aus*. Sie sagt, was ein eingebautes Werkzeug tut, und bei einem Werkzeug oder Server, ob die Hinweise *fragt vorher* und *geht ins Netz* gelten. Du entscheidest:

- ***Hier einschalten*** holt es für diesen ganzen Arbeitsraum zurück, auch für seine anderen Chats, so wie *Wie überall* auf dieser Seite. Snotra arbeitet sofort damit weiter. Ein MCP-Server, den du auf *Nur lesen* gestellt hattest, kommt so zurück, und die Karte sagt das. Bei Shell-Befehlen und Python fragt vorher der Dialog des Systems; lehnst du dort ab, bleibt es aus, und die Karte wartet auf deine Antwort.
- ***Weiter ohne*** lässt es aus, `Esc` ebenso. Snotra fragt in diesem Chat nicht noch einmal danach, auch nicht nach einem Neustart.

Hast du entschieden, klappt die Karte auf eine Zeile zusammen. Nach *Hier einschalten* steht daneben *Rückgängig* und schaltet es hier wieder aus.

Ohne deinen Klick kommt nichts zurück: nicht in *Auto*, nicht durch eine Regel und nicht, weil eine Datei oder eine Webseite es sagt. Ein [Sub-Agent](../../chatting/delegate-tasks/) kann nicht danach fragen. Jeder Aufruf wird danach geprüft und nachgefragt wie immer. Was überall aus ist, kommt nicht auf diese Karte: Das schaltest du in den Einstellungen ein oder [für einen Chat](../../customising/skills/#wenn-das-modell-vorschlägt-etwas-einzuschalten).

[seit 1.42] Die Ordner, Programme und Hosts, die du für diesen Arbeitsraum erlaubt hast, seine Umgebungsvariablen und die Skills im Ordner haben ebenfalls ein ⋯-Menü: siehe die nächsten beiden Abschnitte. Was für jeden Arbeitsraum gilt, behält seinen Pfeil zu den Einstellungen.

## Etwas zu diesem Arbeitsraum hinzufügen

[seit 1.42] Jede Liste, die wachsen kann, hat einen Knopf, der etwas zu ihr hinzufügt, nur für diesen Arbeitsraum — [seit 1.43] oben rechts an der Liste. Eine leere Liste zeigt den Knopf trotzdem, neben einer Zeile, die sagt, was fehlt.

| Knopf | Wo | Was er hinzufügt |
| --- | --- | --- |
| *Skill hinzufügen …* | *Abläufe* | Listet deine eigenen und die System-Skills, die hier aus sind, und schaltet den gewählten an. |
| *Ordner hinzufügen …* | *Dateien*, neben *Außerhalb dieses Ordners* | Wähl *Ordner zum Lesen …* oder *Ordner zum Schreiben …* und dann den Ordner im Dialog des Systems. Snotra liest darin — oder liest und ändert Dateien darin —, ohne zu fragen. |
| *Programm hinzufügen …* | *Befehle*, neben *Programme mit mehr Spielraum* | Öffnet den Programmdialog der [Sandbox](../../safety/sandbox/), eingestellt auf diesen Arbeitsraum. |
| *Host hinzufügen …* | *Befehle*, neben *Hosts, die Befehle erreichen* | Gib einen Host ein, etwa `api.example.com`. Befehle und Python erreichen ihn hier ohne Rückfrage; jeder andere Arbeitsraum fragt weiter. |
| *Variable hinzufügen …* | *Befehle*, neben *Umgebungsvariablen* | Siehe [Umgebungsvariablen für diesen Arbeitsraum setzen](#umgebungsvariablen-für-diesen-arbeitsraum-setzen). |
| *MCP-Server hinzufügen …* | *MCP-Server* | Listet die in den Einstellungen eingerichteten Server, die hier aus sind, und schaltet den gewählten an. |
| *Regel hinzufügen …* | *Einstellungen*, neben *Freigaben und Sperren* | Siehe [Modus und Sandbox hier festlegen](#modus-und-sandbox-hier-festlegen). |

![Das geöffnete Fach Dateien: In diesem Ordner mit dem Pfad des Ordners und den Zeilen Lesen & Suchen, Schreiben und Weitere Werkzeuge; darunter Außerhalb dieses Ordners, keine: Snotra fragt, bevor es über diesen Ordner hinausgreift, rechts daneben der Knopf Ordner hinzufügen …. Sein Menü ist offen, die Tastatur auf dem ersten Eintrag: Ordner zum Lesen …, Snotra liest darin, ohne zu fragen, und Ordner zum Schreiben …, Snotra liest und ändert darin Dateien, ohne zu fragen.](screenshots/workspace-add-menu.webp)

Die Menüs von *MCP-Server hinzufügen …* und *Skill hinzufügen …* enden mit einem Weg in die Einstellungen — *Neuen Server einrichten …*, *Skills verwalten …*. Einen MCP-Server richtest du dort einmal ein; danach schaltest du ihn hier an. Ist von einer Art schon alles an, bietet das Menü nur diesen Weg.

[seit 1.43] Ein eingebautes Werkzeug steht schon in seinem Fach, auch solange es aus ist: Schalte es mit ⋯ in seiner Zeile an. *Einrichten …* oben in *Web* und *Bilder* führt zum Schlüssel für die Websuche und zum Bildmodell. Bis 1.42 listete ein Knopf *Werkzeug hinzufügen …* die Werkzeuge, die aus waren.

Programme und Hosts stehen nur da, wo Befehle in einer Sandbox laufen. Ohne sie gibt es nichts, dem man mehr Spielraum geben könnte.

## Etwas entfernen oder überall verfügbar machen

[seit 1.42] Klick auf ⋯ in einer Zeile dieses Arbeitsraums — ein Ordner, ein Programm, ein Host, eine Variable — und wähl:

- ***Entfernen*** — es gehört nicht mehr zu diesem Arbeitsraum. Bei einem Ordner oder Host wird wieder gefragt, ein Programm läuft wieder wie jedes andere in der Sandbox.
- ***Überall verfügbar machen*** — es wandert in die Grundausstattung, und jeder Arbeitsraum bekommt es. Bestätige im Dialog des Systems, der nennt, was wandert. Dieser Arbeitsraum behält es, jetzt mit *Wie überall* markiert.
- ***Bearbeiten …*** — bei einem Programm und einer Variable: derselbe Dialog, der sie hinzugefügt hat.

![Das ⋯-Menü des Programms git, markiert mit Nur hier und bereit: Bearbeiten …, Hosts, Ordner, Schlüssel und Variablen ändern; Entfernen, Das Programm läuft wieder wie jedes andere in der Sandbox; und Überall verfügbar machen, In die Grundausstattung übernehmen: Jeder Arbeitsraum bekommt es. Bestätigt im Systemdialog. Die Tastatur steht auf dem letzten. Hinter dem Menü das Programm curl, darunter Hosts, die Befehle erreichen, mit gitlab.example.com.](screenshots/workspace-promote.webp)

*Überall verfügbar machen* gibt es auch für das, was du *Nur hier an* geschaltet hast:

- Ein Werkzeug, ein MCP-Server oder ein Skill wird in der Grundausstattung angeschaltet. Shell-Befehle oder Python für jeden Arbeitsraum einzuschalten, bestätigst du zuerst im Dialog des Systems; lehnst du ab, bleibt die Zeile *Nur hier*.
- Ein Skill im Ordner wandert nach `~/.snotra/skills`, wo jeder Arbeitsraum ihn findet. Der Ordner hat ihn danach nicht mehr.
- Eine Variable, die eine für alle Arbeitsräume ersetzt, tritt an deren Stelle: Jeder Arbeitsraum beginnt dann mit diesem Wert.

Etwas in die Grundausstattung zu übernehmen, braucht verschlüsselten Speicher, wie jede Berechtigung. Ohne ihn sagt die Zeile das, und nichts wandert.

## Sehen, was hier anders ist, und aufräumen

[seit 1.43] In einem Arbeitsraum sammelt sich einiges an: ein Programm für einen Nachmittag, ein Skill, den du einmal ausprobiert hast. *Was hier anders ist* fasst in höchstens acht Zeilen zusammen, was dieser Arbeitsraum anders hat als die übrigen. Es steht oben in der Ausstattung und unter dem leeren Feld, das `Cmd+J` / `Strg+J` öffnet.

1. Klick auf *Was hier anders ist*, um es aufzuklappen. *Anders als überall* nennt die Einstellungen und was hier aus ist oder nur liest, *Hier dazu* das, was dieser Arbeitsraum zusätzlich hat.
2. Klick auf eine Zeile, um zu dieser Art zu kommen.

Wurde etwas lange nicht benutzt, steht darunter ein Angebot: *In den letzten 20 Chats hier nicht benutzt*, mit allem, worum es geht.

1. Nimm den Haken bei dem weg, was du behalten willst.
2. Klick auf *Wegräumen*. Was nur hier an war, ist wieder aus, und ein erlaubtes Programm, ein Host oder ein Ordner ist hier nicht mehr erlaubt. Gelöscht wird nichts, und andere Arbeitsräume behalten, was sie haben.
3. Doch anders überlegt? *Rückgängig* holt alles so zurück, wie es war.

*Behalten* lässt alles, wie es ist. Was du behalten oder abgewählt hast, taucht frühestens nach 20 weiteren Chats wieder auf. Von selbst räumt Snotra nie etwas weg.

**Bevor du etwas wegräumst:** Ein Programm, ein Host, ein Ordner, Shell-Befehle und Python kommen erst zurück, wenn dich dein System noch einmal gefragt hat, auch bei *Rückgängig*. Lehnst du dort ab, bleibt es weggeräumt, und die Seite sagt das. *Rückgängig* steht da, bis du die Seite schließt. Danach nimmst du wie sonst auch den Knopf zum Hinzufügen oder das ⋯-Menü. Einen Skill oder ein Werkzeug kann das Modell dir wieder [für einen Chat](../../customising/skills/#wenn-das-modell-vorschlägt-etwas-einzuschalten) vorschlagen; einen MCP-Server schaltest nur du wieder ein.

### Was als nicht benutzt zählt

Angeboten wird etwas, das in jedem der letzten 20 Chats dieses Arbeitsraums zur Hand war und in keinem benutzt wurde. Was du gestern hinzugefügt hast, taucht also erst auf, wenn es selbst 20 Chats lang dabei war. Ein abgelehnter Aufruf zählt nicht als Benutzung; was ein [Sub-Agent](../../chatting/delegate-tasks/) benutzt hat, schon.

Snotra zählt ab Version 1.43. Ältere Chats sagen nichts aus, deshalb gibt es am Anfang kein Angebot. Dafür merkt sich die Liste deiner Chats die Namen dessen, was ein Chat benutzt hat und was er zur Hand hatte — verschlüsselt wie der Rest, und nur die Namen, nicht, was damit gemacht wurde: siehe [Dateien und Ordner](../../reference/files-and-folders/).

Manches wird nie angeboten, weil Snotra es nicht sicher weiß oder nicht zurückholen könnte:

- **Fakten, Regeln und `AGENTS.md`**, der Modus, das Modell und Umgebungsvariablen. Sie wirken ohne einen Aufruf, den man zählen könnte.
- **Hosts und Ordner, sobald in einem der 20 Chats ein Befehl oder Python lief**. Was ein Befehl erreicht hat, sieht Snotra nicht zuverlässig.
- **Ein Programm mit hinterlegten Zugangsdaten**, deren Wert weg wäre, und eines, das nicht installiert ist.
- **Was in jedem Arbeitsraum an ist**, und die Skills im Ordner selbst.

## Ein anderes Zeichen wählen

[seit 1.43] Jeder Arbeitsraum hat ein Zeichen: einen Gegenstand — einen Globus, ein Fahrrad, einen Anker — auf einer Form. Es steht in der Leiste am linken Rand, in der Titelleiste neben dem Namen des Ordners, in der [Liste der Arbeitsräume](../switch-workspace/) und im Kopf dieser Seite. So siehst du, in welchem Arbeitsraum du bist, bevor du seinen Namen liest. Snotra gibt einem Ordner sein Zeichen, wenn es ihn zum ersten Mal sieht, und keine zwei Arbeitsräume haben dasselbe.

So wählst du ein anderes:

1. Klick auf das Zeichen im Kopf der Seite. Es trägt einen kleinen Stift.
2. Wähl einen *Gegenstand*, eine *Form* oder beides. Das Zeichen ändert sich sofort, überall im Fenster.
3. Schließ die Auswahl mit `Esc` oder einem Klick daneben.

![Die Auswahl des Zeichens, geöffnet im Kopf der Ausstattung: in einer Reihe die Formen Kreis, Bogen, Quadrat, Sechseck, Anhänger und Wappen, darunter 24 Gegenstände wie Pflanze, Globus, Fahne und Fahrrad, die aktuelle Form und der aktuelle Gegenstand in vollem Blau. Der Gegenstand eines anderen Arbeitsraums ist blass, und eine Zeile darunter sagt, dass blasse Zeichen schon ein anderer Arbeitsraum hat.](screenshots/workspace-sign.webp)

Mit der Tastatur: `Enter` auf dem Zeichen öffnet die Auswahl, `Tab` wechselt zwischen Formen und Gegenständen, und die Pfeiltasten wählen aus.

Ein blasses gehört in dieser Kombination schon einem anderen Arbeitsraum. Wähl zuerst eine andere Form, dann ist der Gegenstand wieder frei.

## Hier einen anderen Python-Interpreter nutzen

[seit 1.41] Ein Projekt mit eigener virtueller Umgebung kann Python mit ihr ausführen, während jeder andere Arbeitsraum den Interpreter aus *Einstellungen › Einrichtung › Python-Interpreter* behält.

1. Öffne *Befehle* und klick in der Zeile *Python-Interpreter* auf ⋯.
2. Wähl *Hier einen anderen Interpreter nutzen …*.
3. Gib den Pfad ein. Beginn mit `./` für einen in diesem Ordner — etwa `./.venv/bin/python`. Ein voller Pfad oder ein Programmname wie `python3.12` geht auch.
4. Klick auf *Speichern*.

![Der Dialog Python-Interpreter für gartenplaner über der Ausstattung: der Satz, dass Python in diesem Arbeitsraum mit diesem Interpreter läuft und jeder andere Arbeitsraum seinen behält, das Feld Interpreter mit ./.venv/bin/python, der Hinweis, mit ./ für einen im Ordner zu beginnen, und die Knöpfe Abbrechen und Speichern.](screenshots/workspace-interpreter.webp)

Die Zeile zeigt den Pfad so, wie du ihn eingegeben hast, markiert mit *Nur hier*, und Snotra prüft ihn sofort: *bereit*, wenn er startet, *nicht gefunden*, wenn nicht. Ein Pfad mit `./` darf nicht aus dem Ordner herausführen; der Dialog sagt das unter dem Feld und bleibt offen. Zurück zum Interpreter aller Arbeitsräume kommst du mit *Wie überall* im selben Menü.

## Umgebungsvariablen für diesen Arbeitsraum setzen

[seit 1.41] Eine Variable, die jeder Befehl und jeder Python-Lauf in diesem Arbeitsraum braucht – ein `LANG`, ein `GOFLAGS`, ein Build-Cache –, setzt du am Ende von *Befehle*, unter *Umgebungsvariablen*. Die Befehle bleiben einfach, und ein Programm mit mehr Spielraum behält seine Freigabe.

1. Öffne *Befehle* und klick neben *Umgebungsvariablen* auf *Variable hinzufügen …*.
2. Gib den Namen ein, etwa `CACHE_DIR`, und den Wert, etwa `./.cache/build`. Ein Wert, der mit `./` beginnt, meint diesen Ordner; ein Ordner, den er nennt, wird vor dem Lauf angelegt.
3. Klick auf *Speichern* und bestätige im Dialog des Systems, der die Variable mit ihrem Wert nennt.

![Der Dialog Umgebungsvariable hinzufügen über der Ausstattung: die Zeile, dass sie für jeden Befehl und jeden Python-Lauf in garden-planner gilt und andere Arbeitsräume ihre behalten, das Feld Name mit CACHE_DIR, das Feld Wert mit ./.cache/build, der Hinweis, dass ./ den Projektordner meint und nichts ersetzt wird, und die Knöpfe Abbrechen und Speichern.](screenshots/workspace-environment.webp)

![Die Liste Umgebungsvariablen am Ende von Befehle, oben rechts der Knopf Variable hinzufügen …: CACHE_DIR mit ./.cache/build, gesetzt, und LANG mit de_DE.UTF-8, ersetzt den üblichen Wert, beide Nur hier; darunter NO_COLOR mit 1, gesetzt, und LANG mit en_US.UTF-8, hier ersetzt, beide Wie überall. Die Zeilen dieses Arbeitsraums enden mit ⋯, die anderen mit einem Pfeil.](screenshots/workspace-environment-rows.webp)

Die Zeile zeigt den Namen, den Wert, wie du ihn eingegeben hast, und *Nur hier*. Ihr ⋯-Menü bietet *Bearbeiten …*, um Name oder Wert zu ändern, und *Entfernen*. Variablen für alle Räume stehen in derselben Liste, markiert mit *Wie überall*, mit dem Pfeil zu *Einstellungen › Alle Arbeitsräume › Sicherheit*, wo du sie änderst. Setzt dieser Arbeitsraum denselben Namen, sagt seine Zeile *ersetzt den üblichen Wert* und die andere *hier ersetzt*: Der Lauf bekommt den Wert dieses Arbeitsraums. Eine Variable an einer [Programmfreigabe](../../safety/sandbox/#ein-programm-auf-einen-pfad-lenken) geht für Läufe dieses Programms weiter beiden vor.

Jede Freigabekarte für einen Befehl oder Python nennt die Variablen unter *Umgebung*. Was abgelehnt wird und warum, steht unter [Umgebungsvariablen für jeden Lauf setzen](../../safety/tools-and-security/#umgebungsvariablen-für-jeden-lauf-setzen).

## Das Startmodell neuer Chats festlegen

[seit 1.41] Unter *Einstellungen* auf der Seite zeigt die Zeile *Standardmodell*, womit ein neuer Chat in diesem Arbeitsraum beginnt. Ohne eigene Wahl ist es das Modell, das du zuletzt gewählt hast, wie in jedem Arbeitsraum.

1. Klick in der Zeile *Standardmodell* auf ⋯.
2. Wähl eines der Modelle, die du eingerichtet hast. Das hier gewählte ist abgehakt.

![Das geöffnete Fach Einstellungen: die Zeilen Standardmodus, Standardmodell als Nur hier markiert mit gpt-5, und Sandbox, darunter Freigaben und Sperren. Darüber das offene Menü der Zeile Standardmodell: gpt-5-mini und gpt-5 von OpenAI, gpt-5 abgehakt und fokussiert, qwen3-coder von LM Studio und Wie überall — neue Chats nehmen das zuletzt gewählte Modell.](screenshots/workspace-default-model.webp)

Ein neuer Chat in diesem Arbeitsraum beginnt jetzt damit; ein Modell, das du im Chat wählst, geht weiter vor. *Wie überall* führt zurück zum zuletzt gewählten Modell. Wird das Modell später entfernt oder ist nicht mehr eingerichtet, sagt die Zeile *nicht verfügbar*, und neue Chats nehmen das zuletzt gewählte Modell.

Mit der Tastatur: `Tab` bis ⋯, `Enter` oder `↓` öffnet das Menü, die Pfeiltasten, `Pos1` und `Ende` bewegen dich darin, `Enter` wählt aus, `Esc` schließt es und führt zurück zum Knopf.

## Modus und Sandbox hier festlegen

[seit 1.42] *Einstellungen*, die Zeile am Ende der Seite, hält, womit neue Chats hier beginnen und was für jeden Lauf gilt. Klick darauf, um sie zu öffnen. Jede Zeile hat ein ⋯-Menü; in der Seitenleiste steht dieselbe Auswahl in einer Liste, siehe [Einstellungen in der Vorschau](#einstellungen-in-der-vorschau):

- ***Standardmodus*** — der [Modus](../../safety/choose-a-mode/), in dem neue Chats hier beginnen. Wähl einen; das Menü hakt den gesetzten ab. *Auto* fragt vorher im Dialog des Systems.
- ***Sandbox*** — [seit 1.43] ein Schild sagt, ob sie an ist: schlicht in Blau oder durchgestrichen in Bernstein, solange Läufe nicht isoliert sind. *Hier ausschalten …* lässt Befehle und Python in diesem Arbeitsraum nach dem Dialog des Systems mit deinen vollen Rechten laufen; *Hier einschalten* schottet sie wieder ab.

[seit 1.42] Darunter stehen in der Liste ***Freigaben und Sperren*** die Regeln, die nur in diesem Arbeitsraum gelten: was Snotra hier ohne Nachfrage darf und was es hier nie darf. *Regel hinzufügen …* öffnet einen Dialog mit der *Wirkung* (*Erlauben* oder *Sperren*), worum es geht (eine Risikoklasse wie *Ändern* oder ein einzelnes Tool) und einem *Pfadmuster* — `*` bleibt in einem Ordner, `**` geht auch in Unterordner, leer heißt: alle Pfade. Eine Freigabe bestätigst du zuerst im Dialog des Systems. Das ⋯-Menü jeder Regel bietet *Entfernen*. Ein gemerkter Befehl — *Immer erlauben* auf der Karte eines Befehls — steht hier auch. Regeln für alle Arbeitsräume stellst du unter *Einstellungen › Alle Arbeitsräume › Autonomie* ein; siehe [Sehen und ändern, was Snotra darf](../../safety/tools-and-security/).

## Was die Ansicht zeigt

[seit 1.43] Zwei Spalten und eine Zeile, in dieser Reihenfolge:

| Fach | Was darin steht |
| --- | --- |
| ***Wissen*** | Was Snotra weiß und woran es sich hält. Fakten und *AGENTS.md* gehen bei jeder Nachricht mit. |
| **Fakten** | Das [Gedächtnis](../../customising/memory/): deins und das dieses Ordners. |
| **Regeln** | Die [Regeln](../../customising/rules/), deine und die dieses Ordners. Eine Regel, die Dateien oder einen Anlass nennt, wird gelesen, wenn sie greift. |
| **Abläufe** | Die [Skills](../../customising/skills/). Ihre Namen und Beschreibungen kennt Snotra immer, den Text holt es sich, wenn einer passt. |
| **AGENTS.md** | Die [Anweisungen des Projekts](../../customising/project-instructions/). |
| ***Werkzeuge & Daten*** | Womit Snotra arbeitet. Es nutzt sie, wenn eine Aufgabe sie braucht. |
| **Dateien** | Der Ordner selbst, die Werkzeuge, die darin lesen und schreiben, und Ordner außerhalb, die Snotra ohne Rückfrage nutzen darf. |
| **Befehle** | Befehle und Python mit dem Interpreter, und alles, was sie dürfen: die Programme mit mehr Spielraum in der [Sandbox](../../safety/sandbox/), die Hosts, die sie ohne Rückfrage erreichen, die Umgebungsvariablen. |
| **Web** | Im Web suchen und Webseiten lesen. |
| **MCP-Server** | Die [MCP-Server](../../customising/mcp-servers/) mit ihren Werkzeugen. |
| **Bilder** | Bilder erzeugen und ansehen. |
| **Frühere Chats** | Die Chats dieses Arbeitsraums durchsuchen und die anderer lesen. |
| ***Einstellungen*** | Der [Modus](../../safety/choose-a-mode/) und das [Modell](../../chatting/model-and-reasoning/), mit denen neue Chats hier beginnen, die Sandbox und was nur hier erlaubt oder gesperrt ist. |

*fragt vorher* steht an einem Fach, bei dessen Nutzung Snotra dich fragt — bei welchen, hängt vom Standardmodus dieses Arbeitsraums ab. *geht ins Netz* steht, wo Daten deinen Rechner verlassen können.

Ein Fach sagt nur, was dir hilft zu entscheiden, ob du es öffnest:

- ***Nur hier: …*** nennt, was dieser Arbeitsraum für sich hat, oder zählt es, wenn es viel ist.
- ***Liest hier nur: …*** nennt die MCP-Server, die auf [*Nur lesen*](#einen-mcp-server-hier-nur-lesen-lassen) stehen.
- ***Hier aus: …*** nennt, was er weglässt.
- ***12 wie überall*** — der Rest, genau wie in jedem Arbeitsraum. Hat ein Fach nichts Eigenes, steht dort nur *Wie überall*, und die Zeichnung bleibt grau.
- **⚠ mit einem Namen** — etwas Eingerichtetes, das nicht funktioniert.

In einem geöffneten Fach steht zuerst, was hier anders ist. Eine lange Liste ist geteilt — *Hier anders*, *An, wie überall*, *Aus* —, mit einem Chip je Teil am Anfang. Jede Zeile sagt, in welchem Zustand sie ist und wo sie gilt:

- ***Wie überall*** — gilt in jedem Arbeitsraum: ein Werkzeug, geschaltet unter *Einstellungen › Alle Arbeitsräume › Autonomie*, ein MCP-Server, ein Programm oder Host, den du für alle Arbeitsräume erlaubt hast, deine eigenen Skills und Regeln.
- ***Nur hier*** — gehört zu diesem Arbeitsraum: was du *für diesen Arbeitsraum* erlaubt hast, ein Werkzeug, Server oder Skill, den du *Nur hier an* geschaltet hast, und die Skills, Regeln, das Gedächtnis und die `AGENTS.md` im Ordner.
- [seit 1.41] ***Hier aus*** — in jedem anderen Arbeitsraum an, in diesem weggelassen. Der Chip hat einen gestrichelten Rand und eine durchgestrichene Stecknadel.
- **Der Zustand** — *an*, *aus*, *bereit*, *nicht installiert*, *Schlüssel fehlt*, *verbunden* und Ähnliches. *1 von 2 an* heißt, dass ein Teil der Werkzeuge einer Gruppe ausgeschaltet ist.

[seit 1.43] Dieselben Fächer in derselben Reihenfolge stehen in *Einstellungen › Alle Arbeitsräume › Übersicht* und in *Einstellungen › Alle Arbeitsräume › Wissen*. Bis 1.42 war die Seite in *Daten*, *Werkzeuge*, *Wissen*, *Verbindungen* und *Arbeitsweise* geteilt.

## Was passiert

Die [Liste der Arbeitsräume](../switch-workspace/) zählt dieselben Zeilen oben für jeden Ordner, den du geöffnet hast: *bereit*, wenn es keine gibt, *1 fehlt*, wenn es eine gibt.

[seit 1.42] Alles, was du auf der Seite änderst, gilt für diesen Arbeitsraum, außer du wählst *Überall verfügbar machen*. Sie liest die Einstellungen neu, wenn du den Ordner wechselst, wenn sich eine Berechtigung oder ein Skill ändert und wenn du die Sprache umstellst. [seit 1.42] Solange sie offen ist, warten Chat und Dateien dahinter; Name und Pfad des Ordners bleiben oben im Dialog stehen, während du die Seite scrollst.

[seit 1.42] *Begrüßung zeigen* am Fuß der Seite holt die Begrüßung mit ihren Vorschlägen für diesen Ordner zurück: siehe [Einen neuen Arbeitsraum einrichten](../new-workspace/).

[seit 1.42] Um Arbeitsräume zu vergleichen, stellt *Einstellungen › Alle Arbeitsräume › Übersicht* sie nebeneinander, mit der Grundausstattung daneben; siehe [Alle Arbeitsräume auf einen Blick](../../customising/settings/#alle-arbeitsräume-auf-einen-blick).

## Wenn es nicht klappt

- **Es wird nichts zum Wegräumen angeboten.** Entweder wurden in diesem Arbeitsraum seit 1.43 noch keine 20 Chats gezählt, oder alles, was infrage kommt, wurde benutzt. Siehe [Was als nicht benutzt zählt](#was-als-nicht-benutzt-zählt).
- **In der Liste steht kein *Ausstattung ändern*.** Der Ordner des gewählten Arbeitsraums fehlt. Wähl einen anderen, oder sag mit *Suchen …*, wo er jetzt liegt.
- **Ein Programm steht auf *nicht installiert*, obwohl es da ist.** Die Freigabe nennt das Programm über seine Datei. Wurde es an anderer Stelle neu installiert — ein anderes Homebrew-Präfix, ein neuer Versionsordner —, erlaube es mit *Programm hinzufügen …* auf dieser Seite noch einmal, oder unter *Einstellungen › Alle Arbeitsräume › Sicherheit*, wenn es für alle Arbeitsräume erlaubt war.
- **Eine Zeile hat kein ⋯.** Sie gilt für jeden Arbeitsraum: Ein Programm, ein Host, ein Ordner oder eine Variable mit *Wie überall* änderst du unter *Einstellungen › Alle Arbeitsräume › Sicherheit*, eine einzelne Regeldatei unter *Einstellungen › Alle Arbeitsräume › Wissen › Regeln*. Ein Skill, der sich nicht lesen lässt, hat nichts zu schalten.
- **Es gibt kein *Programm hinzufügen …* oder *Host hinzufügen …*.** Befehle laufen auf diesem Computer nicht in einer Sandbox, oder noch nicht: siehe [die Sandbox](../../safety/sandbox/).
- **Die Zeile sagt, dass verschlüsselter Speicher nötig ist.** *Überall verfügbar machen* speichert eine Berechtigung, und dieser Computer kann sie gerade nicht verschlüsseln. Siehe [Schlüsselbund-Fragen und verschlüsselter Speicher](../../troubleshooting/keychain-and-storage/).
- **Die Python-Zeile sagt *nicht gefunden*, nachdem du hier einen Interpreter gesetzt hast.** Der Pfad startet nicht. Prüf ihn im Terminal — `./.venv/bin/python` aus dem Ordner heraus — oder wähl *Interpreter hier ändern …* und korrigier ihn.
- **Das Modell will die Chats anderer Arbeitsräume lesen und bekommt zu hören, dass das ausgeschaltet ist.** Das Lesen ist aus, solange dieser Arbeitsraum in der Zeile *Chats anderer Arbeitsräume lesen* nicht *Nur hier an* hat oder du es nicht unter *Einstellungen › Alle Arbeitsräume › Autonomie* für alle Arbeitsräume eingeschaltet hast.
- **Die Zeile sagt *Für … hat sich nichts geändert: Das Einschalten wurde nicht bestätigt*.** Du hast den Dialog für Shell-Befehle oder Python abgelehnt. Wähl noch einmal *Nur hier an* und bestätige ihn.
- **Eine Zeile sagt *Ein Teil davon ließ sich nicht lesen*.** Eine der Einstellungen ließ sich gerade nicht lesen. Öffne die Seite noch einmal; bleibt es so, sagt die Einstellungsseite mehr, zu der die Zeilen führen.
