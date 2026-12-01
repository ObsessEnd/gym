-- ========================================================
-- HỌC PHẦN: PHÂN TÍCH THIẾT KẾ HỆ THỐNG THÔNG TIN
-- ĐỀ TÀI 20: WEBSITE QUẢN LÝ PHÒNG GYM
-- FILE: 02_seed_data.sql
-- MÔI TRƯỜNG: Microsoft SQL Server (SSMS 22)
-- ========================================================

SET ANSI_NULLS ON;
GO
SET QUOTED_IDENTIFIER ON;
GO

USE GymManagementDB;
GO

SET ANSI_NULLS ON;
GO
SET QUOTED_IDENTIFIER ON;
GO

-- Xóa dữ liệu cũ theo đúng thứ tự phụ thuộc khóa ngoại
DELETE FROM training_bookings;
DELETE FROM trainer_slots;
DELETE FROM checkins;
DELETE FROM memberships;
DELETE FROM membership_plans;
DELETE FROM users;

-- Chỉ reseed về 0 nếu bảng đã từng phát sinh identity (tránh lỗi id = 0 trên bảng mới tạo)
IF EXISTS (SELECT 1 FROM sys.identity_columns WHERE object_id = OBJECT_ID('users') AND last_value IS NOT NULL)
    DBCC CHECKIDENT ('users', RESEED, 0);
IF EXISTS (SELECT 1 FROM sys.identity_columns WHERE object_id = OBJECT_ID('membership_plans') AND last_value IS NOT NULL)
    DBCC CHECKIDENT ('membership_plans', RESEED, 0);
IF EXISTS (SELECT 1 FROM sys.identity_columns WHERE object_id = OBJECT_ID('memberships') AND last_value IS NOT NULL)
    DBCC CHECKIDENT ('memberships', RESEED, 0);
IF EXISTS (SELECT 1 FROM sys.identity_columns WHERE object_id = OBJECT_ID('checkins') AND last_value IS NOT NULL)
    DBCC CHECKIDENT ('checkins', RESEED, 0);
IF EXISTS (SELECT 1 FROM sys.identity_columns WHERE object_id = OBJECT_ID('trainer_slots') AND last_value IS NOT NULL)
    DBCC CHECKIDENT ('trainer_slots', RESEED, 0);
IF EXISTS (SELECT 1 FROM sys.identity_columns WHERE object_id = OBJECT_ID('training_bookings') AND last_value IS NOT NULL)
    DBCC CHECKIDENT ('training_bookings', RESEED, 0);
GO

-- --------------------------------------------------------
-- 1. NẠP USERS (8 tài khoản - Mật khẩu đều là: 123456)
-- Hash bcrypt 10 rounds: $2a$10$1pyJoPeuE9OOtWUy5VZSn.0MuERRvNHdxzvTWQoPb5Lk4cSOQch3G
-- --------------------------------------------------------
INSERT INTO users (full_name, email, phone, password_hash, role, is_active) VALUES
(N'Quản Trị Viên Hệ Thống', 'admin@gym.com', '0901000001', '$2a$10$1pyJoPeuE9OOtWUy5VZSn.0MuERRvNHdxzvTWQoPb5Lk4cSOQch3G', 'admin', 1),
(N'HLV Nguyễn Văn Thể', 'trainer.the@gym.com', '0901000002', '$2a$10$1pyJoPeuE9OOtWUy5VZSn.0MuERRvNHdxzvTWQoPb5Lk4cSOQch3G', 'trainer', 1),
(N'HLV Trần Thị Luyện', 'trainer.luyen@gym.com', '0901000003', '$2a$10$1pyJoPeuE9OOtWUy5VZSn.0MuERRvNHdxzvTWQoPb5Lk4cSOQch3G', 'trainer', 1),
(N'Hội viên Lê Thái Anh', 'thaianh@gmail.com', '0901000004', '$2a$10$1pyJoPeuE9OOtWUy5VZSn.0MuERRvNHdxzvTWQoPb5Lk4cSOQch3G', 'member', 1),
(N'Hội viên Phạm Minh Hoàng', 'hoang.pm@gmail.com', '0901000005', '$2a$10$1pyJoPeuE9OOtWUy5VZSn.0MuERRvNHdxzvTWQoPb5Lk4cSOQch3G', 'member', 1),
(N'Hội viên Vũ Hải Đăng', 'dang.vh@gmail.com', '0901000006', '$2a$10$1pyJoPeuE9OOtWUy5VZSn.0MuERRvNHdxzvTWQoPb5Lk4cSOQch3G', 'member', 1),
(N'Hội viên Hoàng Ngọc Mai', 'mai.hn@gmail.com', '0901000007', '$2a$10$1pyJoPeuE9OOtWUy5VZSn.0MuERRvNHdxzvTWQoPb5Lk4cSOQch3G', 'member', 1),
(N'Hội viên Đỗ Thanh Tùng', 'tung.dt@gmail.com', '0901000008', '$2a$10$1pyJoPeuE9OOtWUy5VZSn.0MuERRvNHdxzvTWQoPb5Lk4cSOQch3G', 'member', 1);
GO

