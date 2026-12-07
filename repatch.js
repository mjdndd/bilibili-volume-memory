'use strict';
/*
 * 哔哩哔哩桌面端 · 音量补丁自动重打工具
 * B 站更新后双击 repatch.cmd 即可，自动完成：备份 → 解包 → 注入 → 打包 → 重启。
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const cp = require('child_process');

const APP_DIRS = [
  'C:\\Program Files\\bilibili',
  'C:\\Program Files (x86)\\bilibili',
  'D:\\Program Files\\bilibili',
  'C:\\Users\\Public\\bilibili',
  'D:\\安装\\B站\\bilibili'
];
const EXE_NAME = '哔哩哔哩.exe';
const ASAR_BIN = path.join(__dirname, 'node_modules', '@electron', 'asar', 'bin', 'asar.mjs');
const UNPACK_GLOB = '**/node_modules/{@nut-tree,clipboardy}/**';

function log(s) { console.log(s); }
function die(s) { console.log('\n[失败] ' + s); process.exitCode = 1; process.exit(1); }

function findApp(argv) {
  const cands = [];
  if (argv[0] && fs.existsSync(path.join(argv[0], 'resources', 'app.asar'))) cands.push(argv[0]);
  cands.push(...APP_DIRS);
  for (const d of cands) {
    if (fs.existsSync(path.join(d, 'resources', 'app.asar'))) return d;
  }
  return null;
}

function run(args) {
  const r = cp.spawnSync(process.execPath, [ASAR_BIN].concat(args), {
    encoding: 'utf8', maxBuffer: 64 * 1024 * 1024
  });
  if (r.status !== 0) throw new Error((r.stderr || '') + (r.stdout || ''));
  return r.stdout || '';
}

function rmrf(p) {
  try { fs.rmSync(p, { recursive: true, force: true }); } catch (e) {}
}

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, ent.name), d = path.join(dst, ent.name);
    if (ent.isDirectory()) copyDir(s, d);
    else { fs.copyFileSync(s, d); }
  }
}

function main() {
  const appDir = findApp(process.argv.slice(2));
  if (!appDir) die('没找到哔哩哔哩安装目录。可以把安装目录拖到这个 cmd 上再运行。');

  const resDir = path.join(appDir, 'resources');
  const asarPath = path.join(resDir, 'app.asar');
  const exePath = path.join(appDir, EXE_NAME);
  const unpackedDir = path.join(resDir, 'app.asar.unpacked');

  log('安装目录：' + appDir);
  log('主包大小：' + (fs.statSync(asarPath).size / 1048576).toFixed(1) + ' MB  修改时间：' + fs.statSync(asarPath).mtime.toLocaleString());

  if (!fs.existsSync(ASAR_BIN)) {
    log('首次运行，正在安装打包依赖 @electron/asar ...');
    cp.spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm',
      ['install', '--omit=dev', '--no-audit', '--no-fund'],
      { cwd: __dirname, stdio: 'inherit', shell: true });
    if (!fs.existsSync(ASAR_BIN)) die('依赖安装失败，请在本目录手动执行 npm install 后重试。');
  }

  log('\n[1/6] 检查是否已经打过补丁...');
  let listing = '';
  try { listing = run(['list', asarPath]); } catch (e) { die('读取 app.asar 失败：' + e.message); }
  const force = process.argv.indexOf('--force') >= 0;
  if (listing.indexOf('bvvol-patch.js') >= 0) {
    if (!force) {
      log('当前已经是打过补丁的版本，无需重复操作。');
      log('想用更新后的脚本覆盖，加参数 --force 再运行一次。');
      log('如果面板没出现，先完全退出客户端再重新打开一次。');
      return;
    }
    log('强制重打：保留现有备份，只更新补丁文件。');
  } else {
    log('未打过补丁，开始注入。');
  }

  log('\n[2/6] 关闭哔哩哔哩...');
  try { cp.execFileSync('taskkill', ['/f', '/im', EXE_NAME], { stdio: 'ignore' }); } catch (e) {}
  try { cp.execFileSync('taskkill', ['/f', '/im', 'bilibili.exe'], { stdio: 'ignore' }); } catch (e) {}
  const wait = Date.now() + 4000;
  while (Date.now() < wait) { /* 等进程释放文件 */ }
  log('已关闭。');

  log('\n[3/6] 备份当前版本...');
  const orig = asarPath + '.orig';
  const prev = asarPath + '.orig.prev';
  if (fs.existsSync(orig) && force) {
    log('保留已有的 app.asar.orig 备份不动（它仍是未打补丁的原版）');
  } else {
    if (fs.existsSync(orig)) {
      rmrf(prev);
      fs.renameSync(orig, prev);
      log('旧的 app.asar.orig 已改名为 app.asar.orig.prev');
    }
    fs.copyFileSync(asarPath, orig);
    const unpackedOrig = unpackedDir + '.orig';
    if (fs.existsSync(unpackedDir) && !fs.existsSync(unpackedOrig)) {
      copyDir(unpackedDir, unpackedOrig);
    }
    log('备份完成：app.asar.orig');
  }

  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'bili-repatch-'));
  const srcDir = path.join(work, 'src');
  const outAsar = path.join(work, 'app.asar');
  try {
    log('\n[4/6] 解包并注入...');
    fs.mkdirSync(srcDir, { recursive: true });
    run(['extract', asarPath, srcDir]);

    const idxPath = path.join(srcDir, 'index.js');
    if (!fs.existsSync(idxPath)) die('解包后找不到 index.js，客户端结构可能变了，先别用了，把这段报错发到 issue。');
    let idx = fs.readFileSync(idxPath, 'utf8');
    if (idx.indexOf('bvvol-patch') < 0) {
      idx = "try{require('./bvvol-patch.js');}catch(e){}\n" + idx;
      fs.writeFileSync(idxPath, idx, 'utf8');
    }
    fs.copyFileSync(path.join(__dirname, 'bvvol-patch.js'), path.join(srcDir, 'bvvol-patch.js'));
    fs.copyFileSync(path.join(__dirname, 'bvvol-script.js'), path.join(srcDir, 'bvvol-script.js'));
    log('注入完成。');

    log('\n[5/6] 重新打包...');
    run(['pack', srcDir, outAsar, '--unpack', UNPACK_GLOB]);
    if (!fs.existsSync(outAsar)) die('打包失败，安装目录未改动。');
    log('打包完成：' + (fs.statSync(outAsar).size / 1048576).toFixed(1) + ' MB');
  } catch (e) {
    rmrf(work);
    die(e.message);
  }

  log('\n[6/6] 写入并启动...');
  fs.copyFileSync(outAsar, asarPath);
  const outUnpacked = path.join(work, 'app.asar.unpacked');
  if (fs.existsSync(outUnpacked)) copyDir(outUnpacked, unpackedDir);
  rmrf(work);

  try {
    cp.spawn(exePath, [], { detached: true, stdio: 'ignore', cwd: appDir }).unref();
    log('已启动客户端。看播放窗口右下角，面板在的话就成了。');
  } catch (e) {
    log('补丁已写入，但自动启动失败，手动双击 B 站图标即可。');
  }
  log('\n完成。');
}

main();