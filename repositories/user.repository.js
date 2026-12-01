// ============================================================================
// TẦNG REPOSITORY: USER (BẢNG users)
// Chứa toàn bộ truy vấn T-SQL thuần cho tài khoản (KHÔNG chứa logic HTTP hay rule nghiệp vụ).
// ============================================================================

const { sql, getRequest } = require('../config/db');

// Danh sách cột an toàn trả ra API (tuyệt đối không lộ password_hash)
const PUBLIC_USER_COLS = 'id, full_name, email, phone, role, is_active, created_at, updated_at';

/**
 * Tìm thông tin công khai của 1 người dùng theo ID.
 */
async function findPublicById(id, tx = null) {
  const req = await getRequest(tx);
  const res = await req
    .input('id', sql.Int, id)
    .query(`SELECT ${PUBLIC_USER_COLS} FROM users WHERE id = @id`);
  return res.recordset[0] || null;
}

/**
 * Tìm đầy đủ bản ghi người dùng (kèm password_hash) theo Email phục vụ đăng nhập.
 */
async function findAuthByEmail(email, tx = null) {
  const req = await getRequest(tx);
  const res = await req
    .input('email', sql.VarChar(100), email)
    .query(`SELECT ${PUBLIC_USER_COLS}, password_hash FROM users WHERE email = @email`);
  return res.recordset[0] || null;
}

/**
 * Tìm đầy đủ bản ghi người dùng (kèm password_hash) theo ID (dùng khi đổi mật khẩu).
 */
async function findAuthById(id, tx = null) {
  const req = await getRequest(tx);
  const res = await req
    .input('id', sql.Int, id)
    .query(`SELECT ${PUBLIC_USER_COLS}, password_hash FROM users WHERE id = @id`);
  return res.recordset[0] || null;
}

/**
 * Khóa đọc/ghi bản ghi user trong Transaction bằng UPDLOCK + HOLDLOCK (chống xung đột check-in/slot).
 */
async function findByIdWithLock(id, tx) {
  const req = await getRequest(tx);
  const res = await req
    .input('id', sql.Int, id)
    .query(`SELECT ${PUBLIC_USER_COLS} FROM users WITH (UPDLOCK, HOLDLOCK) WHERE id = @id`);
  return res.recordset[0] || null;
}

/**
 * Tìm và khóa user theo Email trong Transaction (dùng khi check-in bằng Email).
 */
async function findByEmailWithLock(email, tx) {
  const req = await getRequest(tx);
  const res = await req
    .input('email', sql.VarChar(100), email)
    .query(`SELECT ${PUBLIC_USER_COLS} FROM users WITH (UPDLOCK, HOLDLOCK) WHERE email = @email`);
  return res.recordset[0] || null;
}

/**
 * Kiểm tra email đã tồn tại hay chưa (loại trừ excludeId khi cập nhật chính mình).
 */
async function existsByEmail(email, excludeId = null, tx = null) {
  const req = await getRequest(tx);
  req.input('email', sql.VarChar(100), email);

  let query = 'SELECT TOP 1 id FROM users WHERE email = @email';
  if (excludeId !== null) {
    req.input('exclude_id', sql.Int, excludeId);
    query += ' AND id <> @exclude_id';
  }

  const res = await req.query(query);
  return res.recordset.length > 0;
}

/**
 * Liệt kê danh sách người dùng có lọc (role, is_active, search) và phân trang.
 */
async function findAll({ role = '', isActive = undefined, search = '', offset = 0, limit = 20 }, tx = null) {
  let where = 'WHERE 1=1';

  // Hàm dựng request & bind tham số dùng chung cho cả query COUNT và query DATA
  const buildFilteredRequest = async () => {
    const req = await getRequest(tx);
    let clause = where;
    if (role) {
      clause += ' AND role = @role';
      req.input('role', sql.VarChar(20), role);
    }
    if (isActive !== undefined) {
      clause += ' AND is_active = @is_active';
      req.input('is_active', sql.Bit, isActive);
    }
    if (search) {
      clause += ' AND (full_name LIKE @search OR email LIKE @search OR phone LIKE @search)';
      req.input('search', sql.NVarChar(102), `%${search.slice(0, 100)}%`);
    }
    return { req, clause };
  };

  const countSetup = await buildFilteredRequest();
  const countRes = await countSetup.req.query(`SELECT COUNT(*) AS total FROM users ${countSetup.clause}`);
  const total = countRes.recordset[0].total;

  const dataSetup = await buildFilteredRequest();
  dataSetup.req.input('offset', sql.Int, offset);
  dataSetup.req.input('limit', sql.Int, limit);

  const dataRes = await dataSetup.req.query(`
    SELECT ${PUBLIC_USER_COLS}
    FROM users
    ${dataSetup.clause}
    ORDER BY created_at DESC, id DESC
    OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
  `);

  return { rows: dataRes.recordset, total };
}

