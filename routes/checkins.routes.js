// ============================================================================
// TẦNG ROUTE: CHECKINS (/api/checkins)
// Khai báo /my và /history trước /:id để tránh xung đột tham số động.
// ============================================================================

const express = require('express');
const checkinController = require('../controllers/checkin.controller');
const { authenticateToken, requireRole } = require('../middlewares/auth');

const router = express.Router();

router.use(authenticateToken);

router.get('/my', checkinController.getMy);
router.get('/history', requireRole('admin', 'trainer'), checkinController.listHistory);

router.get('/', requireRole('admin', 'trainer'), checkinController.listHistory);
router.post('/', requireRole('admin', 'trainer'), checkinController.create);
router.get('/:id', checkinController.getById);
router.put('/:id', requireRole('admin'), checkinController.update);
router.delete('/:id', requireRole('admin'), checkinController.remove);

module.exports = router;
