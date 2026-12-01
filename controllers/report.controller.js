// ============================================================================
// TẦNG CONTROLLER: REPORTS (BÁO CÁO & THỐNG KÊ DÀNH CHO QUẢN TRỊ VIÊN)
// ============================================================================

const reportService = require('../services/report.service');

async function overview(_req, res) {
  const data = await reportService.getOverviewReport();
  return res.status(200).json({
    success: true,
    data
  });
}

async function expiringSoon(req, res) {
  const report = await reportService.getExpiringSoonReport(req.query);
  return res.status(200).json({
    success: true,
    days: report.days,
    total_count: report.total_count,
    summary: report.summary,
    data: report.rows
  });
}

async function revenue(req, res) {
  const report = await reportService.getRevenueReport(req.query);
  return res.status(200).json({
    success: true,
    data: report
  });
}

async function checkinsStats(req, res) {
  const report = await reportService.getCheckinsStatsReport(req.query);
  return res.status(200).json({
    success: true,
    data: report
  });
}

module.exports = {
  overview,
  expiringSoon,
  revenue,
  checkinsStats
};
