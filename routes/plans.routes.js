// ============================================================================
// TẦNG ROUTE: MEMBERSHIP PLANS (/api/plans)
// Public xem gói tập; Chỉ Admin được Thêm / Sửa / Bật tắt / Smart Delete.
// ============================================================================

const express = require('express');
const planController = require('../controllers/plan.controller');
const { authenticateToken, requireRole } = require('../middlewares/auth');

const router = express.Router();

// Công khai danh mục gói tập
router.get('/', planController.list);
router.get('/:id', planController.getById);

// Quản trị gói tập (Chỉ Admin)
router.post('/', authenticateToken, requireRole('admin'), planController.create);
router.put('/:id', authenticateToken, requireRole('admin'), planController.update);
router.patch('/:id/toggle-status', authenticateToken, requireRole('admin'), planController.toggleStatus);
router.delete('/:id', authenticateToken, requireRole('admin'), planController.remove);

module.exports = router;
