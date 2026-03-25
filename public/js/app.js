/* ═══════════════════════════════════════════
   KGS 사고연감 AI 조사관 — 프론트엔드
   ═══════════════════════════════════════════ */

// ── 상태 ──────────────────────────────────────
const State = {
  sessionId: crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36),
  isLoading: false,
  docs: [],
  chatHistory: [],  // { role, content }[]
  savedChats: [],   // { id, title, date, messages }[]
  currentChatId: null,
  requiresPassword: false,
  accessGranted: false,
};

// ── DOM 참조 ──────────────────────────────────
const $ = id => document.getElementById(id);
const els = {
  authModal:     () => $('authModal'),
  appWrapper:    () => $('appWrapper'),
  sidebar:       () => $('sidebar'),
  messages:      () => $('messages'),
  chatArea:      () => $('chatArea'),
  userInput:     () => $('userInput'),
  sendBtn:       () => $('sendBtn'),
  docList:       () => $('docList'),
  historyList:   () => $('historyList'),
  welcomeScreen: () => $('welcomeScreen'),
  topBarSub:     () => $('topBarSub'),
  inputFooterL:  () => $('inputFooterLeft'),
  toast:         () => $('toast'),
};

// ── 초기화 ────────────────────────────────────
window.addEventListener('DOMContentLoaded', async () => {
  loadSavedChats();
  renderHistoryList();
  await checkStatus();
  setupDragDrop();
  updateSendBtn();
});

async function checkStatus() {
  try {
    const data = await api('GET', '/api/status');
    State.requiresPassword = data.requiresPassword;
    if (!data.hasKey) showToast('서버 API 키가 설정되지 않았습니다. .env 파일을 확인하세요.', 'error', 5000);
    if (data.requiresPassword && !State.accessGranted) {
      els.authModal().classList.remove('hidden');
    }
  } catch {
    showToast('서버 연결에 실패했습니다.', 'error');
  }
}

// ── 비밀번호 ──────────────────────────────────
async function submitPassword() {
  const pw = $('pwInput').value;
  $('pwBtn').disabled = true;
  try {
    await api('POST', '/api/auth', { password: pw });
    State.accessGranted = true;
    $('pwError').classList.add('hidden');
    els.authModal().classList.add('hidden');
    sessionStorage.setItem('kgs_pw', pw);
  } catch {
    $('pwError').classList.remove('hidden');
  } finally {
    $('pwBtn').disabled = false;
  }
}
$('pwInput')?.addEventListener('keydown', e => { if (e.key === 'Enter') submitPassword(); });

// ── 사이드바 토글 ─────────────────────────────
function toggleSidebar() {
  const sb = els.sidebar();
  sb.classList.toggle('open');
  let overlay = document.querySelector('.sidebar-overlay');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.className = 'sidebar-overlay';
    overlay.onclick = toggleSidebar;
    document.body.appendChild(overlay);
  }
  overlay.classList.toggle('active', sb.classList.contains('open'));
}

// ── 업로드 탭 전환 ────────────────────────────
function switchUploadTab(tab, btn) {
  document.querySelectorAll('.upload-panel').forEach(p => p.classList.remove('active'));
  document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
  $('upload' + (tab === 'file' ? 'File' : 'Url')).classList.add('active');
  btn.classList.add('active');
}

// ── 파일 업로드 ───────────────────────────────
async function handleFileUpload(files) {
  if (!files?.length) return;
  const formData = new FormData();
  for (const f of files) formData.append('files', f);
  showLoadingBar(true);
  try {
    const data = await apiForm('/api/upload', formData);
    for (const r of data.results) {
      if (r.ok) {
        State.docs.push({ name: r.name, pages: r.pages, chunks: r.chunks });
        showToast(`✓ ${r.name} 업로드 완료 (${r.pages}페이지)`, 'success');
      } else {
        showToast(`✗ ${r.name}: ${r.error}`, 'error');
      }
    }
    renderDocList();
    updateTopBarSub();
    hideWelcome();
  } catch (e) {
    showToast('업로드 실패: ' + e.message, 'error');
  } finally {
    showLoadingBar(false);
  }
}

