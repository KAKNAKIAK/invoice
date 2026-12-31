
// =======================================================================
// 1. 전역 변수 및 설정
// =======================================================================
// var로 선언해 local_bridge.js가 window.*로 현재 상태를 직접 읽을 수 있게 유지
var quoteGroupsData = {}; // 모든 견적 그룹의 데이터를 저장하는 핵심 객체 (현재 활성 세션과 동기화됨)
var groupCounter = 0;
var activeGroupId = null;
let currentFileHandle = null;

const ROW_DEFINITIONS = [
    { id: 'airfare', label: '항공', type: 'costInput' }, { id: 'hotel', label: '호텔', type: 'costInput' },
    { id: 'ground', label: '지상', type: 'costInput' }, { id: 'commission', label: '커미션', type: 'costInput' },
    { id: 'addDynamicRow', label: '+', type: 'button' }, { id: 'insurance', label: '보험', type: 'costInput' },
    { id: 'netCost', label: '넷가', type: 'calculated' }, { id: 'salesPrice', label: '상품가', type: 'salesInput' },
    { id: 'profitPerPerson', label: '1인수익', type: 'calculated' }, { id: 'profitMargin', label: '1인수익률', type: 'calculatedPercentage' }
];

// Firebase 연동 관련 변수 및 초기화 (메인 앱)
const firebaseConfig = {
    apiKey: "AIzaSyC7eXBtNczq0ylN5UZNyZaMUH3M-6Gicvc",
    authDomain: "memo-1-e9ee8.firebaseapp.com",
    projectId: "memo-1-e9ee8",
    storageBucket: "memo-1-e9ee8.appspot.com",
    messagingSenderId: "787316238134",
    appId: "1:787316238134:web:20b136703e76ff3de67597",
    measurementId: "G-WGB4VSG0MP"
};
const fbApp = firebase.initializeApp(firebaseConfig, 'memoApp');
const db = firebase.firestore(fbApp);
const DEFAULT_MEMO_TEXT = '지원어려울시 업셀링 요청';
const AUTOSAVE_STORAGE_KEY = 'invoice_quote_autosave_v1';
let autosaveTimerId = null;
let isRestoringAutosave = false;
let lastProcessedGdsTimestamp = 0;
const shortUrlHistoryItems = [];

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function sanitizeUrl(rawUrl, fallback = '') {
    const trimmed = String(rawUrl ?? '').trim();
    if (!trimmed) return fallback;
    if (/^(https?:\/\/|\/|\.\.?\/)/i.test(trimmed)) {
        return trimmed;
    }
    return fallback;
}

function openHtmlPreviewModal(title, htmlDoc) {
    let modal = document.getElementById('inPageHtmlPreviewModal');
    if (modal) modal.remove();

    modal = document.createElement('div');
    modal.id = 'inPageHtmlPreviewModal';
    modal.setAttribute('data-local-transient', 'true');
    modal.className = 'fixed inset-0 bg-gray-900/60 flex items-center justify-center z-[1100] p-4';
    modal.innerHTML = `
        <div class="bg-white rounded-xl shadow-2xl w-full max-w-5xl flex flex-col overflow-hidden" style="height: min(86vh, 860px);">
            <div class="flex items-center justify-between px-4 py-3 border-b bg-gray-50">
                <h3 class="text-base font-bold text-gray-800">${escapeHtml(title || '미리보기')}</h3>
                <div class="flex items-center gap-2">
                    <button type="button" id="previewModalOpenTabBtn" class="btn btn-sm btn-outline bg-white"><i class="fas fa-external-link-alt mr-1"></i>새 탭에서 열기</button>
                    <button type="button" id="previewModalCloseBtn" class="btn btn-sm btn-secondary">닫기 (ESC)</button>
                </div>
            </div>
            <iframe id="previewModalIframe" title="${escapeHtml(title || '미리보기')}" sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox" class="w-full flex-1 border-0 bg-gray-100"></iframe>
        </div>
    `;
    document.body.appendChild(modal);

    const iframe = modal.querySelector('#previewModalIframe');
    iframe.srcdoc = htmlDoc;

    const closeModal = () => {
        document.removeEventListener('keydown', onEsc);
        modal.remove();
    };
    const onEsc = (e) => {
        if (e.key === 'Escape') closeModal();
    };
    document.addEventListener('keydown', onEsc);
    modal.addEventListener('click', (e) => {
        if (e.target === modal) closeModal();
    });
    modal.querySelector('#previewModalCloseBtn').addEventListener('click', closeModal);
    modal.querySelector('#previewModalOpenTabBtn').addEventListener('click', () => {
        const blob = new Blob([htmlDoc], { type: 'text/html;charset=utf-8' });
        const blobUrl = URL.createObjectURL(blob);
        const win = window.open(blobUrl, '_blank', 'noopener');
        if (!win) {
            showToastMessage('브라우저에서 새 탭 열기가 차단되었습니다. 현재 창 미리보기를 이용해주세요.', true);
            URL.revokeObjectURL(blobUrl);
        } else {
            setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
        }
    });
}

function shortenViaJsonp(targetUrl) {
    return new Promise((resolve, reject) => {
        const cbName = '__isgd_cb_' + Date.now() + '_' + Math.floor(Math.random() * 10000);
        const script = document.createElement('script');
        let settled = false;
        const cleanup = () => {
            try { delete window[cbName]; } catch (_) { window[cbName] = undefined; }
            if (script.parentNode) script.parentNode.removeChild(script);
        };
        const timer = setTimeout(() => {
            if (settled) return;
            settled = true;
            cleanup();
            reject(new Error('단축 서버 응답 시간 초과'));
        }, 8000);

        window[cbName] = (data) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            cleanup();
            if (data && data.shorturl) resolve(data.shorturl);
            else reject(new Error((data && data.errormessage) || 'URL 단축 실패'));
        };
        script.onerror = () => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            cleanup();
            reject(new Error('URL 단축 서비스 연결 실패'));
        };
        script.src = `https://is.gd/create.php?format=json&callback=${encodeURIComponent(cbName)}&url=${encodeURIComponent(targetUrl)}`;
        document.head.appendChild(script);
    });
}

async function shortenUrlNative(rawUrl) {
    let target = String(rawUrl || '').trim();
    if (!target) throw new Error('단축할 URL을 입력해주세요.');
    if (!/^https?:\/\//i.test(target)) {
        target = 'https://' + target;
    }
    try {
        new URL(target);
    } catch (_) {
        throw new Error('유효한 URL 형식이 아닙니다.');
    }

    const isLocalHost = window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost';
    if (isLocalHost) {
        try {
            const resp = await fetch('/api/shorten-url', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ url: target })
            });
            if (resp.ok) {
                const json = await resp.json();
                if (json && json.ok && json.shortUrl) return json.shortUrl;
            }
        } catch (_) {}
    }

    return await shortenViaJsonp(target);
}

function renderShortUrlHistory() {
    const listEl = document.getElementById('nativeShortUrlHistory');
    if (!listEl) return;
    listEl.innerHTML = shortUrlHistoryItems.map((item, idx) => `
        <li class="flex items-center justify-between gap-2 py-1 px-2 bg-gray-50 rounded border border-gray-100">
            <a href="${escapeHtml(sanitizeUrl(item.shortUrl, '#'))}" target="_blank" rel="noopener noreferrer" class="text-indigo-600 hover:underline truncate font-medium" title="${escapeHtml(item.longUrl)}">${escapeHtml(item.shortUrl)}</a>
            <button type="button" data-short-idx="${idx}" class="native-short-history-copy text-gray-500 hover:text-indigo-600 whitespace-nowrap" title="복사"><i class="far fa-copy"></i></button>
        </li>
    `).join('');
}

function bindNativeUrlShortener() {
    const box = document.getElementById('nativeUrlShortenerBox');
    if (!box) return;
    const input = document.getElementById('nativeShortUrlInput');
    const btn = document.getElementById('nativeShortUrlBtn');
    const resultWrap = document.getElementById('nativeShortUrlResultWrap');
    const resultLink = document.getElementById('nativeShortUrlResultLink');
    const copyBtn = document.getElementById('nativeShortUrlCopyBtn');
    const historyEl = document.getElementById('nativeShortUrlHistory');

    renderShortUrlHistory();

    if (btn && !btn.__shortenerBound) {
        btn.__shortenerBound = true;
        const executeShorten = async () => {
            const raw = (input?.value || '').trim();
            if (!raw) {
                showToastMessage('단축할 URL을 입력해주세요.', true);
                input?.focus();
                return;
            }
            const originalHtml = btn.innerHTML;
            btn.disabled = true;
            btn.innerHTML = '<i class="fas fa-spinner fa-spin mr-1"></i> 단축 중';
            try {
                const shortUrl = await shortenUrlNative(raw);
                if (resultWrap && resultLink) {
                    resultLink.textContent = shortUrl;
                    resultLink.href = sanitizeUrl(shortUrl, '#');
                    resultWrap.classList.remove('hidden');
                }
                shortUrlHistoryItems.unshift({ longUrl: raw, shortUrl });
                if (shortUrlHistoryItems.length > 4) shortUrlHistoryItems.length = 4;
                renderShortUrlHistory();
                await navigator.clipboard.writeText(shortUrl).catch(() => {});
                if (window.LucianCopy) window.LucianCopy.pulse(btn);
                showToastMessage(`단축 URL이 복사되었습니다: ${shortUrl}`);
            } catch (err) {
                showToastMessage(err.message || 'URL 단축에 실패했습니다.', true);
            } finally {
                btn.disabled = false;
                btn.innerHTML = originalHtml;
            }
        };
        btn.addEventListener('click', executeShorten);
        if (input && !input.__shortenerKeyBound) {
            input.__shortenerKeyBound = true;
            input.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    executeShorten();
                }
            });
        }
    }

    if (copyBtn && !copyBtn.__shortenerCopyBound) {
        copyBtn.__shortenerCopyBound = true;
        copyBtn.addEventListener('click', () => {
            const url = resultLink?.textContent || '';
            if (url) copyToClipboard(url, '단축 URL');
        });
    }

    if (historyEl && !historyEl.__shortenerHistBound) {
        historyEl.__shortenerHistBound = true;
        historyEl.addEventListener('click', (e) => {
            const copyHistBtn = e.target.closest('.native-short-history-copy');
            if (!copyHistBtn) return;
            const item = shortUrlHistoryItems[Number(copyHistBtn.dataset.shortIdx)];
            if (item && item.shortUrl) copyToClipboard(item.shortUrl, '단축 URL');
        });
    }
}

function handleIncomingGdsPayload(payload) {
    if (!payload || !Array.isArray(payload.flights) || payload.flights.length === 0) return;
    const ts = Number(payload.ts) || 0;
    if (ts > 0 && ts === lastProcessedGdsTimestamp) return;
    if (ts > 0) lastProcessedGdsTimestamp = ts;
    addFlightsFromParser(payload.flights);
}

function setupGdsMultiChannelReceiver() {
    if (window.__gdsReceiverActive) return;
    window.__gdsReceiverActive = true;

    window.addEventListener('message', (ev) => {
        if (ev.origin !== window.location.origin) return;
        if (ev.data && ev.data.type === 'GDS_PARSED_FLIGHTS') {
            handleIncomingGdsPayload(ev.data);
        }
    });

    if (typeof BroadcastChannel !== 'undefined') {
        try {
            const gdsCh = new BroadcastChannel('invoice_gds_channel');
            gdsCh.onmessage = (ev) => {
                if (ev.data && ev.data.type === 'GDS_PARSED_FLIGHTS') handleIncomingGdsPayload(ev.data);
            };
            const localCh = new BroadcastChannel('invoice_local_channel');
            localCh.onmessage = (ev) => {
                if (ev.data && ev.data.type === 'GDS_PARSED_FLIGHTS') handleIncomingGdsPayload(ev.data);
            };
        } catch (_) {}
    }

    window.addEventListener('storage', (ev) => {
        if (ev.key === '__invoice_gds_payload__' && ev.newValue) {
            try {
                const parsed = JSON.parse(ev.newValue);
                handleIncomingGdsPayload(parsed);
            } catch (_) {}
        }
    });
}

function hasMeaningfulSessionContent(serializedSessions) {
    if (!Array.isArray(serializedSessions) || serializedSessions.length === 0) return false;
    if (serializedSessions.length > 1) return true;
    const s = serializedSessions[0];
    if (!s) return false;
    if (s.dirty) return true;
    if (Array.isArray(s.customerInfo) && s.customerInfo.some(c => (c.name || '').trim() || (c.phone || '').trim() || (c.email || '').trim())) return true;
    if (Array.isArray(s.memoTabs) && (s.memoTabs.length > 1 || s.memoTabs.some(t => (t.content || '').trim() && (t.content || '').trim() !== DEFAULT_MEMO_TEXT))) return true;
    const groups = Object.values(s.quoteGroupsData || {});
    if (groups.length > 1) return true;
    for (const g of groups) {
        if ((g.inclusionText || '').trim() || (g.exclusionText || '').trim()) return true;
        if (Array.isArray(g.flightSchedule) && g.flightSchedule.length > 0) return true;
        if (Array.isArray(g.priceInfo) && g.priceInfo.length > 0) return true;
        if (g.itineraryData && ((g.itineraryData.title || '').trim() || (g.itineraryData.days || []).some(d => (d.activities || []).length > 0))) return true;
        if (g.hotelMakerData && (g.hotelMakerData.allHotelData || []).some(h => (h.nameEn || '').trim() || (h.description || '').trim() || (h.website || '').trim() || (h.image || '').trim() || ((h.nameKo || '').trim() && !/^새 호텔 \d+$/.test(h.nameKo.trim())))) return true;
        if (Array.isArray(g.calculators) && g.calculators.some(c => (c.pnr || '').trim())) return true;
    }
    return false;
}

function saveAutosaveSnapshot() {
    if (isRestoringAutosave || filesManager.size === 0) return;
    try {
        const activeSession = getCurrentSession();
        if (activeSession) {
            if (activeGroupId) syncGroupUIToData(activeGroupId);
            syncActiveMemoTabContentFromTextarea();
            activeSession.customerInfo = getCustomerData();
            activeSession.quoteGroupsData = quoteGroupsData;
            activeSession.groupCounter = groupCounter;
            activeSession.activeGroupId = activeGroupId;
        }

        const sessions = [];
        let activeIdx = 0;
        let idx = 0;
        filesManager.forEach((session, fid) => {
            if (fid === currentFileId) activeIdx = idx;
            sessions.push({
                displayName: session.displayName || '새 견적서',
                quoteGroupsData: session.quoteGroupsData || {},
                groupCounter: session.groupCounter || 0,
                activeGroupId: session.activeGroupId || null,
                memoText: session.memoText || '',
                memoTabs: Array.isArray(session.memoTabs) ? session.memoTabs : [],
                activeMemoTabId: session.activeMemoTabId || null,
                customerInfo: Array.isArray(session.customerInfo) ? session.customerInfo : [],
                dirty: Boolean(session.dirty)
            });
            idx++;
        });

        localStorage.setItem(AUTOSAVE_STORAGE_KEY, JSON.stringify({
            version: 1,
            savedAt: Date.now(),
            activeIdx,
            sessions
        }));
    } catch (err) {
        console.warn('자동 임시저장 실패:', err);
    }
}

function scheduleAutosave() {
    if (isRestoringAutosave) return;
    clearTimeout(autosaveTimerId);
    autosaveTimerId = setTimeout(saveAutosaveSnapshot, 500);
}

function restoreFromAutosaveIfAvailable() {
    try {
        const raw = localStorage.getItem(AUTOSAVE_STORAGE_KEY);
        if (!raw) return false;
        const parsed = JSON.parse(raw);
        if (!parsed || !Array.isArray(parsed.sessions) || !hasMeaningfulSessionContent(parsed.sessions)) {
            return false;
        }

        isRestoringAutosave = true;
        filesManager.clear();
        currentFileId = null;
        fileIdCounter = 0;
        const tabsContainer = document.getElementById('fileTabsContainer');
        if (tabsContainer) tabsContainer.innerHTML = '';

        const createdIds = [];
        parsed.sessions.forEach((sData, idx) => {
            fileIdCounter++;
            const fid = `file_${fileIdCounter}_${Date.now()}_${idx}`;
            const session = new FileSession(fid, sData.displayName || `새 견적서`);
            session.quoteGroupsData = sData.quoteGroupsData || {};
            session.groupCounter = sData.groupCounter || 0;
            session.activeGroupId = sData.activeGroupId || Object.keys(session.quoteGroupsData)[0] || null;
            session.memoText = sData.memoText || '';
            session.memoTabs = Array.isArray(sData.memoTabs) ? sData.memoTabs : [];
            session.activeMemoTabId = sData.activeMemoTabId || null;
            session.customerInfo = Array.isArray(sData.customerInfo) ? sData.customerInfo : [];
            session.dirty = Boolean(sData.dirty);
            ensureMemoTabsForSession(session, session.memoText || '');
            filesManager.set(fid, session);
            createFileTab(fid, session.displayName, false);
            updateFileTabUI(fid);
            createdIds.push(fid);
        });

        const targetId = createdIds[Math.min(Math.max(0, Number(parsed.activeIdx) || 0), createdIds.length - 1)];
        if (targetId) {
            currentFileId = targetId;
            const targetSession = filesManager.get(targetId);
            quoteGroupsData = targetSession.quoteGroupsData;
            groupCounter = targetSession.groupCounter;
            activeGroupId = targetSession.activeGroupId;
            document.querySelectorAll('.file-tab').forEach(tab => {
                const isActive = tab.dataset.fileId === targetId;
                tab.className = `file-tab flex items-center gap-2 px-3 py-2 rounded-md transition-all cursor-pointer ${
                    isActive ? 'bg-indigo-100 text-indigo-700 border border-indigo-200' : 'bg-gray-50 text-gray-700 hover:bg-gray-100'
                }`;
            });
            restoreState({
                quoteGroupsData: targetSession.quoteGroupsData,
                groupCounter: targetSession.groupCounter,
                activeGroupId: targetSession.activeGroupId,
                memoText: targetSession.memoText,
                memoTabs: targetSession.memoTabs,
                activeMemoTabId: targetSession.activeMemoTabId,
                customerInfo: targetSession.customerInfo
            });
            updateFileTabUI(targetId);
        }
        isRestoringAutosave = false;
        setTimeout(() => showToastMessage('자동 임시저장된 작업 내역을 복구했습니다.'), 120);
        return true;
    } catch (err) {
        isRestoringAutosave = false;
        console.warn('임시저장 복구 실패:', err);
        return false;
    }
}

