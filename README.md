# Rate Limit Arena

Interactive **API Rate Limiter Boundary-Burst & 4-Algorithm Side-by-Side Arena** built with **React 18**, **TypeScript**, **Tailwind CSS**, **Vite**, **Express**, and **PostgreSQL (BranchLah)**.

Fire identical millisecond traffic patterns simultaneously through **Fixed Window Counter**, **Sliding Window Log**, **Sliding Window Counter**, and **Token Bucket** to expose the classic **2x fixed-window boundary-edge leak**, compare rolling-window throughput against memory complexity, and copy production-ready atomic **Redis Lua** scripts.

## Showcase

### Desktop Workbench

![Rate Limit Arena Desktop Workbench](docs/images/ui-desktop.png)

### System Architecture & Evaluation Flow

![Rate Limit Arena System Architecture](docs/images/logic-flow.png)

### Mobile Responsive View

<img src="docs/images/ui-mobile.png" alt="Rate Limit Arena Mobile View" width="360" />

## Why This Exists

Most rate-limiting tutorials only describe formulas on paper. In production APIs, **Fixed Window Counter** hides a dangerous loophole: if your limit is 20 requests per 10 seconds, a client can send 20 requests at `T=9.5s` and another 20 requests at `T=10.5s`. Both windows pass, yet your backend just absorbed **40 requests inside a 1-second span (2.0x your limit)**.

**Rate Limit Arena** makes this failure mode tangible:

- **4 realistic traffic generators**: Boundary-Edge Double Spike, DDoS Micro-Burst, Client Retry Storm, and Flash-Sale Checkout Ramp, plus a live toggle to inject an extra spike right at the window boundary.
- **4 synchronized rate-limiting evaluators**: Fixed Window Counter, Sliding Window Log, Sliding Window Counter, and Token Bucket running side by side on the exact same request trace.
- **Exact rolling-window peak detector**: Highlights individual requests that leaked past the configured rolling quota in amber (`Boundary leak`).
- **Atomic Redis Lua generator**: Generates copy-ready `EVALSHA` Lua scripts parameterized with your quota limit, window size, and burst capacity.
- **BranchLah PostgreSQL persistence**: Stores benchmark runs inside the isolated `rate_limit_arena` schema in shared database `all_projects`, with automatic startup migration and graceful in-memory fallback.

## Project Structure

```text
rate-limit-arena/
├── shared/
│   └── engine.ts            # Deterministic traffic synthesizer, 4 algorithms, Redis Lua generator
├── server/
│   ├── db.ts                # PostgreSQL repository (rate_limit_arena schema) + memory fallback
│   └── index.ts             # Express API & production static build host
├── src/
│   ├── App.tsx              # React 18 + Tailwind CSS interactive arena UI
│   ├── main.tsx             # React mount entry
│   └── index.css            # Tailwind base & design tokens
├── migrations/
│   └── 001_init.sql         # Isolated rate_limit_arena PostgreSQL schema
├── tests/
│   └── engine.test.ts       # Vitest suite verifying 2x boundary leaks & algorithm invariants
├── docs/images/             # Verified desktop, mobile, and architecture visuals
├── .github/workflows/
│   └── build.yml            # GitHub Actions pipeline pushing linux/amd64 image to GHCR
├── Dockerfile               # Multi-stage production container (configurable PORT)
└── .env.example
```

## Quick Start (Local)

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment variables

Copy `.env.example` to `.env` (if not already present):

```bash
cp .env.example .env
```

| Variable | Required | Description |
| :--- | :--- | :--- |
| `DATABASE_URL` | Optional | PostgreSQL connection URL (BranchLah direct session URL recommended for migrations). Leave blank for in-memory fallback. |
| `HOST` | No | Server bind address (default `0.0.0.0`). |
| `PORT` | No | HTTP port (default `4000`). |
| `DB_POOL_MAX` | No | Max DB pool connections (keep `<= 4` on BranchLah direct session pool). |

### 3. Run in development or production mode

```bash
# Development (Vite HMR on :5173 + Express API on :4000)
npm run dev

# Or build & run unified production server on http://localhost:4000
npm run build
npm start
```

### 4. Run automated tests & typechecks

```bash
npm test
npm run typecheck
```

## Deployment Guide

### Option A: GitHub Actions -> GHCR -> VPS / Dokploy (Zero VPS Secrets in Repo)

1. Push this repository to GitHub (`main` branch).
2. `.github/workflows/build.yml` automatically builds a `linux/amd64` multi-stage Docker image and publishes it to `ghcr.io/yhprojects02/rate-limit-arena:latest` using only the built-in `GITHUB_TOKEN`.
3. On your VPS or **Dokploy**, deploy a Docker image service pointing to `ghcr.io/yhprojects02/rate-limit-arena:latest`, expose port `4000` (or set `PORT`), and inject `DATABASE_URL` via Dokploy environment variables.

### Option B: Local Docker

```bash
docker build -t rate-limit-arena .
docker run --rm -p 4000:4000 --env-file .env rate-limit-arena
```
