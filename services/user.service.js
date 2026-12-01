// ============================================================================
// TẦNG SERVICE: USER (NGHIỆP VỤ QUẢN LÝ TÀI KHOẢN & PHÂN QUYỀN)
// Kiểm tra dữ liệu, băm mật khẩu bcrypt, bảo vệ Admin hiện tại và Smart Delete.
// ============================================================================

const bcrypt = require('bcryptjs');
const { sql, poolPromise } = require('../config/db');
const userRepository = require('../repositories/user.repository');
const {
  httpError,
  parseRequiredEmail,
  parseOptionalPhone,
  parsePagination,
  parseBooleanBit,
  withTransaction,
  ensureOwnerOrAdmin
} = require('../utils/routeHelpers');

const ALLOWED_ROLES = ['admin', 'trainer', 'member'];
const SALT_ROUNDS = 10;

/**
 * Kiểm tra họ tên hợp lệ (2..100 ký tự).
 */
function validateFullName(raw) {
  if (typeof raw !== 'string') {
    throw httpError(400, 'Họ tên không hợp lệ');
  }
  const fullName = raw.trim();
  if (fullName.length < 2 || fullName.length > 100) {
    throw httpError(400, 'Họ tên phải có độ dài từ 2 đến 100 ký tự');
  }
  return fullName;
}

/**
 * Kiểm tra độ dài mật khẩu hợp lệ (6..72 ký tự theo chuẩn giới hạn của bcrypt).
 */
function validatePassword(raw, label = 'Mật khẩu') {
  if (typeof raw !== 'string' || raw.trim().length < 6) {
    throw httpError(400, `${label} phải có ít nhất 6 ký tự`);
  }
  if (raw.length > 72) {
    throw httpError(400, `${label} không được vượt quá 72 ký tự`);
  }
  return raw;
}

/**
 * Kiểm tra vai trò hợp lệ (admin | trainer | member).
 */
function validateRole(raw, defaultRole = 'member') {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return defaultRole;
  }
  if (typeof raw !== 'string') {
    throw httpError(400, 'Vai trò tài khoản không hợp lệ');
  }
  const normalized = raw.trim().toLowerCase();
  if (!ALLOWED_ROLES.includes(normalized)) {
    throw httpError(400, 'Vai trò chỉ chấp nhận: admin, trainer hoặc member');
  }
  return normalized;
}

/**
 * Băm mật khẩu bằng bcryptjs.
 */
async function hashPassword(plainPassword) {
  return bcrypt.hash(plainPassword, SALT_ROUNDS);
}

/**
 * Liệt kê danh sách tài khoản có phân trang & bộ lọc (chỉ Admin).
 */
async function listUsers(query = {}) {
  const { page, limit, offset } = parsePagination(query, { defaultLimit: 20, maxLimit: 100 });
  const roleFilter = query.role !== undefined && String(query.role).trim() !== ''
    ? validateRole(query.role)
    : '';
  const isActiveFilter = parseBooleanBit(query.is_active);

  let search = '';
  if (query.search !== undefined) {
    if (typeof query.search !== 'string') {
      throw httpError(400, 'Từ khóa tìm kiếm người dùng không hợp lệ');
    }
    search = query.search.trim();
  }

  const { rows, total } = await userRepository.findAll({
    role: roleFilter,
    isActive: isActiveFilter,
    search,
    offset,
    limit
  });

  return {
    rows,
    pagination: {
      total,
      page,
      limit,
      totalPages: total === 0 ? 0 : Math.ceil(total / limit)
    }
  };
}

/**
 * Lấy chi tiết 1 tài khoản (Admin xem mọi tài khoản; User chỉ xem được của chính mình).
 */
async function getUserById(targetUserId, currentUser) {
  ensureOwnerOrAdmin(currentUser, targetUserId, 'Bạn không có quyền xem thông tin tài khoản của người khác');
  const user = await userRepository.findPublicById(targetUserId);
  if (!user) {
    throw httpError(404, 'Không tìm thấy tài khoản trong hệ thống');
  }
  return user;
}

/**
 * Admin tạo mới tài khoản (hỗ trợ tạo admin / trainer / member).
 */
async function createUser(body) {
  const fullName = validateFullName(body.full_name);
  const email = parseRequiredEmail(body.email);
  const password = validatePassword(body.password);
  const phone = parseOptionalPhone(body.phone);
  const role = validateRole(body.role, 'member');
  const isActive = parseBooleanBit(body.is_active, 1);

  if (await userRepository.existsByEmail(email)) {
    throw httpError(409, 'Email này đã được sử dụng bởi tài khoản khác');
  }

  const passwordHash = await hashPassword(password);

  try {
    return await userRepository.create({
      full_name: fullName,
      email,
      password_hash: passwordHash,
      phone,
      role,
      is_active: isActive
    });
  } catch (err) {
    if (err && (err.number === 2627 || err.number === 2601)) {
      throw httpError(409, 'Email này đã được sử dụng bởi tài khoản khác');
    }
    throw err;
  }
}

