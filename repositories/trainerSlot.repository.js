// ============================================================================
// TẦNG REPOSITORY: TRAINER SLOT (BẢNG trainer_slots)
// Chứa truy vấn T-SQL khung giờ làm việc PT và kiểm tra trùng ca với UPDLOCK.
// ============================================================================

const { sql, getRequest } = require('../config/db');

/**
 * Liệt kê danh sách khung giờ làm việc PT (lọc trainer_id, ngày, chỉ ca còn trống).
 */
async function findAll({ trainerId = null, dayStart = null, availableOnly = 0 }, tx = null) {
  const req = await getRequest(tx);
  let where = 'WHERE 1=1';

  if (trainerId) {
    where += ' AND s.trainer_id = @trainer_id';
    req.input('trainer_id', sql.Int, trainerId);
  }
  if (dayStart) {
    where += ' AND s.starts_at >= @dayStart AND s.starts_at < DATEADD(day, 1, @dayStart)';
    req.input('dayStart', sql.DateTime2, dayStart);
  }
  if (availableOnly === 1) {
    where += ' AND s.is_available = 1 AND s.starts_at >= SYSDATETIME() AND u.is_active = 1';
  }

  const res = await req.query(`
    SELECT s.id, s.trainer_id, s.starts_at, s.ends_at, s.is_available, s.created_at,
           u.full_name AS trainer_name,
           COALESCE(bc.active_booking_count, 0) AS active_booking_count
    FROM trainer_slots s
    JOIN users u ON s.trainer_id = u.id
    LEFT JOIN (
      SELECT trainer_slot_id, COUNT(*) AS active_booking_count
      FROM training_bookings
      WHERE status IN ('pending', 'confirmed')
      GROUP BY trainer_slot_id
    ) bc ON bc.trainer_slot_id = s.id
    ${where}
    ORDER BY s.starts_at ASC, s.id ASC
  `);
  return res.recordset;
}

/**
 * Lấy chi tiết công khai 1 khung giờ PT (không lộ email/phone của HLV).
 */
async function findDetailedById(id, tx = null) {
  const req = await getRequest(tx);
  const res = await req
    .input('id', sql.Int, id)
    .query(`
      SELECT s.id, s.trainer_id, s.starts_at, s.ends_at, s.is_available, s.created_at,
             u.full_name AS trainer_name,
             COALESCE(bc.active_booking_count, 0) AS active_booking_count
      FROM trainer_slots s
      JOIN users u ON s.trainer_id = u.id
      LEFT JOIN (
        SELECT trainer_slot_id, COUNT(*) AS active_booking_count
        FROM training_bookings
        WHERE status IN ('pending', 'confirmed')
        GROUP BY trainer_slot_id
      ) bc ON bc.trainer_slot_id = s.id
      WHERE s.id = @id
    `);
  return res.recordset[0] || null;
}

/**
 * Khóa 1 khung giờ trong Transaction (kiểm tra trùng đặt lịch, sửa hoặc xóa khung giờ).
 */
async function findByIdWithLock(id, tx) {
  const req = await getRequest(tx);
  const res = await req
    .input('id', sql.Int, id)
    .query(`
      SELECT s.id, s.trainer_id, s.starts_at, s.ends_at, s.is_available, s.created_at,
             DATEDIFF(second, SYSDATETIME(), s.starts_at) AS seconds_until_start,
             u.full_name AS trainer_name,
             u.is_active AS trainer_active
      FROM trainer_slots s WITH (UPDLOCK, HOLDLOCK)
      JOIN users u ON s.trainer_id = u.id
      WHERE s.id = @id
    `);
  return res.recordset[0] || null;
}

/**
 * Kiểm tra xem HLV đã có khung giờ nào khác giao nhau vào khoảng [startTime, endTime] chưa.
 */
async function existsOverlapWithLock({ trainerId, startTime, endTime, excludeId = null }, tx) {
  const req = await getRequest(tx);
  req
    .input('trainer_id', sql.Int, trainerId)
    .input('starts_at', sql.DateTime2, startTime)
    .input('ends_at', sql.DateTime2, endTime);

  let query = `
    SELECT TOP 1 id
    FROM trainer_slots WITH (UPDLOCK, HOLDLOCK)
    WHERE trainer_id = @trainer_id
      AND starts_at < @ends_at
      AND ends_at > @starts_at
  `;
  if (excludeId !== null) {
    req.input('exclude_id', sql.Int, excludeId);
    query += ' AND id <> @exclude_id';
  }

  const res = await req.query(query);
  return res.recordset.length > 0;
}

