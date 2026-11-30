# Tech Lead Review -- F25: Depoimentos Moderados

**Reviewer:** Tech Lead Agent
**Date:** 2026-11-30
**Branch:** main
**Build:** PASS (vite build succeeds, 0 errors)

---

## Verdict: APPROVED (with notes)

The feature is well-implemented with clean architecture, proper security boundaries, and consistent patterns. No blocking issues found. Below are findings organized by severity.

---

## Findings

### Critical

None.

### Major

**M1. No rate limiting on public testimonial endpoint**
- **File:** `admin/src/server.ts` (line 289)
- The `POST /api/public/testimonials` endpoint has no rate limiting. An attacker could spam thousands of testimonials, filling `testimonials.json` and triggering excessive `gitPersist` calls. The duplicate-text check (line 336) only prevents exact duplicates.
- **Recommendation:** Add a simple in-memory rate limiter (e.g., max 3 submissions per IP per 10 minutes). This is not blocking for launch given the moderation queue acts as a buffer, but should be addressed soon.

**M2. CSRF protection bypassed for public endpoint, but CORS is too permissive**
- **File:** `admin/src/server.ts` (lines 291-295)
- The public endpoint sets `Access-Control-Allow-Origin` to `req.headers.get("Origin") || "*"`, which reflects any origin. While this is intentional for a public endpoint, it means any website can programmatically submit testimonials. Combined with M1 (no rate limiting), this increases spam risk.
- **Recommendation:** Restrict CORS to the actual production domain (`https://forjaserafim.com.br`) plus localhost for dev, or accept the open CORS and add rate limiting per M1.

### Minor

**m1. `TESTIMONIALS_SETTINGS_JSON` missing from self-heal DATA_FILES list**
- **File:** `admin/src/server.ts` (line 1299)
- The startup self-heal block validates `COLLECTIONS_JSON`, `TESTIMONIALS_JSON`, and `SETTINGS_JSON`, but does not include `TESTIMONIALS_SETTINGS_JSON`. If this file gets corrupted, the server will not auto-recover it.
- **Recommendation:** Add `TESTIMONIALS_SETTINGS_JSON` to the `DATA_FILES` array and add a default entry `'{"maxDisplay":9}'` to the `DEFAULTS` map.

**m2. Admin POST `/api/testimonials` allows caller to set arbitrary status**
- **File:** `admin/src/server.ts` (line 969)
- `status: body.status ?? "approved"` lets the admin create testimonials with any status value, including values outside the union type ("pending" | "approved" | "rejected"). The PUT endpoint (line 1049) has the same issue.
- **Recommendation:** Validate that `body.status` is one of the three valid values, or default to "approved" and ignore invalid values.

**m3. Duplicate text check compares against trimmed vs. stored text inconsistently**
- **File:** `admin/src/server.ts` (line 336)
- The check `testimonials.some((t) => t.text === trimmedText)` compares the trimmed input against stored text. If a previous testimonial was stored without trimming (e.g., via the admin POST endpoint which does not trim), duplicates could slip through.
- **Recommendation:** Compare using `.trim()` on both sides, or ensure all write paths trim text before storage.

**m4. `isAnonymous` function has redundant check**
- **File:** `src/components/testimonials-carousel.tsx` (line 46)
- `lower === "anonimo" || lower === "anonimo"` -- the two comparisons are identical strings. One was likely meant to be "anonimo" (with accent/tilde) for the Portuguese word "anonimo".
- **Recommendation:** Fix to `lower === "anonimo" || lower === "anônimo"` or use a more robust check.

**m5. Landing page testimonials are build-time only**
- **File:** `src/lib/store-data.ts` (lines 74-77)
- Testimonials are imported statically from JSON at build time. After a testimonial is approved in the admin, it only appears on the landing page after the next build/deploy. This is consistent with the existing architecture (all data is static), but worth noting as a UX consideration -- Anderson may expect immediate visibility.
- **Recommendation:** Document this behavior. The admin could show a note: "Changes will appear on the site after the next deploy."

### Nitpick

**n1. Carousel `key` uses array index**
- **File:** `src/components/testimonials-carousel.tsx` (line 154)
- `key={pageIdx}` on pages is acceptable here since pages are derived from a stable array and do not reorder, but using a computed key (e.g., first item id) would be marginally more robust.

**n2. Magic number 5000 for carousel interval**
- **File:** `src/components/testimonials-carousel.tsx` (line 109)
- The 5-second rotation interval is hardcoded. Consider extracting to a constant for clarity.

**n3. Email validation differences between client and server**
- **Files:** `src/components/testimonial-form.tsx` (line 28) vs. `admin/src/server.ts` (line 321)
- Client uses regex `/^[^\s@]+@[^\s@]+\.[^\s@]+$/`, server checks `includes("@") && includes(".")`. They are functionally similar but not identical -- e.g., `"@."` passes the server check but fails the client check. Not a real issue since the client validates first, but inconsistency could confuse future maintainers.

---

## Architecture Assessment

**Data model:** Clean and appropriate. The `Testimonial` type with `status` field enables the moderation workflow naturally. Migration logic correctly upgrades existing entries.

**Endpoint structure:** Well-organized. Public endpoint (`/api/public/testimonials`) is clearly separated from admin endpoints (`/api/testimonials/*`). The placement before the auth gate is correct.

**Security boundaries:**
- Public endpoint is unauthenticated (correct)
- Admin endpoints are behind auth gate (correct)
- XSS prevention is solid: React auto-escapes in JSX, admin HTML uses `esc()` function consistently
- Input validation present on both client and server sides

**Code quality:** Consistent with existing patterns in the codebase. Error handling follows established conventions (`readJsonSafe`, `gitPersist`). The carousel component is well-structured with responsive breakpoints and pause-on-hover.

**Edge cases handled:**
- 0 testimonials: carousel returns null, section still shows form
- Single testimonial: carousel shows without dot navigation
- Last page with fewer items: empty grid slots prevent layout collapse
- Long text: 500-char limit enforced server-side, textarea has `maxLength`

---

## Summary

The feature is production-ready. The most important follow-up is adding rate limiting to the public endpoint (M1) to prevent spam abuse. All other findings are non-blocking improvements.

**Files reviewed:**
- `C:\Workspace\forja-serafim\admin\src\server.ts`
- `C:\Workspace\forja-serafim\admin\public\index.html`
- `C:\Workspace\forja-serafim\src\routes\index.tsx`
- `C:\Workspace\forja-serafim\src\components\testimonials-carousel.tsx`
- `C:\Workspace\forja-serafim\src\components\testimonial-form.tsx`
- `C:\Workspace\forja-serafim\src\lib\store-data.ts`
- `C:\Workspace\forja-serafim\src\data\testimonials.json`
- `C:\Workspace\forja-serafim\src\data\testimonials-settings.json`
- `C:\Workspace\forja-serafim\admin\src\lib\paths.ts`
- `C:\Workspace\forja-serafim\src\components\site-header.tsx`
- `C:\Workspace\forja-serafim\src\components\site-footer.tsx`
- `C:\Workspace\forja-serafim\vite.config.ts`
