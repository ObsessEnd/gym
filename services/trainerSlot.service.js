// ============================================================================
// TẦNG SERVICE: TRAINER SLOT (NGHIỆP VỤ QUẢN LÝ KHUNG GIỜ HUẤN LUYỆN VIÊN)
// Hỗ trợ mở slot, kiểm tra trùng ca với UPDLOCK, sửa giờ an toàn & Smart Delete.
// ============================================================================

const { sql, poolPromise } = require('../config/db');
const trainerSlotRepository = require('../repositories/trainerSlot.repository');
const userRepository = require('../repositories/user.repository');
const {
  httpError,
  parsePositiveIntId,
  parseBooleanBit,
  parseLocalDateOnly,
  parseLocalDateTimeInput,
  formatLocalDate,
  withTransaction,
  ensureOwnerOrAdmin
} = require('../utils/routeHelpers');

const MIN_SLOT_MINUTES = 30;
const MAX_SLOT_MINUTES = 240;

/**
 * Chuẩn hóa cặp thời gian từ { starts_at, ends_at } hoặc { slot_date, start_time, end_time }.
 */
function parseSlotTimeRange(body) {
  const hasIsoPair =
    body.starts_at !== undefined &&
    String(body.starts_at).trim() !== '' &&
    body.ends_at !== undefined &&
    String(body.ends_at).trim() !== '';

  const hasSplitFields =
    body.slot_date !== undefined &&
    String(body.slot_date).trim() !== '' &&
    body.start_time !== undefined &&
    String(body.start_time).trim() !== '' &&
    body.end_time !== undefined &&
    String(body.end_time).trim() !== '';

  let startTime;
  let endTime;

  if (hasIsoPair) {
    startTime = parseLocalDateTimeInput(body.starts_at, 'Thời gian bắt đầu');
    endTime = parseLocalDateTimeInput(body.ends_at, 'Thời gian kết thúc');
  } else if (hasSplitFields) {
    const dateObj = parseLocalDateOnly(body.slot_date, 'Ngày huấn luyện');
    const dateStr = formatLocalDate(dateObj);
    const startRaw = String(body.start_time).trim();
    const endRaw = String(body.end_time).trim();
    const timeRegex = /^(\d{2}):(\d{2})(?::(\d{2}))?$/;

    if (!timeRegex.test(startRaw) || !timeRegex.test(endRaw)) {
      throw httpError(400, 'Định dạng giờ bắt đầu/kết thúc phải là HH:mm');
    }

    startTime = parseLocalDateTimeInput(`${dateStr}T${startRaw}`, 'Thời gian bắt đầu');
    endTime = parseLocalDateTimeInput(`${dateStr}T${endRaw}`, 'Thời gian kết thúc');
  } else {
    throw httpError(400, 'Vui lòng cung cấp đầy đủ thời gian bắt đầu và kết thúc khung giờ');
  }

  if (startTime.getTime() <= Date.now()) {
    throw httpError(400, 'Không thể thiết lập khung giờ huấn luyện trong quá khứ');
  }

  const durationMinutes = (endTime.getTime() - startTime.getTime()) / 60000;
  if (durationMinutes <= 0) {
    throw httpError(400, 'Thời gian kết thúc phải lớn hơn thời gian bắt đầu');
  }
  if (durationMinutes < MIN_SLOT_MINUTES || durationMinutes > MAX_SLOT_MINUTES) {
    throw httpError(400, `Thời lượng ca huấn luyện phải từ ${MIN_SLOT_MINUTES} đến ${MAX_SLOT_MINUTES} phút`);
  }

  return { startTime, endTime };
}

/**
 * Liệt kê danh sách khung giờ HLV (lọc trainer_id, date, available_only).
 */
async function listSlots(query = {}) {
  const rawTrainerId = query.trainer_id !== undefined ? String(query.trainer_id).trim() : '';
  const rawDate = query.date !== undefined ? String(query.date).trim() : '';

  const trainerId = rawTrainerId !== '' ? parsePositiveIntId(rawTrainerId, 'Mã huấn luyện viên (trainer_id)') : null;
  const dayStart = rawDate !== '' ? parseLocalDateOnly(rawDate, 'Ngày tập (date)') : null;
  const availableOnly = parseBooleanBit(query.available_only, 0);

  return trainerSlotRepository.findAll({ trainerId, dayStart, availableOnly });
}

/**
 * Xem chi tiết 1 khung giờ HLV.
 */
async function getSlotById(slotId) {
  const slot = await trainerSlotRepository.findDetailedById(slotId);
  if (!slot) {
    throw httpError(404, 'Không tìm thấy khung giờ huấn luyện này');
  }
  return slot;
}

/**
 * Mở khung giờ làm việc mới (Trainer mở cho chính mình; Admin cần chỉ định trainer_id).
 */
