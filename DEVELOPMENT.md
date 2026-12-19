# WheelSeek 开发说明

这份文档面向修改代码或重新跑验证的人；日常安装和使用请看 [README.md](README.md)。

## 项目官网

官网位于 [`docs/`](docs/)，由 GitHub Pages 从 `main` 分支的 `/docs` 目录直接托管：

<https://zta-misaki.github.io/WheelSeek/>

它是零依赖的静态站点。中文页位于 `docs/`，英文页位于 `docs/en/`，两者共用 `site.css` / `site.js`，并通过页头的语言链接互相对应。页面包含可交互的模拟播放器（滚轮与方向键都可在演示区域内步进 5 秒）、弹窗明暗预览、主题切换和移动端可展开的导航菜单；没有外部字体、第三方脚本或分析工具，主题偏好只写入 `localStorage`。

站点还包括：

- `try.html`：在真实 HTML5 视频上测试扩展的试用页（示例片段为 CC BY 3.0 的 Sintel trailer）；
- `privacy.html`：面向商店审核与用户的隐私说明；
- `media/sintel-trailer.mp4`：试用页视频，不进入扩展 ZIP；
- `en/`：上述页面的英文版本及对应的 `og-card.png`、`og-card-dark.png`。

本地预览：

```bash
python3 -m http.server 8000 --directory docs
# http://localhost:8000/
```

站点由仓库 Pages 自动发布，无需构建步骤。修改后需等待 GitHub Pages 部署完成再检查线上：

```bash
curl -I https://zta-misaki.github.io/WheelSeek/
```

## 运行环境

- 扩展：Manifest V3，最低 Chrome / Chromium **114**（用到原生 Popover 顶层显示与 `:popover-open`）。
- 单元测试：Node.js 22+（使用 `node:test`；已在 Node 24.22 上运行）。
- E2E：Node.js 22+，本机有 Microsoft Edge 或 Google Chrome。脚本默认查找 macOS 的 `/Applications/Microsoft Edge.app`、`/Applications/Google Chrome.app`，也可以用 `CHROME_PATH` 或 `EDGE_PATH` 指向可执行文件。
- 图标生成：Python 3 + Pillow + numpy（生成脚本在 `tools/generate_icons.py`）。
- 打包：Python 3 标准库（`tools/package.py`）。

## 测试与打包

在 `WheelSeek/` 目录运行：

```bash
node --test tests/core.test.mjs
node tests/e2e.mjs
python tools/package.py
```

E2E 会：

1. 在临时用户目录中启动带扩展的无头 Chromium，尝试读取该扩展的 ID；
2. 起一个只监听 `127.0.0.1` 随机端口的静态测试服务器（支持范围请求）；
3. 用 CDP 创建真实标签页，加载 `tests/fixtures/demo.html` 与视频文件；
4. 用 `Input.dispatchMouseEvent` 发送真实滚轮 / 鼠标点击，用 `Runtime.evaluate` 读页面状态；
5. 截图弹窗并输出 `tests/artifacts/WheelSeek-e2e-report.json`。

最近一次本地结果（2026-12-20，macOS，Microsoft Edge 159.0.4402.55，`--headless=new`）：

- 单元测试：**15 / 15** 通过；
- E2E：**23 / 23** 场景通过，约 22 秒；
- 针对打包后的 `dist/WheelSeek-1.1.0/` 目录再跑一次 E2E，同样 **23 / 23** 通过，确认发布包不依赖 `tests/` 或 `tools/`；
- 自动化测试没有在 Google Chrome 稳定版上单独跑过；扩展只使用 Chromium 标准 API。

报告、界面截图在 `tests/artifacts/WheelSeek-e2e-report.json`、`docs/popup-{light,dark}.png`（中文）和 `docs/en/popup-{light,dark}.png`（English）。失败时 `tests/artifacts/` 会保留页面与弹窗截图；`tests/artifacts/` 是临时排错文件，不参与打包，也不入库。

