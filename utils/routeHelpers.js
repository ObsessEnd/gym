// ============================================================================
// HÀM TIỆN ÍCH DÙNG CHUNG CHO TOÀN BỘ HỆ THỐNG 3-LAYER (SHARED HELPERS)
// Gồm: Chuẩn hóa lỗi HTTP, Parse ID/Pagination/Ngày giờ, Giao dịch SQL, RBAC & Error Handler.
// ============================================================================

const MAX_SQL_INT = 2147483647; // Giới hạn kiểu INT có dấu của SQL Server
const VN_PHONE_REGEX = /^0\d{9}$/; // Số điện thoại Việt Nam chuẩn 10 số bắt đầu bằng 0
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Tạo đối tượng Error mang HTTP status code và payload phụ (nếu có) để Error Handler xử lý tập trung.
 */
function httpError(statusCode, message, extra = null) {
  const error = new Error(message);
  error.statusCode = statusCode;
  if (extra && typeof extra === 'object') {
    error.extra = extra;
  }
  return error;
}

/**
 * Lấy req.body an toàn (tránh crash TypeError khi client gửi thiếu body).
 */
function getBody(req) {
  return req && req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
}

/**
 * Thử parse ID số nguyên dương (1..MAX_SQL_INT). Trả null nếu không hợp lệ (không ném lỗi).
 */
function tryParsePositiveIntId(raw) {
  if (typeof raw === 'number') {
    return Number.isSafeInteger(raw) && raw >= 1 && raw <= MAX_SQL_INT ? raw : null;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!/^\d+$/.test(trimmed)) return null;
    const parsed = Number(trimmed);
    return Number.isSafeInteger(parsed) && parsed >= 1 && parsed <= MAX_SQL_INT ? parsed : null;
  }
  return null;
}

/**
 * Bắt buộc ID phải là số nguyên dương hợp lệ, sai thì ném lỗi HTTP 400.
 */
function parsePositiveIntId(raw, label = 'ID') {
  const parsed = tryParsePositiveIntId(raw);
  if (!parsed) {
    throw httpError(400, `${label} không hợp lệ`);
  }
  return parsed;
}

/**
 * Kiểm tra và chuẩn hóa Email (cắt khoảng trắng, hạ chữ thường, giới hạn <= 100 ký tự).
 */
function parseRequiredEmail(raw, label = 'Email') {
  if (typeof raw !== 'string') {
    throw httpError(400, `${label} không hợp lệ`);
  }
  const email = raw.trim().toLowerCase();
  if (!email || email.length > 100 || !EMAIL_REGEX.test(email)) {
    throw httpError(400, `${label} không đúng định dạng hoặc vượt quá 100 ký tự`);
  }
  return email;
}

/**
 * Chuẩn hóa số điện thoại VN tùy chọn (null/chuỗi rỗng -> null; có nhập thì phải đủ 10 số 0xxxxxxxxx).
 */
function parseOptionalPhone(raw) {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'string') {
    throw httpError(400, 'Số điện thoại không hợp lệ');
  }
  const phone = raw.trim();
  if (phone === '') return null;
  if (!VN_PHONE_REGEX.test(phone)) {
    throw httpError(400, 'Số điện thoại phải gồm đúng 10 chữ số và bắt đầu bằng số 0');
  }
  return phone;
}

/**
 * Parse tham số phân trang (page, limit, offset) an toàn, tránh DoS query quá lớn.
 */
function parsePagination(query = {}, { defaultLimit = 20, maxLimit = 100 } = {}) {
  const rawPage = query.page !== undefined ? String(query.page).trim() : '';
  const rawLimit = query.limit !== undefined ? String(query.limit).trim() : '';

  let page = 1;
  if (rawPage !== '') {
    if (!/^\d+$/.test(rawPage) || Number(rawPage) < 1 || Number(rawPage) > 100000) {
      throw httpError(400, 'Tham số trang (page) không hợp lệ');
    }
    page = Number(rawPage);
  }

  let limit = defaultLimit;
  if (rawLimit !== '') {
    if (!/^\d+$/.test(rawLimit) || Number(rawLimit) < 1) {
      throw httpError(400, 'Tham số giới hạn (limit) không hợp lệ');
    }
    limit = Math.min(Number(rawLimit), maxLimit);
  }

  return {
    page,
    limit,
    offset: (page - 1) * limit
  };
}