function createMemoTabId() {
    return `memo_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
}

function ensureMemoTabsForSession(session, fallbackText = '') {
    if (!session) return null;
    if (!Array.isArray(session.memoTabs) || session.memoTabs.length === 0) {
        const initialContent = (typeof session.memoText === 'string' && session.memoText.length > 0)
            ? session.memoText
            : (typeof fallbackText === 'string' ? fallbackText : '');
        session.memoTabs = [{
            id: createMemoTabId(),
            title: '메모 1',
            content: initialContent
        }];
    }

    session.memoTabs = session.memoTabs.map((tab, index) => ({
        id: tab?.id ? String(tab.id) : createMemoTabId(),
        title: (typeof tab?.title === 'string' && tab.title.trim()) ? tab.title.trim() : `메모 ${index + 1}`,
        content: typeof tab?.content === 'string' ? tab.content : ''
    }));

    if (!session.activeMemoTabId || !session.memoTabs.some(tab => tab.id === session.activeMemoTabId)) {
        session.activeMemoTabId = session.memoTabs[0].id;
    }
    return session;
}

function syncActiveMemoTabContentFromTextarea() {
    const session = getCurrentSession();
    const memoTextarea = document.getElementById('memoText');
    if (!session || !memoTextarea) return;

    ensureMemoTabsForSession(session, memoTextarea.value || '');
    const activeTab = session.memoTabs.find(tab => tab.id === session.activeMemoTabId);
    if (activeTab) {
        activeTab.content = memoTextarea.value;
        session.memoText = memoTextarea.value;
    }
}

function renderMemoTabs() {
    const session = getCurrentSession();
    const tabsContainer = document.getElementById('memoTabsContainer');
    const memoTextarea = document.getElementById('memoText');
    if (!session || !tabsContainer || !memoTextarea) return;

    ensureMemoTabsForSession(session, memoTextarea.value || session.memoText || '');
    tabsContainer.innerHTML = '';

    session.memoTabs.forEach((tab, index) => {
        const tabButton = document.createElement('button');
        tabButton.type = 'button';
        tabButton.className = `memo-tab${tab.id === session.activeMemoTabId ? ' active' : ''}`;
        tabButton.dataset.memoTabId = tab.id;

        const titleSpan = document.createElement('span');
        titleSpan.className = 'memo-tab-title';
        titleSpan.textContent = tab.title || `메모 ${index + 1}`;
        tabButton.appendChild(titleSpan);

        if (session.memoTabs.length > 1) {
            const closeSpan = document.createElement('span');
            closeSpan.className = 'memo-tab-close';
            closeSpan.dataset.action = 'close';
            closeSpan.textContent = '×';
            tabButton.appendChild(closeSpan);
        }
        tabsContainer.appendChild(tabButton);
    });

    const activeTab = session.memoTabs.find(tab => tab.id === session.activeMemoTabId);
    memoTextarea.value = activeTab ? (activeTab.content || '') : '';
    session.memoText = memoTextarea.value;
}

function setActiveMemoTab(tabId) {
    const session = getCurrentSession();
    if (!session) return;
    syncActiveMemoTabContentFromTextarea();
    ensureMemoTabsForSession(session);
    if (!session.memoTabs.some(tab => tab.id === tabId)) return;
    session.activeMemoTabId = tabId;
    renderMemoTabs();
    updateCurrentSession();
}

function addMemoTab(initial = {}) {
    const session = getCurrentSession();
    if (!session) return;
    syncActiveMemoTabContentFromTextarea();
    ensureMemoTabsForSession(session);
    const nextIndex = session.memoTabs.length + 1;
    const newTab = {
        id: createMemoTabId(),
        title: (typeof initial.title === 'string' && initial.title.trim()) ? initial.title.trim() : `메모 ${nextIndex}`,
        content: typeof initial.content === 'string' ? initial.content : ''
    };
    session.memoTabs.push(newTab);
    session.activeMemoTabId = newTab.id;
    renderMemoTabs();
    updateCurrentSession();
}

function closeMemoTab(tabId) {
    const session = getCurrentSession();
    if (!session) return;
    syncActiveMemoTabContentFromTextarea();
    ensureMemoTabsForSession(session);
    if (session.memoTabs.length <= 1) return;

    const tabIndex = session.memoTabs.findIndex(tab => tab.id === tabId);
    if (tabIndex < 0) return;

    const wasActive = session.activeMemoTabId === tabId;
    session.memoTabs.splice(tabIndex, 1);

    if (wasActive) {
        const nextActive = session.memoTabs[Math.max(0, tabIndex - 1)] || session.memoTabs[0];
        session.activeMemoTabId = nextActive.id;
    }

    renderMemoTabs();
    updateCurrentSession();
}

// =======================================================================
// 2. 파일 탭 시스템 - FileSession 클래스와 파일 관리
// =======================================================================
class FileSession {
    constructor(fileId, displayName = '새 파일', fileHandle = null) {
        this.fileId = fileId;
        this.displayName = displayName;
        this.fileHandle = fileHandle;
        this.quoteGroupsData = {}; // 기존 구조 그대로 유지
        this.groupCounter = 0;
        this.activeGroupId = null;
        this.memoText = '';
        this.memoTabs = [];
        this.activeMemoTabId = null;
        this.customerInfo = [];
        this.uiState = {
            scrollTop: 0,
            activeTab: null,
            modalStates: {}
        };
        this.domCache = null; // DocumentFragment for detached DOM
        this.dirty = false;
        this.createdAt = new Date();
    }

    // 세션의 더티 상태 관리
    markDirty() {
        this.dirty = true;
        updateFileTabUI(this.fileId);
        scheduleAutosave();
    }

    markClean() {
        this.dirty = false;
        updateFileTabUI(this.fileId);
        scheduleAutosave();
    }

    // UI 상태 저장
    saveUIState() {
        const workspace = document.getElementById('workspace');
        if (workspace) {
            this.uiState.scrollTop = workspace.scrollTop;
        }
        
        // 현재 활성 견적 그룹 저장
        this.uiState.activeGroupId = activeGroupId;
        
        // 메모 텍스트 저장
        const memoTextarea = document.getElementById('memoText');
        if (memoTextarea) {
            ensureMemoTabsForSession(this, memoTextarea.value || '');
            const activeTab = this.memoTabs.find(tab => tab.id === this.activeMemoTabId);
            if (activeTab) {
                activeTab.content = memoTextarea.value;
            }
            this.memoText = memoTextarea.value;
        }
        
        // 고객 정보 저장
        this.customerInfo = getCustomerData();
        
        // 현재 견적 그룹 데이터 동기화
        if (activeGroupId) {
            syncGroupUIToData(activeGroupId);
        }
    }

    // UI 상태 복원
    restoreUIState() {
        // 전역 변수들을 이 세션의 값으로 복원
        quoteGroupsData = this.quoteGroupsData;
        groupCounter = this.groupCounter;
        activeGroupId = this.activeGroupId;
        
        const workspace = document.getElementById('workspace');
        if (workspace && this.uiState.scrollTop) {
            workspace.scrollTop = this.uiState.scrollTop;
        }
        
        // 메모 텍스트 복원
        const memoTextarea = document.getElementById('memoText');
        if (memoTextarea) {
            ensureMemoTabsForSession(this, this.memoText || '');
            renderMemoTabs();
        }
        
        // 고객 정보 복원
        const customerContainer = document.getElementById('customerInfoContainer');
        if (customerContainer) {
            customerContainer.innerHTML = '';
            if (this.customerInfo && this.customerInfo.length > 0) {
                this.customerInfo.forEach(customer => createCustomerCard(customer));
            } else {
                createCustomerCard();
            }
        }
        
        // 견적 그룹 UI 복원
        const tabsContainer = document.getElementById('quoteGroupTabs');
        const contentsContainer = document.getElementById('quoteGroupContentsContainer');
        if (tabsContainer) tabsContainer.innerHTML = '';
        if (contentsContainer) contentsContainer.innerHTML = '';
        
        // 모든 그룹 UI 다시 생성
        Object.keys(this.quoteGroupsData).forEach(groupId => {
            createGroupUI(groupId);
        });
        
        // 활성 그룹 복원
        if (this.activeGroupId && this.quoteGroupsData[this.activeGroupId]) {
            switchTab(this.activeGroupId);
        }
        
        // 이벤트 리스너 재바인딩 (중요!)
        console.log('이벤트 리스너 재바인딩 중...');
        rebindWorkspaceEventListeners();
        console.log('이벤트 리스너 재바인딩 완료');
    }
}

// 파일 관리자
const filesManager = new Map();
let currentFileId = null;
let fileIdCounter = 0;

// 호환성 레이어 - 기존 코드가 계속 작동하도록 하는 헬퍼 함수들
function getCurrentSession() {
    return filesManager.get(currentFileId);
}

function getCurrentQuoteGroups() {
    const session = getCurrentSession();
    if (session) {
        // 전역 변수와 세션 데이터 동기화
        if (quoteGroupsData !== session.quoteGroupsData) {
            quoteGroupsData = session.quoteGroupsData;
        }
        return session.quoteGroupsData;
    }
    return {};
}

function updateCurrentSession() {
    const session = getCurrentSession();
    if (session) {
        session.quoteGroupsData = quoteGroupsData;
        session.groupCounter = groupCounter;
        session.activeGroupId = activeGroupId;
        session.markDirty();
    }
}

// 파일 탭 UI 관리
function createFileTab(fileId, displayName, isActive = false) {
    const tabsContainer = document.getElementById('fileTabsContainer');
    const tab = document.createElement('div');
    tab.className = `file-tab flex items-center gap-2 px-3 py-2 rounded-md transition-all cursor-pointer ${
        isActive ? 'bg-indigo-100 text-indigo-700 border border-indigo-200' : 'bg-gray-50 text-gray-700 hover:bg-gray-100'
    }`;
    tab.dataset.fileId = fileId;
    
    // 파일명 표시 (더티 상태 표시 포함)
    const nameSpan = document.createElement('span');
    nameSpan.className = 'text-sm font-medium truncate max-w-32';
    nameSpan.textContent = displayName;
    
    const dirtyIndicator = document.createElement('span');
    dirtyIndicator.className = 'dirty-indicator text-orange-500 ml-1';
    dirtyIndicator.textContent = '●';
    dirtyIndicator.style.display = 'none';
    
    // 닫기 버튼
    const closeBtn = document.createElement('button');
    closeBtn.className = 'close-file-btn text-gray-400 hover:text-red-500 ml-1 p-1';
    closeBtn.innerHTML = '<i class="fas fa-times text-xs"></i>';
    closeBtn.title = '파일 닫기';
    
    tab.appendChild(nameSpan);
    tab.appendChild(dirtyIndicator);
    tab.appendChild(closeBtn);
    tabsContainer.appendChild(tab);
    
    return tab;
}

function updateFileTabUI(fileId) {
    const session = filesManager.get(fileId);
    if (!session) return;
    
    const tab = document.querySelector(`[data-file-id="${fileId}"]`);
    if (!tab) return;
    
    const dirtyIndicator = tab.querySelector('.dirty-indicator');
    if (dirtyIndicator) {
        dirtyIndicator.style.display = session.dirty ? 'inline' : 'none';
    }
}

function switchFileTab(newFileId) {
    if (currentFileId === newFileId) return;
    
    // 현재 세션 상태 저장
    if (currentFileId) {
        const currentSession = getCurrentSession();
        if (currentSession) {
            currentSession.saveUIState();
            
            // DOM 캐시에 현재 워크스페이스 저장
            const workspace = document.getElementById('workspace');
            if (workspace) {
                currentSession.domCache = document.createDocumentFragment();
                while (workspace.firstChild) {
                    currentSession.domCache.appendChild(workspace.firstChild);
                }
            }
        }
    }
    
    // 새 세션으로 전환
    currentFileId = newFileId;
    const newSession = getCurrentSession();
    if (!newSession) return;
    
    // DOM 복원
    const workspace = document.getElementById('workspace');
    if (workspace) {
        workspace.innerHTML = '';
        if (newSession.domCache) {
            workspace.appendChild(newSession.domCache);
            newSession.domCache = null; // 캐시 정리
        } else {
            // 첫 번째 로드시 기본 구조 생성
            initializeWorkspaceForSession(newSession);
        }
    }
    
    // UI 상태 복원
    newSession.restoreUIState();
    
    // 탭 UI 업데이트
    document.querySelectorAll('.file-tab').forEach(tab => {
        const isActive = tab.dataset.fileId === newFileId;
        tab.className = `file-tab flex items-center gap-2 px-3 py-2 rounded-md transition-all cursor-pointer ${
            isActive ? 'bg-indigo-100 text-indigo-700 border border-indigo-200' : 'bg-gray-50 text-gray-700 hover:bg-gray-100'
        }`;
    });
    
    // 견적 그룹 탭 영역 초기화 및 재구성
    const tabsContainer = document.getElementById('quoteGroupTabs');
    if (tabsContainer) {
        tabsContainer.innerHTML = ''; // 기존 탭들 모두 제거
        
        // 견적 그룹 UI 다시 렌더링
        if (Object.keys(newSession.quoteGroupsData).length > 0) {
            Object.keys(newSession.quoteGroupsData).forEach(id => createGroupUI(id));
            if (newSession.activeGroupId && newSession.quoteGroupsData[newSession.activeGroupId]) {
                switchTab(newSession.activeGroupId);
            } else {
                const firstGroupId = Object.keys(newSession.quoteGroupsData)[0];
                if (firstGroupId) switchTab(firstGroupId);
            }
        } else {
            addNewGroup();
        }
    }
    
    // 파일 탭 전환 후 필요한 이벤트 리스너 재바인딩
    rebindWorkspaceEventListeners();
}

function makeTabNameEditable(spanElement, groupId) {
    if (spanElement.dataset.editing) return;
    spanElement.dataset.editing = 'true';
    
    const currentText = spanElement.textContent;
    const input = document.createElement('input');
    input.type = 'text';
    input.value = currentText;
    input.className = 'tab-name-input';
    
    spanElement.style.display = 'none';
    spanElement.parentNode.insertBefore(input, spanElement);
    input.focus();
    input.select();

    const finishEditing = () => {
        const newName = input.value.trim();
        if (newName) {
            spanElement.textContent = newName;
            quoteGroupsData[groupId].name = newName;
            updateCurrentSession();
        }
        spanElement.style.display = '';
        if (input.parentNode) {
            input.parentNode.removeChild(input);
        }
        delete spanElement.dataset.editing;
    };

    input.addEventListener('blur', finishEditing, { once: true });
    input.addEventListener('keydown', e => {
        if (e.key === 'Enter') {
            e.preventDefault();
            input.blur();
        } else if (e.key === 'Escape') {
            input.value = currentText; // Revert changes
            e.preventDefault();
            input.blur();
        }
    });
}

// 워크스페이스 내 이벤트 리스너를 다시 바인딩하는 함수
function rebindWorkspaceEventListeners() {
    ensureLoadFileInput();
    bindNativeUrlShortener();
    const loadFileLabel = document.querySelector('label[for="loadFile"]');
    if (loadFileLabel) {
        loadFileLabel.replaceWith(loadFileLabel.cloneNode(true));
        const newLoadFileLabel = document.querySelector('label[for="loadFile"]');
        if (newLoadFileLabel) {
            newLoadFileLabel.addEventListener('click', (event) => {
                event.preventDefault();
                loadFile();
            });
        }
    }
    
    // 워크스페이스 헤더 버튼들 이벤트 리스너 재바인딩
    const saveBtn = document.getElementById('saveBtn');
    if (saveBtn) {
        saveBtn.replaceWith(saveBtn.cloneNode(true));
        const newSaveBtn = document.getElementById('saveBtn');
        if (newSaveBtn) {
            newSaveBtn.addEventListener('click', () => saveFile(false, newSaveBtn));
        }
    }

    const saveAsBtn = document.getElementById('saveAsBtn');
    if (saveAsBtn) {
        saveAsBtn.replaceWith(saveAsBtn.cloneNode(true));
        const newSaveAsBtn = document.getElementById('saveAsBtn');
        if (newSaveAsBtn) {
            newSaveAsBtn.addEventListener('click', () => saveFile(true, newSaveAsBtn));
        }
    }

    const newWindowBtn = document.getElementById('newWindowBtn');
    if (newWindowBtn) {
        newWindowBtn.replaceWith(newWindowBtn.cloneNode(true));
        const newNewWindowBtn = document.getElementById('newWindowBtn');
        if (newNewWindowBtn) {
            newNewWindowBtn.addEventListener('click', () => {
                window.open(window.location.href, '_blank');
            });
        }
    }

    const recentFilesBtn = document.getElementById('recentFilesBtn');
    if (recentFilesBtn) {
        recentFilesBtn.replaceWith(recentFilesBtn.cloneNode(true));
        const newRecentFilesBtn = document.getElementById('recentFilesBtn');
        if (newRecentFilesBtn) {
            newRecentFilesBtn.addEventListener('click', openRecentFilesModal);
        }
    }

    const addCustomerBtn = document.getElementById('addCustomerBtn');
    if (addCustomerBtn) {
        addCustomerBtn.replaceWith(addCustomerBtn.cloneNode(true));
        const newAddCustomerBtn = document.getElementById('addCustomerBtn');
        if (newAddCustomerBtn) {
            newAddCustomerBtn.addEventListener('click', () => createCustomerCard());
        }
    }

    const loadMemoFromDbBtn = document.getElementById('loadMemoFromDbBtn');
    if (loadMemoFromDbBtn) {
        loadMemoFromDbBtn.replaceWith(loadMemoFromDbBtn.cloneNode(true));
        const newLoadMemoFromDbBtn = document.getElementById('loadMemoFromDbBtn');
        if (newLoadMemoFromDbBtn) {
            newLoadMemoFromDbBtn.addEventListener('click', openLoadMemoModal);
        }
    }

    const addMemoTabBtn = document.getElementById('addMemoTabBtn');
    if (addMemoTabBtn) {
        addMemoTabBtn.replaceWith(addMemoTabBtn.cloneNode(true));
        const newAddMemoTabBtn = document.getElementById('addMemoTabBtn');
        if (newAddMemoTabBtn) {
            newAddMemoTabBtn.addEventListener('click', () => {
                addMemoTab({ content: '' });
            });
        }
    }

    const copyMemoBtn = document.getElementById('copyMemoBtn');
    if (copyMemoBtn) {
        copyMemoBtn.replaceWith(copyMemoBtn.cloneNode(true));
        const newCopyMemoBtn = document.getElementById('copyMemoBtn');
        if (newCopyMemoBtn) {
            newCopyMemoBtn.addEventListener('click', () => {
                const memoTextarea = document.getElementById('memoText');
                copyToClipboard(memoTextarea ? memoTextarea.value : '', '메모');
            });
        }
    }

    const memoTextarea = document.getElementById('memoText');
    if (memoTextarea) {
        memoTextarea.oninput = () => {
            syncActiveMemoTabContentFromTextarea();
            updateCurrentSession();
        };
    }

    const memoTabsContainer = document.getElementById('memoTabsContainer');
    if (memoTabsContainer) {
        memoTabsContainer.onclick = (event) => {
            const closeButton = event.target.closest('.memo-tab-close');
            const tabButton = event.target.closest('.memo-tab');
            if (!tabButton) return;
            const tabId = tabButton.dataset.memoTabId;
            if (!tabId) return;

            if (closeButton) {
                closeMemoTab(tabId);
                return;
            }
            setActiveMemoTab(tabId);
        };
    }

    renderMemoTabs();

    // 견적 그룹 버튼들 이벤트 바인딩
    const newGroupBtn = document.getElementById('newGroupBtn');
    if (newGroupBtn) {
        newGroupBtn.replaceWith(newGroupBtn.cloneNode(true));
        const newNewGroupBtn = document.getElementById('newGroupBtn');
        if (newNewGroupBtn) {
            newNewGroupBtn.addEventListener('click', () => {
                groupCounter++;
                const newGroupId = `group_${Date.now()}`;
                quoteGroupsData[newGroupId] = {
                    name: `견적 ${groupCounter}`,
                    calculators: [],
                    flightSchedule: [],
                    priceInfo: [],
                    hotelMakerData: { allHotelData: [{ nameKo: '새 호텔 1', nameEn: "", website: "", image: "", description: "" }], currentHotelIndex: 0 },
                    itineraryData: { title: "", days: [], editingTitle: false },
                    inclusionText: '',
                    exclusionText: ''
                };
                createGroupUI(newGroupId);
                switchTab(newGroupId);
            });
        }
    }

    const copyGroupBtn = document.getElementById('copyGroupBtn');
    if (copyGroupBtn) {
        copyGroupBtn.replaceWith(copyGroupBtn.cloneNode(true));
        const newCopyGroupBtn = document.getElementById('copyGroupBtn');
        if (newCopyGroupBtn) {
            newCopyGroupBtn.addEventListener('click', () => {
                if (!activeGroupId) { showToastMessage('복사할 그룹을 먼저 선택하세요.', true); return; }
                syncGroupUIToData(activeGroupId);
                const sourceData = quoteGroupsData[activeGroupId];
                const newGroupId = `group_${Date.now()}`;
                quoteGroupsData[newGroupId] = JSON.parse(JSON.stringify(sourceData));
                groupCounter++;
                createGroupUI(newGroupId);
                switchTab(newGroupId);
                
                // 견적 복사 후 분할 패널 너비를 최소 너비로 재설정
                setTimeout(resetSplitPaneWidths, 50);
                
                showToastMessage('그룹이 복사되었습니다.');
            });
        }
    }

    const deleteGroupBtn = document.getElementById('deleteGroupBtn');
    if (deleteGroupBtn) {
        deleteGroupBtn.replaceWith(deleteGroupBtn.cloneNode(true));
        const newDeleteGroupBtn = document.getElementById('deleteGroupBtn');
        if (newDeleteGroupBtn) {
            newDeleteGroupBtn.addEventListener('click', deleteActiveGroup);
        }
    }

    // quoteGroupContentsContainer 이벤트 위임 재바인딩
    const contentsContainer = document.getElementById('quoteGroupContentsContainer');
    if (contentsContainer) {
        // 기존 이벤트 제거 후 새로 바인딩
        contentsContainer.replaceWith(contentsContainer.cloneNode(true));
        const newContentsContainer = document.getElementById('quoteGroupContentsContainer');
        if (newContentsContainer) {
        newContentsContainer.addEventListener('click', (event) => {
            console.log('클릭 이벤트 감지됨:', event.target);
            const target = event.target;
            const button = target.closest('button');

            if (!button) {
                if(target.matches('.person-type-name-span, .person-count-span, .dynamic-row-label-span, .cost-row-label-span')) {
                    const calcContainer = target.closest('.calculator-instance');
                    const callback = () => calculateAll(calcContainer);
                    const inputType = target.classList.contains('person-count-span') ? 'number' : 'text';
                    makeEditable(target, inputType, callback);
                }
                return;
            }
            
            console.log('버튼 클릭됨:', button, 'classes:', button.className);
            const groupId = button.closest('.calculation-group-content')?.id.split('-').pop();
            console.log('groupId:', groupId);

                if (button.classList.contains('add-calculator-btn')) {
                    syncGroupUIToData(groupId);
                    const groupData = quoteGroupsData[groupId];
                    const newCalcData = { id: `calc_${Date.now()}`, pnr: '', tableHTML: null, pnrTitle: 'PNR 정보' };
                    groupData.calculators.push(newCalcData);
                    const calculatorsWrapper = document.getElementById(`calculators-wrapper-${groupId}`);
                    if (calculatorsWrapper) createCalculatorInstance(calculatorsWrapper, groupId, newCalcData);
                    else renderCalculators(groupId);
                } else if (button.classList.contains('copy-last-calculator-btn')) {
                     const groupData = quoteGroupsData[groupId];
                    if (!groupData || groupData.calculators.length === 0) { showToastMessage('복사할 견적 계산이 없습니다.', true); return; }
                    syncGroupUIToData(groupId);
                    const lastCalculatorData = groupData.calculators[groupData.calculators.length - 1];
                    const newCalcData = JSON.parse(JSON.stringify(lastCalculatorData));
                    newCalcData.id = `calc_${Date.now()}_${Math.random()}`;
                    groupData.calculators.push(newCalcData);
                    renderCalculators(groupId);
                } else if (button.classList.contains('delete-calculator-btn')) {
                    if (confirm('이 견적 계산기를 삭제하시겠습니까?')) {
                        const instance = button.closest('.calculator-instance');
                        const calcId = instance.dataset.calculatorId;
                        quoteGroupsData[groupId].calculators = quoteGroupsData[groupId].calculators.filter(c => c.id !== calcId);
                        instance.remove();
                    }
                } else if (button.classList.contains('add-person-type-btn')) {
                    const calcContainer = button.closest('.calculator-instance');
                    addPersonTypeColumn(calcContainer, '아동', 1);
                } else if (button.classList.contains('add-dynamic-row-btn')) {
                    const calcContainer = button.closest('.calculator-instance');
                    addDynamicCostRow(calcContainer);
                } else if (button.classList.contains('remove-col-btn')) {
                    if (confirm('해당 항목을 삭제하시겠습니까?')) {
                        const headerCell = button.closest('th');
                        const colIndex = Array.from(headerCell.parentNode.children).indexOf(headerCell);
                        const calcContainer = button.closest('.calculator-instance');
                        calcContainer.querySelectorAll('.quote-table tr').forEach(row => row.cells[colIndex]?.remove());
                        updateSummaryRow(calcContainer);
                        calculateAll(calcContainer);
                    }
                } else if (button.classList.contains('dynamic-row-delete-btn')) {
                    if (confirm('해당 항목을 삭제하시겠습니까?')) {
                         const calcContainer = button.closest('.calculator-instance');
                         button.closest('tr').remove();
                         calculateAll(calcContainer);
                    }
                } else if (button.id.startsWith('hm-copyHtmlBtn-')) {
                    hm_copyOptimizedHtml(groupId);
                } else if (button.id.startsWith('hm-previewHotelBtn-')) {
                    hm_previewHotelInfo(groupId);
                } else if (button.id.startsWith('hm-loadHotelHtmlBtn-')) {
                    hm_openLoadHotelSetModal(groupId);
                } else if (button.id.startsWith('hm-addHotelTabBtn-')) {
                    hm_addHotel(groupId);
                } else if (button.matches('.hotel-tab-button')) {
                    if(target.closest('.tab-delete-icon')) {
                         hm_deleteHotel(groupId, parseInt(button.dataset.index));
                    } else {
                         hm_switchTab(groupId, parseInt(button.dataset.index));
                    }
                } else if (button.classList.contains('parse-gds-btn')) {
                    openGdsParserWindow();
                } else if (button.classList.contains('copy-flight-schedule-btn')) {
                    copyHtmlToClipboard(generateFlightScheduleInlineHtml(quoteGroupsData[groupId].flightSchedule));
                } else if (button.classList.contains('copy-price-info-btn')) {
                    syncGroupUIToData(groupId);
                    copyHtmlToClipboard(generatePriceInfoInlineHtml(quoteGroupsData[groupId].priceInfo));
                } else if (button.classList.contains('add-flight-subgroup-btn')) {
                    const flightContainer = button.closest('section').querySelector('.flight-schedule-container');
                    const sg = { id: `flight_sub_${Date.now()}`, title: "", rows: [{}] };
                    if (!quoteGroupsData[groupId].flightSchedule) quoteGroupsData[groupId].flightSchedule = [];
                    quoteGroupsData[groupId].flightSchedule.push(sg);
                    createFlightSubgroup(flightContainer, sg, groupId);
                } else if (button.classList.contains('add-price-subgroup-btn')) {
                    const priceContainer = button.closest('section').querySelector('.price-info-container');
                    const defaultRows = [
                        { item: "성인요금", price: "0", count: "1", remarks: "" },
                        { item: "소아요금", price: "0", count: "0", remarks: "만2~12세미만" },
                        { item: "유아요금", price: "0", count: "0", remarks: "만24개월미만" }
                    ];
                    const sg = { id: `price_sub_${Date.now()}`, title: "", rows: defaultRows };
                    if (!quoteGroupsData[groupId].priceInfo) quoteGroupsData[groupId].priceInfo = [];
                    quoteGroupsData[groupId].priceInfo.push(sg);
                    createPriceSubgroup(priceContainer, sg, groupId);
                } else if (button.classList.contains('load-inclusion-exclusion-db-btn')) {
                    openLoadInclusionsModal();
                } else if (button.classList.contains('copy-inclusion-btn')) {
                    copyToClipboard(button.closest('div').nextElementSibling.value, '포함 내역');
                } else if (button.classList.contains('copy-exclusion-btn')) {
                    copyToClipboard(button.closest('div').nextElementSibling.value, '불포함 내역');
                } else if (button.classList.contains('delete-dynamic-section-btn')) {
                    const section = button.closest('.dynamic-section');
                    if (section.classList.contains('flight-schedule-subgroup')) {
                        quoteGroupsData[groupId].flightSchedule = quoteGroupsData[groupId].flightSchedule.filter(g => g.id !== section.id);
                    } else if (section.classList.contains('price-subgroup')) {
                        quoteGroupsData[groupId].priceInfo = quoteGroupsData[groupId].priceInfo.filter(g => g.id !== section.id);
                    }
                    section.remove();
                } else if (button.classList.contains('add-row-btn')) {
                    const section = button.closest('.dynamic-section');
                    const tbody = section.querySelector('tbody');
                    if (section.classList.contains('flight-schedule-subgroup')) {
                         const subgroupData = quoteGroupsData[groupId].flightSchedule.find(g => g.id === section.id);
                         const newRowData = {};
                         subgroupData.rows.push(newRowData);
                         addFlightRow(tbody, newRowData, subgroupData);
                    } else if (section.classList.contains('price-subgroup')) {
                        const subgroupData = quoteGroupsData[groupId].priceInfo.find(g => g.id === section.id);
                        const newRowData = { item: "", price: "0", count: "1", remarks: "" };
                        subgroupData.rows.push(newRowData);
                        addPriceRow(tbody, newRowData, subgroupData, section, groupId);
                    }
                } else if (button.classList.contains('delete-row-btn')) {
                    const section = button.closest('.dynamic-section');
                    const tr = button.closest('tr');
                    const tbody = tr.parentNode;
                    const rowIndex = Array.from(tbody.children).indexOf(tr);
                    if (section.classList.contains('flight-schedule-subgroup')) {
                        const subgroupData = quoteGroupsData[groupId].flightSchedule.find(g => g.id === section.id);
                        subgroupData.rows.splice(rowIndex, 1);
                    } else if (section.classList.contains('price-subgroup')) {
                        const subgroupData = quoteGroupsData[groupId].priceInfo.find(g => g.id === section.id);
                        if (subgroupData.rows.length > 1) {
                            subgroupData.rows.splice(rowIndex, 1);
                        } else {
                             showToastMessage('최소 한 개의 요금 항목은 유지해야 합니다.', true);
                             return;
                        }
                    }
                    tr.remove();
                    if (section.classList.contains('price-subgroup')) {
                        updateGrandTotal(section, groupId);
                    }
                } else if (button.classList.contains('accordion-toggle-btn')) {
                    const section = button.closest('.accordion-section');
                    const body = section.querySelector('.accordion-body');
                    if (body) {
                        const isHidden = body.style.display === 'none';
                        body.style.display = isHidden ? '' : 'none';
                        button.textContent = isHidden ? '▼' : '▶';
                    }
                } else if (button.classList.contains('pnr-toggle-btn')) {
                    const splitContainer = button.closest('.split-container');
                    const pnrPane = splitContainer.querySelector('.pnr-pane');
                    const resizer = splitContainer.querySelector('.resizer-handle');
                    const quotePane = splitContainer.querySelector('.quote-pane');
                    const isCollapsed = pnrPane.style.display === 'none';
                    if (isCollapsed) {
                        pnrPane.style.display = '';
                        resizer.style.display = '';
                        if (button.dataset.savedPnrWidth) pnrPane.style.width = button.dataset.savedPnrWidth;
                        if (button.dataset.savedQuoteWidth) quotePane.style.width = button.dataset.savedQuoteWidth;
                        quotePane.style.flex = '';
                        quotePane.style.minWidth = '';
                        button.textContent = '\u25c0';
                    } else {
                        button.dataset.savedPnrWidth = pnrPane.style.width || pnrPane.offsetWidth + 'px';
                        button.dataset.savedQuoteWidth = quotePane.style.width || quotePane.offsetWidth + 'px';
                        pnrPane.style.display = 'none';
                        resizer.style.display = 'none';
                        quotePane.style.width = '100%';
                        quotePane.style.flex = '1';
                        quotePane.style.minWidth = '0';
                        button.textContent = '\u25b6';
                    }
                } else if (button.classList.contains('day-toggle-button')) {
                     ip_handleToggleDayCollapse(event, button.closest('.ip-day-section').dataset.dayId.split('-')[1], groupId);
                }
                else if (
                    button.id.startsWith('ip-') ||
                    button.classList.contains('add-activity-button') ||
                    button.classList.contains('edit-activity-button') ||
                    button.classList.contains('duplicate-activity-button') ||
                    button.classList.contains('delete-activity-button') ||
                    button.classList.contains('edit-date-button') ||
                    button.classList.contains('save-date-button') ||
                    button.classList.contains('cancel-date-edit-button') ||
                    button.classList.contains('delete-day-button')
                ) {
                    if (button.id.includes('loadFromDBBtn')) ip_openLoadTripModal(groupId);
                    else if (button.id.includes('copyInlineHtmlButton')) ip_handleCopyInlineHtml(groupId);
                    else if (button.id.includes('inlinePreviewButton')) ip_handleInlinePreview(groupId);
                    else if (button.id.includes('addDayButton')) ip_addDay(groupId);
                    else if (button.classList.contains('edit-date-button')) ip_handleEditDate(button.closest('.ip-day-section').dataset.dayId.split('-')[1], groupId);
                    else if (button.classList.contains('save-date-button')) ip_handleSaveDate(button.closest('.ip-day-section').dataset.dayId.split('-')[1], groupId, button.previousElementSibling.value);
                    else if (button.classList.contains('cancel-date-edit-button')) ip_handleCancelDateEdit(button.closest('.ip-day-section').dataset.dayId.split('-')[1], groupId);
                    else if (button.classList.contains('delete-day-button')) ip_showConfirmDeleteDayModal(button.closest('.ip-day-section').dataset.dayId.split('-')[1], groupId);
                    else if (button.classList.contains('add-activity-button')) ip_openAddActivityChoiceModal(groupId, button.closest('.day-content-wrapper').querySelector('.activities-list').dataset.dayIndex);
                    else if (button.classList.contains('edit-activity-button')) {
                        console.log('편집 버튼 클릭됨 - 현재 비활성화됨');
                        // 편집 기능 비활성화
                        return;
                    } else if (button.classList.contains('duplicate-activity-button')) {
                        console.log('복제 버튼 클릭됨 - 현재 비활성화됨');
                        // 복제 기능 비활성화
                        return;
                    } else if (button.classList.contains('delete-activity-button')) {
                        console.log('삭제 버튼 클릭됨'); // 디버깅용
                        const card = button.closest('.ip-activity-card');
                        if (card) {
                            if (confirm('이 일정을 삭제하시겠습니까?')) {
                                ip_handleDeleteActivity(groupId, card.dataset.dayIndex, card.dataset.activityIndex);
                            }
                        } else {
                            console.error('활동 카드를 찾을 수 없습니다');
                        }
                    }
                }
            });
            
            // 추가 이벤트 리스너들도 재바인딩
            let pendingSelectTarget = null;

            newContentsContainer.addEventListener('mousedown', (event) => {
                const target = event.target;
                pendingSelectTarget = (target.matches('.cost-item, .sales-price') && document.activeElement !== target) ? target : null;
            });

            newContentsContainer.addEventListener('mouseup', (event) => {
                const target = event.target;
                if (pendingSelectTarget && target === pendingSelectTarget) {
                    pendingSelectTarget = null;
                    event.preventDefault();
                    target.select();
                } else {
                    pendingSelectTarget = null;
                }
            });

            newContentsContainer.addEventListener('focusin', (event) => {
                const target = event.target;
                if (target.matches('.cost-item, .sales-price')) {
                    const formula = target.dataset.formula;
                    if (formula) {
                        target.value = formula;
                    }
                    target.select();
                } else if (target.matches('.flight-schedule-cell, .price-table-cell')) {
                    const range = document.createRange();
                    range.selectNodeContents(target);
                    const selection = window.getSelection();
                    selection.removeAllRanges();
                    selection.addRange(range);
                }
            });

            newContentsContainer.addEventListener('paste', (event) => {
                const target = event.target;
                if (!target.matches('.cost-item, .sales-price')) return;
                handleCalcFieldPaste(event, target);
            });

            newContentsContainer.addEventListener('input', (event) => {
                const target = event.target;
                if (target.matches('.cost-item, .sales-price')) {
                    handleCalcFieldInput(target);
                } else if (target.matches('textarea, input')) {
                    updateCurrentSession();
                }
            });

            newContentsContainer.addEventListener('focusout', (event) => {
                const target = event.target;
                if (pendingSelectTarget === target) pendingSelectTarget = null;
                if (target.matches('.cost-item, .sales-price')) {
                    handleCalcFieldFocusOut(target);
                } else if(target.matches('.flight-schedule-cell, .price-table-cell, .inclusion-text, .exclusion-text, .price-subgroup-title')) {
                    const groupId = target.closest('.calculation-group-content')?.id.split('-').pop();
                    if (groupId) {
                        syncGroupUIToData(groupId);
                        updateCurrentSession();
                    }
                }
            });

            newContentsContainer.addEventListener('keydown', (event) => {
                if (event.key === 'Enter' && event.target.matches('.cost-item, .sales-price')) {
                    event.preventDefault();
                    event.stopPropagation();
                    const currentCell = event.target.closest('td');
                    if (!currentCell) return;
                    const currentRow = currentCell.closest('tr');
                    const tableBody = currentRow.closest('tbody');
                    const allRows = Array.from(tableBody.querySelectorAll('tr'));
                    const currentRowIndex = allRows.indexOf(currentRow);
                    const currentCellIndex = Array.from(currentRow.children).indexOf(currentCell);
                    event.target.blur();
                    for (let i = currentRowIndex + 1; i < allRows.length; i++) {
                        const nextCell = allRows[i].cells[currentCellIndex];
                        if (nextCell) {
                            const nextInput = nextCell.querySelector('input[type="text"]');
                            if (nextInput) {
                                nextInput.focus();
                                return;
                            }
                        }
                    }
                }
            });
            
            newContentsContainer.addEventListener('dblclick', (event) => {
                if(event.target.matches('.sales-price')) {
                    const expression = event.target.dataset.formula || event.target.value;
                    const result = evaluateMath(expression);
                    const calculatedValue = (Number.isFinite(result) ? Math.round(result) : 0).toString();
                    copyToClipboard(calculatedValue, '상품가');
                } else if(event.target.matches('.copy-customer-info-btn')) {
                     const inputElement = event.target.closest('div').querySelector('input');
                     copyToClipboard(inputElement.value, '고객정보');
                } else if (event.target.matches('.cost-row-label-span')) {
                    const span = event.target;
                    const groupId = span.closest('.calculation-group-content')?.id.split('-').pop();
                    if (!groupId) return;
                    makeEditable(span, 'text', () => {
                        syncGroupUIToData(groupId);
                        updateCurrentSession();
                    });
                } else if (event.target.matches('.pnr-title-span')) {
                    const span = event.target;
                    const instance = span.closest('.calculator-instance');
                    const groupId = instance.closest('.calculation-group-content').id.split('-').pop();
                    const calcId = instance.dataset.calculatorId;
                    
                    makeEditable(span, 'text', () => {
                        const calculatorData = quoteGroupsData[groupId].calculators.find(c => c.id === calcId);
                        if(calculatorData) {
                            calculatorData.pnrTitle = span.textContent; // Read from the span itself
                        }
                        updateCurrentSession();
                    });
                } else if (event.target.closest('.ip-day-header-container')) {
                    const header = event.target.closest('.ip-day-header-container');
                    const daySection = header.closest('.ip-day-section');
                    const button = event.target.closest('button');
                    const input = event.target.closest('input');

                    // Only trigger toggle if not clicking on a button or input
                    if (!button && !input) {
                        const dayIndex = daySection.dataset.dayId.split('-')[1];
                        const groupId = daySection.closest('.calculation-group-content').id.split('-').pop();
                        ip_handleToggleDayCollapse(event, dayIndex, groupId);
                    }
                } else if (event.target.closest('.ip-activity-card')) {
                    const card = event.target.closest('.ip-activity-card');
                    // Ensure not to trigger when clicking on links or buttons inside the card
                    if (event.target.closest('a, button')) {
                        return;
                    }
                    
                    const dayIndex = card.dataset.dayIndex;
                    const activityIndex = card.dataset.activityIndex;
                    const groupId = card.closest('.calculation-group-content').id.split('-').pop();

                    if (dayIndex !== undefined && activityIndex !== undefined && groupId) {
                        ip_openActivityModal(groupId, dayIndex, activityIndex);
                    }
                }
            });

            // Rebind 과정에서 cloneNode(true)로 Sortable 바인딩이 사라질 수 있어
            // 렌더 완료 후 일정표 drag/drop을 다시 초기화한다.
            reinitializeItineraryDragAndDrop(newContentsContainer);
            console.log('quoteGroupContentsContainer 이벤트 리스너 재바인딩 완료');
        } else {
            console.error('newContentsContainer를 찾을 수 없습니다');
        }
    } else {
        console.error('quoteGroupContentsContainer를 찾을 수 없습니다');
    }

    // 견적 그룹 탭 컨테이너 이벤트 위임 재바인딩
    const quoteGroupTabs = document.getElementById('quoteGroupTabs');
    if (quoteGroupTabs) {
        quoteGroupTabs.replaceWith(quoteGroupTabs.cloneNode(true));
        const newQuoteGroupTabs = document.getElementById('quoteGroupTabs');
        if (newQuoteGroupTabs) {
            newQuoteGroupTabs.addEventListener('click', (event) => {
                const tabButton = event.target.closest('.quote-tab');
                if (tabButton) {
                    const groupId = tabButton.dataset.groupId;
                    if (event.target.classList.contains('close-tab-btn')) {
                        deleteGroup(groupId);
                    } else {
                        switchTab(groupId);
                    }
                }
            });

            newQuoteGroupTabs.addEventListener('dblclick', (event) => {
                const span = event.target;
                if (span.tagName === 'SPAN' && span.closest('.quote-tab')) {
                    const tab = span.closest('.quote-tab');
                    const groupId = tab.dataset.groupId;
                    makeTabNameEditable(span, groupId);
                }
            });
        }
    }
    
    // 고객 정보 컨테이너 이벤트 위임 재바인딩 (중복 리스너 방지)
    const customerInfoContainer = document.getElementById('customerInfoContainer');
    if (customerInfoContainer && !customerInfoContainer.__customerEventsBound) {
        customerInfoContainer.__customerEventsBound = true;
        customerInfoContainer.addEventListener('input', () => {
            updateCurrentSession();
        });
        customerInfoContainer.addEventListener('click', (event) => {
            const button = event.target.closest('button');
            if (!button) return;

            if (button.classList.contains('remove-customer-btn')) {
                if (confirm('이 고객 정보를 삭제하시겠습니까?')) {
                    button.closest('.p-4').remove();
                    updateCurrentSession();
                }
            }
            else if (button.classList.contains('copy-customer-info-btn')) {
                const inputElement = button.previousElementSibling;
                if (inputElement && inputElement.value) {
                    copyToClipboard(inputElement.value, '고객정보');
                } else {
                    showToastMessage('복사할 내용이 없습니다.', true);
                }
            }
        });

        customerInfoContainer.addEventListener('dblclick', (event) => {
            const inputElement = event.target;
            if (inputElement.matches('input[type="text"], input[type="tel"], input[type="email"]')) {
                if (inputElement.value) {
                    copyToClipboard(inputElement.value, '고객정보');
                }
            }
        });
    }
}

function createNewFileTab(displayName = null) {
    fileIdCounter++;
    const fileId = `file_${fileIdCounter}_${Date.now()}`;
    const fileName = displayName || `새 파일 ${fileIdCounter}`;
    
    const session = new FileSession(fileId, fileName);
    filesManager.set(fileId, session);
    
    createFileTab(fileId, fileName, true);
    switchFileTab(fileId);
    
    return fileId;
}

function closeFileTab(fileId) {
    const session = filesManager.get(fileId);
    if (!session) return;
    
    // 더티 상태 확인
    if (session.dirty) {
        const result = confirm(`'${session.displayName}' 파일에 저장하지 않은 변경사항이 있습니다. 정말 닫으시겠습니까?`);
        if (!result) return;
    }
    
    // 탭 제거
    const tab = document.querySelector(`[data-file-id="${fileId}"]`);
    if (tab) tab.remove();
    
    // 세션 제거
    filesManager.delete(fileId);
    
    // 다른 탭으로 전환하거나 새 탭 생성
    if (currentFileId === fileId) {
        const remainingFiles = Array.from(filesManager.keys());
        if (remainingFiles.length > 0) {
            switchFileTab(remainingFiles[remainingFiles.length - 1]);
        } else {
            createNewFileTab();
        }
    }
}

function initializeWorkspaceForSession(session) {
    // 기본 워크스페이스 HTML 구조 생성
    const workspace = document.getElementById('workspace');
    workspace.innerHTML = `
        <header class="mb-8 flex flex-wrap justify-between items-center gap-3">
            <div class="flex items-baseline gap-4 flex-shrink-0">
                <h1 class="text-3xl font-bold text-indigo-700 whitespace-nowrap">견적 계산기_2026 버전</h1>
                <a href="./manual/index.html" target="_blank" class="text-sm font-medium text-indigo-600 hover:text-indigo-800 hover:underline whitespace-nowrap">사용 매뉴얼</a>
            </div>
            <div class="flex items-center gap-2 flex-wrap">
                <button type="button" id="newWindowBtn" class="btn btn-sm btn-secondary whitespace-nowrap"><i class="far fa-window-restore mr-1"></i> 새창(Shift+N)</button>
                <button type="button" id="saveBtn" class="btn btn-sm btn-secondary whitespace-nowrap"><i class="fas fa-save mr-1"></i> 저장(F2)</button>
                <button type="button" id="saveAsBtn" class="btn btn-sm btn-secondary whitespace-nowrap"><i class="fas fa-file-export mr-1"></i> 다른 이름으로 저장(F3)</button>
                <label for="loadFile" class="btn btn-sm btn-secondary cursor-pointer whitespace-nowrap"><i class="fas fa-folder-open mr-1"></i> 불러오기(F4)</label>
                <button type="button" id="recentFilesBtn" class="btn btn-sm btn-secondary whitespace-nowrap"><i class="fas fa-history mr-1"></i> 최근 파일(Shift+Y)</button>
            </div>
        </header>
        <form id="quoteForm" onsubmit="return false;">
            <div class="flex flex-col lg:flex-row gap-6 mb-8">
                <section class="lg:w-1/2 p-4 sm:p-6 border border-gray-200 rounded-lg">
                    <div class="flex justify-between items-center mb-4">
                        <h2 class="text-base font-semibold text-gray-800">고객 정보</h2>
                        <button type="button" id="addCustomerBtn" class="text-sm text-indigo-600 hover:text-indigo-800 font-medium">
                            <i class="fas fa-plus-circle mr-1"></i>연락처 추가
                        </button>
                    </div>
                    <div id="customerInfoContainer" class="flex flex-wrap gap-4"></div>
                </section>
                <div class="lg:w-1/2 flex flex-col sm:flex-row gap-6">
                    <section class="w-full sm:w-1/2 p-4 sm:p-6 border border-gray-200 rounded-lg flex flex-col">
                        <div class="flex justify-between items-center mb-4">
                            <h2 class="text-base font-semibold text-gray-800">메모</h2>
                            <div class="memo-header-actions">
                                <button type="button" id="loadMemoFromDbBtn" class="btn btn-sm btn-outline"><i class="fas fa-database mr-1"></i> DB</button>
                                <button type="button" id="addMemoTabBtn" class="btn btn-sm btn-outline" title="새 메모 탭"><i class="fas fa-plus"></i></button>
                            </div>
                        </div>
                        <div id="memoTabsContainer" class="memo-tabs-container"></div>
                        <textarea id="memoText" class="w-full flex-grow px-3 py-2 border rounded-md shadow-sm" placeholder="메모 입력..."></textarea>
                        <button type="button" id="copyMemoBtn" class="mt-2 btn btn-sm btn-outline"><i class="far fa-copy"></i> 메모 복사</button>
                    </section>
                    <section class="w-full sm:w-1/2 p-4 sm:p-6 border border-gray-200 rounded-lg flex flex-col">
                        <h2 class="text-base font-semibold text-gray-800 mb-3">URL 단축기</h2>
                        <div id="nativeUrlShortenerBox" class="flex flex-col gap-2 flex-grow">
                            <p class="text-xs text-gray-500">긴 URL을 입력하고 단축하면 클립보드에 자동 복사됩니다.</p>
                            <div class="flex gap-2">
                                <input type="url" id="nativeShortUrlInput" aria-label="단축할 URL" placeholder="https://..." class="w-full flex-grow px-3 py-2 border border-gray-300 rounded-md shadow-sm text-xs">
                                <button type="button" id="nativeShortUrlBtn" class="btn btn-sm btn-primary whitespace-nowrap"><i class="fas fa-link mr-1"></i> 단축·복사</button>
                            </div>
                            <div id="nativeShortUrlResultWrap" class="hidden mt-1 p-2.5 bg-indigo-50/70 border border-indigo-200 rounded-md flex items-center justify-between gap-2">
                                <a id="nativeShortUrlResultLink" href="#" target="_blank" rel="noopener noreferrer" class="text-xs font-semibold text-indigo-700 hover:underline truncate"></a>
                                <button type="button" id="nativeShortUrlCopyBtn" class="btn btn-sm btn-outline bg-white whitespace-nowrap" style="padding:2px 8px;font-size:11px;"><i class="far fa-copy mr-1"></i>복사</button>
                            </div>
                            <ul id="nativeShortUrlHistory" class="mt-1 space-y-1 text-xs text-gray-600 overflow-y-auto max-h-28"></ul>
                        </div>
                    </section>
                </div>
            </div>
            <hr class="my-10 border-gray-300">
            <div class="quote-group-controls">
                <div id="quoteGroupTabs" class="quote-group-tabs-container"></div>
                <div class="quote-group-buttons">
                    <button type="button" id="newGroupBtn" class="btn btn-sm btn-blue"><i class="fas fa-plus"></i> 새 그룹</button>
                    <button type="button" id="copyGroupBtn" class="btn btn-sm btn-yellow"><i class="fas fa-copy"></i> 그룹 복사</button>
                    <button type="button" id="deleteGroupBtn" class="btn btn-sm btn-red"><i class="fas fa-trash-alt"></i> 그룹 삭제</button>
                </div>
            </div>
            <div id="quoteGroupContentsContainer" class="border border-t-0 border-gray-300 rounded-lg rounded-tl-none p-4"></div>
        </form>
    `;
}

// =======================================================================
// 3. IndexedDB 헬퍼 함수 (파일 핸들 저장을 위해)
// =======================================================================
const IDB_NAME = 'FileHandlesDB';
const IDB_STORE_NAME = 'fileHandles';
let idbPromise;

function initDB() {
    if (idbPromise) return idbPromise;
    idbPromise = new Promise((resolve, reject) => {
        const request = indexedDB.open(IDB_NAME, 1);
        request.onerror = () => reject("IndexedDB error: " + request.error);
        request.onsuccess = () => resolve(request.result);
        request.onupgradeneeded = event => {
            const db = event.target.result;
            if (!db.objectStoreNames.contains(IDB_STORE_NAME)) {
                db.createObjectStore(IDB_STORE_NAME, { keyPath: 'name' });
            }
        };
    });
    return idbPromise;
}

async function saveFileHandle(name, handle) {
    const db = await initDB();
    return new Promise((resolve, reject) => {
        const transaction = db.transaction(IDB_STORE_NAME, 'readwrite');
        const store = transaction.objectStore(IDB_STORE_NAME);
        const request = store.put({ name, handle, timestamp: new Date() });
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject("Failed to save file handle: " + request.error);
    });
}

async function getFileHandle(name) {
    const db = await initDB();
    return new Promise((resolve, reject) => {
        const transaction = db.transaction(IDB_STORE_NAME, 'readonly');
        const store = transaction.objectStore(IDB_STORE_NAME);
        const request = store.get(name);
        request.onsuccess = () => resolve(request.result?.handle);
        request.onerror = () => reject("Failed to get file handle: " + request.error);
    });
}

async function getAllFileHandles() {
    const db = await initDB();
    return new Promise((resolve, reject) => {
        const transaction = db.transaction(IDB_STORE_NAME, 'readonly');
        const store = transaction.objectStore(IDB_STORE_NAME);
        const request = store.getAll();
        request.onsuccess = () => {
            const sorted = request.result.sort((a, b) => b.timestamp - a.timestamp);
            resolve(sorted);
        };
        request.onerror = () => reject("Failed to get all file handles: " + request.error);
    });
}

async function deleteFileHandle(name) {
    const db = await initDB();
    return new Promise((resolve, reject) => {
        const transaction = db.transaction(IDB_STORE_NAME, 'readwrite');
        const store = transaction.objectStore(IDB_STORE_NAME);
        const request = store.delete(name);
        request.onsuccess = () => resolve();
        request.onerror = () => reject("Failed to delete file handle: " + request.error);
    });
}

// =======================================================================
// 3. GDS 파서 연동 함수
// =======================================================================
function addFlightsFromParser(parsedFlights) {
    if (!parsedFlights || parsedFlights.length === 0) return;
    if (!activeGroupId) { showToastMessage("파싱된 항공편을 추가할 활성 견적이 없습니다.", true); return; }
    const activeGroupData = quoteGroupsData[activeGroupId];
    const activeGroupElement = document.getElementById(`group-content-${activeGroupId}`);
    if (!activeGroupData || !activeGroupElement) return;
    const flightContainer = activeGroupElement.querySelector('.flight-schedule-container');
    const airlineCodeMap = {
        "KE": "대한항공", "OZ": "아시아나항공", "7C": "제주항공", "LJ": "진에어", "TW": "티웨이항공", "RS": "에어서울", "BX": "에어부산", "ZE": "이스타항공",
        "NH": "전일본공수(ANA)", "JL": "일본항공", "MM": "피치항공", "CA": "중국국제항공", "MU": "중국동방항공", "CZ": "중국남방항공", "CX": "캐세이퍼시픽",
        "CI": "중화항공", "BR": "에바항공", "SQ": "싱가포르항공", "TG": "타이항공", "VN": "베트남항공", "VJ": "비엣젯항공", "QH": "뱀부항공",
        "PR": "필리핀항공", "MH": "말레이시아항공", "GA": "가루다인도네시아항공", "EK": "에미레이트항공", "QR": "카타르항공", "EY": "에티하드항공", "SV": "사우디아항공", "TK": "터키항공",
        "AA": "아메리칸항공", "UA": "유나이티드항공", "DL": "델타항공", "HA": "하와이안항공", "AS": "알래스카항공", "AC": "에어캐나다", "AM": "아에로멕시코",
        "AF": "에어프랑스", "KL": "KLM네덜란드항공", "BA": "영국항공", "VS": "버진애틀랜틱", "LH": "루프트한자", "AZ": "알리탈리아(ITA)", "IB": "이베리아항공", "LX": "스위스국제항공", "AY": "핀에어", "SU": "아에로플로트",
        "QF": "콴타스항공", "NZ": "에어뉴질랜드"
    };
    const firstFlightAirlineCode = parsedFlights[0].airlineCode;
    const subgroupTitle = airlineCodeMap[firstFlightAirlineCode] || firstFlightAirlineCode;
    const newSubgroup = { id: `flight_sub_${Date.now()}`, title: subgroupTitle, rows: parsedFlights.map(flight => ({ ...flight })) };
    if (!activeGroupData.flightSchedule) activeGroupData.flightSchedule = [];
    activeGroupData.flightSchedule.push(newSubgroup);
    createFlightSubgroup(flightContainer, newSubgroup, activeGroupId);
    updateCurrentSession();
    showToastMessage("GDS 항공 정보가 추가되었습니다.");
}

// =======================================================================
// ▼▼▼ 4. 호텔카드 메이커 (Hotel Maker) 통합 코드 ▼▼▼
// =======================================================================
const hmFirebaseConfig = {
    apiKey: "AIzaSyDsV5PGKMFdCDKgFfl077-DuaYv6N5kVNs",
    authDomain: "hotelinformation-app.firebaseapp.com",
    projectId: "hotelinformation-app",
    storageBucket: "hotelinformation-app.firebasestorage.app",
    messagingSenderId: "1027315001739",
    appId: "1:1027315001739:web:d7995a67062441fa93a78e",
    measurementId: "G-X889T0FZCY"
};
const hmFbApp = firebase.initializeApp(hmFirebaseConfig, 'hotelMakerApp');
const hmDb = firebase.firestore(hmFbApp);

function initializeHotelMakerForGroup(container, groupId) {
    container.innerHTML = `
        <div class="hm-controls flex items-center gap-2 mb-4" style="flex-wrap:nowrap;">
            <button type="button" class="accordion-toggle-btn" title="접기/펼치기" style="background:none;border:none;cursor:pointer;padding:2px 4px;font-size:12px;color:#6b7280;line-height:1;">▼</button>
            <h2 class="text-base font-semibold" style="flex-shrink:0;margin:0;">호텔카드 메이커</h2>
            <div class="flex items-center gap-2" style="margin-left:auto;flex-shrink:0;">
                <button id="hm-copyHtmlBtn-${groupId}" class="btn btn-sm btn-outline"><i class="fas fa-copy"></i> 코드 복사</button>
                <button id="hm-previewHotelBtn-${groupId}" class="btn btn-sm btn-outline"><i class="fas fa-eye"></i> 미리보기</button>
                <button id="hm-loadHotelHtmlBtn-${groupId}" class="btn btn-sm btn-green"><i class="fas fa-database"></i> DB 불러오기</button>
                <a href="https://kaknakiak.github.io/hotelinformation/" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-outline">원본 사이트</a>
            </div>
        </div>
        <div class="accordion-body hm-accordion-body">
        <div id="hm-hotelTabsContainer-${groupId}" class="hm-tabs-container flex flex-wrap items-center border-b-2 border-gray-200 mb-4">
            <button id="hm-addHotelTabBtn-${groupId}" class="hotel-tab-button"><i class="fas fa-plus mr-2"></i>새 호텔 추가</button>
        </div>
        <div id="hm-hotelEditorForm-${groupId}" class="hm-editor-form">
            <div class="input-card-group bg-white p-4 rounded-lg border border-gray-200">
                <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div class="form-field"><input type="text" id="hm-hotelNameKo-${groupId}" class="input-field" placeholder=" "><label for="hm-hotelNameKo-${groupId}">호텔명 (한글)</label></div>
                    <div class="form-field"><input type="text" id="hm-hotelNameEn-${groupId}" class="input-field" placeholder=" "><label for="hm-hotelNameEn-${groupId}">호텔명 (영문)</label></div>
                </div>
                <div class="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
                    <div class="form-field"><input type="url" id="hm-hotelWebsite-${groupId}" class="input-field" placeholder=" "><label for="hm-hotelWebsite-${groupId}">호텔 웹사이트</label></div>
                    <div class="form-field"><input type="url" id="hm-hotelImage-${groupId}" class="input-field" placeholder=" "><label for="hm-hotelImage-${groupId}">대표 이미지 URL</label></div>
                </div>
                <div class="form-field mt-4"><textarea id="hm-hotelDescription-${groupId}" class="input-field" rows="4" placeholder=" "></textarea><label for="hm-hotelDescription-${groupId}">간단 설명</label></div>
            </div>
        </div>
        </div>
    `;

    hm_render(groupId);
}

function hm_render(groupId) {
    hm_renderTabs(groupId);
    hm_renderEditorForCurrentHotel(groupId);
}

function hm_syncCurrentHotelData(groupId) {
    const hotelData = quoteGroupsData[groupId]?.hotelMakerData;
    if (!hotelData || hotelData.currentHotelIndex === -1 || hotelData.currentHotelIndex >= hotelData.allHotelData.length) return;

    const groupEl = document.getElementById(`group-content-${groupId}`);
    if (!groupEl) return;

    const currentHotel = hotelData.allHotelData[hotelData.currentHotelIndex];
    if (!currentHotel) return;

    currentHotel.nameKo = groupEl.querySelector(`#hm-hotelNameKo-${groupId}`).value.trim();
    currentHotel.nameEn = groupEl.querySelector(`#hm-hotelNameEn-${groupId}`).value.trim();
    currentHotel.website = groupEl.querySelector(`#hm-hotelWebsite-${groupId}`).value.trim();
    currentHotel.image = groupEl.querySelector(`#hm-hotelImage-${groupId}`).value.trim();
    currentHotel.description = groupEl.querySelector(`#hm-hotelDescription-${groupId}`).value.trim();
}

