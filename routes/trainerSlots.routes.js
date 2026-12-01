// ============================================================================
// TẦNG ROUTE: TRAINER SLOTS (/api/trainer-slots)
// Công khai xem khung giờ rảnh; Trainer / Admin Thêm, Sửa, Smart Delete.
// ============================================================================

const express = require('express');
const trainerSlotController = require('../controllers/trainerSlot.controller');
const { authenticateToken, requireRole } = require('../middlewares/auth');

const router = express.Router();

router.get('/', trainerSlotController.list);
router.get('/:id', trainerSlotController.getById);

router.post('/', authenticateToken, requireRole('trainer', 'admin'), trainerSlotController.create);
router.put('/:id', authenticateToken, requireRole('trainer', 'admin'), trainerSlotController.update);
router.delete('/:id', authenticateToken, requireRole('trainer', 'admin'), trainerSlotController.remove);

module.exports = router;
