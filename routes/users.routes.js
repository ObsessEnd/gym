// ============================================================================
// TẦNG ROUTE: USERS (/api/users)
// CRUD quản lý tài khoản người dùng (Quản trị viên quản lý; User tự xem được chính mình).
// ============================================================================

const express = require('express');
const userController = require('../controllers/user.controller');
const { authenticateToken, requireRole } = require('../middlewares/auth');

const router = express.Router();

router.use(authenticateToken);

router.get('/', requireRole('admin'), userController.list);
router.get('/:id', userController.getById);
router.post('/', requireRole('admin'), userController.create);
router.put('/:id', requireRole('admin'), userController.update);
router.patch('/:id/toggle-status', requireRole('admin'), userController.toggleStatus);
router.delete('/:id', requireRole('admin'), userController.remove);

module.exports = router;
