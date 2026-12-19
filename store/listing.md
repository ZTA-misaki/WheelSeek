# Store listing 文案

## Extension name

`WheelSeek 滚轮快进`

## Short description（来自 manifest）

`鼠标悬停在视频画面上，或视频全屏时，用滚轮按秒或按帧快进、快退。`

## Description（Partner Center 必填，250–10000 字符）

WheelSeek 把鼠标滚轮变成网页视频的时间轴：指针位于视频画面内，或视频处于全屏时，向下滚动快进、向上滚动快退。它只在需要时接管滚轮；指针离开视频后，页面照常滚动。

主要功能
• 五种界面语言：简体中文、English、日本語、한국어、Русский。在弹窗右下角切换，默认跟随浏览器语言，界面文字与步进提示一起切换。
• 按秒步进：默认每次 5 秒，可在 0.1–600 秒之间设置，常用步长一键选择。
• 按帧步进：默认每次 1 帧，可在 1–600 帧之间设置。自动识别视频帧率，也可手动指定 23.976、24、25、29.97、30、48、50、59.94、60 或 120 fps。
• 严格的生效范围：仅在指针命中视频画面或视频全屏时接管滚轮；Ctrl / ⌘ + 滚轮始终放行。
• 帧定位：结合当前显示帧的时间戳定位目标帧，让每次前进或后退都落在正确的帧上。
• 全屏也顺手：容器全屏、原生 video 全屏及 iframe 内的视频都可以使用。
• 细节可调：方向反转、Alt / Shift 触发、按帧自动暂停、步进提示与总开关。
• 明暗主题：设置弹窗跟随系统明暗自动切换。

使用方式
安装后刷新包含视频的网页，把鼠标指针放在视频画面上：向下滚动快进，向上滚动快退；指针移到播放器外则恢复页面滚动。点击工具栏图标，可以在“按秒 / 按帧”之间切换并调整单次步长。

权限与隐私
WheelSeek 不收集、不上传、不出售任何个人数据，没有账号、统计、广告或远程代码。它只使用 storage 权限保存设置，并在网页中本地判断指针是否位于视频区域。设置可通过浏览器账号同步。

兼容性
需要 Chromium 114 或更新版本，为 Microsoft Edge 设计，也适用于其他 Chromium 内核浏览器。浏览器内置页面、扩展商店等不允许扩展运行；使用 Canvas 自绘或不允许 HTML5 视频寻址的播放器无法控制。更多说明与反馈请访问项目网站或 GitHub。

## Search terms（最多 7 个，每个不超过 30 字符，合计最多 21 个词）

`滚轮快进`
`视频快进`
`鼠标滚轮`
`视频快退`
`按帧步进`
`wheel seek`
`video speed`

## 其他字段

- **Category**：Productivity
- **Website**：<https://zta-misaki.github.io/WheelSeek/>
- **Support contact detail**：<https://github.com/ZTA-misaki/WheelSeek/issues>
- **Privacy policy URL**：<https://zta-misaki.github.io/WheelSeek/privacy.html>
- **Mature content**：否
- **Visibility**：Public
- **Markets**：全部市场（默认）
- **YouTube video URL**：留空

## 素材

- **Extension logo**：`assets/store-icon-300.png`
- **Screenshots**（依次上传）：
  1. `assets/screenshot-1.png`
  2. `assets/screenshot-2.png`
  3. `assets/screenshot-3.png`
- **Small promotional tile**：`assets/promo-small-440x280.png`
- **Large promotional tile**：`assets/promo-large-1400x560.png`

## 语言

扩展 manifest 使用简体中文。Partner Center 中如提供语言选择，优先选择 `Chinese (Simplified)`（或 `中文（简体）`）；如商店自动创建的语言不是中文，将 `Description` 填入该语言行即可。
