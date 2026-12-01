// ============================================================================
// TẦNG REPOSITORY: MEMBERSHIP PLAN (BẢNG membership_plans)
// Thực hiện toàn bộ CRUD T-SQL cho danh mục gói tập.
// ============================================================================

const { sql, getRequest } = require('../config/db');

const PLAN_COLS = 'id, name, duration_days, price, description, is_active, created_at, updated_at';

/**
 * Liệt kê gói tập có lọc từ khóa, trạng thái is_active và phân trang.
 */
async function findAll({ search = '', isActive = undefined, offset = 0, limit = 10 }, tx = null) {
  const buildReq = async () => {
    const req = await getRequest(tx);
    let where = 'WHERE 1=1';
    if (search) {
      where += ' AND name LIKE @search';
      req.input('search', sql.NVarChar(102), `%${search.slice(0, 100)}%`);
    }
    if (isActive !== undefined) {
      where += ' AND is_active = @is_active';
      req.input('is_active', sql.Bit, isActive);
    }
    return { req, where };
  };

  const countSetup = await buildReq();
  const countRes = await countSetup.req.query(`SELECT COUNT(*) AS total FROM membership_plans ${countSetup.where}`);
  const total = countRes.recordset[0].total;

  const dataSetup = await buildReq();
  dataSetup.req.input('offset', sql.Int, offset);
  dataSetup.req.input('limit', sql.Int, limit);

  const dataRes = await dataSetup.req.query(`
    SELECT ${PLAN_COLS}
    FROM membership_plans
    ${dataSetup.where}
    ORDER BY price ASC, duration_days ASC, id ASC
    OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
  `);

  return { rows: dataRes.recordset, total };
}

/**
 * Lấy chi tiết 1 gói tập theo ID.
 */
async function findById(id, tx = null) {
  const req = await getRequest(tx);
  const res = await req
    .input('id', sql.Int, id)
    .query(`SELECT ${PLAN_COLS} FROM membership_plans WHERE id = @id`);
  return res.recordset[0] || null;
}

/**
 * Kiểm tra tên gói tập đã tồn tại chưa (loại trừ excludeId khi sửa).
 */
async function existsByName(name, excludeId = null, tx = null) {
  const req = await getRequest(tx);
  req.input('name', sql.NVarChar(100), name);

  let query = 'SELECT TOP 1 id FROM membership_plans WHERE name = @name';
  if (excludeId !== null) {
    req.input('exclude_id', sql.Int, excludeId);
    query += ' AND id <> @exclude_id';
  }
  const res = await req.query(query);
  return res.recordset.length > 0;
}

/**
 * Thêm mới 1 gói tập.
 */
async function create({ name, duration_days, price, description, is_active = 1 }, tx = null) {
  const req = await getRequest(tx);
  const res = await req
    .input('name', sql.NVarChar(100), name)
    .input('duration_days', sql.Int, duration_days)
    .input('price', sql.Decimal(12, 2), price)
    .input('description', sql.NVarChar(255), description)
    .input('is_active', sql.Bit, is_active)
    .query(`
      INSERT INTO membership_plans (name, duration_days, price, description, is_active)
      OUTPUT INSERTED.*
      VALUES (@name, @duration_days, @price, @description, @is_active)
    `);
  return res.recordset[0];
}

/**
 * Cập nhật thông tin gói tập (chỉ thay đổi is_active nếu được truyền rõ).
 */
async function updateById(id, { name, duration_days, price, description, is_active }, tx = null) {
  const req = await getRequest(tx);
  req
    .input('id', sql.Int, id)
    .input('name', sql.NVarChar(100), name)
    .input('duration_days', sql.Int, duration_days)
    .input('price', sql.Decimal(12, 2), price)
    .input('description', sql.NVarChar(255), description);

  const setClauses = [
    'name = @name',
    'duration_days = @duration_days',
    'price = @price',
    'description = @description',
    'updated_at = SYSDATETIME()'
  ];

  if (is_active !== undefined) {
    req.input('is_active', sql.Bit, is_active);
    setClauses.push('is_active = @is_active');
  }

  const res = await req.query(`
    UPDATE membership_plans
    SET ${setClauses.join(', ')}
    OUTPUT INSERTED.*
    WHERE id = @id
  `);
  return res.recordset[0] || null;
}

/**
 * Đảo trạng thái kinh doanh gói tập (1 <-> 0).
 */
async function toggleStatus(id, tx = null) {
  const req = await getRequest(tx);
  const res = await req
    .input('id', sql.Int, id)
    .query(`
      UPDATE membership_plans
      SET is_active = CASE WHEN is_active = 1 THEN 0 ELSE 1 END,
          updated_at = SYSDATETIME()
      OUTPUT INSERTED.*
      WHERE id = @id
    `);
  return res.recordset[0] || null;
}

/**
 * Đếm số hợp đồng đang tham chiếu tới gói tập để quyết định Hard hay Soft Delete.
 */
async function countMembershipsByPlanId(planId, tx = null) {
  const req = await getRequest(tx);
  const res = await req
    .input('plan_id', sql.Int, planId)
    .query('SELECT COUNT(*) AS total FROM memberships WHERE membership_plan_id = @plan_id');
  return Number(res.recordset[0]?.total || 0);
}

/**
 * Chuyển gói tập sang ngừng kinh doanh (soft-delete).
 */
async function softDeactivate(id, tx = null) {
  const req = await getRequest(tx);
  const res = await req
    .input('id', sql.Int, id)
    .query(`
      UPDATE membership_plans
      SET is_active = 0, updated_at = SYSDATETIME()
      OUTPUT INSERTED.*
      WHERE id = @id
    `);
  return res.recordset[0] || null;
}

/**
 * Xóa vĩnh viễn gói tập chưa từng có hợp đồng nào sử dụng.
 */
async function deleteById(id, tx = null) {
  const req = await getRequest(tx);
  const res = await req
    .input('id', sql.Int, id)
    .query(`
      DELETE FROM membership_plans
      OUTPUT DELETED.*
      WHERE id = @id
    `);
  return res.recordset[0] || null;
}

module.exports = {
  findAll,
  findById,
  existsByName,
  create,
  updateById,
  toggleStatus,
  countMembershipsByPlanId,
  softDeactivate,
  deleteById
};
