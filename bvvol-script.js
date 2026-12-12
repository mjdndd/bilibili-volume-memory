// ==UserScript==
// @name         B站精确音量（每视频独立记忆）
// @namespace    https://local/bvvol
// @version      1.0.2
// @description  默认音量 22；按 BV 号分别记忆每个视频的音量；1% 精确步进，想调 11 / 22 / 66 都能一次到位
// @author       local
// @match        https://www.bilibili.com/video/*
// @match        https://www.bilibili.com/list/*
// @match        https://www.bilibili.com/bangumi/play/*
// @match        https://www.bilibili.com/festival/*
// @match        https://www.bilibili.com/medialist/play/*
// @icon         https://www.bilibili.com/favicon.ico
// @grant        GM_getValue
// @grant        GM_setValue
// @run-at       document-idle
// @noframes
// ==/UserScript==

(function () {
  'use strict';

  var STORE_KEY = 'bvvol_v1';
  var DEFAULT_VOL = 22;

  /* ---------------- 存储 ---------------- */
  function loadCfg() {
    var raw = null;
    try {
      raw = (typeof GM_getValue === 'function') ? GM_getValue(STORE_KEY, '') : localStorage.getItem(STORE_KEY);
    } catch (e) { raw = null; }
    var o = null;
    if (raw) {
      try { o = (typeof raw === 'string') ? JSON.parse(raw) : raw; } catch (e2) { o = null; }
    }
    if (!o || typeof o !== 'object') o = {};
    if (typeof o.def !== 'number') o.def = DEFAULT_VOL;
    if (!o.map || typeof o.map !== 'object') o.map = {};
    if (!o.pos || typeof o.pos !== 'object' || typeof o.pos.x !== 'number' || typeof o.pos.y !== 'number') o.pos = null;
    return o;
  }

  function saveCfg() {
    try {
      var s = JSON.stringify(cfg);
      if (typeof GM_setValue === 'function') GM_setValue(STORE_KEY, s);
      else localStorage.setItem(STORE_KEY, s);
    } catch (e) {}
  }

  var cfg = loadCfg();
  var target = cfg.def;      // 当前目标音量，0-100 整数
  var curKey = null;         // 当前视频标识
  var gestureAt = 0;         // 最近一次用户操作时间，用来区分"人调的"和"B站自己写的"
  var applying = false;      // 自己写 volume 时不当作"用户操作"
  var saveTimer = 0;
  var boundVideo = null;
  var lastHref = '';

  /* ---------------- 视频标识 ---------------- */
  function videoKey() {
    var p = location.pathname;
    var m = p.match(/\/video\/(BV[0-9A-Za-z]{10})/);
    if (m) {
      var pg = new URLSearchParams(location.search).get('p');
      return (pg && pg !== '1') ? (m[1] + '_p' + pg) : m[1];
    }
    m = p.match(/\/bangumi\/play\/((?:ep|ss)\d+)/);
    if (m) return m[1];
    var bv = new URLSearchParams(location.search).get('bvid');
    if (bv) return bv;
    return p + location.search;
  }

  function pickVolume(key) {
    if (key && Object.prototype.hasOwnProperty.call(cfg.map, key)) return cfg.map[key];
    return cfg.def;
  }

  function hasMemory(key) {
    return !!(key && Object.prototype.hasOwnProperty.call(cfg.map, key));
  }

  /* ---------------- 音量操作 ---------------- */
  // 只认"真正在播的那个大播放器"，首页小窗预览、广告位的小视频都不算
  function mainVideo() {
    var list = document.querySelectorAll('video');
    var best = null, bestArea = 0;
    for (var i = 0; i < list.length; i++) {
      var v = list[i];
      var w = v.offsetWidth, h = v.offsetHeight;
      if (w < 240 || h < 135) continue;
      if (!(v.currentSrc || v.src)) continue;
      var area = w * h;
      if (area > bestArea) { bestArea = area; best = v; }
    }
    return best;
  }

  function getVideo() {
    var mv = mainVideo();
    if (mv) return mv;
    var list = document.querySelectorAll('video');
    for (var i = 0; i < list.length; i++) {
      if (list[i].currentSrc || list[i].readyState > 0) return list[i];
    }
    return list[0] || null;
  }

  function applyVolume(video, pct) {
    if (!video) return;
    var v = Math.min(1, Math.max(0, pct / 100));
    applying = true;
    try {
      if (Math.abs(video.volume - v) > 0.0005) video.volume = v;
    } catch (e) {}
    applying = false;
  }

  function setVolume(pct, save) {
    pct = Math.max(0, Math.min(100, Math.round(pct)));
    target = pct;
    applyVolume(getVideo(), pct);
    if (save !== false && curKey) {
      cfg.map[curKey] = pct;
      saveCfg();
    }
    render();
  }

  /* ---------------- 绑定与监听 ---------------- */
  function onUserVolume() {
    if (applying) return;
    // 1.5 秒内没有任何点击/按键，说明这次改动是 B站播放器自己写的，忽略，交给 tick 覆盖
    if (Date.now() - gestureAt > 1500) return;
    var pct = Math.round((boundVideo ? boundVideo.volume : target / 100) * 100);
    if (pct === target) return;
    target = pct;
    if (curKey) {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(function () {
        if (curKey) { cfg.map[curKey] = target; saveCfg(); }
        render();
      }, 400);
    }
    render();
  }

  function bind(video) {
    if (!video || boundVideo === video) return;
    if (boundVideo) {
      try { boundVideo.removeEventListener('volumechange', onUserVolume); } catch (e) {}
    }
    boundVideo = video;
    try {
      video.addEventListener('volumechange', onUserVolume);
      video.addEventListener('play', function () { applyVolume(video, target); });
    } catch (e) {}
    if (Math.abs(video.volume * 100 - target) > 0.5) applyVolume(video, target);
  }

  /* ---------------- 路由 ---------------- */
  function route() {
    var key = videoKey();
    if (key === curKey) return;
    curKey = key;
    target = pickVolume(key);
    var v0 = getVideo();
    if (v0) { bind(v0); applyVolume(v0, target); }
    render();
  }

  function tick() {
    var v = getVideo();
    if (v) {
      bind(v);
      // 用户刚动过手（拖滑块/按方向键）的 1.2 秒内不抢，避免和手动调节打架
      if (Date.now() - gestureAt > 1200 && Math.abs(v.volume * 100 - target) > 0.5) {
        applyVolume(v, target);
      }
    }
    if (location.href !== lastHref) {
      lastHref = location.href;
      route();
    }
    syncVisibility();
  }

  // 只有当页面上真的有一个够大的播放器时才显示面板；首页、列表页一律不显示
  function isPlayerPage() {
    var p = (location.pathname + location.hash + location.search).toLowerCase();
    return p.indexOf('player') >= 0 || p.indexOf('/video/') >= 0 ||
      p.indexOf('bangumi') >= 0 || p.indexOf('/list/') >= 0 ||
      p.indexOf('medialist') >= 0 || p.indexOf('festival') >= 0;
  }

  function panelShouldShow() {
    var v = mainVideo();
    if (!v) return false;
    var r = v.getBoundingClientRect();
    if (r.width < 240 || r.height < 135) return false;
    // 必须和视口有交集，避免被拖到"看不见的地方"或隐藏容器里
    var intersects = r.bottom > 20 && r.top < window.innerHeight - 20 &&
      r.right > 40 && r.left < window.innerWidth - 20;
    if (!intersects) return false;
    // 播放页直接放行；非播放页只有在放长视频时才认（排除首页的广告/预览小视频）
    if (isPlayerPage()) return true;
    return isFinite(v.duration) && v.duration >= 120;
  }

  function syncVisibility() {
    if (!panel) return;
    var show = panelShouldShow() && !document.fullscreenElement;
    var d = show ? 'block' : 'none';
    if (panel.style.display !== d) panel.style.display = d;
  }

  /* ---------------- 面板 ---------------- */
  var panel = null, nowEl = null, inputEl = null, defEl = null, tipEl = null, bodyEl = null, headEl = null;
  var BTN_CSS = 'flex:1;background:#2a2a30;border:1px solid #444;color:#fff;border-radius:4px;padding:3px 0;cursor:pointer;font-size:12px;';
  var NUM_CSS = 'width:48px;text-align:center;background:#2a2a30;border:1px solid #444;color:#fff;border-radius:4px;padding:2px;font-size:12px;';

  function mk(tag, css, text) {
    var e = document.createElement(tag);
    if (css) e.style.cssText = css;
    if (text != null) e.textContent = text;
    return e;
  }

  // 把面板放到 (x, y)，并夹在可视区域内
  function placePanel(x, y) {
    if (!panel) return;
    var w = panel.offsetWidth || 176;
    var h = panel.offsetHeight || 120;
    var maxX = Math.max(4, window.innerWidth - w - 4);
    var maxY = Math.max(4, window.innerHeight - h - 4);
    x = Math.max(4, Math.min(maxX, Math.round(x)));
    y = Math.max(4, Math.min(maxY, Math.round(y)));
    panel.style.right = 'auto';
    panel.style.bottom = 'auto';
    panel.style.left = x + 'px';
    panel.style.top = y + 'px';
  }

  // 按住标题栏拖动，松手记住位置；move/up 挂在 window 上，避免指针捕获异常导致拖不动
  function bindDrag() {
    if (!headEl || headEl.getAttribute('data-drag') === '1') return;
    headEl.setAttribute('data-drag', '1');
    var dragging = false, sx = 0, sy = 0, ox = 0, oy = 0;

    function onDown(e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      var t = e.target;
      if (t && (t.id === 'bvvol-min' || (t.closest && t.closest('#bvvol-min')))) return;
      var r = panel.getBoundingClientRect();
      dragging = true;
      sx = e.clientX; sy = e.clientY; ox = r.left; oy = r.top;
      try { headEl.setPointerCapture(e.pointerId); } catch (er) {}
      e.preventDefault();
      e.stopPropagation();
    }
    function onMove(e) {
      if (!dragging) return;
      placePanel(ox + (e.clientX - sx), oy + (e.clientY - sy));
      e.preventDefault();
    }
    function onUp() {
      if (!dragging) return;
      dragging = false;
      var r = panel.getBoundingClientRect();
      cfg.pos = { x: Math.round(r.left), y: Math.round(r.top) };
      saveCfg();
    }
    headEl.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    window.addEventListener('resize', function () {
      if (cfg.pos && panel) placePanel(cfg.pos.x, cfg.pos.y);
    });
  }

  function buildPanel() {
    var existing = document.getElementById('bvvol-panel');
    if (existing) { panel = existing; }
    if (!panel || !document.body.contains(panel)) {
      document.querySelectorAll('#bvvol-panel').forEach(function (x) {
        if (x !== panel) x.remove();
      });
      panel = document.createElement('div');
      panel.id = 'bvvol-panel';
      panel.style.cssText = 'position:fixed;right:16px;bottom:120px;z-index:2147483000;background:rgba(24,24,27,.94);color:#fff;' +
        'font:12px/1.5 -apple-system,"Segoe UI","Microsoft YaHei",sans-serif;border-radius:10px;padding:9px 11px;' +
        'box-shadow:0 6px 20px rgba(0,0,0,.4);user-select:none;width:176px;display:none;' +
        '-webkit-app-region:no-drag;pointer-events:auto;';

      var head = mk('div', 'display:flex;justify-content:space-between;align-items:center;margin-bottom:7px;cursor:move;touch-action:none;-webkit-app-region:no-drag;');
      head.id = 'bvvol-head';
      head.title = '按住拖动';
      var title = mk('span', 'font-weight:600;', '音量 ');
      var now = mk('b', 'color:#00aeec;', '--');
      now.id = 'bvvol-now';
      title.appendChild(now);
      var minBtn = mk('span', 'cursor:pointer;opacity:.55;padding:0 3px;font-size:13px;min-width:16px;text-align:center;-webkit-app-region:no-drag;', '—');
      minBtn.id = 'bvvol-min';
      head.appendChild(title);
      head.appendChild(minBtn);

      var bodyDiv = mk('div', '');
      bodyDiv.id = 'bvvol-body';

      var row1 = mk('div', 'display:flex;gap:4px;margin-bottom:7px;');
      var stepBtn = function (label, d) {
        var b = mk('button', BTN_CSS, label);
        b.setAttribute('data-d', String(d));
        return b;
      };
      var numInput = mk('input', NUM_CSS);
      numInput.id = 'bvvol-input';
      numInput.type = 'number';
      numInput.min = '0';
      numInput.max = '100';
      numInput.step = '1';
      row1.appendChild(stepBtn('-5', -5));
      row1.appendChild(stepBtn('-1', -1));
      row1.appendChild(numInput);
      row1.appendChild(stepBtn('+1', 1));
      row1.appendChild(stepBtn('+5', 5));

      var row2 = mk('div', 'display:flex;gap:4px;align-items:center;');
      row2.appendChild(mk('span', 'opacity:.65;', '默认'));
      var defInput = mk('input', NUM_CSS);
      defInput.id = 'bvvol-def';
      defInput.type = 'number';
      defInput.min = '0';
      defInput.max = '100';
      defInput.step = '1';
      row2.appendChild(defInput);
      var saveBtn = mk('button', BTN_CSS, '设为默认');
      saveBtn.id = 'bvvol-defsave';
      row2.appendChild(saveBtn);

      var tip = mk('div', 'margin-top:7px;opacity:.5;font-size:11px;', 'Alt+↑/↓ 微调 1%，加 Shift 调 5%');
      tip.id = 'bvvol-tip';

      bodyDiv.appendChild(row1);
      bodyDiv.appendChild(row2);
      bodyDiv.appendChild(tip);
      panel.appendChild(head);
      panel.appendChild(bodyDiv);
      document.body.appendChild(panel);
      if (cfg.pos) placePanel(cfg.pos.x, cfg.pos.y);
      bindDrag();
    }
    nowEl = panel.querySelector('#bvvol-now');
    headEl = panel.querySelector('#bvvol-head');
    bindDrag();
    inputEl = panel.querySelector('#bvvol-input');
    defEl = panel.querySelector('#bvvol-def');
    tipEl = panel.querySelector('#bvvol-tip');
    bodyEl = panel.querySelector('#bvvol-body');

    panel.querySelectorAll('button[data-d]').forEach(function (b) {
      if (b.getAttribute('data-bound')) return;
      b.setAttribute('data-bound', '1');
      b.addEventListener('click', function () { setVolume(target + parseInt(b.getAttribute('data-d'), 10)); });
    });

    inputEl.addEventListener('change', function () {
      var v = parseInt(inputEl.value, 10);
      if (!isNaN(v)) setVolume(v);
    });
    inputEl.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); inputEl.blur(); }
      e.stopPropagation();
    });

    var saveBtn = panel.querySelector('#bvvol-defsave');
    if (saveBtn && !saveBtn.getAttribute('data-bound')) {
      saveBtn.setAttribute('data-bound', '1');
      saveBtn.addEventListener('click', function () {
        var v = parseInt(defEl.value, 10);
        if (isNaN(v)) return;
        cfg.def = Math.max(0, Math.min(100, v));
        saveCfg();
        render();
      });
    }
    defEl.addEventListener('keydown', function (e) { e.stopPropagation(); });

    var minBtn = panel.querySelector('#bvvol-min');
    if (minBtn && !minBtn.getAttribute('data-bound')) {
      minBtn.setAttribute('data-bound', '1');
      minBtn.addEventListener('pointerdown', function (e) {
        e.stopPropagation();
        e.preventDefault();
      });
      minBtn.addEventListener('click', function () {
        var hidden = bodyEl.style.display === 'none';
        bodyEl.style.display = hidden ? 'block' : 'none';
        minBtn.textContent = hidden ? '—' : '+';
      });
    }

    document.addEventListener('fullscreenchange', function () {
      syncVisibility();
    });
    syncVisibility();
  }

  function render() {
    if (!panel || !nowEl) return;
    nowEl.textContent = target + '%';
    if (document.activeElement !== inputEl) inputEl.value = target;
    if (document.activeElement !== defEl) defEl.value = cfg.def;
    if (tipEl) {
      if (!curKey) tipEl.textContent = 'Alt+↑/↓ 微调 1%，加 Shift 调 5%';
      else if (hasMemory(curKey)) tipEl.textContent = '本视频已记忆 ' + cfg.map[curKey] + '%';
      else tipEl.textContent = '新视频 · 默认 ' + cfg.def + '%';
    }
  }

  /* ---------------- 快捷键 ---------------- */
  // 记录用户操作时间，用于区分手动调节与播放器自身的写入
  ['pointerdown', 'keydown', 'wheel'].forEach(function (ev) {
    document.addEventListener(ev, function () { gestureAt = Date.now(); }, true);
  });

  document.addEventListener('keydown', function (e) {
    if (!e.altKey) return;
    if (e.target && /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    e.stopPropagation();
    var step = e.shiftKey ? 5 : 1;
    setVolume(target + (e.key === 'ArrowUp' ? step : -step));
  }, true);

  /* ---------------- 启动 ---------------- */
  function start() {
    buildPanel();
    route();
    tick();
    setInterval(tick, 150);

    // 播放器元素后插入时立刻接管，缩短"炸一下"的窗口
    try {
      new MutationObserver(function (muts) {
        for (var i = 0; i < muts.length; i++) {
          var added = muts[i].addedNodes;
          for (var j = 0; j < added.length; j++) {
            var n = added[j];
            if (n.nodeType === 1 && (n.tagName === 'VIDEO' || (n.querySelector && n.querySelector('video')))) {
              tick();
              return;
            }
          }
        }
      }).observe(document.body, { childList: true, subtree: true });
    } catch (e) {}

    render();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();