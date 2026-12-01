// ============================================================================
// TẦNG REPOSITORY: MEMBERSHIP (BẢNG memberships)
// Truy vấn hợp đồng thẻ hội viên kèm khóa UPDLOCK/HOLDLOCK chống nối ngày đè nhau.
// ============================================================================

const { sql, getRequest } = require('../config/db');

/**
 * Lấy ngày kết thúc lớn nhất của hợp đồng active còn hạn để tính ngày nối tiếp khi gia hạn.
 */
async function findMaxActiveEndsOnWithLock(userId, tx) {
  const req = await getRequest(tx);
  const res = await req
    .input('user_id', sql.Int, userId)
    .query(`
      DECLARE @today DATE = CAST(SYSDATETIME() AS DATE);
      SELECT MAX(ends_on) AS max_ends_on,
             @today AS today_date
      FROM memberships WITH (UPDLOCK, HOLDLOCK)
      WHERE user_id = @user_id
        AND status = 'active'
        AND ends_on >= @today
    `);
  return res.recordset[0];
}

/**
 * Tìm hợp đồng đang hiệu lực ngay hôm nay (starts_on <= today <= ends_on) khi check-in hoặc book PT.
 */
async function findActiveContractTodayWithLock(userId, tx) {
  const req = await getRequest(tx);
  const res = await req
    .input('user_id', sql.Int, userId)
    .query(`
      SELECT TOP 1 m.id AS membership_id, m.starts_on, m.ends_on, m.status,
             p.name AS plan_name,
             DATEDIFF(day, CAST(SYSDATETIME() AS DATE), m.ends_on) AS days_remaining
      FROM memberships m WITH (UPDLOCK, HOLDLOCK)
      JOIN membership_plans p ON m.membership_plan_id = p.id
      WHERE m.user_id = @user_id
        AND m.status = 'active'
        AND m.starts_on <= CAST(SYSDATETIME() AS DATE)
        AND m.ends_on >= CAST(SYSDATETIME() AS DATE)
      ORDER BY m.ends_on DESC, m.id DESC
    `);
  return res.recordset[0] || null;
}

/**
 * Tìm hợp đồng active bắt đầu trong tương lai gần nhất (giải thích lý do từ chối check-in).
 */
async function findNearestFutureContract(userId, tx) {
  const req = await getRequest(tx);
  const res = await req
    .input('user_id', sql.Int, userId)
    .query(`
      SELECT TOP 1 m.starts_on, m.ends_on, p.name AS plan_name
      FROM memberships m
      JOIN membership_plans p ON m.membership_plan_id = p.id
      WHERE m.user_id = @user_id
        AND m.status = 'active'
        AND m.starts_on > CAST(SYSDATETIME() AS DATE)
      ORDER BY m.starts_on ASC, m.id ASC
    `);
  return res.recordset[0] || null;
}

/**
 * Tìm hợp đồng gần nhất của hội viên (dù expired hay cancelled) để thông báo rõ khi check-in lỗi.
 */
async function findLatestContract(userId, tx) {
  const req = await getRequest(tx);
  const res = await req
    .input('user_id', sql.Int, userId)
    .query(`
      SELECT TOP 1 m.starts_on, m.ends_on, m.status
      FROM memberships m
      WHERE m.user_id = @user_id
      ORDER BY m.ends_on DESC, m.created_at DESC, m.id DESC
    `);
  return res.recordset[0] || null;
}

/**
 * Tạo mới hợp đồng gói tập cho hội viên.
 */
async function create({ user_id, membership_plan_id, starts_on, ends_on, paid_amount, status = 'active' }, tx = null) {
  const req = await getRequest(tx);
  const res = await req
    .input('user_id', sql.Int, user_id)
    .input('plan_id', sql.Int, membership_plan_id)
    .input('starts_on', sql.Date, starts_on)
    .input('ends_on', sql.Date, ends_on)
    .input('paid_amount', sql.Decimal(12, 2), paid_amount)
    .input('status', sql.VarChar(20), status)
    .query(`
      INSERT INTO memberships (user_id, membership_plan_id, starts_on, ends_on, paid_amount, status)
      OUTPUT INSERTED.id, INSERTED.user_id, INSERTED.membership_plan_id,
             INSERTED.starts_on, INSERTED.ends_on, INSERTED.paid_amount,
             INSERTED.status, INSERTED.created_at, INSERTED.updated_at
      VALUES (@user_id, @plan_id, @starts_on, @ends_on, @paid_amount, @status)
    `);
  return res.recordset[0];
}

