VOTELY PATCH V5 — HOME FOUR OPTIONS + REMOVE SKELETON

Changes:
1. Home poll cards now display up to 4 options by default. If a poll has more than 4 options, Show all N options expands the list and Show less collapses it.
2. Removed the full-page Skeleton screen while Votely data initializes. The normal app shell (header, feed, navigation) renders immediately.
3. While the first poll request is pending and no polls have arrived yet, the feed shows a small "Loading polls…" text instead of a false empty-state message.
4. Poll Detail remains unchanged and continues to display all options.
5. Create Poll's default input count is unchanged; this patch only changes the Home poll-card display count.

Files changed:
- components/votely/poll-options.tsx
- components/votely/app-shell.tsx
- components/votely/feed-view.tsx

No backend changes and no database migration.
Apply by extracting this ZIP into the Next.js project root, overwriting the listed files, then run:
  npm run build
