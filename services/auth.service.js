// ============================================================================
// TẦNG SERVICE: AUTHENTICATION (ĐĂNG KÝ, ĐĂNG NHẬP, HỒ SƠ CÁ NHÂN & JWT)
// Không gắn chặt với req/res Express; tái sử dụng validator và hash từ user.service.
// ============================================================================

const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const userRepository = require('../repositories/user.repository');
const userService = require('./user.service');
const { getJwtSecret } = require('../middlewares/auth');
const { httpError, parseRequiredEmail, parseOptionalPhone } = require('../utils/routeHelpers');

/**
 * Ký JWT Access Token chuẩn HS256 chứa user.id và user.role.
 */
function signAccessToken(user) {
  return jwt.sign(
    { id: user.id, role: user.role },
    getJwtSecret(),
    {
      algorithm: 'HS256',
      expiresIn: (process.env.JWT_EXPIRES_IN || '7d').trim()
    }
  );
}

/**
 * Hội viên tự đăng ký tài khoản mới (luôn ép role = 'member' để chống leo thang quyền).
 */
async function registerMember(body) {
  const fullName = userService.validateFullName(body.full_name);
  const email = parseRequiredEmail(body.email);
  const password = userService.validatePassword(body.password);
  const phone = parseOptionalPhone(body.phone);

  if (await userRepository.existsByEmail(email)) {
    throw httpError(409, 'Email này đã được đăng ký trước đó');
  }

  const passwordHash = await userService.hashPassword(password);

  let createdUser;
  try {
    createdUser = await userRepository.create({
      full_name: fullName,
      email,
      password_hash: passwordHash,
      phone,
      role: 'member',
      is_active: 1
    });
  } catch (err) {
    if (err && (err.number === 2627 || err.number === 2601)) {
      throw httpError(409, 'Email này đã được đăng ký trước đó');
    }
    throw err;
  }

  return {
    token: signAccessToken(createdUser),
    user: createdUser
  };
}

/**
 * Xác thực đăng nhập bằng Email + Mật khẩu, trả JWT Token và thông tin người dùng.
 */
async function login(body) {
  const email = parseRequiredEmail(body.email);
  if (typeof body.password !== 'string' || body.password.length === 0 || body.password.length > 72) {
    throw httpError(400, 'Vui lòng nhập mật khẩu hợp lệ');
  }

  const user = await userRepository.findAuthByEmail(email);
  if (!user) {
    throw httpError(401, 'Email hoặc mật khẩu không chính xác');
  }

  const isPasswordValid = await bcrypt.compare(body.password, user.password_hash);
  if (!isPasswordValid) {
    throw httpError(401, 'Email hoặc mật khẩu không chính xác');
  }

  if (!user.is_active) {
    throw httpError(403, 'Tài khoản này đã bị vô hiệu hóa. Vui lòng liên hệ Quản trị viên');
  }

  // Loại bỏ password_hash trước khi trả về client
  const { password_hash: _removed, ...publicUser } = user;
  return {
    token: signAccessToken(publicUser),
    user: publicUser
  };
}

/**
 * Lấy thông tin hồ sơ của tài khoản đang đăng nhập.
 */
async function getProfile(userId) {
  const user = await userRepository.findPublicById(userId);
  if (!user) {
    throw httpError(404, 'Không tìm thấy thông tin người dùng');
  }
  return user;
}

/**
 * Cập nhật hồ sơ cá nhân (họ tên, số điện thoại và tùy chọn đổi mật khẩu nếu nhập đúng mật khẩu cũ).
 */
async function updateProfile(userId, body) {
  const fullName = userService.validateFullName(body.full_name);
  const phone = parseOptionalPhone(body.phone);
  const updateFields = { full_name: fullName, phone };

  // Cho phép đổi mật khẩu tự phục vụ nếu truyền đồng thời current_password & new_password
  if (body.new_password !== undefined && body.new_password !== null && body.new_password !== '') {
    if (typeof body.current_password !== 'string' || body.current_password.length === 0) {
      throw httpError(400, 'Vui lòng nhập mật khẩu hiện tại (current_password) để đổi mật khẩu');
    }
    const authUser = await userRepository.findAuthById(userId);
    if (!authUser) {
      throw httpError(404, 'Không tìm thấy thông tin người dùng');
    }
    const ok = await bcrypt.compare(body.current_password, authUser.password_hash);
    if (!ok) {
      throw httpError(401, 'Mật khẩu hiện tại không chính xác');
    }
    const newValidPass = userService.validatePassword(body.new_password, 'Mật khẩu mới');
    updateFields.password_hash = await userService.hashPassword(newValidPass);
  }

  const updated = await userRepository.updateById(userId, updateFields);
  if (!updated) {
    throw httpError(404, 'Không tìm thấy thông tin người dùng');
  }
  return updated;
}

module.exports = {
  registerMember,
  login,
  getProfile,
  updateProfile
};
