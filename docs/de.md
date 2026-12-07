# A Better Routeplanner (ABRP)

Diese Integration sendet den Zustand deines Elektroautos an
[A Better Routeplanner](https://abetterrouteplanner.com) (ABRP), über die
offizielle Telemetrie-API „Live data“ von Iternio, der Firma hinter ABRP. Deine
Routen starten dann vom echten Ladestand, und ABRP passt seinen Plan an den
Verbrauch der Fahrt an.

Die Werte kommen aus deinen anderen Gladys-Integrationen (TeslaMate, Tesla,
Renault, eine Wallbox, ein OBD-Adapter …): Eine Gladys-Szene liest sie und
übergibt sie an die Aktion **Autodaten an ABRP senden**. Gladys erlaubt einer
Integration nicht, die Geräte einer anderen zu lesen: Die Szene ist die Brücke.

Ohne ABRP-API-Schlüssel entwickelt: Rückmeldungen gern auf
[GitHub](https://github.com/guim31/gladys-abrp/issues). Getestet gegen einen
lokalen Server, der der API-Dokumentation folgt; die Antwort von ABRP auf einen
falschen API-Schlüssel wurde beim echten Dienst geprüft.

## Was du brauchst

- Ein ABRP-Konto, mit deinem Auto in der ABRP-App.
- Einen **Telemetrie-API-Schlüssel**: kostenlos, Iternio gibt ihn auf Anfrage
  unter contact@iternio.com heraus („Telemetry API key for the Gladys
  Assistant integration“).
- Das **Token** jedes Autos: Öffne in der ABRP-App die Einstellungen des Autos,
  dann **Live data**, wähle **Generic** und kopiere das Token.
- Eine Gladys-Integration, die den Ladestand des Autos kennt.

## Erste Schritte

### 1. Die Integration konfigurieren

- **ABRP-API-Schlüssel**: der Telemetrie-Schlüssel von Iternio.
- **Auto 1** bis **Auto 3**: für jedes Auto ein **Name** (der Gerätename in
  Gladys) und sein **ABRP-Token**. Das erste Auto ist Pflicht, die beiden
  anderen optional.
- **Einheiten**: die Einheiten der Werte, die deine Szenen übergeben (km, km/h
  und °C, oder Meilen, mph und °F). Die Integration rechnet sie für ABRP um.
- **Leistungseinheit**: kW oder W. Beim Laden wird die Leistung negativ
  gesendet, wie ABRP es erwartet, auch wenn deine Wallbox sie positiv meldet.
- **Sprache der Meldungen**: Sprache der Gerätenamen, der Fehler und der
  Szenenvariablen.

**Verbindung testen** prüft den Schlüssel und jedes Token bei ABRP, ohne Daten
zu senden.

### 2. Die Autos hinzufügen

Jedes konfigurierte Auto erscheint im Tab **Entdecken**: Füge es hinzu, um zu
sehen, was gesendet wurde und ob es geklappt hat.

### 3. Die Szene anlegen

Beispiel mit TeslaMate (die Namen deiner Funktionen können abweichen):

1. Auslöser: **Änderung von Gerätestatus**, auf den Akkustand des Autos. Füge
   einen zweiten Auslöser auf seine Position hinzu, wenn die Position beim
   Fahren folgen soll.
2. Aktion **Gerätewert abrufen** für die zu sendenden Funktionen, in einer
   Gruppe: Akkustand, Position, Laden, Außentemperatur …
3. Aktion **Autodaten an ABRP senden**: Wähle das Auto und fülle jedes Feld
   mit dem eben gelesenen Wert, z. B. `{{0.0.last_value}}` für den Akkustand.
   Eine Textfunktion (die TeslaMate-Position) liest sich mit
   `{{0.1.last_value_string}}`.

Leere Felder behalten ihren letzten Wert: Eine Szene darf nur einen Teil der
Werte senden.

## Die Geräte

Ein Gerät pro Auto, mit:

- **Gesendeter Ladestand**: der letzte Ladestand, den ABRP angenommen hat;
- **Letzter Versand erfolgreich**: 1, wenn die letzte Anfrage geklappt hat,
  sonst 0;
- **Letzter Versand**: Datum und Uhrzeit des letzten Datenpunkts, den ABRP
  angenommen hat;
- **Letzter Fehler**: Uhrzeit und Grund der letzten Ablehnung.

## Senderegeln

- Nichts wird gesendet, bevor ein Ladestand bekannt ist.
- Ein Datenpunkt geht raus, wenn sich Ladestand, Position, Ladezustand oder
  Parkzustand ändern. Die anderen Werte (Leistung, Geschwindigkeit,
  Temperatur, Kilometerstand, Reichweite) gehen mit.
- Nie zweimal derselbe Datenpunkt.
- Höchstens eine Anfrage alle 10 Sekunden beim Fahren (oder direkt nach
  Einstecken, Ausstecken, Parken oder Losfahren), sonst alle 5 Minuten. Ein
  Wert, der dazwischen kommt, geht im nächsten Zeitfenster raus. Die Integration erkennt das Fahren am Feld **Geparkt (1/0)**
  (0) oder an einer **Geschwindigkeit** über null: Ohne beides bleibt sie beim
  5-Minuten-Takt.
- Nach der Antwort „Zu viele Anfragen“ wartet die Integration so lange, wie
  ABRP verlangt (standardmäßig eine Minute), und sendet dann von selbst die
  letzten Werte. Antwortet ABRP nicht, versucht sie es im nächsten Zeitfenster
  erneut.

## Dashboard

Das Widget **ABRP-Live-Daten** zeigt pro Auto den Ladestand, den ABRP kennt
(live), und die Uhrzeit des letzten Versands, oder den Fehler in Rot. Wähle in
seinen Einstellungen ein Auto, um nur dieses zu zeigen, und blende mit
**Ausblenden** die Kacheln oder die Statuszeilen aus, wenn du willst.

## Szenen

### Auslöser

**Senden an ABRP fehlgeschlagen**: ABRP hat die Daten eines Autos abgelehnt
oder antwortet nicht. Er löst einmal pro neuer Fehlerart aus, nicht bei jedem
Versuch. Filter: das Auto und die Fehlerart (API-Schlüssel abgelehnt, Token
abgelehnt, zu viele Anfragen, ABRP antwortet nicht, Daten abgelehnt).
Variablen: das Auto, die Fehlermeldung, die Fehlerart.

### Aktionen

**Autodaten an ABRP senden**: Felder **Auto**, **SoC (%)**, **Leistung**,
**Geschwindigkeit**, **Position** (Breiten- und Längengrad,
`48.8566, 2.3522`), **Lädt (1/0)**, **Geparkt (1/0)**, **Außentemperatur**,
**Kilometerstand**, **Geschätzte Reichweite**. Jedes Feld akzeptiert
Szenenvariablen. Ausgabe: **Jetzt gesendet** (falsch, wenn die Werte für das
nächste Zeitfenster aufgehoben werden oder sich nicht geändert haben). Ein
unverständlicher Wert, ein Auto ohne Ladestand oder eine Ablehnung durch ABRP
lassen die Aktion rot scheitern.

**Nächste Ladung aus ABRP lesen**: der Ladestand, den die nächste Ladung des
aktiven ABRP-Plans erreichen soll. Ausgabe: **Laden bis (%)**, z. B. für das
Ladelimit des Autos. Scheitert rot, wenn der Plan keine Ladung vorsieht.

## Fehlerbehebung

- **„API-Schlüssel von ABRP abgelehnt“**: Prüfe den Schlüssel von Iternio. Es
  ist nicht das Token des Autos.
- **„Auto-Token von ABRP abgelehnt“**: Kopiere das Generic-Token erneut aus
  der ABRP-App; ein neues Token ersetzt das alte.
- **„Noch kein Ladestand“**: Die Szene muss das Feld SoC mindestens einmal
  füllen, und erneut nach jedem Neustart, der länger als 30 Minuten dauert.
- **„Wert nicht verstanden“**: Die Meldung nennt die Felder. Eine Variable,
  die auf eine Funktion ohne Wert zeigt, kommt leer an und wird einfach
  übergangen.
- **Die Position bewegt sich in ABRP nicht**: Die Szene muss auch laufen, wenn
  sich die Position ändert (zweiter Auslöser), nicht nur beim Ladestand.

## Grenzen

- Höchstens drei Autos pro Installation.
- Die Daten sind nie frischer als die Werte, die Gladys erhält: ABRP wünscht
  beim Fahren alle 5 bis 10 Sekunden einen Punkt, was wenige
  Gladys-Integrationen liefern.
- Schnellladekennung, Akkutemperatur und Reifendruck werden nicht gesendet
  (Gladys begrenzt eine Aktion auf 10 Felder).
- Die zwischen zwei Szenen aufbewahrten Werte (letzte 30 Minuten) liegen in
  `/data` auf dem Gladys-Server. Die Position geht an die Server von Iternio,
  wie bei jeder Live-Datenquelle von ABRP.
- Nicht mit Iternio oder A Better Routeplanner verbunden.