/**
 * Mở 1 khung giờ làm việc mới cho HLV.
 */
async function create({ trainer_id, starts_at, ends_at, is_available = 1 }, tx = null) {
  const req = await getRequest(tx);
  const res = await req
    .input('trainer_id', sql.Int, trainer_id)
    .input('starts_at', sql.DateTime2, starts_at)
    .input('ends_at', sql.DateTime2, ends_at)
    .input('is_available', sql.Bit, is_available)
    .query(`
      INSERT INTO trainer_slots (trainer_id, starts_at, ends_at, is_available)
      OUTPUT INSERTED.id, INSERTED.trainer_id, INSERTED.starts_at,
             INSERTED.ends_at, INSERTED.is_available, INSERTED.created_at
      VALUES (@trainer_id, @starts_at, @ends_at, @is_available)
    `);
  return res.recordset[0];
}

/**
 * Cập nhật thời gian hoặc trạng thái mở của khung giờ.
 */
async function updateById(id, fields, tx = null) {
  const req = await getRequest(tx);
  req.input('id', sql.Int, id);

  const setClauses = [];
  if (fields.starts_at !== undefined) {
    req.input('starts_at', sql.DateTime2, fields.starts_at);
    setClauses.push('starts_at = @starts_at');
  }
  if (fields.ends_at !== undefined) {
    req.input('ends_at', sql.DateTime2, fields.ends_at);
    setClauses.push('ends_at = @ends_at');
  }
  if (fields.is_available !== undefined) {
    req.input('is_available', sql.Bit, fields.is_available);
    setClauses.push('is_available = @is_available');
  }

  const res = await req.query(`
    UPDATE trainer_slots
    SET ${setClauses.join(', ')}
    OUTPUT INSERTED.id, INSERTED.trainer_id, INSERTED.starts_at,
           INSERTED.ends_at, INSERTED.is_available, INSERTED.created_at
    WHERE id = @id
  `);
  return res.recordset[0] || null;
}

/**
 * Cập nhật nhanh cờ is_available của khung giờ (khi đặt lịch = 0, khi hủy lịch = 1).
 */
async function setAvailability(id, isAvailable, tx) {
  const req = await getRequest(tx);
  await req
    .input('id', sql.Int, id)
    .input('is_available', sql.Bit, isAvailable ? 1 : 0)
    .query('UPDATE trainer_slots SET is_available = @is_available WHERE id = @id');
}

/**
 * Đếm lịch đặt hiệu lực (pending/confirmed) và tổng lịch đặt lịch sử gắn với khung giờ.
 */
async function countBookingsBySlotIdWithLock(slotId, tx) {
  const req = await getRequest(tx);
  const res = await req
    .input('slot_id', sql.Int, slotId)
    .query(`
      SELECT
        SUM(CASE WHEN status IN ('pending', 'confirmed') THEN 1 ELSE 0 END) AS active_count,
        COUNT(*) AS total_count
      FROM training_bookings WITH (UPDLOCK, HOLDLOCK)
      WHERE trainer_slot_id = @slot_id
    `);
  const row = res.recordset[0] || {};
  return {
    activeCount: Number(row.active_count || 0),
    totalCount: Number(row.total_count || 0)
  };
}

/**
 * Xóa vĩnh viễn khung giờ chưa từng có lượt đặt lịch nào.
 */
async function deleteById(id, tx = null) {
  const req = await getRequest(tx);
  const res = await req
    .input('id', sql.Int, id)
    .query(`
      DELETE FROM trainer_slots
      OUTPUT DELETED.id, DELETED.trainer_id, DELETED.starts_at, DELETED.ends_at
      WHERE id = @id
    `);
  return res.recordset[0] || null;
}

module.exports = {
  findAll,
  findDetailedById,
  findByIdWithLock,
  existsOverlapWithLock,
  create,
  updateById,
  setAvailability,
  countBookingsBySlotIdWithLock,
  deleteById
};