/**
 * Lấy toàn bộ hợp đồng của một hội viên kèm thông tin gói tập và số ngày còn lại.
 */
async function findHistoryByUserId(userId, tx = null) {
  const req = await getRequest(tx);
  const res = await req
    .input('user_id', sql.Int, userId)
    .query(`
      SELECT m.id, m.user_id, m.membership_plan_id, m.starts_on, m.ends_on,
             m.paid_amount, m.status, m.created_at, m.updated_at,
             p.name AS plan_name, p.duration_days,
             DATEDIFF(day, CAST(SYSDATETIME() AS DATE), m.ends_on) AS days_remaining,
             CAST(SYSDATETIME() AS DATE) AS today_date
      FROM memberships m
      JOIN membership_plans p ON m.membership_plan_id = p.id
      WHERE m.user_id = @user_id
      ORDER BY m.ends_on DESC, m.id DESC
    `);
  return res.recordset;
}

/**
 * Liệt kê tất cả hợp đồng toàn hệ thống cho Admin (lọc status, user_id, search + phân trang).
 */
async function findAll({ status = '', userId = null, search = '', offset = 0, limit = 50 }, tx = null) {
  const buildReq = async () => {
    const req = await getRequest(tx);
    let where = 'WHERE 1=1';

    if (status) {
      where += ' AND m.status = @status';
      req.input('status', sql.VarChar(20), status);
    }
    if (userId) {
      where += ' AND m.user_id = @user_id';
      req.input('user_id', sql.Int, userId);
    }
    if (search) {
      where += ' AND (u.full_name LIKE @search OR u.email LIKE @search OR u.phone LIKE @search OR p.name LIKE @search)';
      req.input('search', sql.NVarChar(102), `%${search.slice(0, 100)}%`);
    }
    return { req, where };
  };

  const countSetup = await buildReq();
  const countRes = await countSetup.req.query(`
    SELECT COUNT(*) AS total
    FROM memberships m
    JOIN users u ON m.user_id = u.id
    JOIN membership_plans p ON m.membership_plan_id = p.id
    ${countSetup.where}
  `);
  const total = countRes.recordset[0].total;

  const dataSetup = await buildReq();
  dataSetup.req.input('offset', sql.Int, offset);
  dataSetup.req.input('limit', sql.Int, limit);

  const dataRes = await dataSetup.req.query(`
    SELECT m.id, m.user_id, m.membership_plan_id, m.starts_on, m.ends_on,
           m.paid_amount, m.status, m.created_at, m.updated_at,
           u.full_name AS member_name, u.email AS member_email, u.phone AS member_phone,
           p.name AS plan_name, p.duration_days,
           DATEDIFF(day, CAST(SYSDATETIME() AS DATE), m.ends_on) AS days_remaining
    FROM memberships m
    JOIN users u ON m.user_id = u.id
    JOIN membership_plans p ON m.membership_plan_id = p.id
    ${dataSetup.where}
    ORDER BY m.created_at DESC, m.id DESC
    OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
  `);

  return { rows: dataRes.recordset, total };
}

/**
 * Lấy chi tiết 1 hợp đồng theo ID kèm thông tin hội viên và tên gói.
 */
