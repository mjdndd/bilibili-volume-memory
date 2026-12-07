'use strict';
/*
 * 哔哩哔哩桌面端 · 音量增强补丁
 * 由 index.js 启动时 require，向客户端每个页面注入 bvvol-script.js。
 * 只用 Electron 官方 API，不联网、不写文件、不改动业务逻辑。
 */
(function () {
  var electron = require('electron');
  var app = electron && electron.app;
  var fs = require('fs');
  var path = require('path');

  if (!app) return;

  var body = '';
  try {
    body = fs.readFileSync(path.join(__dirname, 'bvvol-script.js'), 'utf8')
      .replace(/\/\/\s*==UserScript==[\s\S]*?\/\/\s*==\/UserScript==/, '');
  } catch (e) {
    return;
  }
  if (!body) return;

  var CODE = '(function(){try{if(window.__bvvolLoaded)return;window.__bvvolLoaded=true;\n' +
    body + '\n}catch(e){window.__bvvolLoaded=false;}})();';

  function inject(wc) {
    try {
      if (!wc || wc.isDestroyed()) return;
      var url = wc.getURL ? wc.getURL() : '';
      if (!url || /^(devtools:|chrome-extension:|chrome:|about:)/.test(url)) return;
      var p = wc.executeJavaScript(CODE, true);
      if (p && p.catch) p.catch(function () {});
    } catch (e) {}
  }

  app.on('web-contents-created', function (event, wc) {
    try {
      wc.on('dom-ready', function () { inject(wc); });
      wc.on('did-navigate', function () { inject(wc); });
      wc.on('did-navigate-in-page', function () { inject(wc); });
    } catch (e) {}
  });

  // 兜底：如果有窗口在本模块加载前就存在，启动几秒后统一补一遍
  try {
    var wcMod = electron.webContents;
    if (wcMod && wcMod.getAllWebContents) {
      setTimeout(function () {
        try {
          wcMod.getAllWebContents().forEach(inject);
        } catch (e) {}
      }, 5000);
    }
  } catch (e) {}
})();