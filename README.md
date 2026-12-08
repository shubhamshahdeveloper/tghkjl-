# HabiForge — Orbital Habitat Layout Creator

Built for **STARFORGE 2026** (BMSIT&M) · Team **Triton X** · Track: Dark Side – Software · Problem **SW-4: Habitat Layout Creator**.

HabiForge is a browser-first 3D microgravity orbital habitat design, validation, optimization, and comparison workspace.

## Workflow
**Mission → Generate → Edit → Check → Score & Fix → Save & Compare → Report**

## Key Engineering Capabilities
- **Real Cylinder & 3D Geometry**: Longitudinal X-axis cylindrical pressure modules, central radial hub nodes, docking airlocks, and ECLSS life-support units with real YZ-circle containment and 3D overlap checks.
- **Seven Functional Zones + Green Exits**: Sleep (violet, NC-30), Hygiene (cyan, NC-45), Food (orange, NC-45), Exercise (magenta, NC-60), Work (blue, NC-50), Medical (teal, NC-35), Storage (grey, NC-40), plus green egress hatches.
- **Mission-Adapted Rules Engine**: Dynamically adapts the 25 m³/crew NHV reference (NASA NTRS 20140016951) and zone budgets to crew size and mission duration, evaluates the neighbor conflict matrix, performs preliminary NC acoustic adjacency checks, and verifies 100% exit connectivity via BFS graph traversal. Any critical safety failure caps the 0–100 score at 50.
- **Greedy Swap/Move Optimizer**: Evaluates candidate swaps and bay relocations, rejects invalid placements, and ranks the top 3 improvements with exact point gains and plain-English rationales before user confirmation.
- **Synchronized 2D + 3D Editing & Comparison**: 2D plan and Three.js 3D viewport share the same Zustand store; Compare mode syncs 3D cameras side-by-side.
- **Persistence**: REST API (`/api/habitats/generate`, `/api/layouts/validate`, `/api/layouts/optimize`, `/api/layouts`) backed by MongoDB Atlas (`MONGODB_URI` with `missions`, `layouts`, `layout_versions`, and `analysis_results` collections) with automatic local JSON file + browser `localStorage` fallback.

## Local Setup & Commands
```bash
npm install
npm test        # Run geometry, rules, BFS, scoring, and optimizer unit tests
npm run lint    # TypeScript type check
npm run build   # Production Vite bundle
npm run dev     # Start Express + Vite dev server on http://localhost:3000
npm start       # Serve production build on port 3000
```

## REST API Endpoints
- `POST /api/habitats/generate` — Body: `MissionConfig` → Returns 3 deterministic variants (`space_efficient`, `crew_comfort`, `safety_focused`) with validation scores.
- `POST /api/layouts/validate` — Body: `{ layout }` → Returns `ValidationResult` (0–100 score, category breakdown, issues, volume stats, BFS exit paths).
- `POST /api/layouts/optimize` — Body: `{ layout }` → Returns top 3 valid `OptimizationCandidate` proposals.
- `GET /api/layouts` — Lists saved layouts (MongoDB Atlas or local JSON fallback).
- `POST /api/layouts` — Saves a new layout snapshot.
- `GET /api/layouts/:id`, `PUT /api/layouts/:id`, `DELETE /api/layouts/:id` — Read, update, or remove saved layouts.
