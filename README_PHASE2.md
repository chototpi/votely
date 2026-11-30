# VOTELY – PHASE 2: DATABASE & POLL BACKEND IMPLEMENTATION

## 1. Nhiệm vụ

Triển khai backend và database cho các chức năng cốt lõi của Votely:

- Poll Feed.
- Poll Detail.
- Create Poll.
- Vote.
- Change Vote.
- Poll Results.
- Poll Comments.
- Poll Replies.
- My Polls.
- Poll Closing.
- Poll Extension.
- Search và các API hỗ trợ Feed.

Mục tiêu là chuyển Votely từ ứng dụng sử dụng dữ liệu demo/localStorage sang ứng dụng có dữ liệu thực được lưu và xử lý trong MySQL.

**Không triển khai frontend trong giai đoạn này. Không xử lý Pi Payments. Không thay đổi hệ thống VT hiện tại ngoài những phần thực sự cần thiết cho nghiệp vụ Poll.**

## 2. Kiến trúc hệ thống

Frontend:

- Next.js App Router.
- React + TypeScript.
- Vercel.

Backend:

- Node.js + Express.
- File hiện tại: `C:\Users\Admin\register-backend\server.js`.
- Backend base: `https://chototpi.site/register-backend/`.

Database:

- MySQL.
- Database: `h6c7d2f7b2_account`.

Hệ thống hiện có cơ chế Pi Sign-In và HMAC giữa Next.js và Express.

Phải tái sử dụng cơ chế này. Không tạo cơ chế xác thực song song.

## 3. Database schema đã xác minh

Các bảng hiện có:

### 3.1. votely_users

```sql
id BIGINT UNSIGNED
uid VARCHAR(100)
username VARCHAR(100)
status ENUM('active','suspended')
created_at TIMESTAMP
updated_at TIMESTAMP
```

Khóa:

- PRIMARY KEY: id.
- UNIQUE: uid.
- INDEX: username.

### 3.2. votely_polls

```sql
id BIGINT UNSIGNED
user_id BIGINT UNSIGNED
title VARCHAR(255)
description TEXT NULL
options LONGTEXT
status ENUM('draft','active','closed','deleted')
created_at TIMESTAMP
updated_at TIMESTAMP
```

`options` có CHECK `json_valid(options)`.

Foreign key:

`user_id → votely_users.id`

Index:

- PRIMARY KEY: id.
- INDEX: (status, created_at).
- INDEX: user_id.

Lưu ý: `SHOW CREATE TABLE` được cung cấp không thể hiện đầy đủ dòng PRIMARY KEY/AUTO_INCREMENT, mặc dù INFORMATION_SCHEMA xác nhận PRIMARY KEY id. Phải xác minh cấu trúc đầy đủ trước khi tạo migration.

### 3.3. votely_promotions

```sql
id BIGINT UNSIGNED
poll_id BIGINT UNSIGNED
user_id BIGINT UNSIGNED
amount BIGINT UNSIGNED
status ENUM('pending','active','completed','cancelled')
starts_at TIMESTAMP NULL
ends_at TIMESTAMP NULL
created_at TIMESTAMP
```

Foreign keys:

- poll_id → votely_polls.id
- user_id → votely_users.id

### 3.4. votely_vt_accounts

```sql
id BIGINT UNSIGNED
user_id BIGINT UNSIGNED
balance BIGINT UNSIGNED
created_at TIMESTAMP
updated_at TIMESTAMP
```

Unique index: user_id.

Foreign key:

user_id → votely_users.id.

### 3.5. votely_vt_ledger

```sql
id BIGINT UNSIGNED
user_id BIGINT UNSIGNED
amount BIGINT
balance_after BIGINT UNSIGNED
transaction_type ENUM(
  'ad_reward',
  'vt_purchase',
  'poll_creation',
  'poll_promotion',
  'admin_adjustment',
  'refund'
)
reference_id VARCHAR(150) NULL
idempotency_key VARCHAR(150)
description VARCHAR(255) NULL
metadata LONGTEXT NULL
created_at TIMESTAMP
```

