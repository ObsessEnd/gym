// ============================================================================
// TẦNG REPOSITORY: TRAINING BOOKING (BẢNG training_bookings)
// Truy vấn đặt lịch PT 1-on-1 với khóa chống đặt trùng slot & trùng giờ học viên.
// ============================================================================

const { sql, getRequest } = require('../config/db');

/**
 * Kiểm tra khung giờ đã có booking hiệu lực (pending/confirmed) hay chưa.
 */
async function existsActiveForSlotWithLock(slotId, excludeBookingId = null, tx) {
  const req = await getRequest(tx);
  req.input('slot_id', sql.Int, slotId);

  let query = `
    SELECT TOP 1 id
    FROM training_bookings WITH (UPDLOCK, HOLDLOCK)
    WHERE trainer_slot_id = @slot_id
      AND status IN ('pending', 'confirmed')
  `;
  if (excludeBookingId !== null) {
    req.input('exclude_id', sql.Int, excludeBookingId);
    query += ' AND id <> @exclude_id';
  }

  const res = await req.query(query);
  return res.recordset.length > 0;
}

/**
 * Kiểm tra hội viên có bị trùng giờ với một lịch tập PT hiệu lực khác không.
 */
async function existsMemberTimeOverlapWithLock({ memberId, startTime, endTime, excludeBookingId = null }, tx) {
  const req = await getRequest(tx);
  req
    .input('member_id', sql.Int, memberId)
    .input('starts_at', sql.DateTime2, startTime)
    .input('ends_at', sql.DateTime2, endTime);

  let query = `
    SELECT TOP 1 b.id
    FROM training_bookings b WITH (UPDLOCK, HOLDLOCK)
    JOIN trainer_slots s ON b.trainer_slot_id = s.id
    WHERE b.member_id = @member_id
      AND b.status IN ('pending', 'confirmed')
      AND s.starts_at < @ends_at
      AND s.ends_at > @starts_at
  `;
  if (excludeBookingId !== null) {
    req.input('exclude_id', sql.Int, excludeBookingId);
    query += ' AND b.id <> @exclude_id';
  }

  const res = await req.query(query);
  return res.recordset.length > 0;
}

/**
 * Tạo bản ghi đặt lịch PT mới.
 */
async function create({ member_id, trainer_slot_id, status = 'confirmed' }, tx = null) {
  const req = await getRequest(tx);
  const res = await req
    .input('member_id', sql.Int, member_id)
    .input('slot_id', sql.Int, trainer_slot_id)
    .input('status', sql.VarChar(20), status)
    .query(`
      INSERT INTO training_bookings (member_id, trainer_slot_id, status)
      OUTPUT INSERTED.id, INSERTED.member_id, INSERTED.trainer_slot_id,
             INSERTED.status, INSERTED.created_at, INSERTED.updated_at
      VALUES (@member_id, @slot_id, @status)
    `);
  return res.recordset[0];
}

/**
 * Khóa bản ghi lịch đặt kèm khung giờ tương ứng trong Transaction (dùng cho hoàn thành/hủy/sửa/xóa).
 */
async function findByIdWithSlotLock(id, tx) {
  const req = await getRequest(tx);
  const res = await req
    .input('id', sql.Int, id)
    .query(`
      SELECT b.id, b.member_id, b.trainer_slot_id, b.status, b.created_at, b.updated_at,
             s.trainer_id, s.starts_at, s.ends_at, s.is_available AS slot_is_available,
             DATEDIFF(second, SYSDATETIME(), s.starts_at) AS seconds_until_start
      FROM training_bookings b WITH (UPDLOCK, HOLDLOCK)
      JOIN trainer_slots s WITH (UPDLOCK, HOLDLOCK) ON b.trainer_slot_id = s.id
      WHERE b.id = @id
    `);
  return res.recordset[0] || null;
}

/**
 * Lấy thông tin chi tiết 1 lịch hẹn kèm tên hội viên và tên HLV.
 */
async function findDetailedById(id, tx = null) {
  const req = await getRequest(tx);
  const res = await req
    .input('id', sql.Int, id)
    .query(`
      SELECT b.id, b.member_id, b.trainer_slot_id, b.status, b.created_at, b.updated_at,
             s.trainer_id, s.starts_at, s.ends_at,
             um.full_name AS member_name, um.email AS member_email, um.phone AS member_phone,
             ut.full_name AS trainer_name
      FROM training_bookings b
      JOIN trainer_slots s ON b.trainer_slot_id = s.id
      JOIN users um ON b.member_id = um.id
      JOIN users ut ON s.trainer_id = ut.id
      WHERE b.id = @id
    `);
  return res.recordset[0] || null;
}

/**
 * Liệt kê lịch đặt theo vai trò và bộ lọc (dùng chung cho GET /bookings/my và GET /bookings).
 * Giữ nguyên phạm vi dữ liệu: member chỉ xem tên HLV (không lộ email HLV).
 */
