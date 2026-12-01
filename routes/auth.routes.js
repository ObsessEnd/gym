// ============================================================================
// TẦNG ROUTE: AUTHENTICATION (/api/auth)
// Định tuyến đăng ký, đăng nhập và quản lý hồ sơ cá nhân.
// ============================================================================

const express = require('express');
const authController = require('../controllers/auth.controller');
const { authenticateToken } = require('../middlewares/auth');

const router = express.Router();

// Công khai (Public)
router.post('/register', authController.register);
router.post('/login', authController.login);

// Yêu cầu đăng nhập (Authenticated)
router.get('/profile', authenticateToken, authController.getProfile);
router.put('/profile', authenticateToken, authController.updateProfile);

module.exports = router;
