// ============================================================================
// TẦNG CONTROLLER: AUTHENTICATION
// Nhận HTTP Request -> gọi authService -> trả JSON Response chuẩn.
// ============================================================================

const authService = require('../services/auth.service');
const { getBody } = require('../utils/routeHelpers');

async function register(req, res) {
  const result = await authService.registerMember(getBody(req));
  return res.status(201).json({
    success: true,
    message: 'Đăng ký tài khoản thành công',
    data: result
  });
}

async function login(req, res) {
  const result = await authService.login(getBody(req));
  return res.status(200).json({
    success: true,
    message: 'Đăng nhập thành công',
    data: result
  });
}

async function getProfile(req, res) {
  const user = await authService.getProfile(req.user.id);
  return res.status(200).json({
    success: true,
    data: user
  });
}

async function updateProfile(req, res) {
  const updated = await authService.updateProfile(req.user.id, getBody(req));
  return res.status(200).json({
    success: true,
    message: 'Cập nhật hồ sơ cá nhân thành công',
    data: updated
  });
}

module.exports = {
  register,
  login,
  getProfile,
  updateProfile
};
