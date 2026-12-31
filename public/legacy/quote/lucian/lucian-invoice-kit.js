// Lucian UX/UI Prompt #070 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#070
// Lucian UX/UI Prompt #008 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#008
// Lucian UX/UI Prompt #046 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#046
(function () {
  'use strict';

  /* ---------- #070 겹쳐 쌓이는 토스트 ---------- */
  var host = document.createElement('div');
  host.className = 'ux u070-host';
  host.innerHTML = '<div class="u070-zone" role="region" aria-label="알림" tabindex="-1"><div class="u070-live" aria-live="polite"></div></div>';
  document.body.appendChild(host);

  var zone = host.querySelector('.u070-zone');
  var live = host.querySelector('.u070-live');
  var ICON = {
    ok: '<svg viewBox="0 0 18 18"><path d="M4 9.4l3.2 3.2L14 5.6"/></svg>',
    err: '<svg viewBox="0 0 18 18"><path d="M9 5v5M9 13h.01"/></svg>',
    info: '<svg viewBox="0 0 18 18"><path d="M3.5 4.5h11v7h-6l-3 2.5v-2.5h-2z"/></svg>'
  };
  var COLOR = { ok: 'var(--ux-mint)', err: 'var(--ux-danger)', info: 'var(--ux-accent)' };
  var list = [];
  var openStack = false;
  var DUR = 3600;
  var seq = 0;

  function layoutToasts() {
    var acc = 0;
    list.forEach(function (t, i) {
      var el = t.el;
      el.classList.toggle('back', !openStack && i > 0);
      if (openStack) {
        el.style.setProperty('--y', -acc + 'px');
        el.style.setProperty('--s', 1);
        el.style.setProperty('--o', 1);
        acc += el.offsetHeight + 8;
      } else {
        el.style.setProperty('--y', -(i * 12) + 'px');
        el.style.setProperty('--s', (1 - i * 0.06).toFixed(2));
        el.style.setProperty('--o', i > 2 ? 0 : 1);
      }
      el.style.zIndex = 50 - i;
      el.inert = !openStack && i > 0;
    });
  }

  function removeToast(t, dir) {
    var i = list.indexOf(t);
    if (i < 0) return;
    list.splice(i, 1);
    t.el.classList.add('leave');
    if (dir) {
      t.el.style.setProperty('--dir', dir);
      t.el.classList.add('side');
    }
    setTimeout(function () { t.el.remove(); }, 450);
    layoutToasts();
  }

  function pushToast(message, isError) {
    var kind = isError ? 'err' : 'ok';
    var el = document.createElement('div');
    el.className = 'u070-t enter';
    el.style.setProperty('--c', COLOR[kind]);
    el.setAttribute('role', isError ? 'alert' : 'status');
    el.innerHTML =
      '<span class="u070-ic" aria-hidden="true">' + ICON[kind] + '</span>' +
      '<span class="u070-tx"><b></b></span>' +
      '<button class="u070-x" type="button" aria-label="알림 닫기"><svg viewBox="0 0 14 14"><path d="M3.5 3.5l7 7M10.5 3.5l-7 7"/></svg></button>' +
      '<span class="u070-bar" aria-hidden="true"></span>';
    el.querySelector('b').textContent = String(message || '');

    var t = { el: el, left: isError ? 5000 : DUR, id: ++seq };
    zone.appendChild(el);
    list.unshift(t);
    if (list.length > 5) removeToast(list[list.length - 1]);
    void el.offsetWidth;
    el.classList.remove('enter');
    layoutToasts();
    live.textContent = String(message || '');

    el.querySelector('.u070-x').addEventListener('click', function () { removeToast(t); });
    var sx = 0, dx = 0, down = false;
    el.addEventListener('pointerdown', function (e) {
      if (e.target.closest('button')) return;
      down = true; sx = e.clientX; dx = 0;
      el.setPointerCapture(e.pointerId);
      el.classList.add('drag');
    });
    el.addEventListener('pointermove', function (e) {
      if (!down) return;
      dx = e.clientX - sx;
      el.style.setProperty('--dx', dx + 'px');
      el.style.setProperty('--o', Math.max(0.2, 1 - Math.abs(dx) / 260));
    });
    var end = function () {
      if (!down) return;
      down = false;
      el.classList.remove('drag');
      if (Math.abs(dx) > 90) removeToast(t, dx > 0 ? 1 : -1);
      else { el.style.setProperty('--dx', '0px'); layoutToasts(); }
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }

  var lastNow = performance.now();
  (function loop(now) {
    var dt = now - lastNow;
    lastNow = now;
    if (!openStack) {
      list.slice().forEach(function (t, i) {
        if (i > 0) return;
        t.left -= dt;
        t.el.style.setProperty('--left', Math.max(0, t.left / DUR).toFixed(3));
        if (t.left <= 0) removeToast(t);
      });
    }
    requestAnimationFrame(loop);
  })(lastNow);

  function setOpenStack(v) { if (openStack === v) return; openStack = v; layoutToasts(); }
  zone.addEventListener('pointerenter', function (e) { if (e.pointerType === 'mouse') setOpenStack(true); });
  zone.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse' && !zone.contains(document.activeElement)) setOpenStack(false); });
  zone.addEventListener('focusin', function () { setOpenStack(true); });
  zone.addEventListener('focusout', function (e) { if (!zone.contains(e.relatedTarget)) setOpenStack(false); });
  zone.addEventListener('click', function (e) { if (!e.target.closest('button') && list.length > 1) setOpenStack(!openStack); });

  window.LucianToast = { push: pushToast };

  /* ---------- #008 복사 버튼 체크 전환 ---------- */
  var lastCopyButton = null;
  document.addEventListener('click', function (e) {
    var btn = e.target && e.target.closest ? e.target.closest('button') : null;
    if (!btn) return;
    var text = (btn.textContent || '') + ' ' + (btn.title || '') + ' ' + (btn.id || '');
    if (/복사|copy/i.test(text)) lastCopyButton = btn;
  }, true);

  function pulseCopyButton(targetBtn) {
    var btn = targetBtn || lastCopyButton;
    if (!btn || !btn.isConnected) return;
    btn.classList.remove('u008-copied');
    void btn.offsetWidth;
    btn.classList.add('u008-copied');
    clearTimeout(btn._u008Timer);
    btn._u008Timer = setTimeout(function () { btn.classList.remove('u008-copied'); }, 1400);

    var rect = btn.getBoundingClientRect();
    var tip = document.createElement('div');
    tip.className = 'ux u008-float-tip';
    tip.setAttribute('role', 'status');
    tip.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5.5 12.5l4.2 4.2L18.5 8"/></svg><span>복사됨</span>';
    tip.style.left = Math.max(48, Math.min(window.innerWidth - 48, rect.left + rect.width / 2)) + 'px';
    tip.style.top = Math.max(24, rect.top) + 'px';
    document.body.appendChild(tip);
    requestAnimationFrame(function () { tip.classList.add('show'); });
    setTimeout(function () {
      tip.classList.remove('show');
      setTimeout(function () { tip.remove(); }, 300);
    }, 1250);
  }

  window.LucianCopy = { pulse: pulseCopyButton };

  /* ---------- #046 커맨드 팔레트 ---------- */
  var backdrop = document.createElement('div');
  backdrop.className = 'ux u046-backdrop';
  backdrop.hidden = true;
  backdrop.innerHTML =
    '<div class="u046" role="dialog" aria-modal="true" aria-label="빠른 명령 팔레트">' +
      '<div class="u046-pal">' +
        '<label class="u046-field">' +
          '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>' +
          '<input class="u046-in" type="text" role="combobox" aria-expanded="true" aria-autocomplete="list" autocomplete="off" spellcheck="false" placeholder="저장, 최근 파일, DB 관리, GDS 파서 검색…" aria-label="명령 검색">' +
          '<kbd class="u046-kbd">esc</kbd>' +
        '</label>' +
        '<div class="u046-body"><span class="u046-hl" aria-hidden="true"></span><ul class="u046-list" role="listbox" aria-label="명령"></ul></div>' +
        '<div class="u046-foot" aria-hidden="true"><span><kbd class="u046-kbd">↑↓</kbd>이동</span><span><kbd class="u046-kbd">↵</kbd>실행</span><span><kbd class="u046-kbd">esc</kbd>닫기</span></div>' +
      '</div>' +
    '</div>';
  document.body.appendChild(backdrop);

  var palInput = backdrop.querySelector('.u046-in');
  var palList = backdrop.querySelector('.u046-list');
  var palHl = backdrop.querySelector('.u046-hl');
  var palBody = backdrop.querySelector('.u046-body');
  var P_ICONS = {
    doc: '<path d="M7 3.5h7l4 4V20a.5.5 0 0 1-.5.5h-10A.5.5 0 0 1 7 20z"/><path d="M14 3.5v4h4"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    out: '<path d="M12 15V4M8 8l4-4 4 4M5 14v5a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-5"/>',
    db: '<ellipse cx="12" cy="6" rx="7" ry="2.8"/><path d="M5 6v6c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8V6M5 12v6c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8v-6"/>',
    copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="2.5"/><path d="M15.5 8.5V6.5a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2"/>'
  };

  function clickById(id) {
    var el = document.getElementById(id);
    if (el) el.click();
  }
  function clickByText(pattern) {
    var btns = Array.prototype.slice.call(document.querySelectorAll('button'));
    var found = btns.find(function (b) { return pattern.test(b.textContent || ''); });
    if (found) found.click();
  }

  function getCommands() {
    var cmds = [
      { g: '파일 · 저장', n: '견적 저장', kw: 'save', ic: 'doc', c: 'linear-gradient(140deg,#4f46e5,#6366f1)', k: 'F2', run: function () { clickById('saveBtn'); } },
      { g: '파일 · 저장', n: '다른 이름으로 저장', kw: 'save as export', ic: 'out', k: 'F3', run: function () { clickById('saveAsBtn'); } },
      { g: '파일 · 저장', n: '견적 불러오기', kw: 'load open', ic: 'doc', k: 'F4', run: function () { var l = document.querySelector('label[for="loadFile"]'); if (l) l.click(); } },
      { g: '파일 · 저장', n: '최근 파일 열기', kw: 'recent history', ic: 'doc', k: 'Shift Y', run: function () { clickById('recentFilesBtn'); } },
      { g: '파일 · 저장', n: '새 파일 탭 추가', kw: 'new tab', ic: 'plus', run: function () { clickById('newFileTabBtn'); } },
      { g: '파일 · 저장', n: '새 창 열기', kw: 'new window', ic: 'plus', k: 'Shift N', run: function () { clickById('newWindowBtn'); } },
      { g: '빠른 작업', n: '고객 연락처 추가', kw: 'customer contact', ic: 'plus', c: 'linear-gradient(140deg,#10b981,#0ea5e9)', run: function () { clickById('addCustomerBtn'); } },
      { g: '빠른 작업', n: '현재 메모 복사', kw: 'copy memo', ic: 'copy', run: function () { clickById('copyMemoBtn'); } },
      { g: '빠른 작업', n: 'GDS 스케줄 파서 열기', kw: 'gds flight parser', ic: 'out', run: function () { if (typeof window.openGdsParserWindow === 'function') window.openGdsParserWindow(); } },
      { g: '빠른 작업', n: '사용 매뉴얼 열기', kw: 'manual help', ic: 'doc', run: function () { window.open('./manual/index.html', '_blank', 'noopener'); } }
    ];
    if (window.LocalInvoiceTools) {
      cmds.unshift({ g: '로컬 · DB', n: '로컬 즉시저장', kw: 'local save ctrl s', ic: 'doc', c: 'linear-gradient(140deg,#10b981,#059669)', k: 'Ctrl S', run: function () { window.LocalInvoiceTools.quickSave(false); } });
      cmds.push({ g: '로컬 · DB', n: '로컬 견적 보관함 열기', kw: 'local quotes archive', ic: 'db', run: function () { window.LocalInvoiceTools.openVault(); } });
      cmds.push({ g: '로컬 · DB', n: '통합 DB 관리 열기', kw: 'database hotel attraction', ic: 'db', c: 'linear-gradient(140deg,#f59e0b,#ea580c)', run: function () { window.LocalInvoiceTools.openDbManager(); } });
      cmds.push({ g: '로컬 · DB', n: 'Firebase 동기화', kw: 'sync firebase', ic: 'db', run: function () { window.LocalInvoiceTools.syncFirebase(); } });
      cmds.push({ g: '로컬 · DB', n: '로컬 저장폴더 열기', kw: 'folder explorer', ic: 'out', run: function () { window.LocalInvoiceTools.openFolder(); } });
    }
    return cmds;
  }

  var palOpts = [];
  var palCmds = [];
  var palAct = 0;

  function escHtml(s) {
    return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; });
  }
  function hitText(name, q) {
    if (!q) return escHtml(name);
    var i = name.toLowerCase().indexOf(q);
    if (i < 0) return escHtml(name);
    return escHtml(name.slice(0, i)) + '<mark>' + escHtml(name.slice(i, i + q.length)) + '</mark>' + escHtml(name.slice(i + q.length));
  }

  function markPal(i, instant) {
    if (!palOpts.length) { palHl.style.opacity = '0'; return; }
    palAct = (i + palOpts.length) % palOpts.length;
    palOpts.forEach(function (o, k) { o.setAttribute('aria-selected', String(k === palAct)); });
    if (instant) palHl.style.transition = 'none';
    var o = palOpts[palAct], top = o.offsetTop + 6;
    palHl.style.opacity = '1';
    palHl.style.setProperty('--y', top + 'px');
    if (instant) { void palHl.offsetWidth; palHl.style.transition = ''; }
    if (top + o.offsetHeight > palBody.scrollTop + palBody.clientHeight) {
      palBody.scrollTo({ top: top + o.offsetHeight - palBody.clientHeight + 6, behavior: instant ? 'auto' : 'smooth' });
    } else if (top < palBody.scrollTop + 30) {
      palBody.scrollTo({ top: palAct === 0 ? 0 : top - 30, behavior: instant ? 'auto' : 'smooth' });
    }
  }

  function renderPal() {
    var q = palInput.value.trim().toLowerCase();
    palCmds = getCommands().filter(function (d) {
      return !q || d.n.toLowerCase().indexOf(q) >= 0 || (d.kw || '').toLowerCase().indexOf(q) >= 0 || d.g.toLowerCase().indexOf(q) >= 0;
    });
    var html = '', g = '', n = 0;
    palCmds.forEach(function (d) {
      if (d.g !== g) { g = d.g; html += '<li class="u046-g" role="presentation">' + escHtml(g) + '</li>'; }
      html += '<li class="u046-op" role="option" aria-selected="false"><span class="u046-ic' + (d.c ? '' : ' plain') + '"' + (d.c ? ' style="--c:' + d.c + '"' : '') + ' aria-hidden="true"><svg viewBox="0 0 24 24">' + P_ICONS[d.ic] + '</svg></span><span>' + hitText(d.n, q) + '</span>' + (d.k ? '<kbd class="u046-kbd">' + escHtml(d.k) + '</kbd>' : '') + '</li>';
      n++;
    });
    if (!n) html = '<li class="u046-empty" role="presentation"><b>‘' + escHtml(palInput.value.trim()) + '’ 결과가 없어요</b>다른 키워드로 찾아보세요</li>';
    palList.innerHTML = html;
    palOpts = Array.prototype.slice.call(palList.querySelectorAll('.u046-op'));
    palOpts.forEach(function (o, i) {
      o.addEventListener('pointermove', function () { if (palAct !== i) markPal(i); });
      o.addEventListener('click', function () { markPal(i); runPal(); });
    });
    markPal(0, true);
  }

  function openPal() {
    backdrop.hidden = false;
    palInput.value = '';
    renderPal();
    requestAnimationFrame(function () { palInput.focus(); });
  }
  function closePal() {
    backdrop.hidden = true;
    palInput.blur();
  }
  function runPal() {
    var cmd = palCmds[palAct];
    if (!cmd) return;
    closePal();
    cmd.run();
  }

  palInput.addEventListener('input', renderPal);
  palInput.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); markPal(palAct + (e.key === 'ArrowDown' ? 1 : -1)); }
    else if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); runPal(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePal(); }
  });
  backdrop.addEventListener('mousedown', function (e) { if (e.target === backdrop) closePal(); });
  document.addEventListener('keydown', function (e) {
    if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) {
      e.preventDefault();
      if (backdrop.hidden) openPal();
      else closePal();
    }
  });

  // 헤더에 빠른 실행(Ctrl+K) 트리거 버튼 연결
  var headerActions = document.querySelector('#workspace header > div:last-child');
  if (headerActions && !document.getElementById('lucianPaletteBtn')) {
    var trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.id = 'lucianPaletteBtn';
    trigger.className = 'ux u046-trigger';
    trigger.title = '빠른 명령 팔레트 (Ctrl+K)';
    trigger.innerHTML = '<span>빠른 실행</span><kbd>Ctrl K</kbd>';
    trigger.addEventListener('click', openPal);
    headerActions.insertBefore(trigger, headerActions.firstChild);
  }

  window.LucianPalette = { open: openPal, close: closePal };
})();
