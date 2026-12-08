# NETGEAR-Plus-Switches

Verfolgt deine **NETGEAR-Plus-Switches** (Smart Managed Plus, früher ProSAFE
Plus) in deinem lokalen Netzwerk über ihre Weboberfläche: Verbindung und
Datenverkehr jedes Ports, die Leistung jedes PoE-Ports und, wenn du es
erlaubst, das PoE eines Ports ein-, aus- oder neu geschaltet.

> **Ohne die Hardware entwickelt: Rückmeldungen willkommen.** Die Integration
> wurde gegen einen nachgebildeten Switch getestet, der Seiten echter Switches
> ausliefert (aus dem Projekt py-netgear-plus), nicht gegen einen echten
> Switch. Melde, was du siehst, in den
> [Issues](https://github.com/guim31/gladys-netgear-plus/issues) oder im
> Gladys-Forum.

Diese Integration ist nicht mit NETGEAR verbunden.

## Was du brauchst

- Gladys Assistant 5.2.0 oder neuer.
- Einen oder mehrere NETGEAR-Plus-Switches der zwei unterstützten
  Firmware-Familien:
  - die „cgi“-Familie: GS305EP, GS305EPP, GS308EP, GS308EPP, GS108Ev4,
    GS308Ev4;
  - die „iss“-Familie: GS316EP, GS316EPP (vermutlich auch MS108EUP).
- Das Passwort ihrer Weboberfläche (unter dem Switch aufgedruckt, bis du es
  änderst) und eine feste Adresse für jeden Switch in deinem Router.

Ältere Firmware (GS105E, GS108Ev3, GS308E bis v3, Seiten `*.htm`), die
JGS516PE/JGS524-Familie und die MS305E/MS308E (JSON-API) werden nicht
unterstützt: Der Verbindungstest sagt es.

## Einrichtung

### Die Konfiguration

- **Adressen der Switches**: die IP-Adressen der Switches, durch Kommas
  getrennt (`192.168.1.20, 192.168.1.21`). Einfaches HTTP, Port 80, außer du
  gibst einen anderen ein (`192.168.1.20:8080`).
- **Passwort**: das Passwort der Weboberfläche dieser Switches.
- **Adressen der Switches (2)** und **Passwort (2)**: optional, eine zweite
  Gruppe von Switches mit einem anderen Passwort.
- **Aktualisierungsintervall**: wie oft jeder Switch gelesen wird,
  standardmäßig 1 Minute.
- **PoE-Steuerung erlauben**: standardmäßig aus. Aktiviert kann Gladys das PoE
  eines Ports ein- oder ausschalten und einen Port neu starten: Eine Kamera
  oder ein Access Point am Switch verliert seinen Strom. Lass es aus, um nur
  zu lesen.
- **Sprache der Namen**: die Sprache der Funktionsnamen, beim Hinzufügen eines
  Switches zu Gladys festgelegt.

Nutze dann **Verbindung testen**: Der Test meldet sich erneut bei jedem Switch an
und gibt für jeden Modell, Firmware und aktive Ports an, oder was nicht
stimmt.

### Die Switches hinzufügen

Jeder Switch, der antwortet, erscheint im Tab **Entdecken** der Integration.
Füge ihn hinzu: Seine Funktionen erhalten ihre Werte bei der nächsten Abfrage.

## Die Geräte

Ein Gerät pro Switch, benannt wie in seiner Weboberfläche (oder nach seinem
Modell). Es wird an seiner Seriennummer erkannt: Eine neue Adresse behält
seinen Verlauf.

### Der Switch

- **Online**: 1, solange der Switch antwortet.
- **PoE-Leistung (gesamt)**: die Leistung aller PoE-Ports, in Watt.

### Die Ports

Für jeden Port (die Namen lauten „Port 3 Verbindung“, „Port 3
Geschwindigkeit“…):

- **Verbindung**: 1, wenn ein Kabel steckt und die Verbindung steht;
- **Geschwindigkeit**: die Geschwindigkeit der Verbindung in Mbit/s, 0 ohne
  Verbindung;
- **empfangen** und **gesendet**: der Datenverkehr des Ports in Mbit/s,
  gemittelt über das Aktualisierungsintervall (aus den Bytezählern zweier
  Abfragen);
- an einem PoE-Port **PoE**: 1, wenn sein PoE aktiv ist (ein Schalter, nur
  nutzbar, wenn die PoE-Steuerung erlaubt ist), und **PoE-Leistung**: was er
  liefert, in Watt.

Nachdem du **PoE-Steuerung erlauben** geändert hast, nutze **Aktualisieren**
am Switch im Tab „Entdecken“, damit die PoE-Funktionen folgen.

## Dashboard

Das Widget **NETGEAR-Switch** zeigt einen Switch (den in seinen Einstellungen
gewählten, sonst den ersten): die aktiven Ports, die gesamte PoE-Leistung,
dann eine Zeile pro verbundenem Port mit Geschwindigkeit und PoE-Leistung
(„Alle Ports“ in **Angezeigte Ports** listet jeden Port, höchstens 10).
**PoE-Leistung anzeigen** blendet die PoE-Werte aus. Ist die PoE-Steuerung
erlaubt, fragt ein Knopf **PoE-Port neu starten** nach dem Port und dann nach
einer Bestätigung; **Neustart-Knopf anzeigen** blendet
ihn aus.

## Szenen

### Auslöser

- **Switch-Port getrennt**: Ein Port mit Verbindung bei der vorherigen Abfrage
  hat sie verloren (Kabel gezogen, Gerät aus oder abgestürzt). Filter: der
  Switch und der Port, leer für alle. Variablen: der Switch, der Port und sein
  Name. Ein PoE-Befehl der Integration löst ihn für seinen Port einige Minuten
  lang nie aus.
- **Switch nicht erreichbar**: Ein Switch antwortet nicht mehr, zwei Abfragen
  in Folge. Variablen: der Switch und der Grund.
- **Switch wieder erreichbar**: Er antwortet wieder, mit der Dauer des
  Ausfalls in Minuten.

### Aktionen

Beide werden abgelehnt (die Szene protokolliert es und läuft weiter), außer
**PoE-Steuerung erlauben** ist aktiviert:

- **PoE eines Ports ein- oder ausschalten**: der Switch, die Portnummer, ein
  oder aus.
- **PoE-Port neu starten**: unterbricht das PoE des Ports kurz; das versorgte
  Gerät startet neu.

### Szenen-Ideen

- „Switch-Port getrennt“ am Port einer Kamera → eine Benachrichtigung mit
  `{{triggerEvent.data.port_name}}`.
- Jede Nacht um 1 Uhr **PoE eines Ports ein- oder ausschalten** auf aus am
  Port eines Access Points, um 7 Uhr wieder ein.
- Ein Access Point antwortet nicht mehr auf Ping → **PoE-Port neu starten**.

## Wie oft die Switches gelesen werden

In jedem Intervall wird jeder Switch gelesen: seine Startseite, seine
Portstatistik und bei einem PoE-Modell seine zwei PoE-Seiten. Die Sitzung
bleibt zwischen zwei Abfragen bestehen. Nur geänderte Werte gehen an Gladys.

## Fehlerbehebung

- **Passwort vom Switch abgelehnt**: Prüfe das Passwort in der Weboberfläche
  des Switches. Nach einer Ablehnung wartet die Integration 5 Minuten (ein
  Switch kann seine Oberfläche nach einigen Fehlversuchen sperren).
- **Zu viele Sitzungen offen**: Diese Switches halten sehr wenige Sitzungen.
  Melde dich in deinem Browser von der Weboberfläche ab oder warte, bis die
  Sitzung abläuft.
- **Modell oder Firmware nicht unterstützt**: Der Switch antwortet, aber nicht
  mit den Seiten der zwei unterstützten Familien (siehe „Was du brauchst“).
- **Der Switch antwortet unter dieser Adresse nicht**: Prüfe die Adresse und
  ob Gladys das Netzwerk des Switches erreicht.
- Mit `LOG_LEVEL=debug` zeigen die Protokolle jede Abfrage.

## Grenzen

- Die Weboberfläche eines NETGEAR-Plus-Switches erlaubt bei manchen Modellen
  nur eine Sitzung: Deine Anmeldung im Browser kann die Integration abmelden
  und umgekehrt. Die Integration meldet sich bei der nächsten Abfrage wieder
  an.
- Das Passwort geht als MD5-Hash durch dein Netzwerk und die Sitzung in
  einfachem HTTP: So arbeitet der Switch.
- Der Datenverkehr ist ein Mittelwert über das Intervall, kein Momentanwert.
- Ports, PoE und Namen werden gelesen; VLANs, Port-Einstellungen, LEDs und der
  Neustart des Switches werden nicht verwaltet.
- Danksagung: Das Protokoll und die erfassten Seiten stammen aus
  [py-netgear-plus](https://github.com/foxey/py-netgear-plus) (Apache 2.0),
  der Bibliothek der Home-Assistant-Integration „NETGEAR Plus“.
