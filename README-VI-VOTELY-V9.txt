VOTELY V9 - FIX ADD YOUR OWN OPTION

Nguyen nhan: backend/modules/votely.js trong ban V8 khong dang ky API POST /api/votely/polls/options/add. Frontend Next.js da proxy request den endpoint nay, nhung DirectAdmin backend khong co route xu ly, nen response khong phai JSON hop le.

Da sua:
- Bo sung API Add Option vao backend/modules/votely.js.
- Xac thuc Pi Access Token va UID.
- Kiem tra Poll dang active, quyen them option, option trung lap.
- Khoa Poll va vi VT trong transaction; tru dung boostAmount, them option, cong cung so VT vao Poll Boost va ghi ledger.
- Idempotency key ngan tru VT lap khi request retry.
- Luu/tra ve allow_user_options khi tao va tai danh sach Poll.
- Giu nguyen API Extend Poll cua V8.

CAP NHAT:
1. Frontend khong can thay doi neu ban dang dung V8.
2. Tren DirectAdmin, thay backend/modules/votely.js bang file trong ZIP, dung dung module ma server.js dang require. Restart Node.js.
3. Chi chay migration neu cot allow_user_options chua ton tai. Neu da chay truoc do thi bo qua, khong chay lai.
4. Khong sua server.js va khong thay doi .env.

Sau deploy, thu Add Option voi so VT nho (1 VT). Kiem tra option moi, Poll Boost tang dung so VT, so du giam dung so VT va ledger co mot dong poll_option_add.
