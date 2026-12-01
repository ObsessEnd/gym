// ============================================================================
// TẦNG REPOSITORY: CHECKIN (BẢNG checkins)
// Chứa truy vấn T-SQL lịch sử quét thẻ vào phòng và khóa kiểm tra spam 30 phút.
// ============================================================================

const { sql, getRequest } = require('../config/db');

/**
 * Tìm lượt check-in gần nhất của hội viên trong 30 phút qua kèm khóa bảng chống spam bấm đúp.
 */
async function findRecentWithinCooldownWithLock(userId, tx) {
  const req = await getRequest(tx);
  const res = await req
    .input('user_id', sql.Int, userId)
    .query(`
      SELECT TOP 1 c.id, c.checked_at,
             DATEDIFF(second, c.checked_at, SYSDATETIME()) AS seconds_since
      FROM checkins c WITH (UPDLOCK, HOLDLOCK)
      JOIN memberships m ON c.membership_id = m.id
      WHERE m.user_id = @user_id
        AND c.checked_at >= DATEADD(minute, -30, SYSDATETIME())
      ORDER BY c.checked_at DESC, c.id DESC
    `);
  return res.recordset[0] || null;
}

/**
 * Ghi nhận một lượt check-in mới (dùng SYSDATETIME() hoặc thời điểm chỉ định nếu có).
 */
async function create({ membership_id, checked_at = null }, tx = null) {
  const req = await getRequest(tx);
  req.input('membership_id', sql.Int, membership_id);

  if (checked_at) {
    req.input('checked_at', sql.DateTime2, checked_at);
    const res = await req.query(`
      INSERT INTO checkins (membership_id, checked_at)
      OUTPUT INSERTED.id, INSERTED.membership_id, INSERTED.checked_at
      VALUES (@membership_id, @checked_at)
    `);
    return res.recordset[0];
  }

  const res = await req.query(`
    INSERT INTO checkins (membership_id, checked_at)
    OUTPUT INSERTED.id, INSERTED.membership_id, INSERTED.checked_at
    VALUES (@membership_id, SYSDATETIME())
  `);
  return res.recordset[0];
}

/**
 * Lấy lịch sử check-in cá nhân của 1 hội viên (có phân trang).
 */
async function findByUserId({ userId, offset = 0, limit = 15 }, tx = null) {
  const countReq = await getRequest(tx);
  const countRes = await countReq
    .input('user_id', sql.Int, userId)
    .query(`
      SELECT COUNT(*) AS total
      FROM checkins c
      JOIN memberships m ON c.membership_id = m.id
      WHERE m.user_id = @user_id
    `);
  const total = countRes.recordset[0].total;

  const dataReq = await getRequest(tx);
  const dataRes = await dataReq
    .input('user_id', sql.Int, userId)
    .input('offset', sql.Int, offset)
    .input('limit', sql.Int, limit)
    .query(`
      SELECT c.id, c.membership_id, c.checked_at,
             p.name AS plan_name
      FROM checkins c
      JOIN memberships m ON c.membership_id = m.id
      JOIN membership_plans p ON m.membership_plan_id = p.id
      WHERE m.user_id = @user_id
      ORDER BY c.checked_at DESC, c.id DESC
      OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
    `);

  return { rows: dataRes.recordset, total };
}

/**
 * Liệt kê lịch sử check-in toàn phòng tập cho Admin/Trainer (lọc ngày & hội viên).
 */
async function findAll({ dayStart = null, memberId = null, offset = 0, limit = 15 }, tx = null) {
  const buildReq = async () => {
    const req = await getRequest(tx);
    let where = 'WHERE 1=1';

    if (dayStart) {
      where += ' AND c.checked_at >= @dayStart AND c.checked_at < DATEADD(day, 1, @dayStart)';
      req.input('dayStart', sql.DateTime2, dayStart);
    }
    if (memberId) {
      where += ' AND m.user_id = @member_id';
      req.input('member_id', sql.Int, memberId);
    }
    return { req, where };
  };

  const countSetup = await buildReq();
  const countRes = await countSetup.req.query(`
    SELECT COUNT(*) AS total
    FROM checkins c
    JOIN memberships m ON c.membership_id = m.id
    JOIN users u ON m.user_id = u.id
    ${countSetup.where}
  `);
  const total = countRes.recordset[0].total;

  const dataSetup = await buildReq();
  dataSetup.req.input('offset', sql.Int, offset);
  dataSetup.req.input('limit', sql.Int, limit);

  const dataRes = await dataSetup.req.query(`
    SELECT c.id, c.membership_id, c.checked_at,
           u.id AS member_id, u.full_name AS member_name, u.email AS member_email,
           p.name AS plan_name
    FROM checkins c
    JOIN memberships m ON c.membership_id = m.id
    JOIN users u ON m.user_id = u.id
    JOIN membership_plans p ON m.membership_plan_id = p.id
    ${dataSetup.where}
    ORDER BY c.checked_at DESC, c.id DESC
    OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
  `);

  return { rows: dataRes.recordset, total };
}

/**
 * Lấy chi tiết 1 lượt check-in theo ID kèm thông tin hội viên và tên gói tập.
 */
async function findDetailedById(id, tx = null) {
  const req = await getRequest(tx);
  const res = await req
    .input('id', sql.Int, id)
    .query(`
      SELECT c.id, c.membership_id, c.checked_at,
             u.id AS member_id, u.full_name AS member_name, u.email AS member_email,
             p.name AS plan_name
      FROM checkins c
      JOIN memberships m ON c.membership_id = m.id
      JOIN users u ON m.user_id = u.id
      JOIN membership_plans p ON m.membership_plan_id = p.id
      WHERE c.id = @id
    `);
  return res.recordset[0] || null;
}

/**
 * Cập nhật thông tin check-in (Admin hiệu chỉnh hợp đồng gắn kèm hoặc thời gian quét thẻ).
 */
async function updateById(id, { membership_id, checked_at }, tx = null) {
  const req = await getRequest(tx);
  req.input('id', sql.Int, id);

  const setClauses = [];
  if (membership_id !== undefined) {
    req.input('membership_id', sql.Int, membership_id);
    setClauses.push('membership_id = @membership_id');
  }
  if (checked_at !== undefined) {
    req.input('checked_at', sql.DateTime2, checked_at);
    setClauses.push('checked_at = @checked_at');
  }

  const res = await req.query(`
    UPDATE checkins
    SET ${setClauses.join(', ')}
    OUTPUT INSERTED.id, INSERTED.membership_id, INSERTED.checked_at
    WHERE id = @id
  `);
  return res.recordset[0] || null;
}

/**
 * Xóa cứng 1 bản ghi check-in (bảng lá không có khóa ngoại con tham chiếu).
 */
async function deleteById(id, tx = null) {
  const req = await getRequest(tx);
  const res = await req
    .input('id', sql.Int, id)
    .query(`
      DELETE FROM checkins
      OUTPUT DELETED.id, DELETED.membership_id, DELETED.checked_at
      WHERE id = @id
    `);
  return res.recordset[0] || null;
}

module.exports = {
  findRecentWithinCooldownWithLock,
  create,
  findByUserId,
  findAll,
  findDetailedById,
  updateById,
  deleteById
};
