# 哔哩哔哩桌面端 · 按视频记忆的精确音量（Bilibili Precise Volume）

把「1% 精调 + 每个视频独立记忆音量」**内置进哔哩哔哩 Windows 客户端**。
正常双击 B 站图标就生效，不需要额外启动脚本，也不会在后台挂一个黑窗口。

> 只改本机已安装客户端的静态资源（`resources/app.asar`），不联网、不上传、不碰账号数据。
> 仓库内**不包含** B 站任何代码、资源或安装包，全部是本仓库自写的脚本。

---

## 一、它解决什么问题

用 B 站客户端看视频时，音量这块有三个特别烦的点：

1. **滑块步进太大**。想调 11%、22%、66% 这种值，拖半天要么 10 要么 15，永远到不了你想要的那一格。
2. **每个视频都从同一个音量开始**。这个视频声音大得炸耳朵，划到下一个声音小的又听不清，来回拖音量条。
3. **系统的音量记忆帮不上忙**。系统音量是全机一套，B 站内部音量照样每次重置，两者叠起来更乱。

这个补丁就是冲着这三点去的：**把音量控制权从播放器手里拿回来，按视频分别记账**。

## 二、功能

| 功能 | 说明 |
| --- | --- |
| 1% 精调 | 面板上 `-5 / -1 / +1 / +5` 四个按钮，配合 1% 步进，11%、22%、66% 一次点到；也可在输入框直接打数字 |
| 快捷键 | `Alt + ↑/↓` 每次 1%，按住 `Shift` 每次 5%；不点面板也能调 |
| 默认音量可改 | 面板里「默认 [22] + 设为默认」，改的是**没看过的视频**的起始音量，出厂 22% |
| 按视频记忆 | 每个视频按 BV 号单独记一条，声音大的调 11%、声音小的调 22%，互不影响，下次进来还是各自的 |
| 随客户端启动 | 注入在主进程里做，面板跟着播放页出现，不需要任何外部进程常驻 |
| 只在有视频时出现 | 首页、收藏夹、动态等没有播放器的页面完全不显示，进入播放页才出现（不会再留一个点不到的多余面板） |
| 面板可拖动 | 按住标题栏拖到任意位置，松手后位置被记住，下次打开还在那 |
| 可折叠 | 面板右上角「—」收起，只留一条细条，不挡画面 |

## 三、效果

![音量面板](panel.png)

面板固定在播放窗口右下角，显示当前音量、四个步进按钮、默认值设置和「本视频已记忆 / 新视频·默认」的提示。

## 四、实现原理

### 4.1 客户端结构

哔哩哔哩 Windows 客户端（测试版本 1.17.9）是一个 **Electron 22.3.27** 应用：

```
哔哩哔哩.exe
resources/
  app.asar              <- 前端资源全在这个包里（约 66 MB）
  app.asar.unpacked/    <- 少数带原生模块的包被外置在这里
  app-update.yml
```

`package.json` 里没有 `main` 字段，所以入口是默认的 `index.js`（32 KB，重度混淆）。
页面跑在 `https://bilipc.bilibili.com` 这个 origin 下，播放页是 `player.html`，可能另开一个窗口。
**关键点**：客户端不对 `app.asar` 做签名校验，改完能正常启动——这是整个方案成立的前提。

### 4.2 补丁做了三件事

```
index.js（首行新增一行）
  └── require('./bvvol-patch.js')
        └── 主进程：app.on('web-contents-created') 拿到每个 webContents
              └── dom-ready / did-navigate / did-navigate-in-page 时 executeJavaScript
                    └── 注入 bvvol-script.js 到页面主世界
```

1. **前置 require**：在 `index.js` 最前面插一行
   `try{require('./bvvol-patch.js');}catch(e){}`，用 try/catch 包住，即使补丁本身挂了也不影响客户端启动。