/**
 * Chuyển đổi đầu vào boolean/bit (true/false/1/0/'true'/'false'/'1'/'0') sang bit 1 | 0 hoặc defaultValue.
 */
function parseBooleanBit(raw, defaultValue = undefined) {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return defaultValue;
  }
  if (raw === true || raw === 1) return 1;
  if (raw === false || raw === 0) return 0;

  if (typeof raw === 'string') {
    const normalized = raw.trim().toLowerCase();
    if (normalized === '1' || normalized === 'true') return 1;
    if (normalized === '0' || normalized === 'false') return 0;
  }

  throw httpError(400, 'Giá trị trạng thái logic (boolean/bit) không hợp lệ');
}

/**
 * Parse chuỗi ngày thuần YYYY-MM-DD thành Date giờ địa phương 00:00:00 (kiểm tra cả ngày nhuận/cuối tháng).
 */
function parseLocalDateOnly(raw, label = 'Ngày') {
  if (typeof raw !== 'string') {
    throw httpError(400, `${label} phải có định dạng YYYY-MM-DD`);
  }
  const trimmed = raw.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) {
    throw httpError(400, `${label} phải đúng định dạng YYYY-MM-DD`);
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dateObj = new Date(year, month - 1, day, 0, 0, 0, 0);

  if (
    dateObj.getFullYear() !== year ||
    dateObj.getMonth() !== month - 1 ||
    dateObj.getDate() !== day
  ) {
    throw httpError(400, `${label} không tồn tại trên lịch`);
  }

  return dateObj;
}

/**
 * Parse chuỗi ngày giờ ISO/local (YYYY-MM-DDTHH:mm hoặc YYYY-MM-DD HH:mm:ss) thành Date local.
 */
function parseLocalDateTimeInput(raw, label = 'Thời gian') {
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return raw;
  }
  if (typeof raw !== 'string') {
    throw httpError(400, `${label} không hợp lệ`);
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    throw httpError(400, `${label} không được để trống`);
  }

  // Hỗ trợ chuỗi local chuẩn YYYY-MM-DD HH:mm(:ss) hoặc YYYY-MM-DDTHH:mm(:ss) không mang hậu tố Z/offset
  const localMatch = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(trimmed);
  if (localMatch) {
    const [, yStr, mStr, dStr, hStr, minStr, sStr = '0'] = localMatch;
    const year = Number(yStr);
    const month = Number(mStr);
    const day = Number(dStr);
    const hour = Number(hStr);
    const minute = Number(minStr);
    const second = Number(sStr);

    const parsed = new Date(year, month - 1, day, hour, minute, second, 0);
    if (
      parsed.getFullYear() !== year ||
      parsed.getMonth() !== month - 1 ||
      parsed.getDate() !== day ||
      parsed.getHours() !== hour ||
      parsed.getMinutes() !== minute ||
      parsed.getSeconds() !== second
    ) {
      throw httpError(400, `${label} không hợp lệ`);
    }
    return parsed;
  }

  // Hỗ trợ chuỗi ISO có múi giờ (ví dụ từ frontend hoặc Postman: 2026-12-05T09:00:00.000Z hoặc +07:00)
  const fallback = new Date(trimmed);
  if (Number.isNaN(fallback.getTime())) {
    throw httpError(400, `${label} sai định dạng ngày giờ hợp lệ`);
  }
  return fallback;
}

/**
 * Định dạng Date sang chuỗi YYYY-MM-DD theo giờ địa phương (không bị lệch múi giờ UTC).
 */
function formatLocalDate(value) {
  if (!value) return null;
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value.trim())) {
    return value.trim().slice(0, 10);
  }
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return null;

  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Cộng/trừ số ngày vào một Date local và trả về Date 00:00:00 mới (không làm thay đổi Date gốc).
 */
function addDaysLocal(baseDate, days) {
  const d = baseDate instanceof Date ? baseDate : new Date(baseDate);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, 0, 0, 0, 0);
}