> 无头 Chromium 的 Fullscreen API 需要真实的用户激活。E2E 先对测试页调用 `Page.bringToFront`（以及 `Emulation.setFocusEmulationEnabled`），再通过 CDP 对“进入全屏”/“视频全屏”按钮发送 `mousePressed` + `mouseReleased`。直接 `Runtime.evaluate(..., userGesture: true)` 在无头环境中会被拒绝（`TypeError: not granted`）。弹窗的 `focus`/`blur` 校验同理，需要先让弹窗页在前台。

## 文件职责

| 文件 | 职责 |
| --- | --- |
| `manifest.json` | MV3 声明；仅 `storage` 权限；内容脚本 `document_start`、`all_frames`、`match_about_blank`、`match_origin_as_fallback` |
| `shared.js` | 设置 schema、归一化、秒/帧换算、帧定位、滚轮手势判定、时间格式等纯函数；挂到 `globalThis.WheelSeekCore`，Node 下也可 `require` |
| `_locales/` | `zh_CN` / `en` / `ja` / `ko` / `ru` 的扩展名称、描述与默认标题本地化消息 |
| `content.js` | 在隔离世界监听 `wheel` 捕获阶段；解析视频；读取设置；执行 seek；帧率学习；Shadow DOM 提示层 |
| `popup.html / popup.css / popup.js` | 弹窗界面与 `chrome.storage.sync` 持久化 |
| `tests/core.test.mjs` | 纯逻辑单元测试 |
| `tests/e2e.mjs` + `tests/support/harness.mjs` | 无头 Chromium 端到端测试和 CDP 封装 |
| `tests/fixtures/` | 测试页与 iframe 夹具；视频在 `tests/fixtures/downloads/sintel-trailer.mp4` |
| `tools/generate_icons.py` | 从代码绘制图标 |
| `tools/package.py` | 生成干净发布目录、zip 和 SHA-256 校验文件 |
| `docs/index.html` / `site.css` / `site.js` | 简洁的官网、交互演示、主题与设置预览 |
| `docs/try.html` / `docs/privacy.html` | 真实视频试用页、隐私说明 |
| `store/` | Microsoft Edge Add-ons 上架素材、商店文案与提交流程 |

## 设置模型

`chrome.storage.sync` 中只有一个键 `settings`，默认值为：

```json
{
  "enabled": true,
  "language": "auto",
  "unit": "seconds",
  "seconds": 5,
  "frames": 1,
  "frameRate": "auto",
  "invertDirection": false,
  "modifier": "none",
  "pauseOnFrameStep": true,
  "showToast": true
}
```

- 按秒的取值被夹到 `0.1–600`，最多两位小数。
- 按帧的取值被夹到 `1–600`，并四舍五入为整数。
- `frameRate` 是 `"auto"` 或 `1–240` 的数字；弹窗提供常用值 23.976 / 24 / 25 / 29.97 / 30 / 48 / 50 / 59.94 / 60 / 120。
- `modifier` 只能是 `none` / `alt` / `shift`。
- `language` 是 `auto` 或 `zh_CN` / `en` / `ja` / `ko` / `ru`；`auto` 按浏览器界面语言解析，未匹配时回退英语。
- `normalizeSettings` 会修正缺字段、非法值和类型错误，且是幂等的。

弹窗每次有效修改都会立即 `chrome.storage.sync.set`；写入队列串行化，版本号用于避免旧写入的完成回调覆盖新状态。内容脚本在启动时读取一次设置，并通过 `storage.onChanged` 实时更新，因此不用刷新页面即可看到弹窗修改。

## 滚轮处理流程

`content.js` 在 `window` 的捕获阶段注册 `wheel`，`passive: false`：

1. `settingsLoaded` 为真且 `enabled` 为真；
2. `modifierMatches(event, modifier)`：
   - 含 `Ctrl` 或 `Meta` 时始终放行（不改变页面缩放快捷键）；
   - `none` 要求无 Alt / Shift；
   - `alt` / `shift` 要求对应修饰键按下，且另一修饰键未按下。