// ── URL 업로드 ────────────────────────────────
async function handleUrlUpload() {
  const url = $('urlInput').value.trim();
  if (!url.startsWith('http')) { showToast('올바른 URL을 입력하세요.', 'error'); return; }
  showLoadingBar(true);
  $('urlInput').disabled = true;
  try {
    const data = await api('POST', '/api/load-url', { url, sessionId: State.sessionId });
    State.docs.push({ name: data.name, pages: data.pages, chunks: data.chunks });
    $('urlInput').value = '';
    showToast(`✓ ${data.name} 로드 완료`, 'success');
    renderDocList();
    updateTopBarSub();
    hideWelcome();
  } catch (e) {
    showToast('URL 로드 실패: ' + e.message, 'error');
  } finally {
    showLoadingBar(false);
    $('urlInput').disabled = false;
  }
}

// ── 문서 목록 렌더 ────────────────────────────
function renderDocList() {
  const list = els.docList();
  if (!State.docs.length) {
    list.innerHTML = '<div class="doc-empty">업로드된 파일이 없습니다</div>';
    updateSendBtn(); return;
  }
  list.innerHTML = State.docs.map((d, i) => `
    <div class="doc-item">
      <span class="doc-icon">📄</span>
      <div class="doc-info">
        <div class="doc-name" title="${d.name}">${d.name}</div>
        <div class="doc-meta">${d.pages}페이지 · ${d.chunks}청크</div>
      </div>
      <button class="doc-del" onclick="removeDoc(${i})" title="삭제">✕</button>
    </div>
  `).join('');
  updateSendBtn();
}

async function removeDoc(idx) {
  const doc = State.docs[idx];
  try {
    await api('DELETE', `/api/docs/${encodeURIComponent(doc.name)}`);
    State.docs.splice(idx, 1);
    renderDocList();
    updateTopBarSub();
    showToast(`${doc.name} 삭제됨`);
  } catch (e) {
    showToast('삭제 실패: ' + e.message, 'error');
  }
}

// ── 채팅 전송 ─────────────────────────────────
async function sendMessage() {
  const input = els.userInput();
  const msg = input.value.trim();
  if (!msg || State.isLoading) return;

  input.value = '';
  autoResize(input);
  hideWelcome();

  appendUserMsg(msg);
  State.chatHistory.push({ role: 'user', content: msg });

  State.isLoading = true;
  updateSendBtn();

  const typingEl = appendTyping();

  try {
    const data = await api('POST', '/api/chat', {
      message: msg,
      history: State.chatHistory.slice(-8),
      sessionId: State.sessionId
    });
    typingEl.remove();

    appendBotMsg(data.answer, data.sources || []);
    State.chatHistory.push({ role: 'assistant', content: data.answer });

    // 첫 메시지면 대화 제목으로 저장
    if (State.chatHistory.length === 2) {
      saveCurrentChat(msg.slice(0, 40) + (msg.length > 40 ? '…' : ''));
    } else {
      updateCurrentChat();
    }
  } catch (e) {
    typingEl.remove();
    appendBotMsg(`오류가 발생했습니다: ${e.message}\n\n서버 연결 상태와 PDF 업로드 여부를 확인해 주세요.`, []);
  } finally {
    State.isLoading = false;
    updateSendBtn();
  }
}

function quickAsk(q) {
  if (!State.docs.length) { showToast('먼저 사고연감 PDF를 업로드하세요.', 'error'); return; }
  els.userInput().value = q;
  autoResize(els.userInput());
  sendMessage();
}

// ── 메시지 렌더 ──────────────────────────────
function appendUserMsg(text) {
  const msgs = els.messages();
  const div = document.createElement('div');
  div.className = 'msg-group user';
  div.innerHTML = `
    <div class="msg-label"><span class="label-icon user-icon">나</span><span>나 · ${now()}</span></div>
    <div class="bubble">${escHtml(text)}</div>
    <div class="msg-actions">
      <button class="action-btn" onclick="copyText(this)" data-text="${escAttr(text)}">📋 복사</button>
    </div>`;
  msgs.appendChild(div);
  scrollBottom();
}