/**
 * Chạy khối thao tác CSDL trong một Transaction an toàn: tự commit nếu thành công, tự rollback nếu có lỗi.
 */
async function withTransaction(sql, pool, workFn) {
  const transaction = new sql.Transaction(pool);
  await transaction.begin();
  let rolledBack = false;

  try {
    const result = await workFn(transaction);
    await transaction.commit();
    return result;
  } catch (err) {
    if (!rolledBack) {
      try {
        await transaction.rollback();
        rolledBack = true;
      } catch (_rollbackErr) {
        // Bỏ qua lỗi phụ nếu transaction đã tự động đóng trước đó
      }
    }
    throw err;
  }
}

/**
 * Kiểm tra quyền sở hữu tài nguyên: chỉ cho phép Admin hoặc chính chủ sở hữu (ownerId).
 */
function ensureOwnerOrAdmin(currentUser, ownerId, forbiddenMessage = 'Bạn không có quyền thao tác trên dữ liệu này') {
  if (!currentUser) {
    throw httpError(401, 'Vui lòng đăng nhập để tiếp tục');
  }
  if (currentUser.role === 'admin') {
    return;
  }
  if (Number(currentUser.id) !== Number(ownerId)) {
    throw httpError(403, forbiddenMessage);
  }
}

/**
 * Middleware xử lý lỗi tập trung cuối chuỗi Express 5.
 * Bắt lỗi JSON sai cú pháp, lỗi nghiệp vụ httpError, lỗi trùng khóa/FK SQL Server (không rò rỉ chi tiết nội bộ).
 */
function errorHandler(err, _req, res, _next) {
  // Lỗi client gửi JSON body bị sai cú pháp
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({
      success: false,
      error: 'Dữ liệu JSON gửi lên không đúng cú pháp',
      message: 'Dữ liệu JSON gửi lên không đúng cú pháp'
    });
  }

  // Lỗi quá giới hạn kích thước request body
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({
      success: false,
      error: 'Kích thước dữ liệu gửi lên vượt quá giới hạn cho phép',
      message: 'Kích thước dữ liệu gửi lên vượt quá giới hạn cho phép'
    });
  }

  // Lỗi nghiệp vụ có statusCode chủ động (400, 401, 403, 404, 409, 429)
  if (err && err.statusCode) {
    return res.status(err.statusCode).json({
      success: false,
      error: err.message,
      message: err.message,
      ...(err.extra ? { details: err.extra } : {})
    });
  }

  // Lỗi trùng khóa UNIQUE hoặc khóa ngoại SQL Server không bị bắt ở Service
  if (err && (err.number === 2627 || err.number === 2601)) {
    return res.status(409).json({
      success: false,
      error: 'Dữ liệu bị trùng lặp với bản ghi đã tồn tại',
      message: 'Dữ liệu bị trùng lặp với bản ghi đã tồn tại'
    });
  }

  if (err && err.number === 547) {
    return res.status(409).json({
      success: false,
      error: 'Dữ liệu đang được liên kết bởi bản ghi khác nên không thể thay đổi trực tiếp',
      message: 'Dữ liệu đang được liên kết bởi bản ghi khác nên không thể thay đổi trực tiếp'
    });
  }

  // Log lỗi hệ thống thực tế ra terminal server, nhưng chỉ trả thông báo an toàn cho client
  console.error('[Server Error]', err);
  return res.status(500).json({
    success: false,
    error: 'Lỗi hệ thống máy chủ nội bộ. Vui lòng thử lại sau',
    message: 'Lỗi hệ thống máy chủ nội bộ. Vui lòng thử lại sau'
  });
}

module.exports = {
  MAX_SQL_INT,
  VN_PHONE_REGEX,
  EMAIL_REGEX,
  httpError,
  getBody,
  tryParsePositiveIntId,
  parsePositiveIntId,
  parseRequiredEmail,
  parseOptionalPhone,
  parsePagination,
  parseBooleanBit,
  parseLocalDateOnly,
  parseLocalDateTimeInput,
  formatLocalDate,
  addDaysLocal,
  withTransaction,
  ensureOwnerOrAdmin,
  errorHandler
};
