# JotiGames WSS Server

This WS server is transport-only (pub/sub). All business logic lives in the backend API.

## Documentation Note

Use repository-root `docs/` as canonical cross-system documentation.

- Architecture and realtime model: `docs/architecture/`
- WS event catalog: `docs/ws/events-reference.md`
- Game flow and pages: `docs/games/index.md`

Endpoint convention:

- Websocket URL runs on the same domain with `/ws/` suffix.
- Example: `https://jotigames.nl` -> `wss://jotigames.nl/ws/`

## Message envelope

All client and server messages use one common format:

```json
{
  "command": "namespace.action",
  "payload": {},
  "ts": "2026-02-18T12:00:00.000Z",
  "meta": {}
}
```

Server responses:

- `ack`: successful command response
- `event`: pushed pub/sub event
- `error`: command or validation failure

## Core features

- Shared command dispatcher (`src/core/router.js`)
- Shared pub/sub channels (`src/core/pubsub.js`)
- Backend API token verification per subscribe request
- Async command handling for low blocking behavior
- Heartbeat + rate limiting

## Commands

- `core.subscribe`
  - payload: `{ "gameId": "...", "authToken": "...", "channel": "channel:..." }`
  - WS calls backend `POST /api/auth/token/verify-access` with `WS_TO_BACKEND_API_KEY`.
  - Subscribe succeeds only when the requested channel is allowed for verified principal/game.
- `core.unsubscribe`
- `core.ping`

## Channels

- Per game: `channel:{gameId}`
- Per team: `channel:{gameId}:{teamId}`
- Admin: `channel:{gameId}:admin`

## Admin event ingestion

- Backend publishes over websocket using command `core.publish`.
- Authentication: backend provides `BACKEND_TO_WS_API_KEY` in the command payload (`apiKey`).
- Payload fields:
  - `event` (or `command`)
  - `payload`
  - optional `channels` array
- If `channels` is omitted, WS derives target channels from `payload.game_id|gameId` and optional `payload.team_id|teamId`.

## Run

1. Install Node.js + npm on host.
2. In this folder run:
   - `npm install`
   - `npm start`
3. Optional env vars:
   - `WS_PORT` (default `8081`)
   - `WS_HOST` (default `0.0.0.0`)
  - `WS_TO_BACKEND_API_KEY` (required; used by WS when calling backend verify endpoint)
  - `BACKEND_TO_WS_API_KEY` (required; used by backend when publishing events to WS)
  - `BACKEND_API_BASE_URL` (default `APP_PUBLIC_BASE_URL` or `http://localhost:8000`)
  - `WS_BACKEND_VERIFY_ACCESS_PATH` (default `/api/auth/token/verify-access`)

## Notes

- The server loads env values from project root `.env*` files.
- Business logic is backend API owned; WS only validates access and forwards events over channels.
- Add TLS termination in nginx/caddy for production `wss://`.
- Frontend clients should consume events and call backend APIs for state-changing actions.

## WS documentation coverage check

Keep `.github/agents/Jotigames.agent.md` in sync with `ws/src` command/event codes.

- From project root: `composer ws:docs:check`
- Alternative direct run: `python3 scripts/check_ws_doc_coverage.py`

This check is also enforced in CI via `.github/workflows/ws-doc-coverage.yml`.