async function createSlot(currentUser, body) {
  let trainerId;
  if (currentUser.role === 'trainer') {
    trainerId = currentUser.id;
  } else {
    if (body.trainer_id === undefined || body.trainer_id === null || String(body.trainer_id).trim() === '') {
      throw httpError(400, 'Vui lòng cung cấp mã Huấn luyện viên (trainer_id)');
    }
    trainerId = parsePositiveIntId(body.trainer_id, 'Mã huấn luyện viên (trainer_id)');
  }

  const { startTime, endTime } = parseSlotTimeRange(body);

  const pool = await poolPromise;
  return withTransaction(sql, pool, async (tx) => {
    const trainer = await userRepository.findByIdWithLock(trainerId, tx);
    if (!trainer) {
      throw httpError(404, 'Không tìm thấy Huấn luyện viên trong hệ thống');
    }
    if (trainer.role !== 'trainer') {
      throw httpError(400, 'Tài khoản được chọn không có vai trò Huấn luyện viên');
    }
    if (!trainer.is_active) {
      throw httpError(400, 'Tài khoản Huấn luyện viên hiện đang ngừng hoạt động');
    }

    const hasOverlap = await trainerSlotRepository.existsOverlapWithLock(
      { trainerId, startTime, endTime },
      tx
    );
    if (hasOverlap) {
      throw httpError(409, 'Huấn luyện viên đã có một khung giờ làm việc khác trùng vào khoảng thời gian này');
    }

    const created = await trainerSlotRepository.create(
      { trainer_id: trainerId, starts_at: startTime, ends_at: endTime, is_available: 1 },
      tx
    );

    return {
      ...created,
      trainer_name: trainer.full_name
    };
  });
}

/**
 * Cập nhật khung giờ làm việc (Trainer sở hữu ca hoặc Admin).
 * Không cho phép đổi giờ nếu ca đang có học viên đặt lịch hiệu lực (pending/confirmed).
 */
async function updateSlot(slotId, currentUser, body) {
  const pool = await poolPromise;
  return withTransaction(sql, pool, async (tx) => {
    const slot = await trainerSlotRepository.findByIdWithLock(slotId, tx);
    if (!slot) {
      throw httpError(404, 'Không tìm thấy khung giờ cần cập nhật');
    }

    ensureOwnerOrAdmin(currentUser, slot.trainer_id, 'Bạn không có quyền chỉnh sửa khung giờ của Huấn luyện viên khác');

    const { activeCount } = await trainerSlotRepository.countBookingsBySlotIdWithLock(slotId, tx);

    const hasTimePayload =
      body.starts_at !== undefined ||
      body.ends_at !== undefined ||
      body.slot_date !== undefined ||
      body.start_time !== undefined ||
      body.end_time !== undefined;

    const updateFields = {};

    if (hasTimePayload) {
      if (activeCount > 0) {
        throw httpError(409, 'Không thể đổi thời gian vì khung giờ đang có học viên đặt lịch hiệu lực');
      }
      const { startTime, endTime } = parseSlotTimeRange(body);
      const hasOverlap = await trainerSlotRepository.existsOverlapWithLock(
        { trainerId: slot.trainer_id, startTime, endTime, excludeId: slotId },
        tx
      );
      if (hasOverlap) {
        throw httpError(409, 'Thời gian mới bị trùng với một khung giờ khác của Huấn luyện viên này');
      }
      updateFields.starts_at = startTime;
      updateFields.ends_at = endTime;
    }

    if (body.is_available !== undefined) {
      const requestedBit = parseBooleanBit(body.is_available);
      if (activeCount > 0 && requestedBit === 1) {
        throw httpError(409, 'Khung giờ đang có lịch hẹn hiệu lực nên không thể mở trống thủ công');
      }
      updateFields.is_available = requestedBit;
    }

    if (Object.keys(updateFields).length === 0) {
      throw httpError(400, 'Vui lòng cung cấp thời gian mới hoặc trạng thái is_available cần cập nhật');
    }

    await trainerSlotRepository.updateById(slotId, updateFields, tx);
    return trainerSlotRepository.findDetailedById(slotId, tx);
  });
}

/**
 * Smart Delete khung giờ HLV:
 * - Đang có lịch đặt hiệu lực (pending/confirmed) -> Chặn 409 Conflict để không hủy ngang buổi tập đã hẹn.
 * - Chưa từng có bất kỳ lịch đặt nào -> Xóa vĩnh viễn (Hard Delete).
 * - Đã có lịch sử buổi tập cũ (completed/cancelled) -> Đóng trạng thái (is_available = 0) để giữ toàn vẹn FK.
 */
async function deleteSlot(slotId, currentUser) {
  const pool = await poolPromise;
  return withTransaction(sql, pool, async (tx) => {
    const slot = await trainerSlotRepository.findByIdWithLock(slotId, tx);
    if (!slot) {
      throw httpError(404, 'Không tìm thấy khung giờ này');
    }

    ensureOwnerOrAdmin(currentUser, slot.trainer_id, 'Bạn không có quyền xóa khung giờ của Huấn luyện viên khác');

    const { activeCount, totalCount } = await trainerSlotRepository.countBookingsBySlotIdWithLock(slotId, tx);
    if (activeCount > 0) {
      throw httpError(409, 'Không thể xóa khung giờ đang có lịch hẹn hiệu lực. Vui lòng hủy lịch hẹn trước');
    }

    if (totalCount === 0) {
      const deleted = await trainerSlotRepository.deleteById(slotId, tx);
      return {
        delete_mode: 'hard',
        reference_count: 0,
        record: deleted
      };
    }

    await trainerSlotRepository.setAvailability(slotId, false, tx);
    const closedSlot = await trainerSlotRepository.findDetailedById(slotId, tx);
    return {
      delete_mode: 'soft',
      reference_count: totalCount,
      record: closedSlot
    };
  });
}

module.exports = {
  listSlots,
  getSlotById,
  createSlot,
  updateSlot,
  deleteSlot
};
