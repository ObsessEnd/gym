// ============================================================================
// SCRIPT CLIENT CHO TRANG /api-docs (KHÔNG INLINE SCRIPT, KHÔNG HARDCODE SECRET)
// Tự động nạp đặc tả /api/docs.json, quản lý Bearer JWT và gọi thử API trực tiếp.
// ============================================================================

const state = {
  endpoints: [],
  activeEndpoint: null,
  token: ''
};

const els = {
  healthBadge: document.getElementById('healthBadge'),
  baseUrlLabel: document.getElementById('baseUrlLabel'),
  quickLoginForm: document.getElementById('quickLoginForm'),
  loginEmail: document.getElementById('loginEmail'),
  loginPassword: document.getElementById('loginPassword'),
  bearerTokenInput: document.getElementById('bearerTokenInput'),
  clearTokenBtn: document.getElementById('clearTokenBtn'),
  authStatusText: document.getElementById('authStatusText'),
  endpointCount: document.getElementById('endpointCount'),
  endpointSearch: document.getElementById('endpointSearch'),
  endpointList: document.getElementById('endpointList'),
  emptyNotice: document.getElementById('emptyNotice'),
  requestTester: document.getElementById('requestTester'),
  activeMethodBadge: document.getElementById('activeMethodBadge'),
  activePathText: document.getElementById('activePathText'),
  activeTagBadge: document.getElementById('activeTagBadge'),
  activeSummary: document.getElementById('activeSummary'),
  activeAuthNote: document.getElementById('activeAuthNote'),
  pathParamsBox: document.getElementById('pathParamsBox'),
  pathParamsList: document.getElementById('pathParamsList'),
  queryParamsBox: document.getElementById('queryParamsBox'),
  queryParamsList: document.getElementById('queryParamsList'),
  bodySection: document.getElementById('bodySection'),
  requestBodyInput: document.getElementById('requestBodyInput'),
  resetSampleBodyBtn: document.getElementById('resetSampleBodyBtn'),
  sendRequestBtn: document.getElementById('sendRequestBtn'),
  requestUrlPreview: document.getElementById('requestUrlPreview'),
  responseStatusBadge: document.getElementById('responseStatusBadge'),
  responseLatencyText: document.getElementById('responseLatencyText'),
  responseBodyPre: document.getElementById('responseBodyPre')
};

function updateAuthStatus(message) {
  els.authStatusText.textContent = message;
}

function setToken(token, label = '') {
  state.token = (token || '').trim();
  els.bearerTokenInput.value = state.token;
  if (state.token) {
    sessionStorage.setItem('endgym_api_docs_token', state.token);
    updateAuthStatus(label || 'Đã gắn Bearer Token');
  } else {
    sessionStorage.removeItem('endgym_api_docs_token');
    updateAuthStatus('Chưa đăng nhập');
  }
}

async function checkServerHealth() {
  els.baseUrlLabel.textContent = window.location.origin;
  try {
    const res = await fetch('/api/health');
    const json = await res.json();
    if (res.ok && json.success) {
      els.healthBadge.textContent = `ONLINE • DB: ${json.data.database}`;
      els.healthBadge.className = 'status-pill status-ok';
    } else {
      els.healthBadge.textContent = 'DEGRADED • Lỗi kết nối DB';
      els.healthBadge.className = 'status-pill status-err';
    }
  } catch (_err) {
    els.healthBadge.textContent = 'OFFLINE';
    els.healthBadge.className = 'status-pill status-err';
  }
}

function flattenOpenApiPaths(spec) {
  const methodsOrder = ['get', 'post', 'put', 'patch', 'delete'];
  const list = [];

  for (const [routePath, pathObj] of Object.entries(spec.paths || {})) {
    for (const method of methodsOrder) {
      if (!pathObj[method]) continue;
      const op = pathObj[method];
      const tag = Array.isArray(op.tags) && op.tags.length > 0 ? op.tags[0] : 'General';
      const params = Array.isArray(op.parameters) ? op.parameters : [];
      const exampleBody = op.requestBody?.content?.['application/json']?.example || null;

      list.push({
        id: `${method.toUpperCase()} ${routePath}`,
        method: method.toUpperCase(),
        path: routePath,
        tag,
        summary: op.summary || '',
        requiresAuth: Array.isArray(op.security) && op.security.length > 0,
        pathParams: params.filter((p) => p.in === 'path'),
        queryParams: params.filter((p) => p.in === 'query'),
        exampleBody
      });
    }
  }
  return list;
}

