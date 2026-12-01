// ============================================================================
// TẦNG SERVICE: MEMBERSHIP (NGHIỆP VỤ HỢP ĐỒNG GÓI TẬP & GIA HẠN NỐI NGÀY)
// Xử lý đăng ký/gia hạn trong Transaction UPDLOCK, tra cứu, sửa, hủy & Smart Delete.
// ============================================================================

const { sql, poolPromise } = require('../config/db');
const membershipRepository = require('../repositories/membership.repository');
const planRepository = require('../repositories/plan.repository');
const userRepository = require('../repositories/user.repository');
const {
  httpError,
  parsePositiveIntId,
  parsePagination,
  parseLocalDateOnly,
  formatLocalDate,
  addDaysLocal,
  withTransaction,
  ensureOwnerOrAdmin
} = require('../utils/routeHelpers');

const ALLOWED_STATUSES = ['active', 'expired', 'cancelled'];
const MAX_PAID_AMOUNT = 1000000000;

/**
 * Chuẩn hóa hai cột ngày starts_on và ends_on sang YYYY-MM-DD trước khi trả JSON.
 */
function formatMembershipDates(row) {
  if (!row) return row;
  return {
    ...row,
    starts_on: formatLocalDate(row.starts_on),
    ends_on: formatLocalDate(row.ends_on)
  };
}

/**
 * Đăng ký mới hoặc gia hạn nối tiếp gói tập cho hội viên (Member tự mua hoặc Admin tạo hộ).
 */
async function registerOrCreateMembership(currentUser, body) {
  const planId = parsePositiveIntId(body.membership_plan_id, 'Mã gói tập (membership_plan_id)');

  let targetUserId = currentUser.id;
  if (currentUser.role === 'admin') {
    if (body.user_id !== undefined && body.user_id !== null && String(body.user_id).trim() !== '') {
      targetUserId = parsePositiveIntId(body.user_id, 'Mã hội viên (user_id)');
    } else {
      throw httpError(400, 'Quản trị viên tạo hợp đồng cần truyền mã hội viên (user_id)');
    }
  }

  const pool = await poolPromise;
  return withTransaction(sql, pool, async (tx) => {
    if (currentUser.role === 'admin') {
      const targetUser = await userRepository.findByIdWithLock(targetUserId, tx);
      if (!targetUser) {
        throw httpError(404, 'Không tìm thấy hội viên trong hệ thống');
      }
      if (targetUser.role !== 'member') {
        throw httpError(400, 'Chỉ có thể gán hợp đồng gói tập cho tài khoản có vai trò member');
      }
      if (!targetUser.is_active) {
        throw httpError(400, 'Tài khoản hội viên này hiện đang ngừng hoạt động');
      }
    }

    const plan = await planRepository.findById(planId, tx);
    if (!plan) {
      throw httpError(404, 'Gói tập không tồn tại trong hệ thống');
    }
    if (!plan.is_active) {
      throw httpError(400, 'Gói tập này hiện đã ngừng kinh doanh, không thể đăng ký');
    }

    // Khóa các hợp đồng còn hạn để tránh nối ngày bị trùng khi bấm gửi 2 lần song song
    const { max_ends_on: maxEndsOn, today_date: todayDate } =
      await membershipRepository.findMaxActiveEndsOnWithLock(targetUserId, tx);

    const isRenewal = Boolean(maxEndsOn);
    const startsOnDate = isRenewal ? addDaysLocal(maxEndsOn, 1) : addDaysLocal(todayDate, 0);
    const endsOnDate = addDaysLocal(startsOnDate, plan.duration_days - 1);

    const created = await membershipRepository.create(
      {
        user_id: targetUserId,
        membership_plan_id: plan.id,
        starts_on: startsOnDate,
        ends_on: endsOnDate,
        paid_amount: plan.price,
        status: 'active'
      },
      tx
    );

    return {
      membership: formatMembershipDates(created),
      plan_name: plan.name,
      is_renewal: isRenewal
    };
  });
}

/**
 * Lấy gói đang hiệu lực hôm nay + toàn bộ lịch sử gói của tài khoản đang đăng nhập.
 */
