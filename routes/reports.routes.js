// ============================================================================
// TẦNG ROUTE: REPORTS (/api/reports)
// Toàn bộ endpoint thống kê & KPI đều yêu cầu tài khoản Quản trị viên (admin).
// ============================================================================

const express = require('express');
const reportController = require('../controllers/report.controller');
const { authenticateToken, requireRole } = require('../middlewares/auth');

const router = express.Router();

router.use(authenticateToken, requireRole('admin'));

router.get('/overview', reportController.overview);
router.get('/expiring-soon', reportController.expiringSoon);
router.get('/revenue', reportController.revenue);
router.get('/checkins-stats', reportController.checkinsStats);

module.exports = router;
