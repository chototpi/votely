# Votely – Public poll vote totals update

This package contains the frontend source with the poll total display update and the matching backend server file.

## What changed
- Every poll card can show the aggregate number of votes, including for visitors who have not voted.
- The backend now calculates aggregate vote totals for public poll feeds.
- Individual option vote counts and percentages remain hidden until the authenticated viewer has voted.
- No vote submission, VT debit, vote-change, or poll creation logic was changed.

## Files
- Frontend: this package root (Next.js project)
- Backend replacement: `backend/server.js` (based on the supplied `server(6).js`)

## Deployment
1. Back up the currently deployed frontend and backend files.
2. Deploy the frontend project as usual to Vercel.
3. Replace only the current backend entry file with `backend/server.js` (merge/copy into the existing DirectAdmin backend entry file as appropriate; this is a full copy of the supplied server file, not a new standalone service).
4. Keep the existing `.env` values and database configuration unchanged.
5. Test the public poll feed while signed out, then test a poll after voting to confirm option-level results are still shown only to voters.

No SQL migration is required.
