# VOTELY – CODEX TASK: COMPLETE HOMEPAGE & BACKEND/DATABASE INTEGRATION

## 1. Mục tiêu dự án

Bạn là Senior Full-Stack Developer phụ trách hoàn thiện ứng dụng Votely.

Nhiệm vụ hiện tại là kiểm tra, hoàn thiện và kết nối các chức năng của trang chủ Votely với backend Node.js và cơ sở dữ liệu MySQL đang chạy trên DirectAdmin.

**Phạm vi công việc lần này không bao gồm tích hợp hoặc sửa lỗi thanh toán Pi.**

Ưu tiên xây dựng một trang chủ hoạt động thực tế, có dữ liệu động, có khả năng tương tác và đồng bộ với database.

Không chỉ tạo giao diện tĩnh hoặc dữ liệu giả để minh họa.

---

## 2. Thông tin dự án

### Frontend

- Framework: Next.js App Router.
- React + TypeScript.
- Tailwind CSS.
- Website: https://votely-five.vercel.app/
- PiNet domain: https://votely4145.pinet.com/
- GitHub repository: `chototpi/votely`
- Branch chính: `main`.
- Hosting: Vercel.

### Backend

- Node.js + Express.
- Hosting: DirectAdmin.
- Backend hiện tại:

`https://chototpi.site/register-backend/`

### Database

- MySQL.
- Database: `h6c7d2f7b2_account`.
- Đã có các bảng thuộc hệ thống Votely với tiền tố `votely_`.

Một số bảng đã được thiết kế hoặc sử dụng trong dự án:

- `votely_users`
- `votely_polls`
- `votely_vt_accounts`
- `votely_vt_ledger`
- `votely_promotions`
- `votely_ad_rewards`
- `votely_admin_logs`

Đây là danh sách tham khảo. Phải kiểm tra database và mã nguồn backend thực tế trước khi sử dụng.

Không được tự ý tạo lại các bảng đã tồn tại.

---

## 3. Nguyên tắc quan trọng

Trước khi triển khai, phải đọc toàn bộ mã nguồn hiện tại.

Không được tự ý viết lại giao diện trang chủ từ đầu nếu đã có thiết kế.

Phải giữ nguyên:

- Logo Votely.
- Màu sắc và phong cách thiết kế hiện tại.
- Cấu trúc layout.
- Responsive design.
- Sidebar.
- Header.
- Các component đang được sử dụng.
- Các đường dẫn và chức năng đã hoạt động.

Ưu tiên tái sử dụng component hiện có.

Không tạo thêm component trùng lặp nếu đã có component tương đương.

Không sử dụng dữ liệu giả trong production.

Không thay đổi các chức năng ngoài phạm vi công việc.

---

# PHẦN I – AUDIT MÃ NGUỒN HIỆN TẠI

## 4. Kiểm tra frontend

Kiểm tra các file quan trọng:

- `src/app/page.tsx`
- `src/app/layout.tsx`
- `src/app/globals.css`
- `src/components/brand.tsx`
- `src/components/sidebar.tsx`
- `src/components/poll-card.tsx`
- Các component liên quan đến Poll.
- Các trang Explore, Profile, Create Poll.
- Các thư viện API và xác thực.
- Các file cấu hình môi trường.

Đặc biệt kiểm tra các đường dẫn đang bị lỗi hoặc chưa hoàn thiện:

- `/petitions`
- `/explore`
- `/profile`
- `/create`

Phải xác định rõ route nào đã có, route nào chưa có và route nào đang lỗi.

Không được tạo route mới trùng với route hiện tại.

## 5. Kiểm tra backend

Đọc mã nguồn Node.js/Express hiện tại.

Tìm các API đã có liên quan đến:

- Đăng nhập và xác thực người dùng.
- Lấy thông tin tài khoản.
- Danh sách Poll.
- Chi tiết Poll.
- Tạo Poll.
- Bình chọn.
- Thay đổi bình chọn.
- Kết quả Poll.
- Bình luận.
- Tìm kiếm.
- Thông báo.
- VT balance.