Foreign key:

user_id → votely_users.id.

Lưu ý:

- Phải giữ nguyên các loại transaction_type hiện có.
- Phải kiểm tra index thực tế của idempotency_key.
- Không tự ý thêm hoặc thay đổi unique index nếu chưa đánh giá dữ liệu và logic hiện tại.
- Không thay đổi API VT hiện có.

### 3.6. Các bảng khác

Đang tồn tại:

- `votely_ad_rewards`
- `votely_admin_logs`
- `votely_vt_purchases`

Không thay đổi các bảng này trong phạm vi nhiệm vụ.

## 4. Quy tắc nghiệp vụ Poll

### 4.1. Tạo Poll

Người dùng phải:

- Đăng nhập.
- Có tài khoản Votely active.
- Có ít nhất 1 VT.
- Cung cấp tiêu đề hợp lệ.
- Có mô tả tùy chọn.
- Có các lựa chọn hợp lệ.
- Chọn thời gian kết thúc.

Chi phí:

`1 VT / Poll`

Người dùng mới có:

`0 VT`

Không có welcome bonus.

Khi tạo Poll phải thực hiện trong một transaction MySQL:

1. Lock tài khoản VT bằng SELECT ... FOR UPDATE.
2. Kiểm tra số dư.
3. Trừ 1 VT.
4. Ghi ledger transaction_type = `poll_creation`.
5. Tạo Poll.
6. Commit transaction.

Nếu bất kỳ thao tác nào thất bại, rollback toàn bộ.

Không tin tưởng số dư do frontend truyền lên.

Không tạo Poll nếu người dùng không đủ VT.

### 4.2. Cấu trúc options JSON

Phải kiểm tra dữ liệu và cấu trúc options từ frontend hiện tại trước khi quyết định format.

Mỗi lựa chọn phải có ID ổn định.

Format tham khảo:

```json
[
  {
    "id": "option_1",
    "text": "Option A"
  },
  {
    "id": "option_2",
    "text": "Option B"
  }
]
```

Không được tự ý thay đổi format đang được frontend sử dụng nếu chưa có kế hoạch tương thích.

Backend phải kiểm tra option_id có thực sự thuộc Poll đang Vote.

### 4.3. Vote

Quy tắc:

- Một người chỉ có một Vote hiện tại trên một Poll.
- Người dùng được thay đổi lựa chọn khi Poll còn mở.
- Người chưa đăng nhập không được Vote.
- Người dùng bị suspended không được Vote.
- Poll đã đóng hoặc hết hạn không được Vote.
- Người dùng không thể Vote bằng option_id không thuộc Poll.

Database phải đảm bảo:

`UNIQUE(poll_id, user_id)`

Khi người dùng Vote lần đầu, INSERT bản ghi.

Khi thay đổi Vote, UPDATE bản ghi hiện tại.

Không tạo một bản ghi Vote mới cho mỗi lần thay đổi.

Sử dụng transaction hoặc thao tác atomic phù hợp để tránh race condition.

### 4.4. Poll Results

Quy tắc:

**Chỉ người đã Vote mới được xem kết quả.**

Backend phải kiểm tra người dùng đã có bản ghi trong `votely_votes`.

Trước khi Vote:

- Không trả số Vote từng lựa chọn.
- Không trả phần trăm.
- Không trả dữ liệu thống kê đầy đủ.

Sau khi Vote:

- Trả tổng số Vote.
- Trả số Vote từng lựa chọn.
- Trả phần trăm.
- Trả lựa chọn hiện tại của người dùng.

Không chỉ ẩn kết quả ở frontend.

Không tạo API công khai làm lộ kết quả Poll cho người chưa Vote.

### 4.5. Thời hạn Poll

Bổ sung cột dự kiến:

