# ENDGYM Management System — Backend REST API (3-Layer Architecture)

Backend hoàn chỉnh phục vụ đồ án **Quản lý Phòng Tập Gym (ENDGYM)**, xây dựng bằng **Node.js + Express 5 + Microsoft SQL Server**, tách biệt hoàn toàn theo mô hình **3-Layer Architecture** và hỗ trợ **Reverse Tunnel (Cloudflare Tunnel)** để giảng viên kiểm thử từ xa qua Postman / trình duyệt.

---

## 1. Kiến trúc 3-Layer (N-Layer Architecture)

Mỗi request HTTP đi qua 4 lớp phân tách trách nhiệm rõ ràng:

```text
HTTP Request
   │
   ▼
[Layer 1A] routes/*.routes.js        ── Khai báo URL, gắn Middleware JWT (authenticateToken) & RBAC (requireRole)
   │
   ▼
[Layer 1B] controllers/*.controller  ── Đọc req.params/query/body, gọi Service, trả JSON chuẩn { success, message, data }
   │
   ▼
[Layer 2]  services/*.service.js     ── Luật nghiệp vụ, kiểm tra dữ liệu, băm bcrypt/JWT, Transaction & Smart Delete
   │
   ▼
[Layer 3]  repositories/*.repository ── Truy vấn T-SQL thuần (Parameterized Queries + UPDLOCK/HOLDLOCK) tới SQL Server
```

### Quy tắc Smart Delete (Bảo vệ toàn vẹn khóa ngoại)
- **Chưa phát sinh dữ liệu con** (tài khoản mới, gói tập chưa ai mua, hợp đồng chưa check-in, khung giờ PT trống): **Xóa cứng (`DELETE FROM ...`)** khỏi CSDL (`delete_mode: "hard"`).
- **Đã phát sinh giao dịch lịch sử** (khóa ngoại đang tham chiếu): **Tự động xóa mềm** (`is_active = 0` hoặc `status = 'cancelled'`, `delete_mode: "soft"`) để không gây lỗi `500 FK Constraint`.

---

## 2. Danh sách Module & CRUD Endpoints

- **System & Docs**:
  - `GET /api/health` — Kiểm tra trạng thái máy chủ & kết nối SQL Server
  - `GET /api` — Chỉ mục danh sách endpoint JSON
  - `GET /api/docs.json` — Đặc tả **OpenAPI 3.0.3**
  - `GET /api-docs` (hoặc `/`) — Trang test API trực quan trên trình duyệt
- **1.0 Auth & Hồ sơ** (`/api/auth`): `POST /register`, `POST /login`, `GET /profile`, `PUT /profile`
- **1.0 Users CRUD** (`/api/users` - Admin): `GET /`, `GET /:id`, `POST /`, `PUT /:id`, `PATCH /:id/toggle-status`, `DELETE /:id`
- **2.0 Plans CRUD** (`/api/plans`): `GET /`, `GET /:id`, `POST /`, `PUT /:id`, `PATCH /:id/toggle-status`, `DELETE /:id`
- **2.0 Memberships CRUD** (`/api/memberships`): `GET /my`, `GET /`, `GET /:id`, `POST /register`, `POST /`, `PUT /:id`, `PATCH /:id/cancel`, `DELETE /:id`
- **3.0 Check-ins CRUD** (`/api/checkins`): `GET /my`, `GET /`, `GET /history`, `GET /:id`, `POST /`, `PUT /:id`, `DELETE /:id`
- **4.0 Trainer Slots CRUD** (`/api/trainer-slots`): `GET /`, `GET /:id`, `POST /`, `PUT /:id`, `DELETE /:id`
- **4.0 Training Bookings CRUD** (`/api/bookings`): `GET /my`, `GET /`, `GET /:id`, `POST /`, `PUT /:id`, `PATCH /:id/complete`, `PATCH /:id/cancel`, `DELETE /:id`
- **5.0 Reports (Admin)** (`/api/reports`): `GET /overview`, `GET /expiring-soon`, `GET /revenue`, `GET /checkins-stats`

---

## 3. Hướng dẫn cài đặt & khởi chạy Local

1. Tạo CSDL trên SQL Server bằng file [setup_all.sql](database/setup_all.sql) (hoặc chạy lần lượt `01_schema.sql` rồi `02_seed_data.sql`).
2. Sao chép `.env.example` thành `.env` và điền thông tin SQL Server + `JWT_SECRET`:
   ```env
   PORT=3000
   DB_SERVER=localhost
   DB_PORT=1433
   DB_NAME=GymManagementDB
   DB_USER=your_db_username
   DB_PASSWORD=your_db_password
   JWT_SECRET=your_secret_at_least_32_characters
   JWT_EXPIRES_IN=7d
   ```
3. Cài thư viện và chạy:
   ```bash
   npm install
   npm start
   ```
4. Chạy bộ kiểm thử tự động toàn bộ CRUD + Phân quyền + Concurrency:
   ```bash
   npm run verify
   ```

---

## 4. Hướng dẫn mở Reverse Tunnel để giảng viên chấm bài từ xa

Hệ thống sử dụng **Cloudflare Tunnel (`cloudflared`)** — không yêu cầu mở port Router, không hiện màn hình chặn cảnh báo HTML khi giảng viên test bằng Postman/curl, và đã bật `app.set('trust proxy', 1)` trong `server.js`:

```bash
npm run tunnel
```

Hoặc chạy thủ công 2 cửa sổ terminal:
```bash
# Terminal 1
npm start

# Terminal 2
cloudflared tunnel --url http://localhost:3000
```

Sau khi lệnh in ra đường link công khai dạng `https://<random-name>.trycloudflare.com`:
- **Đợi khoảng 10–15 giây** để bản ghi DNS mới kịp đồng bộ toàn cầu trước khi bấm mở lần đầu (tránh trình duyệt/router lưu cache lỗi `NXDOMAIN` tạm thời).
- Gửi link `https://<random-name>.trycloudflare.com/api-docs` hoặc `https://<random-name>.trycloudflare.com/api/health` cho giảng viên.
- Trong Postman, import file `postman_collection.json` và thay biến `baseUrl` thành đường link Cloudflare Tunnel ở trên.

---

## 5. Tài khoản dữ liệu mẫu (`02_seed_data.sql`)

| Vai trò | Email |
|---|---|
| Quản trị viên (Admin) | `admin@gym.com` |
| Huấn luyện viên (Trainer) | `trainer.the@gym.com`, `trainer.luyen@gym.com` |
| Hội viên (Member) | `thaianh@gmail.com`, `hoang.pm@gmail.com` |

*(Xem giá trị mật khẩu khởi tạo mẫu được chú thích trong file `database/02_seed_data.sql`.)*
