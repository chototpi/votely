VOTELY V10 - OPTION BOOSTER

Cac thay doi:
- Them Booster tuy chon vao drawer Confirm Your Vote va Change Your Vote.
- Mac dinh 0 VT: bo qua Booster thi vote mien phi.
- Nguoi dung co the tang/giam Booster theo so VT hien co.
- Backend tru VT, cap nhat Booster cua option, ghi ledger va luu vote trong cung mot database transaction.
- Vote lan dau khong con bi tru 1 VT. Chi tru VT khi nguoi dung chu dong chon Booster.
- Moi option hien thi tong vote (khi ket qua duoc phep hien thi) va Booster cung mot dong.
- Option duoc sap xep theo Booster giam dan. Neu bang nhau, giu thu tu goc.
- Booster da cong cho option cu duoc giu lai khi nguoi dung Change Your Vote; Booster moi chi cong vao option moi duoc chon.
- Bo sung idempotency key de tranh tru Booster hai lan khi request duoc gui lai.

Cac file thay doi:
- components/votely/overlays.tsx
- components/votely/poll-options.tsx
- lib/votely/store.tsx
- lib/votely/types.ts
- app/api/votely/votes/route.ts
- backend/modules/votely.js

Database:
- Khong can them bang hoac migration. Booster duoc luu trong JSON cot votely_polls.options, moi option co them truong booster.
- Ledger dung transaction_type='poll_boost' hien co, metadata.action='option_booster'.

Cap nhat:
1. Frontend: cap nhat cac file frontend trong ZIP, chay npm run build, sau do deploy Vercel.
2. Backend: thay modules/votely.js bang backend/modules/votely.js trong ZIP va restart Node.js.
3. Khong thay server.js va .env.

Luu y kiem thu:
- Da kiem tra cu phap JavaScript backend va TypeScript/TSX parse.
- ZIP integrity da duoc kiem tra.
- Chua chay build Next.js hoan chinh va chua chay giao dich tren database production.


V11 rule correction:
- First-time vote costs 1 VT.
- Changing an existing vote is free.
- Optional Option Booster is charged in addition to the first-vote fee; when changing vote, only the optional Booster is charged.
- Option Booster remains attached to the option it was originally added to.