```sql
ends_at TIMESTAMP NULL
```

Chỉ thực hiện sau khi xác minh schema và migration plan.

Quy tắc:

- Poll có thời hạn kết thúc.
- Backend kiểm tra `ends_at`.
- Không cho Vote nếu NOW() >= ends_at.
- Người tạo được gia hạn Poll.
- Người khác không được gia hạn Poll.
- Poll đã đóng không được Vote.

Nếu Poll hết hạn:

- Không cho Vote hoặc đổi Vote.
- Có thể hiển thị trạng thái hết hạn.
- Chỉ chủ Poll được gia hạn.

Không phụ thuộc vào cron job để bảo vệ quy tắc hết hạn. Mọi API Vote phải tự kiểm tra thời hạn.

### 4.6. Gia hạn Poll

Quy tắc đã thống nhất:

`1 VT / mỗi ngày gia hạn`

Ví dụ:

- Gia hạn 1 ngày: 1 VT.
- Gia hạn 3 ngày: 3 VT.
- Gia hạn 7 ngày: 7 VT.

Nếu Poll còn hạn:

`new_ends_at = current_ends_at + extension_days`

Nếu Poll đã hết hạn:

`new_ends_at = NOW() + extension_days`

Chỉ chủ Poll được gia hạn.

Trừ VT và cập nhật thời gian Poll phải nằm trong một transaction.

Ledger:

`transaction_type = poll_promotion`

Không nhầm lẫn gia hạn thời hạn Poll với quảng bá/boost Poll. Nếu dùng chung transaction_type, metadata phải phân biệt rõ hành động.

Phải đánh giá cách sử dụng hiện tại của `votely_promotions` trước khi quyết định có tạo bản ghi promotion khi gia hạn hay không.

### 4.7. Comments và Replies

Thiết kế bảng dự kiến:

`votely_comments`

Các trường:

```sql
id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
poll_id BIGINT UNSIGNED NOT NULL,
user_id BIGINT UNSIGNED NOT NULL,
parent_id BIGINT UNSIGNED NULL,
content TEXT NOT NULL,
status ENUM('active','hidden','deleted')
  NOT NULL DEFAULT 'active',
created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
  ON UPDATE CURRENT_TIMESTAMP
```

Đây là schema đề xuất, chưa được triển khai.

Foreign keys:

- poll_id → votely_polls.id.
- user_id → votely_users.id.
- parent_id → votely_comments.id.

Index:

- (poll_id, created_at).
- (parent_id, created_at).
- (user_id, created_at).

Quy tắc:

- Comment phải thuộc Poll tồn tại.
- Reply phải thuộc một Comment trong cùng Poll.
- Người dùng suspended không được bình luận.
- Kiểm tra nội dung rỗng và độ dài.
- Hạn chế spam.
- Chỉ chủ comment hoặc admin được xóa/sửa theo quyền.
- Không cho phép reply vào comment không thuộc Poll.

## 5. Thiết kế bảng Votes

Bảng dự kiến:

`votely_votes`

Schema đề xuất:

```sql
CREATE TABLE votely_votes (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  poll_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  option_id VARCHAR(100) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    ON UPDATE CURRENT_TIMESTAMP,

  PRIMARY KEY (id),
  UNIQUE KEY uq_poll_user_vote (poll_id, user_id),
  KEY idx_vote_poll_option (poll_id, option_id),
  KEY idx_vote_user (user_id),

  CONSTRAINT fk_vote_poll
    FOREIGN KEY (poll_id)
    REFERENCES votely_polls(id),

  CONSTRAINT fk_vote_user
    FOREIGN KEY (user_id)
    REFERENCES votely_users(id)
) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_general_ci;
```

Đây là DDL đề xuất để review, không tự động thực thi.

Không tạo FK trực tiếp từ option_id đến JSON options.

Phải kiểm tra option_id ở backend trước khi INSERT/UPDATE.

