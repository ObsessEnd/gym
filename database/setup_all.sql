-- ========================================================
-- HỌC PHẦN: PHÂN TÍCH THIẾT KẾ HỆ THỐNG THÔNG TIN
-- ĐỀ TÀI 20: WEBSITE QUẢN LÝ PHÒNG GYM
-- FILE: setup_all.sql (Chạy toàn bộ Schema và Seed Data đồng bộ)
-- MÔI TRƯỜNG: Microsoft SQL Server (SSMS 22)
-- ========================================================

SET ANSI_NULLS ON;
GO
SET QUOTED_IDENTIFIER ON;
GO

IF NOT EXISTS (SELECT * FROM sys.databases WHERE name = 'GymManagementDB')
BEGIN
    CREATE DATABASE GymManagementDB;
END
GO

USE GymManagementDB;
GO

SET ANSI_NULLS ON;
GO
SET QUOTED_IDENTIFIER ON;
GO

-- 1. XÓA BẢNG CŨ NẾU CÓ
IF OBJECT_ID('training_bookings', 'U') IS NOT NULL DROP TABLE training_bookings;
IF OBJECT_ID('trainer_slots', 'U') IS NOT NULL DROP TABLE trainer_slots;
IF OBJECT_ID('checkins', 'U') IS NOT NULL DROP TABLE checkins;
IF OBJECT_ID('memberships', 'U') IS NOT NULL DROP TABLE memberships;
IF OBJECT_ID('membership_plans', 'U') IS NOT NULL DROP TABLE membership_plans;
IF OBJECT_ID('users', 'U') IS NOT NULL DROP TABLE users;
GO

-- 2. TẠO CẤU TRÚC 6 BẢNG
CREATE TABLE users (
    id INT IDENTITY(1,1) PRIMARY KEY,
    full_name NVARCHAR(100) NOT NULL,
    email VARCHAR(100) NOT NULL CONSTRAINT UQ_users_email UNIQUE,
    phone VARCHAR(15) NULL,
    password_hash VARCHAR(255) NOT NULL,
    role VARCHAR(20) NOT NULL CONSTRAINT CK_users_role CHECK (role IN ('admin', 'trainer', 'member')),
    is_active BIT NOT NULL CONSTRAINT DF_users_is_active DEFAULT 1,
    created_at DATETIME2 NOT NULL CONSTRAINT DF_users_created_at DEFAULT SYSDATETIME(),
    updated_at DATETIME2 NULL
);
GO

CREATE TABLE membership_plans (
    id INT IDENTITY(1,1) PRIMARY KEY,
    name NVARCHAR(100) NOT NULL CONSTRAINT UQ_membership_plans_name UNIQUE,
    duration_days INT NOT NULL CONSTRAINT CK_plans_duration CHECK (duration_days > 0),
    price DECIMAL(12,2) NOT NULL CONSTRAINT CK_plans_price CHECK (price >= 0),
    description NVARCHAR(255) NULL,
    is_active BIT NOT NULL CONSTRAINT DF_plans_is_active DEFAULT 1,
    created_at DATETIME2 NOT NULL CONSTRAINT DF_plans_created_at DEFAULT SYSDATETIME(),
    updated_at DATETIME2 NULL
);
GO

CREATE TABLE memberships (
    id INT IDENTITY(1,1) PRIMARY KEY,
    user_id INT NOT NULL,
    membership_plan_id INT NOT NULL,
    starts_on DATE NOT NULL,
    ends_on DATE NOT NULL,
    paid_amount DECIMAL(12,2) NOT NULL CONSTRAINT CK_memberships_paid CHECK (paid_amount >= 0),
    status VARCHAR(20) NOT NULL CONSTRAINT DF_memberships_status DEFAULT 'active' 
        CONSTRAINT CK_memberships_status CHECK (status IN ('active', 'expired', 'cancelled')),
    created_at DATETIME2 NOT NULL CONSTRAINT DF_memberships_created_at DEFAULT SYSDATETIME(),
    updated_at DATETIME2 NULL,
    
    CONSTRAINT FK_memberships_users FOREIGN KEY (user_id) REFERENCES users(id),
    CONSTRAINT FK_memberships_plans FOREIGN KEY (membership_plan_id) REFERENCES membership_plans(id),
    CONSTRAINT CK_memberships_dates CHECK (ends_on >= starts_on)
);
GO

CREATE TABLE checkins (
    id INT IDENTITY(1,1) PRIMARY KEY,
    membership_id INT NOT NULL,
    checked_at DATETIME2 NOT NULL CONSTRAINT DF_checkins_checked_at DEFAULT SYSDATETIME(),
    
    CONSTRAINT FK_checkins_memberships FOREIGN KEY (membership_id) REFERENCES memberships(id)
);
GO

