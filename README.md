# VOTELY – CODEX TASK: AUDIT & FIX PI NETWORK PAYMENTS

## 1. Vai trò và mục tiêu

Bạn là Senior Full-Stack Engineer, chuyên về Next.js, Node.js, Pi Network SDK và Pi Platform API.

Nhiệm vụ của bạn là kiểm tra toàn bộ mã nguồn Votely, tìm nguyên nhân và khắc phục triệt để lỗi thanh toán Pi Network.

Bạn được phép sử dụng Pi MCP đã được kết nối trong VS Code để:
- Tra cứu tài liệu Pi Network chính thức.
- Kiểm tra cách tích hợp Pi SDK.
- Kiểm tra quy trình Pi Sign-In và Pi Payments.
- Đối chiếu API, request, response và các trạng thái giao dịch.
- Xác minh cách triển khai phù hợp với Next.js.

**Không được đoán nguyên nhân hoặc sửa mã nguồn theo cảm tính.** Mọi thay đổi phải dựa trên việc kiểm tra mã nguồn thực tế và đối chiếu với tài liệu Pi Network.

Mục tiêu cuối cùng là giúp Votely thực hiện thành công thanh toán Pi Mainnet.

---

## 2. Thông tin dự án

### Frontend
- Framework: Next.js App Router.
- Next.js hiện tại: 15.5.12.
- React và TypeScript.
- Frontend triển khai trên Vercel.
- Website: https://votely-five.vercel.app/
- GitHub repository: chototpi/votely.
- Branch chính: main.

### Backend
- Node.js + Express.
- Hosting: DirectAdmin.
- Backend hiện tại:
  `https://chototpi.site/register-backend/`
- Database: MySQL.
- Database hiện tại: `h6c7d2f7b2_account`.

Backend đang phục vụ nhiều chức năng của Votely. Không được thay thế toàn bộ backend hoặc tạo một server mới thay thế server hiện tại.

### Các biến môi trường quan trọng

Backend DirectAdmin:

- `VOTELY_API_KEY`: Pi Server API Key.
- `VOTELY_SERVICE_SECRET`: khóa xác thực HMAC giữa frontend và backend.

Frontend Vercel:

- `VOTELY_SERVICE_SECRET`: sử dụng để ký request theo kiến trúc hiện tại.
- `VOTELY_BACKEND_URL`: địa chỉ backend nếu dự án đang sử dụng biến này.

Không được yêu cầu người dùng gửi giá trị secret hoặc API Key.

Không đưa `VOTELY_API_KEY` vào frontend, GitHub hoặc bất kỳ biến `NEXT_PUBLIC_*` nào.

Lưu ý: Tên biến môi trường phải được xác minh trong mã nguồn hiện tại. Không tự ý đổi tên hoặc tạo biến trùng lặp.

---

## 3. Bối cảnh lỗi thanh toán

Votely đã tích hợp Pi SDK và sử dụng Pi Mainnet.

Khi người dùng thực hiện thanh toán, Pi Browser từng hiển thị thông báo:

`App Wallet Misconfigured – The developer of this app has not set up the app wallet.`

Đồng thời, frontend nhận lỗi HTTP 404.

Thông tin request đã ghi nhận:

```text
Base URL:
https://socialchain.app

Method:
POST

URL:
/v2/payments/user_to_app

Authorization:
Bearer [ACCESS_TOKEN]
```

Đây là request được phát sinh bên trong Pi SDK, không phải API approve hoặc complete do backend Votely tự tạo.

Một ứng dụng khác của người dùng là Chợ Tốt Pi cũng từng sử dụng endpoint trên và có thể thực hiện thanh toán.

Tuy nhiên, không được mặc định rằng endpoint, cấu hình hoặc hành vi SDK trước đây vẫn đúng với phiên bản hiện tại.

### Yêu cầu điều tra

Phải xác định rõ:

1. Request `user_to_app` được tạo ở bước nào?
2. Pi SDK được tải từ nguồn nào?
3. Phiên bản SDK đang sử dụng là phiên bản nào?
4. SDK có được khởi tạo đúng thời điểm không?
5. `Pi.init()` có bị gọi nhiều lần không?
6. Có nhiều phiên bản Pi SDK cùng được tải không?
7. Pi.authenticate có trả về Access Token hợp lệ không?
8. Pi.createPayment có được gọi đúng theo tài liệu hiện hành không?
9. Có lỗi liên quan đến Pi Browser, Mainnet, ứng dụng hoặc cấu hình Pi Developer Portal không?
10. HTTP 404 xuất phát từ SDK, Pi payment service hay một thành phần trung gian?
11. Thông báo App Wallet Misconfigured là nguyên nhân thực sự hay chỉ là thông báo đi kèm một lỗi khác?

Không được kết luận lỗi do App Wallet chỉ dựa trên nội dung popup.

Phải thu thập bằng chứng từ request, response, console và tài liệu Pi MCP.

---

## 4. Yêu cầu sử dụng Pi MCP

Trước khi sửa code, hãy kiểm tra các công cụ Pi MCP đang được kết nối.

Đọc mô tả và schema của từng công cụ liên quan.

Ưu tiên sử dụng Pi MCP để tra cứu:

- Pi SDK initialization.
- Pi.authenticate().
- Pi.createPayment().
- Pi payment callbacks.
- Server approval.
- Server completion.
- Payment DTO.
- Pi Platform API.
- Payment status.
- Pi Browser compatibility.
- Mainnet configuration.
- Incomplete payment recovery.

Đối chiếu các ví dụ trong tài liệu với mã nguồn Votely.

### Nguyên tắc

- Ưu tiên tài liệu chính thức của Pi Core Team.
- Không sử dụng ví dụ Testnet làm cấu hình Mainnet.
- Không tự tạo endpoint hoặc tham số API.
- Không giả định thư viện bên thứ ba là thư viện chính thức của Pi.
- Nếu tài liệu Pi MCP không xác nhận một thông tin, phải ghi rõ chưa xác minh.
- Không sử dụng Pi SDK Lite thay thế Pi SDK chính thức.

Nếu sử dụng thư viện React hoặc Next.js của bên thứ ba, phải kiểm tra mã nguồn, phiên bản tương thích và cách triển khai thực tế trước khi đưa vào dự án.

---

## 5. Kiểm tra kiến trúc frontend Next.js

Kiểm tra các file liên quan, bao gồm nhưng không giới hạn:

- `package.json`
- `src/app/layout.tsx`
- `src/app/page.tsx`
- `src/lib/pi-sdk.ts`
- Các component xác thực Pi.
- Các hook Pi.
- Các API route liên quan đến thanh toán.
- Trang `/pi-payment-test`.
- Trang mua VT.
- Các file cấu hình môi trường.

Tìm tất cả vị trí có sử dụng:

```js
Pi.init()
Pi.authenticate()
Pi.createPayment()
Pi.getCurrentPayment()
```

Kiểm tra các vấn đề:

- SDK tải nhiều lần.
- Khởi tạo SDK trước khi script sẵn sàng.
- Khởi tạo SDK nhiều lần do React Strict Mode.
- Gọi API trước khi xác thực hoàn tất.
- Sử dụng Access Token cũ.
- Sử dụng nhầm UID.
- Gọi đồng thời nhiều luồng thanh toán.
- Callback bị khai báo hoặc thực thi sai.
- Payment ID không được lưu giữ nhất quán.
- Lỗi hydration hoặc Server Component/Client Component.
- API route xử lý sai HTTP method hoặc body.

Không được chuyển logic cần chạy trên browser sang Server Component.

Không được để Pi SDK chạy trên server.

Pi SDK phải được khởi tạo trong môi trường browser theo đúng tài liệu chính thức.

---

## 6. Kiểm tra backend