/**
 * Tạo tài khoản mới và trả về dữ liệu công khai (không có password_hash).
 */
async function create({ full_name, email, password_hash, phone = null, role = 'member', is_active = 1 }, tx = null) {
  const req = await getRequest(tx);
  const res = await req
    .input('full_name', sql.NVarChar(100), full_name)
    .input('email', sql.VarChar(100), email)
    .input('password_hash', sql.VarChar(255), password_hash)
    .input('phone', sql.VarChar(15), phone)
    .input('role', sql.VarChar(20), role)
    .input('is_active', sql.Bit, is_active)
    .query(`
      INSERT INTO users (full_name, email, password_hash, phone, role, is_active)
      OUTPUT INSERTED.id, INSERTED.full_name, INSERTED.email, INSERTED.phone,
             INSERTED.role, INSERTED.is_active, INSERTED.created_at, INSERTED.updated_at
      VALUES (@full_name, @email, @password_hash, @phone, @role, @is_active)
    `);
  return res.recordset[0];
}

/**
 * Cập nhật thông tin tài khoản (dùng chung cho Profile tự sửa và Admin PUT /users/:id).
 */
async function updateById(id, fields, tx = null) {
  const req = await getRequest(tx);
  req.input('id', sql.Int, id);

  const setClauses = ['updated_at = SYSDATETIME()'];

  if (fields.full_name !== undefined) {
    req.input('full_name', sql.NVarChar(100), fields.full_name);
    setClauses.push('full_name = @full_name');
  }
  if (fields.email !== undefined) {
    req.input('email', sql.VarChar(100), fields.email);
    setClauses.push('email = @email');
  }
  if (fields.phone !== undefined) {
    req.input('phone', sql.VarChar(15), fields.phone);
    setClauses.push('phone = @phone');
  }
  if (fields.role !== undefined) {
    req.input('role', sql.VarChar(20), fields.role);
    setClauses.push('role = @role');
  }
  if (fields.is_active !== undefined) {
    req.input('is_active', sql.Bit, fields.is_active);
    setClauses.push('is_active = @is_active');
  }
  if (fields.password_hash !== undefined) {
    req.input('password_hash', sql.VarChar(255), fields.password_hash);
    setClauses.push('password_hash = @password_hash');
  }

  const res = await req.query(`
    UPDATE users
    SET ${setClauses.join(', ')}
    OUTPUT INSERTED.id, INSERTED.full_name, INSERTED.email, INSERTED.phone,
           INSERTED.role, INSERTED.is_active, INSERTED.created_at, INSERTED.updated_at
    WHERE id = @id
  `);
  return res.recordset[0] || null;
}

/**
 * Đảo trạng thái kích hoạt (1 <-> 0) của tài khoản.
 */
async function toggleStatus(id, tx = null) {
  const req = await getRequest(tx);
  const res = await req
    .input('id', sql.Int, id)
    .query(`
      UPDATE users
      SET is_active = CASE WHEN is_active = 1 THEN 0 ELSE 1 END,
          updated_at = SYSDATETIME()
      OUTPUT INSERTED.id, INSERTED.full_name, INSERTED.email, INSERTED.phone,
             INSERTED.role, INSERTED.is_active, INSERTED.created_at, INSERTED.updated_at
      WHERE id = @id
    `);
  return res.recordset[0] || null;
}

/**
 * Đếm toàn bộ bản ghi con đang tham chiếu tới user để quyết định Hard Delete hay Smart Soft Delete.
 */
async function countChildReferences(id, tx = null) {
  const req = await getRequest(tx);
  const res = await req
    .input('id', sql.Int, id)
    .query(`
      SELECT
        (SELECT COUNT(*) FROM memberships WHERE user_id = @id) AS membership_count,
        (SELECT COUNT(*) FROM trainer_slots WHERE trainer_id = @id) AS slot_count,
        (SELECT COUNT(*) FROM training_bookings WHERE member_id = @id) AS booking_count
    `);
  const row = res.recordset[0];
  return Number(row.membership_count) + Number(row.slot_count) + Number(row.booking_count);
}

/**
 * Xóa cứng hoàn toàn tài khoản chưa phát sinh giao dịch.
 */
async function deleteById(id, tx = null) {
  const req = await getRequest(tx);
  const res = await req
    .input('id', sql.Int, id)
    .query(`
      DELETE FROM users
      OUTPUT DELETED.id, DELETED.full_name, DELETED.email, DELETED.role
      WHERE id = @id
    `);
  return res.recordset[0] || null;
}

module.exports = {
  findPublicById,
  findAuthByEmail,
  findAuthById,
  findByIdWithLock,
  findByEmailWithLock,
  existsByEmail,
  findAll,
  create,
  updateById,
  toggleStatus,
  countChildReferences,
  deleteById
};
