// ============================================================================
// TẦNG CONTROLLER: USERS (QUẢN LÝ TÀI KHOẢN CRUD)
// Chỉ làm nhiệm vụ parse HTTP params/body và trả JSON Response; nghiệp vụ nằm ở userService.
// ============================================================================

const userService = require('../services/user.service');
const { getBody, parsePositiveIntId } = require('../utils/routeHelpers');

async function list(req, res) {
  const { rows, pagination } = await userService.listUsers(req.query);
  return res.status(200).json({
    success: true,
    data: rows,
    pagination
  });
}

async function getById(req, res) {
  const userId = parsePositiveIntId(req.params.id, 'Mã tài khoản');
  const user = await userService.getUserById(userId, req.user);
  return res.status(200).json({
    success: true,
    data: user
  });
}

async function create(req, res) {
  const created = await userService.createUser(getBody(req));
  return res.status(201).json({
    success: true,
    message: 'Tạo tài khoản mới thành công',
    data: created
  });
}

async function update(req, res) {
  const userId = parsePositiveIntId(req.params.id, 'Mã tài khoản');
  const updated = await userService.updateUser(userId, getBody(req), req.user);
  return res.status(200).json({
    success: true,
    message: 'Cập nhật thông tin tài khoản thành công',
    data: updated
  });
}

async function toggleStatus(req, res) {
  const userId = parsePositiveIntId(req.params.id, 'Mã tài khoản');
  const updated = await userService.toggleUserStatus(userId, req.user);
  const statusText = updated.is_active ? 'Mở khóa hoạt động' : 'Vô hiệu hóa';
  return res.status(200).json({
    success: true,
    message: `Đã ${statusText} tài khoản [${updated.full_name}] thành công`,
    data: updated
  });
}

async function remove(req, res) {
  const userId = parsePositiveIntId(req.params.id, 'Mã tài khoản');
  const result = await userService.deleteUser(userId, req.user);
  return res.status(200).json({
    success: true,
    message:
      result.delete_mode === 'hard'
        ? 'Đã xóa vĩnh viễn tài khoản khỏi hệ thống'
        : 'Tài khoản đã phát sinh dữ liệu lịch sử nên được chuyển sang ngừng hoạt động (soft-delete)',
    data: result
  });
}

module.exports = {
  list,
  getById,
  create,
  update,
  toggleStatus,
  remove
};
