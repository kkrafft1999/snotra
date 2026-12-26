---
title: Sehen, was ein Arbeitsraum hat
description: In der Ausstattung steht alles, was Snotra nutzen kann, in diesem Arbeitsraum und in jedem. Sieh nach, was da ist, schalte es für den offenen Ordner an oder aus, füg hinzu, was fehlt, und räum weg, was du nicht mehr brauchst.
sidebar:
  order: 11
---

[seit 1.41] Ein Arbeitsraum ist der offene Ordner mit allem, was Snotra darin nutzen darf. Das alles ist seine **Ausstattung**. [seit 1.43] Sie steht in der Seitenleiste, über dem Dateibaum, mit einem Schalter ganz oben: *Dieser Raum | Global*.

**Unter *Global* pflegst du die Dinge, im Arbeitsraum schaltest du sie.**

- ***Global*** hält, was für jeden Arbeitsraum da ist. Du siehst es, ergänzt es, änderst es und entfernst es; ein An und Aus gibt es dort nicht. Was in einer Liste steht, gilt in jedem Raum, der es mitnutzt, und was du hinzufügst, ist sofort in allen an.
- ***Dieser Raum*** hält die Schalter für den offenen Ordner und das, was nur ihm gehört.

![Die Ausstattung in der Seitenleiste und die Liste, die sie in der Vorschau geöffnet hat. Oben in der Ausstattung der Schalter Dieser Raum | Global, der auf Dieser Raum steht, und das Feld Was brauchst du hier?; darunter die Fächer, von Gedächtnis, Regeln und Skills unter Wissen über Dateien, Befehle, das aus ist, Web, MCP-Server, Bilder und Frühere Chats unter Werkzeuge & Daten bis zu Autonomie & Sicherheit am Ende. Gewählt ist Gedächtnis. Seine Liste daneben hat die Schalter Globales Gedächtnis mitnutzen und Snotra darf sich von selbst etwas merken, beide an; unter Gedächtnis dieses Raums einen Eintrag mit Datum und Papierkorb und Eintrag hinzufügen; und unter Letzte Änderungen diesen Eintrag mit Rückgängig.](screenshots/kit-switch.webp)

In den [Einstellungen](../../customising/settings/) geht es nur noch um die App selbst.

## Was du brauchst

Einen offenen Ordner. Ohne ihn zeigt die Ausstattung *Global*, und es gelten die Schalter des Arbeitsraums, den du zuletzt benutzt hast.

## Die Ausstattung in der Seitenleiste nutzen

[seit 1.43] Zugeklappt ist die Ausstattung eine Zeile: das Wort *Ausstattung* und ein Symbol für jedes Fach, das in diesem Arbeitsraum anders ist, durchgestrichen, wo hier etwas aus ist. Ist nichts anders, steht dort *wie überall*. Halt den Mauszeiger auf ein Symbol, um zu lesen, wofür es steht.

1. Klick auf die Zeile. Die Ausstattung geht auf und hat die ganze Seitenleiste; von den Dateien bleibt nur die Zeile *Dateibaum*. Klick stattdessen auf ein Symbol, um sie an diesem Fach zu öffnen.
2. Wähl oben *Dieser Raum* oder *Global*.
3. Klick auf ein Fach. Seine Liste öffnet sich in der Vorschau.
4. Dort schaltest, ergänzt, änderst und entfernst du. Es wirkt sofort; was Snotra mehr Spielraum gibt, lässt dich dein System bestätigen.
5. Klick auf die Zeile *Dateibaum*, um die Dateien zurückzuholen, oder auf die Zeile *Ausstattung*, um sie zu schließen.

Neben einem Fach steht nur, was eine Ausnahme ist, etwa *Aus* oder *Sandbox hier aus*. Wo etwas deinen Blick braucht, steht ein Warndreieck am Fach und in seiner Liste am Eintrag selbst, mit dem Grund.

Mit der Tastatur: `Tab` zu einem Fach, `↑` und `↓` zum nächsten, `Enter` öffnet seine Liste. Bei jedem Start ist die Ausstattung zu, und du siehst deine Dateien.

### Was in jedem Fach steht

| Fach | *Dieser Raum* | *Global* |
| --- | --- | --- |
| [*Gedächtnis*](../../customising/memory/) | Ob das globale Gedächtnis hier mitgenutzt wird und ob Snotra sich von selbst etwas merkt; die Einträge dieses Raums | Die Einträge für jeden Arbeitsraum |
| [*Regeln*](../../customising/rules/) | Ob die globalen Regeln hier mitgenutzt werden; die [`AGENTS.md`](../../customising/project-instructions/) und die Regeln des Ordners | Deine eigene `AGENTS.md` und deine Regeln |
| [*Skills*](../../customising/skills/) | Ob die globalen Skills hier mitgenutzt werden; die Skills des Ordners | Deine eigenen Skills und die, die mit Snotra kommen |
| *Dateien* | Ordner und Dateien außerhalb, die Snotra hier benutzen darf | Dasselbe für jeden Arbeitsraum und die geschützten Dateien |
| *Befehle* | Je ein Schalter für Python und die Shell; Variablen, Programme und Hosts | Die Python-Version; Variablen, Programme und Hosts |
| *Web* | Je ein Schalter für das Suchen und das Lesen von Seiten; der Suchanbieter | |
| [*MCP-Server*](../../customising/mcp-servers/) | Ein Schalter je Server und wie weit er geht; Server, die nur dieser Raum nutzt | Server einrichten, ändern und entfernen |
| *Bilder* | Je ein Schalter für das Erzeugen und das Ansehen | |
| *Frühere Chats* | Je ein Schalter für die Chats dieses Raums und die anderer | |
| *Autonomie & Sicherheit* | Standardmodus, Standardmodell, Sandbox, Freigaben und Sperren | Freigaben und Sperren für jeden Arbeitsraum, *Zurücksetzen* |