-- --------------------------------------------------------
-- 2. NẠP MEMBERSHIP_PLANS (5 gói tập chính)
-- --------------------------------------------------------
INSERT INTO membership_plans (name, duration_days, price, description, is_active) VALUES
(N'Gói Trải Nghiệm 1 Tháng', 30, 450000.00, N'Tập luyện tự do toàn bộ máy tập trong 30 ngày', 1),
(N'Gói Tiêu Chuẩn 3 Tháng', 90, 1200000.00, N'Tiết kiệm 15%, tặng kèm 1 buổi tư vấn thể lực', 1),
(N'Gói Nâng Cao 6 Tháng', 180, 2100000.00, N'Sử dụng phòng tắm nước nóng, tủ locker riêng', 1),
(N'Gói VIP Toàn Niên 1 Năm', 365, 3800000.00, N'Đầy đủ tiện ích, tặng 3 buổi tập cùng Huấn luyện viên', 1),
(N'Gói Sinh Viên Siêu Rẻ', 30, 299000.00, N'Ưu đãi khung giờ 08:00 - 16:00 hằng ngày', 1);
GO

-- --------------------------------------------------------
-- 3. NẠP TRAINER_SLOTS (16 khung giờ của 2 Huấn luyện viên: hôm qua, ngày mai, ngày kia)
-- --------------------------------------------------------
DECLARE @TodayStart DATETIME2 = CAST(CAST(SYSDATETIME() AS DATE) AS DATETIME2);

-- HLV 1: id=2 (Nguyễn Văn Thể)
INSERT INTO trainer_slots (trainer_id, starts_at, ends_at, is_available) VALUES
(2, DATEADD(hour, 8, @TodayStart), DATEADD(hour, 9, @TodayStart), 0),                                -- 1: Hôm nay 08-09 (đã đặt)
(2, DATEADD(day, -1, DATEADD(hour, 9, @TodayStart)), DATEADD(day, -1, DATEADD(hour, 10, @TodayStart)), 0), -- 2: Hôm qua 09-10 (completed)
(2, DATEADD(day, 1, DATEADD(hour, 14, @TodayStart)), DATEADD(day, 1, DATEADD(hour, 15, @TodayStart)), 0),  -- 3: Ngày mai 14-15 (đã đặt)
(2, DATEADD(day, 1, DATEADD(hour, 15, @TodayStart)), DATEADD(day, 1, DATEADD(hour, 16, @TodayStart)), 1),  -- 4: Ngày mai 15-16 (trống sau khi hủy)
(2, DATEADD(day, 1, DATEADD(hour, 17, @TodayStart)), DATEADD(day, 1, DATEADD(hour, 18, @TodayStart)), 0),  -- 5: Ngày mai 17-18 (đã đặt)
(2, DATEADD(day, 1, DATEADD(hour, 18, @TodayStart)), DATEADD(day, 1, DATEADD(hour, 19, @TodayStart)), 1),  -- 6: Ngày mai 18-19 (trống)
(2, DATEADD(day, 2, DATEADD(hour, 8, @TodayStart)), DATEADD(day, 2, DATEADD(hour, 9, @TodayStart)), 0),    -- 7: Ngày kia 08-09 (đã đặt)
(2, DATEADD(day, 2, DATEADD(hour, 17, @TodayStart)), DATEADD(day, 2, DATEADD(hour, 18, @TodayStart)), 1),  -- 8: Ngày kia 17-18 (trống)

