// ============================================================================
// TẦNG SERVICE: CHECKIN (NGHIỆP VỤ QUÉT THẺ / MÃ QR VÀO PHÒNG TẬP)
// Hỗ trợ nhận dạng EG-2309-{id} | EG-{id} | ID | Email, kiểm tra gói & chống spam 30p.
// ============================================================================

const { sql, poolPromise } = require('../config/db');
const checkinRepository = require('../repositories/checkin.repository');
const membershipRepository = require('../repositories/membership.repository');
const userRepository = require('../repositories/user.repository');
const {
  httpError,
  EMAIL_REGEX,
  parsePositiveIntId,
  tryParsePositiveIntId,
  parsePagination,
  parseLocalDateOnly,
  parseLocalDateTimeInput,
  formatLocalDate,
  withTransaction
} = require('../utils/routeHelpers');

const CHECKIN_COOLDOWN_SECONDS = 30 * 60; // 30 phút giữa 2 lần check-in liên tiếp

/**
 * Chuẩn hóa đầu vào quét thẻ: hỗ trợ EG-2309-{id}, EG-{id}, ID số hoặc Email.
 */
function parseMemberIdentifier(rawInput) {
  const trimmed = rawInput !== undefined && rawInput !== null ? String(rawInput).trim() : '';
  if (!trimmed) {
    throw httpError(400, 'Vui lòng cung cấp Mã hội viên hoặc Email của hội viên');
  }

  const cardMatch = /^EG-(?:2309-)?(\d+)$/i.exec(trimmed);
  if (cardMatch) {
    const id = tryParsePositiveIntId(cardMatch[1]);
    if (!id) throw httpError(400, 'Mã thẻ hội viên không hợp lệ');
    return { type: 'id', value: id };
  }

  if (/^EG-/i.test(trimmed)) {
    throw httpError(400, 'Mã thẻ hội viên không hợp lệ');
  }

  if (/^\d+$/.test(trimmed)) {
    const id = tryParsePositiveIntId(trimmed);
    if (!id) throw httpError(400, 'Mã hội viên không hợp lệ');
    return { type: 'id', value: id };
  }

  const normalizedEmail = trimmed.toLowerCase();
  if (normalizedEmail.length > 100 || !EMAIL_REGEX.test(normalizedEmail)) {
    throw httpError(400, 'Định dạng Mã hội viên hoặc Email không hợp lệ');
  }
  return { type: 'email', value: normalizedEmail };
}

/**
 * Xây dựng thông báo từ chối check-in chính xác nguyên nhân (chưa tới ngày / chưa mua / đã hủy / hết hạn).
 */
async function buildCheckinRejectionError(tx, member) {
  const futureContract = await membershipRepository.findNearestFutureContract(member.id, tx);
  if (futureContract) {
    return httpError(
      403,
      `TỪ CHỐI CHECK-IN: Gói tập [${futureContract.plan_name}] của hội viên chỉ có hiệu lực từ ngày ${formatLocalDate(futureContract.starts_on)}.`,
      { member_name: member.full_name, reason: 'not_started' }
    );
  }

  const latest = await membershipRepository.findLatestContract(member.id, tx);
  if (!latest) {
    return httpError(403, 'TỪ CHỐI CHECK-IN: Hội viên chưa đăng ký gói tập nào.', {
      member_name: member.full_name,
      reason: 'no_plan'
    });
  }

  if (latest.status === 'cancelled') {
    return httpError(
      403,
      'TỪ CHỐI CHECK-IN: Hợp đồng gói tập gần nhất của hội viên đã bị hủy. Vui lòng đăng ký gói tập mới.',
      { member_name: member.full_name, reason: 'cancelled' }
    );
  }

  return httpError(
    403,
    `TỪ CHỐI CHECK-IN: Gói tập của hội viên đã hết hạn vào ngày ${formatLocalDate(latest.ends_on)}. Vui lòng gia hạn trước khi vào phòng tập.`,
    { member_name: member.full_name, reason: 'expired' }
  );
}

/**
 * Thực hiện check-in cho hội viên (Admin / Trainer thao tác tại quầy).
 */