CREATE TABLE trainer_slots (
    id INT IDENTITY(1,1) PRIMARY KEY,
    trainer_id INT NOT NULL,
    starts_at DATETIME2 NOT NULL,
    ends_at DATETIME2 NOT NULL,
    is_available BIT NOT NULL CONSTRAINT DF_slots_available DEFAULT 1,
    created_at DATETIME2 NOT NULL CONSTRAINT DF_slots_created_at DEFAULT SYSDATETIME(),
    
    CONSTRAINT FK_trainer_slots_users FOREIGN KEY (trainer_id) REFERENCES users(id),
    CONSTRAINT CK_trainer_slots_time CHECK (ends_at > starts_at)
);
GO

CREATE TABLE training_bookings (
    id INT IDENTITY(1,1) PRIMARY KEY,
    member_id INT NOT NULL,
    trainer_slot_id INT NOT NULL,
    status VARCHAR(20) NOT NULL CONSTRAINT DF_bookings_status DEFAULT 'confirmed'
        CONSTRAINT CK_bookings_status CHECK (status IN ('pending', 'confirmed', 'completed', 'cancelled')),
    created_at DATETIME2 NOT NULL CONSTRAINT DF_bookings_created_at DEFAULT SYSDATETIME(),
    updated_at DATETIME2 NULL,
    
    CONSTRAINT FK_bookings_member FOREIGN KEY (member_id) REFERENCES users(id),
    CONSTRAINT FK_bookings_slot FOREIGN KEY (trainer_slot_id) REFERENCES trainer_slots(id)
);
GO

-- 3. CHỈ MỤC & FILTERED INDEX
CREATE UNIQUE NONCLUSTERED INDEX UQ_bookings_active_slot
ON training_bookings(trainer_slot_id)
WHERE status IN ('pending', 'confirmed');
GO

CREATE NONCLUSTERED INDEX IX_memberships_user_status ON memberships(user_id, status);
CREATE NONCLUSTERED INDEX IX_memberships_ends_on ON memberships(ends_on, status);
CREATE NONCLUSTERED INDEX IX_memberships_plan_id ON memberships(membership_plan_id);
CREATE NONCLUSTERED INDEX IX_memberships_created_at ON memberships(created_at);
CREATE NONCLUSTERED INDEX IX_checkins_membership_time ON checkins(membership_id, checked_at);
CREATE NONCLUSTERED INDEX IX_checkins_checked_at ON checkins(checked_at);
CREATE NONCLUSTERED INDEX IX_trainer_slots_trainer_time ON trainer_slots(trainer_id, starts_at);
CREATE NONCLUSTERED INDEX IX_trainer_slots_available_starts ON trainer_slots(is_available, starts_at);
CREATE NONCLUSTERED INDEX IX_bookings_member ON training_bookings(member_id);
CREATE NONCLUSTERED INDEX IX_bookings_slot_all ON training_bookings(trainer_slot_id);
GO

-- 4. NẠP DỮ LIỆU MẪU (SEED DATA - Mật khẩu mặc định: 123456)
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

INSERT INTO membership_plans (name, duration_days, price, description, is_active) VALUES
(N'Gói Trải Nghiệm 1 Tháng', 30, 450000.00, N'Tập luyện tự do toàn bộ máy tập trong 30 ngày', 1),
(N'Gói Tiêu Chuẩn 3 Tháng', 90, 1200000.00, N'Tiết kiệm 15%, tặng kèm 1 buổi tư vấn thể lực', 1),
(N'Gói Nâng Cao 6 Tháng', 180, 2100000.00, N'Sử dụng phòng tắm nước nóng, tủ locker riêng', 1),
(N'Gói VIP Toàn Niên 1 Năm', 365, 3800000.00, N'Đầy đủ tiện ích, tặng 3 buổi tập cùng Huấn luyện viên', 1),
(N'Gói Sinh Viên Siêu Rẻ', 30, 299000.00, N'Ưu đãi khung giờ 08:00 - 16:00 hằng ngày', 1);
GO

DECLARE @TodayStart DATETIME2 = CAST(CAST(SYSDATETIME() AS DATE) AS DATETIME2);