function appendBotMsg(text, sources) {
  const msgs = els.messages();
  const div = document.createElement('div');
  div.className = 'msg-group bot';
  const sourcesHtml = sources.length
    ? `<div class="sources-tag">📚 출처: ${sources.map(s => `<span class="source-chip">${s}</span>`).join('')}</div>`
    : '';
  div.innerHTML = `
    <div class="msg-label"><span class="label-icon">AI</span><span>KGS AI 조사관 · ${now()}</span></div>
    <div class="bubble">${renderMarkdown(text)}</div>
    ${sourcesHtml}
    <div class="msg-actions">
      <button class="action-btn" onclick="copyText(this)" data-text="${escAttr(text)}">📋 복사</button>
      <button class="action-btn" onclick="shareMsg(this)" data-text="${escAttr(text)}">🔗 공유</button>
    </div>`;
  msgs.appendChild(div);
  scrollBottom();
}

function appendTyping() {
  const msgs = els.messages();
  const div = document.createElement('div');
  div.className = 'msg-group bot';
  div.innerHTML = `
    <div class="msg-label"><span class="label-icon">AI</span><span>KGS AI 조사관</span></div>
    <div class="typing-indicator">
      <div class="typing-dot"></div><div class="typing-dot"></div><div class="typing-dot"></div>
    </div>`;
  msgs.appendChild(div);
  scrollBottom();
  return div;
}

// ── 마크다운 렌더 (경량) ─────────────────────
function renderMarkdown(text) {
  return text
    .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
    .replace(/^### (.+)$/gm, '<h3>$1</h3>')
    .replace(/^## (.+)$/gm, '<h2>$1</h2>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/`(.+?)`/g, '<code>$1</code>')
    .replace(/^---+$/gm, '<hr>')
    .replace(/^> (.+)$/gm, '<blockquote>$1</blockquote>')
    .replace(/^\d+\. (.+)$/gm, (_, p) => `<li>${p}</li>`)
    .replace(/^[-*] (.+)$/gm, (_, p) => `<li>${p}</li>`)
    .replace(/(<li>.*<\/li>\n?)+/g, m => `<ul>${m}</ul>`)
    .replace(/\n{2,}/g, '</p><p>')
    .replace(/\n/g, '<br>')
    .replace(/^(?!<[hul]|<blockquote|<hr|<p)(.+)/gm, '<p>$1</p>');
}

// ── 대화 내역 저장·불러오기 ──────────────────
function saveCurrentChat(title) {
  const chat = {
    id: Date.now().toString(36),
    title,
    date: new Date().toLocaleDateString('ko-KR'),
    messages: [...State.chatHistory]
  };
  State.savedChats.unshift(chat);
  State.currentChatId = chat.id;
  persistChats();
  renderHistoryList();
}

function updateCurrentChat() {
  if (!State.currentChatId) return;
  const idx = State.savedChats.findIndex(c => c.id === State.currentChatId);
  if (idx >= 0) {
    State.savedChats[idx].messages = [...State.chatHistory];
    persistChats();
  }
}

function loadChat(id) {
  const chat = State.savedChats.find(c => c.id === id);
  if (!chat) return;
  State.currentChatId = id;
  State.chatHistory = [...chat.messages];
  els.messages().innerHTML = '';
  // 재렌더
  for (let i = 0; i < chat.messages.length; i++) {
    const m = chat.messages[i];
    if (m.role === 'user') appendUserMsg(m.content);
    else appendBotMsg(m.content, []);
  }
  hideWelcome();
  renderHistoryList();
  if (window.innerWidth <= 768) toggleSidebar();
}

function deleteChat(id, e) {
  e.stopPropagation();
  State.savedChats = State.savedChats.filter(c => c.id !== id);
  if (State.currentChatId === id) newChat();
  persistChats();
  renderHistoryList();
}

function clearHistory() {
  if (!State.savedChats.length) return;
  if (!confirm('저장된 대화 내역을 모두 삭제하시겠습니까?')) return;
  State.savedChats = [];
  State.currentChatId = null;
  persistChats();
  renderHistoryList();
  newChat();
}

function newChat() {
  State.chatHistory = [];
  State.currentChatId = null;
  els.messages().innerHTML = '';
  const ws = els.welcomeScreen();
  if (ws) ws.style.display = '';
  renderHistoryList();
  els.userInput().focus();
}

function persistChats() {
  try {
    localStorage.setItem('kgs_chats', JSON.stringify(State.savedChats.slice(0, 50)));
  } catch {}
}

function loadSavedChats() {
  try {
    const raw = localStorage.getItem('kgs_chats');
    if (raw) State.savedChats = JSON.parse(raw);
  } catch {}
}

function renderHistoryList() {
  const list = els.historyList();
  if (!State.savedChats.length) {
    list.innerHTML = '<div class="doc-empty">저장된 대화가 없습니다</div>';
    return;
  }
  list.innerHTML = State.savedChats.map(c => `
    <div class="history-item ${c.id === State.currentChatId ? 'active' : ''}" onclick="loadChat('${c.id}')">
      <span class="h-icon">💬</span>
      <div class="h-info">
        <div class="h-title">${escHtml(c.title)}</div>
        <div class="h-date">${c.date}</div>
      </div>
      <button class="h-del" onclick="deleteChat('${c.id}', event)" title="삭제">✕</button>
    </div>
  `).join('');
}

// ── 복사·공유 ────────────────────────────────
function copyText(btn) {
  const text = btn.dataset.text;
  navigator.clipboard.writeText(text).then(() => showToast('클립보드에 복사됐습니다', 'success'));
}

function shareMsg(btn) {
  const text = btn.dataset.text;
  if (navigator.share) {
    navigator.share({ title: 'KGS 사고연감 AI 조사관', text: text.slice(0, 200) + '...' });
  } else {
    navigator.clipboard.writeText(text).then(() => showToast('공유 링크가 클립보드에 복사됐습니다', 'success'));
  }
}

// ── 드래그앤드롭 ──────────────────────────────
function setupDragDrop() {
  const zone = $('dropZone');
  if (!zone) return;
  ['dragenter','dragover'].forEach(e => zone.addEventListener(e, ev => { ev.preventDefault(); zone.classList.add('dragging'); }));
  ['dragleave','drop'].forEach(e => zone.addEventListener(e, ev => { ev.preventDefault(); zone.classList.remove('dragging'); }));
  zone.addEventListener('drop', ev => { handleFileUpload(ev.dataTransfer.files); });
}

// ── 유틸 ─────────────────────────────────────
function updateSendBtn() {
  const hasDocs = State.docs.length > 0;
  const hasText = els.userInput()?.value.trim().length > 0;
  const btn = els.sendBtn();
  if (btn) btn.disabled = !(hasDocs && hasText && !State.isLoading);
}

function updateTopBarSub() {
  const sub = els.topBarSub();
  if (!sub) return;
  if (State.docs.length === 0) { sub.textContent = '파일을 업로드하여 시작하세요'; return; }
  sub.textContent = `사고연감 ${State.docs.length}건 로드됨 · 총 ${State.docs.reduce((a,d)=>a+d.pages,0)}페이지`;
}

function hideWelcome() {
  const ws = els.welcomeScreen();
  if (ws) ws.style.display = 'none';
}

function autoResize(el) {
  el.style.height = 'auto';
  el.style.height = Math.min(el.scrollHeight, 160) + 'px';
  updateSendBtn();
}

function handleInputKey(e) {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); }
}