function hm_renderTabs(groupId) {
    const groupEl = document.getElementById(`group-content-${groupId}`);
    if (!groupEl) return;
    const hotelData = quoteGroupsData[groupId]?.hotelMakerData;
    if (!hotelData) return;
    
    const tabsContainer = groupEl.querySelector(`#hm-hotelTabsContainer-${groupId}`);
    const addBtn = groupEl.querySelector(`#hm-addHotelTabBtn-${groupId}`);

    tabsContainer.querySelectorAll('.hotel-tab-button:not([id^="hm-addHotelTabBtn-"])').forEach(tab => tab.remove());

    hotelData.allHotelData.forEach((hotel, index) => {
        const tabButton = document.createElement('button');
        tabButton.className = 'hotel-tab-button';
        tabButton.dataset.index = index;
        if (index === hotelData.currentHotelIndex) {
            tabButton.classList.add('active');
        }
        tabButton.innerHTML = `<span class="tab-title">${escapeHtml(hotel.nameKo || `새 호텔 ${index + 1}`)}</span><i class="fas fa-times tab-delete-icon" title="이 호텔 정보 삭제"></i>`;
        
        tabsContainer.insertBefore(tabButton, addBtn);
    });
}

function hm_renderEditorForCurrentHotel(groupId) {
    const groupEl = document.getElementById(`group-content-${groupId}`);
    if (!groupEl) return;
    const hotelData = quoteGroupsData[groupId]?.hotelMakerData;
    if (!hotelData) return;
    const editorForm = groupEl.querySelector(`#hm-hotelEditorForm-${groupId}`);

    if (hotelData.currentHotelIndex === -1 || !hotelData.allHotelData[hotelData.currentHotelIndex]) {
        editorForm.classList.add('disabled');
        editorForm.querySelectorAll('input, textarea').forEach(el => { el.value = ''; el.placeholder = ' '; });
        return;
    }

    editorForm.classList.remove('disabled');
    const hotel = hotelData.allHotelData[hotelData.currentHotelIndex];
    groupEl.querySelector(`#hm-hotelNameKo-${groupId}`).value = hotel.nameKo || '';
    groupEl.querySelector(`#hm-hotelNameEn-${groupId}`).value = hotel.nameEn || '';
    groupEl.querySelector(`#hm-hotelWebsite-${groupId}`).value = hotel.website || '';
    groupEl.querySelector(`#hm-hotelImage-${groupId}`).value = hotel.image || '';
    groupEl.querySelector(`#hm-hotelDescription-${groupId}`).value = hotel.description || '';
    editorForm.querySelectorAll('input, textarea').forEach(el => { if(el.value) el.placeholder = ' '; });
}

function hm_switchTab(groupId, index) {
    hm_syncCurrentHotelData(groupId);
    const hotelData = quoteGroupsData[groupId].hotelMakerData;
    hotelData.currentHotelIndex = index;
    hm_render(groupId);
}

function hm_addHotel(groupId) {
    hm_syncCurrentHotelData(groupId);
    const hotelData = quoteGroupsData[groupId].hotelMakerData;
    const newHotel = { nameKo: `새 호텔 ${hotelData.allHotelData.length + 1}`, nameEn: "", website: "", image: "", description: "" };
    hotelData.allHotelData.push(newHotel);
    hm_switchTab(groupId, hotelData.allHotelData.length - 1);
}

function hm_deleteHotel(groupId, indexToDelete) {
    const hotelData = quoteGroupsData[groupId].hotelMakerData;
    const hotelName = hotelData.allHotelData[indexToDelete].nameKo || `새 호텔 ${indexToDelete + 1}`;
    if (!confirm(`'${hotelName}' 호텔을 삭제하시겠습니까?`)) return;

    hotelData.allHotelData.splice(indexToDelete, 1);

    if (hotelData.currentHotelIndex >= indexToDelete) {
        hotelData.currentHotelIndex = Math.max(0, hotelData.currentHotelIndex - 1);
    }
    
    if (hotelData.allHotelData.length === 0) {
        hotelData.currentHotelIndex = -1;
    }

    hm_render(groupId);
}

function hm_copyOptimizedHtml(groupId) {
    hm_syncCurrentHotelData(groupId);
    const hotelData = quoteGroupsData[groupId].hotelMakerData;
    if (hotelData.currentHotelIndex === -1) {
        showToastMessage('복사할 호텔을 선택해주세요.', true);
        return;
    }
    const hotel = hotelData.allHotelData[hotelData.currentHotelIndex];
    const htmlToCopy = hm_generateHotelCardHtml(hotel);
    navigator.clipboard.writeText(htmlToCopy)
        .then(() => showToastMessage('호텔 카드 HTML 코드가 클립보드에 복사되었습니다.'))
        .catch(err => showToastMessage('복사에 실패했습니다.', true));
}

function hm_previewHotelInfo(groupId) {
    hm_syncCurrentHotelData(groupId);
    const hotelData = quoteGroupsData[groupId].hotelMakerData;
    if (hotelData.allHotelData.length === 0) {
        showToastMessage('미리보기할 호텔 정보가 없습니다.', true);
        return;
    }
    const previewHtml = hm_generateFullPreviewHtml(hotelData.allHotelData);
    openHtmlPreviewModal('호텔카드 미리보기', previewHtml);
}

async function hm_openLoadHotelSetModal(groupId) {
    let modal = document.getElementById('hm_loadHotelSetModal');
    if (modal) modal.remove();

    modal = document.createElement('div');
    modal.id = 'hm_loadHotelSetModal';
    modal.className = "fixed inset-0 bg-gray-600 bg-opacity-50 overflow-y-auto h-full w-full flex items-center justify-center z-50";
    modal.innerHTML = `
        <div class="relative p-5 border w-11/12 md:w-1/2 lg:w-1/3 shadow-lg rounded-md bg-white">
            <div class="flex justify-between items-center mb-3"><h3 class="text-lg font-medium">저장된 호텔 정보 불러오기</h3><button id="hm_closeLoadHotelSetModalButton" class="text-gray-400 hover:text-gray-600 text-2xl">&times;</button></div>
            <input type="text" id="hm_hotelSetSearchInput" placeholder="저장된 이름으로 검색..." class="w-full p-2 mb-3 border rounded-md">
            <ul id="hm_hotelSetListForLoad" class="mt-2 h-60 overflow-y-auto border rounded-md divide-y"></ul>
            <div id="hm_loadingHotelSetListMsg" class="mt-2 text-sm" style="display:none;">목록을 불러오는 중...</div>
            <div class="mt-4"><button id="hm_cancelLoadHotelSetModalButton" class="btn btn-outline w-full">닫기</button></div>
        </div>
    `;
    document.body.appendChild(modal);

    const closeModal = () => modal.remove();
    modal.querySelector('#hm_closeLoadHotelSetModalButton').addEventListener('click', closeModal);
    modal.querySelector('#hm_cancelLoadHotelSetModalButton').addEventListener('click', closeModal);

    const listEl = modal.querySelector('#hm_hotelSetListForLoad');
    const loadingMsg = modal.querySelector('#hm_loadingHotelSetListMsg');
    const searchInput = modal.querySelector('#hm_hotelSetSearchInput');
    
    loadingMsg.style.display = 'block';
    listEl.innerHTML = '';

    try {
        const querySnapshot = await hmDb.collection("hotels").orderBy("timestamp", "desc").get();
        const allSets = [];
        querySnapshot.forEach(doc => allSets.push({ id: doc.id, ...doc.data() }));
        loadingMsg.style.display = 'none';

        const renderList = (sets) => {
            listEl.innerHTML = sets.length ? '' : `<li class="p-3 text-center text-gray-500">결과가 없습니다.</li>`;
            sets.forEach(set => {
                const setName = set.name || set.id || '이름 없음';
                const li = document.createElement('li');
                li.className = 'p-3 hover:bg-gray-100 cursor-pointer';
                li.textContent = setName;
                li.addEventListener('click', () => {
                    hm_addHotelsFromDbToGroup(groupId, set.hotels);
                    showToastMessage(`'${setName}'의 호텔 정보가 현재 목록에 추가되었습니다.`);
                    closeModal();
                });
                listEl.appendChild(li);
            });
        };
        
        searchInput.addEventListener('input', () => {
            const term = searchInput.value.toLowerCase();
            const filtered = allSets.filter(s => String(s.name || s.id || '').toLowerCase().includes(term));
            renderList(filtered);
        });

        renderList(allSets);

    } catch (error) {
        loadingMsg.textContent = '목록 로딩 실패';
        showToastMessage('호텔 목록을 불러오는 중 오류가 발생했습니다.', true);
    }
}

function hm_addHotelsFromDbToGroup(groupId, hotelsToAdd) {
    if (!hotelsToAdd || hotelsToAdd.length === 0) return;
    hm_syncCurrentHotelData(groupId);
    const hotelData = quoteGroupsData[groupId].hotelMakerData;
    
    if (hotelData.allHotelData.length === 1 && hotelData.allHotelData[0].nameKo.startsWith('새 호텔')) {
        hotelData.allHotelData = JSON.parse(JSON.stringify(hotelsToAdd));
        hotelData.currentHotelIndex = 0;
    } else {
        hotelData.allHotelData.push(...JSON.parse(JSON.stringify(hotelsToAdd)));
        hotelData.currentHotelIndex = hotelData.allHotelData.length - hotelsToAdd.length;
    }

    hm_render(groupId);
}

/**
 * [수정됨] 호텔 카드 HTML 생성 함수
 * .txt 파일 기준의 <div> 및 flex 레이아웃으로 변경
 * @param {object} hotel - 호텔 정보 객체
 * @returns {string} - <div> 기반 HTML 조각
 */
function hm_generateHotelCardHtml(hotel) {
    const placeholderImage = 'https://placehold.co/400x300/e2e8f0/cbd5e0?text=No+Image';
    const currentHotelImage = sanitizeUrl(hotel.image, placeholderImage);
    const safeWebsite = sanitizeUrl(hotel.website, '');

    const descriptionItems = hotel.description ? hotel.description.split('\n').filter(line => line.trim() !== '') : [];
    const descriptionHtml = descriptionItems.map(item => `
      <div style="margin-bottom: 6px; line-height: 1.6;"><span style="font-size: 12px; color: #34495e;">${escapeHtml(item.replace(/● /g, ''))}</span></div>`).join('');

    const websiteButtonHtml = safeWebsite ? `
      <div style="margin-top: 20px;"><a href="${escapeHtml(safeWebsite)}" target="_blank" rel="noopener noreferrer" style="background-color: #3498db; color: #ffffff; padding: 10px 20px; border-radius: 6px; text-decoration: none; font-weight: 500; font-size: 12px;">웹사이트 바로가기</a></div>` : '';

    // 기존 <table> 기반 코드를 <div> 기반(첨부파일) 코드로 대체
    return `
<div style="max-width: 750px; margin: 24px auto; font-family: 'Malgun Gothic', '맑은 고딕', sans-serif; display: flex; flex-wrap: wrap; align-items: center; box-sizing: border-box;">

  <div style="width: 100%; max-width: 320px; margin-right: 24px; margin-bottom: 24px; box-sizing: border-box;">
    <div style="background-color: #ffffff; border-radius: 12px; box-shadow: 0 4px 15px rgba(0,0,0,0.1); overflow: hidden;">
      <img src="${escapeHtml(currentHotelImage)}" alt="${escapeHtml(hotel.nameKo || '호텔 이미지')}" style="width: 100%; height: auto; display: block;" onerror="this.onerror=null; this.src='${placeholderImage}';">
      <div style="padding: 16px 20px;">
        <div style="font-size: 14px; font-weight: bold; color: #2c3e50;">${escapeHtml(hotel.nameKo || '호텔명 없음')}</div>
        ${hotel.nameEn ? `<div style="font-size: 12px; color: #7f8c8d; margin-top: 4px;">${escapeHtml(hotel.nameEn)}</div>` : ''}
      </div>
    </div>
  </div>

  <div style="flex: 1; min-width: 300px; vertical-align: middle; box-sizing: border-box;">
    <div>
      ${descriptionHtml}
      ${websiteButtonHtml}
    </div>
  </div>

</div>`;
}


function hm_generateFullPreviewHtml(data) {
    const hotelName = data.length > 0 ? data[0].nameKo : '호텔';
    const sliderHead = data.length > 1 ? `<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/swiper@11/swiper-bundle.min.css" /><script src="https://cdn.jsdelivr.net/npm/swiper@11/swiper-bundle.min.js"></script>` : '';
    const sliderBodyScript = data.length > 1 ? `<script>if(typeof Swiper!=='undefined'){new Swiper('.swiper', {loop: true, pagination: {el: '.swiper-pagination', clickable: true}, navigation: {nextEl: '.swiper-button-next', prevEl: '.swiper-button-prev'}});}</script>` : '';
    
    let bodyContent;
    if (data.length > 1) {
        const slides = data.map(hotel => `<div class="swiper-slide">${hm_generateHotelCardHtml(hotel)}</div>`).join('');
        bodyContent = `<div class="swiper" style="max-width: 800px; margin: auto;"><div class="swiper-wrapper">${slides}</div><div class="swiper-pagination"></div><div class="swiper-button-prev"></div><div class="swiper-button-next"></div></div>`;
    } else if (data.length === 1) {
        bodyContent = hm_generateHotelCardHtml(data[0]);
    } else {
        bodyContent = '<h1 style="text-align: center;">표시할 호텔 정보가 없습니다.</h1>';
    }

    return `<!DOCTYPE html><html lang="ko"><head><meta charset="UTF-8"><title>호텔 안내: ${escapeHtml(hotelName)}</title>${sliderHead}<style>body{font-family:'Malgun Gothic',sans-serif;background-color:#f0f2f5;display:flex;justify-content:center;align-items:center;min-height:100vh;padding:2rem;box-sizing:border-box;margin:0;}.swiper-slide{display:flex;justify-content:center;align-items:center;}</style></head><body>${bodyContent}${sliderBodyScript}</body></html>`;
}

// =======================================================================
// ▲▲▲ 4. 호텔카드 메이커 (Hotel Maker) 통합 코드 끝 ▲▲▲
// =======================================================================
// =======================================================================
// 5. 상세 일정표 (Itinerary Planner) 통합 코드
// =======================================================================
const ipFirebaseConfig = {
  apiKey: "AIzaSyAGULxdnWWnSc5eMCsqHeKGK9tmyHsxlv0",
  authDomain: "trip-planner-app-cc72c.firebaseapp.com",
  projectId: "trip-planner-app-cc72c",
  storageBucket: "trip-planner-app-cc72c.appspot.com",
  messagingSenderId: "1063594141232",
  appId: "1:1063594141232:web:1dbba9b9722b20ff602ff5",
  measurementId: "G-2G3Z6WMLF6"
};
const ipFbApp = firebase.initializeApp(ipFirebaseConfig, 'itineraryPlannerApp');
const ipDb = firebase.firestore(ipFbApp);

const ip_travelEmojis = [
    { value: "", display: "아이콘 없음" }, { value: "💆🏻", display: "💆🏻 마사지" }, { value: "✈️", display: "✈️ 항공" }, { value: "🏨", display: "🏨 숙소" }, { value: "🍽️", display: "🍽️ 식사" }, { value: "🏛️", display: "🏛️ 관광(실내)" }, { value: "🏞️", display: "🏞️ 관광(야외)" }, { value: "🚶", display: "🚶 이동(도보)" }, { value: "🚌", display: "🚌 이동(버스)" }, { value: "🚆", display: "🚆 이동(기차)" }, { value: "🚢", display: "🚢 이동(배)" }, { value: "🚕", display: "🚕 이동(택시)" }, { value: "🛍️", display: "🛍️ 쇼핑" }, { value: "📷", display: "📷 사진촬영" }, { value: "🗺️", display: "🗺️ 계획/지도" }, { value: "📌", display: "📌 중요장소" }, { value: "☕", display: "☕ 카페/휴식" }, { value: "🎭", display: "🎭 공연/문화" }, { value: "💼", display: "💼 업무" }, { value: "ℹ️", display: "ℹ️ 정보" }
];
const ip_editIconSVG = `<svg fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"></path></svg>`;
const ip_saveIconSVG = `<svg fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"></path></svg>`;
const ip_cancelIconSVG = `<svg fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"></path></svg>`;
const ip_deleteIconSVG = `<svg fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path></svg>`;
const ip_duplicateIconSVG = `<svg fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"></path></svg>`;
const ip_syncFromDbIconSVG = `<svg fill="none" class="w-4 h-4" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"></path></svg>`;
let ipPendingNewActivityGroupId = null;
let ipPendingNewActivityDayIndex = null;
let ipPendingSyncActivityIndex = null;
let ipAllFetchedAttractions = [];

