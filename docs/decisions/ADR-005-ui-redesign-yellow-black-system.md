# ADR-005: Unified Yellow/Black Design System & Mobile-First Frontend Architecture

- **Status:** Accepted
- **Date:** 2026-12-06
- **Deciders:** Frontend Lead & Product Design

## Context
The initial Phase 2–5 frontend used a generic cream-colored template with text-only hero sections and identical icon cards. To achieve an award-quality, mobile-first product (inspired by the Triply yellow/black mobile reference and the PawRescue Claude artifact boards), we are rebuilding the frontend around a cohesive, high-contrast design system.

## Decisions
1. **Unified Yellow/Black Color System:** Unify both the public Landing board and the Mobile App board to `#FFD60A` (primary yellow) and `#0F0F0F` (ink black) with white cards (`#FFFFFF`) over a soft pastel gradient background (lilac → cream → light grey) in light mode, and `#1C1C1C` cards on `#0F0F0F` surfaces in dark mode. Enforce strict WCAG AA contrast (black text on yellow, white text on black; never yellow text on white).
2. **Typography:** `Inter` (800 weight, `-0.03em` tracking) for English headings and `500/600` for UI; `Hind Siliguri` + `Noto Sans Bengali` with tuned line-height (`1.6`) for Bangla.
3. **Styling & Motion:** Tailwind CSS v4 (`@tailwindcss/vite`) mapped to `/frontend/src/design/tokens.ts`, `lucide-react` (2px stroke, zero emoji as UI icons), and Framer Motion with `prefers-reduced-motion` support.
4. **State & Data:** TanStack Query for server state + Zustand for lightweight UI/toast/theme/offline state, backed by an API adapter layer with realistic Dhaka mock data when backend/Supabase credentials are absent, while keeping `/docs/api/openapi.yaml` untouched.
5. **Privacy & Accessibility:** Exact coordinates and reporter contact info are never rendered for non-verified roles; all interactive controls (including `SlideToAccept`) have keyboard-accessible alternatives and `>= 44px` touch targets.
