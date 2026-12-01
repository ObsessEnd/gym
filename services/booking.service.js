// ============================================================================
// TẦNG SERVICE: TRAINING BOOKING (NGHIỆP VỤ ĐẶT LỊCH HUẤN LUYỆN VIÊN 1-ON-1)
// Dùng Transaction UPDLOCK/HOLDLOCK + Filtered Unique Index chống đặt trùng ca.
// ============================================================================

const { sql, poolPromise } = require('../config/db');
const bookingRepository = require('../repositories/booking.repository');
const trainerSlotRepository = require('../repositories/trainerSlot.repository');
const membershipRepository = require('../repositories/membership.repository');
const userRepository = require('../repositories/user.repository');
const {
  httpError,
  parsePositiveIntId,
  parsePagination,
  withTransaction,
  ensureOwnerOrAdmin
} = require('../utils/routeHelpers');

const ALLOWED_BOOKING_STATUSES = ['pending', 'confirmed', 'completed', 'cancelled'];

/**
 * Kiểm tra slot đích có hợp lệ và còn trống cho hội viên đặt hay không (dùng chung cho POST & PUT).
 */
async function assertSlotBookableForMember(tx, slotId, memberId, excludeBookingId = null) {
  const slot = await trainerSlotRepository.findByIdWithLock(slotId, tx);
  if (!slot) {
    throw httpError(404, 'Khung giờ này không tồn tại');
  }
  if (Number(slot.trainer_id) === Number(memberId)) {
    throw httpError(400, 'Không thể đặt khung giờ của chính tài khoản mình');
  }
  if (!slot.trainer_active) {
    throw httpError(400, 'Huấn luyện viên của khung giờ này hiện đang ngừng hoạt động');
  }
  if (Number(slot.seconds_until_start) <= 0) {
    throw httpError(400, 'Không thể đặt lịch cho khung giờ đã bắt đầu hoặc đã qua');
  }
  if (!slot.is_available) {
    throw httpError(409, 'Khung giờ này vừa có người khác đặt hoặc đã đóng. Vui lòng chọn khung giờ khác');
  }

  const slotBusy = await bookingRepository.existsActiveForSlotWithLock(slot.id, excludeBookingId, tx);
  if (slotBusy) {
    throw httpError(409, 'Khung giờ này đã có lịch đặt hiệu lực');
  }

  const memberOverlap = await bookingRepository.existsMemberTimeOverlapWithLock(
    {
      memberId,
      startTime: slot.starts_at,
      endTime: slot.ends_at,
      excludeBookingId
    },
    tx
  );
  if (memberOverlap) {
    throw httpError(409, 'Hội viên đã có một lịch tập PT khác trùng vào khoảng thời gian này');
  }

  return slot;
}

/**
 * Đặt lịch tập PT 1-on-1 (Hội viên tự đặt, hoặc Admin đặt hộ bằng cách truyền member_id).
 */
async function createBooking(currentUser, body) {
  const slotId = parsePositiveIntId(body.trainer_slot_id, 'Mã khung giờ (trainer_slot_id)');

  let memberId = currentUser.id;
  if (currentUser.role === 'admin') {
    if (body.member_id !== undefined && body.member_id !== null && String(body.member_id).trim() !== '') {
      memberId = parsePositiveIntId(body.member_id, 'Mã hội viên (member_id)');
    } else {
      throw httpError(400, 'Quản trị viên đặt lịch hộ cần truyền mã hội viên (member_id)');
    }
  }

  const pool = await poolPromise;
  try {
    return await withTransaction(sql, pool, async (tx) => {
      if (currentUser.role === 'admin') {
        const targetMember = await userRepository.findByIdWithLock(memberId, tx);
        if (!targetMember) {
          throw httpError(404, 'Không tìm thấy hội viên trong hệ thống');
        }
        if (targetMember.role !== 'member' || !targetMember.is_active) {
          throw httpError(400, 'Tài khoản được chọn phải là hội viên đang hoạt động');
        }
      }

      // Kiểm tra hội viên có gói tập đang hiệu lực ngay hôm nay không
      const activeMembership = await membershipRepository.findActiveContractTodayWithLock(memberId, tx);
      if (!activeMembership) {
        throw httpError(403, 'Hội viên cần có gói tập đang còn hiệu lực để đặt lịch với Huấn luyện viên');
      }

      const slot = await assertSlotBookableForMember(tx, slotId, memberId);
      const createdBooking = await bookingRepository.create(
        { member_id: memberId, trainer_slot_id: slot.id, status: 'confirmed' },
        tx
      );
      await trainerSlotRepository.setAvailability(slot.id, false, tx);

      return bookingRepository.findDetailedById(createdBooking.id, tx);
    });
  } catch (err) {
    if (err && (err.number === 2601 || err.number === 2627)) {
      throw httpError(409, 'Khung giờ này vừa có người khác đặt. Vui lòng chọn khung giờ khác');
    }
    throw err;
  }
}

