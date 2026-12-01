// ============================================================================
// TẦNG ROUTE: MEMBERSHIPS (/api/memberships)
// Lưu ý thứ tự route: khai báo các đường dẫn tĩnh (/my, /admin/all, /register) TRƯỚC /:id.
// ============================================================================

const express = require('express');
const membershipController = require('../controllers/membership.controller');
const { authenticateToken, requireRole } = require('../middlewares/auth');

const router = express.Router();

router.use(authenticateToken);

// Đường dẫn tĩnh trước /:id
router.get('/my', membershipController.getMy);
router.get('/admin/all', requireRole('admin'), membershipController.listAll);
router.post('/register', requireRole('member'), membershipController.createOrRegister);

// Chuẩn RESTful CRUD đầy đủ
router.get('/', requireRole('admin'), membershipController.listAll);
router.post('/', requireRole('member', 'admin'), membershipController.createOrRegister);
router.get('/:id', membershipController.getById);
router.put('/:id', requireRole('admin'), membershipController.update);
router.patch('/:id/cancel', membershipController.cancel);
router.delete('/:id', requireRole('admin'), membershipController.remove);

module.exports = router;
