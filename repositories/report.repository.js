// ============================================================================
// TẦNG REPOSITORY: REPORT (THỐNG KÊ BÁO CÁO PHÒNG TẬP)
// Truy vấn tổng hợp hội viên sắp hết hạn, doanh thu và tần suất check-in.
// ============================================================================

const { sql, getRequest } = require('../config/db');

/**
 * Gắn điều kiện lọc khoảng thời gian SARGable cho cột DATETIME2.
 */
function appendDateRangeFilter(req, columnSql, fromDate, toDate) {
  let clause = '';
  if (fromDate) {
    clause += ` AND ${columnSql} >= @fromStart`;
    req.input('fromStart', sql.DateTime2, fromDate);
  }
  if (toDate) {
    clause += ` AND ${columnSql} < DATEADD(day, 1, @toStart)`;
    req.input('toStart', sql.DateTime2, toDate);
  }
  return clause;
}

/**
 * Đếm số hội viên duy nhất đang có gói tập active hiệu lực hôm nay.
 */
async function countActiveMembersToday() {
  const req = await getRequest();
  const res = await req.query(`
    SELECT COUNT(DISTINCT user_id) AS active_members_count
    FROM memberships
    WHERE status = 'active'
      AND starts_on <= CAST(SYSDATETIME() AS DATE)
      AND ends_on >= CAST(SYSDATETIME() AS DATE)
  `);
  return Number(res.recordset[0]?.active_members_count || 0);
}

/**
 * Lấy danh sách hội viên có gói tập sắp hết hạn trong vòng @days ngày tới
 * (loại trừ hội viên đã mua gói gia hạn nối tiếp vượt ngưỡng @days).
 */
async function findExpiringSoonMemberships(days) {
  const req = await getRequest();
  const res = await req
    .input('days', sql.Int, days)
    .query(`
      SELECT m.id AS membership_id, m.starts_on, m.ends_on, m.status,
             u.id AS user_id, u.full_name AS member_name, u.email AS member_email, u.phone AS member_phone,
             p.name AS plan_name,
             DATEDIFF(day, CAST(SYSDATETIME() AS DATE), m.ends_on) AS days_remaining
      FROM memberships m
      JOIN users u ON m.user_id = u.id
      JOIN membership_plans p ON m.membership_plan_id = p.id
      WHERE m.status = 'active'
        AND m.ends_on >= CAST(SYSDATETIME() AS DATE)
        AND m.ends_on <= DATEADD(day, @days, CAST(SYSDATETIME() AS DATE))
        AND NOT EXISTS (
          SELECT 1
          FROM memberships m2
          WHERE m2.user_id = m.user_id
            AND m2.status = 'active'
            AND m2.ends_on > DATEADD(day, @days, CAST(SYSDATETIME() AS DATE))
        )
      ORDER BY m.ends_on ASC, m.id ASC
    `);
  return res.recordset;
}

/**
 * Truy vấn báo cáo doanh thu tổng hợp, theo gói tập và theo tháng (loại trừ hợp đồng cancelled).
 */
async function getRevenueStats({ fromDate, toDate }) {
  const summaryReq = await getRequest();
  const summaryFilter = appendDateRangeFilter(summaryReq, 'm.created_at', fromDate, toDate);

  const byPlanReq = await getRequest();
  const byPlanFilter = appendDateRangeFilter(byPlanReq, 'm.created_at', fromDate, toDate);

  const byMonthReq = await getRequest();
  const byMonthFilter = appendDateRangeFilter(byMonthReq, 'm.created_at', fromDate, toDate);

  const [summaryRes, byPlanRes, byMonthRes, activeMembersCount] = await Promise.all([
    summaryReq.query(`
      SELECT
        ISNULL(SUM(CASE WHEN m.status <> 'cancelled' THEN m.paid_amount ELSE 0 END), 0) AS total_revenue,
        SUM(CASE WHEN m.status <> 'cancelled' THEN 1 ELSE 0 END) AS total_transactions,
        SUM(CASE WHEN m.status = 'cancelled' THEN 1 ELSE 0 END) AS cancelled_count,
        ISNULL(SUM(CASE WHEN m.status = 'cancelled' THEN m.paid_amount ELSE 0 END), 0) AS cancelled_amount
      FROM memberships m
      WHERE 1=1
        ${summaryFilter}
    `),
    byPlanReq.query(`
      SELECT p.id AS plan_id, p.name AS plan_name,
             COUNT(m.id) AS total_sold,
             ISNULL(SUM(m.paid_amount), 0) AS total_revenue
      FROM membership_plans p
      LEFT JOIN memberships m
        ON p.id = m.membership_plan_id
       AND m.status <> 'cancelled'
       ${byPlanFilter}
      GROUP BY p.id, p.name
      ORDER BY total_revenue DESC, p.id ASC
    `),
    byMonthReq.query(`
      SELECT YEAR(m.created_at) AS report_year,
             MONTH(m.created_at) AS report_month,
             COUNT(m.id) AS total_transactions,
             ISNULL(SUM(m.paid_amount), 0) AS monthly_revenue
      FROM memberships m
      WHERE m.status <> 'cancelled'
        ${byMonthFilter}
      GROUP BY YEAR(m.created_at), MONTH(m.created_at)
      ORDER BY report_year DESC, report_month DESC
    `),
    countActiveMembersToday()
  ]);

  return {
    summaryRow: summaryRes.recordset[0] || {},
    byPlan: byPlanRes.recordset,
    byMonth: byMonthRes.recordset,
    activeMembersCount
  };
}

