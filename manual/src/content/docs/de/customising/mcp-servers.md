---
title: Einen MCP-Server anbinden
description: Hol dir Tools aus anderen Systemen — einem Ticketsystem, einem Wiki, einer Datenbank — über das Model Context Protocol.
sidebar:
  order: 7
---

Über das **Model Context Protocol (MCP)** bekommt Snotra Tools aus anderen Systemen: Jira und Confluence, GitHub, eine Datenbank, einen internen Dienst. Ein MCP-Server bietet solche Tools an, und Snotra reicht sie an das Modell weiter. Er ist entweder ein kleines Programm, das Snotra auf deinem Rechner startet, oder ein Dienst anderswo, den Snotra über seine Adresse erreicht.

## Was du brauchst

Für einen **lokalen Server** — einen, der als Prozess auf deinem Rechner läuft:

- Den Startbefehl des Servers aus seiner Dokumentation — zum Beispiel `npx -y @modelcontextprotocol/server-github`.
- Was er zum Anmelden braucht, meist ein Token als Umgebungsvariable.
- Das Programm hinter dem Befehl auf deinem Rechner, etwa Node.js für `npx` oder Docker für `docker`.

[seit 1.25] Für einen **entfernten Server** — einen, der nur übers Netz erreichbar ist:

- Seine Adresse, meist mit `/mcp` am Ende — zum Beispiel `https://mcp.example.com/mcp`.
- Was er zum Anmelden braucht, meist einen API-Schlüssel oder ein Token, das in einen Header wie `Authorization` gehört.

Snotra spricht den aktuellen Netz-Transport von MCP, *Streamable HTTP*. Den älteren, *HTTP+SSE*, und eine Anmeldung über OAuth unterstützt es nicht; ein Dienst, der einen API-Schlüssel oder ein Token anbietet, funktioniert.