function scrollBottom() {
  const ca = els.chatArea();
  if (ca) ca.scrollTop = ca.scrollHeight;
}

function now() {
  return new Date().toLocaleTimeString('ko-KR', { hour:'2-digit', minute:'2-digit' });
}

function escHtml(t) {
  return String(t).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
function escAttr(t) {
  return String(t).replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}

function showToast(msg, type='', duration=2800) {
  const t = els.toast();
  t.textContent = msg;
  t.className = `toast${type ? ' '+type : ''}`;
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.add('hidden'), duration);
}

function showLoadingBar(show) {
  let bar = document.querySelector('.loading-bar');
  if (show) {
    if (!bar) { bar = document.createElement('div'); bar.className = 'loading-bar'; document.body.prepend(bar); }
  } else {
    bar?.remove();
  }
}

// ── API 헬퍼 ─────────────────────────────────
async function api(method, url, body) {
  const pw = sessionStorage.getItem('kgs_pw') || '';
  const opts = {
    method,
    headers: {
      'Content-Type': 'application/json',
      'x-session-id': State.sessionId,
      ...(pw ? { 'x-access-password': pw } : {})
    },
  };
  if (body && method !== 'GET') opts.body = JSON.stringify(body);
  const res = await fetch(url, opts);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

async function apiForm(url, formData) {
  const pw = sessionStorage.getItem('kgs_pw') || '';
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'x-session-id': State.sessionId,
      ...(pw ? { 'x-access-password': pw } : {})
    },
    body: formData
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}
