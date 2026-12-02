# Citrus Image Compression

Cocos Creator **3.8.x** 图片压缩扩展（**sharp + 内置引擎合并版**）。

支持 **Windows / macOS / Linux**，扫描并压缩项目 `assets` 目录下的 PNG、JPEG、WebP 图片。

## 功能概览

- **双引擎**：sharp（高压缩率）与内置引擎（零依赖），支持自动回退
- **一键压缩**：不打开列表，直接压缩全部可处理图片
- **扫描与勾选**：扫描后列表展示，支持全选 / 取消全选 / 按格式全选
- **预览压缩**：对选中文件试压，不覆盖原图
- **压缩参数**：JPEG / PNG / WebP 质量、最大宽高缩放、覆盖原图或生成新文件、覆盖前备份
- **进度与结果**：实时进度、取消任务、压缩前后大小对比

## 两种压缩引擎

| 引擎 | 说明 | 是否需要安装 |
|------|------|--------------|
| **自动** | 优先 sharp，不可用时回退内置 | 推荐默认 |
| **sharp** | 压缩率更高，支持缩放 | 需 `npm install` 或运行安装脚本 |
| **内置** | 零 npm 依赖，PNG 开箱即用 | 无需安装 |

面板顶部可选择：**自动 / sharp / 内置**。

### sharp 引擎说明

sharp 在 Cocos Creator 内置 Electron 中无法直接加载，本扩展通过**系统 Node 子进程**（`scripts/compress-worker.js`）调用 sharp，因此需要：

1. 在扩展目录执行 `npm install`（或 `install.bat` / `install.sh`）
2. 面板中配置可用的 **Node.js 可执行文件路径**（支持自动检测、手动浏览）

检测顺序包括：已保存路径、环境变量、`node-path.json`、Windows 注册表、macOS/Linux 常见安装路径（nvm、Homebrew 等）。

### 内置引擎说明

不安装 sharp 也可使用。PNG 使用 Node 内置 zlib；JPEG / WebP 依赖系统工具（见下表）。

| 格式 | Windows | macOS | Linux |
|------|---------|-------|-------|
| PNG | ✅ | ✅ | ✅ |
| JPEG | ✅ PowerShell | ✅ sips | ✅ ImageMagick / jpegoptim |
| WebP | 需 ImageMagick | ImageMagick / cwebp | ImageMagick / cwebp |

Linux 可选安装：`sudo apt install imagemagick`

## 安装

### 仅使用内置引擎

将扩展放在 `extensions/Citrus_ImageCompression`，**重启 Cocos Creator** 即可，无需 npm。

### 使用 sharp 引擎

```bash
cd extensions/Citrus_ImageCompression

# macOS / Linux
chmod +x install.sh && ./install.sh

# Windows：双击 install.bat
# 或在当前目录执行
npm install
```

安装完成后重启编辑器，在面板中确认 Node.js 路径与引擎状态为可用。

## 使用

1. 重启 Cocos Creator
2. 菜单：**扩展 → 图片压缩工具 → 图片压缩**
3. 选择压缩引擎，按需配置 Node.js（sharp / 自动模式）
4. 选择操作方式：
   - **一键压缩全部**：直接扫描并压缩所有可处理图片
   - **扫描图片**：列出文件，勾选后 **压缩选中** 或 **预览压缩**

### 批量选择（扫描后出现）

扫描完成后，文件列表上方显示 **批量选择** 工具栏：

| 按钮 | 作用 |
|------|------|
| 全选 | 选中当前扫描到的全部图片 |
| 取消全选 | 清空所有勾选 |
| 全选 PNG | 仅选中 `.png` |
| 全选 JPEG | 选中 `.jpg` / `.jpeg` / `.jpe` / `.jfif` |
| 全选 WebP | 仅选中 `.webp` |

说明：

- 格式全选在**全部扫描结果**上生效，不受搜索框过滤影响
- 可点击列表行切换单文件选中状态
- 底部显示「已选 x/y (总大小)」

### 压缩设置

展开 **压缩设置** 可配置：

- **JPEG 质量**、**PNG 压缩等级**、**WebP 质量**
- **最大宽 / 高**：超出时等比缩小（0 表示不限制；缩放主要由 sharp 引擎支持）
- **输出模式**：覆盖原图，或生成带后缀的新文件
- **覆盖前备份**：覆盖时保留 `.bak` 备份

### 预览与正式压缩

- **预览压缩**：写入临时目录，不修改项目资源，用于对比效果
- **压缩选中**：按当前设置处理已勾选文件
- 压缩过程中可 **取消压缩**；结束后在结果区查看每条记录的状态与节省比例

## 支持格式

`.png` `.jpg` `.jpeg` `.jpe` `.jfif` `.webp`

扫描范围：项目 `assets` 目录（递归子目录）。

## 常见问题

### sharp 不可用 / Node 未检测到

1. 确认已在扩展目录执行 `npm install`
2. 面板点击 **自动检测** 或 **浏览** 指定 `node.exe` / `node`
3. 路径会保存到扩展目录下的 `node-path.json`

### 内置引擎 JPEG / WebP 失败

按平台安装对应系统工具（见上文内置引擎表格），或改用 **自动 / sharp** 模式。

### 压缩后编辑器未刷新贴图

扩展会尝试调用 `asset-db` 刷新资源；若未更新，可在资源管理器中手动刷新对应目录。

## 目录结构

```
Citrus_ImageCompression/
├── README.md
├── README.zh-CN.md
├── package.json
├── install.bat / install.sh
├── i18n/                     # 中英文文案
├── dist/
│   ├── main.js               # 扩展入口
│   ├── panel-manager.js      # 面板管理
│   ├── compress-router.js    # 引擎路由（auto / sharp / builtin）
│   ├── image-compressor.js   # sharp 压缩
│   ├── builtin-compressor.js # 内置压缩
│   ├── file-scanner.js       # assets 图片扫描
│   ├── image-formats.js      # 格式判断
│   ├── node-finder.js        # Node 路径检测
│   ├── png-zlib.js           # 内置 PNG
│   ├── jpeg-system.js        # 内置 JPEG
│   ├── webp-system.js        # 内置 WebP
│   ├── command-utils.js
│   └── renderer/panel/       # 面板 UI（html / js / css）
└── scripts/
    └── compress-worker.js    # sharp 子进程 Worker
```

## 版本

- 插件版本：1.0.0
- 最低编辑器版本：Cocos Creator 3.8.0