3. 用 `getWheelDelta` 取 `deltaY`、`deltaX` 中绝对值较大的方向；`Shift + 滚轮` 被 Chromium 转成横向 `deltaX` 时也能正确判断。
4. `resolveTargetVideo(event)`：先看全屏元素；不处于全屏时，看事件 `composedPath` 中是否有可见 `<video>`，否则用指针坐标命中测试。没有目标便直接返回，**不调用** `preventDefault`。
5. 有目标后调用 `preventDefault()` 与 `stopImmediatePropagation()`，再由 `nextWheelGesture` 决定这一事件是否形成一步。
6. 一步形成时，按 `invertDirection` 取前进/后退，调用 `performStep`。

### 指针命中

- `elementsFromPoint` 返回当前指针下从最上层到底层的一系列元素（会深入 open shadow root）。第一个可见且矩形覆盖指针对应坐标的 `<video>` 即目标。
- 这使播放器自己叠在画面上的按钮 / 进度条 / 蒙层不会挡住控制；只要坐标落在视频矩形内，底层 `<video>` 仍会被命中。
- 没有直接命中时，再检查命中元素内 open shadow root 的 `<video>`，最后才回退到文档中所有可见视频的矩形包围测试。
- 可见性要求：`isConnected`、至少 `32×18` CSS 像素、在视口内有交集、`display` 不是 none、`visibility` 不是 hidden/collapse、`opacity != 0`。
- `videoFromEventPath` 优先用于事件来源本身位于视频影子树或视频元素上的情况（也能覆盖 closed shadow root 的事件路径）。非全屏时，路径里有可见视频就意味着指针确实命中该视频。

### 全屏

- `document.fullscreenElement || document.webkitFullscreenElement` 存在时，**不再做指针矩形判定**。
- 事件路径里有可见视频就用它；全屏元素自身是 `<video>` 则用它；否则遍历全屏子树（含 open shadow root，元素上限 6000 防止异常页面卡顿），按“正在播放 > 最近操作过的视频 > 面积更大”挑选。
- 全屏元素里没有可见视频时返回 `null`，不会退而求其次去控制普通页面的视频。
- 跨源 iframe 内由 iframe 自己的内容脚本来判断；`all_frames: true` 已启用。

## 手势判定

`nextWheelGesture(previous, { video, delta, deltaMode, now })` 的规则：

- 方向改变、目标视频改变，或距上一次同向 wheel 事件超过 **160 ms**：开启新手势。
- `deltaMode != 0`（行 / 页滚动）或 `|delta| >= 60`：视为离散滚轮刻度，每个事件一步。
- 更小的小数 / 像素 delta（触控板常见）：累计到 **60** 才触发一步，置 `steppedInGesture`；后续小事件直到下一个手势才再累计。
- 离散事件不会被 `steppedInGesture` 阻止，所以快速滚轮刻度仍是一格一步。

这能避免触控板惯性阶段连续跳很多步，同时尽量保留普通滚轮的逐格手感。它是启发式判定，不区分具体硬件型号。

## 秒步进与帧步进

### 秒

目标时间 = `currentTime + direction × seconds`，再夹到边界：

- `duration` 为有限正数：`[0, duration]`；
- `duration` 不是有限值（直播 / DVR）：用 `video.seekable` 的第一段起点与最后一段终点；没有可用范围则不设上界。

### 帧

按帧不能直接用 `currentTime ± frames/fps`：Chromium 会用微秒存储 `currentTime`，刚好落在帧边界时取整后可能仍显示上一帧，反向则可能多退一帧。`getFrameStepTarget` 的做法：

1. 从 `requestVideoFrameCallback` 取得的 `mediaTime` 保存为当前屏幕帧的锚点 `framePts`。
2. 如果锚点可用（`currentTime - framePts` 落在当前帧时长内），目标 = `framePts + direction × frames / fps + safeOffset`，其中 `safeOffset` 是原偏移被夹在安全区间 `[ε, 1/fps − ε]` 后的值，`ε = min(0.0005, 1/fps × 5%)`。这样既保持在目标帧内部，也基本保留 `frames/fps` 的时间增量。
3. 没有可用锚点时回退到 `currentTime + direction × frames / fps + ε`；初始锚点缺失时仍能跨过帧边界。
4. 最后再夹到与秒步进相同的播放边界。