function buildResolvedPathAndQuery() {
  const ep = state.activeEndpoint;
  if (!ep) return '';

  let urlPath = ep.path;
  const pathInputs = els.pathParamsList.querySelectorAll('input[data-param]');
  pathInputs.forEach((input) => {
    const name = input.dataset.param;
    const val = encodeURIComponent(input.value.trim() || `{${name}}`);
    urlPath = urlPath.replace(`{${name}}`, val);
  });

  const queryParts = [];
  const queryInputs = els.queryParamsList.querySelectorAll('input[data-param]');
  queryInputs.forEach((input) => {
    const val = input.value.trim();
    if (val !== '') {
      queryParts.push(`${encodeURIComponent(input.dataset.param)}=${encodeURIComponent(val)}`);
    }
  });

  return queryParts.length > 0 ? `${urlPath}?${queryParts.join('&')}` : urlPath;
}

function refreshUrlPreview() {
  if (!state.activeEndpoint) return;
  els.requestUrlPreview.textContent = `${state.activeEndpoint.method} ${buildResolvedPathAndQuery()}`;
}

function renderParamInputs(container, params, defaultFillFn) {
  container.replaceChildren();
  params.forEach((p) => {
    const label = document.createElement('label');
    label.className = 'param-field';

    const title = document.createElement('span');
    title.textContent = p.name;

    const input = document.createElement('input');
    input.type = 'text';
    input.dataset.param = p.name;
    input.placeholder = p.schema?.enum ? p.schema.enum.join(' | ') : p.name;
    input.value = defaultFillFn(p);
    input.addEventListener('input', refreshUrlPreview);

    label.appendChild(title);
    label.appendChild(input);
    container.appendChild(label);
  });
}

function selectEndpoint(ep) {
  state.activeEndpoint = ep;
  els.emptyNotice.hidden = true;
  els.requestTester.hidden = false;

  els.activeMethodBadge.textContent = ep.method;
  els.activeMethodBadge.className = `method-badge method-${ep.method.toLowerCase()}`;
  els.activePathText.textContent = ep.path;
  els.activeTagBadge.textContent = ep.tag;
  els.activeSummary.textContent = ep.summary;
  els.activeAuthNote.textContent = ep.requiresAuth
    ? 'Yêu cầu Header: Authorization: Bearer <JWT>'
    : 'Endpoint công khai (Public — không bắt buộc Token)';

  if (ep.pathParams.length > 0) {
    els.pathParamsBox.hidden = false;
    renderParamInputs(els.pathParamsList, ep.pathParams, (p) =>
      p.schema?.example !== undefined ? String(p.schema.example) : '1'
    );
  } else {
    els.pathParamsBox.hidden = true;
    els.pathParamsList.replaceChildren();
  }

  if (ep.queryParams.length > 0) {
    els.queryParamsBox.hidden = false;
    renderParamInputs(els.queryParamsList, ep.queryParams, () => '');
  } else {
    els.queryParamsBox.hidden = true;
    els.queryParamsList.replaceChildren();
  }

  if (ep.exampleBody) {
    els.bodySection.hidden = false;
    els.requestBodyInput.value = JSON.stringify(ep.exampleBody, null, 2);
  } else {
    els.bodySection.hidden = true;
    els.requestBodyInput.value = '';
  }

  refreshUrlPreview();

  const items = els.endpointList.querySelectorAll('.endpoint-item');
  items.forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.epId === ep.id);
  });
}

function renderSidebar(filterText = '') {
  const query = filterText.trim().toLowerCase();
  const filtered = state.endpoints.filter(
    (ep) =>
      !query ||
      ep.path.toLowerCase().includes(query) ||
      ep.summary.toLowerCase().includes(query) ||
      ep.tag.toLowerCase().includes(query) ||
      ep.method.toLowerCase().includes(query)
  );

  els.endpointCount.textContent = String(filtered.length);
  els.endpointList.replaceChildren();

  let currentTag = null;
  filtered.forEach((ep) => {
    if (ep.tag !== currentTag) {
      currentTag = ep.tag;
      const groupTitle = document.createElement('div');
      groupTitle.className = 'tag-group-title';
      groupTitle.textContent = currentTag;
      els.endpointList.appendChild(groupTitle);
    }

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'endpoint-item';
    btn.dataset.epId = ep.id;
    if (state.activeEndpoint && state.activeEndpoint.id === ep.id) {
      btn.classList.add('active');
    }

    const badge = document.createElement('span');
    badge.className = `method-badge method-${ep.method.toLowerCase()}`;
    badge.textContent = ep.method;

    const pathSpan = document.createElement('span');
    pathSpan.className = 'endpoint-item-path';
    pathSpan.textContent = ep.path;
    pathSpan.title = ep.summary;

    btn.appendChild(badge);
    btn.appendChild(pathSpan);
    btn.addEventListener('click', () => selectEndpoint(ep));
    els.endpointList.appendChild(btn);
  });
}

