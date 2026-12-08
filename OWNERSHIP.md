# Workstream ownership (contract v1). Only the owner edits these paths. Shared contracts: src/types.ts, src/state/contract.ts, package.json, vite.config.ts (lead only).
- A1 inference: bridge/**, src/providers/**, src/state/connection.ts, docs/api.md
- A2 frontend/UX: src/App.tsx, src/main.tsx, src/index.css, src/components/**, src/demo/**
- A3 editor: src/state/store.ts, src/state/history.ts, src/canvas/**
- A4 vectorize/SVG: src/vectorization/**, src/workers/**, src/export/svg.ts, src/export/sanitize.ts
- A5 export/persistence: src/export/** (except svg.ts, sanitize.ts), src/persistence/**
- A6 tests/security: tests/**, playwright.config.ts, SECURITY-REVIEW.md
- A7 docs/release: README.md, LICENSE, SECURITY.md, docs/** (except api.md), .github/**
- A8 demo assets: public/demos/**, demo-src/** (scripts + raw provenance)