function ip_generateId() { return 'id_' + Math.random().toString(36).substr(2, 9); }
function dateToYyyyMmDd(date) {
    const d = new Date(date);
    let month = '' + (d.getMonth() + 1); let dayVal = '' + d.getDate(); const year = d.getFullYear();
    if (month.length < 2) month = '0' + month; if (dayVal.length < 2) dayVal = '0' + dayVal;
    return [year, month, dayVal].join('-');
}
function ip_formatDate(dateString, dayNumber) { return `DAY ${dayNumber}`; }
function ip_formatTimeToHHMM(timeStr) {
    if (timeStr && timeStr.length === 4 && /^\d{4}$/.test(timeStr)) {
        const hours = timeStr.substring(0, 2); const minutes = timeStr.substring(2, 4);
        if (parseInt(hours, 10) >= 0 && parseInt(hours, 10) <= 23 && parseInt(minutes, 10) >= 0 && parseInt(minutes, 10) <= 59) return `${hours}:${minutes}`;
    }
    return "";
}
function ip_isValidDateString(dateString) { if (!/^\d{4}-\d{2}-\d{2}$/.test(dateString)) return false; const parts = dateString.split("-"); const year = parseInt(parts[0], 10); const month = parseInt(parts[1], 10); const day = parseInt(parts[2], 10); if (year < 1000 || year > 3000 || month === 0 || month > 12) return false; const monthLength = [31, (year % 400 === 0 || (year % 100 !== 0 && year % 4 === 0)) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]; return !(day === 0 || day > monthLength[month - 1]); }
function ip_parseAndValidateDateInput(inputValue) { let dateStr = inputValue.trim(); if (/^\d{8}$/.test(dateStr)) { dateStr = `${dateStr.substring(0, 4)}-${dateStr.substring(4, 6)}-${dateStr.substring(6, 8)}`; } else if (/^\d{6}$/.test(dateStr)) { const currentYearPrefix = new Date().getFullYear().toString().substring(0, 2); dateStr = `${currentYearPrefix}${dateStr.substring(0, 2)}-${dateStr.substring(2, 4)}-${dateStr.substring(4, 6)}`; } else if (/^\d{4}[./]\d{2}[./]\d{2}$/.test(dateStr)) { dateStr = dateStr.replace(/[./]/g, '-'); } return ip_isValidDateString(dateStr) ? dateStr : null; }

function initializeItineraryPlannerForGroup(container, groupId) {
    container.innerHTML = `
        <header class="ip-header sticky top-0 z-10 py-2 px-4 -mx-4 mb-4 bg-white/80 backdrop-blur-sm">
            <div class="flex items-center gap-3" style="flex-wrap:nowrap;">
                <button type="button" class="accordion-toggle-btn" title="접기/펼치기" style="background:none;border:none;cursor:pointer;padding:2px 4px;font-size:12px;color:#6b7280;line-height:1;">▼</button>
                <div id="ip-headerTitleSection-${groupId}" class="ip-header-title-container" style="flex-shrink:0;"></div>
                <div class="flex items-center gap-2" style="margin-left:auto;flex-shrink:0;">
                    <button id="ip-copyInlineHtmlButton-${groupId}" class="btn btn-sm btn-outline" title="일정표 코드 복사"><i class="fas fa-copy"></i> 코드 복사</button>
                    <button id="ip-inlinePreviewButton-${groupId}" class="btn btn-sm btn-outline" title="인라인 형식 미리보기"><i class="fas fa-eye"></i> 미리보기</button>
                    <button id="ip-loadFromDBBtn-${groupId}" class="btn btn-sm btn-green" title="DB에서 일정 불러오기"><i class="fas fa-database"></i><span class="inline ml-2">DB 불러오기</span></button>
                    <a href="https://kaknakiak.github.io/tripplantest2/" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-outline">원본 사이트</a>
                </div>
            </div>
        </header>
        <main class="ip-main-content accordion-body">
            <div id="ip-daysContainer-${groupId}" class="space-y-2"></div>
            <div class="add-day-button-container mt-6 text-center">
                <button id="ip-addDayButton-${groupId}" class="btn btn-indigo"><i class="fas fa-plus mr-2"></i>새 날짜 추가</button>
            </div>
        </main>
    `;
    ip_render(groupId);
}

function ip_render(groupId) {
    console.log(`일정 렌더링 시작: ${groupId}`);
    const container = document.getElementById(`itinerary-planner-container-${groupId}`);
    if (!container) {
        console.error(`일정 컨테이너를 찾을 수 없습니다: itinerary-planner-container-${groupId}`);
        return;
    }
    ip_renderHeaderTitle(groupId, container);
    ip_renderDays(groupId, container);
    console.log(`일정 렌더링 완료: ${groupId}`);
}
function ip_getSortableIndex(evt, primaryKey, fallbackKey) {
    const primaryValue = evt[primaryKey];
    if (Number.isInteger(primaryValue)) return primaryValue;
    const fallbackValue = evt[fallbackKey];
    return Number.isInteger(fallbackValue) ? fallbackValue : null;
}
function ip_getDayIndexFromList(element) {
    if (!element || !element.dataset) return null;
    const dayIndex = parseInt(element.dataset.dayIndex, 10);
    return Number.isInteger(dayIndex) ? dayIndex : null;
}
function ip_renderHeaderTitle(groupId, container) {
    const itineraryData = quoteGroupsData[groupId].itineraryData;
    const headerTitleSection = container.querySelector(`#ip-headerTitleSection-${groupId}`);
    if (!headerTitleSection) return;
    headerTitleSection.innerHTML = '';
    if (itineraryData.editingTitle) {
        const input = document.createElement('input'); input.type = 'text'; input.className = 'ip-header-title-input'; input.value = itineraryData.title;
        const saveButton = document.createElement('button'); saveButton.className = 'icon-button'; saveButton.title = '제목 저장'; saveButton.innerHTML = ip_saveIconSVG; saveButton.addEventListener('click', () => ip_handleSaveTripTitle(groupId));
        const cancelButton = document.createElement('button'); cancelButton.className = 'icon-button'; cancelButton.title = '취소'; cancelButton.innerHTML = ip_cancelIconSVG; cancelButton.addEventListener('click', () => ip_handleCancelTripTitleEdit(groupId));
        headerTitleSection.append(input, saveButton, cancelButton);
        requestAnimationFrame(() => { input.focus(); input.select(); });
    } else {
        const titleH1 = document.createElement('h2'); titleH1.className = 'text-base font-semibold'; titleH1.textContent = itineraryData.title || '일정표';
        titleH1.style.cursor = 'pointer';
        titleH1.title = '클릭하여 제목 수정';
        titleH1.addEventListener('click', () => ip_handleEditTripTitle(groupId));
        const editButton = document.createElement('button'); editButton.className = 'icon-button ml-2'; editButton.title = '여행 제목 수정'; editButton.innerHTML = ip_editIconSVG; editButton.addEventListener('click', () => ip_handleEditTripTitle(groupId));
        headerTitleSection.append(titleH1, editButton);
    }
}
function ip_renderDays(groupId, container) {
    const itineraryData = quoteGroupsData[groupId].itineraryData;
    const daysContainer = container.querySelector(`#ip-daysContainer-${groupId}`);
    daysContainer.innerHTML = '';
    (itineraryData.days || []).forEach((day, dayIndex) => {
        const daySection = document.createElement('div');
        daySection.className = 'ip-day-section day-section'; daySection.dataset.dayId = `day-${dayIndex}`;
        const expandedIcon = `<svg class="toggle-icon w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"></path></svg>`;
        const collapsedIcon = `<svg class="toggle-icon w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"></path></svg>`;
        let dateDisplayHTML = day.editingDate
            ? `<input type="text" class="date-edit-input-text" value="${escapeHtml(day.date)}" placeholder="YYYY-MM-DD"><button class="save-date-button icon-button" title="날짜 저장">${ip_saveIconSVG}</button><button class="cancel-date-edit-button icon-button" title="취소">${ip_cancelIconSVG}</button>`
            : `<h2 class="day-header-title">${ip_formatDate(day.date, dayIndex + 1)}</h2>`;
        daySection.innerHTML = `<div class="ip-day-header-container day-header-container"><div class="ip-day-header-main">${dateDisplayHTML}</div><div class="ip-day-header-controls"><button class="delete-day-button icon-button" title="이 날짜 삭제">${ip_deleteIconSVG}</button><button class="day-toggle-button icon-button">${day.isCollapsed ? collapsedIcon : expandedIcon}</button></div></div><div class="day-content-wrapper ${day.isCollapsed ? 'hidden' : ''}"><div class="activities-list ip-activities-list pt-1" data-day-index="${dayIndex}"></div><button class="add-activity-button mt-2 ml-2 btn btn-sm btn-outline"><i class="fas fa-plus mr-1"></i>일정 추가</button></div>`;
        daysContainer.appendChild(daySection);
        const activitiesList = daySection.querySelector('.activities-list');
        ip_renderActivities(activitiesList, day.activities, dayIndex, groupId);
    });
    if (typeof Sortable !== 'undefined') {
        new Sortable(daysContainer, {
            handle: '.ip-day-header-container',
            draggable: '.ip-day-section',
            animation: 150,
            ghostClass: 'sortable-ghost',
            filter: 'a,button,input,textarea,select',
            preventOnFilter: false,
            onStart: () => {
                console.log('[itinerary] day drag started', groupId);
            },
            onEnd: (evt) => {
                const oldIndex = ip_getSortableIndex(evt, 'oldDraggableIndex', 'oldIndex');
                const newIndex = ip_getSortableIndex(evt, 'newDraggableIndex', 'newIndex');
                if (oldIndex === null || newIndex === null || oldIndex === newIndex) return;
                const itineraryData = quoteGroupsData[groupId].itineraryData;
                const movedDay = itineraryData.days.splice(oldIndex, 1)[0];
                if (!movedDay) return;
                itineraryData.days.splice(newIndex, 0, movedDay);
                ip_recalculateAllDates(groupId);
                ip_render(groupId);
            }
        });
        daysContainer.querySelectorAll('.activities-list').forEach(list => {
            new Sortable(list, {
                group: `shared-activities-${groupId}`,
                handle: '.ip-activity-summary',
                draggable: '.ip-activity-card',
                animation: 150,
                ghostClass: 'sortable-ghost',
                filter: 'a,button,input,textarea,select',
                preventOnFilter: false,
                onStart: () => {
                    console.log('[itinerary] activity drag started', groupId);
                },
                onEnd: (evt) => {
                    const fromDayIndex = ip_getDayIndexFromList(evt.from);
                    const toDayIndex = ip_getDayIndexFromList(evt.to);
                    const oldActivityIndex = ip_getSortableIndex(evt, 'oldDraggableIndex', 'oldIndex');
                    const newActivityIndex = ip_getSortableIndex(evt, 'newDraggableIndex', 'newIndex');
                    if (fromDayIndex === null || toDayIndex === null || oldActivityIndex === null || newActivityIndex === null) return;
                    const itineraryData = quoteGroupsData[groupId].itineraryData;
                    if (!itineraryData.days[fromDayIndex] || !itineraryData.days[toDayIndex]) return;
                    const movedActivity = itineraryData.days[fromDayIndex].activities.splice(oldActivityIndex, 1)[0];
                    if (!movedActivity) return;
                    itineraryData.days[toDayIndex].activities.splice(newActivityIndex, 0, movedActivity);
                    ip_render(groupId);
                }
            });
        });
    } else {
        console.error('[itinerary] Sortable is undefined - drag-and-drop disabled');
    }
}

function reinitializeItineraryDragAndDrop(rootElement) {
    if (!rootElement) return;
    const itineraryContainers = rootElement.querySelectorAll('[id^="itinerary-planner-container-"]');
    itineraryContainers.forEach((container) => {
        const groupId = container.id.replace('itinerary-planner-container-', '');
        if (quoteGroupsData[groupId] && quoteGroupsData[groupId].itineraryData) {
            ip_render(groupId);
            console.log('[itinerary] drag and drop reinitialized:', groupId);
        }
    });
}
function ip_renderActivities(activitiesListElement, activities, dayIndex, groupId) {
    activitiesListElement.innerHTML = '';
    (activities || []).forEach((activity, activityIndex) => {
        const card = document.createElement('div'); card.className = 'ip-activity-card activity-card';
        card.dataset.activityId = activity.id; card.dataset.dayIndex = dayIndex; card.dataset.activityIndex = activityIndex;
        const summaryLabel = (activity.title || '').trim() || (activity.locationLink || '').trim() || '활동';
        const safeImgUrl = sanitizeUrl(activity.imageUrl, '');
        const imageHTML = safeImgUrl ? `<img src="${escapeHtml(safeImgUrl)}" alt="${escapeHtml(activity.title || '')}" class="ip-card-image card-image" onerror="this.style.display='none';">` : '';
        const descHTML = activity.description ? `<div class="card-description">${escapeHtml(activity.description).replace(/\n/g, '<br>')}</div>` : '';
        const locHTML = activity.locationLink ? `<div class="card-location">장소: ${escapeHtml(activity.locationLink)}</div>` : '';
        const costHTML = activity.cost ? `<div class="card-cost">💰 ${escapeHtml(activity.cost)}</div>` : '';
        const notesHTML = activity.notes ? `<div class="card-notes">📝 ${escapeHtml(activity.notes).replace(/\n/g, '<br>')}</div>` : '';
        const detailBodyHTML = `${descHTML}${imageHTML}${locHTML}${costHTML}${notesHTML}`;
        const hasExtraDetails = [activity.description, safeImgUrl, activity.locationLink, activity.cost, activity.notes]
            .some(value => String(value || '').trim() !== '');
        const summaryInnerHTML = `<span class="card-icon">${activity.icon ? escapeHtml(activity.icon) : '&nbsp;'}</span><span class="card-time" data-time-value="${escapeHtml(activity.time || '')}">${ip_formatTimeToHHMM(activity.time)}</span><span class="ip-activity-summary-label">${escapeHtml(summaryLabel)}</span>`;
        const collapsibleSectionHTML = hasExtraDetails
            ? `<details class="ip-activity-details"${activity.isExpanded ? ' open' : ''}><summary class="ip-activity-summary">${summaryInnerHTML}<span class="ip-activity-summary-chevron">⌄</span></summary><div class="ip-activity-details-body">${detailBodyHTML}</div></details>`
            : `<div class="ip-activity-summary ip-activity-summary-static">${summaryInnerHTML}</div>`;
        card.innerHTML = `<div class="ip-activity-shell">${collapsibleSectionHTML}<div class="card-actions-direct"><button class="icon-button card-action-icon-button sync-activity-from-db-button" title="관광지 DB 최신 정보로 덮어쓰기">${ip_syncFromDbIconSVG}</button><button class="icon-button card-action-icon-button edit-activity-button" title="수정">${ip_editIconSVG}</button><button class="icon-button card-action-icon-button duplicate-activity-button" title="복제">${ip_duplicateIconSVG}</button><button class="icon-button card-action-icon-button delete-activity-button" title="삭제">${ip_deleteIconSVG}</button></div></div>`;

        const detailsElement = card.querySelector('.ip-activity-details');
        if (detailsElement) {
            detailsElement.addEventListener('toggle', () => {
                const targetActivity = quoteGroupsData[groupId]?.itineraryData?.days?.[dayIndex]?.activities?.[activityIndex];
                if (targetActivity) targetActivity.isExpanded = detailsElement.open;
            });
        }
        
        // 카드 액션 버튼 이벤트를 카드 렌더 시점에 직접 바인딩
        const deleteBtn = card.querySelector('.delete-activity-button');
        const syncBtn = card.querySelector('.sync-activity-from-db-button');
        const editBtn = card.querySelector('.edit-activity-button');
        const duplicateBtn = card.querySelector('.duplicate-activity-button');

        if (syncBtn) {
            syncBtn.addEventListener('click', function(e) {
                e.preventDefault();
                e.stopPropagation();
                ip_openSyncActivityFromDbModal(groupId, dayIndex, activityIndex);
            });
        }

        if (editBtn) {
            editBtn.addEventListener('click', function(e) {
                e.preventDefault();
                e.stopPropagation();
                ip_openActivityModal(groupId, dayIndex, activityIndex);
            });
        }

        if (duplicateBtn) {
            duplicateBtn.addEventListener('click', function(e) {
                e.preventDefault();
                e.stopPropagation();
                ip_handleDuplicateActivity(groupId, dayIndex, activityIndex);
            });
        }

        if (deleteBtn) {
            // 여러 방법으로 이벤트 바인딩
            deleteBtn.onclick = function(e) {
                e.preventDefault();
                e.stopPropagation();
                console.log('onclick 삭제 버튼 클릭됨');
                if (confirm('이 일정을 삭제하시겠습니까?')) {
                    console.log('삭제 확인됨, 삭제 진행');
                    console.log('groupId:', groupId, 'dayIndex:', dayIndex, 'activityIndex:', activityIndex);
                    ip_handleDeleteActivity(groupId, parseInt(dayIndex), parseInt(activityIndex));
                }
            };
            
            deleteBtn.addEventListener('click', function(e) {
                e.preventDefault();
                e.stopPropagation();
                console.log('addEventListener 삭제 버튼 클릭됨');
                if (confirm('이 일정을 삭제하시겠습니까?')) {
                    console.log('삭제 확인됨, 삭제 진행');
                    console.log('groupId:', groupId, 'dayIndex:', dayIndex, 'activityIndex:', activityIndex);
                    ip_handleDeleteActivity(groupId, parseInt(dayIndex), parseInt(activityIndex));
                }
            });
            
            // 추가 속성으로도 설정
            deleteBtn.setAttribute('onclick', `
                event.preventDefault(); 
                event.stopPropagation(); 
                console.log('HTML onclick 삭제 버튼 클릭됨');
                if (confirm('이 일정을 삭제하시겠습니까?')) {
                    console.log('HTML onclick 삭제 진행');
                    ip_handleDeleteActivity('${groupId}', ${dayIndex}, ${activityIndex});
                }
            `);
        }
        
        activitiesListElement.appendChild(card);
    });
}

function ip_addDay(groupId) {
    const itineraryData = quoteGroupsData[groupId].itineraryData; let newDate;
    if (itineraryData.days.length > 0) { const lastDate = new Date(itineraryData.days[itineraryData.days.length - 1].date + "T00:00:00Z"); newDate = new Date(lastDate.setDate(lastDate.getDate() + 1)); } else { newDate = new Date(); }
    itineraryData.days.push({ date: dateToYyyyMmDd(newDate), activities: [], isCollapsed: false, editingDate: false });
    ip_render(groupId);
}
function ip_handleDeleteActivity(groupId, dayIndex, activityIndex) { if (confirm("이 일정을 삭제하시겠습니까?")) { quoteGroupsData[groupId].itineraryData.days[dayIndex].activities.splice(activityIndex, 1); ip_render(groupId); } }
function ip_handleDuplicateActivity(groupId, dayIndex, activityIndex) {
    const itineraryData = quoteGroupsData[groupId].itineraryData;
    const activityToDuplicate = itineraryData.days[dayIndex].activities[activityIndex];
    if (activityToDuplicate) { const newActivity = JSON.parse(JSON.stringify(activityToDuplicate)); newActivity.id = ip_generateId(); newActivity.title = `${newActivity.title} (복사본)`; itineraryData.days[dayIndex].activities.splice(activityIndex + 1, 0, newActivity); ip_render(groupId); }
}
function ip_handleEditTripTitle(groupId) { quoteGroupsData[groupId].itineraryData.editingTitle = true; ip_render(groupId); }
function ip_handleSaveTripTitle(groupId) { const container = document.getElementById(`itinerary-planner-container-${groupId}`); const input = container.querySelector(`#ip-headerTitleSection-${groupId} input`); quoteGroupsData[groupId].itineraryData.title = input.value; quoteGroupsData[groupId].itineraryData.editingTitle = false; ip_render(groupId); }
function ip_handleCancelTripTitleEdit(groupId) { quoteGroupsData[groupId].itineraryData.editingTitle = false; ip_render(groupId); }
function ip_handleEditDate(dayIndex, groupId) {
    quoteGroupsData[groupId].itineraryData.days.forEach((day, index) => { day.editingDate = (index === dayIndex); });
    ip_render(groupId);
    setTimeout(() => {
        const container = document.getElementById(`itinerary-planner-container-${groupId}`);
        const targetInput = container?.querySelector(`.ip-day-section[data-day-id="day-${dayIndex}"] .date-edit-input-text`);
        if (targetInput) { targetInput.focus(); targetInput.select(); }
    }, 0);
}
function ip_handleSaveDate(dayIndex, groupId, dateValue) {
    const validatedDate = ip_parseAndValidateDateInput(dateValue);
    if (validatedDate) {
        quoteGroupsData[groupId].itineraryData.days[dayIndex].date = validatedDate;
        quoteGroupsData[groupId].itineraryData.days[dayIndex].editingDate = false;
        ip_recalculateAllDates(groupId); ip_render(groupId);
    } else { showToastMessage("잘못된 날짜 형식입니다. (YYYY-MM-DD)", true); }
}
function ip_handleCancelDateEdit(dayIndex, groupId) { quoteGroupsData[groupId].itineraryData.days[dayIndex].editingDate = false; ip_render(groupId); }
function ip_handleToggleDayCollapse(event, dayIndex, groupId) {
    const day = quoteGroupsData[groupId].itineraryData.days[dayIndex]; if (day.editingDate) return; day.isCollapsed = !day.isCollapsed; ip_render(groupId);
}
function ip_handleActivityDoubleClick(event, groupId) {
    const card = event.target.closest('.ip-activity-card');
    if (card) { ip_openActivityModal(groupId, parseInt(card.dataset.dayIndex), parseInt(card.dataset.activityIndex)); }
}

function ip_resetPendingAddActivityState() {
    ipPendingNewActivityGroupId = null;
    ipPendingNewActivityDayIndex = null;
    ipPendingSyncActivityIndex = null;
}

function ip_openAddActivityChoiceModal(groupId, dayIndex) {
    ipPendingNewActivityGroupId = groupId;
    ipPendingNewActivityDayIndex = parseInt(dayIndex, 10);
    ipPendingSyncActivityIndex = null;
    const modal = document.getElementById('ipAddActivityChoiceModal');
    if (modal) modal.classList.remove('hidden');
}

function ip_closeAddActivityChoiceModal() {
    const modal = document.getElementById('ipAddActivityChoiceModal');
    if (modal) modal.classList.add('hidden');
}

function ip_openBlankActivityModal(groupId, dayIndex) {
    ip_openActivityModal(groupId, dayIndex, -1);
}

function ip_openSyncActivityFromDbModal(groupId, dayIndex, activityIndex) {
    ipPendingNewActivityGroupId = groupId;
    ipPendingNewActivityDayIndex = parseInt(dayIndex, 10);
    ipPendingSyncActivityIndex = parseInt(activityIndex, 10);
    ip_loadAttractionListFromFirestore();
}

function ip_closeLoadAttractionModal() {
    const modal = document.getElementById('ipLoadAttractionModal');
    if (modal) modal.classList.add('hidden');
}

function ip_addActivityFromAttraction(attraction) {
    const groupId = ipPendingNewActivityGroupId;
    const dayIndex = ipPendingNewActivityDayIndex;
    if (!groupId || !Number.isInteger(dayIndex)) {
        showToastMessage('일정을 추가할 대상 날짜를 찾을 수 없습니다.', true);
        return;
    }
    const day = quoteGroupsData[groupId]?.itineraryData?.days?.[dayIndex];
    if (!day) {
        showToastMessage('선택한 날짜 정보를 찾을 수 없습니다.', true);
        ip_resetPendingAddActivityState();
        return;
    }

    if (Number.isInteger(ipPendingSyncActivityIndex)) {
        const targetActivity = day.activities[ipPendingSyncActivityIndex];
        if (!targetActivity) {
            showToastMessage('동기화할 기존 일정을 찾지 못했습니다.', true);
            ip_resetPendingAddActivityState();
            return;
        }

        targetActivity.icon = attraction.icon || '';
        targetActivity.title = attraction.title || '';
        targetActivity.description = attraction.description || '';
        targetActivity.locationLink = attraction.locationLink || attraction.location || '';
        targetActivity.imageUrl = attraction.imageUrl || '';
        targetActivity.cost = attraction.cost || '';
        targetActivity.notes = attraction.notes || '';

        ip_render(groupId);
        ip_closeLoadAttractionModal();
        showToastMessage(`DAY ${dayIndex + 1} 일정을 "${attraction.title || '관광지 정보'}"로 동기화했습니다.`);
        ip_resetPendingAddActivityState();
        return;
    }

    day.activities.push({
        id: ip_generateId(),
        time: '',
        icon: attraction.icon || '',
        title: attraction.title || '',
        description: attraction.description || '',
        locationLink: attraction.locationLink || attraction.location || '',
        imageUrl: attraction.imageUrl || '',
        cost: attraction.cost || '',
        notes: attraction.notes || ''
    });

    ip_render(groupId);
    showToastMessage(`"${attraction.title || '새 일정'}" 항목을 DAY ${dayIndex + 1}에 추가했습니다.`);
}

function ip_renderFilteredAttractionList() {
    const listEl = document.getElementById('ipAttractionList');
    const searchInput = document.getElementById('ipAttractionSearchInput');
    const loadingMsg = document.getElementById('ipLoadingAttractionMsg');
    if (!listEl || !searchInput) return;

    const searchTerm = searchInput.value.trim().toLowerCase();
    listEl.innerHTML = '';

    const filteredAttractions = ipAllFetchedAttractions.filter((attraction) =>
        (attraction.title || '').toLowerCase().includes(searchTerm)
    );

    if (filteredAttractions.length === 0) {
        const isLoading = loadingMsg && loadingMsg.style.display !== 'none';
        if (!isLoading) {
            if (searchTerm) {
                listEl.innerHTML = `<li class="p-2 text-gray-500">"${searchTerm}" 검색 결과가 없습니다.</li>`;
            } else {
                listEl.innerHTML = '<li class="p-2 text-gray-500">등록된 관광지 데이터가 없습니다.</li>';
            }
        }
        return;
    }

    filteredAttractions.forEach((attraction) => {
        const li = document.createElement('li');
        li.className = 'p-3 hover:bg-gray-100 cursor-pointer';
        li.innerHTML = `
            <div class="font-medium flex items-center gap-2">
                <span>${attraction.icon || ''}</span>
                <span>${attraction.title || '(제목 없음)'}</span>
            </div>
            ${attraction.description ? `<div class="text-xs text-gray-500 mt-1">${attraction.description}</div>` : ''}
        `;
        li.addEventListener('click', () => ip_addActivityFromAttraction(attraction));
        listEl.appendChild(li);
    });
}

async function ip_loadAttractionListFromFirestore() {
    const modal = document.getElementById('ipLoadAttractionModal');
    const listEl = document.getElementById('ipAttractionList');
    const loadingMsg = document.getElementById('ipLoadingAttractionMsg');
    const searchInput = document.getElementById('ipAttractionSearchInput');
    if (!modal || !listEl || !loadingMsg || !searchInput) {
        showToastMessage('관광지 DB 불러오기 UI를 찾을 수 없습니다.', true);
        return;
    }

    modal.classList.remove('hidden');
    loadingMsg.style.display = 'block';
    listEl.innerHTML = '';
    searchInput.value = '';
    ipAllFetchedAttractions = [];

    try {
        const querySnapshot = await ipDb.collection('attractions').orderBy('title').get();
        querySnapshot.forEach((doc) => {
            ipAllFetchedAttractions.push({ id: doc.id, ...doc.data() });
        });
    } catch (error) {
        console.error('[itinerary] 관광지 목록 로드 실패:', error);
        showToastMessage('관광지 DB 목록 불러오기 중 오류가 발생했습니다.', true);
    } finally {
        loadingMsg.style.display = 'none';
        ip_renderFilteredAttractionList();
    }
}

function ip_openActivityModal(groupId, dayIndex, activityIndex = -1) {
    const modal = document.getElementById('ipActivityModal'); const form = document.getElementById('ipActivityForm');
    modal.querySelector('#ipModalTitle').textContent = activityIndex > -1 ? '일정 수정' : '새 일정 추가';
    form.reset();
    form.querySelector('#ipActivityDayIndex').value = dayIndex; form.querySelector('#ipActivityIndex').value = activityIndex; form.querySelector('#ipGroupId').value = groupId;
    const activityIconSelect = document.getElementById('ipActivityIconSelect');
    activityIconSelect.innerHTML = ip_travelEmojis.map(emoji => `<option value="${emoji.value}">${emoji.display}</option>`).join('');
    if (activityIndex > -1) {
        const activity = quoteGroupsData[groupId].itineraryData.days[dayIndex].activities[activityIndex];
        if (!activity) {
            showToastMessage('수정할 일정 데이터를 찾을 수 없습니다.', true);
            return;
        }

        const setValue = (selector, value) => {
            const field = form.querySelector(selector);
            if (field) field.value = value ?? '';
        };

        setValue('#ipActivityTimeInput', activity.time);
        setValue('#ipActivityTitle', activity.title);
        setValue('#ipActivityDescription', activity.description);
        setValue('#ipActivityLocation', activity.locationLink);
        setValue('#ipActivityImageUrl', activity.imageUrl);
        setValue('#ipActivityCost', activity.cost);
        setValue('#ipActivityNotes', activity.notes);
        activityIconSelect.value = activity.icon ?? '';
    }
    modal.classList.remove('hidden');
}
function ip_handleActivityFormSubmit(event) {
    event.preventDefault(); const form = event.target;
    const groupId = form.querySelector('#ipGroupId').value; const dayIndex = parseInt(form.querySelector('#ipActivityDayIndex').value); const activityIndex = parseInt(form.querySelector('#ipActivityIndex').value);
    let timeValue = form.querySelector('#ipActivityTimeInput').value.trim();
    if (timeValue && (timeValue.length !== 4 || !/^\d{4}$/.test(timeValue))) { showToastMessage("시간은 HHMM 형식의 4자리 숫자로 입력하세요.", true); return; }
    const itineraryData = quoteGroupsData[groupId].itineraryData;
    const activityData = {
        id: (activityIndex > -1 ? itineraryData.days[dayIndex].activities[activityIndex].id : ip_generateId()),
        time: timeValue, icon: form.querySelector('#ipActivityIconSelect').value, title: form.querySelector('#ipActivityTitle').value,
        description: form.querySelector('#ipActivityDescription').value, locationLink: form.querySelector('#ipActivityLocation').value,
        imageUrl: form.querySelector('#ipActivityImageUrl').value, cost: form.querySelector('#ipActivityCost').value, notes: form.querySelector('#ipActivityNotes').value,
    };
    if (activityIndex > -1) itineraryData.days[dayIndex].activities[activityIndex] = activityData;
    else itineraryData.days[dayIndex].activities.push(activityData);
    document.getElementById('ipActivityModal').classList.add('hidden'); ip_render(groupId);
}
function ip_showConfirmDeleteDayModal(dayIndex, groupId) {
    const modal = document.getElementById('ipConfirmDeleteDayModal');
    modal.querySelector('#ipConfirmDeleteDayMessage').textContent = `DAY ${dayIndex + 1} 일정을 정말 삭제하시겠습니까?`;
    modal.classList.remove('hidden');
    const confirmBtn = document.getElementById('ipConfirmDeleteDayActionButton');
    const newConfirmBtn = confirmBtn.cloneNode(true);
    confirmBtn.parentNode.replaceChild(newConfirmBtn, confirmBtn);
    newConfirmBtn.addEventListener('click', () => {
        quoteGroupsData[groupId].itineraryData.days.splice(dayIndex, 1); ip_recalculateAllDates(groupId); ip_render(groupId); modal.classList.add('hidden');
    }, { once: true });
}

async function ip_handleCopyInlineHtml(groupId) {
    const html = ip_generateInlineStyledHTML(quoteGroupsData[groupId].itineraryData, { 
        includeStyles: false, 
        makePageTitleEmptyForCopy: true 
    });

    try {
        const blobHtml = new Blob([html], { type: 'text/html' });
        const blobText = new Blob([html], { type: 'text/plain' });
        await navigator.clipboard.write([
            new ClipboardItem({ 'text/html': blobHtml, 'text/plain': blobText })
        ]);
        showToastMessage('일정표 HTML이 클립보드에 복사되었습니다.');
    } catch (err) {
        console.error("HTML 복사 실패, 텍스트로 재시도:", err);
        try {
            await navigator.clipboard.writeText(html);
            showToastMessage('일정표 코드가 텍스트로 복사되었습니다 (HTML 형식 복사 실패).');
        } catch (fallbackErr) {
            showToastMessage('클립보드 복사에 최종적으로 실패했습니다.', true);
        }
    }
}
function ip_handleInlinePreview(groupId) {
    const itineraryData = quoteGroupsData[groupId]?.itineraryData;
    if (!itineraryData || !Array.isArray(itineraryData.days) || itineraryData.days.length === 0) {
        showToastMessage('미리보기할 일정 정보가 없습니다.', true);
        return;
    }
    const fragment = ip_generateInlineStyledHTML(itineraryData, { includeStyles: true });
    const fullDoc = `<!DOCTYPE html><html lang="ko"><head><meta charset="UTF-8"><title>${escapeHtml(itineraryData.title || '상세 일정표')}</title><style>body{margin:0;padding:24px;background:#f8fafc;}</style></head><body>${fragment}</body></html>`;
    openHtmlPreviewModal('상세 일정표 미리보기', fullDoc);
}