每次 seek 都会触发 `seeking` 事件，此时把 `framePts` 清空；新帧呈现后 `requestVideoFrameCallback` 会重新填入，避免快速连续滚动时拿旧帧做锚点。`emptied` 会重置该视频的帧率学习状态。

### 帧率学习

- 在 `play` 事件（捕获阶段）和内容脚本初始化时已经在播放的视频上，调用 `requestVideoFrameCallback` 注册观察者。
- 每次回调比较上次的 `mediaTime`、`presentedFrames`。`elapsed` 在 4 ms–200 ms，`frameCount` 在 1–30，算得 5–240 fps 时记为样本；保留最近 7 个，取中位数。
- 自动模式：有 `meta.fps` 则使用它，否则用 30 兜底；`resolveFrameRate` 会把接近标准值的结果吸附到 23.976 / 24 / 25 / 29.97 / 30 / 48 / 50 / 59.94 / 60 / 120。
- 手动模式：直接使用设置中的数值，不看检测结果。

在 24 fps 的测试片上，E2E 验证了“先播放学习，再播到帧边界，按一次滚轮确实进入下一帧（`mediaTime` 增量 ≈ 1/24）”，也验证了暂停状态下前进/后退的 `mediaTime` 差正好一帧。

## 提示层

- 第一次需要时创建一个 `<wheelseek-toast>` 自定义元素，挂载到 `document.documentElement`，open shadow root 内是隔离的全部样式和 `role=status` 节点。
- host 使用原生 `popover="manual"` + `showPopover()` 进入 top layer；因此通知在普通页面和容器全屏中都能显示。若浏览器因原生 `<video>` 全屏拒绝 popover，会退回把 host 移入非视频的全屏容器。
- 每次显示时如果 popover 已经打开，会先 `hidePopover()` 再 `showPopover()`，把它重新排到 top layer 末尾。这样即使提示在进入全屏之前就已显示，进入全屏后的下一次步进仍会把提示重新放到全屏元素之上。
- host 设置 `pointer-events: none`，不会挡住视频控件；显示约 1100 ms，退出动画 190 ms。连续滚动会更新文字并重新计时。
- 文案根据当前设置生成：“快进 / 快退 × 秒或帧”、`当前时间 / 总时长`；按帧自动暂停了正在播放的视频时追加“· 已暂停”。时长不是有限值时显示“直播”。

## 界面语言

- `shared.js` 的 `MESSAGES` 提供 `zh_CN`、`en`、`ja`、`ko`、`ru` 五套界面文案，覆盖弹窗、无障碍标签、步进提示与动态数量词；`resolveLanguage()` 把设置值 `auto` 解析为 `chrome.i18n.getUILanguage()`，未知浏览器语言回退到英语。
- `settings.language` 存在 `chrome.storage.sync` 中，默认 `auto`。弹窗右下角切换后立即重新渲染当前界面，并更新之后的内容脚本提示。
- `manifest.json` 的名称、描述与默认标题使用 `__MSG_*__`，由 `_locales/{zh_CN,en,ja,ko,ru}/messages.json` 提供给浏览器和扩展管理页使用。
- 非中文界面的长文案在弹窗里允许换行；预设按钮在较长的语言中缩小字号，确保所有组合都不超过 Chrome 的 600 px 弹窗高度。

## 测试说明

### 单元测试（15）

`tests/core.test.mjs` 覆盖：

- 默认设置、非法输入的修复与幂等；
- 帧率吸附、自动 / 手动解析；
- 秒与帧的步长换算、时间边界夹取；
- 帧定位在帧边界、帧内偏移、锚点过期时的结果；
- 时间格式化、滚轮 delta 轴向选择、修饰键严格匹配；
- 离散滚轮、触控板累计、方向 / 视频切换、时间间隔重置。
- 语言解析、五套消息字典完整性、俄语数量词，以及 manifest / `_locales` 文案长度与完整性。

### E2E（23 个场景）

