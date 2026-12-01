// ============================================================================
// TẦNG CONTROLLER: CHECKINS (QUÉT THẺ CHECK-IN & QUẢN LÝ NHẬT KÝ RA VÀO)
// ============================================================================

const checkinService = require('../services/checkin.service');
const { getBody, parsePositiveIntId } = require('../utils/routeHelpers');

async function create(req, res) {
  const payload = await checkinService.performCheckin(getBody(req));
  return res.status(201).json({
    success: true,
    message: `CHECK-IN THÀNH CÔNG! Chào mừng hội viên [${payload.member_name}]`,
    data: payload
  });
}

async function getMy(req, res) {
  const { rows, pagination } = await checkinService.getMyCheckins(req.user.id, req.query);
  return res.status(200).json({
    success: true,
    data: rows,
    pagination
  });
}

async function listHistory(req, res) {
  const { rows, pagination } = await checkinService.listAllCheckins(req.query);
  return res.status(200).json({
    success: true,
    data: rows,
    pagination
  });
}

async function getById(req, res) {
  const checkinId = parsePositiveIntId(req.params.id, 'Mã lượt check-in');
  const row = await checkinService.getCheckinById(checkinId, req.user);
  return res.status(200).json({
    success: true,
    data: row
  });
}

async function update(req, res) {
  const checkinId = parsePositiveIntId(req.params.id, 'Mã lượt check-in');
  const updated = await checkinService.updateCheckin(checkinId, getBody(req));
  return res.status(200).json({
    success: true,
    message: 'Cập nhật bản ghi check-in thành công',
    data: updated
  });
}

async function remove(req, res) {
  const checkinId = parsePositiveIntId(req.params.id, 'Mã lượt check-in');
  const result = await checkinService.deleteCheckin(checkinId);
  return res.status(200).json({
    success: true,
    message: 'Đã xóa bản ghi check-in thành công',
    data: result
  });
}

module.exports = {
  create,
  getMy,
  listHistory,
  getById,
  update,
  remove
};
