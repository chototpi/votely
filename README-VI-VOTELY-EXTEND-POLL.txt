VOTELY - CONNECT EXTEND POLL DURATION TO DATABASE

Chuc nang:
- Chu Poll co the gia han Poll cua minh.
- Chi phi: 1 VT cho moi ngay gia han.
- Cac lua chon hien tai: 1, 2, 3, 7, 14 va 30 ngay.
- Backend xac thuc Pi access token va UID, kiem tra quyen so huu Poll,
  kiem tra trang thai Poll va so du VT.
- Tru VT, cap nhat ends_at va ghi ledger trong cung mot database transaction.
- Co idempotency key de tranh tru VT hai lan khi request bi gui lai.
- Neu Poll da qua thoi diem ket thuc nhung status van la active, ngay gia han
  duoc tinh tu thoi diem hien tai; Poll se duoc mo lai theo ends_at moi.
- Neu Poll da duoc dong bang status='closed', backend tu choi gia han.
- Khong can migration SQL; ledger dung transaction_type 'poll_boost' da co,
  metadata.action='poll_extend' va description de phan biet giao dich gia han.

CAC FILE FRONTEND:
- lib/votely/store.tsx
- components/votely/poll-detail.tsx
- app/api/votely/polls/extend/route.ts (moi)

BACKEND:
- backend/modules/votely.js

HUONG DAN CAP NHAT:
1. Sao luu ma nguon frontend va backend dang chay.
2. Cap nhat cac file frontend tu ZIP vao Next.js project.
3. Tren DirectAdmin, thay noi dung module backend dang duoc server.js nap:
     ./modules/votely.js
   bang file backend/modules/votely.js trong ZIP.
4. Khong can sua server.js, khong can them bien moi vao .env.
5. Restart Node.js backend tren DirectAdmin.
6. Chay npm run build o frontend, sau do deploy Vercel.
7. Dang nhap, mo mot Poll do chinh tai khoan tao, chon so ngay va Extend.
   Kiem tra end date moi, so du VT va ledger sau khi thanh cong.

LUU Y:
- Backend module trong ZIP duoc tao tren co so source votely(4).js hien co trong
  bo ma nguon cua du an va bo sung endpoint /api/votely/polls/extend.
- Khong thay the server.js. Neu ban da sua module votely.js truc tiep sau ban
  votely(4).js, hay doi chieu cac thay doi rieng truoc khi ghi de.
- Da kiem tra cu phap JavaScript bang node --check va kiem tra ZIP integrity.
  Chua chay Next.js build hoac test ket noi database production.