Ein MCP-Server ist fremder Code. [seit 1.36] Unter macOS und Linux läuft ein lokaler in der [Sandbox](../../safety/sandbox/): Er erreicht nur die Hosts, die du erlaubst, und schreibt nur in seinen eigenen Ordner — siehe [Wo ein lokaler Server läuft](#wo-ein-lokaler-server-läuft). In einem Container, unter Windows oder mit ausgeschalteter Sandbox läuft er mit deinen vollen Rechten und kann alles lesen und ändern, was du kannst. Ein entfernter bekommt alles, was das Modell ihm schickt. Füg nur Server hinzu, denen du vertraust.

## Einen Server hinzufügen

1. [seit 1.43] Klick in der [Ausstattung](../../workspace/workspace-page/#die-ausstattung-in-der-seitenleiste-nutzen) auf *MCP-Server* und wähl *Global* für einen Server, den jeder Arbeitsraum nutzen darf, oder *Dieser Raum* für einen, den nur der offene Ordner nutzt. Klick dann auf *Server einrichten*.
2. Wähl unter *Verbindung* *Lokaler Prozess (stdio)* oder *Entfernt (HTTP)* und füll das Formular aus; die Felder sind unten erklärt.
3. Klick auf *Speichern*. [seit 1.27.1] Bei einem lokalen Server fragt ein Dialog deines Betriebssystems *Darf Snotra dieses Programm starten?* und zeigt die Befehlszeile, das Arbeitsverzeichnis und die Namen der Umgebungsvariablen — nie ihre Werte. [seit 1.36] Er nennt auch die Hosts und Ordner, die der Server in der Sandbox erreichen darf. Wähl *Programm erlauben*; *Abbrechen* speichert nichts.
4. Klick auf *Verbindung testen*. Das verbindet einmal und zeigt die Tools, die der Server anbietet — oder den Fehler, mit dem, was der Server mitgeschickt hat.

Ein globaler Server ist sofort in jedem Arbeitsraum an. Wo du ihn nicht willst, [schaltest du ihn dort aus](#einen-server-nur-in-einem-arbeitsraum-nutzen).

![Der Dialog eines MCP-Servers: Kennung github, Anzeigename GitHub, die Verbindung auf „Lokaler Prozess (stdio)“, Kommando npx, Argumente „-y @modelcontextprotocol/server-github“, ein leeres Arbeitsverzeichnis, der Knopf „Variable hinzufügen“ und unten „Server entfernen“, „Verbindung testen“, „Abbrechen“ und „Speichern“.](screenshots/mcp-server.webp)

| Feld | Was hineingehört |
| --- | --- |
| *Kennung* | Kleinbuchstaben, Ziffern, `.`, `-` und `_`. Sie wird Teil der Tool-Namen und lässt sich später nicht ändern. |
| *Anzeigename* | Ein beliebiger Name, für die Liste. |
| *Verbindung* | *Lokaler Prozess (stdio)* für einen Server, den Snotra startet, *Entfernt (HTTP)* für einen, den es über seine Adresse erreicht. |
| *Kommando* und *Argumente* | Nur lokal. Was gestartet wird, zum Beispiel `npx` und `-y @modelcontextprotocol/server-github`. |
| *Arbeitsverzeichnis* | Nur lokal, und optional; leer heißt dein Benutzerordner. |
| *Umgebungsvariablen* | Nur lokal. *Variable hinzufügen* für jede einzelne. |
| *Server-URL* | Nur entfernt. Die Adresse des Servers. Sie muss mit `https://` beginnen; einfaches `http://` geht nur für einen Server auf deinem eigenen Rechner (`localhost`). |
| *Header* | Nur entfernt. *Header hinzufügen* für jeden einzelnen, zum Beispiel `Authorization` mit dem Wert `Bearer` und deinem Token oder `X-API-Key` mit einem Schlüssel. |

![Der Dialog eines entfernten MCP-Servers: Kennung wiki, Anzeigename Wiki, die Verbindung auf „Entfernt (HTTP)“, Server-URL https://mcp.example.com/mcp, ein Header Authorization, dessen gespeicherter Wert nur als Punkte erscheint, mit Haken bei „geheim“, der Knopf „Header hinzufügen“ und unten „Server entfernen“, „Verbindung testen“, „Abbrechen“ und „Speichern“.](screenshots/mcp-server-remote.webp)

**Umgebungsvariablen und Header sind standardmäßig geheim:** verschlüsselt gespeichert und nach dem Speichern nicht mehr angezeigt — nur ersetzt oder gelöscht. Nimm den Haken bei *geheim* für einen Wert heraus, der lesbar bleiben darf, etwa `LANG=de_DE` oder ein Teamname.

Header gehen nur an die Adresse, die du eingetragen hast. Schickt der Server Snotra an eine andere Adresse weiter, hält Snotra an und sagt es, statt dein Token mitzunehmen.

## Wo ein lokaler Server läuft

[seit 1.36] Unter macOS und Linux läuft ein lokaler Server in der [Sandbox](../../safety/sandbox/), ähnlich wie ein Shell-Befehl — aber mit einem eigenen Netz. Er erreicht nur die Hosts aus seinem Dialog, schreibt nur in einen eigenen Ordner und in die Ordner, die du hinzufügst, und kann nicht lesen, was die Sandbox verschlossen hält: deine SSH-Schlüssel, deine Cloud-Zugangsdaten, Snotras eigenen Speicher. Er läuft unbeaufsichtigt und fragt deshalb nie: Ein Host, der nicht auf seiner Liste steht, wird abgelehnt, und sein Eintrag in der Liste der Server sagt es.

Ein Server, der nicht isoliert ist, sagt das in der Liste, mit dem Grund.

![Die Liste der globalen MCP-Server, jeder mit dem Befehl, der ihn startet: GitHub mit npx; Legacy tool mit der Pille „Nicht isoliert · für diesen Server ausgeschaltet“ und einem durchgestrichenen Schild; Postgres mit docker und der Pille „Nicht isoliert · läuft in einem Container“. Jeder hat am Ende ein Haus und einen Papierkorb; darunter „Server einrichten“, „Server importieren“ und „Server neu laden“.](screenshots/mcp-servers.webp)

Im Abschnitt *Sandbox* des Dialogs steht, was der Server erreichen darf:

![Der Abschnitt Sandbox des Dialogs: der Schalter „In der Sandbox ausführen“ eingeschaltet, der Hinweis, dass der Server nur die Hosts unten erreicht und nur in seinen eigenen Ordner und die Ordner unten schreibt, die erlaubten Hosts registry.npmjs.org „für npx“ und api.github.com mit „Entfernen“, ein Feld mit „Host hinzufügen“, die weiteren Ordner mit „Keiner – der Server schreibt nur in seinen eigenen Ordner.“ und „Ordner hinzufügen…“ und der Hinweis, dass ein neuer Host oder Ordner nach Bestätigung fragt.](screenshots/mcp-server-sandbox.webp)

- **Erlaubte Hosts.** Die Paket-Registry des Starters kommt von selbst dazu — `registry.npmjs.org` für `npx`, PyPI für `uvx` —, damit der Server geladen und gestartet werden kann. Trag jeden Host ein, mit dem der Server selbst spricht, etwa `api.github.com`; ein Muster wie `*.atlassian.net` deckt seine Subdomains ab. Ganz ohne Host hat der Server kein Netz.
- **Weitere Ordner.** Der Server schreibt in seinen eigenen Ordner, in dem seine Downloads und Caches liegen. Mit *Ordner hinzufügen…* darf er in einen weiteren schreiben, ausgewählt im Ordnerdialog deines Systems; dein Home-Ordner, das Wurzelverzeichnis und Snotras eigener Speicher werden abgelehnt, wie bei einem [Programm](../../safety/sandbox/).
- **In der Sandbox ausführen.** Schalte das nur für einen Server aus, der darin nicht funktioniert, und erst, wenn du seine Herkunft geprüft hast. Er läuft dann mit deinen vollen Rechten, und die Liste sagt *Nicht isoliert*.

Ein neuer Host oder Ordner und das Ausschalten der Sandbox fragen beim Speichern im Dialog deines Betriebssystems nach, der die Hosts und Ordner nennt. Einen entfernen oder die Sandbox wieder einschalten fragt nie.

Manche Server sind nie isoliert, und die Liste sagt warum:

- Ein Server, der mit `docker` oder `podman` startet, läuft in einem Container, den die Sandbox nicht einschließen kann — *läuft in einem Container*.
- Unter Windows gibt es noch keine Sandbox, und unter Linux braucht sie ihre Pakete — *keine Sandbox auf diesem System*.

## Die Adresse eines entfernten Servers ändern

Speicherst du eine neue *Server-URL* — oder stellst einen Server zwischen *Lokaler Prozess* und *Entfernt* um —, vergisst Snotra seine Tool-Liste und **nimmt den Server außer Benutzung**, auch in einem Raum, der ihn allein genutzt hat. Der Dialog sagt das, bevor du speicherst. Was du für die alte Adresse erlaubt hast, gilt nicht für eine neue. Klick auf *Verbindung testen*, um zu sehen, was die neue Adresse anbietet. Ein globaler Server steht dann unter *Ausstattung › Global › MCP-Server* im Teil *Eingerichtet, nicht in jedem Raum*; *Hinzufügen* nimmt ihn wieder in Benutzung. In der Liste eines Raums heißt der Teil *Eingerichtet, hier nicht benutzt*, und *Hinzufügen* nimmt den Server nur dort in Benutzung.

## Wann Snotra vor dem Speichern noch einmal fragt

[seit 1.27.1] Ein lokaler Server fragt jedes Mal, wenn sich ändert, was er startet: das Kommando, ein Argument, das Arbeitsverzeichnis oder eine Umgebungsvariable — eine neue, eine entfernte oder ein neuer Wert. [seit 1.36] Ebenso eine Änderung, die ihm mehr Raum in der Sandbox gibt: ein neuer Host, ein neuer Ordner oder die ausgeschaltete Sandbox. Ein- und Ausschalten, ein neuer Anzeigename, seine Tools, einen Host oder Ordner entfernen und die Sandbox wieder einschalten fragen nie. Ein entfernter Server fragt ebenfalls nicht: Er startet nichts auf deinem Rechner, und jeden seiner Tool-Aufrufe gibst du auf einer Karte frei.

## Aus einer anderen App importieren

Nutzt du MCP-Server schon in Claude Desktop, Claude Code oder Cursor, klick unter *Ausstattung › Global › MCP-Server* auf *Server importieren* und füg deren `mcpServers`-Block ein. Snotra zeigt, was es erkannt hat: jeden Server mit seinem Startbefehl oder seiner Adresse, die Werte, die es geheim hält, noch nicht ausgefüllte Platzhalter und Server, die einen deiner ersetzen würden. [seit 1.25] Einträge mit einer `url` werden als entfernte Server übernommen, samt ihrer `headers`; ein Wert wie `${GITHUB_TOKEN}` zählt als Platzhalter, weil Snotra ihn nicht ausfüllt. Einträge, die nicht funktionieren können — etwa ein *HTTP+SSE*-Server —, stehen mit Grund darunter. Nimm heraus, was du nicht willst, und importiere dann.

Importierte Server sind eingerichtet, aber **noch nicht in Benutzung**: Sie stehen unter *Eingerichtet, nicht in jedem Raum*, bis du auf *Hinzufügen* klickst. [seit 1.27.1] Jeder lokale fragt trotzdem im Dialog deines Betriebssystems, bevor er gespeichert wird, einer nach dem anderen; einer, bei dem du abbrichst, steht mit Grund hinter *Nicht übernommen*. Snotra liest nur, was du einfügst, nie die Konfigurationsdateien einer anderen App.

## Was dann passiert

- *… Werkzeuge anzeigen* unter dem Server listet, was er mitbringt. Unter *Ausstattung › Global › MCP-Server* legst du fest, welche Werkzeuge er überhaupt anbietet: Was du dort ausschaltest, ist in jedem Arbeitsraum aus. Unter *Ausstattung › MCP-Server* gelten dieselben Schalter nur für diesen Raum.
- Die Liste sagt, wie es einem Server geht: *Verbunden*, noch nicht verbunden oder gescheitert, mit dem Grund und einem Warndreieck neben *MCP-Server* in der Ausstattung. *Server neu laden* am Ende der globalen Liste verbindet sie neu.
- [seit 1.27.5] Sind **mehr als 14 MCP-Tools** eingeschaltet, kostet die vollständige Beschreibung jedes einzelnen in jeder Nachricht mehr Tokens, als sie bringt. Snotra schickt dann je Tool eine Zeile, und das Modell lädt die vollständige Beschreibung der Tools, die es für die Aufgabe braucht — im Chat steht dann *Beschreibungen der MCP-Tools geladen*. Das spart nur Tokens: Das Modell kann jedes eingeschaltete Tool laden. Soll es ein Tool nicht bekommen, schalte das Tool aus.
- Im Chat zeigt ein Tool, woher es kommt: `mcp__github__create_issue`. Ein Tool eines entfernten Servers sieht genauso aus und verhält sich genauso wie das eines lokalen.
- Ein MCP-Tool zählt immer als Programmausführung **und** externer Dienst, in *Intelligent* fragt Snotra also vor jedem Aufruf. Ein Server, der ein Tool als zerstörerisch kennzeichnet, macht es noch strenger: Das Tool zählt dann zusätzlich als *Überschreiben ohne Rückweg*.
- Ein Server wird erst verbunden, wenn er gebraucht wird. Er merkt sich die Tools, die er zuletzt gemeldet hat, damit du eines ausschalten kannst, bevor es dem Modell überhaupt angeboten wird.
- Ein entfernter Server, der seine Sitzung vergessen hat — etwa nach einem Neustart des Dienstes —, wird von selbst neu verbunden, und der Tool-Aufruf geht durch.

Ein Server, der nicht startet, nicht erreichbar ist oder abstürzt, legt den Chat nicht lahm; der Fehler wird gemeldet, und alles andere läuft weiter.

## Einen Server nur in einem Arbeitsraum nutzen

[seit 1.43] Unter *Global* richtest du Server ein. Ob ein Arbeitsraum einen nutzt, schaltest du in ihm, unter *Ausstattung › MCP-Server*:

- **Der Schalter davor** — in diesem Arbeitsraum an oder aus, mit allen seinen Tools. Jeder andere Raum behält seine eigene Wahl. Braucht die Arbeit einen Server, der aus ist, [fragt Snotra dich auf einer Karte](../../workspace/workspace-page/#wenn-snotra-etwas-braucht-das-hier-aus-ist).
- ***Nur lesen* oder *Lesen & schreiben*** am Ende der Zeile — ob nur seine lesenden Tools bleiben. Siehe [Einen MCP-Server hier nur lesen lassen](../../workspace/workspace-page/#einen-mcp-server-hier-nur-lesen-lassen).
- ***MCP-Server dieses Raums*** — Server, die nur dieser Arbeitsraum nutzt. *Server einrichten* nimmt dort einen dazu, und er bleibt allen anderen fern. Die Weltkugel, *Für jeden Raum erlauben*, macht ihn global.

In der globalen Liste nimmt das Haus, *Nur in diesem Raum erlauben*, einen Server allen anderen Räumen weg. Der Papierkorb fragt, was du meinst: *Nicht mehr benutzen* lässt ihn eingerichtet, *Entfernen* löscht ihn samt Befehl oder Adresse und Zugangsdaten.

Je Arbeitsraum unterscheidet sich nur die Verfügbarkeit: Befehl, Adresse, Umgebungsvariablen und Header richtest du einmal ein, und sie bleiben überall gleich. Wechselst du in einen anderen Arbeitsraum, wird ein Server getrennt, den der nicht nutzt — es sei denn, ein Chat in einem Arbeitsraum, der ihn nutzt, läuft noch.

## Wenn es nicht klappt

- ***Nicht gespeichert: Du hast den Start des Programms nicht erlaubt.*** — du hast im Dialog deines Betriebssystems *Abbrechen* gewählt. Prüf das Kommando, speichere dann noch einmal und wähl *Programm erlauben*.
- **Die Liste sagt *Die Sandbox hat eine Verbindung zu … abgelehnt.*** [seit 1.36] — der Server wollte einen Host erreichen, der nicht auf seiner Liste steht. Braucht er ihn, klick auf *Host erlauben…*: Der Dialog öffnet sich mit dem Host in der Liste, und *Speichern* fragt nach deiner Bestätigung.
- **Die Liste sagt *Die Sandbox hat den Zugriff auf … abgelehnt.*** — der Server wollte außerhalb dessen lesen oder schreiben, was die Sandbox ihm erlaubt. Ein Ordner, in den er schreiben muss, gehört unter *Weitere Ordner*; ein geschützter Ort wie `~/.ssh` bleibt zu.
- **Ein Server, der vor 1.36 lief, startet nicht mehr.** Er läuft jetzt in der Sandbox. Schau zuerst an seinem Eintrag nach einem abgelehnten Host oder Ordner; nur wenn er darin gar nicht funktioniert, schalte in seinem Dialog *In der Sandbox ausführen* aus.
- ***… konnte nicht gestartet werden …*** — das Kommando eines lokalen Servers wird nicht gefunden oder endet sofort. *Verbindung testen* zeigt, was der Server ausgegeben hat; oft fehlt das Programm hinter dem Kommando (Node.js, Docker) oder ein Token.
- ***… nicht autorisiert (401) …*** — das Token in den Headern fehlt, ist falsch oder abgelaufen. Gib es unter *Header* neu ein.
- ***… verlangt eine Anmeldung (OAuth) …*** — der Dienst will eine OAuth-Anmeldung, die Snotra noch nicht unterstützt. Such in seiner Dokumentation nach einem API-Schlüssel oder einem persönlichen Token.
- ***… verweigert den Zugriff (403) …*** — das Token ist gültig, hat aber nicht die Rechte, oder der Dienst nimmt keine Anfragen aus deinem Netz an.
- ***… nicht als MCP-Server …*** oder ***Unter … gibt es keinen MCP-Endpunkt (404)*** — die Adresse zeigt auf eine Webseite, nicht auf den MCP-Endpunkt. Sie endet meist auf `/mcp`.
- ***… nimmt keine MCP-Anfragen an (405)*** — oft ein älterer *HTTP+SSE*-Server. Such nach seiner Streamable-HTTP-Adresse.
- ***Die sichere Verbindung zu … ist gescheitert …*** — das Zertifikat ist selbst signiert, abgelaufen oder für einen anderen Namen ausgestellt. Bei einem Dienst im Firmennetz muss deine IT das Zertifikat vielleicht erst installieren.
- ***Den Host … gibt es nicht*** oder ***… war nicht rechtzeitig erreichbar*** — prüf die Adresse und ob der Dienst nur über ein VPN erreichbar ist.
- ***Die Server-URL muss https verwenden …*** — einfaches `http://` geht nur auf deinem eigenen Rechner, weil ein Token darüber unterwegs mitgelesen werden könnte.
- ***„Verbindung testen“ prüft die gespeicherte Konfiguration …*** Klick auf *Speichern* und teste dann.
- **Ein Tool fehlt.** Tool-Namen, die zusammen mit der Kennung des Servers länger als 64 Zeichen sind, bleiben draußen; eine Zeile unter der globalen Liste nennt sie. Eine kürzere Kennung hilft.
