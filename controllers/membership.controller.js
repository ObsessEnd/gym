// ============================================================================
// TẦNG CONTROLLER: MEMBERSHIPS (CRUD HỢP ĐỒNG GÓI TẬP & GIA HẠN)
// ============================================================================

const membershipService = require('../services/membership.service');
const { getBody, parsePositiveIntId } = require('../utils/routeHelpers');

async function createOrRegister(req, res) {
  const outcome = await membershipService.registerOrCreateMembership(req.user, getBody(req));
  return res.status(201).json({
    success: true,
    message: outcome.is_renewal
      ? `Gia hạn gói tập thành công. Thời hạn mới nối tiếp từ ${outcome.membership.starts_on} đến ${outcome.membership.ends_on}.`
      : `Đăng ký gói tập [${outcome.plan_name}] thành công. Hạn dùng từ ${outcome.membership.starts_on} đến ${outcome.membership.ends_on}.`,
    data: outcome
  });
}

async function getMy(req, res) {
  const result = await membershipService.getMyMemberships(req.user.id);
  return res.status(200).json({
    success: true,
    data: result
  });
}

async function listAll(req, res) {
  const { rows, pagination } = await membershipService.listAllMemberships(req.query);
  return res.status(200).json({
    success: true,
    data: rows,
    pagination
  });
}

async function getById(req, res) {
  const membershipId = parsePositiveIntId(req.params.id, 'Mã hợp đồng');
  const contract = await membershipService.getMembershipById(membershipId, req.user);
  return res.status(200).json({
    success: true,
    data: contract
  });
}

async function update(req, res) {
  const membershipId = parsePositiveIntId(req.params.id, 'Mã hợp đồng');
  const updated = await membershipService.updateMembership(membershipId, getBody(req));
  return res.status(200).json({
    success: true,
    message: 'Cập nhật hợp đồng gói tập thành công',
    data: updated
  });
}

async function cancel(req, res) {
  const membershipId = parsePositiveIntId(req.params.id, 'Mã hợp đồng');
  const updated = await membershipService.cancelMembership(membershipId, req.user);
  return res.status(200).json({
    success: true,
    message: 'Đã hủy hợp đồng gói tập thành công',
    data: updated
  });
}

async function remove(req, res) {
  const membershipId = parsePositiveIntId(req.params.id, 'Mã hợp đồng');
  const result = await membershipService.deleteMembership(membershipId);
  return res.status(200).json({
    success: true,
    message:
      result.delete_mode === 'hard'
        ? 'Đã xóa vĩnh viễn hợp đồng chưa phát sinh lượt check-in'
        : 'Hợp đồng đã có lịch sử check-in nên được chuyển sang trạng thái cancelled (soft-delete)',
    data: result
  });
}

module.exports = {
  createOrRegister,
  getMy,
  listAll,
  getById,
  update,
  cancel,
  remove
};