Kiểm tra các API có thực sự truy vấn database hay chỉ trả dữ liệu tĩnh.

Kiểm tra các vấn đề:

- Sai đường dẫn API.
- Sai HTTP method.
- Sai cấu trúc request/response.
- Lỗi CORS.
- Lỗi xác thực UID.
- Lỗi phân quyền.
- Lỗi MySQL query.
- Lỗi connection pool.
- Thiếu transaction.
- Thiếu kiểm tra dữ liệu đầu vào.
- Lỗi xử lý khi database không có dữ liệu.

Không được tạo API mới nếu API tương ứng đã tồn tại và hoạt động.

## 6. Kiểm tra database

Kết nối và kiểm tra cấu trúc database hiện tại.

Xác định:

- Tên bảng.
- Các cột.
- Kiểu dữ liệu.
- Primary key.
- Foreign key.
- Index.
- Quan hệ giữa các bảng.
- Trạng thái hiện tại của dữ liệu.

Đặc biệt xác định cách lưu:

- Người dùng.
- Poll.
- Các lựa chọn trong Poll.
- Vote.
- Bình luận.
- Thông báo.
- VT balance.

Không được suy đoán tên cột hoặc cấu trúc bảng.

Không được xóa dữ liệu hiện tại.

Không được thay đổi cấu trúc database nếu chưa xác định rõ lý do và ảnh hưởng.

Nếu cần migration, phải tạo migration riêng, có khả năng rollback và báo cáo trước khi thực hiện.

---

# PHẦN II – HOÀN THIỆN TRANG CHỦ

## 7. Trang chủ Votely

Trang chủ là nơi người dùng khám phá và tương tác với các cuộc bình chọn.

Yêu cầu hoàn thiện các thành phần hiện có.

### 7.1. Header

Kiểm tra và hoàn thiện:

- Logo Votely.
- Ô tìm kiếm.
- Nút tạo Poll.
- Thông báo.
- Avatar người dùng.
- Trạng thái đăng nhập.
- Menu tài khoản.

Khi người dùng chưa đăng nhập:

- Hiển thị nút đăng nhập phù hợp.
- Vẫn cho phép xem các Poll công khai.

Khi người dùng đã đăng nhập:

- Hiển thị avatar và username.
- Hiển thị thông báo.
- Cho phép tạo Poll.
- Cho phép bình chọn.

Không hiển thị thông tin người dùng lấy từ dữ liệu giả.

### 7.2. Sidebar

Kiểm tra và hoàn thiện các liên kết hiện có.

Ví dụ:

- Home.
- Explore.
- My Polls.
- Create Poll.
- Notifications.
- Profile.

Mỗi liên kết phải dẫn đến route thực sự tồn tại.

Không để các nút chỉ có giao diện nhưng không có chức năng.

### 7.3. Danh sách Poll

Đây là thành phần quan trọng nhất của trang chủ.

Dữ liệu Poll phải được lấy từ MySQL thông qua backend.

Mỗi Poll Card cần hiển thị những thông tin phù hợp với cấu trúc dữ liệu hiện có:

- Tiêu đề.
- Nội dung mô tả.
- Ảnh đại diện nếu có.
- Username người tạo.
- Avatar người tạo nếu có.
- Thời gian tạo.
- Thời gian đóng Poll.
- Danh sách lựa chọn.
- Tổng số lượt bình chọn.
- Trạng thái Poll.
- Thông tin người dùng đã bình chọn hay chưa.

Không được hardcode số lượt vote.

Không được tự tạo username hoặc Poll mẫu trong production.

### 7.4. Bộ lọc Poll

Kiểm tra giao diện hiện có và hoàn thiện các bộ lọc phù hợp:

- For You.
- Trending.
- Latest.
- Popular.
- Following nếu đã có hệ thống theo dõi người dùng.

Mỗi bộ lọc phải gọi API hoặc truy vấn backend tương ứng.