async function findAllByRoleScope(
  { viewerRole, viewerId, status = '', memberId = null, trainerId = null, offset = 0, limit = 20 },
  tx = null
) {
  const buildReq = async () => {
    const req = await getRequest(tx);
    let where = 'WHERE 1=1';
    let joinSql;
    let selectCols;

    if (viewerRole === 'trainer') {
      where += ' AND s.trainer_id = @viewer_id';
      req.input('viewer_id', sql.Int, viewerId);
      joinSql = 'JOIN users u ON b.member_id = u.id';
      selectCols = `b.id, b.trainer_slot_id, b.member_id, b.status, b.created_at, b.updated_at,
             s.starts_at, s.ends_at,
             u.full_name AS member_name, u.email AS member_email, u.phone AS member_phone`;
    } else if (viewerRole === 'admin') {
      joinSql = 'JOIN users um ON b.member_id = um.id JOIN users ut ON s.trainer_id = ut.id';
      selectCols = `b.id, b.trainer_slot_id, b.member_id, b.status, b.created_at, b.updated_at,
             s.starts_at, s.ends_at, s.trainer_id,
             um.full_name AS member_name, um.email AS member_email, um.phone AS member_phone,
             ut.full_name AS trainer_name`;
    } else {
      where += ' AND b.member_id = @viewer_id';
      req.input('viewer_id', sql.Int, viewerId);
      joinSql = 'JOIN users u ON s.trainer_id = u.id';
      selectCols = `b.id, b.trainer_slot_id, b.status, b.created_at, b.updated_at,
             s.starts_at, s.ends_at, s.trainer_id,
             u.full_name AS trainer_name`;
    }

    if (status) {
      where += ' AND b.status = @status';
      req.input('status', sql.VarChar(20), status);
    }
    if (memberId && viewerRole !== 'member') {
      where += ' AND b.member_id = @filter_member_id';
      req.input('filter_member_id', sql.Int, memberId);
    }
    if (trainerId && viewerRole === 'admin') {
      where += ' AND s.trainer_id = @filter_trainer_id';
      req.input('filter_trainer_id', sql.Int, trainerId);
    }

    return { req, where, joinSql, selectCols };
  };

  const countSetup = await buildReq();
  const countRes = await countSetup.req.query(`
    SELECT COUNT(*) AS total
    FROM training_bookings b
    JOIN trainer_slots s ON b.trainer_slot_id = s.id
    ${countSetup.where}
  `);
  const total = countRes.recordset[0].total;

  const dataSetup = await buildReq();
  dataSetup.req.input('offset', sql.Int, offset);
  dataSetup.req.input('limit', sql.Int, limit);

  const dataRes = await dataSetup.req.query(`
    SELECT ${dataSetup.selectCols}
    FROM training_bookings b
    JOIN trainer_slots s ON b.trainer_slot_id = s.id
    ${dataSetup.joinSql}
    ${dataSetup.where}
    ORDER BY s.starts_at DESC, b.id DESC
    OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
  `);

  return { rows: dataRes.recordset, total };
}

/**
 * Cập nhật thông tin lịch đặt (đổi slot và/hoặc đổi trạng thái).
 */
async function updateById(id, fields, tx = null) {
  const req = await getRequest(tx);
  req.input('id', sql.Int, id);

  const setClauses = ['updated_at = SYSDATETIME()'];
  if (fields.trainer_slot_id !== undefined) {
    req.input('trainer_slot_id', sql.Int, fields.trainer_slot_id);
    setClauses.push('trainer_slot_id = @trainer_slot_id');
  }
  if (fields.status !== undefined) {
    req.input('status', sql.VarChar(20), fields.status);
    setClauses.push('status = @status');
  }

  const res = await req.query(`
    UPDATE training_bookings
    SET ${setClauses.join(', ')}
    OUTPUT INSERTED.id, INSERTED.member_id, INSERTED.trainer_slot_id,
           INSERTED.status, INSERTED.created_at, INSERTED.updated_at
    WHERE id = @id
  `);
  return res.recordset[0] || null;
}

/**
 * Xóa cứng 1 bản ghi đặt lịch PT.
 */
async function deleteById(id, tx = null) {
  const req = await getRequest(tx);
  const res = await req
    .input('id', sql.Int, id)
    .query(`
      DELETE FROM training_bookings
      OUTPUT DELETED.id, DELETED.member_id, DELETED.trainer_slot_id, DELETED.status
      WHERE id = @id
    `);
  return res.recordset[0] || null;
}

module.exports = {
  existsActiveForSlotWithLock,
  existsMemberTimeOverlapWithLock,
  create,
  findByIdWithSlotLock,
  findDetailedById,
  findAllByRoleScope,
  updateById,
  deleteById
};
