# QA Report -- F25: Depoimentos Moderados

**QA Agent** | **Date:** 2026-11-30 | **Branch:** main | **Build:** PASS

---

## Verdict: PASS

The feature is complete and production-ready. All functional requirements are met. The build succeeds with zero errors. The TechLead's minor findings (m1, m4) have already been addressed in the final code. Two non-blocking observations are noted below.

---

## Functional Checklist

### Public Form
- [x] **Name optional** -- `testimonial-form.tsx` sends `name.trim() || undefined`; server defaults to `"Anonimo"` (line 314)
- [x] **Email optional** -- field is optional, client validates format only if provided (line 27), server checks basic `@` and `.` only if non-empty (line 321)
- [x] **Text required, 10-500 chars** -- client validates `trimmed.length < 10` (line 37), textarea has `maxLength={500}` (line 144); server validates both bounds (lines 305-311)
- [x] **Public endpoint, no auth** -- `POST /api/public/testimonials` is handled before the auth gate (line 289 vs auth gate at line 372)
- [x] **Success message is user-friendly** -- clear Portuguese message: "Depoimento recebido com sucesso!" with explanation about moderation (lines 86-89 of testimonial-form.tsx)

### Admin Moderation
- [x] **Pending queue with approve/reject/delete** -- `renderPendingTestimonials()` renders cards with three buttons: `approveTestimonial`, `rejectTestimonial`, `confirmDeleteTestimonial` (admin HTML lines 2962-2970)
- [x] **Approved list with count vs maxDisplay** -- badge shows `${approved.length}/${maxDisplay} no site` (admin HTML line 2988); warning shown when count exceeds max (line 2991-2992)
- [x] **Approve moves to approved** -- `PATCH /api/testimonials/:id/approve` sets `status = "approved"` (server line 1009)
- [x] **Reject removes from pending** -- `PATCH /api/testimonials/:id/reject` sets `status = "rejected"` (server line 1021)
- [x] **Delete removes permanently** -- `DELETE /api/testimonials/:id` splices from array (server line 1056); admin shows confirmation dialog via `confirmDeleteTestimonial` (admin HTML line 3123-3128)
- [x] **maxDisplay configurable 3-30** -- `PUT /api/testimonials/settings` validates integer between 3 and 30 (server lines 989-995); admin Settings tab has input field (admin HTML line 917)

### Landing Page Carousel
- [x] **Rotates 3 at a time** -- `useItemsPerPage()` returns 3 on desktop (line 10), pages are sliced by `itemsPerPage` (line 142)
- [x] **Auto-advance every 5s** -- `setInterval` with 5000ms (line 109)
- [x] **Dots navigate between pages** -- dot buttons call `goToPage(i)` (line 181)
- [x] **Hover pauses rotation** -- `handleMouseEnter` sets `isPaused.current = true` (line 129), interval checks `isPaused` before advancing (line 106)
- [x] **Responsive: 1/2/3 cards per breakpoint** -- `< 640` = 1 item, `< 1024` = 2 items, else 3 items (lines 13-15)

### Navigation
- [x] **Depoimentos link in header** -- `navLinks` array includes `{ href: "/#depoimentos", label: "Depoimentos" }` (site-header.tsx line 13)
- [x] **Depoimentos link in footer** -- footer nav includes `{ href: "/#depoimentos", label: "Depoimentos" }` (site-footer.tsx line 49)

---

## Edge Cases Checklist

- [x] **0 testimonials: no carousel, form visible** -- carousel returns `null` when `testimonials.length === 0` (line 135); `TestimonialsSection` wraps carousel in conditional `{testimonials.length > 0 && ...}` and always renders `<TestimonialForm />` (index.tsx lines 451-461)
- [x] **1-2 testimonials: no rotation on desktop** -- `totalPages = Math.ceil(2/3) = 1`, so `totalPages <= 1` skips interval creation (line 104) and `showControls` is false (line 137)
- [x] **Exactly 3: single page, no dots on desktop** -- same logic: `Math.ceil(3/3) = 1`, no dots rendered
- [x] **Anonymous name handled gracefully** -- `isAnonymous()` checks empty, `"anonimo"`, and `"anônimo"` (line 46); displays "Cliente" with User icon instead of initial (carousel lines 55-56)
- [x] **Duplicate text rejected** -- server checks `testimonials.some((t) => t.text === trimmedText)` and returns 400 (server lines 336-338)
- [x] **XSS safe** -- React auto-escapes in JSX; admin HTML uses `esc()` function consistently in template literals (confirmed in admin HTML grep results)

