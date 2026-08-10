# CPM DHL Backend

Express-/TypeScript-Dienst für Online-Reparaturaufträge, DHL-Retourenlabels und den zugehörigen E-Mail-Versand.

## Voraussetzungen

- Node.js 24 oder neuer
- npm
- Zugriff auf die bestehende MongoDB-Datenbank `CPM`

## Lokaler Start

1. Abhängigkeiten installieren: `npm install`
2. `.env.example` nach `.env` kopieren und die MongoDB-, Shop-, DHL- sowie Resend-Konfiguration setzen.
3. Entwicklungsserver starten: `npm run dev`

Der Health-Check ist anschließend unter `GET /health` verfügbar.

Der MongoDB-Health-Check ist unter `GET /health/mongodb` verfügbar und führt einen `ping` aus.

## Logging

CPM_DHL schreibt strukturierte JSON-Logs mit Pino. `LOG_LEVEL` legt das minimale
Loglevel fest und akzeptiert `info`, `warn` oder `error`; Standard ist `info`.
Jeder Eintrag enthält `timestamp`, `level`, `service` und `msg`. Fehler werden
strukturiert im Feld `err` ausgegeben.

## DHL-Umgebungen

Ohne `DHL_ENVIRONMENT` oder mit `DHL_ENVIRONMENT=cit` verwendet der Adapter nur
`api-sandbox.dhl.com` und die Variablen `DHL_CIT_*`.

Die Produktion wird ausschließlich mit `DHL_ENVIRONMENT=production` aktiviert.
Dann verwendet der Adapter `api-eu.dhl.com` und verlangt die Variablen
`DHL_PROD_API_KEY`, `DHL_PROD_API_SECRET`, `DHL_PROD_USERNAME` und
`DHL_PROD_PASSWORD`. `DHL_RECEIVER_ID` muss in beiden Umgebungen explizit gesetzt
sein. Zugangsdaten gehören nur in lokale beziehungsweise Deployment-Secrets und
nicht in `.env.example` oder das Repository.

## Struktur

- `src/app.ts` – Express-Middleware und Routenregistrierung
- `src/server.ts` – Serverstart und kontrolliertes Herunterfahren
- `src/config/` – Umgebungs- und Laufzeitkonfiguration
- `src/modules/online-repair/` – Controller, Service, E-Mail-Service und Repository
- `src/adapters/dhl/` – DHL Parcel DE Returns
- `src/adapters/resend/` – Resend-E-Mail-API
- `src/repositories/` – GridFS- und Counter-Zugriffe
