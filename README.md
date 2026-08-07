# CPM DHL Backend

Express-/TypeScript-Dienst für Online-Reparaturaufträge, DHL-Retourenlabels und den zugehörigen E-Mail-Versand.

## Voraussetzungen

- Node.js 24 oder neuer
- npm
- Zugriff auf die bestehende MongoDB-Datenbank `CPM`

## Lokaler Start

1. Abhängigkeiten installieren: `npm install`
2. `.env.example` nach `.env` kopieren und die MongoDB-, Shop-, DHL-CIT- sowie Resend-Konfiguration setzen.
3. Entwicklungsserver starten: `npm run dev`

Der Health-Check ist anschließend unter `GET /health` verfügbar.

Der MongoDB-Health-Check ist unter `GET /health/mongodb` verfügbar und führt einen `ping` aus.

## Struktur

- `src/app.ts` – Express-Middleware und Routenregistrierung
- `src/server.ts` – Serverstart und kontrolliertes Herunterfahren
- `src/config/` – Umgebungs- und Laufzeitkonfiguration
- `src/modules/online-repair/` – Controller, Service, E-Mail-Service und Repository
- `src/adapters/dhl/` – DHL Parcel DE Returns
- `src/adapters/resend/` – Resend-E-Mail-API
- `src/repositories/` – GridFS- und Counter-Zugriffe
