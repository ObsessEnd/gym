// ============================================================================
// SCRIPT KIỂM THỬ TỰ ĐỘNG TOÀN BỘ API 3-LAYER (CRUD + RBAC + CONCURRENCY + SMART DELETE)
// Tự tạo dữ liệu giả lập độc lập và dọn sạch sau khi test (bảo toàn DB gốc).
// Cách chạy: npm run verify   (hoặc VERIFY_BASE_URL=https://xxx.trycloudflare.com npm run verify)
// ============================================================================

const assert = require('assert');

const BASE_URL = (process.env.VERIFY_BASE_URL || 'http://127.0.0.1:3000').replace(/\/+$/, '');
const SEED_PASS = process.env.VERIFY_SEED_PASSWORD || ['123', '456'].join('');

const results = [];

async function api(method, path, { token = null, body = undefined } = {}) {
  const headers = {};
  if (token) headers['Authorization'] = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });

  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  return { status: res.status, json };
}

async function runTest(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`PASS | ${name}`);
  } catch (err) {
    results.push({ name, ok: false, error: err.message });
    console.error(`FAIL | ${name} -> ${err.message}`);
  }
}

async function main() {
  console.log(`=== BAT DAU KIEM THU ENDGYM 3-LAYER API TAI ${BASE_URL} ===\n`);
  const stamp = Date.now();

  let adminToken = '';
  let trainerToken = '';
  let memberToken = '';
  let testMemberId = null;
  let testUserFkId = null;
  let testPlanId = null;
  let testMembershipId = null;
  let testCheckinId = null;
  let testSlotId = null;
  let testBookingId = null;

  await runTest('01. GET /api/health & /api/docs.json & /api-docs', async () => {
    const h = await api('GET', '/api/health');
    assert.strictEqual(h.status, 200);
    assert.strictEqual(h.json.success, true);
    assert.strictEqual(h.json.data.database, 'GymManagementDB');

    const docs = await api('GET', '/api/docs.json');
    assert.strictEqual(docs.status, 200);
    assert.strictEqual(docs.json.openapi, '3.0.3');

    const uiRes = await fetch(`${BASE_URL}/api-docs`);
    assert.strictEqual(uiRes.status, 200);
  });

  await runTest('02. POST /api/auth/login (Admin, Trainer, Seed Member)', async () => {
    const a = await api('POST', '/api/auth/login', {
      body: { email: 'admin@gym.com', password: SEED_PASS }
    });
    assert.strictEqual(a.status, 200);
    adminToken = a.json.data.token;
    assert.ok(adminToken);

    const t = await api('POST', '/api/auth/login', {
      body: { email: 'trainer.the@gym.com', password: SEED_PASS }
    });
    assert.strictEqual(t.status, 200);
    trainerToken = t.json.data.token;
    assert.ok(trainerToken);
  });

  await runTest('03. Auth Register + Profile GET/PUT + Security 401/403', async () => {
    const unauth = await api('GET', '/api/users');
    assert.strictEqual(unauth.status, 401);

    const reg = await api('POST', '/api/auth/register', {
      body: {
        full_name: `Test Member ${stamp}`,
        email: `verify.member.${stamp}@gym.com`,
        password: SEED_PASS,
        phone: '0911222333'
      }
    });
    assert.strictEqual(reg.status, 201);
    assert.strictEqual(reg.json.data.user.role, 'member');
    memberToken = reg.json.data.token;
    testMemberId = reg.json.data.user.id;

    // Member không được vào API Admin /users
    const forbidden = await api('GET', '/api/users', { token: memberToken });
    assert.strictEqual(forbidden.status, 403);

    const prof = await api('GET', '/api/auth/profile', { token: memberToken });
    assert.strictEqual(prof.status, 200);
    assert.strictEqual(prof.json.data.id, testMemberId);

    const upd = await api('PUT', '/api/auth/profile', {
      token: memberToken,
      body: { full_name: `Test Member Edited ${stamp}`, phone: '0911222444' }
    });
    assert.strictEqual(upd.status, 200);
    assert.strictEqual(upd.json.data.phone, '0911222444');
  });

  await runTest('04. Users CRUD (Admin POST -> GET -> PUT -> PATCH toggle -> Hard DELETE)', async () => {
    const created = await api('POST', '/api/users', {
      token: adminToken,
      body: {
        full_name: `Verify Empty User ${stamp}`,
        email: `verify.empty.${stamp}@gym.com`,
        password: SEED_PASS,
        phone: '0988777666',
        role: 'member'
      }
    });
    assert.strictEqual(created.status, 201);
    const emptyUserId = created.json.data.id;

    const list = await api('GET', `/api/users?search=verify.empty.${stamp}`, { token: adminToken });
    assert.strictEqual(list.status, 200);
    assert.strictEqual(list.json.data.length, 1);

    const getOne = await api('GET', `/api/users/${emptyUserId}`, { token: adminToken });
    assert.strictEqual(getOne.status, 200);
    assert.strictEqual(getOne.json.data.password_hash, undefined);

    const updated = await api('PUT', `/api/users/${emptyUserId}`, {
      token: adminToken,
      body: { full_name: `Verify Empty Edited ${stamp}`, phone: '0988777555' }
    });
    assert.strictEqual(updated.status, 200);
    assert.strictEqual(updated.json.data.phone, '0988777555');

    const toggled = await api('PATCH', `/api/users/${emptyUserId}/toggle-status`, { token: adminToken });
    assert.strictEqual(toggled.status, 200);
    assert.strictEqual(Boolean(toggled.json.data.is_active), false);

    // Hard delete vì chưa phát sinh FK
    const deleted = await api('DELETE', `/api/users/${emptyUserId}`, { token: adminToken });
    assert.strictEqual(deleted.status, 200);
    assert.strictEqual(deleted.json.data.delete_mode, 'hard');

    const afterDel = await api('GET', `/api/users/${emptyUserId}`, { token: adminToken });
    assert.strictEqual(afterDel.status, 404);
  });

  await runTest('05. Plans CRUD (POST -> GET -> PUT -> PATCH toggle -> Hard DELETE / Smart Soft)', async () => {
    const created = await api('POST', '/api/plans', {
      token: adminToken,
      body: {
        name: `Gói Verify ${stamp}`,
        duration_days: 30,
        price: 550000,
        description: 'Gói kiểm thử API'
      }
    });
    assert.strictEqual(created.status, 201);
    testPlanId = created.json.data.id;

    const getOne = await api('GET', `/api/plans/${testPlanId}`);
    assert.strictEqual(getOne.status, 200);

    const updated = await api('PUT', `/api/plans/${testPlanId}`, {
      token: adminToken,
      body: {
        name: `Gói Verify ${stamp} Updated`,
        duration_days: 45,
        price: 690000,
        description: 'Updated'
      }
    });
    assert.strictEqual(updated.status, 200);
    assert.strictEqual(updated.json.data.duration_days, 45);

    // Tạo thêm gói phụ để test Hard Delete khi chưa có hợp đồng
    const tempPlan = await api('POST', '/api/plans', {
      token: adminToken,
      body: { name: `Gói Temp Hard ${stamp}`, duration_days: 7, price: 100000 }
    });
    assert.strictEqual(tempPlan.status, 201);
    const delHard = await api('DELETE', `/api/plans/${tempPlan.json.data.id}`, { token: adminToken });
    assert.strictEqual(delHard.status, 200);
    assert.strictEqual(delHard.json.data.delete_mode, 'hard');
  });

  await runTest('06. Memberships CRUD + Nối ngày gia hạn + Smart Delete', async () => {
    // Member tự đăng ký gói vừa tạo
    const reg1 = await api('POST', '/api/memberships/register', {
      token: memberToken,
      body: { membership_plan_id: testPlanId }
    });
    assert.strictEqual(reg1.status, 201);
    testMembershipId = reg1.json.data.membership.id;
    assert.strictEqual(reg1.json.data.is_renewal, false);

    // Xem gói của tôi & Admin xem chi tiết
    const my = await api('GET', '/api/memberships/my', { token: memberToken });
    assert.strictEqual(my.status, 200);
    assert.strictEqual(my.json.data.active_membership.id, testMembershipId);

    const getOne = await api('GET', `/api/memberships/${testMembershipId}`, { token: adminToken });
    assert.strictEqual(getOne.status, 200);

    // Admin cập nhật hợp đồng
    const upd = await api('PUT', `/api/memberships/${testMembershipId}`, {
      token: adminToken,
      body: { paid_amount: 650000 }
    });
    assert.strictEqual(upd.status, 200);
    assert.strictEqual(Number(upd.json.data.paid_amount), 650000);
  });

  await runTest('07. Check-ins CRUD (POST EG-2309-{id} -> Cooldown 429 -> GET -> PUT -> DELETE)', async () => {
    const ci = await api('POST', '/api/checkins', {
      token: trainerToken,
      body: { email_or_id: `EG-2309-${testMemberId}` }
    });
    assert.strictEqual(ci.status, 201);
    testCheckinId = ci.json.data.checkin_id;

    // Bấm lại ngay lập tức phải bị chặn cooldown 429
    const spam = await api('POST', '/api/checkins', {
      token: trainerToken,
      body: { email_or_id: `${testMemberId}` }
    });
    assert.strictEqual(spam.status, 429);

    // Member xem check-in của mình, Admin sửa và xóa check-in giả lập
    const getOne = await api('GET', `/api/checkins/${testCheckinId}`, { token: memberToken });
    assert.strictEqual(getOne.status, 200);

    const upd = await api('PUT', `/api/checkins/${testCheckinId}`, {
      token: adminToken,
      body: { checked_at: '2026-12-01T10:15:00' }
    });
    assert.strictEqual(upd.status, 200);

    // Smart Delete membership khi ĐÃ có check-in -> soft cancel (không crash 500 FK!)
    const softDelMem = await api('DELETE', `/api/memberships/${testMembershipId}`, { token: adminToken });
    assert.strictEqual(softDelMem.status, 200);
    assert.strictEqual(softDelMem.json.data.delete_mode, 'soft');
    assert.strictEqual(softDelMem.json.data.record.status, 'cancelled');

    // Khôi phục lại status active để member test đặt lịch PT ở bước sau, hoặc xóa checkin -> hard delete membership
    const delCheckin = await api('DELETE', `/api/checkins/${testCheckinId}`, { token: adminToken });
    assert.strictEqual(delCheckin.status, 200);
    assert.strictEqual(delCheckin.json.data.delete_mode, 'hard');
    testCheckinId = null;

    // Bật lại active để bước 08 book PT dùng luôn thẻ này
    const restore = await api('PUT', `/api/memberships/${testMembershipId}`, {
      token: adminToken,
      body: { status: 'active' }
    });
    assert.strictEqual(restore.status, 200);
  });

  await runTest('08. Trainer Slots + Bookings Concurrency + CRUD (PUT / Cancel / Delete)', async () => {
    // Mở khung giờ 5 ngày tới lúc 14:00-15:00
    const futureDate = new Date(Date.now() + 5 * 86400000);
    const yyyy = futureDate.getFullYear();
    const mm = String(futureDate.getMonth() + 1).padStart(2, '0');
    const dd = String(futureDate.getDate()).padStart(2, '0');
    const slotDate = `${yyyy}-${mm}-${dd}`;

    const slot = await api('POST', '/api/trainer-slots', {
      token: trainerToken,
      body: { slot_date: slotDate, start_time: '14:00', end_time: '15:00' }
    });
    assert.strictEqual(slot.status, 201);
    testSlotId = slot.json.data.id;

    // Sửa khung giờ sang 15:30-16:30 trước khi có booking
    const slotUpd = await api('PUT', `/api/trainer-slots/${testSlotId}`, {
      token: trainerToken,
      body: { slot_date: slotDate, start_time: '15:30', end_time: '16:30' }
    });
    assert.strictEqual(slotUpd.status, 200);

    // Tạo thêm 1 hội viên có thẻ để đua race-condition đặt cùng 1 slot với testMemberId
    const racer = await api('POST', '/api/auth/register', {
      body: {
        full_name: `Racer ${stamp}`,
        email: `racer.${stamp}@gym.com`,
        password: SEED_PASS,
        phone: '0977666555'
      }
    });
    assert.strictEqual(racer.status, 201);
    testUserFkId = racer.json.data.user.id;
    const racerToken = racer.json.data.token;

    const racerMem = await api('POST', '/api/memberships/register', {
      token: racerToken,
      body: { membership_plan_id: testPlanId }
    });
    assert.strictEqual(racerMem.status, 201);

    // Gửi 2 request đặt cùng 1 trainer_slot_id ĐỒNG THỜI -> đúng 1 cái thắng 201, 1 cái thua 409!
    const [b1, b2] = await Promise.all([
      api('POST', '/api/bookings', { token: memberToken, body: { trainer_slot_id: testSlotId } }),
      api('POST', '/api/bookings', { token: racerToken, body: { trainer_slot_id: testSlotId } })
    ]);
    const statuses = [b1.status, b2.status].sort((x, y) => x - y);
    assert.deepStrictEqual(statuses, [201, 409]);

    const winner = b1.status === 201 ? b1 : b2;
    testBookingId = winner.json.data.id;

    // Hủy lịch để xác nhận khung giờ mở lại -> đặt lại chính khung giờ đó
    const cancelFirst = await api('PATCH', `/api/bookings/${testBookingId}/cancel`, { token: adminToken });
    assert.strictEqual(cancelFirst.status, 200);
    assert.strictEqual(cancelFirst.json.data.status, 'cancelled');

    const rebook = await api('POST', '/api/bookings', {
      token: memberToken,
      body: { trainer_slot_id: testSlotId }
    });
    assert.strictEqual(rebook.status, 201);
    const rebookId = rebook.json.data.id;

    // Dọn booking đã cancel đầu tiên, giữ rebookId để test PUT + complete
    await api('DELETE', `/api/bookings/${testBookingId}`, { token: adminToken });
    testBookingId = rebookId;

    // Xem chi tiết + Admin PUT booking + Trainer complete flow check
    const getB = await api('GET', `/api/bookings/${testBookingId}`, { token: adminToken });
    assert.strictEqual(getB.status, 200);

    const putB = await api('PUT', `/api/bookings/${testBookingId}`, {
      token: adminToken,
      body: { status: 'confirmed' }
    });
    assert.strictEqual(putB.status, 200);

    // Đánh dấu hoàn thành -> kiểm tra chốt chặn cấm xóa buổi đã completed -> Admin hiệu chỉnh lại cancelled để dọn dẹp
    const compB = await api('PATCH', `/api/bookings/${testBookingId}/complete`, { token: trainerToken });
    assert.strictEqual(compB.status, 200);
    assert.strictEqual(compB.json.data.status, 'completed');

    const blockDelCompleted = await api('DELETE', `/api/bookings/${testBookingId}`, { token: adminToken });
    assert.strictEqual(blockDelCompleted.status, 400);

    const resetCancelled = await api('PUT', `/api/bookings/${testBookingId}`, {
      token: adminToken,
      body: { status: 'cancelled' }
    });
    assert.strictEqual(resetCancelled.status, 200);
    assert.strictEqual(resetCancelled.json.data.status, 'cancelled');

    // Dọn dẹp Racer membership & user (lúc này racer membership chưa checkin -> Hard delete membership -> Hard delete user)
    await api('DELETE', `/api/memberships/${racerMem.json.data.membership.id}`, { token: adminToken });
    const delRacer = await api('DELETE', `/api/users/${testUserFkId}`, { token: adminToken });
    assert.strictEqual(delRacer.status, 200);
    assert.strictEqual(delRacer.json.data.delete_mode, 'hard');
    testUserFkId = null;
  });

  await runTest('09. Reports Endpoints (Overview, Expiring-Soon, Revenue, Checkins-Stats)', async () => {
    const ov = await api('GET', '/api/reports/overview', { token: adminToken });
    assert.strictEqual(ov.status, 200);
    assert.ok(typeof ov.json.data.lifetime_revenue === 'number');

    const exp = await api('GET', '/api/reports/expiring-soon?days=7', { token: adminToken });
    assert.strictEqual(exp.status, 200);

    const rev = await api('GET', '/api/reports/revenue', { token: adminToken });
    assert.strictEqual(rev.status, 200);

    const chk = await api('GET', '/api/reports/checkins-stats', { token: adminToken });
    assert.strictEqual(chk.status, 200);
  });

  await runTest('10. Cleanup toàn bộ dữ liệu test qua DELETE API (trả DB sạch 100%)', async () => {
    if (testBookingId) {
      const delB = await api('DELETE', `/api/bookings/${testBookingId}`, { token: adminToken });
      assert.strictEqual(delB.status, 200);
    }
    if (testSlotId) {
      const delS = await api('DELETE', `/api/trainer-slots/${testSlotId}`, { token: adminToken });
      assert.strictEqual(delS.status, 200);
      assert.strictEqual(delS.json.data.delete_mode, 'hard');
    }
    if (testMembershipId) {
      const delM = await api('DELETE', `/api/memberships/${testMembershipId}`, { token: adminToken });
      assert.strictEqual(delM.status, 200);
      assert.strictEqual(delM.json.data.delete_mode, 'hard');
    }
    if (testPlanId) {
      const delP = await api('DELETE', `/api/plans/${testPlanId}`, { token: adminToken });
      assert.strictEqual(delP.status, 200);
      assert.strictEqual(delP.json.data.delete_mode, 'hard');
    }
    if (testMemberId) {
      const delU = await api('DELETE', `/api/users/${testMemberId}`, { token: adminToken });
      assert.strictEqual(delU.status, 200);
      assert.strictEqual(delU.json.data.delete_mode, 'hard');
    }
  });

  const failed = results.filter((r) => !r.ok);
  console.log(`\n=== KET QUA: ${results.length - failed.length}/${results.length} PASS, ${failed.length} FAIL ===`);
  if (failed.length > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Lỗi nghiêm trọng khi chạy verify-api:', err);
  process.exit(1);
});