---

## Data Integrity Checklist

- [x] **Startup migration handles old format** -- migration block adds `id` (randomUUID), `status` ("approved"), `createdAt`, and `email` to existing entries missing those fields (server lines 1400-1426)
- [x] **Self-heal includes testimonials-settings.json** -- `TESTIMONIALS_SETTINGS_JSON` is in the `DATA_FILES` array (server line 1303) with default `'{"maxDisplay":9}'` in `DEFAULTS` (line 1309)
- [x] **gitPersist called on all mutations** -- confirmed on: public submit (line 353), admin create (line 974), approve (line 1011), reject (line 1023), edit (line 1051), delete (line 1058), settings update (line 998)

---

## TechLead Findings Status

| Finding | Status | Notes |
|---------|--------|-------|
| M1 (no rate limiting) | Open | Non-blocking per TechLead; moderation queue acts as buffer |
| M2 (CORS too permissive) | Acceptable | Form is same-origin in production; cross-origin submissions would only create pending entries |
| m1 (settings missing from self-heal) | Fixed | `TESTIMONIALS_SETTINGS_JSON` is now in `DATA_FILES` and `DEFAULTS` |
| m2 (arbitrary status on admin POST) | Open | Low risk since admin-only endpoint; not blocking |
| m3 (trim inconsistency on duplicate check) | Open | Minor; admin-created entries could bypass duplicate check |
| m4 (isAnonymous duplicate string) | Fixed | Now correctly checks `"anonimo"` and `"anônimo"` |
| m5 (build-time only) | Acknowledged | Consistent with existing architecture |

---

## Non-Blocking Observations

**1. Missing CORS preflight for public endpoint from external origins.**
The global OPTIONS handler at line 229 uses `getAllowedOrigin()` which only allows origins in `ALLOWED_ORIGINS` (localhost + onrender.com). If the production domain `forjaserafim.com.br` is not in that set, a cross-origin preflight from an external site embedding the form would fail. In practice this is not an issue because the form is same-origin, but if the production domain ever serves the landing page from a different origin than the admin API, this would break. Consider adding `https://forjaserafim.com.br` to `ALLOWED_ORIGINS`.

**2. Vite proxy covers `/api` routes in dev.**
The Vite config proxies `/api` to `localhost:3001`, which correctly routes both `/api/public/testimonials` and `/api/testimonials/*` to the admin server during development. Verified in `vite.config.ts` line 67.

---

## Files Reviewed

- `C:\Workspace\forja-serafim\admin\src\server.ts` -- all testimonial endpoints, migration, self-heal
- `C:\Workspace\forja-serafim\admin\public\index.html` -- admin moderation UI
- `C:\Workspace\forja-serafim\src\routes\index.tsx` -- TestimonialsSection integration
- `C:\Workspace\forja-serafim\src\components\testimonials-carousel.tsx` -- carousel with responsive breakpoints
- `C:\Workspace\forja-serafim\src\components\testimonial-form.tsx` -- public submission form
- `C:\Workspace\forja-serafim\src\lib\store-data.ts` -- data exports with approved filter + maxDisplay slice
- `C:\Workspace\forja-serafim\src\data\testimonials.json` -- empty array (clean state)
- `C:\Workspace\forja-serafim\src\data\testimonials-settings.json` -- `{"maxDisplay": 9}`
- `C:\Workspace\forja-serafim\admin\src\lib\paths.ts` -- `TESTIMONIALS_SETTINGS_JSON` path defined
- `C:\Workspace\forja-serafim\src\components\site-header.tsx` -- Depoimentos nav link present
- `C:\Workspace\forja-serafim\src\components\site-footer.tsx` -- Depoimentos footer link present
- `C:\Workspace\forja-serafim\vite.config.ts` -- `/api` proxy configured