## 6. API cần triển khai

Các đường dẫn sau là contract mục tiêu, phải kiểm tra và tránh trùng API hiện có.

### Poll Feed

`GET /api/votely/polls`

Query:

- cursor
- limit
- sort
- search

Sort hỗ trợ:

- latest
- trending
- popular
- for_you nếu có đủ dữ liệu.

Phải giới hạn limit tối đa.

Response phải có pagination metadata.

### Poll Detail

`GET /api/votely/polls/:pollId`

Trả:

- Poll information.
- Creator.
- Options.
- Total votes.
- User's vote status.
- Poll status.
- Ends at.

Không trả kết quả từng option nếu người dùng chưa Vote.

### Create Poll

`POST /api/votely/polls`

Request:

- title
- description
- options
- endsAt

Xác thực người dùng bằng cơ chế hiện có.

Backend lấy UID từ thông tin đã xác minh, không tin UID frontend tự gửi.

Trừ 1 VT và tạo Poll trong một transaction.

### Vote

`POST /api/votely/polls/:pollId/vote`

Request:

```json
{
  "optionId": "option_1"
}
```

Backend:

- Xác minh user.
- Kiểm tra Poll.
- Kiểm tra thời hạn.
- Kiểm tra option.
- INSERT hoặc UPDATE Vote.
- Trả kết quả hợp lệ cho người đã Vote.

### Poll Results

`GET /api/votely/polls/:pollId/results`

Chỉ cho phép nếu người dùng đã Vote.

Backend phải tự xác minh quyền.

### Extend Poll

`POST /api/votely/polls/:pollId/extend`

Request:

```json
{
  "days": 3
}
```

Chỉ chủ Poll được thực hiện.

Trừ `days` VT.

Cập nhật ends_at trong transaction.

### My Polls

`GET /api/votely/my-polls`

Chỉ trả Poll do người dùng hiện tại tạo.

### Comments

`GET /api/votely/polls/:pollId/comments`

`POST /api/votely/polls/:pollId/comments`

`POST /api/votely/comments/:commentId/replies`

Phải kiểm tra quyền và validate dữ liệu.

### Search

`GET /api/votely/search?q=...`

Tìm Poll theo title và description.

Sử dụng parameterized queries.

Không nối trực tiếp dữ liệu người dùng vào SQL.

## 7. Kiến trúc bảo mật

Tái sử dụng:

- verifyVotelyServiceRequest.
- verifyVotelyPiAccessToken.
- getActiveVotelyUser.
- Các helper HMAC hiện tại.

Phải kiểm tra mã nguồn thực tế trước khi sử dụng.

Không tạo helper trùng chức năng.

Không tin tưởng UID, balance, amount hoặc quyền sở hữu do frontend gửi lên.

Mọi thao tác liên quan đến quyền phải được xác minh tại backend.

Không thay đổi CORS hiện tại nếu không cần thiết.

Không đưa DB credentials hoặc Pi Server API Key lên frontend.

Không log Access Token hoặc HMAC secret.

## 8. Yêu cầu về transaction và idempotency

Các thao tác sau cần transaction:

### Create Poll

- Lock VT account.
- Trừ VT.
- Ghi ledger.
- Tạo Poll.

### Extend Poll

- Lock Poll.
- Kiểm tra chủ sở hữu.
- Lock VT account.
- Trừ VT.
- Ghi ledger.
- Cập nhật ends_at.

### Vote

Phải đảm bảo unique constraint không bị vượt qua khi có hai request đồng thời.

### Change Vote

Update đúng một Vote hiện tại.

Không tăng số lượng người tham gia khi đổi lựa chọn.

### Idempotency

Kiểm tra cấu trúc idempotency_key hiện tại trong ledger.

Không tự ý thêm index nếu chưa xác minh.

Các request tạo Poll hoặc trừ VT bị gửi lại không được trừ tiền hai lần.

