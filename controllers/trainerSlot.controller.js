// ============================================================================
// TẦNG CONTROLLER: TRAINER SLOTS (CRUD KHUNG GIỜ HUẤN LUYỆN VIÊN)
// ============================================================================

const trainerSlotService = require('../services/trainerSlot.service');
const { getBody, parsePositiveIntId } = require('../utils/routeHelpers');

async function list(req, res) {
  const rows = await trainerSlotService.listSlots(req.query);
  return res.status(200).json({
    success: true,
    total_count: rows.length,
    data: rows
  });
}

async function getById(req, res) {
  const slotId = parsePositiveIntId(req.params.id, 'Mã khung giờ');
  const slot = await trainerSlotService.getSlotById(slotId);
  return res.status(200).json({
    success: true,
    data: slot
  });
}

async function create(req, res) {
  const created = await trainerSlotService.createSlot(req.user, getBody(req));
  return res.status(201).json({
    success: true,
    message: 'Mở khung giờ làm việc mới thành công',
    data: created
  });
}

async function update(req, res) {
  const slotId = parsePositiveIntId(req.params.id, 'Mã khung giờ');
  const updated = await trainerSlotService.updateSlot(slotId, req.user, getBody(req));
  return res.status(200).json({
    success: true,
    message: 'Cập nhật khung giờ huấn luyện thành công',
    data: updated
  });
}

async function remove(req, res) {
  const slotId = parsePositiveIntId(req.params.id, 'Mã khung giờ');
  const result = await trainerSlotService.deleteSlot(slotId, req.user);
  return res.status(200).json({
    success: true,
    message:
      result.delete_mode === 'hard'
        ? 'Đã xóa vĩnh viễn khung giờ trống thành công'
        : 'Khung giờ đã có lịch sử đặt trước nên được chuyển sang đóng (ngừng nhận lịch)',
    data: result
  });
}

module.exports = {
  list,
  getById,
  create,
  update,
  remove
};