/**
 * Xác nhận hoàn thành buổi tập PT (Trainer sở hữu ca hoặc Admin).
 */
async function completeBooking(bookingId, currentUser) {
  const pool = await poolPromise;
  return withTransaction(sql, pool, async (tx) => {
    const booking = await bookingRepository.findByIdWithSlotLock(bookingId, tx);
    if (!booking) {
      throw httpError(404, 'Không tìm thấy thông tin lịch đặt');
    }

    ensureOwnerOrAdmin(currentUser, booking.trainer_id, 'Bạn không có quyền hoàn thành lịch hẹn của Huấn luyện viên khác');

    if (booking.status === 'completed') {
      throw httpError(400, 'Lịch hẹn này đã được đánh dấu hoàn thành trước đó');
    }
    if (booking.status === 'cancelled') {
      throw httpError(400, 'Không thể hoàn thành lịch hẹn đã bị hủy');
    }
    if (!['pending', 'confirmed'].includes(booking.status)) {
      throw httpError(400, 'Trạng thái lịch hẹn không hợp lệ để hoàn thành');
    }

    await bookingRepository.updateById(booking.id, { status: 'completed' }, tx);
    return bookingRepository.findDetailedById(booking.id, tx);
  });
}

/**
 * Hủy lịch tập PT và mở lại khung giờ trống nếu buổi tập chưa diễn ra.
 */
async function cancelBooking(bookingId, currentUser) {
  const pool = await poolPromise;
  return withTransaction(sql, pool, async (tx) => {
    const booking = await bookingRepository.findByIdWithSlotLock(bookingId, tx);
    if (!booking) {
      throw httpError(404, 'Không tìm thấy thông tin lịch đặt');
    }

    const isAllowed =
      currentUser.role === 'admin' ||
      Number(booking.member_id) === Number(currentUser.id) ||
      Number(booking.trainer_id) === Number(currentUser.id);

    if (!isAllowed) {
      throw httpError(403, 'Bạn không có quyền hủy lịch hẹn này');
    }
    if (booking.status === 'cancelled') {
      throw httpError(400, 'Lịch hẹn này đã bị hủy trước đó');
    }
    if (booking.status === 'completed') {
      throw httpError(400, 'Không thể hủy buổi tập đã hoàn thành');
    }
    if (Number(booking.seconds_until_start) <= 0) {
      throw httpError(400, 'Không thể hủy lịch hẹn đã bắt đầu hoặc đã qua');
    }

    await bookingRepository.updateById(booking.id, { status: 'cancelled' }, tx);
    await trainerSlotRepository.setAvailability(booking.trainer_slot_id, true, tx);
    return bookingRepository.findDetailedById(booking.id, tx);
  });
}

/**
 * Lấy danh sách lịch đặt PT (tự động khoanh vùng quyền theo role: member/trainer/admin).
 */