Có thể dùng idempotency key do server xác minh hoặc request identifier phù hợp với kiến trúc hiện tại.

## 9. Kiểm tra database trước migration

Trước khi thực thi DDL:

1. Đọc lại SHOW CREATE TABLE đầy đủ.
2. Kiểm tra tất cả index.
3. Kiểm tra foreign keys.
4. Xác định MySQL version.
5. Xác định storage engine.
6. Xác định collation.
7. Kiểm tra các bảng Votes/Comments đã tồn tại hay chưa.
8. Kiểm tra idempotency_key index của VT ledger.
9. Kiểm tra format JSON options.
10. Kiểm tra các Poll status hiện có.

Không được thực thi migration khi chưa có sự phê duyệt.

Không xóa dữ liệu.

Không recreate bảng hiện tại.

Không thay đổi cấu trúc VT hiện tại ngoài phạm vi đã duyệt.

## 10. Quy trình triển khai

### Giai đoạn A – Backend audit bổ sung

Đọc lại `server.js`.

Xác định chính xác vị trí các route Votely hiện tại.

Kiểm tra database helpers, transaction helpers và authentication middleware.

### Giai đoạn B – Migration proposal

Tạo file migration riêng cho:

- `votely_votes`
- `votely_comments`
- `votely_polls.ends_at`

Chỉ tạo migration proposal.

Không tự động chạy trên production.

Gửi DDL và giải thích từng index, foreign key.

### Giai đoạn C – Backend implementation

Sau khi migration được duyệt:

- Poll Feed.
- Poll Detail.
- Create Poll.
- Vote.
- Change Vote.
- Results.
- Extend Poll.
- Comments.
- Replies.
- My Polls.
- Search.

Từng nhóm API phải được kiểm tra riêng.

### Giai đoạn D – Testing

Kiểm tra:

- User chưa đăng nhập.
- User suspended.
- User không đủ VT.
- Poll hết hạn.
- Poll đã đóng.
- Vote không thuộc Poll.
- Vote trùng.
- Change Vote.
- Xem kết quả trước khi Vote.
- Xem kết quả sau khi Vote.
- Extend Poll bởi người khác.
- Extend Poll thiếu VT.
- Hai request Vote đồng thời.
- Hai request Create Poll đồng thời.
- Hai request Extend Poll đồng thời.
- Database lỗi giữa transaction.

### Giai đoạn E – Báo cáo

Báo cáo:

- File backend đã sửa.
- API mới.
- Migration proposal.
- Kết quả kiểm thử.
- Rủi ro còn tồn tại.
- Hướng dẫn triển khai DirectAdmin.
- Hướng dẫn rollback.

## 11. Phạm vi không được thay đổi

Không xử lý:

- Pi Payments.
- Mua VT bằng Pi.
- Rewarded Ads.
- Pi App Wallet.
- Pi SDK.
- Frontend trang chủ.
- Thiết kế UI.
- Các API payment hiện tại.

Không tự ý deploy production.

Không tự động push GitHub.

Không tự động chạy migration.

## 12. Bắt đầu nhiệm vụ

Hãy bắt đầu bằng việc kiểm tra backend hiện tại và tạo migration proposal.

**Chưa sửa server.js và chưa thực thi SQL trong lượt đầu tiên.**

Hãy gửi báo cáo:

1. Các helper backend có thể tái sử dụng.
2. Vị trí chính xác để bổ sung Poll APIs.
3. Những điểm cần tương thích với hệ thống VT.
4. DDL migration hoàn chỉnh.
5. Các index và foreign keys.
6. Kế hoạch transaction.
7. Những rủi ro khi triển khai.

Chờ người dùng duyệt migration proposal trước khi thực hiện bất kỳ thay đổi database nào.

Mục tiêu cuối cùng là triển khai Poll/Vote backend an toàn, tận dụng database hiện tại và không ảnh hưởng các chức năng VT đang hoạt động.