-- HLV 2: id=3 (Trần Thị Luyện)
(3, DATEADD(hour, 7, @TodayStart), DATEADD(hour, 8, @TodayStart), 0),                                 -- 9: Hôm nay 07-08 (đã đặt)
(3, DATEADD(day, 1, DATEADD(hour, 8, @TodayStart)), DATEADD(day, 1, DATEADD(hour, 9, @TodayStart)), 1),    -- 10: Ngày mai 08-09 (trống)
(3, DATEADD(day, 1, DATEADD(hour, 15, @TodayStart)), DATEADD(day, 1, DATEADD(hour, 16, @TodayStart)), 0),  -- 11: Ngày mai 15-16 (đã đặt)
(3, DATEADD(day, 1, DATEADD(hour, 16, @TodayStart)), DATEADD(day, 1, DATEADD(hour, 17, @TodayStart)), 1),  -- 12: Ngày mai 16-17 (trống)
(3, DATEADD(day, 1, DATEADD(hour, 17, @TodayStart)), DATEADD(day, 1, DATEADD(hour, 18, @TodayStart)), 0),  -- 13: Ngày mai 17-18 (đã đặt)
(3, DATEADD(day, 1, DATEADD(hour, 19, @TodayStart)), DATEADD(day, 1, DATEADD(hour, 20, @TodayStart)), 1),  -- 14: Ngày mai 19-20 (trống)
(3, DATEADD(day, 2, DATEADD(hour, 7, @TodayStart)), DATEADD(day, 2, DATEADD(hour, 8, @TodayStart)), 1),    -- 15: Ngày kia 07-08 (trống)
(3, DATEADD(day, 2, DATEADD(hour, 16, @TodayStart)), DATEADD(day, 2, DATEADD(hour, 17, @TodayStart)), 0);  -- 16: Ngày kia 16-17 (đã đặt)
GO

-- --------------------------------------------------------
-- 4. NẠP MEMBERSHIPS (10 gói - Chuẩn duration_days - 1, không chồng lấn ngày, có cancelled)
-- --------------------------------------------------------
DECLARE @TodayDate DATE = CAST(SYSDATETIME() AS DATE);

INSERT INTO memberships (user_id, membership_plan_id, starts_on, ends_on, paid_amount, status, created_at) VALUES
-- 1. Lê Thái Anh (id=4): Gói 1 năm hiện hành (365 ngày)
(4, 4, DATEADD(day, -60, @TodayDate), DATEADD(day, 304, @TodayDate), 3800000.00, 'active', DATEADD(day, -60, SYSDATETIME())),

-- 2. Phạm Minh Hoàng (id=5): Gói 1 tháng SẮP HẾT HẠN TRONG 3 NGÀY (30 ngày)
(5, 1, DATEADD(day, -26, @TodayDate), DATEADD(day, 3, @TodayDate), 450000.00, 'active', DATEADD(day, -26, SYSDATETIME())),

-- 3. Vũ Hải Đăng (id=6): Gói 3 tháng SẮP HẾT HẠN TRONG 5 NGÀY (90 ngày)
(6, 2, DATEADD(day, -84, @TodayDate), DATEADD(day, 5, @TodayDate), 1200000.00, 'active', DATEADD(day, -84, SYSDATETIME())),

-- 4. Hoàng Ngọc Mai (id=7): Gói 6 tháng (180 ngày)
(7, 3, DATEADD(day, -30, @TodayDate), DATEADD(day, 149, @TodayDate), 2100000.00, 'active', DATEADD(day, -30, SYSDATETIME())),

-- 5. Đỗ Thanh Tùng (id=8): Gói 1 tháng ĐÃ HẾT HẠN (30 ngày)
(8, 5, DATEADD(day, -45, @TodayDate), DATEADD(day, -16, @TodayDate), 299000.00, 'expired', DATEADD(day, -45, SYSDATETIME())),

-- 6. Lê Thái Anh (id=4): Gia hạn nối tiếp năm sau (365 ngày, không chồng lấn)
(4, 4, DATEADD(day, 305, @TodayDate), DATEADD(day, 669, @TodayDate), 3800000.00, 'active', SYSDATETIME()),