### Wie die Liste eines Raums aufgebaut ist

Jede Liste hat dieselbe Reihenfolge:

1. ***Schalter für diesen Raum.***
2. **Was nur diesem Raum gehört,** ohne Schalter: Was dort steht, gilt. Willst du es nicht mehr, nimmst du es mit dem Papierkorb am Ende der Zeile heraus.
3. ***Letzte Änderungen*** — bei *Gedächtnis*, *Regeln* und *Skills*: was Snotra dort geändert hat, mit *Rückgängig*.

Was global ist, steht in der Liste als eine Zeile, die sagt, wie viel es ist; bei *Befehle* haben Variablen, Programme und Hosts je eine eigene. *Ansehen* öffnet die globale Liste. Ein Schloss statt eines Schalters heißt, dass es immer gilt.

## Ordner und Befehle in der Vorschau

[seit 1.43] Was du Snotra erlaubst, steht unter *Dateien* und *Befehle*, für diesen Arbeitsraum oder für jeden.

- **Dateien.** *Freigaben dieses Raums* beginnt mit dem Ordner selbst, der immer dazugehört. *Ordner hinzufügen* und *Datei hinzufügen* nehmen etwas von außerhalb dazu, zunächst nur zum Lesen.
- **Nur lesen oder Lesen & schreiben.** Der Schalter neben einem Ordner oder einer Datei stellt ein, wie weit Snotra dort gehen darf. Bevor es schreiben darf, fragt der Dialog des Systems; zurück auf *Nur lesen* gilt sofort. An einem geschützten Ort, etwa einem Ordner mit Skills, ist der Schalter gesperrt. Steht ein Ordner weiter oben auf *Lesen & schreiben*, gilt das, und der Eintrag sagt es.
- **Geschützte Dateien** stehen unter *Ausstattung › Global › Dateien*. Bevor Snotra eine davon liest, fragt es immer, egal was sonst erlaubt ist. *Weitere Dateien schützen* ergänzt die eingebauten Muster um ein eigenes, etwa `persoenlich/**`.
- **Die Datei-Werkzeuge** stehen unter der Liste eines Raums. *Hier ausschalten* schaltet eine Gruppe von ihnen in diesem Arbeitsraum aus.
- **Python und Shell** sind in einem neuen Arbeitsraum aus. Schalte sie unter *Ausstattung › Befehle* ein, oder warte, bis Snotra [danach fragt](#wenn-snotra-etwas-braucht-das-hier-aus-ist); dein System lässt dich das bestätigen.
- **Umgebungsvariablen, Programme mit eigener Freigabe und Netzwerk für alle Befehle** haben je einen Teil mit einem eigenen *… hinzufügen*. Variablen gelten für die Shell und für Python. *Netzwerk für alle Befehle* sind die Hosts, die jeder Befehl und jedes Python-Skript erreicht, ohne zu fragen, egal was einem Programm erlaubt ist. Ein Klick auf den Namen eines Programms oder einer Variablen ändert sie.

## Web, MCP-Server, Bilder und Chats in der Vorschau

- **Web.** *Im Web suchen* und *Webseiten lesen* haben je einen Schalter. Unter *Suchanbieter* wählst du *Tavily* oder *Perplexity* für diesen Arbeitsraum; einer ohne Schlüssel lässt sich nicht wählen. *Schlüssel verwalten …* führt zu [den Schlüsseln](../../customising/built-in-tools/#websuche).
- **MCP-Server.** Jeder global eingerichtete Server hat einen Schalter für diesen Arbeitsraum. Der Schalter am Ende seiner Zeile legt fest, wie weit er geht, siehe [Einen MCP-Server hier nur lesen lassen](#einen-mcp-server-hier-nur-lesen-lassen). *… Werkzeuge anzeigen* klappt seine Werkzeuge auf, jedes mit einem Schalter. *Server einrichten* darunter nimmt einen dazu, den nur dieser Raum nutzt.
- **Bilder.** *Bilder erzeugen* und *Bilder ansehen* haben je einen Schalter. *Bildmodell* führt zur Einstellung dafür.
- **Frühere Chats.** *Chats dieses Raums durchsuchen* und *Chats anderer Arbeitsräume lesen* haben je einen Schalter; der zweite ist in einem neuen Arbeitsraum aus, und Snotra fragt vor jedem Lesen. Darunter stehen die neuesten Chats; ein Klick öffnet einen.

## Modus und Sandbox hier festlegen

[seit 1.43] *Ausstattung › Autonomie & Sicherheit* hält, womit neue Chats in diesem Arbeitsraum beginnen und was für jeden Lauf gilt:

- ***Standardmodus*** — der [Modus](../../safety/choose-a-mode/), in dem neue Chats hier beginnen. Der Satz darunter sagt, was Snotra dann allein tut und wovor es fragt; *Im Einzelnen* klappt für jede Art von Aufruf eine Zeile auf. *Auto* fragt vorher im Dialog des Systems.
- ***Standardmodell*** — siehe [den nächsten Abschnitt](#das-startmodell-neuer-chats-festlegen).
- ***Sandbox*** — in jedem neuen Arbeitsraum an. Der Schalter lässt Befehle und Python hier nach dem Dialog des Systems mit deinen vollen Rechten laufen; danach steht am Eintrag *aus, nicht isoliert*, mit durchgestrichenem Schild. Siehe [Befehle in der Sandbox ausführen](../../safety/sandbox/).
- ***Freigaben und Sperren dieses Raums*** — was Snotra hier ohne Nachfrage darf und was es hier nie darf. *Regel hinzufügen* öffnet einen Dialog mit der *Wirkung* (*Erlauben* oder *Sperren*), worum es geht (eine Risikoklasse wie *Ändern* oder ein einzelnes Tool) und einem *Pfadmuster* — `*` bleibt in einem Ordner, `**` geht auch in Unterordner, leer heißt: alle Pfade. Eine Freigabe bestätigst du zuerst im Dialog des Systems. Ein gemerkter Befehl — *Immer erlauben* auf der Karte eines Befehls — steht hier auch. Der Papierkorb entfernt eine Regel, *Rückgängig* holt sie zurück; ein gemerkter Befehl lässt sich nicht zurückholen, deshalb fragt Snotra vorher.
- ***Sitzungsfreigaben*** — was du für einen Chat erlaubt hast, solange es welche gibt. *Widerrufen* beendet eine, *Alle widerrufen* alle.

Am Ende sagt die Liste, was die Sandbox immer tut, egal was du wählst.

Unter *Ausstattung › Global › Autonomie & Sicherheit* stehen die Freigaben und Sperren für jeden Arbeitsraum und *Zurücksetzen*: die Sandbox überall oder alle Berechtigungen. Siehe [Sehen und ändern, was Snotra darf](../../safety/tools-and-security/).

## Das Startmodell neuer Chats festlegen

[seit 1.41] Ohne eigene Wahl beginnt ein Arbeitsraum neue Chats mit dem Modell, das du zuletzt gewählt hast.

1. Öffne *Ausstattung › Autonomie & Sicherheit*.
2. Wähl unter *Standardmodell* eines der Modelle, die du eingerichtet hast. *Das zuletzt gewählte* ist der erste Eintrag und der Weg zurück.

![Das Standardmodell in der Gesamtansicht der Ausstattung: die Zeilen Standardmodus, Standardmodell mit gpt-5, und Sandbox, darunter Freigaben und Sperren. Das Menü der Zeile Standardmodell ist offen: gpt-5-mini und gpt-5 von OpenAI, gpt-5 abgehakt und fokussiert, qwen3-coder von LM Studio und Wie überall — neue Chats nehmen das zuletzt gewählte Modell.](screenshots/workspace-default-model.webp)

Ein Modell, das du im Chat wählst, geht weiter vor. Wird das Modell später entfernt oder ist nicht mehr eingerichtet, sagt der Eintrag das, und neue Chats nehmen das zuletzt gewählte Modell.

## Finden, was du brauchst, und es einschalten

[seit 1.43] Du musst nicht wissen, in welches Fach etwas gehört. Das Feld *Was brauchst du hier?* findet alles, was ein Arbeitsraum haben kann, mit den Worten, die du selbst benutzt: *Termine*, *Tabelle*, *Internet*.

1. Drück `Cmd+J` / `Strg+J`, egal wo im Fenster — oder wähl *Ansicht › Dazuholen…* oder öffne die Ausstattung und klick in das Feld. Bei ausgeblendeter Seitenleiste öffnet sich das Feld allein in einem kleinen Dialog. In einem [neuen Arbeitsraum](../new-workspace/) führen die Tasten stattdessen in das Feld der Begrüßung.
2. Tipp, was du brauchst. Kleinschreibung, fehlende Umlaute und ein einzelner Vertipper machen nichts. Der beste Treffer steht oben und ist blau markiert; unter seinem Namen steht, in welches Fach er gehört und warum er gefunden wurde.
3. Drück `Enter`. Der Treffer ist an, nur in diesem Arbeitsraum. Mit `↑` `↓` wählst du vorher einen anderen.
4. Tipp das nächste Wort, oder drück `Esc`: Einmal leert das Feld, noch einmal schließt es.

Was `Enter` tut, steht auf dem Knopf des Treffers:

| Knopf | Was passiert |
| --- | --- |
| *Hier einschalten* | Es ist in diesem Arbeitsraum an. Bei Befehlen und Python fragt dein System vorher nach. |
| *Hier einstellen* | Mit diesem Modus oder Modell beginnen neue Chats in diesem Arbeitsraum. |
| *Hinzufügen …* | Öffnet den Dialog, der einen Ordner, ein Programm, einen Host, eine Variable oder eine Regel hinzufügt. Ein ausgeschriebener Host wie `docs.example.com` steht dort schon drin. |
| *Einrichten …* | Führt dorthin, wo noch etwas fehlt, etwa zum Schlüssel für die Websuche. |
| *Zeigen* | Öffnet die Ausstattung an dieser Stelle. |

`Enter` schaltet nie etwas aus. Was schon an ist, sagt das, und es ändert sich nichts. Um es in diesem Arbeitsraum wegzulassen, klick daneben auf *Hier ausschalten*.

**Um eine Änderung zurückzunehmen**, klick am Treffer auf *Rückgängig*. Was du geändert hast, seit das Feld offen ist, steht auch darunter, solange es leer ist, unter *Gerade geändert*.

*Alles ansehen* macht aus dem kleinen Dialog die [Gesamtansicht](#was-die-ansicht-zeigt). Unter *Global* durchsucht das Feld, was global ist, und führt zu seiner Liste; geschaltet wird dort nichts.

## Festlegen, was nur in diesem Arbeitsraum gilt

[seit 1.43] Was global ist, ist in jedem Arbeitsraum an. Was du hier nicht willst, schaltest du hier aus; jeder andere Arbeitsraum behält es.

- **Das globale Gedächtnis, die globalen Regeln und Skills** nutzt ein Raum ganz oder gar nicht: *Globales Gedächtnis mitnutzen*, *Globale Regeln mitnutzen*, *Globale Skills mitnutzen*. Eine einzelne globale Regel oder ein einzelner Skill lässt sich nicht für einen Raum ausschalten. Nimm sie aus der globalen Liste und leg sie in die Räume, die sie haben sollen.
- **Ein Werkzeug oder ein MCP-Server** hat einen eigenen Schalter.
- **Python, die Shell und die Chats anderer Arbeitsräume** laufen andersherum: Sie sind aus, bis ein Raum sie einschaltet.
- **Was immer gilt,** sind die globalen Freigaben und Sperren und die geschützten Dateien. Sie haben ein Schloss statt eines Schalters.

Ein [neuer Arbeitsraum](../new-workspace/) beginnt mit den Schaltern des Raums, den du zuletzt benutzt hast.

### Einen MCP-Server hier nur lesen lassen

[seit 1.43] Stell unter *Ausstattung › MCP-Server* den Schalter am Ende der Zeile auf *Nur lesen*. Dann bleiben nur seine lesenden Werkzeuge; die anderen sind hier aus, und ebenso jedes Werkzeug, das der Server später dazubekommt und das etwas ändern könnte. *Lesen & schreiben* holt sie zurück.

Der Schalter nimmt nur weg. Was du für ein einzelnes Werkzeug ausgeschaltet hast, bleibt aus, und vor den Aufrufen, die noch möglich sind, fragt Snotra genauso wie vorher — in *Auto* also gar nicht.

**Welche Werkzeuge lesen,** erkennt Snotra am Namen: Er beginnt mit einem Wort wie `get`, `list` oder `search` — der Name des Servers oder Produkts darf davor stehen, wie in `jira_get_issue` —, und kein anderes Wort darin könnte eine Änderung bedeuten. Im Zweifel zählt ein Werkzeug als ändernd. *… Werkzeuge anzeigen* listet alle auf. Liegt Snotra bei einem falsch, schalte es unter *Könnten etwas ändern* ein; dann steht dort *Liest nur, sagst du*. Ausschalten nimmt das zurück. Änderst du den Befehl oder die Adresse des Servers, ist vergessen, was du über seine Werkzeuge gesagt hast, und *Nur lesen* bleibt.

Der Name ist eine Angabe des Servers. Einen Server, dem du nicht traust, schaltest du aus, statt ihn auf *Nur lesen* zu stellen.

Du kannst es auch aus dem Chat wählen, auf der [Karte, die vor einem Aufruf fragt](../../safety/approve-a-request/#den-server-künftig-nur-lesen-lassen), oder im Feld oben in der Ausstattung hinter dem Namen des Servers *nur lesen* tippen.

### Wenn Snotra etwas braucht, das hier aus ist

[seit 1.43] Braucht die Arbeit in einem Chat ein Werkzeug oder einen MCP-Server, der in diesem Arbeitsraum aus ist, zeigt Snotra eine Karte im Chat, zum Beispiel *Python ausführen ist hier aus*. So kommen auch Python und die Shell zum ersten Mal in einen Raum. Die Karte sagt, was ein eingebautes Werkzeug tut und ob die Hinweise *fragt vorher* und *geht ins Netz* gelten. Du entscheidest:

- ***Hier einschalten*** schaltet es für diesen ganzen Arbeitsraum ein, auch für seine anderen Chats. Snotra arbeitet sofort damit weiter. Ein MCP-Server, den du auf *Nur lesen* gestellt hattest, kommt so zurück, und die Karte sagt das. Bei Shell-Befehlen und Python fragt vorher der Dialog des Systems; lehnst du dort ab, bleibt es aus, und die Karte wartet auf deine Antwort.
- ***Weiter ohne*** lässt es aus, `Esc` ebenso. Snotra fragt in diesem Chat nicht noch einmal danach, auch nicht nach einem Neustart.

Hast du entschieden, klappt die Karte auf eine Zeile zusammen. Nach *Hier einschalten* steht daneben *Rückgängig* und schaltet es hier wieder aus.

Ohne deinen Klick geht nichts an: nicht in *Auto*, nicht durch eine Regel und nicht, weil eine Datei oder eine Webseite es sagt. Ein [Sub-Agent](../../chatting/delegate-tasks/) kann nicht danach fragen. Jeder Aufruf wird danach geprüft und nachgefragt wie immer. Für einen Skill, der nicht benutzt wird, gibt es stattdessen [eine Karte für einen Chat](../../customising/skills/#wenn-das-modell-vorschlägt-etwas-einzuschalten).

## Etwas zu diesem Arbeitsraum hinzufügen

[seit 1.43] *… hinzufügen* steht am Ende der Liste, zu der es etwas ergänzt, auch bei einer leeren. Unter *Dieser Raum* gilt, was du hinzufügst, nur hier, unter *Global* überall.

| Knopf | Fach | Was er hinzufügt |
| --- | --- | --- |
| *Eintrag hinzufügen* | *Gedächtnis* | Etwas, das Snotra wissen soll. |
| *Regel hinzufügen*, *AGENTS.md anlegen* | *Regeln* | Eine neue Datei; sie öffnet sich in der Vorschau, damit du sie schreibst. |
| *Skill hinzufügen* | *Skills* | Einen neuen Skill. Einer, der schon im Ordner liegt, steht unter *Nicht benutzt*, mit *Hinzufügen*. |
| *Ordner hinzufügen*, *Datei hinzufügen* | *Dateien* | Ausgewählt im Dialog des Systems, zunächst nur zum Lesen. |
| *Variable hinzufügen* | *Befehle* | Siehe [Umgebungsvariablen für diesen Arbeitsraum setzen](#umgebungsvariablen-für-diesen-arbeitsraum-setzen). |
| *Programm hinzufügen* | *Befehle* | Öffnet den Programmdialog der [Sandbox](../../safety/sandbox/). |
| *Host hinzufügen* | *Befehle* | Einen Host, etwa `api.example.com`, den Befehle und Python ohne Rückfrage erreichen. |
| *Server einrichten* | *MCP-Server* | Öffnet den [Dialog eines neuen Servers](../../customising/mcp-servers/#einen-server-hinzufügen). |
| *Regel hinzufügen* | *Autonomie & Sicherheit* | Eine [Freigabe oder eine Sperre](#modus-und-sandbox-hier-festlegen). |

![Das Fach Dateien in der Gesamtansicht der Ausstattung: In diesem Ordner mit dem Pfad des Ordners und den Zeilen Lesen & Suchen, Schreiben und Weitere Werkzeuge; darunter Außerhalb dieses Ordners, keine: Snotra fragt, bevor es über diesen Ordner hinausgreift, rechts daneben der Knopf Ordner hinzufügen …. Sein Menü ist offen, die Tastatur auf dem ersten Eintrag: Ordner zum Lesen …, Snotra liest darin, ohne zu fragen, und Ordner zum Schreiben …, Snotra liest und ändert Dateien darin, ohne zu fragen.](screenshots/workspace-add-menu.webp)

Programme und Hosts lassen sich nur hinzufügen, wo Befehle in einer Sandbox laufen. Ohne sie gibt es nichts, dem man mehr Spielraum geben könnte.

## Etwas entfernen oder überall verfügbar machen

[seit 1.43] Die Zeichen am Ende eines Eintrags sagen, was du mit ihm tun kannst:

- **Der Papierkorb** nimmt ihn weg. Bei einer Regel, einer `AGENTS.md` oder einem Skill des Ordners fragt Snotra, was du meinst: *Nicht mehr benutzen* lässt die Datei, wo sie ist — sie steht dann unter *Nicht benutzt* —, *In den Papierkorb* nimmt sie allen weg, die den Ordner nutzen. Bei einem Ordner oder Host wird danach wieder gefragt; ein Programm läuft wieder wie jedes andere in der Sandbox.
- **Die Weltkugel** macht ihn global: *Für jeden Raum erlauben*, bei einer Variablen *Für jeden Raum setzen*, bei einem Skill *Überall verfügbar machen*. Bevor ein Ordner, ein Programm, ein Host, eine Variable oder ein Skill in jeden Raum geht, fragt Snotra. Ein Skill wandert dabei aus dem Ordner nach `~/.snotra/skills`.
- **Das Haus** in einer globalen Liste ist der Rückweg: *Nur in diesem Raum erlauben*. Snotra fragt vorher, weil der Eintrag dann in keinem anderen Arbeitsraum mehr gilt. Dieser behält ihn so, wie er war.

Was diesem Arbeitsraum gehört, holt *Rückgängig* zurück; bei dem, was in jedem Raum gilt, fragt Snotra vor dem Entfernen.

![Das ⋯-Menü des Programms git in der Gesamtansicht der Ausstattung: Bearbeiten …, Hosts, Ordner, Schlüssel und Variablen ändern; Entfernen, Das Programm läuft wieder wie jedes andere in der Sandbox; und Überall verfügbar machen. Die Tastatur steht auf dem letzten. Hinter dem Menü das Programm curl, darunter Hosts, die Befehle erreichen, mit gitlab.example.com.](screenshots/workspace-promote.webp)

Etwas global zu machen, braucht verschlüsselten Speicher, wie jede Berechtigung. Ohne ihn sagt Snotra das, und nichts wandert.

## Hier einen anderen Python-Interpreter nutzen

[seit 1.41] Ein Projekt mit eigener virtueller Umgebung kann Python mit ihr ausführen, während jeder andere Arbeitsraum die *Python-Version* aus *Ausstattung › Global › Befehle* behält.

1. Öffne *Ausstattung › Befehle*. Python muss an sein.
2. Klick neben *Python* auf *Anderen Interpreter wählen …*.
3. Gib den Pfad ein. Beginn mit `./` für einen in diesem Ordner — etwa `./.venv/bin/python`. Ein voller Pfad oder ein Programmname wie `python3.12` geht auch.
4. Klick auf *Speichern*.

![Der Dialog Python-Interpreter für gartenplaner: der Satz, dass Python in diesem Arbeitsraum mit diesem Interpreter läuft und jeder andere Arbeitsraum seinen behält, das Feld Interpreter mit ./.venv/bin/python, der Hinweis, mit ./ für einen im Ordner zu beginnen, und die Knöpfe Abbrechen und Speichern.](screenshots/workspace-interpreter.webp)

Snotra prüft ihn sofort: Der Eintrag zeigt den Pfad mit seiner Version oder eine Warnung, wenn er nicht startet. Ein Pfad mit `./` darf nicht aus dem Ordner herausführen; der Dialog sagt das unter dem Feld und bleibt offen. *Wieder den globalen nutzen* nimmt die Wahl zurück.

## Umgebungsvariablen für diesen Arbeitsraum setzen

[seit 1.41] Eine Variable, die jeder Befehl und jeder Python-Lauf in diesem Arbeitsraum braucht – ein `LANG`, ein `GOFLAGS`, ein Build-Cache –, steht unter *Umgebungsvariablen*. Die Befehle bleiben einfach, und ein Programm mit eigener Freigabe behält sie.

1. Öffne *Ausstattung › Befehle* und klick auf *Variable hinzufügen*.
2. Gib den Namen ein, etwa `CACHE_DIR`, und den Wert, etwa `./.cache/build`. Ein Wert, der mit `./` beginnt, meint diesen Ordner; ein Ordner, den er nennt, wird vor dem Lauf angelegt.
3. Klick auf *Speichern* und bestätige im Dialog des Systems, der die Variable mit ihrem Wert nennt.

![Der Dialog Umgebungsvariable hinzufügen: die Zeile, dass sie für jeden Befehl und jeden Python-Lauf in gartenplaner gilt und andere Arbeitsräume ihre behalten, das Feld Name mit CACHE_DIR, das Feld Wert mit ./.cache/build, der Hinweis, dass ./ den Projektordner meint und nichts ersetzt wird, und die Knöpfe Abbrechen und Speichern.](screenshots/workspace-environment.webp)

Ein Klick auf den Namen einer Variablen ändert sie. Variablen für jeden Arbeitsraum stehen unter *Ausstattung › Global › Befehle* und gelten hier auch. Setzen beide denselben Namen, bekommt der Lauf den Wert dieses Arbeitsraums: Sein Eintrag sagt *ersetzt den üblichen Wert*, der globale *hier ersetzt*. Eine Variable an einer [Programmfreigabe](../../safety/sandbox/#ein-programm-auf-einen-pfad-lenken) geht für Läufe dieses Programms weiter beiden vor.

![Die Umgebungsvariablen in der Gesamtansicht der Ausstattung: CACHE_DIR mit ./.cache/build, gesetzt, und LANG mit de_DE.UTF-8, ersetzt den üblichen Wert, beide Nur hier; darunter NO_COLOR mit 1, gesetzt, und LANG mit en_US.UTF-8, hier ersetzt, beide Wie überall.](screenshots/workspace-environment-rows.webp)

Jede Freigabekarte für einen Befehl oder Python nennt die Variablen unter *Umgebung*. Was abgelehnt wird und warum, steht unter [Umgebungsvariablen für jeden Lauf setzen](../../safety/tools-and-security/#umgebungsvariablen-für-jeden-lauf-setzen).

## Sehen, was hier anders ist, und aufräumen

[seit 1.43] In einem Arbeitsraum sammelt sich einiges an: ein Programm für einen Nachmittag, ein Server, den du einmal ausprobiert hast. *Was hier anders ist* fasst in höchstens acht Zeilen zusammen, was dieser Arbeitsraum anders hat als die übrigen. Es steht oben in der [Gesamtansicht](#was-die-ansicht-zeigt) und unter dem leeren Feld, das `Cmd+J` / `Strg+J` öffnet.

1. Klick auf *Was hier anders ist*, um es aufzuklappen. *Anders als überall* nennt die Einstellungen und was hier aus ist oder nur liest, *Hier dazu* das, was dieser Arbeitsraum zusätzlich hat.
2. Klick auf eine Zeile, um zu dieser Art zu kommen.

Wurde etwas lange nicht benutzt, steht darunter ein Angebot: *In den letzten 20 Chats hier nicht benutzt*, mit allem, worum es geht.

1. Nimm den Haken bei dem weg, was du behalten willst.
2. Klick auf *Wegräumen*. Was nur hier an war, ist wieder aus, und ein erlaubtes Programm, ein Host oder ein Ordner ist hier nicht mehr erlaubt. Gelöscht wird nichts, und andere Arbeitsräume behalten, was sie haben.
3. Doch anders überlegt? *Rückgängig* holt alles so zurück, wie es war.

*Behalten* lässt alles, wie es ist. Was du behalten oder abgewählt hast, taucht frühestens nach 20 weiteren Chats wieder auf. Von selbst räumt Snotra nie etwas weg.

**Bevor du etwas wegräumst:** Ein Programm, ein Host, ein Ordner, Shell-Befehle und Python kommen erst zurück, wenn dich dein System noch einmal gefragt hat, auch bei *Rückgängig*. Lehnst du dort ab, bleibt es weggeräumt, und die Seite sagt das. *Rückgängig* steht da, bis du die Seite schließt. Danach fügst du es wie alles andere wieder hinzu.

### Was als nicht benutzt zählt

Angeboten wird etwas, das in jedem der letzten 20 Chats dieses Arbeitsraums zur Hand war und in keinem benutzt wurde. Was du gestern hinzugefügt hast, taucht also erst auf, wenn es selbst 20 Chats lang dabei war. Ein abgelehnter Aufruf zählt nicht als Benutzung; was ein [Sub-Agent](../../chatting/delegate-tasks/) benutzt hat, schon.

Snotra zählt ab Version 1.43. Ältere Chats sagen nichts aus, deshalb gibt es am Anfang kein Angebot. Dafür merkt sich die Liste deiner Chats die Namen dessen, was ein Chat benutzt hat und was er zur Hand hatte — verschlüsselt wie der Rest, und nur die Namen, nicht, was damit gemacht wurde: siehe [Dateien und Ordner](../../reference/files-and-folders/).

Manches wird nie angeboten, weil Snotra es nicht sicher weiß oder nicht zurückholen könnte:

- **Gedächtnis und Regeln**, der Modus, das Modell und Umgebungsvariablen. Sie wirken ohne einen Aufruf, den man zählen könnte.
- **Hosts und Ordner, sobald in einem der 20 Chats ein Befehl oder Python lief**. Was ein Befehl erreicht hat, sieht Snotra nicht zuverlässig.
- **Ein Programm mit hinterlegten Zugangsdaten**, deren Wert weg wäre, und eines, das nicht installiert ist.
- **Was in jedem Arbeitsraum an ist**, und die Skills im Ordner selbst.

## Ein anderes Zeichen wählen

[seit 1.43] Jeder Arbeitsraum hat ein Zeichen: einen Gegenstand — einen Globus, ein Fahrrad, einen Anker — auf einer Form. Es steht in der Leiste am linken Rand, in der Titelleiste neben dem Namen des Ordners, in der [Liste der Arbeitsräume](../switch-workspace/) und im Kopf der Gesamtansicht. So siehst du, in welchem Arbeitsraum du bist, bevor du seinen Namen liest. Snotra gibt einem Ordner sein Zeichen, wenn es ihn zum ersten Mal sieht, und keine zwei Arbeitsräume haben dasselbe.

So wählst du ein anderes:

1. Klick auf das Zeichen im Kopf der [Gesamtansicht](#was-die-ansicht-zeigt). Es trägt einen kleinen Stift.
2. Wähl einen *Gegenstand*, eine *Form* oder beides. Das Zeichen ändert sich sofort, überall im Fenster.
3. Schließ die Auswahl mit `Esc` oder einem Klick daneben.

![Die Auswahl des Zeichens, geöffnet im Kopf der Ausstattung: in einer Reihe die Formen Kreis, Bogen, Quadrat, Sechseck, Anhänger und Wappen, darunter 24 Gegenstände wie Pflanze, Globus, Fahne und Fahrrad, die aktuelle Form und der aktuelle Gegenstand in vollem Blau. Der Gegenstand eines anderen Arbeitsraums ist blass, und eine Zeile darunter sagt, dass blasse Zeichen schon ein anderer Arbeitsraum hat.](screenshots/workspace-sign.webp)

Mit der Tastatur: `Enter` auf dem Zeichen öffnet die Auswahl, `Tab` wechselt zwischen Formen und Gegenständen, und die Pfeiltasten wählen aus.

Ein blasses gehört in dieser Kombination schon einem anderen Arbeitsraum. Wähl zuerst eine andere Form, dann ist der Gegenstand wieder frei.

## Was die Ansicht zeigt

Die Gesamtansicht zeigt die ganze Ausstattung eines Arbeitsraums auf einmal, in einem Dialog über dem Fenster. Um sie zu öffnen, klick auf die vier Quadrate oben in der Leiste am linken Rand, wähl den Arbeitsraum in der Liste und klick auf *Ausstattung ändern*.

![Die Ausstattung des Demoprojekts in ihrem Dialog: in der Kopfzeile Zeichen, Name und Pfad des Ordners und der Knopf zum Schließen; oben die Zeile, dass glab auf diesem Computer nicht installiert ist, mit dem Knopf Zeigen; darunter die Zeile Was hier anders ist, die zusammenfasst, was aus ist und was es nur hier gibt. Dann zwei Spalten, Wissen und Werkzeuge & Daten, mit einem Fach und einem gezeichneten Gegenstand für jede Art. Befehle trägt die blauen Worte Nur hier: Befehle ausführen, 2 Programme, 1 Host, und glab: nicht installiert; Bilder Hier aus: Bilder erzeugen in gestricheltem Rand. Die Spalten gehen weiter unten weiter; unten der Knopf Schließen.](screenshots/workspace-page.webp)

- **Oben** steht eine Zeile für alles, was eingerichtet ist, aber nicht funktioniert — ein Programm, das auf diesem Computer nicht mehr installiert ist, ein MCP-Server, der nicht erreichbar war. *Zeigen* und *Einstellung öffnen* führen dorthin. Bringt der Ordner eine [Einrichtungsliste](../setup-list/) mit, sagt eine Zeile, wann der Arbeitsraum aus ihr eingerichtet wurde oder wie viele ihrer Anfragen neu sind.
- **Darunter** hat jedes Fach seinen festen Platz. *Nur hier: …* in Blau nennt, was dieser Arbeitsraum für sich hat, *Hier aus: …* mit gestricheltem Rand, was er weglässt, *Liest hier nur: …* die MCP-Server, die auf *Nur lesen* stehen. *12 wie überall* zählt den Rest.
- **Klick auf ein Fach**, um jeden einzelnen Eintrag mit seinem Zustand zu sehen, und auf ⋯ am Ende einer Zeile, um sie zu ändern: *Hier einschalten*, *Hier ausschalten*, *Entfernen*, *Überall verfügbar machen*. Ein Pfeil statt ⋯ führt zur globalen Liste, in der der Eintrag steht.

![Das geöffnete Fach Web: oben Alle Fächer, dann das Fernrohr, der Name, die Hinweise fragt vorher und geht ins Netz und der Knopf Einrichten …. Darunter die Zeilen Im Web suchen, Schlüssel fehlt, Suchanbieter und Webseiten lesen, an. Das Menü der ersten Zeile ist unter ihrem ⋯-Knopf offen: Hier ausschalten.](screenshots/workspace-row-menu.webp)

Mit der Tastatur: `Tab` springt zu einem Fach, die Pfeiltasten wechseln zwischen den Fächern, und `Enter` öffnet eines. `Esc` schließt den Dialog.

## Was passiert

- Was du unter *Dieser Raum* änderst, gilt für den offenen Ordner, ab der nächsten Nachricht. Jeder andere Arbeitsraum bleibt, wie er ist.
- Die [Liste der Arbeitsräume](../switch-workspace/) zählt für jeden Ordner, den du geöffnet hast, was nicht funktioniert: *bereit*, wenn es nichts ist, *1 fehlt*, wenn es eines ist.
- *Begrüßung zeigen* am Fuß der Gesamtansicht holt die Begrüßung mit ihren Vorschlägen für diesen Ordner zurück: siehe [Einen neuen Arbeitsraum einrichten](../new-workspace/).
- [seit 1.43] Kommst du von einer früheren Version, behält jeder bekannte Arbeitsraum genau das, was dort an war. Siehe [Wo die alten Einstellungen jetzt sind](../../customising/settings/#wo-die-alten-einstellungen-jetzt-sind).

## Wenn es nicht klappt

- **Es wird nichts zum Wegräumen angeboten.** Entweder wurden in diesem Arbeitsraum seit 1.43 noch keine 20 Chats gezählt, oder alles, was infrage kommt, wurde benutzt. Siehe [Was als nicht benutzt zählt](#was-als-nicht-benutzt-zählt).
- **In der Liste der Arbeitsräume steht kein *Ausstattung ändern*.** Der Ordner des gewählten Arbeitsraums fehlt. Wähl einen anderen, oder sag mit *Suchen …*, wo er jetzt liegt.
- **Ein Programm sagt *Auf diesem Computer nicht installiert*, obwohl es da ist.** Die Freigabe nennt das Programm über seine Datei. Wurde es an anderer Stelle neu installiert — ein anderes Homebrew-Präfix, ein neuer Versionsordner —, entfern den Eintrag und füg das Programm neu hinzu.
- **Es gibt kein *Programm hinzufügen* oder *Host hinzufügen*.** Befehle laufen auf diesem Computer nicht in einer Sandbox, oder noch nicht: siehe [die Sandbox](../../safety/sandbox/).
- **Ein Schalter sagt *Früher ausgeschaltet*.** Die Regeln, das Gedächtnis oder die `AGENTS.md` dieses Arbeitsraums wurden in einer früheren Version ausgeschaltet. Sobald es wieder an ist, verschwindet dieser Schalter.
- **Ein Schalter springt zurück.** Du hast den Dialog des Systems für Python oder Shell-Befehle abgelehnt. Schalte noch einmal ein und bestätige.
- **Snotra sagt, dass verschlüsselter Speicher nötig ist.** Dieser Computer kann eine Berechtigung gerade nicht verschlüsseln. Siehe [Schlüsselbund-Fragen und verschlüsselter Speicher](../../troubleshooting/keychain-and-storage/).