/**
 * [수정됨] 일정표 HTML 생성 함수
 * 완전한 HTML 문서가 아닌, .txt 파일 기준의 <main>...</main> HTML 조각(fragment)을 생성하도록 변경
 * @param {object} itineraryData - 일정표 데이터
 * @param {object} options - 옵션 (현재 사용되지 않음)
 * @returns {string} - <main> 기반 HTML 조각
 */
function ip_generateInlineStyledHTML(itineraryData, options = {}) {
    const hideTitleForCopy = Boolean(options.makePageTitleEmptyForCopy);
    let daysHTML = '';
    (itineraryData.days || []).forEach((day, dayIndex) => {
        let activitiesHTML = (day.activities || []).map(activity => {
            const safeImgUrl = sanitizeUrl(activity.imageUrl, '');
            const imageHTML = safeImgUrl ? `
              <div style="margin-top:8px;">
                <img src="${escapeHtml(safeImgUrl)}" alt="${escapeHtml(activity.title || '')}" style="max-width: 100%; height:auto;border-radius:4px;display:block;" onerror="this.style.display='none';">
              </div>` : '';
            
            const costHTML = activity.cost ? `<div style="font-size:12px;margin-top:4px;">💰 ${escapeHtml(activity.cost)}</div>` : '';
            const notesHTML = activity.notes ? `<div style="font-size:12px;margin-top:4px;white-space:pre-wrap;">📝 ${escapeHtml(activity.notes).replace(/\n/g, '<br>')}</div>` : '';
            const descHTML = activity.description ? `<div style="font-size:12px;white-space:pre-wrap;">${escapeHtml(activity.description).replace(/\n/g, '<br>')}</div>` : '';
            const summaryLabel = (activity.title || '').trim() || '활동';
            const hasExtraDetails = [activity.description, safeImgUrl, activity.cost, activity.notes]
                .some(value => String(value || '').trim() !== '');
            const summaryInnerHTML = `
                <span style="font-size:14px;">${escapeHtml(activity.icon || '-')}</span>
                <span style="font-size:12px;font-weight:bold;min-width:42px;">${ip_formatTimeToHHMM(activity.time) || ''}</span>
                <span style="font-size:13px;font-weight:600;flex:1;min-width:0;">${escapeHtml(summaryLabel)}</span>`;
            const cardBodyHTML = `${descHTML}${imageHTML}${costHTML}${notesHTML}`;
            if (hasExtraDetails) {
                return `
          <li style="list-style:none;margin-bottom:8px;border:1px solid #E0E0E0;border-radius:8px;background:#fff;">
            <details>
              <summary style="cursor:pointer;padding:10px 12px;display:flex;align-items:center;gap:8px;">
                ${summaryInnerHTML}
                <span style="font-size:16px;color:#64748b;line-height:1;">⌄</span>
              </summary>
              <div style="padding:0 12px 12px 12px;">
                ${cardBodyHTML}
              </div>
            </details>
          </li>`;
            }
            
            return `
          <li style="list-style:none;margin-bottom:8px;border:1px solid #E0E0E0;border-radius:8px;background:#fff;">
            <div style="padding:10px 12px;display:flex;align-items:center;gap:8px;">
              ${summaryInnerHTML}
            </div>
          </li>`;
        }).join('');

        if (activitiesHTML) {
            activitiesHTML = `<ul style="margin:0;padding:0;">${activitiesHTML}</ul>`;
        }

        daysHTML += `
  <div style="margin-bottom: 10px;"> <details open>
      <summary style="display: flex; align-items: center; padding: 10px 8px; border-bottom: 1px solid #EEE; background-color: #fdfdfd; cursor: pointer;">
        <div style="font-size:14px;line-height:1.4;font-weight:600;margin:0;">${ip_formatDate(day.date, dayIndex + 1)}</div>
      </summary>
      <div style="padding: 5px;"> <div style="padding-top: 0.5rem;">
          ${activitiesHTML || '<p style="font-size:12px;color:#777;">일정이 없습니다.</p>'}
        </div>
      </div>
    </details>
  </div>`;
    });

    // .txt 파일 형식에 맞춰 <main>과 <header> 태그로 감싸진 HTML 조각을 반환합니다.
    // [수정] main 태그의 padding: 0 16px -> 0 으로 변경하여 전체 컨테이너 여백 제거
    return `
<main style="max-width: 750px; margin: auto; padding: 0; font-family: 'Malgun Gothic', '맑은 고딕', sans-serif;">
  ${hideTitleForCopy ? '' : `<header style="padding-top: 15px;"> <h1 style="font-size: 24px; font-weight: bold;">${escapeHtml(itineraryData.title || '')}</h1>
  </header>`}
  ${daysHTML}
</main>`;
}


function ip_recalculateAllDates(groupId) {
    const itineraryData = quoteGroupsData[groupId].itineraryData;
    if (itineraryData.days && itineraryData.days.length > 0 && itineraryData.days[0].date) {
        let currentDate = new Date(itineraryData.days[0].date + "T00:00:00Z");
        for (let i = 0; i < itineraryData.days.length; i++) {
            itineraryData.days[i].date = dateToYyyyMmDd(currentDate);
            currentDate.setDate(currentDate.getDate() + 1);
        }
    }
}
async function ip_openLoadTripModal(groupId) {
    const modal = document.getElementById('ipLoadTemplateModal');
    modal.classList.remove('hidden');
    const listEl = modal.querySelector('#ipTemplateList');
    const loadingMsg = modal.querySelector('#ipLoadingTemplateMsg');
    const searchInput = modal.querySelector('#ipTemplateSearchInput');
    listEl.innerHTML = ''; loadingMsg.style.display = 'block'; searchInput.value = '';
    try {
        const querySnapshot = await ipDb.collection("tripplan").orderBy("title").get();
        const templates = [];
        querySnapshot.forEach(doc => templates.push({ id: doc.id, ...doc.data() }));
        loadingMsg.style.display = 'none';
        
        const renderList = (sets) => {
            listEl.innerHTML = sets.length ? '' : '<li class="p-3 text-center text-gray-500">템플릿이 없습니다.</li>';
            sets.forEach(template => {
                const tplTitle = template.title || template.id || '제목 없음';
                const li = document.createElement('li');
                li.className = 'p-3 hover:bg-gray-100 cursor-pointer';
                li.textContent = tplTitle;
                li.onclick = () => {
                    if (confirm(`'${tplTitle}' 일정을 현재 견적에 불러오시겠습니까?\n(기존 일정은 모두 교체됩니다.)`)) {
                        ip_loadTripFromFirestore(template.id, groupId);
                        modal.classList.add('hidden');
                    }
                };
                listEl.appendChild(li);
            });
        };
        
        searchInput.oninput = () => renderList(templates.filter(t => String(t.title || t.id || '').toLowerCase().includes(searchInput.value.toLowerCase())));
        renderList(templates);

    } catch (error) { loadingMsg.textContent = "템플릿 목록 로딩 실패"; showToastMessage("템플릿 로딩 중 오류 발생", true); }
}
async function ip_loadTripFromFirestore(tripId, groupId) {
    try {
        const doc = await ipDb.collection("tripplan").doc(tripId).get();
        if (doc.exists) {
            const loadedData = doc.data();
            quoteGroupsData[groupId].itineraryData = {
                title: loadedData.title || "제목 없음",
                days: (loadedData.days || []).map((day, index) => ({...day, editingDate: false, isCollapsed: index !== 0 })),
                editingTitle: false
            };
            showToastMessage(`'${loadedData.title}' 일정을 불러왔습니다.`);
            ip_render(groupId);
            
            // 일정 불러온 후 이벤트 리스너 재바인딩
            console.log('일정 로딩 후 이벤트 리스너 재바인딩 중...');
            rebindWorkspaceEventListeners();
            console.log('일정 로딩 후 이벤트 리스너 재바인딩 완료');
        } else { showToastMessage("선택한 일정을 찾을 수 없습니다.", true); }
    } catch(error) { showToastMessage("일정 불러오기 중 오류 발생", true); console.error(error); }
}

