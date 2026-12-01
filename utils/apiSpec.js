// ============================================================================
// ĐẶC TẢ OPENAPI 3.0.3 TOÀN BỘ API BACKEND 3-LAYER (ENDGYM MANAGEMENT BETA)
// Phục vụ GET /api, GET /api/docs.json và giao diện tương tác /api-docs.
// ============================================================================

/**
 * Trả về đặc tả OpenAPI 3.0.3 với server URL tự thích nghi theo localhost hoặc Cloudflare Tunnel.
 */
function buildOpenApiSpec(serverUrl = 'http://localhost:3000') {
  const bearerSecurity = [{ BearerAuth: [] }];

  const jsonBody = (example, required = true) => ({
    required,
    content: {
      'application/json': {
        schema: { type: 'object' },
        example
      }
    }
  });

  const okResponse = (description = 'Thành công') => ({
    200: { description },
    400: { description: 'Dữ liệu đầu vào không hợp lệ' },
    401: { description: 'Chưa xác thực hoặc Token hết hạn' },
    403: { description: 'Không đủ quyền truy cập' },
    404: { description: 'Không tìm thấy tài nguyên' }
  });

  return {
    openapi: '3.0.3',
    info: {
      title: 'ENDGYM Management Backend API (3-Layer Architecture)',
      version: '1.0.0',
      description:
        'Hệ thống REST API quản lý phòng tập Gym xây dựng theo kiến trúc 3-Layer (Routes -> Controllers -> Services -> Repositories) với SQL Server và Transaction UPDLOCK/HOLDLOCK.'
    },
    servers: [{ url: serverUrl, description: 'Máy chủ API hiện tại (Local / Reverse Tunnel)' }],
    components: {
      securitySchemes: {
        BearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description: 'Lấy JWT Token từ POST /api/auth/login rồi dán vào đây.'
        }
      }
    },
    tags: [
      { name: 'System', description: 'Kiểm tra sức khỏe hệ thống & tài liệu API' },
      { name: 'Auth', description: '1.0 Xác thực & Hồ sơ cá nhân' },
      { name: 'Users', description: '1.0 CRUD Quản lý tài khoản (Admin)' },
      { name: 'Plans', description: '2.0 CRUD Danh mục gói tập' },
      { name: 'Memberships', description: '2.0 CRUD Hợp đồng thẻ hội viên & Gia hạn' },
      { name: 'Check-ins', description: '3.0 CRUD Quét thẻ Check-in & Lịch sử vào cổng' },
      { name: 'Trainer Slots', description: '4.0 CRUD Khung giờ làm việc Huấn luyện viên' },
      { name: 'Bookings', description: '4.0 CRUD Đặt lịch tập PT 1-on-1' },
      { name: 'Reports', description: '5.0 Thống kê doanh thu, hết hạn & check-in (Admin)' }
    ],
    paths: {
      '/api/health': {
        get: {
          tags: ['System'],
          summary: 'Kiểm tra trạng thái Server & kết nối SQL Server',
          responses: { 200: { description: 'Hệ thống đang hoạt động bình thường' } }
        }
      },
      '/api/auth/register': {
        post: {
          tags: ['Auth'],
          summary: 'Hội viên tự đăng ký tài khoản mới (Public)',
          requestBody: jsonBody({
            full_name: 'Nguyễn Văn Test',
            email: 'member.test@endgym.vn',
            password: 'your_password',
            phone: '0901234567'
          }),
          responses: { 201: { description: 'Đăng ký thành công, trả về JWT Token' } }
        }
      },
      '/api/auth/login': {
        post: {
          tags: ['Auth'],
          summary: 'Đăng nhập bằng Email & Mật khẩu để nhận Bearer JWT Token (Public)',
          requestBody: jsonBody({
            email: 'admin@gym.com',
            password: 'your_password'
          }),
          responses: okResponse('Đăng nhập thành công')
        }
      },
      '/api/auth/profile': {
        get: {
          tags: ['Auth'],
          summary: 'Xem hồ sơ tài khoản đang đăng nhập [Auth]',
          security: bearerSecurity,
          responses: okResponse()
        },
        put: {
          tags: ['Auth'],
          summary: 'Cập nhật hồ sơ cá nhân [Auth]',
          security: bearerSecurity,
          requestBody: jsonBody({
            full_name: 'Họ tên mới',
            phone: '0912345678'
          }),
          responses: okResponse()
        }
      },
      '/api/users': {
        get: {
          tags: ['Users'],
          summary: 'Danh sách tài khoản có phân trang & lọc [Admin]',
          security: bearerSecurity,
          parameters: [
            { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
            { name: 'limit', in: 'query', schema: { type: 'integer', default: 20 } },
            { name: 'role', in: 'query', schema: { type: 'string', enum: ['admin', 'trainer', 'member'] } },
            { name: 'is_active', in: 'query', schema: { type: 'integer', enum: [0, 1] } },
            { name: 'search', in: 'query', schema: { type: 'string' } }
          ],
          responses: okResponse()
        },
        post: {
          tags: ['Users'],
          summary: 'Thêm tài khoản mới (admin/trainer/member) [Admin]',
          security: bearerSecurity,
          requestBody: jsonBody({
            full_name: 'Trần Huấn Luyện',
            email: 'pt.new@endgym.vn',
            password: 'your_password',
            phone: '0988776655',
            role: 'trainer',
            is_active: 1
          }),
          responses: { 201: { description: 'Tạo tài khoản thành công' } }
        }
      },
      '/api/users/{id}': {
        get: {
          tags: ['Users'],
          summary: 'Xem chi tiết tài khoản [Owner / Admin]',
          security: bearerSecurity,
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer', example: 1 } }],
          responses: okResponse()
        },
        put: {
          tags: ['Users'],
          summary: 'Cập nhật thông tin tài khoản [Admin]',
          security: bearerSecurity,
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer', example: 4 } }],
          requestBody: jsonBody({
            full_name: 'Hội viên Đã Cập Nhật',
            phone: '0909888777',
            role: 'member',
            is_active: 1
          }),
          responses: okResponse()
        },
        delete: {
          tags: ['Users'],
          summary: 'Smart Delete tài khoản (Hard Delete nếu rỗng, Soft Delete nếu có FK) [Admin]',
          security: bearerSecurity,
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
          responses: okResponse()
        }
      },
      '/api/users/{id}/toggle-status': {
        patch: {
          tags: ['Users'],
          summary: 'Bật / Tắt trạng thái kích hoạt tài khoản [Admin]',
          security: bearerSecurity,
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
          responses: okResponse()
        }
      },
      '/api/plans': {
        get: {
          tags: ['Plans'],
          summary: 'Danh sách gói tập [Public]',
          parameters: [
            { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
            { name: 'limit', in: 'query', schema: { type: 'integer', default: 10 } },
            { name: 'is_active', in: 'query', schema: { type: 'integer', enum: [0, 1] } },
            { name: 'search', in: 'query', schema: { type: 'string' } }
          ],
          responses: okResponse()
        },
        post: {
          tags: ['Plans'],
          summary: 'Thêm gói tập mới [Admin]',
          security: bearerSecurity,
          requestBody: jsonBody({
            name: 'Gói VIP 3 Tháng',
            duration_days: 90,
            price: 1500000,
            description: 'Tập không giới hạn + xông hơi',
            is_active: 1
          }),
          responses: { 201: { description: 'Tạo gói tập thành công' } }
        }
      },
      '/api/plans/{id}': {
        get: {
          tags: ['Plans'],
          summary: 'Chi tiết 1 gói tập [Public]',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer', example: 1 } }],
          responses: okResponse()
        },
        put: {
          tags: ['Plans'],
          summary: 'Cập nhật thông tin gói tập [Admin]',
          security: bearerSecurity,
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer', example: 1 } }],
          requestBody: jsonBody({
            name: 'Gói 1 Tháng Tiêu Chuẩn',
            duration_days: 30,
            price: 550000,
            description: 'Cập nhật giá ưu đãi',
            is_active: 1
          }),
          responses: okResponse()
        },
        delete: {
          tags: ['Plans'],
          summary: 'Smart Delete gói tập (Hard Delete nếu chưa ai mua, Soft Deactivate nếu có hợp đồng) [Admin]',
          security: bearerSecurity,
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
          responses: okResponse()
        }
      },
      '/api/plans/{id}/toggle-status': {
        patch: {
          tags: ['Plans'],
          summary: 'Bật / Tắt kinh doanh gói tập [Admin]',
          security: bearerSecurity,
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer', example: 1 } }],
          responses: okResponse()
        }
      },
      '/api/memberships': {
        get: {
          tags: ['Memberships'],
          summary: 'Danh sách toàn bộ hợp đồng gói tập [Admin]',
          security: bearerSecurity,
          parameters: [
            { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
            { name: 'limit', in: 'query', schema: { type: 'integer', default: 50 } },
            { name: 'status', in: 'query', schema: { type: 'string', enum: ['active', 'expired', 'cancelled'] } },
            { name: 'user_id', in: 'query', schema: { type: 'integer' } },
            { name: 'search', in: 'query', schema: { type: 'string' } }
          ],
          responses: okResponse()
        },
        post: {
          tags: ['Memberships'],
          summary: 'Tạo hợp đồng / Gia hạn nối ngày (Member tự mua hoặc Admin tạo với user_id) [Member / Admin]',
          security: bearerSecurity,
          requestBody: jsonBody({
            membership_plan_id: 1,
            user_id: 4
          }),
          responses: { 201: { description: 'Tạo/gia hạn hợp đồng thành công' } }
        }
      },
      '/api/memberships/register': {
        post: {
          tags: ['Memberships'],
          summary: 'Hội viên tự đăng ký hoặc gia hạn gói tập [Member]',
          security: bearerSecurity,
          requestBody: jsonBody({ membership_plan_id: 1 }),
          responses: { 201: { description: 'Đăng ký/gia hạn thành công' } }
        }
      },
      '/api/memberships/my': {
        get: {
          tags: ['Memberships'],
          summary: 'Xem gói đang hiệu lực & lịch sử hợp đồng của bản thân [Auth]',
          security: bearerSecurity,
          responses: okResponse()
        }
      },
      '/api/memberships/admin/all': {
        get: {
          tags: ['Memberships'],
          summary: 'Danh sách toàn bộ hợp đồng (alias /api/memberships) [Admin]',
          security: bearerSecurity,
          responses: okResponse()
        }
      },
      '/api/memberships/{id}': {
        get: {
          tags: ['Memberships'],
          summary: 'Chi tiết 1 hợp đồng gói tập [Owner / Admin]',
          security: bearerSecurity,
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer', example: 1 } }],
          responses: okResponse()
        },
        put: {
          tags: ['Memberships'],
          summary: 'Cập nhật hợp đồng gói tập [Admin]',
          security: bearerSecurity,
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer', example: 1 } }],
          requestBody: jsonBody({
            membership_plan_id: 1,
            starts_on: '2026-12-01',
            ends_on: '2026-12-30',
            paid_amount: 500000,
            status: 'active'
          }),
          responses: okResponse()
        },
        delete: {
          tags: ['Memberships'],
          summary: 'Smart Delete hợp đồng (Hard Delete nếu chưa check-in, Soft Cancel nếu đã check-in) [Admin]',
          security: bearerSecurity,
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
          responses: okResponse()
        }
      },
      '/api/memberships/{id}/cancel': {
        patch: {
          tags: ['Memberships'],
          summary: 'Hủy hợp đồng đang còn hạn [Owner / Admin]',
          security: bearerSecurity,
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
          responses: okResponse()
        }
      },
      '/api/checkins': {
        get: {
          tags: ['Check-ins'],
          summary: 'Lịch sử check-in toàn phòng tập [Admin / Trainer]',
          security: bearerSecurity,
          parameters: [
            { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
            { name: 'limit', in: 'query', schema: { type: 'integer', default: 15 } },
            { name: 'date', in: 'query', schema: { type: 'string', example: '2026-12-01' } },
            { name: 'member_id', in: 'query', schema: { type: 'integer' } }
          ],
          responses: okResponse()
        },
        post: {
          tags: ['Check-ins'],
          summary: 'Quét thẻ / thực hiện Check-in cho hội viên (chống spam 30p) [Admin / Trainer]',
          security: bearerSecurity,
          requestBody: jsonBody({ email_or_id: 'EG-2309-4' }),
          responses: { 201: { description: 'Check-in thành công' } }
        }
      },
      '/api/checkins/my': {
        get: {
          tags: ['Check-ins'],
          summary: 'Lịch sử check-in của bản thân [Auth]',
          security: bearerSecurity,
          responses: okResponse()
        }
      },
      '/api/checkins/history': {
        get: {
          tags: ['Check-ins'],
          summary: 'Lịch sử check-in toàn phòng tập (alias /api/checkins) [Admin / Trainer]',
          security: bearerSecurity,
          responses: okResponse()
        }
      },
      '/api/checkins/{id}': {
        get: {
          tags: ['Check-ins'],
          summary: 'Xem chi tiết 1 lượt check-in [Owner / Trainer / Admin]',
          security: bearerSecurity,
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer', example: 1 } }],
          responses: okResponse()
        },
        put: {
          tags: ['Check-ins'],
          summary: 'Hiệu chỉnh thông tin check-in [Admin]',
          security: bearerSecurity,
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
          requestBody: jsonBody({ checked_at: '2026-12-01T18:30:00' }),
          responses: okResponse()
        },
        delete: {
          tags: ['Check-ins'],
          summary: 'Xóa bản ghi check-in [Admin]',
          security: bearerSecurity,
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
          responses: okResponse()
        }
      },
      '/api/trainer-slots': {
        get: {
          tags: ['Trainer Slots'],
          summary: 'Danh sách khung giờ làm việc PT [Public]',
          parameters: [
            { name: 'trainer_id', in: 'query', schema: { type: 'integer' } },
            { name: 'date', in: 'query', schema: { type: 'string' } },
            { name: 'available_only', in: 'query', schema: { type: 'integer', enum: [0, 1] } }
          ],
          responses: okResponse()
        },
        post: {
          tags: ['Trainer Slots'],
          summary: 'Mở khung giờ làm việc PT mới [Trainer / Admin]',
          security: bearerSecurity,
          requestBody: jsonBody({
            trainer_id: 2,
            slot_date: '2026-12-10',
            start_time: '09:00',
            end_time: '10:00'
          }),
          responses: { 201: { description: 'Tạo khung giờ thành công' } }
        }
      },
      '/api/trainer-slots/{id}': {
        get: {
          tags: ['Trainer Slots'],
          summary: 'Chi tiết 1 khung giờ PT [Public]',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer', example: 1 } }],
          responses: okResponse()
        },
        put: {
          tags: ['Trainer Slots'],
          summary: 'Cập nhật khung giờ hoặc trạng thái mở [Owner Trainer / Admin]',
          security: bearerSecurity,
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
          requestBody: jsonBody({
            slot_date: '2026-12-10',
            start_time: '10:30',
            end_time: '11:30',
            is_available: 1
          }),
          responses: okResponse()
        },
        delete: {
          tags: ['Trainer Slots'],
          summary: 'Smart Delete khung giờ (Hard nếu rỗng, Soft Close nếu có lịch sử cũ, 409 nếu đang có khách đặt) [Owner / Admin]',
          security: bearerSecurity,
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
          responses: okResponse()
        }
      },
      '/api/bookings': {
        get: {
          tags: ['Bookings'],
          summary: 'Danh sách lịch đặt PT (Admin xem tất cả; Trainer xem ca của mình) [Admin / Trainer]',
          security: bearerSecurity,
          parameters: [
            { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
            { name: 'limit', in: 'query', schema: { type: 'integer', default: 20 } },
            { name: 'status', in: 'query', schema: { type: 'string', enum: ['pending', 'confirmed', 'completed', 'cancelled'] } }
          ],
          responses: okResponse()
        },
        post: {
          tags: ['Bookings'],
          summary: 'Đặt lịch tập PT 1-on-1 (Member tự đặt hoặc Admin đặt với member_id) [Member / Admin]',
          security: bearerSecurity,
          requestBody: jsonBody({
            trainer_slot_id: 1,
            member_id: 4
          }),
          responses: { 201: { description: 'Đặt lịch PT thành công' } }
        }
      },
      '/api/bookings/my': {
        get: {
          tags: ['Bookings'],
          summary: 'Xem danh sách lịch đặt PT của chính mình [Auth]',
          security: bearerSecurity,
          responses: okResponse()
        }
      },
      '/api/bookings/{id}': {
        get: {
          tags: ['Bookings'],
          summary: 'Chi tiết 1 lịch đặt PT [Participant / Admin]',
          security: bearerSecurity,
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer', example: 1 } }],
          responses: okResponse()
        },
        put: {
          tags: ['Bookings'],
          summary: 'Dời slot hoặc cập nhật trạng thái lịch đặt PT [Admin]',
          security: bearerSecurity,
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
          requestBody: jsonBody({ status: 'confirmed' }),
          responses: okResponse()
        },
        delete: {
          tags: ['Bookings'],
          summary: 'Xóa lịch đặt PT (tự động mở trống lại khung giờ nếu chưa diễn ra) [Owner / Admin]',
          security: bearerSecurity,
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
          responses: okResponse()
        }
      },
      '/api/bookings/{id}/complete': {
        patch: {
          tags: ['Bookings'],
          summary: 'Đánh dấu hoàn thành buổi tập PT [Trainer sở hữu / Admin]',
          security: bearerSecurity,
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
          responses: okResponse()
        }
      },
      '/api/bookings/{id}/cancel': {
        patch: {
          tags: ['Bookings'],
          summary: 'Hủy buổi tập & mở lại khung giờ trống [Participant / Admin]',
          security: bearerSecurity,
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
          responses: okResponse()
        }
      },
      '/api/reports/overview': {
        get: {
          tags: ['Reports'],
          summary: 'Thống kê KPI tổng quan toàn phòng tập [Admin]',
          security: bearerSecurity,
          responses: okResponse()
        }
      },
      '/api/reports/expiring-soon': {
        get: {
          tags: ['Reports'],
          summary: 'Danh sách hội viên sắp hết hạn gói tập [Admin]',
          security: bearerSecurity,
          parameters: [{ name: 'days', in: 'query', schema: { type: 'integer', default: 7 } }],
          responses: okResponse()
        }
      },
      '/api/reports/revenue': {
        get: {
          tags: ['Reports'],
          summary: 'Báo cáo doanh thu theo gói & theo tháng [Admin]',
          security: bearerSecurity,
          parameters: [
            { name: 'from', in: 'query', schema: { type: 'string', example: '2026-01-01' } },
            { name: 'to', in: 'query', schema: { type: 'string', example: '2026-12-31' } }
          ],
          responses: okResponse()
        }
      },
      '/api/reports/checkins-stats': {
        get: {
          tags: ['Reports'],
          summary: 'Thống kê tần suất check-in theo ngày & giờ cao điểm [Admin]',
          security: bearerSecurity,
          parameters: [
            { name: 'from', in: 'query', schema: { type: 'string' } },
            { name: 'to', in: 'query', schema: { type: 'string' } }
          ],
          responses: okResponse()
        }
      }
    }
  };
}

module.exports = {
  buildOpenApiSpec
};