Nếu một chức năng chưa có dữ liệu hoặc backend hỗ trợ, hãy báo cáo và đề xuất triển khai, không tạo kết quả giả.

### 7.5. Phân trang và tải thêm

Danh sách Poll cần hỗ trợ phân trang hoặc Load More.

Yêu cầu:

- Không tải toàn bộ dữ liệu cùng lúc.
- Có giới hạn số Poll mỗi request.
- Hỗ trợ tải trang tiếp theo.
- Không lặp Poll khi tải thêm.
- Giữ trạng thái bộ lọc.
- Có loading state.
- Có empty state.
- Có error state.

Ưu tiên sử dụng cursor pagination nếu phù hợp với cấu trúc hiện tại.

---

# PHẦN III – CHỨC NĂNG BÌNH CHỌN

## 8. Logic Vote

Đây là quy tắc nghiệp vụ đã thống nhất của Votely.

### 8.1. Người dùng chưa đăng nhập

- Được xem Poll công khai.
- Không được bình chọn.
- Khi nhấn Vote, hiển thị yêu cầu đăng nhập.

### 8.2. Người dùng đã đăng nhập

- Được bình chọn.
- Mỗi người chỉ có một lựa chọn hiện tại trong mỗi Poll.
- Có thể thay đổi lựa chọn.
- Backend phải xác minh người dùng.
- Backend phải kiểm tra Poll còn mở hay đã đóng.

### 8.3. Kết quả Poll

Quy tắc:

**Người dùng chỉ được xem kết quả sau khi đã bình chọn.**

Trước khi bình chọn:

- Hiển thị các lựa chọn.
- Không hiển thị số vote từng lựa chọn.
- Không hiển thị tỷ lệ phần trăm.
- Không để frontend có thể lấy kết quả đầy đủ từ API công khai.

Sau khi bình chọn:

- Hiển thị tổng số vote.
- Hiển thị số vote của từng lựa chọn.
- Hiển thị phần trăm.
- Đánh dấu lựa chọn của người dùng.

Backend phải thực hiện kiểm tra quyền xem kết quả.

Không chỉ ẩn kết quả bằng CSS hoặc JavaScript.

### 8.4. Thay đổi Vote

Người dùng được thay đổi lựa chọn khi Poll còn mở.

Khi thay đổi:

- Cập nhật lựa chọn hiện tại.
- Không tăng tổng số người tham gia thành hai.
- Không tạo thêm một vote độc lập làm sai thống kê.
- Phải đảm bảo dữ liệu chính xác khi nhiều request xảy ra đồng thời.

Sử dụng transaction MySQL khi cần thiết.

### 8.5. Poll đã đóng

Khi Poll đã đóng:

- Không cho phép Vote mới.
- Không cho phép thay đổi Vote.
- Vẫn cho phép xem kết quả nếu người dùng đã bình chọn.
- Người chưa bình chọn không được xem kết quả nếu quy tắc hiện tại vẫn áp dụng.

Thời gian đóng Poll phải được kiểm tra ở backend, không chỉ dựa trên frontend.

---

# PHẦN IV – TẠO POLL

## 9. Hoàn thiện chức năng Create Poll

Khi người dùng tạo Poll:

- Phải đăng nhập.
- Phải kiểm tra tài khoản hợp lệ.
- Phải kiểm tra số dư VT.
- Phải kiểm tra dữ liệu đầu vào.
- Phải lưu Poll vào MySQL.

### Quy tắc VT đã thống nhất

Chi phí tạo Poll:

`1 VT / Poll`

Người dùng mới bắt đầu với:

`0 VT`

Không có welcome bonus.

Khi tạo Poll:

1. Kiểm tra số dư VT.
2. Kiểm tra dữ liệu Poll.
3. Trừ 1 VT.
4. Tạo Poll.
5. Ghi lịch sử giao dịch VT.
6. Đảm bảo toàn bộ thao tác được thực hiện an toàn.

Các thao tác trừ VT, ghi ledger và tạo Poll phải nằm trong transaction phù hợp để tránh:

- Trừ VT nhưng không tạo Poll.
- Tạo Poll nhưng không trừ VT.
- Trừ VT hai lần khi request bị gửi lại.

Nếu người dùng không đủ VT, trả thông báo rõ ràng.

Không được tin tưởng số dư VT do frontend gửi lên.

Số dư phải được kiểm tra từ database.

---

# PHẦN V – KẾT NỐI BACKEND VÀ DATABASE

## 10. Kiến trúc kết nối

Kiến trúc mục tiêu:

```text
Vercel – Next.js Frontend
          |
          v
Next.js API / API Client
          |
          v
Node.js Express Backend
          |
          v
MySQL Database
```

Không kết nối MySQL trực tiếp từ trình duyệt.

Không để thông tin database xuất hiện trong frontend.

Frontend chỉ giao tiếp với backend thông qua API được xác thực.

### 10.1. API Client

Kiểm tra và chuẩn hóa API client hiện tại.

Yêu cầu:

- Base URL lấy từ environment.
- Có timeout hợp lý.
- Xử lý HTTP status.
- Xử lý lỗi JSON.
- Không log Access Token.
- Không lặp lại code gọi API ở nhiều component.
- Có cơ chế quản lý phiên đăng nhập nhất quán.

Không tạo nhiều file API client trùng chức năng.

### 10.2. Xác thực người dùng

Votely đang sử dụng Pi Sign-In.

Phải kiểm tra cơ chế đăng nhập hiện tại và cách frontend gửi thông tin xác thực cho backend.

Không tin tưởng UID hoặc username do frontend tự gửi mà không xác minh.

Backend phải xác minh danh tính người dùng theo cơ chế đang triển khai.

Nếu phiên đăng nhập hết hạn:

- Trả lỗi xác thực rõ ràng.
- Frontend xử lý trạng thái hết phiên.
- Không để trang chủ bị lỗi toàn bộ.

Không thay đổi cơ chế Pi Sign-In trong nhiệm vụ này nếu không thực sự cần thiết.

### 10.3. CORS

Kiểm tra CORS hiện tại.

Chỉ cho phép các origin cần thiết.

Các domain hợp lệ phải được xác định từ cấu hình thực tế của Votely.

Không sử dụng:

```js
origin: "*"
```

cho API có xác thực hoặc dữ liệu tài khoản.

Không mở rộng CORS cho toàn bộ domain tùy tiện.

---

# PHẦN VI – API CẦN KIỂM TRA VÀ HOÀN THIỆN

## 11. Nhóm API Poll

Xác định các API hiện có và chuẩn hóa nếu cần:

| Chức năng | HTTP Method | Mục đích |
|---|---|---|
| Poll feed | GET | Lấy danh sách Poll |
| Poll detail | GET | Lấy chi tiết Poll |
| Create Poll | POST | Tạo Poll |
| Update Poll | PATCH/PUT | Cập nhật Poll nếu được phép |
| Delete Poll | DELETE | Xóa hoặc ẩn Poll nếu nghiệp vụ cho phép |
| Vote | POST | Tạo hoặc cập nhật Vote |
| Vote results | GET | Lấy kết quả sau khi xác minh quyền |
| My Polls | GET | Lấy Poll của người dùng |

Đây là bảng chức năng mục tiêu, không bắt buộc phải tạo đúng các URL này.

Phải kiểm tra API hiện tại trước khi quyết định endpoint.

## 12. Nhóm API người dùng

Kiểm tra:

- Lấy profile.
- Lấy avatar.
- Lấy username.
- Lấy danh sách Poll đã tạo.
- Lấy lịch sử Vote.
- Lấy số dư VT.
- Lấy thông báo.

Không tạo API mới nếu đã có API tương ứng.

## 13. Chuẩn hóa response

Ưu tiên response thống nhất:

```json
{
  "success": true,
  "data": {},
  "message": "Success"
}
```

Khi lỗi:

```json
{
  "success": false,
  "error": "ERROR_CODE",
  "message": "Human readable error message"
}
```