2. **主进程注入器 `bvvol-patch.js`**：监听 `web-contents-created`，对每个页面在 `dom-ready`、`did-navigate`、`did-navigate-in-page` 三个时机各注入一次；跳过 `devtools:`、`chrome-extension:`、`about:` 等内部页面；页面侧用 `window.__bvvolLoaded` 做幂等，重复注入不会出现两个面板。
3. **页面脚本 `bvvol-script.js`**：构建面板、控制 `video/audio` 的 `volume`、写记忆。
   - 面板全部用 `createElement` / `textContent` 构建。**不能用 `innerHTML`**——该页面开了 Trusted Types，`innerHTML` 会被直接拦掉。
   - 播放器自己会写 `volume`，所以脚本一边监听 `volumechange` 区分「人调的」和「播放器写的」，一边做兜底校正，保证最终值等于你设定的值。

为什么用 `executeJavaScript` 而不是 preload：preload 要改 `webPreferences`，会动到客户端原有的安全配置和页面行为；在主世界执行脚本则完全绕开配置，改动面最小。

### 4.3 记忆存在哪

存在页面的 `localStorage`（origin `https://bilipc.bilibili.com`，落盘在 `%APPDATA%\bilibili\Local Storage\leveldb`），单键 `bvvol_v1`：

```json
{ "def": 22, "map": { "/video/BV1xx411c7mD": 11, "/video/BV1yy411c7mE": 22 }, "pos": { "x": 280, "y": 195 } }
```

- 只在**你手动调过音量**的视频上写一条，没调过的走 `def`，不占任何空间。
- 一条约 30 字节文本，Chromium 按 UTF-16 存盘约 60–70 字节。1000 个视频 ≈ 70 KB，1 万个 ≈ 0.7 MB，而 localStorage 配额是 5 MB 起。
- `pos` 是面板拖动后的位置（相对视口左上角），第一次打开没有这个字段，用默认的右下角；被拖出屏幕时会被自动夹回可视范围。
- 存在用户数据目录而不是安装目录，所以**客户端更新后记忆不丢**。

## 五、安装

### 5.1 一键（推荐）

