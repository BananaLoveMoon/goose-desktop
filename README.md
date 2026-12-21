# Goose Desktop · 鸿毛桌面

一个轻量、开源、跨平台的 macOS 风格 Dock，为 Windows 桌面而生。

> **Goose Desktop（鸿毛桌面）** 是一个从零编写的独立开源项目。
> 它不基于、不包含、也不依赖任何闭源或专有桌面软件的代码。

![Goose Desktop](src/assets/goose.svg)

## 特性

- 🐳 **macOS 风格 Dock** —— 毛玻璃背板、悬停放大动画（邻近图标联动）
- 🏷️ **悬停显示程序名称** —— 鼠标停在图标上即显示名称（可配置延迟）
- 🔵 **运行中指示器** —— 已启动的程序下方显示小圆点
- 🙈 **自动隐藏** —— 鼠标离开后 Dock 自动滑出屏幕
- 📌 **固定程序** —— 支持 `.exe` / `.lnk` / 文件，可一键从 Windows 任务栏导入
- ⚙️ **高度可配置** —— 位置、大小、动画、透明度、主题均可调
- 🌍 **跨平台** —— Windows / macOS / Linux（Windows 为首要目标）
- 🔓 **完全开源** —— MIT 许可证，代码全部原创

## 快速开始

### 环境要求

- Node.js 18+
- npm 9+

### 安装运行

```bash
# 克隆仓库
git clone https://github.com/BananaLoveMoon/goose-desktop.git
cd goose-desktop

# 安装依赖
npm install

# 启动
npm start

# 开发模式（打开 DevTools）
npm run dev
```

### 打包为安装包

```bash
npm run dist      # 生成 Windows 安装包
npm run pack      # 仅生成免安装目录
```

## 配置

所有配置保存在用户数据目录（可通过托盘菜单「打开配置目录」访问）：

- **`pins.json`** —— Dock 固定项列表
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

字段说明：

| 字段 | 说明 | 必填 |
| --- | --- | --- |
| `name` | 悬停时显示的名称 | 是 |
| `path` | 程序路径（exe / lnk / 文件） | 二选一 |
| `command` | 启动命令（当 path 为空时使用） | 二选一 |
| `matchProcess` | 运行指示匹配的进程名（不含 .exe） | 否 |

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
│   ├── main/           # Electron 主进程
│   │   ├── index.js        # 窗口、托盘、生命周期
│   │   ├── store.js        # 配置读写
│   │   ├── launcher.js     # 程序启动与进程检测
│   │   └── preload.js      # 安全桥接
│   ├── renderer/       # Dock 界面
│   │   ├── index.html
│   │   ├── style.css       # 毛玻璃、动画、提示样式
│   │   └── dock.js         # 交互逻辑
│   └── assets/         # 图标资源
├── scripts/            # 辅助脚本
├── config/             # 示例配置
└── LICENSE             # MIT
```

## 开发路线图

- [x] Dock 基础框架与置顶透明窗口
- [x] 固定程序与启动/激活
- [x] 运行中指示器
- [x] 悬停放大动画
- [x] 悬停显示名称
- [x] 自动隐藏
- [x] Windows 任务栏固定项导入
- [ ] 设置面板 GUI
- [ ] 图标自动提取缓存
- [ ] 多显示器支持
- [ ] 主题切换（明/暗）
- [ ] 开机自启
- [ ] 桌面小组件

## 许可证

[MIT](LICENSE) © 2026 Miles Liu (刘铭)

本项目为独立原创实现，与任何商业桌面软件无关，不包含其任何代码或资源。