async function performCheckin(body) {
  const rawIdentifier = body.email_or_id !== undefined ? body.email_or_id : body.member_id;
  const identifier = parseMemberIdentifier(rawIdentifier);

  const pool = await poolPromise;
  return withTransaction(sql, pool, async (tx) => {
    const member =
      identifier.type === 'id'
        ? await userRepository.findByIdWithLock(identifier.value, tx)
        : await userRepository.findByEmailWithLock(identifier.value, tx);

    if (!member) {
      throw httpError(404, 'Không tìm thấy thông tin hội viên trong hệ thống');
    }
    if (member.role !== 'member') {
      throw httpError(400, 'Tài khoản này không thuộc vai trò hội viên', {
        member_name: member.full_name,
        reason: 'invalid_role'
      });
    }
    if (!member.is_active) {
      throw httpError(403, `Hội viên [${member.full_name}] đã bị ngừng hoạt động tài khoản`, {
        member_name: member.full_name,
        reason: 'inactive_account'
      });
    }

    const validMembership = await membershipRepository.findActiveContractTodayWithLock(member.id, tx);
    if (!validMembership) {
      throw await buildCheckinRejectionError(tx, member);
    }

    const recentCheckin = await checkinRepository.findRecentWithinCooldownWithLock(member.id, tx);
    if (recentCheckin) {
      const secondsSince = Number(recentCheckin.seconds_since || 0);
      const waitMinutes = Math.max(1, Math.ceil((CHECKIN_COOLDOWN_SECONDS - secondsSince) / 60));
      throw httpError(
        429,
        `Hội viên [${member.full_name}] vừa check-in gần đây. Vui lòng thử lại sau khoảng ${waitMinutes} phút.`,
        {
          member_name: member.full_name,
          reason: 'cooldown',
          retry_after_minutes: waitMinutes
        }
      );
    }

    const newCheckin = await checkinRepository.create({ membership_id: validMembership.membership_id }, tx);
    return {
      checkin_id: newCheckin.id,
      membership_id: newCheckin.membership_id,
      member_id: member.id,
      member_name: member.full_name,
      plan_name: validMembership.plan_name,
      starts_on: formatLocalDate(validMembership.starts_on),
      ends_on: formatLocalDate(validMembership.ends_on),
      days_remaining: validMembership.days_remaining,
      checked_at: newCheckin.checked_at
    };
  });
}

/**
 * Lịch sử check-in cá nhân của tài khoản đang đăng nhập.
 */
async function getMyCheckins(userId, query = {}) {
  const { page, limit, offset } = parsePagination(query, { defaultLimit: 15, maxLimit: 100 });
  const { rows, total } = await checkinRepository.findByUserId({ userId, offset, limit });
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
 * Toàn bộ lịch sử check-in phòng tập (Admin / Trainer), lọc ngày & hội viên.
 */
async function listAllCheckins(query = {}) {
  const { page, limit, offset } = parsePagination(query, { defaultLimit: 15, maxLimit: 100 });
  const rawDate = query.date !== undefined ? String(query.date).trim() : '';
  const rawMemberId = query.member_id !== undefined ? String(query.member_id).trim() : '';

  const dayStart = rawDate !== '' ? parseLocalDateOnly(rawDate, 'Ngày check-in') : null;
  const memberId = rawMemberId !== '' ? parsePositiveIntId(rawMemberId, 'Mã hội viên (member_id)') : null;

  const { rows, total } = await checkinRepository.findAll({ dayStart, memberId, offset, limit });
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
 * Xem chi tiết 1 lượt check-in (Admin/Trainer xem tất cả; Member chỉ xem lượt của chính mình).
 */
async function getCheckinById(checkinId, currentUser) {
  const row = await checkinRepository.findDetailedById(checkinId);
  if (!row) {
    throw httpError(404, 'Không tìm thấy bản ghi check-in');
  }
  if (currentUser.role === 'member' && Number(row.member_id) !== Number(currentUser.id)) {
    throw httpError(403, 'Bạn không có quyền xem lượt check-in của hội viên khác');
  }
  return row;
}

/**
 * Admin hiệu chỉnh bản ghi check-in (đổi hợp đồng tham chiếu hoặc thời điểm checked_at).
 */
async function updateCheckin(checkinId, body) {
  const pool = await poolPromise;
  return withTransaction(sql, pool, async (tx) => {
    const existing = await checkinRepository.findDetailedById(checkinId, tx);
    if (!existing) {
      throw httpError(404, 'Không tìm thấy bản ghi check-in để cập nhật');
    }

    const updateFields = {};
    if (body.membership_id !== undefined) {
      const targetMembershipId = parsePositiveIntId(body.membership_id, 'Mã hợp đồng (membership_id)');
      const contract = await membershipRepository.findByIdWithLock(targetMembershipId, tx);
      if (!contract) {
        throw httpError(404, 'Hợp đồng tham chiếu không tồn tại trong hệ thống');
      }
      updateFields.membership_id = targetMembershipId;
    }

    if (body.checked_at !== undefined) {
      updateFields.checked_at = parseLocalDateTimeInput(body.checked_at, 'Thời gian check-in (checked_at)');
    }

    if (Object.keys(updateFields).length === 0) {
      throw httpError(400, 'Vui lòng truyền ít nhất một trường cần cập nhật (membership_id hoặc checked_at)');
    }

    await checkinRepository.updateById(checkinId, updateFields, tx);
    return checkinRepository.findDetailedById(checkinId, tx);
  });
}

/**
 * Admin xóa 1 bản ghi check-in (Hard Delete vì bảng lá không có khóa ngoại con).
 */
async function deleteCheckin(checkinId) {
  const deleted = await checkinRepository.deleteById(checkinId);
  if (!deleted) {
    throw httpError(404, 'Không tìm thấy bản ghi check-in cần xóa');
  }
  return {
    delete_mode: 'hard',
    record: deleted
  };
}

module.exports = {
  performCheckin,
  getMyCheckins,
  listAllCheckins,
  getCheckinById,
  updateCheckin,
  deleteCheckin
};
