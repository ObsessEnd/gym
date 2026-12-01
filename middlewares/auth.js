// ============================================================================
// TẦNG MIDDLEWARE: XÁC THỰC JWT & PHÂN QUYỀN VAI TRÒ (AUTHENTICATION & RBAC)
// Giao tiếp xuống CSDL hoàn toàn thông qua userRepository (tuân thủ kiến trúc 3-Layer).
// ============================================================================

const jwt = require('jsonwebtoken');
const userRepository = require('../repositories/user.repository');
const { httpError } = require('../utils/routeHelpers');

const MIN_JWT_SECRET_LENGTH = 16;

/**
 * Đọc khóa bí mật JWT_SECRET từ biến môi trường và bảo đảm đủ độ dài tối thiểu 16 ký tự.
 */
function getJwtSecret() {
  const secret = (process.env.JWT_SECRET || '').trim();
  if (secret.length < MIN_JWT_SECRET_LENGTH) {
    throw new Error(`JWT_SECRET chưa được cấu hình hợp lệ trong .env (tối thiểu ${MIN_JWT_SECRET_LENGTH} ký tự)`);
  }
  return secret;
}

/**
 * Middleware 1: Kiểm tra "vé thông hành" Bearer JWT Token trong HTTP Header Authorization.
 * Nếu hợp lệ -> truy vấn lại trạng thái is_active & role mới nhất từ SQL Server -> gán vào req.user.
 */
async function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];

  if (!authHeader || typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      success: false,
      error: 'Vui lòng đăng nhập để tiếp tục (Thiếu mã xác thực Bearer Token)',
      message: 'Vui lòng đăng nhập để tiếp tục (Thiếu mã xác thực Bearer Token)'
    });
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return res.status(401).json({
      success: false,
      error: 'Vui lòng đăng nhập để tiếp tục (Token rỗng)',
      message: 'Vui lòng đăng nhập để tiếp tục (Token rỗng)'
    });
  }

  let decoded;
  try {
    decoded = jwt.verify(token, getJwtSecret(), { algorithms: ['HS256'] });
  } catch (err) {
    const isExpired = err && err.name === 'TokenExpiredError';
    const msg = isExpired
      ? 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại'
      : 'Mã xác thực không hợp lệ hoặc đã bị chỉnh sửa';
    return res.status(401).json({ success: false, error: msg, message: msg });
  }

  if (!decoded || !Number.isInteger(decoded.id) || decoded.id <= 0) {
    const msg = 'Nội dung token xác thực không hợp lệ';
    return res.status(401).json({ success: false, error: msg, message: msg });
  }

  try {
    // Đối chiếu người dùng trực tiếp trong DB qua Repository để chặn ngay tài khoản vừa bị khóa
    const user = await userRepository.findPublicById(decoded.id);
    if (!user) {
      const msg = 'Tài khoản không còn tồn tại trong hệ thống';
      return res.status(401).json({ success: false, error: msg, message: msg });
    }
    if (!user.is_active) {
      const msg = 'Tài khoản của bạn hiện đã bị khóa hoặc ngừng hoạt động';
      return res.status(403).json({ success: false, error: msg, message: msg });
    }

    req.user = {
      id: user.id,
      full_name: user.full_name,
      email: user.email,
      role: user.role
    };
    return next();
  } catch (err) {
    return next(err);
  }
}

/**
 * Middleware 2: Kiểm tra phân quyền (RBAC) — chỉ cho phép các vai trò được liệt kê đi qua.
 */
function requireRole(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(httpError(401, 'Chưa xác thực người dùng'));
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(
        httpError(403, `Bạn không có quyền truy cập chức năng này (Yêu cầu vai trò: ${allowedRoles.join(' / ')})`)
      );
    }
    return next();
  };
}

module.exports = {
  authenticateToken,
  requireRole,
  getJwtSecret
};