Không được làm hỏng response contract mà frontend hiện tại đang sử dụng.

Nếu cần thay đổi contract, phải cập nhật đồng bộ frontend và backend.

---

# PHẦN VII – GIAO DIỆN VÀ TRẢI NGHIỆM

## 14. Các trạng thái bắt buộc

Mọi component tải dữ liệu từ API phải có:

### Loading

- Hiển thị skeleton hoặc loading indicator.
- Không để giao diện trống trong thời gian tải.

### Empty

Ví dụ:

- Chưa có Poll nào.
- Chưa có thông báo.
- Người dùng chưa tạo Poll.
- Chưa có kết quả bình chọn.

### Error

- Hiển thị lỗi dễ hiểu.
- Có nút thử lại khi phù hợp.
- Không để lỗi API làm sập toàn bộ trang chủ.

### Success

- Cập nhật giao diện sau khi tạo Poll hoặc Vote.
- Không bắt người dùng tải lại toàn bộ trang.
- Giữ trải nghiệm mượt mà.

## 15. Responsive

Kiểm tra các kích thước:

- Desktop.
- Tablet.
- Mobile.
- Pi Browser trên Android.
- Pi Browser trên iOS nếu có thể kiểm thử.

Không để:

- Sidebar che nội dung.
- Poll Card tràn màn hình.
- Header bị vỡ.
- Nút Vote quá nhỏ.
- Nội dung bị cắt.
- Modal vượt khỏi viewport.

Giữ nguyên phong cách thiết kế hiện tại của Votely.

---

# PHẦN VIII – BẢO MẬT VÀ TÍNH TOÀN VẸN DỮ LIỆU

## 16. Nguyên tắc bắt buộc

1. Không kết nối database trực tiếp từ frontend.
2. Không đưa DB credentials vào GitHub.
3. Không tin tưởng UID do frontend gửi lên.
4. Không tin tưởng số dư VT từ frontend.
5. Không cho phép Vote nhiều lần trái quy tắc.
6. Không cho phép Vote khi Poll đã đóng.
7. Không để người chưa bình chọn lấy kết quả Poll qua API.
8. Không cho phép sửa Poll của người khác.
9. Không cho phép trừ VT âm.
10. Không tạo giao dịch VT trùng khi request được gửi lại.
11. Kiểm tra và validate mọi dữ liệu đầu vào.
12. Sử dụng parameterized queries để tránh SQL Injection.
13. Dùng transaction MySQL cho các thao tác liên quan đến nhiều bảng.
14. Kiểm tra quyền truy cập ở backend.
15. Không hiển thị lỗi SQL hoặc thông tin nội bộ cho người dùng.

Đặc biệt, phải đảm bảo dữ liệu Vote không bị sai khi nhiều người bình chọn cùng lúc.

---

# PHẦN IX – KIỂM THỬ

## 17. Kiểm thử frontend

Kiểm tra:

- Trang chủ tải dữ liệu thật.
- Các Poll hiển thị đúng.
- Search hoạt động.
- Bộ lọc hoạt động.
- Pagination hoạt động.
- Tạo Poll hoạt động.
- Vote hoạt động.
- Đổi Vote hoạt động.
- Hiển thị kết quả đúng quyền.
- Responsive hoạt động.
- Các liên kết không bị 404.

## 18. Kiểm thử backend

Kiểm tra:

- API trả đúng dữ liệu.
- API xác thực đúng người dùng.
- API từ chối UID không hợp lệ.
- API từ chối Vote khi Poll đóng.
- API từ chối xem kết quả khi chưa Vote.
- API xử lý request trùng.
- API xử lý dữ liệu đầu vào sai.
- API không làm sai số dư VT.
- API xử lý lỗi database an toàn.

## 19. Kiểm thử database

Kiểm tra:

- Tạo Poll ghi đúng dữ liệu.
- Vote được lưu chính xác.
- Đổi Vote không làm tăng sai tổng số người tham gia.
- Kết quả được tính đúng.
- Trừ VT chính xác.
- Ledger được ghi chính xác.
- Không có dữ liệu trùng.
- Không có số dư âm.

