// Lucian UX/UI Prompt #070 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#070
// Lucian UX/UI Prompt #008 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#008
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
})();