/**
 * Admin cập nhật thông tin tài khoản (có chốt chặn chống tự hạ quyền hoặc tự khóa chính mình).
 */
async function updateUser(targetUserId, body, currentAdmin) {
  const existing = await userRepository.findPublicById(targetUserId);
  if (!existing) {
    throw httpError(404, 'Không tìm thấy tài khoản để cập nhật');
  }

  const fullName = body.full_name !== undefined ? validateFullName(body.full_name) : existing.full_name;
  const email = body.email !== undefined ? parseRequiredEmail(body.email) : existing.email;
  const phone = body.phone !== undefined ? parseOptionalPhone(body.phone) : existing.phone;
  const role = body.role !== undefined ? validateRole(body.role) : existing.role;
  const isActive = body.is_active !== undefined ? parseBooleanBit(body.is_active) : (existing.is_active ? 1 : 0);

  if (Number(targetUserId) === Number(currentAdmin.id) && (role !== 'admin' || isActive === 0)) {
    throw httpError(400, 'Không thể tự hạ quyền hoặc tự vô hiệu hóa chính tài khoản Admin đang đăng nhập');
  }

  if (email !== existing.email && (await userRepository.existsByEmail(email, targetUserId))) {
    throw httpError(409, 'Email này đã được sử dụng bởi tài khoản khác');
  }

  const updateFields = {
    full_name: fullName,
    email,
    phone,
    role,
    is_active: isActive
  };

  // Chỉ băm và đổi mật khẩu mới khi client thực sự truyền lên
  if (body.password !== undefined && body.password !== null) {
    if (typeof body.password === 'string' && body.password.trim() === '') {
      throw httpError(400, 'Mật khẩu mới không được để chuỗi rỗng (hãy bỏ trống trường password nếu không đổi)');
    }
    const validPass = validatePassword(body.password, 'Mật khẩu mới');
    updateFields.password_hash = await hashPassword(validPass);
  }

  try {
    return await userRepository.updateById(targetUserId, updateFields);
  } catch (err) {
    if (err && (err.number === 2627 || err.number === 2601)) {
      throw httpError(409, 'Email này đã được sử dụng bởi tài khoản khác');
    }
    throw err;
  }
}

/**
 * Admin bật/tắt trạng thái hoạt động của 1 tài khoản.
 */
async function toggleUserStatus(targetUserId, currentAdmin) {
  if (Number(targetUserId) === Number(currentAdmin.id)) {
    throw httpError(400, 'Không thể tự khóa chính tài khoản Admin đang đăng nhập');
  }

  const updated = await userRepository.toggleStatus(targetUserId);
  if (!updated) {
    throw httpError(404, 'Không tìm thấy tài khoản trong hệ thống');
  }
  return updated;
}

/**
 * Smart Delete tài khoản:
 * - Chưa phát sinh dữ liệu lịch sử (memberships / trainer_slots / training_bookings) -> Xóa cứng khỏi DB.
 * - Đã có dữ liệu liên kết FK -> Tự động chuyển sang ngừng hoạt động (soft-delete) để giữ toàn vẹn lịch sử.
 */
async function deleteUser(targetUserId, currentAdmin) {
  if (Number(targetUserId) === Number(currentAdmin.id)) {
    throw httpError(400, 'Không thể xóa chính tài khoản Admin đang đăng nhập');
  }

  const pool = await poolPromise;
  return withTransaction(sql, pool, async (tx) => {
    const existing = await userRepository.findByIdWithLock(targetUserId, tx);
    if (!existing) {
      throw httpError(404, 'Không tìm thấy tài khoản cần xóa');
    }

    const refCount = await userRepository.countChildReferences(targetUserId, tx);
    if (refCount === 0) {
      const hardDeleted = await userRepository.deleteById(targetUserId, tx);
      return {
        delete_mode: 'hard',
        reference_count: 0,
        record: hardDeleted
      };
    }

    const softDisabled = await userRepository.updateById(targetUserId, { is_active: 0 }, tx);
    return {
      delete_mode: 'soft',
      reference_count: refCount,
      record: softDisabled
    };
  });
}

module.exports = {
  ALLOWED_ROLES,
  validateFullName,
  validatePassword,
  validateRole,
  hashPassword,
  listUsers,
  getUserById,
  createUser,
  updateUser,
  toggleUserStatus,
  deleteUser
};
