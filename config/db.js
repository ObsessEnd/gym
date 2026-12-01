// ============================================================================
// TẦNG CẤU HÌNH KẾT NỐI CƠ SỞ DỮ LIỆU (SQL SERVER CONNECTION POOL)
// Nạp biến môi trường từ .env và khởi tạo Connection Pool dùng chung toàn hệ thống.
// ============================================================================

const path = require('path');
const sql = require('mssql');

// Nạp biến môi trường từ file .env ở thư mục gốc dự án (quiet: true tránh log thừa khi chạy script)
require('dotenv').config({ path: path.resolve(__dirname, '../.env'), quiet: true });

// Đọc chuỗi hoặc trả fallback rỗng nếu chưa cấu hình
const dbUser = (process.env.DB_USER || '').trim();
const dbPassword = process.env.DB_PASSWORD || '';
const dbName = (process.env.DB_NAME || '').trim();

// Chốt chặn fail-fast: thiếu thông tin DB là báo lỗi ngay lúc khởi động
if (!dbUser || !dbPassword || !dbName) {
  throw new Error('Thiếu cấu hình DB_USER, DB_PASSWORD hoặc DB_NAME trong file .env');
}

// Cấu hình kết nối SQL Server qua driver tediously (nội bộ mssql)
const dbConfig = {
  user: dbUser,
  password: dbPassword,
  server: (process.env.DB_SERVER || 'localhost').trim(),
  port: Number.parseInt(process.env.DB_PORT || '1433', 10),
  database: dbName,
  pool: {
    max: 10, // Tối đa 10 kết nối mở song song trong Pool
    min: 0,
    idleTimeoutMillis: 30000 // Đóng kết nối rỗi quá 30 giây
  },
  options: {
    encrypt: false, // Kết nối SQL Server nội bộ không yêu cầu SSL chứng chỉ CA công cộng
    trustServerCertificate: true,
    useUTC: false // Giữ nguyên giờ địa phương (UTC+7 Việt Nam), tránh lệch ngày SYSDATETIME()
  }
};

// Tạo Promise kết nối duy nhất (Singleton Pattern) để các Repository dùng lại pool nhanh chóng
const poolPromise = new sql.ConnectionPool(dbConfig)
  .connect()
  .then((pool) => {
    console.log(`Kết nối SQL Server thành công -> DB: ${dbName} (${dbConfig.server}:${dbConfig.port})`);
    return pool;
  })
  .catch((err) => {
    console.error('Lỗi kết nối SQL Server:', err.message);
    throw err;
  });

/**
 * Trả về sql.Request gắn với Transaction đang chạy (nếu có) hoặc lấy trực tiếp từ Connection Pool.
 */
async function getRequest(tx = null) {
  if (tx) {
    return new sql.Request(tx);
  }
  const pool = await poolPromise;
  return pool.request();
}

/**
 * Kiểm tra nhanh trạng thái sống của SQL Server phục vụ endpoint GET /api/health.
 */
async function pingDatabase() {
  const req = await getRequest();
  const res = await req.query(`
    SELECT 1 AS ok,
           DB_NAME() AS database_name,
           SYSDATETIME() AS server_time
  `);
  return res.recordset[0];
}

module.exports = {
  sql,
  poolPromise,
  getRequest,
  pingDatabase
};
