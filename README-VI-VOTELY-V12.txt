Votely V12 - Allow boosting the currently selected option

Changes:
- The currently selected option remains clickable after the user has voted.
- Selecting the current option opens the vote drawer, allowing an optional Booster contribution.
- A same-option Booster does not create a vote change and does not charge the first-vote fee again.
- Change Your Vote remains free; optional Booster is charged as selected.
- Backend response reports voteChanged=false when the selected option is unchanged.
- Existing option Booster remains attached to its option and option ordering remains Booster-descending.

Updated files:
- components/votely/poll-options.tsx
- components/votely/overlays.tsx
- lib/votely/store.tsx
- backend/modules/votely.js

No database migration required.
Update frontend and backend together. Replace backend/modules/votely.js on DirectAdmin and restart Node.js.