1. 测试页与视频初态；
2. 默认 5 秒快进 / 快退 + 提示文字 + 提示自动隐藏；已接管的事件不会到达页面级 `wheel` 监听器；
3. 视频外侧保持原生页面滚动；
4. 指针位于覆盖视频的播放器按钮上仍能 seek；
5. 自定义秒数、反转方向；
6. Alt / Shift 触发门槛与普通滚轮透传；
7. 总开关关闭后不接管；
8. 暂停状态按帧前进、后退的真实 `mediaTime` 增量；
9. 5 帧步进的真实帧差；
10. 播放时按帧自动暂停且时间正确前进；
11. 关闭“按帧时暂停”后保持播放；
12. 容器全屏，指针在全屏右侧留白也生效；
13. 原生 `<video>` 全屏；
14. 先播放学习自动帧率，再步进一帧；
15. iframe 内视频生效、iframe 外不改变视频；
16. 弹窗默认布局、无溢出、无 console error、明亮主题截图；
17. 按帧模式的 FPS 行出现、暗色主题截图、高度不超 Chrome 600 px 弹窗上限；
18. 所有弹窗选项修改与持久化；
19. 输入校验（0 非法、失焦夹到 0.1；999 → 600；空值恢复）、步进按钮；
20. 总开关禁用 / 启用、恢复默认；
21. 刷新弹窗后设置保留，并检查所有交互控件都有可访问名称；
22. 五种界面语言切换、重新加载后持久化、两种步进模式下都不溢出；内容脚本提示按所选语言显示；
23. 无页面 / 弹窗 console error。

E2E 对帧精度的断言基于测试页自己的 `requestVideoFrameCallback` 记录，不只看 `currentTime` 的数字；初始失败时正是因为只比较了 `currentTime` 而发现实际画面仍停在上一帧，之后才加入了帧定位算法。

E2E 还会在两种全屏状态下保存截图用于人工复核。无头 Chromium 的 `elementFromPoint` 不把跨越 fullscreen top-layer 的 popover 算作命中，因此“提示是否真的画在全屏元素之上”采用截图复核，而不是依赖命中测试。

## 打包

`python tools/package.py` 会：

- 读取 `manifest.json` 的版本并校验 `shared.js` 的 `VERSION` 一致；
- 仅拷贝扩展运行必需文件、README / DEVELOPMENT / LICENSE / 第三方声明与 `docs` 图片，**不包含** `tests/`、`tools/`、临时失败截图；
- 在 `dist/WheelSeek-<version>/` 生成已解压目录；
- 生成 zip（根目录直接是 `manifest.json`）与 `WheelSeek-<version>.zip.sha256`。

## 手工验收建议

1. 在 Chrome 中加载解压目录，刷新一个真实视频网站页面，确认视频上滚轮能 seek、页面其他区域仍能滚动。
2. 在 YouTube / B 站类播放器中，把指针移到进度条 / 播放按钮上滚动，确认时间仍会变化。
3. 点击播放器全屏按钮，把指针放在视频外空白处滚动，确认仍能控制，再退出全屏。
4. 用弹窗切到“按帧 / 1 帧 / 自动”，播放几秒后暂停并步进，观察是否每次只变化一帧。
5. 在 `file://` 视频上确认已开启“允许访问文件网址”。

## 已知边界

- 只支持 HTML5 `<video>` 的 `currentTime` 寻址；Canvas / WebGL 自绘、Flash 等无法控制。
- 受 DRM 保护或站点自定义逻辑限制的播放器，如果拒绝 `currentTime` 写入则不会生效。
- 自动帧率依赖观察到的帧；从打开起就没播放过的视频只能先用 30 fps，VFR 视频建议手动指定。
- “视频画面”按视频的 CSS 包围盒判断，不分析实际像素；覆盖在画面上的自定义元素仍视为播放区域，但被完全无关的全屏遮罩覆盖时的行为不做特殊识别。
- 没有浏览器内置的快捷键绑定；扩展只响应滚轮及其 Alt / Shift 组合。

## 测试媒体

`tests/fixtures/downloads/sintel-trailer.mp4` 来自 W3C 托管的 Sintel 预告片，仅用于自动化测试，不随扩展发布包分发。版权与许可见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
