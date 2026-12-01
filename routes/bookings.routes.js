// ============================================================================
// TẦNG ROUTE: TRAINING BOOKINGS (/api/bookings)
// Đặt lịch, hoàn thành, hủy lịch và CRUD quản lý lịch tập PT 1-on-1.
// ============================================================================

const express = require('express');
const bookingController = require('../controllers/booking.controller');
const { authenticateToken, requireRole } = require('../middlewares/auth');

const router = express.Router();

router.use(authenticateToken);

router.get('/my', bookingController.list);
router.get('/', requireRole('admin', 'trainer'), bookingController.list);
router.post('/', requireRole('member', 'admin'), bookingController.create);
router.get('/:id', bookingController.getById);
router.put('/:id', requireRole('admin'), bookingController.update);
router.patch('/:id/complete', requireRole('trainer', 'admin'), bookingController.complete);
router.patch('/:id/cancel', bookingController.cancel);
router.delete('/:id', bookingController.remove);

module.exports = router;