// =======================================================================
// 6. 핵심 기능 함수 (메인 앱 함수들)
// =======================================================================
function createCustomerCard(initialData = { name: '', phone: '', email: '' }) {
    const container = document.getElementById('customerInfoContainer');
    if (!container) return;
    const cardId = `customer_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const card = document.createElement('div');
    card.className = 'p-4 border border-gray-200 rounded-lg relative flex-grow sm:flex-grow-0 sm:min-w-[300px]';
    card.id = cardId;
    card.innerHTML = `<button type="button" class="absolute top-1 right-1 text-gray-400 hover:text-red-500 text-xs remove-customer-btn p-1" title="고객 삭제"><i class="fas fa-times"></i></button><div class="space-y-3 text-sm"><div class="flex items-center gap-2"><label for="customerName_${cardId}" class="font-medium text-gray-800 w-12 text-left flex-shrink-0">고객명</label><input type="text" id="customerName_${cardId}" class="w-full flex-grow px-3 py-2 border border-gray-300 rounded-md shadow-sm" data-field="name" value="${escapeHtml(initialData.name || '')}"><button type="button" class="inline-copy-btn copy-customer-info-btn" title="고객명 복사"><i class="far fa-copy"></i></button></div><div class="flex items-center gap-2"><label for="customerEmail_${cardId}" class="font-medium text-gray-800 w-12 text-left flex-shrink-0">이메일</label><input type="email" id="customerEmail_${cardId}" class="w-full flex-grow px-3 py-2 border border-gray-300 rounded-md shadow-sm" data-field="email" value="${escapeHtml(initialData.email || '')}"><button type="button" class="inline-copy-btn copy-customer-info-btn" title="이메일 복사"><i class="far fa-copy"></i></button></div><div class="flex items-center gap-2"><label for="customerPhone_${cardId}" class="font-medium text-gray-800 w-12 text-left flex-shrink-0">연락처</label><input type="tel" id="customerPhone_${cardId}" class="w-full flex-grow px-3 py-2 border border-gray-300 rounded-md shadow-sm" data-field="phone" value="${escapeHtml(initialData.phone || '')}"><button type="button" class="inline-copy-btn copy-customer-info-btn" title="연락처 복사"><i class="far fa-copy"></i></button></div></div>`;
    container.appendChild(card);
}
function getCustomerData() {
    const customers = [];
    const container = document.getElementById('customerInfoContainer');
    if (container) {
        container.querySelectorAll('.p-4').forEach(card => {
            const nameInput = card.querySelector('[data-field="name"]');
            const phoneInput = card.querySelector('[data-field="phone"]');
            const emailInput = card.querySelector('[data-field="email"]');
            if (nameInput && (nameInput.value.trim() || phoneInput.value.trim() || emailInput.value.trim())) {
                customers.push({ name: nameInput.value, phone: phoneInput.value, email: emailInput.value });
            }
        });
    }
    return customers;
}

const normalizeNumericText = (raw) => String(raw ?? '')
    .normalize('NFKC')
    .replace(/[×✕✖]/g, '*')
    .replace(/[÷]/g, '/')
    .replace(/[−–—]/g, '-');

const extractNumericString = (raw, { allowNegative = true, allowDecimal = true } = {}) => {
    const norm = normalizeNumericText(raw);
    if (!/\d/.test(norm)) return '';
    const isNegative = allowNegative && /^[^\d]*-/.test(norm);
    let cleaned = norm.replace(/[^0-9.]/g, '').replace(/^\.+|\.+$/g, '');
    if (!allowDecimal) {
        cleaned = cleaned.split('.')[0];
    } else {
        const dotIdx = cleaned.indexOf('.');
        if (dotIdx !== -1) {
            cleaned = cleaned.slice(0, dotIdx + 1) + cleaned.slice(dotIdx + 1).replace(/\./g, '');
        }
    }
    if (!cleaned) return '';
    return (isNegative ? '-' : '') + cleaned;
};

const sanitizeFormulaString = (raw) => {
    const norm = normalizeNumericText(raw).trim();
    if (!norm) return null;
    const startsWithEq = norm.startsWith('=');
    const exprCandidate = (startsWithEq ? norm.slice(1) : norm).replace(/,/g, '').replace(/\s+/g, '');
    if (!exprCandidate) return startsWithEq ? '' : null;

    if (startsWithEq) {
        const body = exprCandidate.replace(/[^0-9+\-*/().]/g, '');
        return body ? '=' + body : '';
    }

    // '=' 없이도 사칙연산(예: 120000+34000, (100000+20000)*2, 200000-50000)을 수식으로 자동 인식
    if (/^[0-9+\-*/().]+$/.test(exprCandidate) && (/[+*/()]/.test(exprCandidate) || /\d-/.test(exprCandidate))) {
        return '=' + exprCandidate;
    }
    return null;
};

const hasExplicitFormulaAttempt = (raw) => {
    const norm = normalizeNumericText(raw).trim();
    if (!norm) return false;
    if (norm.startsWith('=')) return true;
    const stripped = norm.replace(/,/g, '').replace(/\s+/g, '');
    return /^[0-9+\-*/().]+$/.test(stripped) && (/[+*/()]/.test(stripped) || /\d-/.test(stripped));
};

const tryEvaluateMathExpression = (rawExpr) => {
    const norm = normalizeNumericText(rawExpr).trim();
    const body = (norm.startsWith('=') ? norm.slice(1) : norm).replace(/,/g, '').replace(/\s+/g, '');
    if (!body || !/^[0-9+\-*/().]+$/.test(body)) return { ok: false, value: 0 };
    if (/[+\-*/]{2,}/.test(body.replace(/([*/(])-/, '$1')) || /^[*/)]|[+\-*/(]$/.test(body) || /\(\)/.test(body)) {
        return { ok: false, value: 0 };
    }
    try {
        const res = new Function('return (' + body + ')')();
        if (typeof res === 'number' && Number.isFinite(res)) {
            return { ok: true, value: res };
        }
    } catch (_) {}
    return { ok: false, value: 0 };
};

const parseNumericValue = (raw, options) => {
    const evalRes = tryEvaluateMathExpression(raw);
    if (evalRes.ok) return evalRes.value;
    const cleaned = extractNumericString(raw, options);
    return cleaned ? (parseFloat(cleaned) || 0) : 0;
};

const evaluateMath = (expression) => {
    if (typeof expression !== 'string' || !expression) return 0;
    const evalRes = tryEvaluateMathExpression(expression);
    if (evalRes.ok) return evalRes.value;
    if (hasExplicitFormulaAttempt(expression)) return NaN;
    return parseNumericValue(expression);
};

function handleCalcFieldPaste(event, target) {
    const pastedText = (event.clipboardData || window.clipboardData)?.getData('text/plain') || '';
    event.preventDefault();
    const cleaned = sanitizeFormulaString(pastedText) ?? extractNumericString(pastedText);
    if (!cleaned) return;
    const start = target.selectionStart ?? target.value.length;
    const end = target.selectionEnd ?? target.value.length;
    target.value = target.value.slice(0, start) + cleaned + target.value.slice(end);
    const cursor = start + cleaned.length;
    target.setSelectionRange(cursor, cursor);
    target.dispatchEvent(new Event('input', { bubbles: true }));
}

function handleCalcFieldInput(target) {
    const rawValue = target.value.trim();
    const formula = sanitizeFormulaString(rawValue);
    if (formula) {
        target.dataset.formula = formula;
    } else if (!rawValue.startsWith('=')) {
        delete target.dataset.formula;
    }
    const calcContainer = target.closest('.calculator-instance');
    if (calcContainer) calculateAll(calcContainer);
    updateCurrentSession();
}

function handleCalcFieldFocusOut(target) {
    const rawValue = target.value.trim();
    if (!rawValue) {
        delete target.dataset.formula;
        target.value = '0';
    } else if (hasExplicitFormulaAttempt(rawValue)) {
        const formula = sanitizeFormulaString(rawValue);
        const evalRes = formula ? tryEvaluateMathExpression(formula) : { ok: false, value: 0 };
        if (formula && evalRes.ok) {
            target.dataset.formula = formula;
            target.value = Math.round(evalRes.value).toLocaleString('ko-KR');
        } else {
            target.dataset.formula = rawValue.startsWith('=') ? rawValue : ('=' + rawValue);
            showToastMessage('수식 형식을 확인해주세요. (예: 120000+34000)', true);
        }
    } else {
        delete target.dataset.formula;
        const numericValue = parseNumericValue(rawValue);
        target.value = Math.round(numericValue).toLocaleString('ko-KR');
    }
    const calcContainer = target.closest('.calculator-instance');
    if (calcContainer) calculateAll(calcContainer);
    const groupId = target.closest('.calculation-group-content')?.id.split('-').pop();
    if (groupId) syncGroupUIToData(groupId);
    updateCurrentSession();
}
const formatCurrency = (amount) => new Intl.NumberFormat('ko-KR').format(Math.round(amount)) + ' 원';
const formatPercentage = (value) => (isNaN(value) || !isFinite(value) ? 0 : value * 100).toFixed(2) + ' %';
const copyHtmlToClipboard = (htmlString) => {
    if (!htmlString || htmlString.trim() === "") { showToastMessage('복사할 내용이 없습니다.', true); return; }
    navigator.clipboard.writeText(htmlString).then(() => {
        if (window.LucianCopy) window.LucianCopy.pulse();
        showToastMessage('HTML 소스 코드가 클립보드에 복사되었습니다.');
    })
    .catch(err => { console.error('클립보드 복사 실패:', err); showToastMessage('복사에 실패했습니다.', true); });
};
function copyToClipboard(text, fieldName = '텍스트') {
    if (!text || text.trim() === "") { showToastMessage('복사할 내용이 없습니다.', true); return; }
    navigator.clipboard.writeText(text).then(() => {
        if (window.LucianCopy) window.LucianCopy.pulse();
        showToastMessage(`'${text}' (${fieldName}) 클립보드에 복사되었습니다.`);
    }).catch(err => { console.error('클립보드 복사 실패:', err); showToastMessage('복사에 실패했습니다.', true); });
}
function showToastMessage(message, isError = false) {
    if (window.LucianToast && typeof window.LucianToast.push === 'function') {
        window.LucianToast.push(message, isError);
        return;
    }
    const toastContainer = document.getElementById('toast-container');
    if (!toastContainer) return;
    const toast = document.createElement('div');
    toast.className = `p-3 mb-2 rounded-md shadow-lg text-white text-sm opacity-0 transition-opacity duration-300 transform translate-y-4`;
    toast.style.backgroundColor = isError ? '#dc2626' : '#10B981';
    toast.textContent = message;
    toastContainer.appendChild(toast);
    setTimeout(() => {
        toast.classList.remove('opacity-0', 'translate-y-4');
        toast.classList.add('opacity-100', 'translate-y-0');
    }, 10);
    setTimeout(() => {
        toast.classList.remove('opacity-100', 'translate-y-0');
        toast.classList.add('opacity-0', 'translate-y-4');
        toast.addEventListener('transitionend', () => toast.remove(), { once: true });
    }, 3000);
}

function getAppBasePath() {
    const pathname = window.location.pathname || '/';
    const legacyMarker = '/public/legacy/quote/';
    const legacyIndex = pathname.indexOf(legacyMarker);
    if (legacyIndex >= 0) {
        const prefix = pathname.slice(0, legacyIndex);
        return prefix ? `${prefix}/` : '/';
    }

    if (window.location.hostname.endsWith('github.io')) {
        const first = pathname.split('/').filter(Boolean)[0] || '';
        if (first && !first.includes('.')) return `/${first}/`;
    }
    return '/';
}

const GDS_CITY_CODE_MAP = {
    "ICN": "인천", "GMP": "서울(김포)", "PUS": "부산", "CJU": "제주", "TAE": "대구", "CJJ": "청주", "MWX": "무안", "YNY": "양양",
    "NRT": "도쿄(나리타)", "HND": "도쿄(하네다)", "KIX": "오사카(간사이)", "FUK": "후쿠오카", "CTS": "삿포로(신치토세)", "OKA": "오키나와", "NGO": "나고야",
    "PEK": "베이징(수도)", "PVG": "상하이(푸동)", "CAN": "광저우", "HKG": "홍콩", "MFM": "마카오",
    "TPE": "타이베이(타오위안)", "TSA": "타이베이(송산)", "KHH": "가오슝", "RMQ": "타이중",
    "SGN": "호치민", "HAN": "하노이", "DAD": "다낭", "CXR": "나트랑(깜란)", "PQC": "푸꾸옥", "HPH": "하이퐁", "DLI": "달랏", "VCA": "껀터",
    "BKK": "방콕(수완나품)", "DMK": "방콕(돈므앙)", "HKT": "푸켓", "CNX": "치앙마이", "KBV": "끄라비", "USM": "코사무이", "CEI": "치앙라이", "HDY": "핫야이", "UTP": "파타야(우타파오)",
    "SIN": "싱가포르", "KUL": "쿠알라룸푸르", "MNL": "마닐라", "CEB": "세부", "DPS": "발리(덴파사르)", "JKT": "자카르타",
    "DEL": "델리", "BOM": "뭄바이", "DXB": "두바이", "AUH": "아부다비", "DOH": "도하",
    "LAX": "로스앤젤레스", "SFO": "샌프란시스코", "JFK": "뉴욕(JFK)", "EWR": "뉴어크", "ORD": "시카고(오헤어)", "ATL": "애틀랜타", "DFW": "댈러스/포트워스",
    "LAS": "라스베이거스", "MIA": "마이애미", "SEA": "시애틀", "DEN": "덴버", "HNL": "호놀룰루",
    "YVR": "밴쿠버", "YYZ": "토론토", "MEX": "멕시코시티", "CUN": "칸쿤",
    "GRU": "상파울루", "EZE": "부에노스아이레스", "SCL": "산티아고",
    "LHR": "런던(히드로)", "LGW": "런던(개트윅)", "CDG": "파리(샤를 드골)", "ORY": "파리(오를리)",
    "FRA": "프랑크푸르트", "MUC": "뮌헨", "AMS": "암스테르담", "FCO": "로마(피우미치노)", "MXP": "밀라노(말펜사)",
    "MAD": "마드리드", "BCN": "바르셀로나", "ZRH": "취리히", "GVA": "제네바", "VIE": "비엔나",
    "IST": "이스탄불", "ATH": "아테네", "PRG": "프라하", "BUD": "부다페스트", "WAW": "바르샤바", "SVO": "모스크바(셰레메티예보)",
    "SYD": "시드니", "MEL": "멜버른", "BNE": "브리즈번", "AKL": "오클랜드",
    "GUM": "괌", "SPN": "사이판",
    "JNB": "요하네스버그", "CAI": "카이로", "ADD": "아디스아바바"
};

const GDS_AIRLINE_CODE_MAP = {
    "KE": "대한항공", "OZ": "아시아나항공", "7C": "제주항공", "LJ": "진에어", "TW": "티웨이항공", "RS": "에어서울", "BX": "에어부산", "ZE": "이스타항공",
    "NH": "전일본공수(ANA)", "JL": "일본항공", "MM": "피치항공", "CA": "중국국제항공", "MU": "중국동방항공", "CZ": "중국남방항공", "CX": "캐세이퍼시픽",
    "CI": "중화항공", "BR": "에바항공", "SQ": "싱가포르항공", "TG": "타이항공", "VN": "베트남항공", "VJ": "비엣젯항공", "QH": "뱀부항공",
    "PR": "필리핀항공", "MH": "말레이시아항공", "GA": "가루다인도네시아항공", "EK": "에미레이트항공", "QR": "카타르항공", "EY": "에티하드항공", "SV": "사우디아항공", "TK": "터키항공",
    "AA": "아메리칸항공", "UA": "유나이티드항공", "DL": "델타항공", "HA": "하와이안항공", "AS": "알래스카항공", "AC": "에어캐나다", "AM": "아에로멕시코",
    "AF": "에어프랑스", "KL": "KLM네덜란드항공", "BA": "영국항공", "VS": "버진애틀랜틱", "LH": "루프트한자", "AZ": "알리탈리아(ITA)", "IB": "이베리아항공", "LX": "스위스국제항공", "AY": "핀에어", "SU": "아에로플로트",
    "QF": "콴타스항공", "NZ": "에어뉴질랜드"
};

function parseGdsTextLines(gdsText) {
    const lines = String(gdsText || '').split(/\r?\n/);
    const parsedFlights = [];
    const monthMap = { JAN: 0, FEB: 1, MAR: 2, APR: 3, MAY: 4, JUN: 5, JUL: 6, AUG: 7, SEP: 8, OCT: 9, NOV: 10, DEC: 11 };
    const currentYear = new Date().getFullYear();
    const flightRegex = /(?<airline>[A-Z0-9]{2})\s*(?<flightNo>\d{3,5}).*?(?<depDate>\d{1,2}[A-Z]{3}).*?(?<depCity>[A-Z]{3})(?<arrCity>[A-Z]{3}).*?(?<depTime>\d{4})\s+(?<arrTime>\d{4})/i;

    lines.forEach(rawLine => {
        const line = rawLine.trim().toUpperCase();
        if (!line) return;
        const match = line.match(flightRegex);
        if (!match || !match.groups) return;
        const g = match.groups;
        const airlineCode = g.airline;
        const day = parseInt(g.depDate.slice(0, -3), 10);
        const mon = monthMap[g.depDate.slice(-3)] ?? 0;
        const depDateObj = new Date(currentYear, mon, day);
        const arrDateObj = new Date(depDateObj);
        if (parseInt(g.arrTime, 10) < parseInt(g.depTime, 10)) {
            arrDateObj.setDate(arrDateObj.getDate() + 1);
        }
        const fmtDate = (d) => `${String(d.getMonth() + 1).padStart(2, '0')}월 ${String(d.getDate()).padStart(2, '0')}일`;
        parsedFlights.push({
            airlineCode,
            airlineName: GDS_AIRLINE_CODE_MAP[airlineCode] || airlineCode,
            flightNum: `${airlineCode} ${g.flightNo}`,
            depDate: fmtDate(depDateObj),
            originCity: GDS_CITY_CODE_MAP[g.depCity] || g.depCity,
            depTime: `${g.depTime.slice(0, 2)}:${g.depTime.slice(2)}`,
            arrDate: fmtDate(arrDateObj),
            destCity: GDS_CITY_CODE_MAP[g.arrCity] || g.arrCity,
            arrTime: `${g.arrTime.slice(0, 2)}:${g.arrTime.slice(2)}`
        });
    });
    return parsedFlights;
}

function openGdsParserWindow() {
    let modal = document.getElementById('inPageGdsParserModal');
    if (modal) modal.remove();

    let defaultPnrText = '';
    if (activeGroupId) {
        const activeGroupEl = document.getElementById(`group-content-${activeGroupId}`);
        const firstPnr = activeGroupEl?.querySelector('.pnr-pane textarea')?.value?.trim();
        if (firstPnr) defaultPnrText = firstPnr;
    }

    modal = document.createElement('div');
    modal.id = 'inPageGdsParserModal';
    modal.setAttribute('data-local-transient', 'true');
    modal.className = 'fixed inset-0 bg-gray-900/60 flex items-center justify-center z-[1100] p-4';
    modal.innerHTML = `
        <div class="bg-white rounded-xl shadow-2xl w-full max-w-3xl p-6">
            <div class="flex items-center justify-between mb-3">
                <h3 class="text-lg font-bold text-gray-800">GDS 항공 스케줄 파싱</h3>
                <button type="button" id="gdsModalCloseIconBtn" class="text-gray-400 hover:text-gray-600 text-2xl leading-none">&times;</button>
            </div>
            <p class="text-xs text-gray-600 mb-3">GDS 항공 텍스트를 붙여넣고 <b>파싱하여 적용</b>(또는 <kbd class="px-1 py-0.5 bg-gray-100 border rounded">Ctrl+Enter</kbd>)을 누르면 현재 견적의 항공 스케줄에 즉시 추가됩니다.</p>
            <textarea id="inPageGdsInput" rows="9" class="w-full px-3 py-2 border border-gray-300 rounded-md font-mono text-xs focus:outline-none focus:border-indigo-500" placeholder="6  KE 467 U 13JUN 5 ICNCXR HK5 2000 2305 13JUN E KE/5IKQC5&#10;7  KE 468 Q 17JUN 2 CXRICN HK5 0020 0725 17JUN E KE/5IKQC5"></textarea>
            <div class="mt-4 flex items-center justify-between gap-2">
                <button type="button" id="gdsModalLoadFromPnrBtn" class="btn btn-sm btn-outline text-xs"><i class="fas fa-paste mr-1"></i>좌측 PNR 칸에서 가져오기</button>
                <div class="flex items-center gap-2">
                    <button type="button" id="gdsModalCancelBtn" class="btn btn-sm btn-secondary">취소</button>
                    <button type="button" id="gdsModalApplyBtn" class="btn btn-sm btn-primary"><i class="fas fa-check mr-1"></i>파싱하여 적용</button>
                </div>
            </div>
        </div>
    `;
    document.body.appendChild(modal);

    const textarea = modal.querySelector('#inPageGdsInput');
    if (defaultPnrText) textarea.value = defaultPnrText;
    requestAnimationFrame(() => {
        textarea.focus();
        if (defaultPnrText) textarea.select();
    });

    const closeModal = () => {
        document.removeEventListener('keydown', onKey);
        modal.remove();
    };
    const applyGds = () => {
        const raw = textarea.value.trim();
        if (!raw) {
            showToastMessage('GDS 텍스트를 입력해주세요.', true);
            textarea.focus();
            return;
        }
        const parsedFlights = parseGdsTextLines(raw);
        if (parsedFlights.length === 0) {
            showToastMessage('유효한 항공 정보를 파싱하지 못했습니다. GDS 텍스트 형식을 확인해주세요.', true);
            textarea.focus();
            return;
        }
        addFlightsFromParser(parsedFlights);
        closeModal();
    };
    const onKey = (e) => {
        if (e.key === 'Escape') closeModal();
        else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
            e.preventDefault();
            applyGds();
        }
    };
    document.addEventListener('keydown', onKey);
    modal.addEventListener('click', (e) => {
        if (e.target === modal) closeModal();
    });
    modal.querySelector('#gdsModalCloseIconBtn').addEventListener('click', closeModal);
    modal.querySelector('#gdsModalCancelBtn').addEventListener('click', closeModal);
    modal.querySelector('#gdsModalApplyBtn').addEventListener('click', applyGds);
    modal.querySelector('#gdsModalLoadFromPnrBtn').addEventListener('click', () => {
        const activeGroupEl = activeGroupId ? document.getElementById(`group-content-${activeGroupId}`) : null;
        const pnrTexts = activeGroupEl
            ? Array.from(activeGroupEl.querySelectorAll('.pnr-pane textarea')).map(el => el.value.trim()).filter(Boolean)
            : [];
        if (pnrTexts.length === 0) {
            showToastMessage('좌측 PNR 입력칸에 텍스트가 없습니다.', true);
            return;
        }
        textarea.value = pnrTexts.join('\n');
        textarea.focus();
        showToastMessage('좌측 PNR 텍스트를 불러왔습니다.');
    });
}

function syncGroupUIToData(groupId) {
    const quoteGroupsData = getCurrentQuoteGroups();
    if (!groupId || !quoteGroupsData[groupId]) return;
    const groupEl = document.getElementById(`group-content-${groupId}`);
    if (!groupEl) return;
    const groupData = quoteGroupsData[groupId];

    // 계산기 데이터 동기화
    groupEl.querySelectorAll('.calculator-instance').forEach(instance => {
        const calcId = instance.dataset.calculatorId;
        const calculatorData = groupData.calculators.find(c => c.id === calcId);
        if (!calculatorData) return;

        const splitContainer = instance.querySelector('.split-container');
        const pnrPane = splitContainer?.querySelector('.pnr-pane');
        const quotePane = splitContainer?.querySelector('.quote-pane');
        if (pnrPane && quotePane) {
            const pnrWidth = parseFloat(pnrPane.style.width) || pnrPane.offsetWidth;
            const quoteWidth = parseFloat(quotePane.style.width) || quotePane.offsetWidth;
            if (pnrWidth > 0 && quoteWidth > 0) {
                calculatorData.splitPane = { pnrWidth, quoteWidth };
            }
        }

        const pnrTextarea = instance.querySelector('.pnr-pane textarea');
        if (pnrTextarea) {
            calculatorData.pnr = pnrTextarea.value;
            const pnrPane = instance.querySelector('.pnr-pane');
            calculatorData.pnrCollapsed = pnrPane ? pnrPane.style.display === 'none' : false;
        }

        const table = instance.querySelector('.quote-table');
        if (table) {
            const tableClone = table.cloneNode(true);

            tableClone.querySelectorAll('[data-event-bound]').forEach(el => {
                el.removeAttribute('data-event-bound');
            });
             tableClone.querySelectorAll('[data-dblclick-bound]').forEach(el => {
                el.removeAttribute('data-dblclick-bound');
            });
            
            const originalInputs = table.querySelectorAll('input[type="text"]');
            const clonedInputs = tableClone.querySelectorAll('input[type="text"]');
            originalInputs.forEach((originalInput, index) => {
                if (clonedInputs[index]) {
                    clonedInputs[index].setAttribute('value', originalInput.value);
                    if (originalInput.dataset.formula) {
                        clonedInputs[index].setAttribute('data-formula', originalInput.dataset.formula);
                    } else {
                        clonedInputs[index].removeAttribute('data-formula');
                    }
                }
            });

            calculatorData.tableHTML = tableClone.innerHTML;
        }
    });
    
    // 항공 스케줄 데이터 동기화
    const flightScheduleContainer = groupEl.querySelector('.flight-schedule-container');
    if (flightScheduleContainer) {
        groupData.flightSchedule = [];
        flightScheduleContainer.querySelectorAll('.flight-schedule-subgroup').forEach(subgroupEl => {
            const newSubgroupData = {
                id: subgroupEl.id,
                title: subgroupEl.querySelector('input[placeholder="항공사"]').value,
                rows: []
            };
            subgroupEl.querySelectorAll('tbody tr').forEach(rowEl => {
                const rowData = {};
                rowEl.querySelectorAll('.flight-schedule-cell').forEach(cell => {
                    rowData[cell.dataset.field] = cell.textContent.trim();
                });
                newSubgroupData.rows.push(rowData);
            });
            groupData.flightSchedule.push(newSubgroupData);
        });
    }

    // 요금 안내 데이터 동기화
    const priceInfoContainer = groupEl.querySelector('.price-info-container');
    if (priceInfoContainer) {
        groupData.priceInfo = [];
        priceInfoContainer.querySelectorAll('.price-subgroup').forEach(subgroupEl => {
            const newSubgroupData = {
                id: subgroupEl.id,
                title: subgroupEl.querySelector('.price-subgroup-title').value,
                rows: []
            };
            subgroupEl.querySelectorAll('tbody tr').forEach(rowEl => {
                const rowData = {};
                rowEl.querySelectorAll('.price-table-cell').forEach(cell => {
                    rowData[cell.dataset.field] = cell.textContent.trim();
                });
                newSubgroupData.rows.push(rowData);
            });
            groupData.priceInfo.push(newSubgroupData);
        });
    }

    // 포함/불포함 데이터 동기화
    const inclusionTextEl = groupEl.querySelector('.inclusion-text');
    if (inclusionTextEl) groupData.inclusionText = inclusionTextEl.value;
    const exclusionTextEl = groupEl.querySelector('.exclusion-text');
    if (exclusionTextEl) groupData.exclusionText = exclusionTextEl.value;

    // 호텔 메이커 동기화
    hm_syncCurrentHotelData(groupId);
}

async function getSaveDataBlob() {
    if (activeGroupId) {
        syncGroupUIToData(activeGroupId);
    }
    syncActiveMemoTabContentFromTextarea();
    const currentSession = getCurrentSession();
    const memoTabsForSave = currentSession?.memoTabs ? JSON.parse(JSON.stringify(currentSession.memoTabs)) : [];
    const activeMemoTabIdForSave = currentSession?.activeMemoTabId || (memoTabsForSave[0]?.id || null);
    const memoTextForSave = (typeof currentSession?.memoText === 'string')
        ? currentSession.memoText
        : (document.getElementById('memoText')?.value || '');
    const allData = {
        quoteGroupsData,
        groupCounter,
        activeGroupId,
        memoText: memoTextForSave,
        memoTabs: memoTabsForSave,
        activeMemoTabId: activeMemoTabIdForSave,
        customerInfo: getCustomerData()
    };
    const doc = document.cloneNode(true);
    try {
        const styleResponse = await fetch('./style.css');
        const styleText = await styleResponse.text();
        const scriptResponse = await fetch('./script.js');
        const scriptText = await scriptResponse.text();
        const styleTag = document.createElement('style');
        styleTag.textContent = styleText;
        doc.head.querySelector('link[href^="style.css"]')?.replaceWith(styleTag);
        const scriptTag = document.createElement('script');
        scriptTag.textContent = scriptText;
        doc.body.querySelector('script[src^="script.js"]')?.replaceWith(scriptTag);
        const dataScriptTag = doc.getElementById('restored-data');
        if (dataScriptTag) { dataScriptTag.textContent = JSON.stringify(allData); }
        return new Blob([doc.documentElement.outerHTML], { type: 'text/html' });
    } catch (error) {
        console.error("CSS 또는 JS 파일을 포함하는 중 오류 발생:", error);
        showToastMessage("저장 준비 중 오류가 발생했습니다. 외부 파일을 읽을 수 없습니다.", true);
        return null;
    }
}
async function saveFile(isSaveAs = false, clickedButton = null) {
    const saveBtn = document.getElementById('saveBtn');
    const saveAsBtn = document.getElementById('saveAsBtn');
    const originalBtnHTML = clickedButton ? clickedButton.innerHTML : '';
    saveBtn.disabled = true;
    saveAsBtn.disabled = true;
    if (clickedButton) { clickedButton.innerHTML = `<i class="fas fa-spinner fa-spin mr-2"></i>저장 중...`; }
    try {
        const blob = await getSaveDataBlob();
        if (!blob) throw new Error("Blob 생성 실패");
        
        // 현재 세션의 파일 핸들 사용
        const currentSession = getCurrentSession();
        const sessionFileHandle = currentSession ? currentSession.fileHandle : currentFileHandle;
        
        if (isSaveAs || !sessionFileHandle) {
            // 현재 파일명 가져오기
            let suggestedFileName;
            if (sessionFileHandle && sessionFileHandle.name) {
                // 기존 파일이 있으면 그 이름 사용
                suggestedFileName = sessionFileHandle.name;
            } else if (currentSession && currentSession.displayName && currentSession.displayName !== '새 견적서') {
                // 세션에 표시명이 있으면 사용
                suggestedFileName = currentSession.displayName.endsWith('.html') ? 
                    currentSession.displayName : `${currentSession.displayName}.html`;
            } else {
                // 기본값
                suggestedFileName = `견적서_${new Date().toISOString().slice(0, 10).replace(/-/g, '')}.html`;
            }
            
            let newHandle = null;
            if (typeof window.showSaveFilePicker === 'function') {
                try {
                    newHandle = await window.showSaveFilePicker({
                        suggestedName: suggestedFileName,
                        types: [{ description: 'HTML 파일', accept: { 'text/html': ['.html'] } }]
                    });
                } catch (pickerErr) {
                    if (pickerErr.name === 'AbortError') throw pickerErr;
                    console.warn('showSaveFilePicker 실패, 다운로드 저장으로 전환:', pickerErr);
                }
            }
            if (newHandle) {
                const writableStream = await newHandle.createWritable();
                await writableStream.write(blob);
                await writableStream.close();
                
                // 세션과 전역 핸들 모두 업데이트
                if (currentSession) {
                    currentSession.fileHandle = newHandle;
                    currentSession.displayName = newHandle.name;
                    updateFileTabUI(currentSession.fileId);
                }
                currentFileHandle = newHandle;
                document.title = newHandle.name;
                showToastMessage('파일이 성공적으로 저장되었습니다.');
                await saveFileHandle(newHandle.name, newHandle);
                if (currentSession) currentSession.markClean();
            } else {
                downloadQuoteBlob(blob, suggestedFileName);
                showToastMessage('파일이 다운로드로 저장되었습니다.');
                if (currentSession) currentSession.markClean();
            }
        } else {
            const writableStream = await sessionFileHandle.createWritable();
            await writableStream.write(blob);
            await writableStream.close();
            showToastMessage('변경사항이 성공적으로 저장되었습니다.');
            await saveFileHandle(sessionFileHandle.name, sessionFileHandle);
            if (currentSession) currentSession.markClean();
        }
    } catch (err) {
        if (err.name !== 'AbortError') { console.error('파일 저장 실패:', err); showToastMessage('파일 저장에 실패했습니다.', true); }
    } finally {
        saveBtn.disabled = false;
        saveAsBtn.disabled = false;
        if (clickedButton) { clickedButton.innerHTML = originalBtnHTML; }
    }
}

function downloadQuoteBlob(blob, fileName) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

let boundLoadFileInput = null;

function ensureLoadFileInput() {
    let input = document.getElementById('loadFile');
    if (!input) {
        input = document.createElement('input');
        input.type = 'file';
        input.id = 'loadFile';
        input.accept = '.html,.htm,text/html';
        input.className = 'hidden';
        input.style.display = 'none';
        document.body.appendChild(input);
    }
    // document.cloneNode(true) 저장본에서 리스너 누락을 막기 위해 DOM 속성 대신 참조로 바인딩 추적
    if (boundLoadFileInput !== input) {
        boundLoadFileInput = input;
        input.addEventListener('change', async (event) => {
            const file = event.target.files && event.target.files[0];
            event.target.value = '';
            if (file) {
                await loadFileInNewTab(file);
            }
        });
    }
    return input;
}

async function loadFile() {
    if (typeof window.showOpenFilePicker === 'function') {
        try {
            const [fileHandle] = await window.showOpenFilePicker({
                types: [{ description: 'HTML 파일', accept: { 'text/html': ['.html', '.htm'] } }]
            });
            await loadFileInNewTab(fileHandle);
            return;
        } catch (err) {
            if (err.name === 'AbortError') return;
            console.warn('showOpenFilePicker 실패, 기본 파일 선택으로 전환:', err);
        }
    }
    const input = ensureLoadFileInput();
    input.value = '';
    input.click();
}

async function readQuoteFile(fileOrHandle) {
    const isHandle = Boolean(fileOrHandle && typeof fileOrHandle.getFile === 'function');
    const file = isHandle ? await fileOrHandle.getFile() : fileOrHandle;
    if (!file) return null;
    const contents = await file.text();
    const parser = new DOMParser();
    const doc = parser.parseFromString(contents, 'text/html');
    const restoredDataScript = doc.getElementById('restored-data');
    if (!restoredDataScript || !restoredDataScript.textContent || !restoredDataScript.textContent.trim()) {
        return { isHandle, file, restoredData: null };
    }
    return {
        isHandle,
        file,
        restoredData: JSON.parse(restoredDataScript.textContent)
    };
}

async function loadFileInCurrentTab(fileOrHandle) {
    try {
        const parsed = await readQuoteFile(fileOrHandle);
        if (!parsed) return;
        const { isHandle, file, restoredData } = parsed;
        
        if (restoredData) {
            // 현재 세션 업데이트
            const currentSession = getCurrentSession();
            if (currentSession) {
                // 파일명에서 확장자 제거하여 탭 이름 업데이트
                const fileName = file.name.replace(/\.[^/.]+$/, "");
                currentSession.displayName = fileName;
                currentSession.fileHandle = isHandle ? fileOrHandle : null;
                
                // 파일 탭 UI 업데이트
                const currentTab = document.querySelector(`[data-file-id="${currentFileId}"]`);
                if (currentTab) {
                    const nameSpan = currentTab.querySelector('span');
                    if (nameSpan) {
                        nameSpan.textContent = fileName;
                    }
                }
                
                // 파일 데이터 복원
                currentSession.quoteGroupsData = restoredData.quoteGroupsData || {};
                currentSession.groupCounter = restoredData.groupCounter || 0;
                currentSession.activeGroupId = restoredData.activeGroupId;
                currentSession.memoText = restoredData.memoText || '';
                currentSession.memoTabs = Array.isArray(restoredData.memoTabs) ? JSON.parse(JSON.stringify(restoredData.memoTabs)) : [];
                currentSession.activeMemoTabId = restoredData.activeMemoTabId || null;
                currentSession.customerInfo = restoredData.customerInfo || [];
                ensureMemoTabsForSession(currentSession, currentSession.memoText || '');
                
                // 전역 변수도 업데이트 (호환성을 위해)
                quoteGroupsData = currentSession.quoteGroupsData;
                groupCounter = currentSession.groupCounter;
                activeGroupId = currentSession.activeGroupId;
                
                // UI 상태 복원
                currentSession.restoreUIState();
                
                showToastMessage(`'${fileName}' 파일을 현재 탭에 로드했습니다.`);
                
                if (isHandle) {
                    await saveFileHandle(file.name, fileOrHandle);
                }
            }
        } else {
            showToastMessage('유효한 데이터가 포함된 견적서 파일이 아닙니다.', true);
        }
    } catch (err) {
        console.error('파일 로딩 실패:', err);
        showToastMessage('파일을 열지 못했습니다.', true);
    }
}

async function loadFileInNewTab(fileOrHandle) {
    try {
        const parsed = await readQuoteFile(fileOrHandle);
        if (!parsed) return;
        const { isHandle, file, restoredData } = parsed;
        
        if (restoredData) {
            // 파일명에서 확장자 제거
            const fileName = file.name.replace(/\.[^/.]+$/, "");
            
            // 새 파일탭 생성
            const newFileId = createNewFileTab(fileName);
            
            // 파일 핸들 연결
            const session = filesManager.get(newFileId);
            if (session) {
                session.fileHandle = isHandle ? fileOrHandle : null;
                session.quoteGroupsData = restoredData.quoteGroupsData || {};
                session.groupCounter = restoredData.groupCounter || 0;
                session.activeGroupId = restoredData.activeGroupId;
                session.memoText = restoredData.memoText || '';
                session.memoTabs = Array.isArray(restoredData.memoTabs) ? JSON.parse(JSON.stringify(restoredData.memoTabs)) : [];
                session.activeMemoTabId = restoredData.activeMemoTabId || null;
                session.customerInfo = restoredData.customerInfo || [];
                ensureMemoTabsForSession(session, session.memoText || '');
                
                // 전역 변수도 업데이트 (호환성을 위해)
                quoteGroupsData = session.quoteGroupsData;
                groupCounter = session.groupCounter;
                activeGroupId = session.activeGroupId;
            }
            
            // 전체 UI 상태 복원 (견적 그룹과 오른쪽 패널 포함)
            restoreState(restoredData);
            if (session) {
                session.activeGroupId = activeGroupId;
                session.groupCounter = groupCounter;
            }
            
            showToastMessage(`'${fileName}' 파일을 새 탭에 로드했습니다.`);
            
            if (isHandle) {
                await saveFileHandle(file.name, fileOrHandle);
            }
        } else {
            showToastMessage('유효한 데이터가 포함된 견적서 파일이 아닙니다.', true);
        }
    } catch (err) {
        console.error('파일 로딩 실패:', err);
        showToastMessage('파일을 열지 못했습니다.', true);
    }
}

async function loadDataIntoWindow(fileHandle, openInNewWindow) {
    try {
        if ((await fileHandle.queryPermission({ mode: 'read' })) !== 'granted') {
            if ((await fileHandle.requestPermission({ mode: 'read' })) !== 'granted') {
                showToastMessage('파일 읽기 권한이 필요합니다.', true);
                return;
            }
        }
        const file = await fileHandle.getFile();
        const contents = await file.text();
        const parser = new DOMParser();
        const doc = parser.parseFromString(contents, 'text/html');
        const restoredDataScript = doc.getElementById('restored-data');
        if (restoredDataScript && restoredDataScript.textContent) {
            const restoredDataJSON = restoredDataScript.textContent;
            if (openInNewWindow) {
                const uniqueKey = `PWA_LOAD_DATA_${Date.now()}`;
                sessionStorage.setItem(uniqueKey, restoredDataJSON);
                const relativeUrl = `?loadDataKey=${uniqueKey}`;
                const newWindow = window.open(relativeUrl, '_blank');
                if (!newWindow) {
                    showToastMessage('팝업이 차단되어 새 창을 열 수 없습니다. 팝업 차단을 해제해주세요.', true);
                    sessionStorage.removeItem(uniqueKey);
                }
            } else {
                try {
                    const restoredData = JSON.parse(restoredDataJSON);
                    restoreState(restoredData);
                    currentFileHandle = fileHandle;
                    document.title = fileHandle.name;
                    showToastMessage(`'${fileHandle.name}' 파일을 현재 창에 로드했습니다.`);
                } catch (e) {
                    console.error("데이터 파싱 또는 상태 복원 실패:", e);
                    showToastMessage("파일 데이터를 처리하는 중 오류가 발생했습니다.", true);
                }
            }
        } else {
            showToastMessage('유효한 데이터가 포함된 견적서 파일이 아닙니다.', true);
        }
        await saveFileHandle(fileHandle.name, fileHandle);
    } catch (err) {
        if (err.name !== 'AbortError') {
            console.error('파일 로딩 실패:', err);
            showToastMessage('파일을 열지 못했습니다.', true);
        }
    }
}

let recentFilesModal, recentFileSearchInput, recentFileListUl, loadingRecentFileListMsg, cancelRecentFilesModalButton, closeRecentFilesModalButton;

async function openRecentFilesModal() {
    if (!recentFilesModal || !recentFileListUl || !loadingRecentFileListMsg || !recentFileSearchInput) {
        showToastMessage("최근 파일 불러오기 UI가 준비되지 않았습니다.", true); return;
    }
    loadingRecentFileListMsg.style.display = 'block';
    recentFileListUl.innerHTML = '';
    recentFileSearchInput.value = '';
    recentFilesModal.classList.remove('hidden');

    const allHandles = await getAllFileHandles();
    loadingRecentFileListMsg.style.display = 'none';
    renderRecentFileList(allHandles, '');
    recentFileSearchInput.oninput = () => {
        renderRecentFileList(allHandles, recentFileSearchInput.value);
    };
}
function renderRecentFileList(fullList, searchTerm) {
    if (!recentFileListUl) return;
    const lowerCaseSearchTerm = searchTerm.toLowerCase();
    recentFileListUl.innerHTML = '';
    const filteredList = fullList.filter(item => item.name.toLowerCase().includes(lowerCaseSearchTerm));
    if (filteredList.length > 0) {
        filteredList.forEach(item => {
            const listItem = document.createElement('li');
            listItem.className = 'flex justify-between items-center p-3 hover:bg-gray-100 cursor-pointer';
            
            const titleSpan = document.createElement('span');
            titleSpan.textContent = item.name;
            titleSpan.className = 'text-sm font-medium text-gray-900 flex-grow';
            titleSpan.title = `"${item.name}" 파일 바로 불러오기 (클릭)`;
            titleSpan.addEventListener('click', async () => {
                try {
                    const handle = await getFileHandle(item.name);
                    if (handle) {
                        // 무조건 새 탭에서 열기
                        await loadFileInNewTab(handle);
                        recentFilesModal.classList.add('hidden');
                    } else { showToastMessage(`'${item.name}' 파일 핸들을 찾을 수 없습니다. 다시 선택해주세요.`, true); }
                } catch (e) { showToastMessage(`파일 로드 중 오류 발생: ${e.message}`, true); }
            });
            
            const deleteButton = document.createElement('button');
            deleteButton.innerHTML = `<svg class="w-5 h-5 text-gray-400 hover:text-red-600" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path></svg>`;
            deleteButton.className = 'p-1 rounded-full hover:bg-red-100 ml-2';
            deleteButton.title = `"${item.name}" 최근 파일 목록에서 삭제`;
            deleteButton.addEventListener('click', async (e) => {
                e.stopPropagation();
                if (confirm(`'${item.name}'을(를) 최근 파일 목록에서 삭제하시겠습니까?`)) {
                    await deleteFileHandle(item.name);
                    const allHandles = await getAllFileHandles();
                    renderRecentFileList(allHandles, recentFileSearchInput.value);
                    showToastMessage(`'${item.name}'이(가) 최근 파일 목록에서 삭제되었습니다.`);
                }
            });
            listItem.appendChild(titleSpan);
            listItem.appendChild(deleteButton);
            recentFileListUl.appendChild(listItem);
        });
    } else {
        recentFileListUl.innerHTML = `<li class="p-3 text-sm text-gray-500 text-center">최근 파일이 없거나, 검색 결과가 없습니다.</li>`;
    }
}
function renderFilteredList(options) {
    const { fullList, searchTerm, listElementId, clickHandler, itemTitleField = 'name' } = options;
    const listEl = document.getElementById(listElementId);
    if (!listEl) return;
    listEl.innerHTML = '';
    const lowerCaseSearchTerm = searchTerm.toLowerCase();
    const filteredList = fullList.filter(item => item[itemTitleField].toLowerCase().includes(lowerCaseSearchTerm));
    if (filteredList.length > 0) {
        filteredList.forEach(item => {
            const li = document.createElement('li');
            li.className = 'p-3 hover:bg-gray-100 cursor-pointer text-sm';
            li.textContent = item[itemTitleField];
            li.addEventListener('click', () => clickHandler(item));
            listEl.appendChild(li);
        });
    } else {
        listEl.innerHTML = '<li class="p-3 text-gray-500 text-sm text-center">검색 결과가 없습니다.</li>';
    }
}

async function loadAllInclusionDataSets() {
    const dataSets = [];
    try {
        const q = db.collection("inclusionsExclusions").orderBy("timestamp", "desc");
        const querySnapshot = await q.get();
        querySnapshot.forEach((doc) => { dataSets.push({ id: doc.id, ...doc.data() }); });
        return dataSets;
    } catch (error) { console.error("목록 불러오기 오류:", error); showToastMessage("목록을 불러오는 중 오류가 발생했습니다.", true); return []; }
}
async function openLoadInclusionsModal() {
    if (!activeGroupId) { showToastMessage("견적 그룹을 먼저 선택해주세요.", true); return; }
    const modal = document.getElementById('loadInclusionsModal');
    const listEl = document.getElementById('inclusionsList');
    const loadingMsg = document.getElementById('loadingInclusionsMsg');
    const searchInput = document.getElementById('inclusionsSearchInput');
    searchInput.value = '';
    modal.classList.remove('hidden');
    listEl.innerHTML = '';
    loadingMsg.style.display = 'block';
    const allSets = await loadAllInclusionDataSets();
    loadingMsg.style.display = 'none';
    const clickHandler = (item) => {
        applyInclusionData(item);
        modal.classList.add('hidden');
    };
    renderFilteredList({ fullList: allSets, searchTerm: '', listElementId: 'inclusionsList', clickHandler, itemTitleField: 'name' });
    searchInput.oninput = () => {
        renderFilteredList({ fullList: allSets, searchTerm: searchInput.value, listElementId: 'inclusionsList', clickHandler, itemTitleField: 'name' });
    };
}
function applyInclusionData(item) {
    if (!activeGroupId) return;
    const groupData = quoteGroupsData[activeGroupId];
    const groupEl = document.getElementById(`group-content-${activeGroupId}`);
    if (!groupData || !groupEl) return;
    groupData.inclusionText = item.inclusions || '';
    groupData.exclusionText = item.exclusions || '';
    groupData.inclusionExclusionDocId = item.id;
    groupData.inclusionExclusionDocName = item.name;
    groupEl.querySelector('.inclusion-text').value = groupData.inclusionText;
    groupEl.querySelector('.exclusion-text').value = groupData.exclusionText;
    groupEl.querySelector('.inclusion-exclusion-doc-name-display').textContent = `(${item.name})`;
    showToastMessage(`'${item.name}' 내역을 적용했습니다.`);
}
async function loadAllSnippets() {
    const dataSets = [];
    try {
        const q = db.collection("textSnippets").orderBy("timestamp", "desc");
        const querySnapshot = await q.get();
        querySnapshot.forEach((doc) => { dataSets.push({ id: doc.id, ...doc.data() }); });
        return dataSets;
    } catch (error) { console.error("자주 쓰는 문자 목록 불러오기 오류:", error); showToastMessage("자주 쓰는 문자 목록을 불러오는 중 오류가 발생했습니다.", true); return []; }
}
function applyMemoData(snippet, options = {}) {
    const { openInNewTab = true } = options;
    if (openInNewTab) {
        addMemoTab({
            title: snippet.name || '',
            content: snippet.content || ''
        });
        showToastMessage(`'${snippet.name}' 메모가 새 탭으로 열렸습니다.`);
        return;
    }

    const memoTextarea = document.getElementById('memoText');
    if (!memoTextarea) return;
    memoTextarea.value = snippet.content || '';
    syncActiveMemoTabContentFromTextarea();
    renderMemoTabs();
    updateCurrentSession();
    showToastMessage(`'${snippet.name}' 내용을 메모에 적용했습니다.`);
}
async function openLoadMemoModal() {
    const modal = document.getElementById('loadMemoModal');
    const listEl = document.getElementById('memoList');
    const loadingMsg = document.getElementById('loadingMemoMsg');
    const searchInput = document.getElementById('memoSearchInput');
    searchInput.value = '';
    modal.classList.remove('hidden');
    listEl.innerHTML = '';
    loadingMsg.style.display = 'block';
    const allSnippets = await loadAllSnippets();
    loadingMsg.style.display = 'none';
    const clickHandler = (item) => {
        applyMemoData(item, { openInNewTab: true });
    };
    renderFilteredList({ fullList: allSnippets, searchTerm: '', listElementId: 'memoList', clickHandler, itemTitleField: 'name' });
    searchInput.oninput = () => {
        renderFilteredList({ fullList: allSnippets, searchTerm: searchInput.value, listElementId: 'memoList', clickHandler, itemTitleField: 'name' });
    };
}

function addNewGroup() {
    groupCounter++;
    const groupId = groupCounter;
    const groupName = `견적 ${groupId}`;
    getCurrentQuoteGroups()[groupId] = {
        id: groupId,
        name: groupName,
        calculators: [{ id: `calc_${Date.now()}`, pnr: '', tableHTML: null }],
        flightSchedule: [], 
        priceInfo: [],
        inclusionExclusionDocId: null,
        inclusionExclusionDocName: '새로운 포함/불포함 내역',
        hotelMakerData: {
            allHotelData: [{ nameKo: `새 호텔 1`, nameEn: "", website: "", image: "", description: "" }],
            currentHotelIndex: 0,
            currentHotelDocumentId: null,
            currentHotelDocumentName: "새 호텔 정보 모음"
        },
        itineraryData: {
            title: "",
            editingTitle: false,
            days: [
                { date: dateToYyyyMmDd(new Date()), activities: [], isCollapsed: false, editingDate: false }
            ]
        }
    };
    createGroupUI(groupId);
    switchTab(groupId);
    
    // 새 견적 추가 후 분할 패널 너비를 최소 너비로 재설정
    setTimeout(resetSplitPaneWidths, 50);
    
    showToastMessage(`새 견적 그룹 ${groupName}이(가) 추가되었습니다.`);
}
function deleteGroup(groupId) {
    if (Object.keys(quoteGroupsData).length <= 1) { showToastMessage('마지막 견적 그룹은 삭제할 수 없습니다.', true); return; }
    if (confirm(`견적 ${groupId}을(를) 삭제하시겠습니까?`)) {
        document.querySelector(`.quote-tab[data-group-id="${groupId}"]`)?.remove();
        document.getElementById(`group-content-${groupId}`)?.remove();
        delete quoteGroupsData[groupId];
        if (activeGroupId == groupId) {
            const lastTab = document.querySelector('.quote-tab:last-child');
            if (lastTab) { switchTab(lastTab.dataset.groupId); } else { activeGroupId = null; }
        }
        showToastMessage(`견적 그룹 ${groupId}이(가) 삭제되었습니다.`);
    }
}
function deleteActiveGroup() { if (activeGroupId) { deleteGroup(activeGroupId); } }
function copyActiveGroup() {
    if (!activeGroupId) return;
    syncGroupUIToData(activeGroupId);
    const newGroupData = JSON.parse(JSON.stringify(quoteGroupsData[activeGroupId]));
    groupCounter++;
    newGroupData.id = groupCounter;
    newGroupData.name = `${newGroupData.name} (복사본)`;
    newGroupData.calculators.forEach(calc => { calc.id = `calc_${Date.now()}_${Math.random()}`; });
    quoteGroupsData[groupCounter] = newGroupData;
    createGroupUI(groupCounter);
    switchTab(groupCounter);
    showToastMessage(`견적 그룹 ${activeGroupId}이(가) 복사되어 새 그룹 ${groupCounter}이(가) 생성되었습니다.`);
}
function switchTab(newGroupId) {
    if (activeGroupId && activeGroupId !== newGroupId) {
        syncGroupUIToData(activeGroupId);
    }
    activeGroupId = String(newGroupId);
    document.querySelectorAll('.quote-tab').forEach(tab => {
        tab.classList.toggle('active', tab.dataset.groupId == newGroupId);
    });
    const contentsContainer = document.getElementById('quoteGroupContentsContainer');
    contentsContainer.innerHTML = '';
    const groupEl = document.createElement('div');
    groupEl.className = 'calculation-group-content active';
    groupEl.id = `group-content-${newGroupId}`;
    contentsContainer.appendChild(groupEl);
    initializeGroup(groupEl, newGroupId);
    
    // 탭 전환 후 분할 패널 너비를 최소 너비로 재설정
    setTimeout(resetSplitPaneWidths, 50);
}

function createGroupUI(groupId) {
    const tabsContainer = document.getElementById('quoteGroupTabs');
    
    // 기존 탭이 있는지 확인
    const existingTab = tabsContainer.querySelector(`[data-group-id="${groupId}"]`);
    if (existingTab) {
        return; // 이미 존재하면 생성하지 않음
    }
    
    const tabEl = document.createElement('div');
    tabEl.className = 'quote-tab';
    tabEl.dataset.groupId = groupId;
    const groupName = quoteGroupsData[groupId]?.name || `견적 ${groupId}`;
    tabEl.innerHTML = `<span title="더블클릭하여 수정 가능">${escapeHtml(groupName)}</span><button type="button" class="close-tab-btn" title="탭 닫기">×</button>`;
    tabsContainer.appendChild(tabEl);
    tabEl.addEventListener('click', e => { if (e.target.tagName !== 'BUTTON') switchTab(groupId); });
    tabEl.querySelector('.close-tab-btn').addEventListener('click', () => deleteGroup(groupId));
}

function renderCalculators(groupId) {
    const groupData = quoteGroupsData[groupId];
    const groupEl = document.getElementById(`group-content-${groupId}`);
    if (!groupData || !groupEl) return;
    
    const calculatorsWrapper = groupEl.querySelector(`#calculators-wrapper-${groupId}`);
    calculatorsWrapper.innerHTML = ''; 

    if (groupData.calculators && groupData.calculators.length > 0) {
        groupData.calculators.forEach(calcData => {
            createCalculatorInstance(calculatorsWrapper, groupId, calcData);
        });
    }
}

