# Security Review

Date: 2026-12-03

## Findings

| # | Severity | File | Lines | Vulnerability | Confidence |
|---|----------|------|-------|---------------|------------|
| 1 | 🟠 HIGH | server/index.js | 55, 585, 1620 | Match and resignation codes use only 24 random bits and lack attempt throttling or lockout. | 8/10 |
| 2 | 🟡 MEDIUM | server/index.js | 1889, 1897-1907 | CSV exports do not neutralize spreadsheet formula prefixes such as `=`, `+`, `-`, and `@`. | 9/10 |
| 3 | 🟡 MEDIUM | server/index.js | 1294, 1329 | Referees can access or report matches outside their assignment; report listing is not assignment-scoped. | 9/10 |
| 4 | 🟡 MEDIUM | server/index.js | 1497-1509 | Team selection does not verify that every player is verified or in the tournament participant pool. | 9/10 |
| 5 | 🟡 MEDIUM | server/index.js | 1584-1601 | Team-board startup is inconsistent with individual-match RBAC and does not enforce referee assignment. | 9/10 |
| 6 | 🟡 MEDIUM | server/index.js | 267-305 | Uploaded or remote photo values are not validated for URL scheme or image content. | 8/10 |

## Recommended Fixes

1. Generate player match codes with at least 128 bits, add attempt throttling and lockout, and rotate codes after tiebreak stages.
2. Prefix spreadsheet formula-trigger characters with an apostrophe or reject formula-prefixed imported/exported values.
3. Restrict referee match reporting and report listing to matches assigned to the referee.
4. Require team lineup players to be verified, eligible tournament participants, and unique across lineups.
5. Require team-board referee assignment or restrict unassigned-board startup to administrators.
6. Restrict photo URLs to HTTPS and validate uploaded image type and content.

## Additional Audit Areas

### Code Quality and Efficiency

- Consolidate repeated API refreshes in `client/src/App.tsx:63-105` using targeted invalidation or compact live-state updates.
- Batch repeated team lineup inserts in `server/index.js:1480-1550`.
- Centralize referee assignment authorization to keep individual and team match behavior consistent.
- Retain audit logs during tournament reset operations; add explicit, tested reset behavior.

### Testing

The existing server test suite passed, including 124/125-player pairings, draw replay, chess moves, rapid tiebreak, Armageddon, team tie, audit-chain validation, CSV, and PDF tests.

Recommended additions:

- Referee assignment isolation tests.
- Match-code entropy and brute-force resistance tests.
- CSV formula-injection tests.
- Concurrent confirmation and clock-update tests.
- External PostgreSQL and persistent PGlite restart tests.
- Client unit, integration, accessibility, and browser tests.

### Accessibility

- Add dialog semantics, focus transfer, and focus restoration to match appeals and pawn promotion.
- Give the match-code input an explicit label or accessible name.
- Associate tournament-admin form controls with explicit labels.
- Retain the existing square and piece accessible labels.
- Verify keyboard-only operation, screen-reader output, and contrast in a browser.

### Problem-Statement Alignment

Verified by code and tests:

- 124 and 125-player pairings.
- Round 1 cross-section pairing priority.
- Server-authoritative chess validation, resignation, draw handling, rapid tiebreak, and Armageddon.
- A versus B team scoring and blitz tiebreak.
- Spectator mode and live SSE updates.
- Hash-chained audit logs.

Not fully verifiable without production evidence:

- Complete FIDE-rule edge cases outside the chess.js and custom tournament logic.
- Real screen-reader, keyboard, contrast, and mobile/WebGL behavior.
- External PostgreSQL and multi-process concurrency.
- PGlite persistence behavior across production restarts.
