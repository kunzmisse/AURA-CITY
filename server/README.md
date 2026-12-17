# AURA RP real-time server

Colyseus WebSocket service for shared player presence and movement.

## Environment
- PORT (Render provides this automatically)
- SUPABASE_URL
- SUPABASE_ANON_KEY (publishable key; server validates user JWTs through Supabase Auth)

## Local
`npm install`, then `npm run dev`.

Health endpoint: `/health`.
Room: `aura_city`.

This is the first authoritative-session foundation. Production anti-cheat, server-side physics, persistence, vehicles and moderation actions still require implementation and load testing before a public RP launch.