Kiểm tra `server.js` hiện tại và các API Votely liên quan.

Đặc biệt kiểm tra:

```text
/register-backend/api/votely/vt/purchase/approve
/register-backend/api/votely/vt/purchase/complete

/register-backend/api/votely/pi-test/approve
/register-backend/api/votely/pi-test/complete
```

Các endpoint trên là những đường dẫn đã được sử dụng hoặc đề xuất trong quá trình phát triển. Phải xác minh chúng có thực sự tồn tại trong mã nguồn hiện tại trước khi gọi.

Kiểm tra các hàm:

```js
verifyVotelyServiceRequest()
verifyVotelyPiAccessToken()
getActiveVotelyUser()
votelyPiRequest()
sendVotelyApiError()
```

Xác minh:

1. HMAC có được kiểm tra đúng không?
2. UID có được xác minh với Pi không?
3. Access Token có được gửi đến đúng API `/v2/me` không?
4. Server API Key có được sử dụng đúng định dạng `Key ...` không?
5. Backend có gọi đúng endpoint Pi Platform không?
6. Có xác minh paymentId trước approve không?
7. Có xác minh txid trước complete không?
8. Có đọc lại trạng thái giao dịch sau complete không?
9. Có xử lý giao dịch đã approve hoặc complete trước đó không?
10. Có xử lý timeout và retry an toàn không?
11. Có nguy cơ complete trùng hoặc cộng VT trùng không?

Không được tin tưởng các giá trị amount, UID, paymentId, txid hoặc metadata chỉ vì frontend gửi lên.

Phải xác minh thông tin quan trọng từ Pi Platform API.

---

## 7. Luồng thanh toán chuẩn cần đạt được

Đối chiếu với tài liệu Pi Core Team hiện hành.

Luồng mục tiêu:

```text
Người dùng mở Votely bằng Pi Browser
                |
                v
         Pi SDK được tải
                |
                v
         Pi.init(version 2.0)
                |
                v
        Pi.authenticate()
                |
                v
       Nhận thông tin người dùng
                |
                v
        Pi.createPayment()
                |
                v
     onReadyForServerApproval
                |
                v
       Next.js API Proxy
                |
                v
         Backend Votely
                |
                v
       Xác minh Access Token
                |
                v
       GET Pi Payment Details
                |
                v
          Pi Approve
                |
                v
      Người dùng xác nhận giao dịch
                |
                v
     onReadyForServerCompletion
                |
                v
       Next.js API Proxy
                |
                v
         Backend Votely
                |
                v
       Kiểm tra paymentId/txid
                |
                v
          Pi Complete
                |
                v
       GET Payment kiểm tra lại
                |
                v
        Xác nhận hoàn tất
```

Đây là sơ đồ mục tiêu, không phải chỉ dẫn để tự tạo API. Phải điều chỉnh theo tài liệu Pi MCP và API thực tế.

### Yêu cầu quan trọng

- Chỉ complete khi đã approve hợp lệ.
- Chỉ xác nhận thanh toán thành công khi Pi xác nhận trạng thái cuối cùng.
- Xử lý idempotency.
- Xử lý incomplete payment.
- Không cấp VT khi giao dịch chưa được xác minh.
- Không cộng VT nhiều lần khi callback được gọi lại.
- Không coi callback frontend là bằng chứng thanh toán cuối cùng.

---

## 8. Trang thanh toán thử nghiệm 0.1 Pi

Votely có trang thử nghiệm riêng:

```text
/pi-payment-test
```

Mục tiêu của trang này là kiểm tra thanh toán Pi Mainnet thật với số tiền:

```text
0.1 Pi
```

Metadata mục tiêu:

```json
{
  "app": "votely",
  "purpose": "pi_payment_test",
  "buyerUid": "USER_UID"
}
```

Các giá trị metadata phải được tạo từ thông tin thực tế của người dùng đã xác thực.

### Quy tắc bắt buộc