async function getMyMemberships(userId) {
  const rows = await membershipRepository.findHistoryByUserId(userId);
  const todayStr = rows.length > 0 ? formatLocalDate(rows[0].today_date) : formatLocalDate(new Date());
  const history = rows.map(({ today_date: _today, ...row }) => formatMembershipDates(row));

  const futureEligible = history
    .filter((m) => m.status === 'active' && m.ends_on >= todayStr)
    .sort((a, b) => a.starts_on.localeCompare(b.starts_on) || a.id - b.id);

  // Ưu tiên gói đang chạy hôm nay trước gói gia hạn nằm ở tương lai
  const activeNow = futureEligible.find((m) => m.starts_on <= todayStr && m.ends_on >= todayStr);
  return {
    active_membership: activeNow || futureEligible[0] || null,
    history
  };
}

/**
 * Admin tra cứu toàn bộ hợp đồng (lọc theo status, user_id, search + phân trang).
 */
async function listAllMemberships(query = {}) {
  const { page, limit, offset } = parsePagination(query, { defaultLimit: 50, maxLimit: 100 });

  let statusFilter = '';
  if (query.status !== undefined && String(query.status).trim() !== '') {
    if (typeof query.status !== 'string') {
      throw httpError(400, 'Tham số trạng thái không hợp lệ');
    }
    statusFilter = query.status.trim().toLowerCase();
    if (!ALLOWED_STATUSES.includes(statusFilter)) {
      throw httpError(400, 'Trạng thái hợp đồng chỉ nhận: active, expired hoặc cancelled');
    }
  }

  let userId = null;
  if (query.user_id !== undefined && String(query.user_id).trim() !== '') {
    userId = parsePositiveIntId(query.user_id, 'Mã hội viên (user_id)');
  }

  let search = '';
  if (query.search !== undefined) {
    if (typeof query.search !== 'string') {
      throw httpError(400, 'Từ khóa tìm kiếm không hợp lệ');
    }
    search = query.search.trim();
  }

  const { rows, total } = await membershipRepository.findAll({
    status: statusFilter,
    userId,
    search,
    offset,
    limit
  });

  return {
    rows: rows.map(formatMembershipDates),
    pagination: {
      total,
      page,
      limit,
      totalPages: total === 0 ? 0 : Math.ceil(total / limit)
    }
  };
}

/**
 * Xem chi tiết 1 hợp đồng theo ID (chủ thẻ hoặc Admin).
 */
async function getMembershipById(membershipId, currentUser) {
  const contract = await membershipRepository.findDetailedById(membershipId);
  if (!contract) {
    throw httpError(404, 'Không tìm thấy hợp đồng gói tập');
  }
  ensureOwnerOrAdmin(currentUser, contract.user_id, 'Bạn không có quyền xem hợp đồng thẻ của hội viên khác');
  return formatMembershipDates(contract);
}

/**
 * Admin cập nhật thông tin hợp đồng (gói tập, ngày hiệu lực, số tiền thu, trạng thái).
 */