/**
 * Truy vấn thống kê lượt check-in theo ngày và khung giờ cao điểm.
 */
async function getCheckinsStats({ fromDate, toDate }) {
  const summaryReq = await getRequest();
  const summaryFilter = appendDateRangeFilter(summaryReq, 'c.checked_at', fromDate, toDate);

  const byDateReq = await getRequest();
  const byDateFilter = appendDateRangeFilter(byDateReq, 'c.checked_at', fromDate, toDate);

  const byHourReq = await getRequest();
  const byHourFilter = appendDateRangeFilter(byHourReq, 'c.checked_at', fromDate, toDate);

  const [summaryRes, byDateRes, byHourRes] = await Promise.all([
    summaryReq.query(`
      SELECT COUNT(c.id) AS total_checkins,
             COUNT(DISTINCT m.user_id) AS unique_members
      FROM checkins c
      JOIN memberships m ON c.membership_id = m.id
      WHERE 1=1
        ${summaryFilter}
    `),
    byDateReq.query(`
      SELECT CAST(c.checked_at AS DATE) AS checkin_date,
             COUNT(c.id) AS total_visits,
             COUNT(DISTINCT m.user_id) AS unique_members
      FROM checkins c
      JOIN memberships m ON c.membership_id = m.id
      WHERE 1=1
        ${byDateFilter}
      GROUP BY CAST(c.checked_at AS DATE)
      ORDER BY checkin_date DESC
    `),
    byHourReq.query(`
      SELECT DATEPART(hour, c.checked_at) AS checkin_hour,
             COUNT(c.id) AS visit_count
      FROM checkins c
      WHERE 1=1
        ${byHourFilter}
      GROUP BY DATEPART(hour, c.checked_at)
      ORDER BY checkin_hour ASC
    `)
  ]);

  return {
    summaryRow: summaryRes.recordset[0] || {},
    byDate: byDateRes.recordset,
    byHour: byHourRes.recordset
  };
}

/**
 * Truy vấn bức tranh tổng quan nhanh toàn hệ thống (Overview KPIs cho Dashboard Admin).
 */
async function getOverviewStats() {
  const req = await getRequest();
  const res = await req.query(`
    SELECT
      (SELECT COUNT(*) FROM users WHERE role = 'member' AND is_active = 1) AS active_member_accounts,
      (SELECT COUNT(*) FROM users WHERE role = 'trainer' AND is_active = 1) AS active_trainers,
      (SELECT COUNT(*) FROM membership_plans WHERE is_active = 1) AS active_plans,
      (SELECT COUNT(DISTINCT user_id) FROM memberships WHERE status = 'active' AND starts_on <= CAST(SYSDATETIME() AS DATE) AND ends_on >= CAST(SYSDATETIME() AS DATE)) AS members_with_valid_plan,
      (SELECT COUNT(*) FROM checkins WHERE checked_at >= CAST(SYSDATETIME() AS DATE) AND checked_at < DATEADD(day, 1, CAST(SYSDATETIME() AS DATE))) AS today_checkins,
      (SELECT COUNT(*) FROM training_bookings WHERE status IN ('pending', 'confirmed')) AS upcoming_pt_bookings,
      (SELECT ISNULL(SUM(paid_amount), 0) FROM memberships WHERE status <> 'cancelled') AS lifetime_revenue
  `);
  return res.recordset[0] || {};
}

module.exports = {
  countActiveMembersToday,
  findExpiringSoonMemberships,
  getRevenueStats,
  getCheckinsStats,
  getOverviewStats
};