准备：已装客户端 + [Node.js](https://nodejs.org) 18 以上。

1. 把本仓库的 `repatch.cmd`、`repatch.js`、`bvvol-patch.js`、`bvvol-script.js`、`package.json` 放到**同一个文件夹**（cmd 依赖同目录的 js 文件）。
2. 双击 `repatch.cmd`，它会依次做：
   - 找安装目录（先试 `D:\安装\B站\bilibili`、`C:\Program Files\bilibili` 等常见路径，找不到时可以把自己的安装目录拖到 cmd 上）
   - 检查是否已经打过补丁（打过就直接提示「无需重复操作」，不会乱改）
   - 关闭哔哩哔哩
   - 备份当前 `app.asar` → `app.asar.orig`（旧备份自动改名为 `.orig.prev`）
   - 解包 → 注入 → 重新打包
   - 覆盖安装目录并自动启动客户端
3. 打开任意视频，看右下角有没有音量面板。

打包依赖是 `@electron/asar`：首次运行时会自动 `npm install` 装到本目录的 `node_modules`（也可以自己先装），之后离线可用。整个文件夹要一起保留，**别单独把 cmd 拷出去用**。

### 5.2 手动

```bash
# 1. 完全退出客户端
taskkill /f /im 哔哩哔哩.exe

cd "D:\安装\B站\bilibili\resources"

# 2. 备份
copy app.asar app.asar.orig

# 3. 解包（asar 4.x 的 bin 是 asar.mjs，不是 asar.js）
mkdir src
node node_modules\@electron\asar\bin\asar.mjs extract app.asar src

# 4. 注入：把 bvvol-patch.js / bvvol-script.js 拷进 src，
#    并在 src/index.js 第一行插入：
#    try{require('./bvvol-patch.js');}catch(e){}

# 5. 重新打包 —— 注意 --unpack，原生模块必须继续外置
node node_modules\@electron\asar\bin\asar.mjs pack src out\app.asar --unpack "**/node_modules/{@nut-tree,clipboardy}/**"

# 6. 覆盖并启动
copy out\app.asar app.asar
```

**`--unpack` 那一步不能省**。客户端原本就外置了 `@nut-tree` 和 `clipboardy`（带原生 `.node` 文件），全部打进包体会导致启动白屏或直接崩。

## 六、回滚

双击 `restore.cmd`：自动关客户端 → 删掉改过的 `app.asar` → 把 `app.asar.orig` 改回原名 → 重启。

手动也行，**前提是先完全退出客户端**（任务管理器里确认 `哔哩哔哩.exe` 全部结束）：

```
del app.asar
ren app.asar.orig app.asar
```

## 七、客户端更新之后

B 站更新是**整包替换**，会连 `resources` 一起重装，补丁必然被覆盖。表现是：

- 音量面板消失，音量回到原样，客户端其他功能一切正常（不会崩、不会报错）
- **已记下的每个视频音量不会丢**（存在 `%APPDATA%\bilibili`，不在安装目录）
- 重新双击 `repatch.cmd` 即可，大约 1 分钟

如果新版结构变了（比如解包后找不到 `index.js`），`repatch.cmd` 会直接报错退出并**保持安装目录不动**，不会把你的客户端搞坏。

补丁脚本本身更新了（比如这次加了拖动）怎么办：`repatch.cmd --force`，它会用新脚本覆盖已注入的版本，同时**保留原有的 `app.asar.orig` 备份不动**（那份才是真正的未打补丁原版）。

## 八、常见问题

**Q：看很多视频会不会占很大空间？**
不会。只有你手动调过音量的视频才写一条，约 60–70 字节。1000 个 ≈ 70 KB，1 万个 ≈ 0.7 MB，配额 5 MB，正常使用碰不到上限。

**Q：会不会被 B 站封号？**
补丁只改本地 `<video>` 元素的 `volume` 属性，不请求任何接口、不改账号数据、不绕过会员和版权限制，行为上跟你在播放器里拖音量条没有区别。但客户端本身不提供插件机制，改包属于非官方用法，风险请自行判断。

**Q：为什么不用浏览器扩展 / 油猴脚本？**
网页版可以（仓库里的 `bilibili-precise-volume.user.js` 就是同源逻辑的油猴版本），但客户端是 Electron 内嵌页面，装不了扩展。直接改包才做得到「双击图标就带着功能启动」。

**Q：面板不出现怎么办？**
先确认客户端是**完全退出后重新打开**的（补丁在主进程加载时生效）。仍不出现就看 `resources\app.asar.orig` 是否存在、`app.asar` 的修改时间是否为刚才——不匹配说明替换没成功，重跑一次 `repatch.cmd`。

**Q：支持 macOS / Linux 客户端吗？**
没测过。思路一样（改 `app.asar`），但入口文件、外置原生模块清单、路径都不一样，需要单独适配。

**Q：测试环境？**
Windows 11 + 哔哩哔哩客户端 1.17.9（Electron 22.3.27）。更老的版本入口文件可能不同。

## 九、目录结构

```
.
├── README.md
├── panel.png                      效果截图
├── repatch.cmd                    一键打补丁入口
├── repatch.js                     打补丁主逻辑（解包/注入/打包/替换）
├── restore.cmd                    一键回滚
├── bvvol-patch.js                 主进程注入器（要放进 app.asar）
├── bvvol-script.js                页面脚本：面板 + 音量控制 + 记忆（要放进 app.asar）
├── bilibili-precise-volume.user.js 网页版油猴脚本（同一套逻辑，独立使用）
├── package.json                   打包依赖声明（@electron/asar）
└── .gitignore
```

## 十、免责声明

本项目仅用于修改**本机已安装软件**的静态资源，目的是个人音量控制体验。仓库不包含哔哩哔哩的任何源代码、二进制、安装包或素材。
修改第三方客户端可能违反其用户协议，且客户端更新、重装或更换版本都会导致补丁失效。使用前请自行备份，风险自负。

---

## English summary

A small patch that injects a volume panel into the **Bilibili Windows desktop client** (Electron 22).
It gives you 1% volume steps, a configurable default (22%), and **per-video volume memory** (keyed by BV id, stored in `localStorage`).

How it works: prepend one `require('./bvvol-patch.js')` line to `index.js` inside `resources/app.asar`; the patch hooks `app.on('web-contents-created')` and injects a page script via `executeJavaScript`. `repatch.cmd` does backup → extract → inject → repack → replace automatically. `restore.cmd` rolls back.

No network access, no account data touched, no Bilibili code or assets included. Client updates overwrite the patch — just run `repatch.cmd` again.