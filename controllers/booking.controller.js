// ============================================================================
// TẦNG CONTROLLER: TRAINING BOOKINGS (CRUD ĐẶT LỊCH TẬP PT 1-ON-1)
// ============================================================================

const bookingService = require('../services/booking.service');
const { getBody, parsePositiveIntId } = require('../utils/routeHelpers');

async function create(req, res) {
  const created = await bookingService.createBooking(req.user, getBody(req));
  return res.status(201).json({
    success: true,
    message: 'Đặt lịch tập với Huấn luyện viên thành công',
    data: created
  });
}

async function list(req, res) {
  const { rows, pagination } = await bookingService.listBookings(req.user, req.query);
  return res.status(200).json({
    success: true,
    data: rows,
    pagination
  });
}

async function getById(req, res) {
  const bookingId = parsePositiveIntId(req.params.id, 'Mã lịch đặt');
  const booking = await bookingService.getBookingById(bookingId, req.user);
  return res.status(200).json({
    success: true,
    data: booking
  });
}

async function update(req, res) {
  const bookingId = parsePositiveIntId(req.params.id, 'Mã lịch đặt');
  const updated = await bookingService.updateBooking(bookingId, getBody(req));
  return res.status(200).json({
    success: true,
    message: 'Cập nhật lịch đặt PT thành công',
    data: updated
  });
}

async function complete(req, res) {
  const bookingId = parsePositiveIntId(req.params.id, 'Mã lịch đặt');
  const updated = await bookingService.completeBooking(bookingId, req.user);
  return res.status(200).json({
    success: true,
    message: 'Đã xác nhận hoàn thành buổi tập PT',
    data: updated
  });
}

async function cancel(req, res) {
  const bookingId = parsePositiveIntId(req.params.id, 'Mã lịch đặt');
  const updated = await bookingService.cancelBooking(bookingId, req.user);
  return res.status(200).json({
    success: true,
    message: 'Hủy lịch hẹn thành công. Khung giờ đã được mở lại',
    data: updated
  });
}

async function remove(req, res) {
  const bookingId = parsePositiveIntId(req.params.id, 'Mã lịch đặt');
  const result = await bookingService.deleteBooking(bookingId, req.user);
  return res.status(200).json({
    success: true,
    message: result.released_slot
      ? 'Đã xóa lịch đặt PT và mở trống lại khung giờ của Huấn luyện viên'
      : 'Đã xóa bản ghi lịch đặt PT thành công',
    data: result
  });
}

module.exports = {
  create,
  list,
  getById,
  update,
  complete,
  cancel,
  remove
};