INSERT INTO trainer_slots (trainer_id, starts_at, ends_at, is_available) VALUES
(2, DATEADD(hour, 8, @TodayStart), DATEADD(hour, 9, @TodayStart), 0),
(2, DATEADD(day, -1, DATEADD(hour, 9, @TodayStart)), DATEADD(day, -1, DATEADD(hour, 10, @TodayStart)), 0),
(2, DATEADD(day, 1, DATEADD(hour, 14, @TodayStart)), DATEADD(day, 1, DATEADD(hour, 15, @TodayStart)), 0),
(2, DATEADD(day, 1, DATEADD(hour, 15, @TodayStart)), DATEADD(day, 1, DATEADD(hour, 16, @TodayStart)), 1),
(2, DATEADD(day, 1, DATEADD(hour, 17, @TodayStart)), DATEADD(day, 1, DATEADD(hour, 18, @TodayStart)), 0),
(2, DATEADD(day, 1, DATEADD(hour, 18, @TodayStart)), DATEADD(day, 1, DATEADD(hour, 19, @TodayStart)), 1),
(2, DATEADD(day, 2, DATEADD(hour, 8, @TodayStart)), DATEADD(day, 2, DATEADD(hour, 9, @TodayStart)), 0),
(2, DATEADD(day, 2, DATEADD(hour, 17, @TodayStart)), DATEADD(day, 2, DATEADD(hour, 18, @TodayStart)), 1),
(3, DATEADD(hour, 7, @TodayStart), DATEADD(hour, 8, @TodayStart), 0),
(3, DATEADD(day, 1, DATEADD(hour, 8, @TodayStart)), DATEADD(day, 1, DATEADD(hour, 9, @TodayStart)), 1),
(3, DATEADD(day, 1, DATEADD(hour, 15, @TodayStart)), DATEADD(day, 1, DATEADD(hour, 16, @TodayStart)), 0),
(3, DATEADD(day, 1, DATEADD(hour, 16, @TodayStart)), DATEADD(day, 1, DATEADD(hour, 17, @TodayStart)), 1),
(3, DATEADD(day, 1, DATEADD(hour, 17, @TodayStart)), DATEADD(day, 1, DATEADD(hour, 18, @TodayStart)), 0),
(3, DATEADD(day, 1, DATEADD(hour, 19, @TodayStart)), DATEADD(day, 1, DATEADD(hour, 20, @TodayStart)), 1),
(3, DATEADD(day, 2, DATEADD(hour, 7, @TodayStart)), DATEADD(day, 2, DATEADD(hour, 8, @TodayStart)), 1),
(3, DATEADD(day, 2, DATEADD(hour, 16, @TodayStart)), DATEADD(day, 2, DATEADD(hour, 17, @TodayStart)), 0);
GO

DECLARE @TodayDate DATE = CAST(SYSDATETIME() AS DATE);

INSERT INTO memberships (user_id, membership_plan_id, starts_on, ends_on, paid_amount, status, created_at) VALUES
(4, 4, DATEADD(day, -60, @TodayDate), DATEADD(day, 304, @TodayDate), 3800000.00, 'active', DATEADD(day, -60, SYSDATETIME())),
(5, 1, DATEADD(day, -26, @TodayDate), DATEADD(day, 3, @TodayDate), 450000.00, 'active', DATEADD(day, -26, SYSDATETIME())),
(6, 2, DATEADD(day, -84, @TodayDate), DATEADD(day, 5, @TodayDate), 1200000.00, 'active', DATEADD(day, -84, SYSDATETIME())),
(7, 3, DATEADD(day, -30, @TodayDate), DATEADD(day, 149, @TodayDate), 2100000.00, 'active', DATEADD(day, -30, SYSDATETIME())),
(8, 5, DATEADD(day, -45, @TodayDate), DATEADD(day, -16, @TodayDate), 299000.00, 'expired', DATEADD(day, -45, SYSDATETIME())),
(4, 4, DATEADD(day, 305, @TodayDate), DATEADD(day, 669, @TodayDate), 3800000.00, 'active', SYSDATETIME()),
(5, 2, DATEADD(day, -130, @TodayDate), DATEADD(day, -41, @TodayDate), 1200000.00, 'expired', DATEADD(day, -130, SYSDATETIME())),
(6, 1, DATEADD(day, -120, @TodayDate), DATEADD(day, -91, @TodayDate), 450000.00, 'expired', DATEADD(day, -120, SYSDATETIME())),
(7, 1, DATEADD(day, -70, @TodayDate), DATEADD(day, -41, @TodayDate), 450000.00, 'expired', DATEADD(day, -70, SYSDATETIME())),
(8, 1, DATEADD(day, -15, @TodayDate), DATEADD(day, 14, @TodayDate), 450000.00, 'cancelled', DATEADD(day, -15, SYSDATETIME()));
GO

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

INSERT INTO training_bookings (member_id, trainer_slot_id, status) VALUES
(4, 1, 'confirmed'),
(5, 3, 'confirmed'),
(6, 5, 'confirmed'),
(4, 7, 'confirmed'),
(7, 9, 'confirmed'),
(4, 11, 'confirmed'),
(5, 13, 'confirmed'),
(6, 16, 'confirmed'),
(4, 2, 'completed'),
(5, 4, 'cancelled');
GO
