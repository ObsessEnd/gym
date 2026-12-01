// ============================================================================
// TẦNG SERVICE: MEMBERSHIP PLAN (NGHIỆP VỤ QUẢN LÝ GÓI TẬP)
// Kiểm tra tên, thời hạn, giá bán, chống trùng tên và Smart Delete gói tập.
// ============================================================================

const { sql, poolPromise } = require('../config/db');
const planRepository = require('../repositories/plan.repository');
const { httpError, parsePagination, parseBooleanBit, withTransaction } = require('../utils/routeHelpers');

const MAX_PLAN_DURATION_DAYS = 3650;
const MAX_PLAN_PRICE = 1000000000;

/**
 * Kiểm tra và chuẩn hóa dữ liệu gói tập dùng chung cho Thêm (POST) và Sửa (PUT).
 */
function validatePlanInput(body, { defaultIsActive } = {}) {
  if (typeof body.name !== 'string') {
    throw httpError(400, 'Tên gói tập không hợp lệ');
  }
  const name = body.name.trim();
  if (name.length < 2 || name.length > 100) {
    throw httpError(400, 'Tên gói tập phải có độ dài từ 2 đến 100 ký tự');
  }

  let durationDays;
  if (typeof body.duration_days === 'number') {
    durationDays = Number.isInteger(body.duration_days) ? body.duration_days : NaN;
  } else if (typeof body.duration_days === 'string' && /^\d+$/.test(body.duration_days.trim())) {
    durationDays = Number(body.duration_days.trim());
  } else {
    durationDays = NaN;
  }

  if (!Number.isSafeInteger(durationDays) || durationDays < 1 || durationDays > MAX_PLAN_DURATION_DAYS) {
    throw httpError(400, `Thời hạn gói tập phải là số nguyên từ 1 đến ${MAX_PLAN_DURATION_DAYS} ngày`);
  }

  let parsedPrice;
  if (typeof body.price === 'number') {
    parsedPrice = body.price;
  } else if (typeof body.price === 'string' && body.price.trim() !== '') {
    parsedPrice = Number(body.price.trim());
  } else {
    parsedPrice = NaN;
  }

  if (!Number.isFinite(parsedPrice) || parsedPrice < 0 || parsedPrice > MAX_PLAN_PRICE) {
    throw httpError(400, `Giá gói tập phải là số hợp lệ từ 0 đến ${MAX_PLAN_PRICE.toLocaleString('en-US')} VNĐ`);
  }
  const price = Math.round(parsedPrice * 100) / 100;

  let description = null;
  if (body.description !== undefined && body.description !== null) {
    if (typeof body.description !== 'string') {
      throw httpError(400, 'Mô tả gói tập không hợp lệ');
    }
    const trimmedDesc = body.description.trim();
    if (trimmedDesc.length > 255) {
      throw httpError(400, 'Mô tả gói tập không được vượt quá 255 ký tự');
    }
    description = trimmedDesc === '' ? null : trimmedDesc;
  }

  const hasExplicitActive =
    Object.prototype.hasOwnProperty.call(body, 'is_active') &&
    body.is_active !== undefined &&
    body.is_active !== null &&
    body.is_active !== '';

  const isActive = hasExplicitActive ? parseBooleanBit(body.is_active) : defaultIsActive;

  return {
    name,
    duration_days: durationDays,
    price,
    description,
    is_active: isActive
  };
}

/**
 * Lấy danh sách gói tập có tìm kiếm, lọc trạng thái và phân trang.
 */
async function listPlans(query = {}) {
  const { page, limit, offset } = parsePagination(query, { defaultLimit: 10, maxLimit: 100 });
  const isActive = parseBooleanBit(query.is_active);

  let search = '';
  if (query.search !== undefined) {
    if (typeof query.search !== 'string') {
      throw httpError(400, 'Từ khóa tìm kiếm gói tập không hợp lệ');
    }
    search = query.search.trim();
  }

  const { rows, total } = await planRepository.findAll({ search, isActive, offset, limit });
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
 * Xem chi tiết 1 gói tập theo ID.
 */
async function getPlanById(planId) {
  const plan = await planRepository.findById(planId);
  if (!plan) {
    throw httpError(404, 'Không tìm thấy gói tập yêu cầu');
  }
  return plan;
}

/**
 * Tạo gói tập mới (chặn trùng tên 409).
 */
async function createPlan(body) {
  const planInput = validatePlanInput(body, { defaultIsActive: 1 });
  if (await planRepository.existsByName(planInput.name)) {
    throw httpError(409, 'Tên gói tập này đã tồn tại trong hệ thống');
  }

  try {
    return await planRepository.create(planInput);
  } catch (err) {
    if (err && (err.number === 2627 || err.number === 2601)) {
      throw httpError(409, 'Tên gói tập này đã tồn tại trong hệ thống');
    }
    throw err;
  }
}

/**
 * Cập nhật gói tập (giữ nguyên is_active nếu client không truyền).
 */
async function updatePlan(planId, body) {
  const planInput = validatePlanInput(body, { defaultIsActive: undefined });
  if (await planRepository.existsByName(planInput.name, planId)) {
    throw httpError(409, 'Tên gói tập này đã tồn tại trong hệ thống');
  }

  let updated;
  try {
    updated = await planRepository.updateById(planId, planInput);
  } catch (err) {
    if (err && (err.number === 2627 || err.number === 2601)) {
      throw httpError(409, 'Tên gói tập này đã tồn tại trong hệ thống');
    }
    throw err;
  }

  if (!updated) {
    throw httpError(404, 'Không tìm thấy gói tập để cập nhật');
  }
  return updated;
}

/**
 * Bật/tắt trạng thái kinh doanh gói tập.
 */
async function togglePlanStatus(planId) {
  const updated = await planRepository.toggleStatus(planId);
  if (!updated) {
    throw httpError(404, 'Không tìm thấy gói tập');
  }
  return updated;
}

/**
 * Smart Delete gói tập:
 * - Chưa có hội viên nào từng mua -> Xóa vĩnh viễn khỏi DB (Hard Delete).
 * - Đã có hợp đồng tham chiếu -> Chuyển sang ngừng kinh doanh (is_active = 0) để bảo toàn lịch sử doanh thu.
 */
async function deletePlan(planId) {
  const pool = await poolPromise;
  return withTransaction(sql, pool, async (tx) => {
    const existing = await planRepository.findById(planId, tx);
    if (!existing) {
      throw httpError(404, 'Không tìm thấy gói tập cần xóa');
    }

    const refCount = await planRepository.countMembershipsByPlanId(planId, tx);
    if (refCount === 0) {
      const hardDeleted = await planRepository.deleteById(planId, tx);
      return {
        delete_mode: 'hard',
        reference_count: 0,
        record: hardDeleted
      };
    }

    const softDisabled = await planRepository.softDeactivate(planId, tx);
    return {
      delete_mode: 'soft',
      reference_count: refCount,
      record: softDisabled
    };
  });
}

module.exports = {
  listPlans,
  getPlanById,
  createPlan,
  updatePlan,
  togglePlanStatus,
  deletePlan
};