-- 7. Dữ liệu lịch sử phục vụ Báo cáo Doanh thu theo tháng
(5, 2, DATEADD(day, -130, @TodayDate), DATEADD(day, -41, @TodayDate), 1200000.00, 'expired', DATEADD(day, -130, SYSDATETIME())),
(6, 1, DATEADD(day, -120, @TodayDate), DATEADD(day, -91, @TodayDate), 450000.00, 'expired', DATEADD(day, -120, SYSDATETIME())),
(7, 1, DATEADD(day, -70, @TodayDate), DATEADD(day, -41, @TodayDate), 450000.00, 'expired', DATEADD(day, -70, SYSDATETIME())),

-- 10. Đỗ Thanh Tùng (id=8): Hợp đồng đã hủy (loại khỏi doanh thu & từ chối check-in)
(8, 1, DATEADD(day, -15, @TodayDate), DATEADD(day, 14, @TodayDate), 450000.00, 'cancelled', DATEADD(day, -15, SYSDATETIME()));
GO

-- --------------------------------------------------------
-- 5. NẠP CHECKINS (19 lượt vào phòng tập trong các ngày gần đây)
-- --------------------------------------------------------
DECLARE @TodayBase DATETIME2 = CAST(CAST(SYSDATETIME() AS DATE) AS DATETIME2);

INSERT INTO checkins (membership_id, checked_at) VALUES
(1, DATEADD(day, -10, DATEADD(hour, 6, @TodayBase))),
(1, DATEADD(day, -9, DATEADD(hour, 18, @TodayBase))),
(1, DATEADD(day, -8, DATEADD(hour, 6, @TodayBase))),
(1, DATEADD(day, -6, DATEADD(hour, 17, @TodayBase))),
(1, DATEADD(day, -5, DATEADD(hour, 18, @TodayBase))),
(1, DATEADD(day, -3, DATEADD(hour, 6, @TodayBase))),
(1, DATEADD(day, -2, DATEADD(hour, 18, @TodayBase))),
(1, DATEADD(day, -1, DATEADD(hour, 7, @TodayBase))),

(2, DATEADD(day, -6, DATEADD(hour, 17, @TodayBase))),
(2, DATEADD(day, -4, DATEADD(hour, 18, @TodayBase))),
(2, DATEADD(day, -2, DATEADD(hour, 17, @TodayBase))),
(2, DATEADD(day, -1, DATEADD(hour, 8, @TodayBase))),

(3, DATEADD(day, -5, DATEADD(hour, 19, @TodayBase))),
(3, DATEADD(day, -3, DATEADD(hour, 19, @TodayBase))),
(3, DATEADD(day, -1, DATEADD(hour, 19, @TodayBase))),

(4, DATEADD(day, -4, DATEADD(hour, 7, @TodayBase))),
(4, DATEADD(day, -2, DATEADD(hour, 7, @TodayBase))),
(4, DATEADD(day, -1, DATEADD(hour, 7, @TodayBase))),

(7, DATEADD(day, -60, DATEADD(hour, 8, @TodayBase)));
GO

-- --------------------------------------------------------
-- 6. NẠP TRAINING_BOOKINGS (10 lượt đặt lịch HLV)
-- --------------------------------------------------------
SET ANSI_NULLS ON;
GO
SET QUOTED_IDENTIFIER ON;
GO

INSERT INTO training_bookings (member_id, trainer_slot_id, status) VALUES
-- Các lượt đặt đang hiệu lực (khớp với is_available = 0 trong slots)
(4, 1, 'confirmed'),
(5, 3, 'confirmed'),
(6, 5, 'confirmed'),
(4, 7, 'confirmed'),
(7, 9, 'confirmed'),
(4, 11, 'confirmed'),
(5, 13, 'confirmed'),
(6, 16, 'confirmed'),

-- Lượt đặt đã hoàn tất hôm qua (slot 2)
(4, 2, 'completed'),

-- Lượt đặt đã hủy (Minh chứng slot 4 vẫn có thể đặt lại nhờ Filtered Index)
(5, 4, 'cancelled');
GO
