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
  "language": "zh-CN"
}
```

## 项目结构

```
goose-desktop/
├── src/
│   ├── main/               # Electron 主进程
│   │   ├── index.js        # 三窗口协同、托盘、生命周期
│   │   ├── store.js        # 配置读写
│   │   ├── launcher.js     # 程序启动与进程检测
│   │   └── preload.js      # 安全桥接（三窗口共用）
│   ├── renderer/
│   │   ├── intro.html/css/js     # 全屏启动动画
│   │   ├── desktop.html/css/js   # 桌面层、小组件、图标、右键菜单
│   │   └── index.html/style.css/dock.js  # Dock
│   └── assets/             # 原创图标资源
├── scripts/                # 辅助脚本
├── config/                 # 示例配置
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
- [ ] 设置面板 GUI
- [ ] 图标自动提取缓存
- [ ] 多显示器支持
- [ ] 主题切换（明/暗）
- [ ] 开机自启
- [ ] 可拖拽的桌面小组件布局

## 许可证

[MIT](LICENSE) © 2026 Miles Liu (刘铭)

本项目为独立原创实现，与任何商业桌面软件无关，不包含其任何代码或资源。