async function findDetailedById(id, tx = null) {
  const req = await getRequest(tx);
  const res = await req
    .input('id', sql.Int, id)
    .query(`
      SELECT m.id, m.user_id, m.membership_plan_id, m.starts_on, m.ends_on,
             m.paid_amount, m.status, m.created_at, m.updated_at,
             u.full_name AS member_name, u.email AS member_email, u.phone AS member_phone,
             p.name AS plan_name, p.duration_days,
             DATEDIFF(day, CAST(SYSDATETIME() AS DATE), m.ends_on) AS days_remaining
      FROM memberships m
      JOIN users u ON m.user_id = u.id
      JOIN membership_plans p ON m.membership_plan_id = p.id
      WHERE m.id = @id
    `);
  return res.recordset[0] || null;
}

/**
 * Lấy hợp đồng kèm khóa ghi trong Transaction (dùng khi hủy/sửa/xóa).
 */
async function findByIdWithLock(id, tx) {
  const req = await getRequest(tx);
  const res = await req
    .input('id', sql.Int, id)
    .query(`
      SELECT id, user_id, membership_plan_id, starts_on, ends_on, paid_amount, status,
             CAST(SYSDATETIME() AS DATE) AS today_date
      FROM memberships WITH (UPDLOCK, HOLDLOCK)
      WHERE id = @id
    `);
  return res.recordset[0] || null;
}

/**
 * Cập nhật thông tin hợp đồng (Admin PUT /memberships/:id hoặc PATCH /cancel).
 */
async function updateById(id, fields, tx = null) {
  const req = await getRequest(tx);
  req.input('id', sql.Int, id);

  const setClauses = ['updated_at = SYSDATETIME()'];
  if (fields.membership_plan_id !== undefined) {
    req.input('plan_id', sql.Int, fields.membership_plan_id);
    setClauses.push('membership_plan_id = @plan_id');
  }
  if (fields.starts_on !== undefined) {
    req.input('starts_on', sql.Date, fields.starts_on);
    setClauses.push('starts_on = @starts_on');
  }
  if (fields.ends_on !== undefined) {
    req.input('ends_on', sql.Date, fields.ends_on);
    setClauses.push('ends_on = @ends_on');
  }
  if (fields.paid_amount !== undefined) {
    req.input('paid_amount', sql.Decimal(12, 2), fields.paid_amount);
    setClauses.push('paid_amount = @paid_amount');
  }
  if (fields.status !== undefined) {
    req.input('status', sql.VarChar(20), fields.status);
    setClauses.push('status = @status');
  }

  const res = await req.query(`
    UPDATE memberships
    SET ${setClauses.join(', ')}
    OUTPUT INSERTED.id, INSERTED.user_id, INSERTED.membership_plan_id,
           INSERTED.starts_on, INSERTED.ends_on, INSERTED.paid_amount,
           INSERTED.status, INSERTED.created_at, INSERTED.updated_at
    WHERE id = @id
  `);
  return res.recordset[0] || null;
}

/**
 * Đếm số lượt check-in đã gắn với hợp đồng để quyết định Hard Delete hay Soft Cancel.
 */
async function countCheckinsByMembershipId(membershipId, tx) {
  const req = await getRequest(tx);
  const res = await req
    .input('membership_id', sql.Int, membershipId)
    .query('SELECT COUNT(*) AS total FROM checkins WITH (UPDLOCK, HOLDLOCK) WHERE membership_id = @membership_id');
  return Number(res.recordset[0]?.total || 0);
}

/**
 * Xóa cứng hợp đồng chưa có lượt check-in nào.
 */
async function deleteById(id, tx = null) {
  const req = await getRequest(tx);
  const res = await req
    .input('id', sql.Int, id)
    .query(`
      DELETE FROM memberships
      OUTPUT DELETED.id, DELETED.user_id, DELETED.membership_plan_id,
             DELETED.starts_on, DELETED.ends_on, DELETED.status
      WHERE id = @id
    `);
  return res.recordset[0] || null;
}

module.exports = {
  findMaxActiveEndsOnWithLock,
  findActiveContractTodayWithLock,
  findNearestFutureContract,
  findLatestContract,
  create,
  findHistoryByUserId,
  findAll,
  findDetailedById,
  findByIdWithLock,
  updateById,
  countCheckinsByMembershipId,
  deleteById
};
