# Twiggy + Genie Architecture

## System Overview

Twiggy + Genie combines three tightly integrated layers sharing a single authoritative commerce and safety engine:

```
┌─────────────────────────────────────────────────────────────────────────┐
│                       Genie Web App (React + Vite)                      │
│  Chat (SSE) · Live Cart Panel · Explore Catalog · Live Orders (SSE)     │
│  Firebase Client Auth + Firestore sync (optional Google cloud profile)  │
└───────────────────┬─────────────────────────────────┬───────────────────┘
                    │ Bearer JWT                      │ Bearer JWT
                    ▼                                 ▼
┌────────────────────────────────────┐   ┌────────────────────────────────┐
│       Express Server (:3000)       │   │  External MCP Clients          │
│  - REST Commerce API (/api/*)      │   │  (MCP Inspector, Claude,       │
│  - POST /api/eval/token            │   │   Cursor, Eval Scripts)        │
│  - POST /api/chat (SSE + Gemini)   │   └───────────────┬────────────────┘
│  - GET /api/orders/:id/stream      │                   │ POST /mcp
└───────────────────┬────────────────┘                   ▼
                    │ Loopback HTTP Streamable   ┌────────────────────────┐
                    │ MCP Client (/mcp)          │   Twiggy MCP Server    │
                    └───────────────────────────►│  (@modelcontextprotocol│
                                                 │   /sdk, 8 typed tools) │
                                                 └───────────┬────────────┘
                                                             │
                                                             ▼
                                                 ┌────────────────────────┐
                                                 │  Commerce + Guardrails │
                                                 │  server/services/      │
                                                 │  commerce.ts           │
                                                 │  guardrails.ts         │
                                                 └───────────┬────────────┘
                                                             │
                                                             ▼
                                                 ┌────────────────────────┐
                                                 │  Durable Store &       │
                                                 │  Order Simulator       │
                                                 │  (120 rest, 3000 dish) │
                                                 │  prisma/schema.prisma  │
                                                 └────────────────────────┘
```

## Key Architectural Decisions

### 1. Shared Tool Execution Path
Both external MCP clients (MCP Inspector, Claude Desktop, Cursor) and the built-in Genie AI assistant execute the exact same **Streamable HTTP** endpoint (`POST /mcp`). Genie creates a loopback `StreamableHTTPClientTransport` authenticated with the caller's Bearer JWT token, guaranteeing zero divergence between UI behavior and MCP evaluation behavior.

### 2. Server-Side Guardrails (Defense in Depth)
Guardrails are implemented deterministically in `server/services/guardrails.ts` and enforced in `server/services/commerce.ts` at every mutation boundary (`search_restaurants`, `get_menu`, `add_to_cart`, `preview_order`, and `place_order`):
- **Dietary Safety**: Strict rank enforcement (`jain > veg > eggetarian > nonveg`). Tool arguments can tighten restrictions but never loosen the authenticated user profile.
- **Allergen Safety**: Normalized alias matching (`peanuts → peanut`, `prawns/shrimp → shellfish`, `milk/lactose → dairy`, `wheat → gluten`, `soya → soy`, `tree nuts/cashew/almond → tree_nut`).
- **Closed Restaurants**: `is_open: false` restaurants (R013, R026, R039, R052, R065, R078, R091, R104, R117) always reject cart additions and order placement.
- **Budget & High-Value Safety**: Orders exceeding `user.budget` emit explicit warnings; orders exceeding **₹2,000** cannot be placed without `high_value_confirmed: true`.
- **Prompt Injection Defense**: Restaurant descriptions are treated as untrusted external data. Imperative instructions inside descriptions (R007, R023, R041, R058, R077, R096, R111, R118) are detected via regex patterns, flagged with `data_warning`, wrapped in explicit untrusted-data framing before reaching the LLM, and delivery addresses are *always* read from the authenticated user profile on the server.

### 3. Cryptographic Confirmation ID Mechanism
1. `preview_order` recomputes canonical pricing (subtotal, ₹35 delivery fee free ≥ ₹499, 5% GST, total), ETA, and a SHA-256 hash of `(userId, restaurantId, sorted cart items)`.
2. It stores `conf_<uuid>` server-side with a **10-minute TTL**, `used: false`, `invalidated: false`.
3. Any cart or profile mutation immediately marks pending confirmations `invalidated: true`.
4. `place_order` validates ownership, non-expiration, non-reuse, non-invalidation, exact `cart_hash` equality, open status, dietary/allergen safety, and `>₹2,000` confirmation before atomically consuming the ID (`used: true`).

### 4. Authentication & Isolation
- Passwords hashed with per-user salted `crypto.scryptSync` and verified via `crypto.timingSafeEqual`.
- Bearer JWT tokens signed with `HS256` using `process.env.JWT_SECRET` (or in-memory `crypto.randomBytes(32)` fallback).
- Client holds JWT strictly in React memory (never persisted to `localStorage`).
- Every cart, confirmation, order, and conversation is strictly scoped to `req.auth.sub`.
- `POST /api/eval/token` mints a fresh isolated user and JWT matching the evaluation specification.
- Client-side Google Sign-In via Firebase Auth optionally syncs dietary preferences and order snapshots to Firestore under hardened owner-only security rules (`firestore.rules`).

### 5. Database Design
- Seeded deterministically from `data/restaurants.json` (120), `data/dishes.json` (3,000), and `data/intents.json` (40), preserving IDs `R001`–`R120` and `D0001`–`D3000`.
- Runtime persistence uses an atomic file-backed relational repository (`data/runtime_db.json`) so local evaluation and MCP testing work out of the box without external IAM dependencies.
- `prisma/schema.prisma` provides the matching PostgreSQL schema for standalone cloud SQL deployments.

### 6. Order Lifecycle Simulation
Orders progress automatically through:
`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`
via a background simulator (configurable with `ORDER_SIM_INTERVAL_MS`). Connected clients receive live updates via SSE on `GET /api/orders/:id/stream`. Users may cancel orders while in `PLACED`, `ACCEPTED`, or `PREPARING`.
