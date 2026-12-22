# Goose Desktop · 鸿毛桌面

一个从零编写、完全原创的开源桌面体验：全屏启动动画 → 桌面层 → 毛玻璃 Dock。

> **Goose Desktop（鸿毛桌面）** 是独立原创项目，不基于、不包含、也不依赖任何闭源或专有桌面软件的代码、图标、动画素材或界面资源。

![Goose Desktop](src/assets/goose.svg)

## 交互流程

双击 `Goose Desktop.exe` 后：

1. **启动动画** —— 全屏「鸿毛」主题动画：光羽汇聚、羽徽淡入、进度推进（约 3.6 秒，点击可跳过）
2. **进入桌面** —— 动画淡出与原创意桌面层淡入交叠，出现壁纸、桌面图标、小组件、状态栏
3. **Dock 滑入** —— 底部毛玻璃 Dock 从屏幕下方滑入，完成进入仪式

想回到 Windows 桌面：点击右上角「返回 Windows」、按 `Esc`，或使用右键菜单 / 托盘菜单。
托盘菜单还可以随时「重播启动动画」。

## 特性

- 🪶 **原创启动动画** —— Canvas 羽毛粒子汇聚 / 飘散、羽徽与进度条，可跳过、可重播
- 🖥️ **原创桌面层** —— 动态极光渐变壁纸、飘羽、细网格，全部由 CSS / Canvas 生成
- 🕐 **桌面小组件** —— 实时时钟、日期与问候、快速启动、系统信息卡片
- 📁 **桌面图标** —— 内置此电脑 / 文档 / 回收站 / 网络，双击打开；固定程序也显示在这里
- 🖱️ **完整桌面交互** —— 单击选中、双击启动、右键菜单、Esc 返回
- 🐳 **macOS 风格 Dock** —— 毛玻璃背板、悬停放大动画（邻近图标联动）
- 🏷️ **悬停显示程序名称** —— 鼠标停在图标上即显示名称（可配置延迟）
- 🔵 **运行中指示器** —— 已启动的程序下方显示小圆点
- 🔢 **未读角标** —— 按规则检测关注项（如邮件、聊天工具窗口标题变化、回收站非空），在 Dock 图标上叠加跳动角标
- 🎯 **智能激活** —— 点击图标时若程序已在运行，直接前置其窗口，避免重复开新实例
- 🖼️ **图标自动提取** —— 从 exe / lnk 中提取系统图标并缓存到本地，缓存上限 300 条自动淘汰
- 🌗 **明暗主题** —— 深色 / 浅色 / 跟随系统三档，桌面层与设置面板同步切换
- 🖥️ **多显示器 Dock** —— 可只在主屏显示，或在每个显示器各放一个 Dock
- 🎛️ **设置面板 GUI** —— 托盘 / 右键菜单「设置…」打开，控件改动即时生效
- 🧩 **规则文件** —— 图标别名、角标关注项、激活策略均可用 JSON 覆盖，无需改代码
- 🙈 **自动隐藏** —— 鼠标离开后 Dock 自动滑出屏幕
- 📌 **固定程序** —— 支持 `.exe` / `.lnk` / 文件，可一键从 Windows 任务栏导入
- ⚙️ **高度可配置** —— 位置、大小、动画、透明度、主题均可调
- 🔓 **完全开源** —— MIT 许可证，代码与视觉资源全部原创

## 直接下载运行（无需部署）