---

# PHẦN X – QUY TRÌNH TRIỂN KHAI

## 20. Giai đoạn 1 – Audit

Đọc toàn bộ source frontend và backend.

Kiểm tra database schema nếu có quyền truy cập.

Lập danh sách:

- Những chức năng đã hoàn thành.
- Những chức năng còn thiếu.
- API đang hoạt động.
- API bị lỗi.
- Bảng database hiện có.
- Các quan hệ dữ liệu.
- Các lỗi cần xử lý.

**Chưa sửa code ở giai đoạn này.**

Gửi báo cáo cho người dùng trước khi triển khai.

## 21. Giai đoạn 2 – Hoàn thiện backend

Ưu tiên:

1. Kết nối database ổn định.
2. API lấy danh sách Poll.
3. API lấy Poll detail.
4. API tạo Poll.
5. API Vote.
6. API lấy kết quả.
7. API lấy profile.
8. API lấy VT balance.
9. API My Polls.
10. Các API hỗ trợ trang chủ.

Không tạo trùng API.

## 22. Giai đoạn 3 – Hoàn thiện frontend

Kết nối các component hiện tại với API.

Thực hiện:

- Trang chủ dữ liệu thật.
- Poll Card dữ liệu thật.
- Search.
- Filters.
- Pagination.
- Vote.
- Poll Results.
- Create Poll.
- Profile.
- My Polls.

## 23. Giai đoạn 4 – Kiểm thử

Chạy:

```bash
npm install
npm run build
```

Backend:

```bash
node --check server.js
```

Kiểm tra các API và database.

Không tự động triển khai production.

Không tự động push GitHub.

## 24. Giai đoạn 5 – Báo cáo

Sau khi hoàn thành, báo cáo:

- Các file đã sửa.
- Các component đã bổ sung.
- Các API đã tạo hoặc sửa.
- Các bảng database đã sử dụng.
- Các migration nếu có.
- Kết quả build.
- Kết quả kiểm thử.
- Các lỗi còn tồn tại.
- Hướng dẫn deploy Vercel.
- Hướng dẫn cập nhật backend DirectAdmin.
- Hướng dẫn rollback.

---

# PHẦN XI – PHẠM VI LOẠI TRỪ

## 25. Không thực hiện trong nhiệm vụ này

Tạm thời không xử lý:

- Pi Payments.
- Mua VT bằng Pi.
- Pi App Wallet.
- Approve payment.
- Complete payment.
- Pi Blockchain transaction.
- Pi Developer Ad Network.
- Quảng cáo trả thưởng.
- Tích hợp dịch vụ thanh toán bên thứ ba.

Không được sửa các API thanh toán hiện tại chỉ để hoàn thiện trang chủ.

Không được thay đổi Pi Server API Key hoặc các biến môi trường thanh toán.

---

# PHẦN XII – BẮT ĐẦU CÔNG VIỆC

Hãy bắt đầu bằng việc đọc toàn bộ mã nguồn Votely trong workspace VS Code.

Không sửa code ngay.

Thực hiện Giai đoạn 1 – Audit và gửi báo cáo theo cấu trúc:

1. Tổng quan kiến trúc hiện tại.
2. Danh sách chức năng trang chủ.
3. Những chức năng đã hoạt động.
4. Những chức năng chưa hoạt động.
5. Những API hiện có.
6. Cấu trúc database thực tế.
7. Những vấn đề bảo mật.
8. Những vấn đề về dữ liệu.
9. Danh sách file cần sửa.
10. Lộ trình triển khai theo từng bước.

Sau khi người dùng xem và thống nhất báo cáo, mới bắt đầu sửa code.

**Mục tiêu cuối cùng: Trang chủ Votely phải hoạt động như một ứng dụng thực tế, sử dụng dữ liệu MySQL thật, backend Node.js thật và các chức năng bình chọn phải được xác minh, xử lý hoàn toàn ở phía server.**