function initializeGroup(groupEl, groupId) {
    groupEl.innerHTML = `<div class="flex flex-col xl:flex-row gap-6"> 
        <div class="xl:w-1/2 flex flex-col"> 
            <div id="calculators-wrapper-${groupId}" class="space-y-4"></div> 
            <div class="mt-4 flex gap-2">
                <button type="button" class="btn btn-outline add-calculator-btn w-1/2"><i class="fas fa-plus mr-2"></i>견적 계산 추가</button>
                <button type="button" class="btn btn-outline copy-last-calculator-btn w-1/2"><i class="fas fa-copy mr-2"></i>견적 복사</button>
            </div> 
        </div> 
        <div class="xl:w-1/2 space-y-6 right-panel-container"> 
            <section class="p-4 sm:p-6 border rounded-lg bg-gray-50/50 accordion-section">
                <div class="flex justify-between items-center mb-4">
                    <div class="flex items-center gap-2">
                        <button type="button" class="accordion-toggle-btn" title="접기/펼치기" style="background:none;border:none;cursor:pointer;padding:2px 4px;font-size:12px;color:#6b7280;line-height:1;">▼</button>
                        <h2 class="text-base font-semibold">요금 안내</h2>
                    </div>
                    <div class="flex items-center space-x-2">
                        <button type="button" class="btn btn-sm btn-outline copy-price-info-btn" title="HTML 복사"><i class="fas fa-clipboard"></i> 코드 복사</button>
                        <button type="button" class="btn btn-sm btn-green add-price-subgroup-btn"><i class="fas fa-plus"></i> 추가</button>
                    </div>
                </div>
                <div class="accordion-body">
                    <div class="space-y-4 price-info-container"></div>
                </div>
            </section> 
            <section class="p-4 sm:p-6 border rounded-lg bg-gray-50/50 accordion-section">
                <div class="flex justify-between items-center mb-4">
                    <div class="flex items-center gap-2">
                        <button type="button" class="accordion-toggle-btn" title="접기/펼치기" style="background:none;border:none;cursor:pointer;padding:2px 4px;font-size:12px;color:#6b7280;line-height:1;">▼</button>
                        <h2 class="text-base font-semibold">항공 스케줄</h2>
                    </div>
                    <div class="flex items-center space-x-2">
                        <button type="button" class="btn btn-sm btn-outline copy-flight-schedule-btn" title="HTML 복사"><i class="fas fa-clipboard"></i> 코드 복사</button>
                        <button type="button" class="btn btn-sm btn-green parse-gds-btn">GDS 파싱</button>
                        <button type="button" class="btn btn-sm btn-outline add-flight-subgroup-btn"><i class="fas fa-plus"></i> 추가</button>
                    </div>
                </div>
                <div class="accordion-body">
                    <div class="space-y-4 flight-schedule-container"></div>
                </div>
            </section> 
            <section class="p-4 sm:p-6 border rounded-lg bg-gray-50/50 accordion-section">
                <div class="flex justify-between items-center mb-4">
                    <div class="flex items-center gap-2">
                        <button type="button" class="accordion-toggle-btn" title="접기/펼치기" style="background:none;border:none;cursor:pointer;padding:2px 4px;font-size:12px;color:#6b7280;line-height:1;">▼</button>
                        <div class="flex items-center"><h2 class="text-base font-semibold">포함/불포함</h2><span class="text-sm text-gray-500 ml-2 inclusion-exclusion-doc-name-display"></span></div>
                    </div>
                    <button type="button" class="btn btn-sm btn-green load-inclusion-exclusion-db-btn"><i class="fas fa-database mr-1"></i> DB 불러오기</button>
                </div>
                <div class="accordion-body">
                    <div class="flex flex-col sm:flex-row gap-4">
                        <div class="w-full sm:w-1/2"><div class="flex items-center mb-1"><h3 class="font-medium">포함</h3><button type="button" class="ml-2 copy-inclusion-btn inline-copy-btn" title="포함 내역 복사"><i class="far fa-copy"></i></button></div><textarea class="w-full flex-grow px-3 py-2 border rounded-md shadow-sm inclusion-text" rows="5" title="클릭하여 수정 가능"></textarea></div>
                        <div class="w-full sm:w-1/2"><div class="flex items-center mb-1"><h3 class="font-medium">불포함</h3><button type="button" class="ml-2 copy-exclusion-btn inline-copy-btn" title="불포함 내역 복사"><i class="far fa-copy"></i></button></div><textarea class="w-full flex-grow px-3 py-2 border rounded-md shadow-sm exclusion-text" rows="5" title="클릭하여 수정 가능"></textarea></div>
                    </div>
                </div>
            </section> 
            <section class="p-4 sm:p-6 border rounded-lg bg-gray-50/50 accordion-section">
                <div id="itinerary-planner-container-${groupId}"></div>
            </section> 
            <section class="p-4 sm:p-6 border rounded-lg bg-gray-50/50 accordion-section">
                <div id="hotel-maker-container-${groupId}"></div>
            </section> 
        </div> 
    </div>`;

    const groupData = quoteGroupsData[groupId];
    if (!groupData) return;

    renderCalculators(groupId);

    const calculatorsWrapper = groupEl.querySelector(`#calculators-wrapper-${groupId}`);
    if (calculatorsWrapper) {
        new Sortable(calculatorsWrapper, {
            handle: '.calculator-handle',
            animation: 150,
            ghostClass: 'sortable-ghost',
            onEnd: function (evt) {
                const { oldIndex, newIndex } = evt;
                if (oldIndex === newIndex) return;
                syncGroupUIToData(groupId);
                const calculators = groupData.calculators;
                const [movedItem] = calculators.splice(oldIndex, 1);
                calculators.splice(newIndex, 0, movedItem);
                renderCalculators(groupId);
            }
        });
    }

    const flightContainer = groupEl.querySelector('.flight-schedule-container');
    if (groupData.flightSchedule) { groupData.flightSchedule.forEach(subgroup => createFlightSubgroup(flightContainer, subgroup, groupId)); }
    const priceContainer = groupEl.querySelector('.price-info-container');
    if (groupData.priceInfo) { groupData.priceInfo.forEach(subgroup => createPriceSubgroup(priceContainer, subgroup, groupId)); }
    const inclusionTextEl = groupEl.querySelector('.inclusion-text');
    const exclusionTextEl = groupEl.querySelector('.exclusion-text');
    if (inclusionTextEl) inclusionTextEl.value = groupData.inclusionText || '';
    if (exclusionTextEl) exclusionTextEl.value = groupData.exclusionText || '';
    groupEl.querySelector('.inclusion-exclusion-doc-name-display').textContent = `(${groupData.inclusionExclusionDocName || '새 내역'})`;

    const hotelMakerContainer = groupEl.querySelector(`#hotel-maker-container-${groupId}`);
    if (hotelMakerContainer) {
        initializeHotelMakerForGroup(hotelMakerContainer, groupId);
    }
    const itineraryContainer = groupEl.querySelector(`#itinerary-planner-container-${groupId}`);
    if (itineraryContainer) {
        initializeItineraryPlannerForGroup(itineraryContainer, groupId);
    }
}

function buildCalculatorDOM(calcContainer, calcData = null) {
    const content = document.createElement('div');
    content.innerHTML = `<div class="split-container"><div class="pnr-pane"><div class="label-text font-semibold mb-2" style="display:flex;align-items:center;gap:6px;"><span class="pnr-title-span" title="더블클릭하여 수정 가능">PNR 정보</span></div><textarea class="w-full flex-grow px-3 py-2 border rounded-md shadow-sm" placeholder="PNR 정보를 여기에 붙여넣으세요."></textarea></div><div class="resizer-handle"></div><div class="quote-pane"><div style="display:flex;justify-content:flex-end;margin-bottom:2px;"><button type="button" class="pnr-toggle-btn" title="PNR 접기/펼치기" style="background:#f1f5f9;border:1px solid #d1d5db;border-radius:4px;cursor:pointer;padding:1px 5px;font-size:10px;color:#6b7280;line-height:1.2;">\u25c0</button></div><div class="table-container"><table class="quote-table"><thead><tr class="header-row"><th><button type="button" class="btn btn-sm btn-primary add-person-type-btn"><i class="fas fa-plus"></i></button></th></tr><tr class="count-row"><th></th></tr></thead><tbody></tbody><tfoot></tfoot></table></div></div></div>`;
    const calculatorElement = content.firstElementChild;
    calcContainer.appendChild(calculatorElement);

    // 초기 너비 설정 - PNR 영역을 더 넓게
    const pnrPane = calculatorElement.querySelector('.pnr-pane');
    const quotePane = calculatorElement.querySelector('.quote-pane');
    
    // 컨테이너가 DOM에 추가된 후 초기 크기 설정
    setTimeout(() => {
        const container = calculatorElement.querySelector('.split-container');
        if (container) {
            const containerWidth = container.offsetWidth;
            const resizerWidth = 5; // resizer-handle width
            const idealQuoteWidth = 300; // 견적 테이블 이상적인 크기
            const idealPnrWidth = containerWidth - idealQuoteWidth - resizerWidth;
            
            if (idealPnrWidth > 150) { // 최소 PNR 너비 확인
                pnrPane.style.width = idealPnrWidth + 'px';
                quotePane.style.width = idealQuoteWidth + 'px';
            }
        }
    }, 0);

    const tbody = calculatorElement.querySelector('tbody');
    ROW_DEFINITIONS.forEach(def => {
        const row = tbody.insertRow();
        row.dataset.rowId = def.id;
        const labelCell = row.insertCell(0);
        if (def.type === 'button') {
            labelCell.innerHTML = `<button type="button" class="btn btn-sm btn-secondary add-dynamic-row-btn">${def.label}</button>`;
        } else { 
            labelCell.innerHTML = `<span class="cost-row-label-span" title="더블클릭하여 수정 가능">${def.label}</span>`; 
        }
    });
}

function createCalculatorInstance(wrapper, groupId, calcData) {
    const instanceContainer = document.createElement('div');
    instanceContainer.className = 'calculator-instance border p-4 rounded-lg relative bg-white shadow mb-4';
    instanceContainer.dataset.calculatorId = calcData.id;

    const headerDiv = document.createElement('div');
    headerDiv.className = 'calculator-header flex justify-between items-center pb-2 mb-2 border-b';
    headerDiv.innerHTML = `
        <div class="calculator-handle cursor-grab text-gray-500 p-1" title="순서 변경">
            <i class="fas fa-grip-vertical"></i>
        </div>
        <button type="button" class="delete-calculator-btn text-gray-400 hover:text-red-600 z-10 p-1" title="이 계산기 삭제">
            <i class="fas fa-times-circle"></i>
        </button>
    `;
    
    instanceContainer.appendChild(headerDiv);
    wrapper.appendChild(instanceContainer);
    buildCalculatorDOM(instanceContainer, calcData);

    if (calcData && calcData.tableHTML) {
        restoreCalculatorState(instanceContainer, calcData);
    } else {
        addPersonTypeColumn(instanceContainer, '성인', 1);
    }
    
    if (calcData && calcData.splitPane) {
        setTimeout(() => applySavedSplitPaneWidths(instanceContainer, calcData.splitPane), 0);
    }

    calculateAll(instanceContainer);
}

function applySavedSplitPaneWidths(instanceContainer, splitPane) {
    if (!instanceContainer || !splitPane) return;
    const splitContainer = instanceContainer.querySelector('.split-container');
    const pnrPane = splitContainer?.querySelector('.pnr-pane');
    const quotePane = splitContainer?.querySelector('.quote-pane');
    const resizer = splitContainer?.querySelector('.resizer-handle');
    if (!splitContainer || !pnrPane || !quotePane || !resizer) return;

    const containerWidth = splitContainer.offsetWidth;
    const resizerWidth = resizer.offsetWidth || 5;
    const minPnrWidth = 150;
    const minQuoteWidth = 280;
    const savedQuoteWidth = Number(splitPane.quoteWidth);
    if (!Number.isFinite(savedQuoteWidth)) return;

    const maxQuoteWidth = containerWidth - minPnrWidth - resizerWidth;
    const quoteWidth = Math.max(minQuoteWidth, Math.min(savedQuoteWidth, maxQuoteWidth));
    const pnrWidth = containerWidth - quoteWidth - resizerWidth;
    if (pnrWidth < minPnrWidth) return;

    pnrPane.style.width = `${pnrWidth}px`;
    quotePane.style.width = `${quoteWidth}px`;
}

function restoreCalculatorState(instanceContainer, calcData) {
    if (!instanceContainer || !calcData) return;
    const pnrTextarea = instanceContainer.querySelector('.pnr-pane textarea');
    if (pnrTextarea) {
        pnrTextarea.value = calcData.pnr || '';
    }
    if (calcData.pnrCollapsed) {
        const splitContainer = instanceContainer.querySelector('.split-container');
        const pnrPane = splitContainer?.querySelector('.pnr-pane');
        const resizer = splitContainer?.querySelector('.resizer-handle');
        const quotePane = splitContainer?.querySelector('.quote-pane');
        const toggleBtn = splitContainer?.querySelector('.pnr-toggle-btn');
        if (pnrPane && resizer && quotePane && toggleBtn) {
            toggleBtn.dataset.savedPnrWidth = pnrPane.style.width || '';
            toggleBtn.dataset.savedQuoteWidth = quotePane.style.width || '';
            pnrPane.style.display = 'none';
            resizer.style.display = 'none';
            quotePane.style.width = '100%';
            quotePane.style.flex = '1';
            quotePane.style.minWidth = '0';
            toggleBtn.textContent = '\u25b6';
        }
    }
    
    const pnrTitleSpan = instanceContainer.querySelector('.pnr-title-span');
    if (pnrTitleSpan) pnrTitleSpan.textContent = calcData.pnrTitle || 'PNR 정보';

    const table = instanceContainer.querySelector('.quote-table');
    if (table && calcData.tableHTML) { 
        table.innerHTML = calcData.tableHTML;
    }
    else { 
        addPersonTypeColumn(instanceContainer, '성인', 1);
    }
}

// =======================================================================
// 7. 견적 계산기 핵심 로직
// =======================================================================
function makeEditable(element, inputType, onBlurCallback) {
    if (element.dataset.editing) return;
    element.dataset.editing = 'true';
    
    const currentText = element.textContent;
    const input = document.createElement('input');
    input.type = inputType;
    if (inputType === 'number') {
        input.min = '0';
        input.step = '1';
        input.value = Math.max(0, parseInt(currentText.replace(/,/g, ''), 10) || 0);
    } else {
        input.value = currentText;
    }
    input.className = 'person-type-input w-full bg-yellow-100 text-center';
    element.style.display = 'none';
    element.parentNode.insertBefore(input, element.nextSibling);
    input.focus();
    input.select();

    const finishEditing = () => {
        if (inputType === 'number') {
            const safeInt = Math.max(0, parseInt(String(input.value).replace(/,/g, ''), 10) || 0);
            element.textContent = String(safeInt);
        } else {
            element.textContent = input.value;
        }
        element.style.display = '';
        if (input.parentNode) {
            input.parentNode.removeChild(input);
        }
        if (onBlurCallback) onBlurCallback();
        updateCurrentSession();
        delete element.dataset.editing;
    };

    input.addEventListener('blur', finishEditing, { once: true });
    input.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === 'Escape') {
            e.preventDefault();
            e.target.blur();
        }
    });
}

function getCellContent(rowId, colIndex, type) {
    const name = `group[${colIndex}][${rowId}]`;
    let initialValue = '';
    if (type === 'costInput') {
        if (rowId === 'insurance') {
            initialValue = '5,000';
        }
    }
    switch (type) {
        case 'costInput':
        case 'salesInput':
             return `<input type="text" class="input-field-sm ${type === 'salesInput' ? 'sales-price' : 'cost-item'}" name="${name}" value="${initialValue}" placeholder="">`;
        case 'calculated': 
            return `<div class="calculated-field" data-row-id="${rowId}">0 원</div>`;
        case 'calculatedPercentage': 
            return `<div class="calculated-field" data-row-id="${rowId}">0.00 %</div>`;
        default: return '';
    }
}

function addPersonTypeColumn(calcContainer, typeName = '성인', count = 1) {
    const table = calcContainer.querySelector('.quote-table');
    if (!table) return;
    const headerRow = table.querySelector('thead .header-row');
    const colIndex = headerRow.cells.length;
    const headerCell = document.createElement('th');
    headerCell.innerHTML = `<div class="relative"><span class="person-type-name-span" title="더블클릭하여 수정 가능">${escapeHtml(typeName)}</span><button type="button" class="remove-col-btn" title="이 항목 삭제"><i class="fas fa-times"></i></button></div>`;
    headerRow.appendChild(headerCell);
    const countCell = document.createElement('th');
    const safeCount = Math.max(0, parseInt(count, 10) || 0);
    countCell.innerHTML = `<span class="person-count-span" title="더블클릭하여 수정 가능">${safeCount}</span>`;
    table.querySelector('thead .count-row').appendChild(countCell);
    table.querySelectorAll('tbody tr').forEach(tr => {
        const rowId = tr.dataset.rowId;
        const rowDef = ROW_DEFINITIONS.find(r => r.id === rowId) || { type: 'costInput' };
        tr.insertCell(-1).innerHTML = getCellContent(rowId, colIndex, rowDef.type);
    });
    
    updateSummaryRow(calcContainer);
    calculateAll(calcContainer);
}

function addDynamicCostRow(calcContainer, label = '신규 항목') {
    const table = calcContainer.querySelector('.quote-table');
    if (!table) return;
    const tbody = table.querySelector('tbody');
    const numCols = table.querySelector('thead .header-row').cells.length;
    const rowId = `dynamic_${Date.now()}`;
    const buttonRow = tbody.querySelector('tr[data-row-id="addDynamicRow"]');
    if (!buttonRow) return;
    const insertionIndex = Array.from(tbody.rows).indexOf(buttonRow);
    const newRow = tbody.insertRow(insertionIndex);
    newRow.dataset.rowId = rowId;
    newRow.insertCell(0).innerHTML = `<div class="flex items-center"><button type="button" class="dynamic-row-delete-btn"><i class="fas fa-trash-alt"></i></button><span class="dynamic-row-label-span ml-2" title="더블클릭하여 수정 가능">${escapeHtml(label)}</span></div>`;
    for (let i = 1; i < numCols; i++) { newRow.insertCell(i).innerHTML = getCellContent(rowId, i, 'costInput'); }
    
    calculateAll(calcContainer);
}
function updateSummaryRow(calcContainer) {
    const table = calcContainer.querySelector('.quote-table');
    if (!table) return;
    let tfoot = table.querySelector('tfoot');
    if (!tfoot) { tfoot = document.createElement('tfoot'); table.appendChild(tfoot); }
    tfoot.innerHTML = '';
    const headerRow = table.querySelector('.header-row');
    if (!headerRow || headerRow.cells.length <= 1) return;
    const summaryRow = tfoot.insertRow();
    summaryRow.insertCell(0).innerHTML = '<div class="p-2 font-bold text-center">전체 합계</div>';
    const summaryCell = summaryRow.insertCell(1);
    summaryCell.colSpan = headerRow.cells.length - 1;
    summaryCell.innerHTML = `<div class="totals-summary-section flex items-center justify-around p-1"><div class="text-center mx-2"><span class="text-base font-medium text-gray-600">전체상품가 </span><span class="text-lg font-bold text-indigo-700 totalSalesPrice">0 원</span></div><div class="text-center mx-2"><span class="text-base font-medium text-gray-600">전체수익 </span><span class="text-lg font-bold text-indigo-700 totalProfit">0 원</span></div><div class="text-center mx-2"><span class="text-base font-medium text-gray-600">전체수익률 </span><span class="text-lg font-bold text-indigo-700 totalProfitMargin">0.00 %</span></div></div>`;
    summaryRow.cells[0].style.borderTop = "2px solid #a0aec0";
    summaryCell.style.borderTop = "2px solid #a0aec0";
}

function updateCalculatedCell(table, colIndex, rowId, value) {
    const row = table.querySelector(`tbody tr[data-row-id="${rowId}"]`);
    if (row && row.cells[colIndex]) {
        const div = row.cells[colIndex].querySelector('div');
        if (div) div.textContent = value;
    }
}

function calculateAll(calcContainer) {
    if (!calcContainer) return;
    const table = calcContainer.querySelector('.quote-table');
    if (!table) return;
    const headerRow = table.querySelector('.header-row');
    if (!headerRow) return;
    let grandTotalSales = 0, grandTotalProfit = 0;
    
    for (let i = 1; i < headerRow.cells.length; i++) {
        const countCell = table.querySelector(`.count-row th:nth-child(${i + 1})`);
        const count = Math.max(0, countCell ? parseInt(countCell.textContent.replace(/,/g, ''), 10) || 0 : 0);
        let netCost = 0;

        table.querySelectorAll(`tbody tr td:nth-child(${i + 1}) .cost-item`).forEach(input => {
            const expression = input.dataset.formula || input.value;
            const val = evaluateMath(expression);
            netCost += Number.isFinite(val) ? val : 0;
        });

        const salesPriceInput = table.querySelector(`tbody tr td:nth-child(${i + 1}) .sales-price`);
        const salesPriceExpression = salesPriceInput ? (salesPriceInput.dataset.formula || salesPriceInput.value) : '0';
        const rawSalesPrice = evaluateMath(salesPriceExpression);
        const salesPrice = Number.isFinite(rawSalesPrice) ? rawSalesPrice : 0;

        const profitPerPerson = salesPrice - netCost;
        const profitMargin = salesPrice > 0 ? (profitPerPerson / salesPrice) : 0;
        
        updateCalculatedCell(table, i, 'netCost', formatCurrency(netCost));
        updateCalculatedCell(table, i, 'profitPerPerson', formatCurrency(profitPerPerson));
        updateCalculatedCell(table, i, 'profitMargin', formatPercentage(profitMargin));
        
        grandTotalSales += salesPrice * count;
        grandTotalProfit += profitPerPerson * count;
    }
    
    const grandTotalProfitMargin = grandTotalSales > 0 ? (grandTotalProfit / grandTotalSales) : 0;
    const summarySection = calcContainer.querySelector('.totals-summary-section');
    if (!summarySection) return;
    summarySection.querySelector('.totalSalesPrice').textContent = formatCurrency(grandTotalSales);
    summarySection.querySelector('.totalProfit').textContent = formatCurrency(grandTotalProfit);
    summarySection.querySelector('.totalProfitMargin').textContent = formatPercentage(grandTotalProfitMargin);
}
// =======================================================================
// 8. 기타 유틸리티 함수
// =======================================================================
function createFlightSubgroup(container, subgroupData, groupId) {
    const subGroupDiv = document.createElement('div');
    subGroupDiv.className = 'dynamic-section flight-schedule-subgroup';
    subGroupDiv.id = subgroupData.id;
    subGroupDiv.innerHTML = `<button type="button" class="delete-dynamic-section-btn" title="삭제"><i class="fas fa-trash-alt"></i></button><div class="mb-2"><input type="text" class="w-full flex-grow px-3 py-2 border rounded-md shadow-sm" placeholder="항공사" title="클릭하여 수정 가능" value="${escapeHtml(subgroupData.title || '')}"></div><div class="overflow-x-auto"><table class="flight-schedule-table"><thead><tr><th>편명</th><th>출발일</th><th>출발지</th><th>출발시간</th><th>도착일</th><th>도착지</th><th>도착시간</th><th style="width: 50px;"></th></tr></thead><tbody></tbody></table></div><div class="add-row-btn-container pt-2"><button type="button" class="add-row-btn"><i class="fas fa-plus mr-1"></i></button></div>`;
    const tbody = subGroupDiv.querySelector('tbody');
    subgroupData.rows.forEach(rowData => addFlightRow(tbody, rowData, subgroupData));
    
    container.appendChild(subGroupDiv);
}
function addFlightRow(tbody, rowData, subgroupData) {
    const tr = document.createElement('tr');
    const fields = [{ key: 'flightNum', placeholder: 'ZE561' }, { key: 'depDate', placeholder: '07/09' }, { key: 'originCity', placeholder: 'ICN' }, { key: 'depTime', placeholder: '20:55' }, { key: 'arrDate', placeholder: '07/09' }, { key: 'destCity', placeholder: 'CXR' }, { key: 'arrTime', placeholder: '23:55' }];
    tr.innerHTML = fields.map(f => `<td><span class="flight-schedule-cell" data-field="${f.key}" data-placeholder="${f.placeholder}" contenteditable="true" title="클릭하여 수정 가능">${escapeHtml(rowData[f.key] || '')}</span></td>`).join('') + `<td class="text-center"><button type="button" class="delete-row-btn" title="삭제"><i class="fas fa-trash"></i></button></td>`;
    tbody.appendChild(tr);
}
function generateInclusionExclusionInlineHtml(inclusionText, exclusionText) { 
    const i = inclusionText ? escapeHtml(inclusionText).replace(/\n/g, '<br>') : ''; 
    const e = exclusionText ? escapeHtml(exclusionText).replace(/\n/g, '<br>') : ''; 
    return `<table style="width:100%;border-collapse:collapse;font-family:sans-serif;font-size:12px"><tbody><tr><td style="vertical-align:top;width:50%;padding-right:10px"><h3 style="font-size:16px;font-weight:600;margin-bottom:8px">포함</h3><div style="padding:8px;border:1px solid #eee;min-height:100px">${i}</div></td><td style="vertical-align:top;width:50%;padding-left:10px"><h3 style="font-size:16px;font-weight:600;margin-bottom:8px">불포함</h3><div style="padding:8px;border:1px solid #eee;min-height:100px">${e}</div></td></tr></tbody></table>`; 
}
function generateFlightScheduleInlineHtml(flightData) { 
    let html = ''; 
    if(flightData) {
        flightData.forEach(subgroup => { 
            html += `<h4 style="font-size:14px;font-weight:600;margin-bottom:8px">${escapeHtml(subgroup.title || '항공 스케줄')}</h4><table style="width:100%;border-collapse:collapse;font-family:sans-serif;font-size:12px;margin-bottom:16px"><thead><tr style="background-color:#f9fafb"><th style="border:1px solid #ddd;padding:8px;text-align:left">편명</th><th style="border:1px solid #ddd;padding:8px;text-align:left">출발일</th><th style="border:1px solid #ddd;padding:8px;text-align:left">출발지</th><th style="border:1px solid #ddd;padding:8px;text-align:left">출발시간</th><th style="border:1px solid #ddd;padding:8px;text-align:left">도착일</th><th style="border:1px solid #ddd;padding:8px;text-align:left">도착지</th><th style="border:1px solid #ddd;padding:8px;text-align:left">도착시간</th></tr></thead><tbody>`; 
            subgroup.rows.forEach(row => { html += `<tr><td style="border:1px solid #ddd;padding:8px">${escapeHtml(row.flightNum || '')}</td><td style="border:1px solid #ddd;padding:8px">${escapeHtml(row.depDate || '')}</td><td style="border:1px solid #ddd;padding:8px">${escapeHtml(row.originCity || '')}</td><td style="border:1px solid #ddd;padding:8px">${escapeHtml(row.depTime || '')}</td><td style="border:1px solid #ddd;padding:8px">${escapeHtml(row.arrDate || '')}</td><td style="border:1px solid #ddd;padding:8px">${escapeHtml(row.destCity || '')}</td><td style="border:1px solid #ddd;padding:8px">${escapeHtml(row.arrTime || '')}</td></tr>`; }); 
            html += `</tbody></table>`; 
        }); 
    }
    return html; 
}

function createPriceSubgroup(container, subgroupData, groupId) {
    const subGroupDiv = document.createElement('div');
    subGroupDiv.className = 'dynamic-section price-subgroup';
    subGroupDiv.id = subgroupData.id;
    subGroupDiv.innerHTML = `<button type="button" class="delete-dynamic-section-btn" title="삭제"><i class="fas fa-trash-alt"></i></button><input type="text" class="w-full flex-grow px-3 py-2 border rounded-md shadow-sm mb-2 price-subgroup-title" placeholder="견적설명" title="클릭하여 수정 가능" value="${escapeHtml(subgroupData.title || '')}"><table class="price-table"><thead><tr><th style="width:25%">내역</th><th>1인당금액</th><th>인원</th><th>총금액</th><th style="width:30%">비고</th><th style="width:50px"></th></tr></thead><tbody></tbody><tfoot><tr><td colspan="3" class="text-right font-bold pr-2">총 합계</td><td class="grand-total">0</td><td colspan="2"><button type="button" class="add-row-btn"><i class="fas fa-plus mr-1"></i></button></td></tr></tfoot></table>`;
    const tbody = subGroupDiv.querySelector('tbody');
    if (subgroupData.rows && subgroupData.rows.length > 0) {
        subgroupData.rows.forEach(rowData => addPriceRow(tbody, rowData, subgroupData, subGroupDiv, groupId));
    }
    updateGrandTotal(subGroupDiv); // 수정된 함수 호출
    container.appendChild(subGroupDiv);
}

function addPriceRow(tbody, rowData, subgroupData, subGroupDiv, groupId) {
    const tr = document.createElement('tr');
    const fields = [
        { key: 'item', align: 'center', placeholder: '항목' }, 
        { key: 'price', align: 'center', placeholder: '가격' }, 
        { key: 'count', align: 'center', placeholder: '수량' }, 
        { key: 'total', align: 'center', readonly: true, placeholder: '합계' }, 
        { key: 'remarks', align: 'center', placeholder: '비고' }
    ];
    
    tr.innerHTML = fields.map(f => {
        const value = rowData[f.key] !== undefined ? 
            (f.key === 'price' || f.key === 'total' ? 
                (parseFloat(String(rowData[f.key]).replace(/,/g, '')) || 0).toLocaleString() : 
                rowData[f.key]) : '';
        
        return `<td><span class="price-table-cell text-${f.align}" data-field="${f.key}" data-placeholder="${f.placeholder}" ${f.readonly ? 'readonly' : 'contenteditable="true"'} title="${f.readonly ? '자동 계산됨' : '클릭하여 수정 가능'}">${escapeHtml(value)}</span></td>`;
    }).join('') + `<td><button type="button" class="delete-row-btn"><i class="fas fa-trash"></i></button></td>`;
    
    tbody.appendChild(tr);

    tr.querySelectorAll('.price-table-cell:not([readonly])').forEach(cell => {
        const field = cell.dataset.field;
        
        cell.addEventListener('input', () => {
            rowData[field] = cell.textContent.trim();
            updateRow();
        });

        if (field === 'price' || field === 'count') {
            const numOpts = { allowNegative: field === 'price', allowDecimal: field === 'price' };
            cell.addEventListener('paste', (e) => {
                e.preventDefault();
                const pasted = (e.clipboardData || window.clipboardData)?.getData('text/plain') || '';
                const cleaned = extractNumericString(pasted, numOpts);
                if (!cleaned) return;
                const sel = window.getSelection();
                if (sel && sel.rangeCount > 0) {
                    const range = sel.getRangeAt(0);
                    range.deleteContents();
                    const textNode = document.createTextNode(cleaned);
                    range.insertNode(textNode);
                    range.setStartAfter(textNode);
                    range.collapse(true);
                    sel.removeAllRanges();
                    sel.addRange(range);
                } else {
                    cell.textContent = cleaned;
                }
                rowData[field] = cell.textContent.trim();
                updateRow();
            });
            cell.addEventListener('blur', (e) => {
                const numValue = parseNumericValue(e.target.textContent, numOpts);
                e.target.textContent = numValue.toLocaleString();
                rowData[field] = e.target.textContent.trim();
                updateRow();
            });
        }
    });

    function updateRow() {
        const price = parseNumericValue(rowData.price);
        const count = parseInt(extractNumericString(rowData.count, { allowNegative: false, allowDecimal: false }), 10) || 0;
        const total = price * count;
        rowData.total = total;
        
        const totalCell = tr.querySelector('[data-field="total"]');
        if (totalCell) totalCell.textContent = total.toLocaleString();
        
        updateGrandTotal(subGroupDiv); // 수정된 함수 호출
    }
    updateRow();
}


/**
 * [✨ 최종 수정된 함수] 요금 안내 테이블의 총합계를 계산하고 화면에 업데이트합니다.
 * 데이터 객체 대신 화면(DOM)의 각 행에서 직접 값을 읽어와 계산하여 데이터 동기화 문제를 해결합니다.
 * @param {HTMLElement} subGroupDiv - 총합계를 계산할 요금 안내 그룹의 DOM 요소
 */
function updateGrandTotal(subGroupDiv) {
    if (!subGroupDiv) return;
    
    let grandTotal = 0;
    const rows = subGroupDiv.querySelectorAll('tbody tr');

    rows.forEach(row => {
        const priceCell = row.querySelector('[data-field="price"]');
        const countCell = row.querySelector('[data-field="count"]');

        if (priceCell && countCell) {
            const price = parseNumericValue(priceCell.textContent);
            const count = parseInt(extractNumericString(countCell.textContent, { allowNegative: false, allowDecimal: false }), 10) || 0;
            grandTotal += price * count;
        }
    });
    
    const grandTotalCell = subGroupDiv.querySelector('.grand-total');
    if (grandTotalCell) {
        grandTotalCell.textContent = grandTotal.toLocaleString();
    }
}