从 [Releases](https://github.com/BananaLoveMoon/goose-desktop/releases) 下载：

| 文件 | 说明 |
| --- | --- |
| `Goose.Desktop.x.y.z.exe` | 免安装单文件版，双击即用 |
| `Goose.Desktop.Setup.x.y.z.exe` | NSIS 安装包，可选安装目录、支持卸载 |

不需要 Node.js，也不需要 `npm install`。

## 快速开始（源码）

### 环境要求

- Node.js 18+
- npm 9+

```bash
git clone https://github.com/BananaLoveMoon/goose-desktop.git
cd goose-desktop
npm install
npm start          # 启动（先播放动画）
npm run dev        # 开发模式，打开 DevTools
```

### 打包

```bash
npm run dist      # 生成 portable 单文件 exe + NSIS 安装包
npm run pack      # 仅生成免安装目录
```

## 配置

所有配置保存在用户数据目录（托盘菜单「打开配置目录」）：

- **`pins.json`** —— Dock / 桌面图标的固定项列表
- **`settings.json`** —— 应用设置

### 添加固定程序

方式一 —— 从 Windows 任务栏导入：

```bash
npm run import:taskbar
```

方式二 —— 手动编辑 `pins.json`：

```json
[
  {
    "name": "Microsoft Edge",
    "path": "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "matchProcess": "msedge"
  }
]
```

| 字段 | 说明 | 必填 |
| --- | --- | --- |
| `name` | 悬停 / 桌面图标显示的名称 | 是 |
| `path` | 程序路径（exe / lnk / 文件） | 二选一 |
| `command` | 启动命令（当 path 为空时使用） | 二选一 |
| `matchProcess` | 运行指示匹配的进程名（不含 .exe） | 否 |
| `icon` | 自定义图标 dataURL | 否 |

### 设置项

```json
{
  "dockHeight": 62,
  "iconSize": 46,
  "position": "bottom",
  "autoHide": false,
  "hideDelay": 400,
  "tooltipDelay": 500,
  "magnification": 1.35,
  "opacity": 0.92,
  "theme": "auto",
  "showRunningIndicator": true,
  "launchAtStartup": false,
  "language": "zh-CN",

  "badgeEnabled": true,
  "badgePollMs": 2500,
  "iconCacheEnabled": true,
  "smartActivate": true,
  "dockWidth": 0,
  "accentColor": "#7fb2ff",
  "display": "primary",
  "takeoverTaskbar": false,
  "hideForeignTaskbar": false
}
```

| 字段 | 说明 |
| --- | --- |
| `theme` | `auto` 跟随系统 / `light` 浅色 / `dark` 深色 |
| `badgeEnabled` | 是否启用未读角标轮询 |
| `badgePollMs` | 角标轮询间隔，最小 1000ms |
| `iconCacheEnabled` | 是否把提取到的图标缓存到磁盘 |
| `smartActivate` | 程序已在运行时前置窗口而不是再开一个实例 |
| `dockWidth` | Dock 宽度，`0` 表示按图标自适应 |
| `accentColor` | 强调色，用于角标与选中态 |
| `display` | `primary` 仅主屏 Dock / `all` 每个显示器各一个 Dock |
| `takeoverTaskbar` | 是否隐藏 Windows 原生任务栏交由 Dock 取代，**默认 `false`** |
| `hideForeignTaskbar` | 接管时是否一并隐藏第三方任务栏替换程序的窗口 |

以上设置都可以在图形界面里调：托盘菜单或右键菜单选择「设置…」即可，改动即时生效。

## 系统任务栏接管与故障排查

**默认不接管系统任务栏**（`takeoverTaskbar: false`）：Windows 原生任务栏始终可见，Dock 显示在工作区上方。想要更沉浸的"换一张桌面"效果，可在设置面板或托盘菜单手动开启接管——开启后守护循环会隐藏 `Shell_TrayWnd`，由 Dock 取而代之；关闭接管或退出应用时原样恢复。

隐藏原生任务栏属于高风险操作：若进程被强杀、守护进程失效或恢复逻辑没跑完，用户会彻底失去 Windows 任务栏。因此本项目做了三层保险：

1. 启动时无条件执行一次自愈（`healIfHidden`），把上次残留的隐藏状态拉回来；
2. 退出时同步执行恢复（`restoreSync`），必要时再补一条分离进程兜底；
3. 独立看门狗进程监视主进程，主进程意外消失时自动恢复任务栏。

**如果任务栏仍然消失**（旧版本残留守护进程会每 800ms 重新隐藏任务栏），按下面顺序处理：

```powershell
# 1. 结束应用与残留守护
taskkill /F /IM "Goose Desktop.exe"
Get-CimInstance Win32_Process -Filter "name='powershell.exe'" |
  Where-Object { $_.CommandLine -like '*EncodedCommand*' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force }

# 2. 任务栏还没回来时，重启资源管理器主 shell（会重建 Shell_TrayWnd）
taskkill /F /PID <explorer-shell-pid>
explorer.exe
```

也可以只做一次"硬恢复"：对 `Shell_TrayWnd` 补上 `WS_VISIBLE` 样式位并 `SetWindowPos` 刷新——单纯 `ShowWindow(SW_SHOW)` 对 explorer 拥有的托盘窗口常常返回成功但窗口仍不可见，这正是早期版本恢复失败的原因。

## 规则配置

v0.3.0 起，行为细节改由三份 JSON 规则驱动。内置默认值放在项目目录 `config/rules/`，用户可在用户数据目录的 `rules/` 下放置同名文件覆盖（数组按 `id` 合并，其余字段整体覆盖）：

- **`icon-aliases.json`** —— 进程名 / 程序名到内置矢量图标的别名表，匹配不到系统图标时用它兜底
- **`attention-rules.json`** —— 未读角标关注项与显示方式（数字 / 圆点）、轮询节奏
- **`activation-rules.json`** —— 智能激活策略：按进程名前缀决定前置窗口还是新建实例

操作方式：

- 托盘菜单 / 设置面板「打开规则目录」→ 编辑 JSON → 「重载规则」立即生效
- 规则文件解析失败不会导致应用启动失败，会自动回退到内置默认值并打印日志

## 项目结构

```
goose-desktop/
├── src/
│   ├── main/               # Electron 主进程
│   │   ├── index.js        # 窗口协同、托盘、生命周期
│   │   ├── store.js        # 配置读写
│   │   ├── launcher.js     # 程序启动、进程检测、智能激活
│   │   ├── icons.js        # 图标提取与磁盘缓存
│   │   ├── winquery.js     # 窗口标题查询与窗口激活
│   │   ├── rules.js        # 规则加载与用户覆盖合并
│   │   └── preload.js      # 安全桥接（多窗口共用）
│   ├── renderer/
│   │   ├── intro.html/css/js     # 全屏启动动画
│   │   ├── desktop.html/css/js   # 桌面层、小组件、图标、右键菜单
│   │   ├── index.html/style.css/dock.js  # Dock
│   │   └── settings.html/css/js  # 设置面板
│   └── assets/             # 原创图标资源
├── scripts/                # 辅助脚本
├── config/
│   ├── pins.example.json   # 固定项示例
│   └── rules/              # 内置规则（可被用户规则覆盖）
└── LICENSE                 # MIT
```

## 设计说明

桌面层是一个原创的全屏窗口，用视觉与交互节奏营造「进入另一张桌面」的体验；它**不替换 Windows Shell**，也不修改系统文件或注册表。所有窗口都是普通 Electron `BrowserWindow`，通过 `alwaysOnTop` 层级与透明度实现层次感：

```
introWindow   (screen-saver 层，不透明)
desktopWindow (floating 层，透明)
dockWindow    (screen-saver 层，透明)
```

## 开发路线图

- [x] Dock 基础框架与置顶透明窗口
- [x] 固定程序与启动/激活
- [x] 运行中指示器
- [x] 悬停放大动画 / 悬停显示名称 / 自动隐藏
- [x] Windows 任务栏固定项导入
- [x] 全屏原创启动动画
- [x] 原创桌面层（壁纸、图标、小组件、右键菜单、状态栏）
- [x] 三窗口协同与「进入 / 返回」流程
- [x] 设置面板 GUI
- [x] 图标自动提取缓存
- [x] 多显示器支持（Dock 已支持；桌面层与启动动画仍只在主屏）
- [x] 主题切换（明/暗）
- [x] 开机自启
- [x] 未读角标 / 智能激活 / 规则文件
- [ ] 可拖拽的桌面小组件布局

## 许可证

[MIT](LICENSE) © 2026 Miles Liu (刘铭)

本项目为独立原创实现，与任何商业桌面软件无关，不包含其任何代码或资源。