Đây là giao dịch thử nghiệm độc lập.

- Không cộng VT.
- Không cập nhật số dư người dùng.
- Không ghi vào VT Ledger.
- Không thay đổi dữ liệu mua VT.
- Không ảnh hưởng đến giao dịch mua VT hiện tại.
- Không được sử dụng giao dịch thử nghiệm để cấp quyền lợi hoặc sản phẩm.

Sau khi thanh toán, giao diện phải hiển thị:

- Payment ID.
- Transaction ID.
- Số Pi thanh toán.
- Trạng thái approve.
- Trạng thái complete.
- Kết quả xác minh cuối cùng từ backend.
- Thông báo lỗi cụ thể nếu thất bại.

Không hiển thị Access Token, Server API Key hoặc secret.

---

## 9. Các yêu cầu bảo mật

Đây là ứng dụng xử lý giao dịch Pi thật.

Không được:

1. Đưa Pi Server API Key vào frontend.
2. Đưa secret vào GitHub.
3. Ghi Access Token hoặc secret vào console.
4. Tin tưởng amount do frontend gửi lên.
5. Tin tưởng UID do frontend tự khai báo.
6. Cấp VT dựa trên callback frontend.
7. Cho phép người dùng gọi complete giao dịch của người khác.
8. Bỏ qua xác minh transaction.
9. Tắt HMAC để tiện thử nghiệm.
10. Mở CORS cho tất cả origin.
11. Tạo endpoint thanh toán không có xác thực.
12. Xóa hoặc bỏ qua các kiểm tra bảo mật đang có mà không có lý do rõ ràng.

Không được sửa `.env` production hoặc thay đổi secret.

Không được tự động thực hiện thanh toán Mainnet trong quá trình kiểm thử.

---

## 10. Phạm vi không được thay đổi

Votely đang có nhiều chức năng khác nhau.

Trong nhiệm vụ này, không tự ý thay đổi:

- Hệ thống đăng nhập Pi.
- Cơ chế Pi OAuth.
- Hệ thống VT.
- Cơ chế thưởng quảng cáo.
- Hệ thống tạo Poll.
- Hệ thống bình chọn.
- Cơ chế gia hạn Poll.
- Database schema.
- Các API không liên quan đến thanh toán.
- Hệ thống mua VT hiện tại, trừ khi đã xác định được lỗi và có phương án sửa được phê duyệt.

Ưu tiên sửa trang `/pi-payment-test` trước.

Sau khi kiểm tra thanh toán thử nghiệm thành công mới đề xuất áp dụng thay đổi cho luồng mua VT.

---

## 11. Quy trình làm việc bắt buộc

Không sửa code ngay khi bắt đầu.

### Giai đoạn 1 – Audit

Đọc mã nguồn frontend và backend.

Lập danh sách:

- Các file liên quan.
- Các API liên quan.
- Các hàm khởi tạo Pi SDK.
- Các hàm xác thực.
- Các callback thanh toán.
- Các điểm gọi Pi Platform API.
- Các biến môi trường.
- Các lỗi phát hiện được.

Đối chiếu với tài liệu Pi MCP.

### Giai đoạn 2 – Xác định nguyên nhân

Tạo báo cáo:

| Vấn đề | Bằng chứng | Nguyên nhân | Mức độ |
|---|---|---|---|
| SDK initialization | File và dòng code | Kết luận | Cao/Vừa/Thấp |
| Payment request 404 | Request/response | Kết luận | Cao/Vừa/Thấp |
| Approve | Backend/API | Kết luận | Cao/Vừa/Thấp |
| Complete | Backend/API | Kết luận | Cao/Vừa/Thấp |

Phân biệt rõ:

- Lỗi đã xác nhận.
- Lỗi có khả năng xảy ra.
- Vấn đề chưa đủ dữ liệu để kết luận.

### Giai đoạn 3 – Đề xuất phương án

Trước khi sửa code, trình bày:

1. Nguyên nhân gốc.
2. File cần sửa.
3. Logic hiện tại.
4. Logic đề xuất.
5. Rủi ro có thể phát sinh.
6. Cách kiểm thử.
7. Cách rollback.

Nếu chưa xác định được nguyên nhân thì không tự ý thay đổi kiến trúc.

### Giai đoạn 4 – Triển khai

Sau khi xác định được lỗi:

- Sửa từng phần nhỏ.
- Giữ nguyên cấu trúc dự án.
- Không viết lại toàn bộ file nếu không cần thiết.
- Không xóa chức năng cũ.
- Không thay đổi API contract không cần thiết.
- Không thêm dependency nếu không thực sự cần.
- Không nâng cấp Next.js hoặc React chỉ để giải quyết lỗi thanh toán.
- Giữ nguyên cơ chế HMAC.
- Giữ Pi API Key ở DirectAdmin.

Mỗi thay đổi phải giải thích được mục đích.

### Giai đoạn 5 – Kiểm thử

Thực hiện:

```bash
npm install
npm run build
```

Đối với backend:

```bash
node --check server.js
```

Kiểm tra thêm:

- SDK initialization.
- Authentication.
- Tạo payment.
- Approve.
- Completion.
- Incomplete payment.
- Retry.
- Callback được gọi nhiều lần.
- Giao dịch đã hoàn tất.
- Giao dịch không hợp lệ.
- Người dùng khác UID.
- Amount không đúng.
- Metadata không đúng.

Không sử dụng tiền Mainnet thật để tự động kiểm thử.

Chỉ thực hiện giao dịch 0.1 Pi khi người dùng chủ động xác nhận và thực hiện trên Pi Browser.

### Giai đoạn 6 – Báo cáo

Sau khi hoàn thành, báo cáo:

- Nguyên nhân gốc đã xác định.
- Những file đã sửa.
- Những API đã sửa.
- Những logic đã thay đổi.
- Kết quả build.
- Kết quả kiểm thử.
- Những vấn đề chưa giải quyết.
- Hướng dẫn deploy.
- Hướng dẫn rollback.

Không được tuyên bố đã sửa thành công nếu chỉ kiểm tra cú pháp mà chưa kiểm tra được luồng thực tế.

---

## 12. Quy tắc làm việc với Codex

- Trước khi sửa, phải đọc code hiện tại.
- Không giả định code giống các phiên bản trước.
- Không sử dụng nội dung README thay thế việc kiểm tra source code.
- Không tạo file trùng với các file hiện có.
- Không tự ý xóa code.
- Không thay đổi nhiều module cùng lúc.
- Không commit hoặc push GitHub nếu chưa được người dùng yêu cầu.
- Không deploy production nếu chưa được người dùng yêu cầu.
- Không thực hiện giao dịch Pi thật nếu chưa có sự đồng ý của người dùng.
- Khi thiếu thông tin quan trọng, hỏi người dùng thay vì đoán.
- Luôn ưu tiên an toàn giao dịch và tính toàn vẹn số dư VT.

---

## 13. Nhiệm vụ bắt đầu

Hãy bắt đầu bằng Giai đoạn 1 – Audit.

Đọc toàn bộ mã nguồn Votely trong workspace VS Code.

Sử dụng Pi MCP để đối chiếu tài liệu chính thức.

Chưa sửa bất kỳ file nào trong lượt đầu tiên.

Sau đó gửi báo cáo kiểm tra, tập trung trả lời câu hỏi:

**Tại sao Pi SDK của Votely lại gửi request đến `https://socialchain.app/v2/payments/user_to_app` và nhận HTTP 404 trong khi một ứng dụng Pi khác của cùng người dùng có thể thanh toán thành công?**

Hãy tìm nguyên nhân từ mã nguồn, cấu hình, phiên bản SDK và tài liệu Pi MCP.

Chỉ đề xuất sửa code sau khi đã có bằng chứng và xác định được nguyên nhân.