async function executeActiveRequest() {
  const ep = state.activeEndpoint;
  if (!ep) return;

  const targetUrl = buildResolvedPathAndQuery();
  const headers = {};
  const options = { method: ep.method, headers };

  if (state.token) {
    headers['Authorization'] = `Bearer ${state.token}`;
  }

  if (ep.exampleBody && !['GET', 'DELETE'].includes(ep.method)) {
    const rawBody = els.requestBodyInput.value.trim();
    if (rawBody) {
      try {
        JSON.parse(rawBody);
      } catch (_err) {
        els.responseStatusBadge.textContent = 'Lỗi cú pháp JSON Body';
        els.responseStatusBadge.className = 'status-pill status-err';
        return;
      }
      headers['Content-Type'] = 'application/json';
      options.body = rawBody;
    }
  }

  const startedAt = performance.now();
  els.sendRequestBtn.disabled = true;
  els.responseStatusBadge.textContent = 'Đang gửi...';
  els.responseStatusBadge.className = 'status-pill status-loading';

  try {
    const res = await fetch(targetUrl, options);
    const elapsedMs = Math.round(performance.now() - startedAt);
    const text = await res.text();
    let prettyText = text;
    try {
      const parsed = JSON.parse(text);
      prettyText = JSON.stringify(parsed, null, 2);
      if (res.ok && ep.path === '/api/auth/login' && parsed.data?.token) {
        setToken(parsed.data.token, `Đăng nhập: ${parsed.data.user.full_name} (${parsed.data.user.role})`);
      }
    } catch (_ignore) {
      // Giữ nguyên text thô nếu server không trả JSON
    }

    els.responseStatusBadge.textContent = `HTTP ${res.status}`;
    els.responseStatusBadge.className = res.ok ? 'status-pill status-ok' : 'status-pill status-err';
    els.responseLatencyText.textContent = `${elapsedMs} ms`;
    els.responseBodyPre.textContent = prettyText;
  } catch (err) {
    els.responseStatusBadge.textContent = 'Network Error';
    els.responseStatusBadge.className = 'status-pill status-err';
    els.responseLatencyText.textContent = '';
    els.responseBodyPre.textContent = String(err.message || err);
  } finally {
    els.sendRequestBtn.disabled = false;
  }
}

async function handleQuickLogin(event) {
  event.preventDefault();
  const email = els.loginEmail.value.trim();
  const password = els.loginPassword.value;

  updateAuthStatus('Đang đăng nhập...');
  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });
    const json = await res.json();
    if (!res.ok || !json.data?.token) {
      updateAuthStatus(json.message || 'Đăng nhập thất bại');
      return;
    }
    setToken(json.data.token, `Đang dùng: ${json.data.user.full_name} [${json.data.user.role}]`);
    els.loginPassword.value = '';
  } catch (_err) {
    updateAuthStatus('Không thể kết nối máy chủ đăng nhập');
  }
}

async function bootstrap() {
  const savedToken = sessionStorage.getItem('endgym_api_docs_token');
  if (savedToken) {
    setToken(savedToken, 'Đã nạp JWT Token từ phiên hiện tại');
  }

  await checkServerHealth();

  try {
    const specRes = await fetch('/api/docs.json');
    const spec = await specRes.json();
    state.endpoints = flattenOpenApiPaths(spec);
    renderSidebar();
    if (state.endpoints.length > 0) {
      selectEndpoint(state.endpoints[0]);
    }
  } catch (err) {
    els.emptyNotice.textContent = `Không tải được /api/docs.json: ${err.message}`;
  }
}

els.quickLoginForm.addEventListener('submit', handleQuickLogin);
els.bearerTokenInput.addEventListener('input', (e) => {
  setToken(e.target.value, e.target.value.trim() ? 'Đã cập nhật Token thủ công' : '');
});
els.clearTokenBtn.addEventListener('click', () => setToken(''));
els.endpointSearch.addEventListener('input', (e) => renderSidebar(e.target.value));
els.resetSampleBodyBtn.addEventListener('click', () => {
  if (state.activeEndpoint?.exampleBody) {
    els.requestBodyInput.value = JSON.stringify(state.activeEndpoint.exampleBody, null, 2);
  }
});
els.sendRequestBtn.addEventListener('click', executeActiveRequest);

bootstrap();
