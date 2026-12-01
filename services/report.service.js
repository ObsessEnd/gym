// ============================================================================
// TẦNG SERVICE: REPORT (NGHIỆP VỤ TỔNG HỢP BÁO CÁO & KPI QUẢN TRỊ)
// Parse bộ lọc ngày tháng và định dạng dữ liệu thống kê cho Dashboard/Postman.
// ============================================================================

const reportRepository = require('../repositories/report.repository');
const {
  httpError,
  parsePositiveIntId,
  parseLocalDateOnly,
  formatLocalDate,
  addDaysLocal
} = require('../utils/routeHelpers');

const MAX_EXPIRING_DAYS = 90;
const DEFAULT_EXPIRING_DAYS = 7;
const DEFAULT_CHECKINS_DAYS = 7;

/**
 * Parse cặp bộ lọc ngày ?from=YYYY-MM-DD&to=YYYY-MM-DD (hoặc mặc định N ngày gần nhất).
 */
function parseDateRange(query = {}, defaultLastDays = null) {
  const rawFrom = query.from !== undefined ? String(query.from).trim() : '';
  const rawTo = query.to !== undefined ? String(query.to).trim() : '';

  let fromDate = rawFrom !== '' ? parseLocalDateOnly(rawFrom, 'Ngày bắt đầu (from)') : null;
  let toDate = rawTo !== '' ? parseLocalDateOnly(rawTo, 'Ngày kết thúc (to)') : null;

  if (defaultLastDays !== null) {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);

    if (!fromDate && !toDate) {
      toDate = today;
      fromDate = addDaysLocal(today, -(defaultLastDays - 1));
    } else if (fromDate && !toDate) {
      toDate = fromDate > today ? fromDate : today;
    } else if (!fromDate && toDate) {
      fromDate = addDaysLocal(toDate, -(defaultLastDays - 1));
    }
  }

  if (fromDate && toDate && fromDate.getTime() > toDate.getTime()) {
    throw httpError(400, 'Ngày bắt đầu (from) không được lớn hơn ngày kết thúc (to)');
  }

  return { fromDate, toDate };
}

/**
 * Báo cáo 1: Danh sách hội viên sắp hết hạn trong vòng @days ngày tới.
 */
async function getExpiringSoonReport(query = {}) {
  let days = DEFAULT_EXPIRING_DAYS;
  if (query.days !== undefined && String(query.days).trim() !== '') {
    days = parsePositiveIntId(query.days, 'Số ngày cảnh báo (days)');
    if (days > MAX_EXPIRING_DAYS) {
      throw httpError(400, `Số ngày cảnh báo (days) không được vượt quá ${MAX_EXPIRING_DAYS}`);
    }
  }

  const [rawRows, activeMembersCount] = await Promise.all([
    reportRepository.findExpiringSoonMemberships(days),
    reportRepository.countActiveMembersToday()
  ]);

  const rows = rawRows.map((row) => ({
    ...row,
    starts_on: formatLocalDate(row.starts_on),
    ends_on: formatLocalDate(row.ends_on)
  }));

  return {
    days,
    total_count: rows.length,
    summary: {
      expiring_count: rows.length,
      active_members_count: activeMembersCount
    },
    rows
  };
}

/**
 * Báo cáo 2: Tổng hợp doanh thu theo gói tập & theo tháng (không tính hợp đồng cancelled).
 */
async function getRevenueReport(query = {}) {
  const { fromDate, toDate } = parseDateRange(query, null);
  const { summaryRow, byPlan, byMonth, activeMembersCount } = await reportRepository.getRevenueStats({
    fromDate,
    toDate
  });

  const cancelledCount = Number(summaryRow.cancelled_count || 0);
  const cancelledAmount = Number(summaryRow.cancelled_amount || 0);

  return {
    range: {
      from: fromDate ? formatLocalDate(fromDate) : null,
      to: toDate ? formatLocalDate(toDate) : null
    },
    summary: {
      total_revenue: Number(summaryRow.total_revenue || 0),
      total_transactions: Number(summaryRow.total_transactions || 0),
      active_members_count: activeMembersCount,
      cancelled_count: cancelledCount,
      cancelled_amount: cancelledAmount
    },
    cancelled: {
      count: cancelledCount,
      amount: cancelledAmount
    },
    by_plan: byPlan,
    by_month: byMonth
  };
}

/**
 * Báo cáo 3: Thống kê tần suất check-in theo ngày và khung giờ cao điểm.
 */
async function getCheckinsStatsReport(query = {}) {
  const { fromDate, toDate } = parseDateRange(query, DEFAULT_CHECKINS_DAYS);
  const { summaryRow, byDate, byHour } = await reportRepository.getCheckinsStats({ fromDate, toDate });

  return {
    range: {
      from: formatLocalDate(fromDate),
      to: formatLocalDate(toDate)
    },
    total_checkins: Number(summaryRow.total_checkins || 0),
    unique_members: Number(summaryRow.unique_members || 0),
    by_date: byDate.map((row) => ({
      ...row,
      checkin_date: formatLocalDate(row.checkin_date)
    })),
    by_hour: byHour
  };
}

/**
 * Báo cáo 4: Các chỉ số KPI tổng quan của toàn phòng tập.
 */
async function getOverviewReport() {
  const stats = await reportRepository.getOverviewStats();
  return {
    active_member_accounts: Number(stats.active_member_accounts || 0),
    active_trainers: Number(stats.active_trainers || 0),
    active_plans: Number(stats.active_plans || 0),
    members_with_valid_plan: Number(stats.members_with_valid_plan || 0),
    today_checkins: Number(stats.today_checkins || 0),
    upcoming_pt_bookings: Number(stats.upcoming_pt_bookings || 0),
    lifetime_revenue: Number(stats.lifetime_revenue || 0)
  };
}

module.exports = {
  getExpiringSoonReport,
  getRevenueReport,
  getCheckinsStatsReport,
  getOverviewReport
};