function generatePriceInfoInlineHtml(priceData) {
    let html = '';
    if (priceData) {
        priceData.forEach(subgroup => {
            if (subgroup.title) { 
                html += `<h4 style="font-size:14px;font-weight:600;margin-bottom:8px; padding-left: 8px;">${escapeHtml(subgroup.title)}</h4>`; 
            }
            html += `<table style="width:100%;border-collapse:collapse;font-family:sans-serif;font-size:12px;margin-bottom:16px"><thead><tr style="background-color:#f9fafb"><th style="border:1px solid #ddd;padding:8px;text-align:center">내역</th><th style="border:1px solid #ddd;padding:8px;text-align:center">1인당 금액</th><th style="border:1px solid #ddd;padding:8px;text-align:center">인원</th><th style="border:1px solid #ddd;padding:8px;text-align:center">총 금액</th><th style="border:1px solid #ddd;padding:8px;text-align:center">비고</th></tr></thead><tbody>`;
            
            let grandTotal = 0;
            subgroup.rows.forEach(row => { 
                const p = parseNumericValue(row.price);
                const c = parseInt(extractNumericString(row.count, { allowNegative: false, allowDecimal: false }), 10) || 0;
                const t = p * c; 
                grandTotal += t;
                
                html += `<tr><td style="border:1px solid #ddd;padding:8px">${escapeHtml(row.item || '')}</td><td style="border:1px solid #ddd;padding:8px;text-align:right">${p.toLocaleString()}</td><td style="border:1px solid #ddd;padding:8px;text-align:center">${c}</td><td style="border:1px solid #ddd;padding:8px;text-align:right">${t.toLocaleString()}</td><td style="border:1px solid #ddd;padding:8px">${escapeHtml(row.remarks || '')}</td></tr>`; 
            });
            
            html += `</tbody><tfoot><tr style="font-weight:bold"><td colspan="3" style="border:1px solid #ddd;padding:8px;text-align:right">총 합계</td><td style="border:1px solid #ddd;padding:8px;text-align:right">${grandTotal.toLocaleString()}</td><td style="border:1px solid #ddd;padding:8px"></td></tr></tfoot></table>`;
        });
    }
    return html;
}


/**
 * 견적 계산 모듈의 분할 패널(split pane) 너비를 최소 상태로 재설정합니다.
 * quote-pane을 CSS에 정의된 min-width로 설정하고 pnr-pane이 나머지 공간을 차지하도록 합니다.
 */
function resetSplitPaneWidths() {
    const splitContainers = document.querySelectorAll('.split-container');
    splitContainers.forEach(container => {
        const pnrPane = container.querySelector('.pnr-pane');
        const quotePane = container.querySelector('.quote-pane');
        const resizer = container.querySelector('.resizer-handle');

        if (pnrPane && quotePane && resizer) {
            // flexbox 동작을 잠시 비활성화하여 명시적인 너비 설정을 허용합니다.
            pnrPane.style.flex = 'none';
            quotePane.style.flex = 'none';

            const containerWidth = container.offsetWidth;
            const resizerWidth = resizer.offsetWidth;
            
            // CSS에서 min-width 값을 직접 가져옵니다.
            const quotePaneMinWidth = parseInt(window.getComputedStyle(quotePane).minWidth, 10);

            // quote-pane 너비를 min-width로 설정합니다.
            const newQuoteWidth = quotePaneMinWidth;
            quotePane.style.width = `${newQuoteWidth}px`;
            
            // pnr-pane이 나머지 너비를 차지하도록 설정합니다.
            const newPnrWidth = containerWidth - newQuoteWidth - resizerWidth;
            pnrPane.style.width = `${newPnrWidth > 0 ? newPnrWidth : 0}px`;

            // 잠시 후 flexbox 동작을 복원합니다.
            setTimeout(() => {
                pnrPane.style.removeProperty('flex');
                quotePane.style.removeProperty('flex');
            }, 100);
        }
    });
}

function restoreState(data) {
    document.getElementById('customerInfoContainer').innerHTML = '';
    document.getElementById('quoteGroupTabs').innerHTML = '';
    document.getElementById('quoteGroupContentsContainer').innerHTML = '';
    
    quoteGroupsData = data.quoteGroupsData || {};

    Object.values(quoteGroupsData).forEach(group => {
        if (!group.name) {
            group.name = `견적 ${group.id}`;
        }
        if (!group.hotelMakerData) {
            group.hotelMakerData = {
                allHotelData: [{ nameKo: `새 호텔 1`, nameEn: "", website: "", image: "", description: "" }],
                currentHotelIndex: 0,
                currentHotelDocumentId: null,
                currentHotelDocumentName: "새 호텔 정보 모음"
            };
        }
        if (!group.itineraryData) {
             group.itineraryData = {
                title: "",
                editingTitle: false,
                days: [{ date: dateToYyyyMmDd(new Date()), activities: [], isCollapsed: false, editingDate: false }]
            };
        }
    });

    groupCounter = data.groupCounter || 0;
    const currentSession = getCurrentSession();
    if (currentSession) {
        currentSession.memoText = data.memoText || '';
        currentSession.memoTabs = Array.isArray(data.memoTabs) ? JSON.parse(JSON.stringify(data.memoTabs)) : [];
        currentSession.activeMemoTabId = data.activeMemoTabId || null;
        ensureMemoTabsForSession(currentSession, currentSession.memoText || '');
    } else {
        const memoTextarea = document.getElementById('memoText');
        if (memoTextarea) memoTextarea.value = data.memoText || '';
    }
    renderMemoTabs();
    
    if (data.customerInfo && data.customerInfo.length > 0) { data.customerInfo.forEach(customer => createCustomerCard(customer)); }
    else { createCustomerCard(); }
    
    if (Object.keys(quoteGroupsData).length > 0) { 
        Object.keys(quoteGroupsData).forEach(id => createGroupUI(id)); 
        const groupIdToSelect = (data.activeGroupId && quoteGroupsData[data.activeGroupId]) ? data.activeGroupId : Object.keys(quoteGroupsData)[0];
        switchTab(groupIdToSelect);
    }
    else { 
        addNewGroup(); 
    }

    // 파일 로드 시 분할 패널 너비를 최소 너비로 재설정합니다.
    // DOM이 완전히 렌더링된 후 실행되도록 setTimeout을 사용합니다.
    setTimeout(resetSplitPaneWidths, 100);
}

function initializeNewSession() {
    // 파일 탭 시스템 초기화
    if (filesManager.size === 0) {
        createNewFileTab('새 견적서');
    }
    
    // 기존 초기화 로직
    const currentSession = getCurrentSession();
    if (currentSession) {
        currentSession.memoText = DEFAULT_MEMO_TEXT;
        currentSession.memoTabs = [{
            id: createMemoTabId(),
            title: '메모 1',
            content: DEFAULT_MEMO_TEXT
        }];
        currentSession.activeMemoTabId = currentSession.memoTabs[0].id;
        ensureMemoTabsForSession(currentSession, DEFAULT_MEMO_TEXT);
    } else {
        const memoTextarea = document.getElementById('memoText');
        if (memoTextarea) memoTextarea.value = DEFAULT_MEMO_TEXT;
    }
    renderMemoTabs();
    
    // 현재 세션 업데이트
    updateCurrentSession();

    // 앱 첫 로드 시 분할 패널 너비를 최소 너비로 재설정합니다.
    setTimeout(resetSplitPaneWidths, 100);
}

// =======================================================================
// 9. 이벤트 리스너 중앙 관리 (Event Delegation)
// =======================================================================
function setupEventListeners() {
    // --- 파일 탭 바 이벤트 리스너 ---
    const fileTabBar = document.getElementById('fileTabBar');
    if (fileTabBar) {
        fileTabBar.addEventListener('click', (event) => {
            const button = event.target.closest('button');
            const fileTab = event.target.closest('.file-tab');
            
            if (button && button.id === 'newFileTabBtn') {
                createNewFileTab();
                return;
            }
            
            if (button && button.classList.contains('close-file-btn')) {
                event.stopPropagation();
                const fileId = button.closest('.file-tab').dataset.fileId;
                closeFileTab(fileId);
                return;
            }
            
            if (fileTab && !button) {
                const fileId = fileTab.dataset.fileId;
                switchFileTab(fileId);
            }
        });
    }

    // --- 상단 헤더 및 글로벌 버튼 이벤트는 rebindWorkspaceEventListeners에서 처리 ---

    // --- 파일 불러오기 라벨 클릭 이벤트 리스너는 rebindWorkspaceEventListeners에서 처리 ---
    // loadFile 이벤트는 파일 탭 전환 시마다 rebindWorkspaceEventListeners()에서 재바인딩됨

    // --- 고객 정보 컨테이너 이벤트 위임은 rebindWorkspaceEventListeners에서 처리 ---

    // --- 모달 닫기 버튼 ---
    document.body.addEventListener('click', event => {
        if (event.target.closest('#closeLoadInclusionsModalBtn, #cancelLoadInclusionsModalBtn')) {
            document.getElementById('loadInclusionsModal').classList.add('hidden');
        }
        if (event.target.closest('#closeLoadMemoModalBtn, #cancelLoadMemoModalBtn')) {
            document.getElementById('loadMemoModal').classList.add('hidden');
        }
        if (event.target.closest('#closeRecentFilesModalButton, #cancelRecentFilesModalButton')) {
            document.getElementById('recentFilesModal').classList.add('hidden');
        }
        if (event.target.closest('#ipCancelActivityButton')) {
            document.getElementById('ipActivityModal').classList.add('hidden');
        }
        if (event.target.closest('#ipCancelDeleteDayButton')) {
             document.getElementById('ipConfirmDeleteDayModal').classList.add('hidden');
        }
        if(event.target.closest('#ipCloseLoadTemplateModal, #ipCancelLoadTemplateModal')) {
            document.getElementById('ipLoadTemplateModal').classList.add('hidden');
        }
        if (event.target.closest('#ipCloseLoadAttractionModal, #ipCancelLoadAttractionModal')) {
            ip_closeLoadAttractionModal();
            ip_resetPendingAddActivityState();
        }
        if (event.target.closest('#ipChoiceCancelBtn')) {
            ip_closeAddActivityChoiceModal();
            ip_resetPendingAddActivityState();
        }
        if (event.target.closest('#ipChoiceFromDbBtn')) {
            ip_closeAddActivityChoiceModal();
            ip_loadAttractionListFromFirestore();
        }
        if (event.target.closest('#ipChoiceNewInputBtn')) {
            const groupId = ipPendingNewActivityGroupId;
            const dayIndex = ipPendingNewActivityDayIndex;
            ip_closeAddActivityChoiceModal();
            if (groupId && Number.isInteger(dayIndex)) {
                ip_openBlankActivityModal(groupId, dayIndex);
                ip_resetPendingAddActivityState();
            } else {
                showToastMessage('새 일정 추가 대상 날짜를 찾을 수 없습니다.', true);
                ip_resetPendingAddActivityState();
            }
        }
    });

    // --- 동적 컨텐츠 컨테이너 (이벤트 위임) ---
    const contentsContainer = document.getElementById('quoteGroupContentsContainer');
    if (!contentsContainer) return;

    contentsContainer.addEventListener('click', (event) => {
        const target = event.target;
        const button = target.closest('button');

        if (!button) {
            if(target.matches('.person-type-name-span, .person-count-span, .dynamic-row-label-span, .cost-row-label-span')) {
                const calcContainer = target.closest('.calculator-instance');
                const callback = () => calculateAll(calcContainer);
                const inputType = target.classList.contains('person-count-span') ? 'number' : 'text';
                makeEditable(target, inputType, callback);
            }
            return;
        }
        
        const groupId = button.closest('.calculation-group-content')?.id.split('-').pop();

        if (button.classList.contains('add-calculator-btn')) {
            syncGroupUIToData(groupId);
            const groupData = quoteGroupsData[groupId];
            const newCalcData = { id: `calc_${Date.now()}`, pnr: '', tableHTML: null, pnrTitle: 'PNR 정보' };
            groupData.calculators.push(newCalcData);
            const calculatorsWrapper = document.getElementById(`calculators-wrapper-${groupId}`);
            if (calculatorsWrapper) createCalculatorInstance(calculatorsWrapper, groupId, newCalcData);
            else renderCalculators(groupId);
        } else if (button.classList.contains('copy-last-calculator-btn')) {
             const groupData = quoteGroupsData[groupId];
            if (!groupData || groupData.calculators.length === 0) { showToastMessage('복사할 견적 계산이 없습니다.', true); return; }
            syncGroupUIToData(groupId);
            const lastCalculatorData = groupData.calculators[groupData.calculators.length - 1];
            const newCalcData = JSON.parse(JSON.stringify(lastCalculatorData));
            newCalcData.id = `calc_${Date.now()}_${Math.random()}`;
            groupData.calculators.push(newCalcData);
            renderCalculators(groupId);
        } else if (button.classList.contains('delete-calculator-btn')) {
            if (confirm('이 견적 계산기를 삭제하시겠습니까?')) {
                const instance = button.closest('.calculator-instance');
                const calcId = instance.dataset.calculatorId;
                quoteGroupsData[groupId].calculators = quoteGroupsData[groupId].calculators.filter(c => c.id !== calcId);
                instance.remove();
            }
        } else if (button.classList.contains('add-person-type-btn')) {
            const calcContainer = button.closest('.calculator-instance');
            addPersonTypeColumn(calcContainer, '아동', 1);
        } else if (button.classList.contains('add-dynamic-row-btn')) {
            const calcContainer = button.closest('.calculator-instance');
            addDynamicCostRow(calcContainer);
        } else if (button.classList.contains('remove-col-btn')) {
            if (confirm('해당 항목을 삭제하시겠습니까?')) {
                const headerCell = button.closest('th');
                const colIndex = Array.from(headerCell.parentNode.children).indexOf(headerCell);
                const calcContainer = button.closest('.calculator-instance');
                calcContainer.querySelectorAll('.quote-table tr').forEach(row => row.cells[colIndex]?.remove());
                updateSummaryRow(calcContainer);
                calculateAll(calcContainer);
            }
        } else if (button.classList.contains('dynamic-row-delete-btn')) {
            if (confirm('해당 항목을 삭제하시겠습니까?')) {
                 const calcContainer = button.closest('.calculator-instance');
                 button.closest('tr').remove();
                 calculateAll(calcContainer);
            }
        } else if (button.id.startsWith('hm-copyHtmlBtn-')) {
            hm_copyOptimizedHtml(groupId);
        } else if (button.id.startsWith('hm-previewHotelBtn-')) {
            hm_previewHotelInfo(groupId);
        } else if (button.id.startsWith('hm-loadHotelHtmlBtn-')) {
            hm_openLoadHotelSetModal(groupId);
        } else if (button.id.startsWith('hm-addHotelTabBtn-')) {
            hm_addHotel(groupId);
        } else if (button.matches('.hotel-tab-button')) {
            if(target.closest('.tab-delete-icon')) {
                 hm_deleteHotel(groupId, parseInt(button.dataset.index));
            } else {
                 hm_switchTab(groupId, parseInt(button.dataset.index));
            }
        } else if (button.classList.contains('parse-gds-btn')) {
            openGdsParserWindow();
        } else if (button.classList.contains('copy-flight-schedule-btn')) {
            copyHtmlToClipboard(generateFlightScheduleInlineHtml(quoteGroupsData[groupId].flightSchedule));
        } else if (button.classList.contains('copy-price-info-btn')) {
            syncGroupUIToData(groupId);
            copyHtmlToClipboard(generatePriceInfoInlineHtml(quoteGroupsData[groupId].priceInfo));
        } else if (button.classList.contains('add-flight-subgroup-btn')) {
            const flightContainer = button.closest('section').querySelector('.flight-schedule-container');
            const sg = { id: `flight_sub_${Date.now()}`, title: "", rows: [{}] };
            if (!quoteGroupsData[groupId].flightSchedule) quoteGroupsData[groupId].flightSchedule = [];
            quoteGroupsData[groupId].flightSchedule.push(sg);
            createFlightSubgroup(flightContainer, sg, groupId);
        } else if (button.classList.contains('add-price-subgroup-btn')) {
            const priceContainer = button.closest('section').querySelector('.price-info-container');
            const defaultRows = [
                { item: "성인요금", price: "0", count: "1", remarks: "" },
                { item: "소아요금", price: "0", count: "0", remarks: "만2~12세미만" },
                { item: "유아요금", price: "0", count: "0", remarks: "만24개월미만" }
            ];
            const sg = { id: `price_sub_${Date.now()}`, title: "", rows: defaultRows };
            if (!quoteGroupsData[groupId].priceInfo) quoteGroupsData[groupId].priceInfo = [];
            quoteGroupsData[groupId].priceInfo.push(sg);
            createPriceSubgroup(priceContainer, sg, groupId);
        } else if (button.classList.contains('load-inclusion-exclusion-db-btn')) {
            openLoadInclusionsModal();
        } else if (button.classList.contains('copy-inclusion-btn')) {
            copyToClipboard(button.closest('div').nextElementSibling.value, '포함 내역');
        } else if (button.classList.contains('copy-exclusion-btn')) {
            copyToClipboard(button.closest('div').nextElementSibling.value, '불포함 내역');
        } else if (button.classList.contains('delete-dynamic-section-btn')) {
            const section = button.closest('.dynamic-section');
            if (section.classList.contains('flight-schedule-subgroup')) {
                quoteGroupsData[groupId].flightSchedule = quoteGroupsData[groupId].flightSchedule.filter(g => g.id !== section.id);
            } else if (section.classList.contains('price-subgroup')) {
                quoteGroupsData[groupId].priceInfo = quoteGroupsData[groupId].priceInfo.filter(g => g.id !== section.id);
            }
            section.remove();
        } else if (button.classList.contains('add-row-btn')) {
            const section = button.closest('.dynamic-section');
            const tbody = section.querySelector('tbody');
            if (section.classList.contains('flight-schedule-subgroup')) {
                 const subgroupData = quoteGroupsData[groupId].flightSchedule.find(g => g.id === section.id);
                 const newRowData = {};
                 subgroupData.rows.push(newRowData);
                 addFlightRow(tbody, newRowData, subgroupData);
            } else if (section.classList.contains('price-subgroup')) {
                const subgroupData = quoteGroupsData[groupId].priceInfo.find(g => g.id === section.id);
                const newRowData = { item: "", price: "0", count: "1", remarks: "" };
                subgroupData.rows.push(newRowData);
                addPriceRow(tbody, newRowData, subgroupData, section, groupId);
            }
        } else if (button.classList.contains('delete-row-btn')) {
            const section = button.closest('.dynamic-section');
            const tr = button.closest('tr');
            const tbody = tr.parentNode;
            const rowIndex = Array.from(tbody.children).indexOf(tr);
            if (section.classList.contains('flight-schedule-subgroup')) {
                const subgroupData = quoteGroupsData[groupId].flightSchedule.find(g => g.id === section.id);
                subgroupData.rows.splice(rowIndex, 1);
            } else if (section.classList.contains('price-subgroup')) {
                const subgroupData = quoteGroupsData[groupId].priceInfo.find(g => g.id === section.id);
                if (subgroupData.rows.length > 1) {
                    subgroupData.rows.splice(rowIndex, 1);
                } else {
                     showToastMessage('최소 한 개의 요금 항목은 유지해야 합니다.', true);
                     return;
                }
            }
            tr.remove();
            if (section.classList.contains('price-subgroup')) {
                updateGrandTotal(section, groupId);
            }
        } else if (button.classList.contains('accordion-toggle-btn')) {
            const section = button.closest('.accordion-section');
            const body = section.querySelector('.accordion-body');
            if (body) {
                const isHidden = body.style.display === 'none';
                body.style.display = isHidden ? '' : 'none';
                button.textContent = isHidden ? '▼' : '▶';
            }
        } else if (button.classList.contains('pnr-toggle-btn')) {
            const splitContainer = button.closest('.split-container');
            const pnrPane = splitContainer.querySelector('.pnr-pane');
            const resizer = splitContainer.querySelector('.resizer-handle');
            const quotePane = splitContainer.querySelector('.quote-pane');
            const isCollapsed = pnrPane.style.display === 'none';
            if (isCollapsed) {
                pnrPane.style.display = '';
                resizer.style.display = '';
                if (button.dataset.savedPnrWidth) pnrPane.style.width = button.dataset.savedPnrWidth;
                if (button.dataset.savedQuoteWidth) quotePane.style.width = button.dataset.savedQuoteWidth;
                quotePane.style.flex = '';
                quotePane.style.minWidth = '';
                button.textContent = '\u25c0';
            } else {
                button.dataset.savedPnrWidth = pnrPane.style.width || pnrPane.offsetWidth + 'px';
                button.dataset.savedQuoteWidth = quotePane.style.width || quotePane.offsetWidth + 'px';
                pnrPane.style.display = 'none';
                resizer.style.display = 'none';
                quotePane.style.width = '100%';
                quotePane.style.flex = '1';
                quotePane.style.minWidth = '0';
                button.textContent = '\u25b6';
            }
        } else if (button.classList.contains('day-toggle-button')) {
             ip_handleToggleDayCollapse(event, button.closest('.ip-day-section').dataset.dayId.split('-')[1], groupId);
        }
        else if (
            button.id.startsWith('ip-') ||
            button.classList.contains('add-activity-button') ||
            button.classList.contains('edit-activity-button') ||
            button.classList.contains('duplicate-activity-button') ||
            button.classList.contains('delete-activity-button') ||
            button.classList.contains('edit-date-button') ||
            button.classList.contains('save-date-button') ||
            button.classList.contains('cancel-date-edit-button') ||
            button.classList.contains('delete-day-button')
        ) {
            if (button.id.includes('loadFromDBBtn')) ip_openLoadTripModal(groupId);
            else if (button.id.includes('copyInlineHtmlButton')) ip_handleCopyInlineHtml(groupId);
            else if (button.id.includes('inlinePreviewButton')) ip_handleInlinePreview(groupId);
            else if (button.id.includes('addDayButton')) ip_addDay(groupId);
            else if (button.classList.contains('edit-date-button')) ip_handleEditDate(button.closest('.ip-day-section').dataset.dayId.split('-')[1], groupId);
            else if (button.classList.contains('save-date-button')) ip_handleSaveDate(button.closest('.ip-day-section').dataset.dayId.split('-')[1], groupId, button.previousElementSibling.value);
            else if (button.classList.contains('cancel-date-edit-button')) ip_handleCancelDateEdit(button.closest('.ip-day-section').dataset.dayId.split('-')[1], groupId);
            else if (button.classList.contains('delete-day-button')) ip_showConfirmDeleteDayModal(button.closest('.ip-day-section').dataset.dayId.split('-')[1], groupId);
            else if (button.classList.contains('add-activity-button')) ip_openAddActivityChoiceModal(groupId, button.closest('.day-content-wrapper').querySelector('.activities-list').dataset.dayIndex);
            else if (button.classList.contains('edit-activity-button')) {
                const card = button.closest('.ip-activity-card');
                ip_openActivityModal(groupId, card.dataset.dayIndex, card.dataset.activityIndex);
            } else if (button.classList.contains('duplicate-activity-button')) {
                const card = button.closest('.ip-activity-card');
                ip_handleDuplicateActivity(groupId, card.dataset.dayIndex, card.dataset.activityIndex);
            } else if (button.classList.contains('delete-activity-button')) {
                const card = button.closest('.ip-activity-card');
                ip_handleDeleteActivity(groupId, card.dataset.dayIndex, card.dataset.activityIndex);
            }
        }
    });

    contentsContainer.addEventListener('focusin', (event) => {
        const target = event.target;
        if (target.matches('.cost-item, .sales-price')) {
            const formula = target.dataset.formula;
            if (formula) {
                target.value = formula;
            }
            target.select();
        } else if (target.matches('.flight-schedule-cell, .price-table-cell')) {
            // For contenteditable elements, select all text inside
            const range = document.createRange();
            range.selectNodeContents(target);
            const selection = window.getSelection();
            selection.removeAllRanges();
            selection.addRange(range);
        }
    });

    contentsContainer.addEventListener('focusout', (event) => {
        const target = event.target;
        if (target.matches('.cost-item, .sales-price')) {
            handleCalcFieldFocusOut(target);
        } else if(target.matches('.flight-schedule-cell, .price-table-cell, .inclusion-text, .exclusion-text, .price-subgroup-title')) {
            const groupId = target.closest('.calculation-group-content')?.id.split('-').pop();
            if (groupId) {
                syncGroupUIToData(groupId);
                updateCurrentSession();
            }
        }
    });

    contentsContainer.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' && event.target.matches('.cost-item, .sales-price')) {
            event.preventDefault();
            event.stopPropagation();
            const currentCell = event.target.closest('td');
            if (!currentCell) return;
            const currentRow = currentCell.closest('tr');
            const tableBody = currentRow.closest('tbody');
            const allRows = Array.from(tableBody.querySelectorAll('tr'));
            const currentRowIndex = allRows.indexOf(currentRow);
            const currentCellIndex = Array.from(currentRow.children).indexOf(currentCell);
            event.target.blur();
            for (let i = currentRowIndex + 1; i < allRows.length; i++) {
                const nextCell = allRows[i].cells[currentCellIndex];
                if (nextCell) {
                    const nextInput = nextCell.querySelector('input[type="text"]');
                    if (nextInput) {
                        nextInput.focus();
                        return;
                    }
                }
            }
        }
    });
    
    contentsContainer.addEventListener('dblclick', (event) => {
        if(event.target.matches('.sales-price')) {
            const expression = event.target.dataset.formula || event.target.value;
            const res = evaluateMath(expression);
            const calculatedValue = (Number.isFinite(res) ? Math.round(res) : 0).toString();
            copyToClipboard(calculatedValue, '상품가');
        } else if(event.target.matches('.copy-customer-info-btn')) {
             const inputElement = event.target.closest('div').querySelector('input');
             copyToClipboard(inputElement.value, '고객정보');
        }
    });
    
    document.getElementById('ipActivityForm').addEventListener('submit', ip_handleActivityFormSubmit);
    const ipAttractionSearchInput = document.getElementById('ipAttractionSearchInput');
    if (ipAttractionSearchInput) {
        ipAttractionSearchInput.addEventListener('input', ip_renderFilteredAttractionList);
    }
    
    document.addEventListener('mousedown', (e) => {
        if (e.target.matches('.resizer-handle')) {
            e.preventDefault(); // Prevent text selection
            const splitContainer = e.target.closest('.split-container');
            const pnrPane = splitContainer.querySelector('.pnr-pane');
            const quotePane = splitContainer.querySelector('.quote-pane');
            const resizer = e.target;

            document.body.style.cursor = 'col-resize';
            document.body.style.userSelect = 'none';
            
            // 현재 너비값이 없으면 초기화 (두 번째 리사이즈를 위해)
            if (!pnrPane.style.width || pnrPane.style.width === 'auto') {
                const currentPnrWidth = pnrPane.offsetWidth;
                const currentQuoteWidth = quotePane.offsetWidth;
                pnrPane.style.width = currentPnrWidth + 'px';
                quotePane.style.width = currentQuoteWidth + 'px';
            }

            // Temporarily disable flex-grow/shrink to set widths explicitly
            pnrPane.style.flex = 'none';
            quotePane.style.flex = 'none';

            const onMouseMove = (moveEvent) => {
                const rect = splitContainer.getBoundingClientRect();
                let pnrWidth = moveEvent.clientX - rect.left;

                const minPnrWidth = 150;
                const minQuoteWidth = 280;  // 250 → 280: 현재 스크린샷 기준 최적 크기
                const resizerWidth = resizer.offsetWidth;

                // Clamp the pnrWidth to its min and max based on the container and quote pane min-width
                if (pnrWidth < minPnrWidth) {
                    pnrWidth = minPnrWidth;
                }
                if (pnrWidth > rect.width - minQuoteWidth - resizerWidth) {
                    pnrWidth = rect.width - minQuoteWidth - resizerWidth;
                }

                const quoteWidth = rect.width - pnrWidth - resizerWidth;

                // Set explicit widths on both panes
                pnrPane.style.setProperty('width', pnrWidth + 'px', 'important');
                quotePane.style.setProperty('width', quoteWidth + 'px', 'important');
            };
            
            const onMouseUp = () => {
                document.body.style.cursor = 'default';
                document.body.style.userSelect = 'auto';

                // flex 속성 복원 (width는 유지)
                pnrPane.style.flex = '0 0 auto';  // width 기반으로 고정 크기 유지
                quotePane.style.flex = '0 0 auto'; // width 기반으로 고정 크기 유지
                
                // width는 제거하지 않고 유지 (다음 리사이즈를 위해 필요)
                // pnrPane.style.removeProperty('width');  // 주석 처리
                // quotePane.style.removeProperty('width'); // 주석 처리

                document.removeEventListener('mousemove', onMouseMove);
                document.removeEventListener('mouseup', onMouseUp);
            };

            document.addEventListener('mousemove', onMouseMove);
            document.addEventListener('mouseup', onMouseUp);
        }
    });

    document.addEventListener('keydown', (event) => {
        if (event.target.matches('input, textarea')) return;
        if (!event.shiftKey && !event.ctrlKey && !event.altKey) {
            switch (event.code) {
                case 'F2': event.preventDefault(); document.getElementById('saveBtn').click(); break;
                case 'F3': event.preventDefault(); document.getElementById('saveAsBtn').click(); break;
                case 'F4': event.preventDefault(); loadFile(); break;
            }
        }
        if (event.shiftKey) {
            switch (event.code) {
                case 'KeyY': event.preventDefault(); document.getElementById('recentFilesBtn')?.click(); break;
                case 'KeyN': event.preventDefault(); document.getElementById('newWindowBtn').click(); break;
            }
        }
    });
    
    // 초기 로드 시 워크스페이스 이벤트 리스너 바인딩
    rebindWorkspaceEventListeners();
}

document.addEventListener('DOMContentLoaded', () => {
    initDB();
    setupGdsMultiChannelReceiver();

    recentFilesModal = document.getElementById('recentFilesModal');
    recentFileSearchInput = document.getElementById('recentFileSearchInput');
    recentFileListUl = document.getElementById('recentFileList');
    loadingRecentFileListMsg = document.getElementById('loadingRecentFileListMsg');
    cancelRecentFilesModalButton = document.getElementById('cancelRecentFilesModalButton');
    closeRecentFilesModalButton = document.getElementById('closeRecentFilesModalButton');
    
    const urlParams = new URLSearchParams(window.location.search);
    const loadDataKey = urlParams.get('loadDataKey');
    
    if (loadDataKey) {
        const restoredDataJSON = sessionStorage.getItem(loadDataKey);
        sessionStorage.removeItem(loadDataKey);
        const newUrl = new URL(window.location.href);
        newUrl.searchParams.delete('loadDataKey');
        history.replaceState({}, '', newUrl);
        if (restoredDataJSON) {
            try {
                const restoredData = JSON.parse(restoredDataJSON);
                restoreState(restoredData);
            } catch(e) { console.error("세션 데이터 파싱 실패:", e); initializeNewSession(); }
        } else { 
            // 파일 탭 시스템 초기화
            initializeNewSession();
        }
    } else {
        const restoredDataScript = document.getElementById('restored-data');
        let restoredData = null;
        if (restoredDataScript && restoredDataScript.textContent.trim()) {
            try { restoredData = JSON.parse(restoredDataScript.textContent); }
            catch (e) { console.error("저장 데이터 파싱 실패:", e); restoredData = null; }
        }
        if (restoredData) { restoreState(restoredData); } 
        else if (!restoreFromAutosaveIfAvailable()) { initializeNewSession(); }
    }
    setupEventListeners();

    window.addEventListener('pagehide', saveAutosaveSnapshot);

    // 페이지 이탈 시 저장되지 않은 변경사항 경고 (자동 임시저장 병행)
    window.addEventListener('beforeunload', function(e) {
        saveAutosaveSnapshot();
        var hasUnsaved = false;
        filesManager.forEach(function(s) { if (s.dirty) hasUnsaved = true; });
        if (hasUnsaved) {
            e.preventDefault();
            e.returnValue = '';
        }
    });

    // 기존 요소들에 툴팁 추가
    setTimeout(() => {
        addTooltipsToExistingElements();
    }, 100);
});

// 기존 요소들에 툴팁 추가하는 함수
function addTooltipsToExistingElements() {
    // 비용 행 라벨들
    document.querySelectorAll('.cost-row-label-span:not([title])').forEach(el => {
        el.setAttribute('title', '더블클릭하여 수정 가능');
    });
    
    // 인원 타입 이름들
    document.querySelectorAll('.person-type-name-span:not([title])').forEach(el => {
        el.setAttribute('title', '더블클릭하여 수정 가능');
    });
    
    // 인원 수들
    document.querySelectorAll('.person-count-span:not([title])').forEach(el => {
        el.setAttribute('title', '더블클릭하여 수정 가능');
    });
    
    // 동적 행 라벨들
    document.querySelectorAll('.dynamic-row-label-span:not([title])').forEach(el => {
        el.setAttribute('title', '더블클릭하여 수정 가능');
    });
    
    // PNR 제목
    document.querySelectorAll('.pnr-title-span:not([title])').forEach(el => {
        el.setAttribute('title', '더블클릭하여 수정 가능');
    });
    
    // 견적 그룹 탭들
    document.querySelectorAll('.quote-tab span:not([title])').forEach(el => {
        el.setAttribute('title', '더블클릭하여 수정 가능');
    });
}
