// ============================================================================
// ĐIỂM KHỞI ĐỘNG MÁY CHỦ EXPRESS 5 (ENDGYM 3-LAYER BACKEND & REVERSE TUNNEL)
// Tích hợp: Trust Proxy cho Cloudflare Tunnel, CORS linh hoạt, CSP, Rate Limit, Health Check & OpenAPI Docs.
// ============================================================================

const path = require('path');
const express = require('express');
const cors = require('cors');

require('dotenv').config({ path: path.resolve(__dirname, '.env'), quiet: true });

const { poolPromise, pingDatabase } = require('./config/db');
const { getJwtSecret } = require('./middlewares/auth');
const { errorHandler } = require('./utils/routeHelpers');
const { buildOpenApiSpec } = require('./utils/apiSpec');

// Kiểm tra sớm cấu hình JWT_SECRET và kích hoạt pool kết nối SQL Server ngay khi boot
getJwtSecret();

const authRoutes = require('./routes/auth.routes');
const userRoutes = require('./routes/users.routes');
const planRoutes = require('./routes/plans.routes');
const membershipRoutes = require('./routes/memberships.routes');
const checkinRoutes = require('./routes/checkins.routes');
const trainerSlotRoutes = require('./routes/trainerSlots.routes');
const bookingRoutes = require('./routes/bookings.routes');
const reportRoutes = require('./routes/reports.routes');

const app = express();
const PORT = Number.parseInt(process.env.PORT || '3000', 10);

// Bật trust proxy = 1 để Express đọc đúng X-Forwarded-For / X-Forwarded-Proto từ Reverse Tunnel (cloudflared)
// Tránh lỗi toàn bộ request qua Tunnel bị tính chung IP 127.0.0.1 và dính rate-limit oan.
app.set('trust proxy', 1);
app.disable('x-powered-by');

// 1. Tầng Security Headers (đạt chuẩn CSP 'self' không inline script/style)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
  );
  next();
});

// 2. Cấu hình CORS thân thiện với Postman, localhost và Reverse Tunnel (*.trycloudflare.com / *.ngrok-free.app)
// Từ chối origin lạ và 'null' origin để chống lạm dụng CORS cross-site.
const configuredOrigins = (process.env.CORS_ORIGIN || '')
  .split(',')
  .map((item) => item.trim())
  .filter(Boolean);

const TUNNEL_ORIGIN_REGEX = /^https:\/\/[a-z0-9-]+\.(trycloudflare\.com|ngrok-free\.app|ngrok\.io)$/i;
const LOCAL_ORIGIN_REGEX = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i;

app.use(
  cors({
    origin(origin, callback) {
      // Postman, curl, script nội bộ không gửi Origin header -> cho phép
      if (!origin) return callback(null, true);
      if (origin === 'null') return callback(null, false);
      if (configuredOrigins.includes(origin)) return callback(null, true);
      if (TUNNEL_ORIGIN_REGEX.test(origin) || LOCAL_ORIGIN_REGEX.test(origin)) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization']
  })
);

// 3. Parse JSON body (giới hạn 100kb chống payload flooding)
app.use(express.json({ limit: '100kb' }));

// 4. Rate Limiter trên RAM chống brute-force đăng nhập (tự dọn bộ nhớ theo chu kỳ)
function createRateLimiter({ windowMs, maxRequests, message }) {
  const hits = new Map();
  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits.entries()) {
      if (entry.expiresAt <= now) hits.delete(key);
    }
  }, windowMs);
  if (typeof cleanupTimer.unref === 'function') cleanupTimer.unref();

  return (req, res, next) => {
    const clientIp = req.ip || req.socket?.remoteAddress || 'unknown';
    const now = Date.now();
    const record = hits.get(clientIp);

    if (!record || record.expiresAt <= now) {
      hits.set(clientIp, { count: 1, expiresAt: now + windowMs });
      return next();
    }

    record.count += 1;
    if (record.count > maxRequests) {
      return res.status(429).json({
        success: false,
        error: message,
        message
      });
    }
    return next();
  };
}

const authLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 60,
  message: 'Quá nhiều yêu cầu xác thực liên tiếp. Vui lòng thử lại sau ít phút'
});

const apiLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 600,
  message: 'Tần suất gọi API vượt ngưỡng cho phép. Vui lòng chậm lại'
});

app.use('/api/auth/login', authLimiter);
app.use('/api/auth/register', authLimiter);
app.use('/api', apiLimiter);

// 5. Endpoint kiểm tra sức khỏe (dùng để thầy & Cloudflared verify nhanh qua URL Tunnel)
app.get('/api/health', async (_req, res) => {
  try {
    const dbStatus = await pingDatabase();
    return res.status(200).json({
      success: true,
      message: 'ENDGYM 3-Layer Backend đang hoạt động ổn định',
      data: {
        status: 'UP',
        architecture: '3-Layer (Routes -> Controllers -> Services -> Repositories)',
        database: dbStatus.database_name,
        db_server_time: dbStatus.server_time,
        uptime_seconds: Math.round(process.uptime())
      }
    });
  } catch (_err) {
    return res.status(503).json({
      success: false,
      error: 'Không thể kết nối tới SQL Server',
      message: 'Không thể kết nối tới SQL Server'
    });
  }
});

// 6. Chỉ mục JSON & Đặc tả OpenAPI 3.0.3 (tự nhận URL Tunnel đang chạy)
function getPublicBaseUrl(req) {
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'http';
  const host = req.get('host') || `localhost:${PORT}`;
  return `${String(proto).split(',')[0].trim()}://${host}`;
}

app.get('/api/docs.json', (req, res) => {
  return res.status(200).json(buildOpenApiSpec(getPublicBaseUrl(req)));
});

app.get('/api', (req, res) => {
  const baseUrl = getPublicBaseUrl(req);
  const spec = buildOpenApiSpec(baseUrl);
  const endpoints = Object.keys(spec.paths).length;
  return res.status(200).json({
    success: true,
    message: 'ENDGYM Management REST API (3-Layer Architecture)',
    data: {
      base_url: baseUrl,
      interactive_docs_url: `${baseUrl}/api-docs`,
      openapi_json_url: `${baseUrl}/api/docs.json`,
      health_url: `${baseUrl}/api/health`,
      total_paths: endpoints,
      modules: [
        '/api/auth',
        '/api/users',
        '/api/plans',
        '/api/memberships',
        '/api/checkins',
        '/api/trainer-slots',
        '/api/bookings',
        '/api/reports'
      ]
    }
  });
});

// 7. Gắn 8 nhóm Route API theo chuẩn 3-Layer
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/plans', planRoutes);
app.use('/api/memberships', membershipRoutes);
app.use('/api/checkins', checkinRoutes);
app.use('/api/trainer-slots', trainerSlotRoutes);
app.use('/api/bookings', bookingRoutes);
app.use('/api/reports', reportRoutes);

// 8. Trang API Explorer & Live Tester (/ và /api-docs)
app.get('/api-docs', (_req, res) => {
  return res.sendFile(path.join(__dirname, 'public', 'index.html'));
});
app.use(express.static(path.join(__dirname, 'public')));

// 9. Chốt 404 cho các đường dẫn /api không tồn tại (cú pháp chuẩn Express 5)
app.use('/api', (_req, res) => {
  return res.status(404).json({
    success: false,
    error: 'Đường dẫn API không tồn tại',
    message: 'Đường dẫn API không tồn tại'
  });
});

// 10. Middleware xử lý lỗi tập trung cuối cùng
app.use(errorHandler);

// Khởi động lắng nghe HTTP khi chạy trực tiếp `node server.js`
async function startServer() {
  try {
    await poolPromise;
    app.listen(PORT, () => {
      console.log(`ENDGYM 3-Layer API đang chạy tại http://localhost:${PORT}`);
      console.log(`Trang test API tương tác: http://localhost:${PORT}/api-docs`);
    });
  } catch (err) {
    console.error('Không thể khởi động server do lỗi kết nối DB:', err.message);
    process.exit(1);
  }
}

if (require.main === module) {
  startServer();
}

module.exports = app;
