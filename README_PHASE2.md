# Votely – Phase 2: Database-backed Polls and Votes

This phase switches the active Votely store to the MySQL APIs added in Step 1.

## What changed

- `lib/votely/store.tsx` loads public Polls through `POST /api/votely/polls/list` for logged-out visitors and sends the Pi session when signed in.
- Vote confirmation now calls `POST /api/votely/votes`; the UI updates only after the backend confirms the write.
- Polls and Votes are no longer loaded from or written to localStorage.
- `lib/votely/persist.ts` now caches only the wallet display data. Pi authentication storage in `contexts/pi-auth-context.tsx` is unchanged.
- Poll creation no longer inserts a locally fabricated Poll; it refreshes the database list and returns the actual ID from the backend.
- CommentThread uses the existing database comments API for numeric database Poll IDs. The local seed-comment fallback is removed.
- Legacy demo routes (`/explore`, `/trending`, `/latest`, `/featured`, `/poll/[id]`, `/profile/[username]`) redirect to the live application instead of showing sample content.
- Seed/demo data modules and unused preview-only components were removed.

## API contract expected from Step 1

### Poll list
`POST /api/votely/polls/list`

```json
{ "uid": "optional Pi UID", "accessToken": "optional Pi access token", "limit": 100, "offset": 0 }
```

Expected response: `{ "success": true, "polls": [...] }`. Each Poll has `id`, `title`, `description`, `options`, `authorName`, `createdAt`, `endsAt`, `commentCount`, `myVote`, and `resultsVisible`. Option entries have `id`, `text`, and `votes`. Backend must return zero vote counts until the viewer has voted.

### Vote
`POST /api/votely/votes`

```json
{ "uid": "Pi UID", "accessToken": "Pi access token", "pollId": "123", "optionId": "option-1" }
```

Expected response: `{ "success": true, "pollId": "123", "myVote": "option-1", "options": [...], "totalVotes": 1, "resultsVisible": true }`.

## Important scope notes

- The wallet cache is intentionally retained; it is not the source of truth for Polls or Votes. Existing VT endpoints and Pi auth remain unchanged.
- Boost and Extend are intentionally not simulated locally. They return an unavailable result until their database APIs are implemented.
- Comments continue using the separate Step 1/V8 comments API, not localStorage.
- The app must be deployed with the matching Step 1 backend routes already installed.

## Validation

A full `npm ci` / `next build` could not be completed in the preparation environment because dependency installation timed out and left incomplete type packages. Run these in the project after extracting:

```bash
npm ci
npm run build
```

Then test: logged-out Poll list; signed-in Poll list; vote; change vote; reload page; confirm vote remains; verify another unvoted account cannot see result counts.