async function listBookings(currentUser, query = {}) {
  const { page, limit, offset } = parsePagination(query, { defaultLimit: 20, maxLimit: 100 });
  const rawStatus = query.status !== undefined ? String(query.status).trim().toLowerCase() : '';

  if (rawStatus !== '' && !ALLOWED_BOOKING_STATUSES.includes(rawStatus)) {
    throw httpError(400, 'Trạng thái lọc lịch đặt không hợp lệ');
  }

  const memberId =
    query.member_id !== undefined && String(query.member_id).trim() !== ''
      ? parsePositiveIntId(query.member_id, 'Mã hội viên (member_id)')
      : null;

  const trainerId =
    query.trainer_id !== undefined && String(query.trainer_id).trim() !== ''
      ? parsePositiveIntId(query.trainer_id, 'Mã huấn luyện viên (trainer_id)')
      : null;

  const { rows, total } = await bookingRepository.findAllByRoleScope({
    viewerRole: currentUser.role,
    viewerId: currentUser.id,
    status: rawStatus,
    memberId,
    trainerId,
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
 * Xem chi tiết 1 lịch đặt PT (chỉ Member đặt, Trainer dạy hoặc Admin được xem).
 */
async function getBookingById(bookingId, currentUser) {
  const booking = await bookingRepository.findDetailedById(bookingId);
  if (!booking) {
    throw httpError(404, 'Không tìm thấy thông tin lịch đặt');
  }

  const isParticipant =
    currentUser.role === 'admin' ||
    Number(booking.member_id) === Number(currentUser.id) ||
    Number(booking.trainer_id) === Number(currentUser.id);

  if (!isParticipant) {
    throw httpError(403, 'Bạn không có quyền xem thông tin lịch hẹn này');
  }
  return booking;
}

/**
 * Admin cập nhật/dời lịch đặt PT (đổi trainer_slot_id hoặc cập nhật trạng thái) có giải phóng slot cũ.
 */
async function updateBooking(bookingId, body) {
  const pool = await poolPromise;
  try {
    return await withTransaction(sql, pool, async (tx) => {
      const existing = await bookingRepository.findByIdWithSlotLock(bookingId, tx);
      if (!existing) {
        throw httpError(404, 'Không tìm thấy thông tin lịch đặt để cập nhật');
      }

      let nextStatus = existing.status;
      if (body.status !== undefined) {
        if (typeof body.status !== 'string') {
          throw httpError(400, 'Trạng thái lịch đặt không hợp lệ');
        }
        nextStatus = body.status.trim().toLowerCase();
      }

      if (!ALLOWED_BOOKING_STATUSES.includes(nextStatus)) {
        throw httpError(400, 'Trạng thái lịch đặt chỉ nhận: pending, confirmed, completed hoặc cancelled');
      }

      const nextSlotId =
        body.trainer_slot_id !== undefined
          ? parsePositiveIntId(body.trainer_slot_id, 'Mã khung giờ mới (trainer_slot_id)')
          : existing.trainer_slot_id;

      const isSlotChanged = nextSlotId !== existing.trainer_slot_id;
      const isNextActive = ['pending', 'confirmed'].includes(nextStatus);
      const wasActive = ['pending', 'confirmed'].includes(existing.status);

      // Nếu chuyển sang slot mới hoặc chuyển từ cancelled -> active thì phải khóa và kiểm tra slot đích
      if (isNextActive && (isSlotChanged || !wasActive)) {
        await assertSlotBookableForMember(tx, nextSlotId, existing.member_id, existing.id);
      }

      await bookingRepository.updateById(
        existing.id,
        { trainer_slot_id: nextSlotId, status: nextStatus },
        tx
      );

      // Giải phóng slot cũ nếu đã dời sang slot khác hoặc chuyển trạng thái sang cancelled
      if (isSlotChanged && wasActive) {
        await trainerSlotRepository.setAvailability(existing.trainer_slot_id, true, tx);
      }
      if (!isSlotChanged && existing.status !== 'cancelled' && nextStatus === 'cancelled') {
        await trainerSlotRepository.setAvailability(existing.trainer_slot_id, true, tx);
      }
      if (isNextActive && (isSlotChanged || !wasActive)) {
        await trainerSlotRepository.setAvailability(nextSlotId, false, tx);
      }

      return bookingRepository.findDetailedById(existing.id, tx);
    });
  } catch (err) {
    if (err && (err.number === 2601 || err.number === 2627)) {
      throw httpError(409, 'Khung giờ mục tiêu vừa có lịch đặt hiệu lực khác');
    }
    throw err;
  }
}

/**
 * Xóa lịch đặt PT (giải phóng lại slot nếu lịch chưa hoàn thành/chưa hủy, cấm xóa buổi tập đã completed).
 */
async function deleteBooking(bookingId, currentUser) {
  const pool = await poolPromise;
  return withTransaction(sql, pool, async (tx) => {
    const existing = await bookingRepository.findByIdWithSlotLock(bookingId, tx);
    if (!existing) {
      throw httpError(404, 'Không tìm thấy lịch đặt cần xóa');
    }

    const isAllowed =
      currentUser.role === 'admin' ||
      Number(existing.member_id) === Number(currentUser.id) ||
      Number(existing.trainer_id) === Number(currentUser.id);

    if (!isAllowed) {
      throw httpError(403, 'Bạn không có quyền xóa lịch hẹn này');
    }

    if (existing.status === 'completed') {
      throw httpError(400, 'Không thể xóa lịch sử buổi tập đã hoàn thành');
    }

    const deleted = await bookingRepository.deleteById(existing.id, tx);
    const wasActive = ['pending', 'confirmed'].includes(existing.status);
    if (wasActive) {
      await trainerSlotRepository.setAvailability(existing.trainer_slot_id, true, tx);
    }

    return {
      delete_mode: 'hard',
      released_slot: wasActive,
      record: deleted
    };
  });
}

module.exports = {
  ALLOWED_BOOKING_STATUSES,
  createBooking,
  completeBooking,
  cancelBooking,
  listBookings,
  getBookingById,
  updateBooking,
  deleteBooking
};
