// ============================================================================
// TẦNG CONTROLLER: MEMBERSHIP PLANS (CRUD DANH MỤC GÓI TẬP)
// ============================================================================

const planService = require('../services/plan.service');
const { getBody, parsePositiveIntId } = require('../utils/routeHelpers');

async function list(req, res) {
  const { rows, pagination } = await planService.listPlans(req.query);
  return res.status(200).json({
    success: true,
    data: rows,
    pagination
  });
}

async function getById(req, res) {
  const planId = parsePositiveIntId(req.params.id, 'Mã gói tập');
  const plan = await planService.getPlanById(planId);
  return res.status(200).json({
    success: true,
    data: plan
  });
}

async function create(req, res) {
  const created = await planService.createPlan(getBody(req));
  return res.status(201).json({
    success: true,
    message: 'Thêm gói tập mới thành công',
    data: created
  });
}

async function update(req, res) {
  const planId = parsePositiveIntId(req.params.id, 'Mã gói tập');
  const updated = await planService.updatePlan(planId, getBody(req));
  return res.status(200).json({
    success: true,
    message: 'Cập nhật thông tin gói tập thành công',
    data: updated
  });
}

async function toggleStatus(req, res) {
  const planId = parsePositiveIntId(req.params.id, 'Mã gói tập');
  const updated = await planService.togglePlanStatus(planId);
  const statusText = updated.is_active ? 'Kích hoạt kinh doanh' : 'Ngừng kinh doanh';
  return res.status(200).json({
    success: true,
    message: `Đã ${statusText} gói tập [${updated.name}] thành công`,
    data: updated
  });
}

async function remove(req, res) {
  const planId = parsePositiveIntId(req.params.id, 'Mã gói tập');
  const result = await planService.deletePlan(planId);
  return res.status(200).json({
    success: true,
    message:
      result.delete_mode === 'hard'
        ? 'Đã xóa vĩnh viễn gói tập chưa phát sinh hợp đồng'
        : 'Gói tập đã có hợp đồng tham chiếu nên được chuyển sang ngừng kinh doanh (soft-delete)',
    data: result
  });
}

module.exports = {
  list,
  getById,
  create,
  update,
  toggleStatus,
  remove
};
