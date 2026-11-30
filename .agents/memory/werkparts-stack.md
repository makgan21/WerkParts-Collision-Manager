---
name: Hardware Pit stack & gotchas
description: Key constraints and decisions for the WerkParts collision fastener manager app
---

## Stack
- pnpm monorepo, React+Vite (`artifacts/werkparts`), Express 5 API (`artifacts/api-server`), SQLite via Node's built-in `node:sqlite` + Drizzle ORM
- Orval 8.x codegen from `lib/api-spec/openapi.yaml` → `lib/api-client-react` and `lib/api-zod`
- After any `openapi.yaml` change, run `pnpm --filter @workspace/api-spec run codegen`
- SQLite tables are initialized from DDL in `lib/db/src/index.ts`; keep it synchronized with `lib/db/src/schema/`

## Critical: Orval + Zod v3
All `type: integer` fields in openapi.yaml MUST use `type: number`. Orval 8.x generates `zod.int()` (Zod v4 API) but the workspace uses Zod v3, which breaks compilation.

**Why:** Discovered during initial build; affects every schema field that's a numeric ID or count.

**How to apply:** Any time you add a new schema field that would be an integer, use `type: number` in the YAML.

## Dialog positioning bug (fixed)
The shadcn Dialog component had `translate-y-[50%]` (wrong direction — pushed dialog below center).
Fixed to `top-[5%]` with no translate-y, plus `max-h-[90vh] overflow-y-auto` for tall forms.

## Theme system
- `artifacts/werkparts/src/lib/theme.tsx` — ThemeProvider context, stores in localStorage key `werkparts-theme`
- Default: dark theme
- Applied via `document.documentElement.classList.toggle("dark", ...)`
- Settings page (`/settings`) has light/dark toggle cards

## App structure decisions
- `/` redirects to `/invoices/new` (main workflow is invoicing)
- Dashboard accessible at `/dashboard`
- Settings (gear icon) at bottom of sidebar — contains Technicians, Insurance Companies, Suppliers, Appearance
- Suppliers moved from main nav into Settings
- Invoice statuses: draft | finalized | voided (NOT "paid")

## Parts catalog
- `quantityInStock` kept in DB but hidden from UI (user doesn't count inventory)
- Added `msrpPrice` and `ourCost` fields (nullable numeric)
- CSV import: client-side parse, POST each row; headers: Part Number, Description, Category, Unit Price, MSRP Price, Our Cost

## Customer pricing and gross profit rules
- `parts.priceEach` is unit cost. Default customer markup is 40% (`cost × 1.40`), configurable per shop; saved invoice prices are not recalculated.
- For historical line items without a matched catalog cost, estimate unit cost at 60% of sale price, representing a 40% gross margin, and mark it as estimated.

**Why:** The user specified a 40% markup for customer pricing and separately chose a 40% gross-margin estimate for historical report costs.

**How to apply:** Do not confuse markup with gross margin. Keep a cost snapshot with each invoice item; prefer that snapshot for history and visibly identify estimated costs in reports.

## Technicians / Insurance Companies
- Tables: `technicians`, `insurance_companies` in DB
- Routes in `artifacts/api-server/src/routes/settings.ts`
- New invoice form: shows dropdowns when data exists, falls back to text input with Settings hint