async function updateMembership(membershipId, body) {
  const pool = await poolPromise;
  return withTransaction(sql, pool, async (tx) => {
    const existing = await membershipRepository.findByIdWithLock(membershipId, tx);
    if (!existing) {
      throw httpError(404, 'Không tìm thấy hợp đồng gói tập để cập nhật');
    }

    let planId = existing.membership_plan_id;
    if (body.membership_plan_id !== undefined) {
      planId = parsePositiveIntId(body.membership_plan_id, 'Mã gói tập (membership_plan_id)');
      const plan = await planRepository.findById(planId, tx);
      if (!plan) {
        throw httpError(404, 'Gói tập tham chiếu không tồn tại');
      }
    }

    const startsOn =
      body.starts_on !== undefined
        ? parseLocalDateOnly(body.starts_on, 'Ngày bắt đầu (starts_on)')
        : addDaysLocal(existing.starts_on, 0);

    const endsOn =
      body.ends_on !== undefined
        ? parseLocalDateOnly(body.ends_on, 'Ngày kết thúc (ends_on)')
        : addDaysLocal(existing.ends_on, 0);

    if (endsOn.getTime() < startsOn.getTime()) {
      throw httpError(400, 'Ngày kết thúc (ends_on) không được nhỏ hơn ngày bắt đầu (starts_on)');
    }

    let paidAmount = Number(existing.paid_amount);
    if (body.paid_amount !== undefined) {
      const parsed = typeof body.paid_amount === 'number'
        ? body.paid_amount
        : Number(String(body.paid_amount).trim());
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > MAX_PAID_AMOUNT) {
        throw httpError(400, 'Số tiền thanh toán (paid_amount) không hợp lệ');
      }
      paidAmount = Math.round(parsed * 100) / 100;
    }

    let status = existing.status;
    if (body.status !== undefined) {
      if (typeof body.status !== 'string') {
        throw httpError(400, 'Trạng thái hợp đồng không hợp lệ');
      }
      status = body.status.trim().toLowerCase();
      if (!ALLOWED_STATUSES.includes(status)) {
        throw httpError(400, 'Trạng thái hợp đồng chỉ nhận: active, expired hoặc cancelled');
      }
    }

    await membershipRepository.updateById(
      membershipId,
      {
        membership_plan_id: planId,
        starts_on: startsOn,
        ends_on: endsOn,
        paid_amount: paidAmount,
        status
      },
      tx
    );

    const updatedDetailed = await membershipRepository.findDetailedById(membershipId, tx);
    return formatMembershipDates(updatedDetailed);
  });
}

/**
 * Hủy hợp đồng còn hiệu lực (Chủ thẻ hoặc Admin).
 */
async function cancelMembership(membershipId, currentUser) {
  const pool = await poolPromise;
  return withTransaction(sql, pool, async (tx) => {
    const contract = await membershipRepository.findByIdWithLock(membershipId, tx);
    if (!contract) {
      throw httpError(404, 'Không tìm thấy hợp đồng gói tập');
    }

    ensureOwnerOrAdmin(currentUser, contract.user_id, 'Bạn không có quyền hủy hợp đồng thẻ của hội viên khác');

    if (contract.status === 'cancelled') {
      throw httpError(400, 'Hợp đồng này đã được hủy trước đó');
    }

    const endsOnStr = formatLocalDate(contract.ends_on);
    const todayStr = formatLocalDate(contract.today_date);
    if (contract.status === 'expired' || endsOnStr < todayStr) {
      throw httpError(400, 'Không thể hủy hợp đồng gói tập đã hết hạn');
    }

    const updated = await membershipRepository.updateById(membershipId, { status: 'cancelled' }, tx);
    return formatMembershipDates(updated);
  });
}

/**
 * Smart Delete hợp đồng:
 * - Chưa phát sinh lượt check-in nào -> Xóa vĩnh viễn khỏi DB (Hard Delete).
 * - Đã có lịch sử check-in -> Hủy hợp đồng mềm (status = 'cancelled') để giữ nhật ký vào cổng.
 */
async function deleteMembership(membershipId) {
  const pool = await poolPromise;
  return withTransaction(sql, pool, async (tx) => {
    const contract = await membershipRepository.findByIdWithLock(membershipId, tx);
    if (!contract) {
      throw httpError(404, 'Không tìm thấy hợp đồng cần xóa');
    }

    const checkinCount = await membershipRepository.countCheckinsByMembershipId(membershipId, tx);
    if (checkinCount === 0) {
      const hardDeleted = await membershipRepository.deleteById(membershipId, tx);
      return {
        delete_mode: 'hard',
        reference_count: 0,
        record: formatMembershipDates(hardDeleted)
      };
    }

    const softCancelled = await membershipRepository.updateById(membershipId, { status: 'cancelled' }, tx);
    return {
      delete_mode: 'soft',
      reference_count: checkinCount,
      record: formatMembershipDates(softCancelled)
    };
  });
}

module.exports = {
  ALLOWED_STATUSES,
  formatMembershipDates,
  registerOrCreateMembership,
  getMyMemberships,
  listAllMemberships,
  getMembershipById,
  updateMembership,
  cancelMembership,
  deleteMembership
};
