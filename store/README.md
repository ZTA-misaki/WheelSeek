# Microsoft Edge Add-ons 上架包

这是 WheelSeek 提交到 [Microsoft Edge Add-ons](https://microsoftedge.microsoft.com/) 所用的素材和填写稿。扩展代码和发布 ZIP 不因上架而变化。

## 为什么通过商店安装

Microsoft Edge 和 Chrome 一样，对普通用户只提供商店安装体验。自托管的 `.crx` 在 Windows 和 macOS 会被拦截，不能作为双击安装包。上架 Microsoft Edge Add-ons 后，商店页面会提供原生的“获取”按钮，用户点击后由浏览器弹出安装确认。

Microsoft Edge 开发者注册 **免费**，可以用个人 GitHub 账号登录 Partner Center 后注册，无需额外付费。提交后需要等待 Microsoft 认证。

## 当前状态

- **扩展 ZIP**：已准备，`../dist/WheelSeek-1.1.0.zip`（由 `python tools/package.py` 生成；manifest 位于 ZIP 根目录）。
- **版本**：1.1.0
- **商店素材**：已在 `assets/` 中准备。
- **提交状态**：已暂停，尚未提交（未创建 Edge 开发者账户）。恢复该流程后，请在此记录 Partner Center 产品 ID、商店 URL 和审核状态。

登录入口：<https://partner.microsoft.com/dashboard/microsoftedge/public/login>  
官方文档：[发布 Microsoft Edge 扩展](https://learn.microsoft.com/en-us/microsoft-edge/extensions/publish/publish-extension)

## 提交流程与填写值

1. 打开 Partner Center，登录后进入 **Microsoft Edge** 工作区，选择 **Create new extension**。
2. 上传 `../dist/WheelSeek-1.1.0.zip`。
3. **Availability**：Visibility 选择 `Public`；Markets 保持默认的全部市场。
4. **Properties**：
   - Category：`Productivity`
   - Website：`https://zta-misaki.github.io/WheelSeek/`
   - Support contact detail：`https://github.com/ZTA-misaki/WheelSeek/issues`
   - Mature content：不勾选
5. **Privacy**：按 [`privacy-practices.md`](privacy-practices.md) 逐项填写；隐私政策 URL 为 <https://zta-misaki.github.io/WheelSeek/privacy.html>。
6. **Store listings**：按 [`listing.md`](listing.md) 填写名称、短描述、长描述、搜索词和素材；文案在 [`listing.md`](listing.md)，素材在 [`assets/`](assets/)。
7. **Publish** → 在 **Notes for certification** 中粘贴 [`certification-notes.md`](certification-notes.md)，再点击 Publish 提交审核。
8. 审核状态变化后，把商店 URL 记录到本文件，并把 `docs/index.html` 的主要下载按钮改成商店安装链接。

## 素材清单

| 文件 | 用途 | 尺寸 |
| --- | --- | --- |
| `assets/store-icon-300.png` | Extension logo（推荐 300×300，最小 128×128） | 300×300 |
| `assets/store-icon-128.png` | 同一 Logo 的小尺寸备用 | 128×128 |
| `assets/screenshot-1.png` | 商店截图：范围与主界面 | 1280×800 |
| `assets/screenshot-2.png` | 商店截图：按秒 / 按帧 | 1280×800 |
| `assets/screenshot-3.png` | 商店截图：逐帧与提示 | 1280×800 |
| `assets/promo-small-440x280.png` | 小促销磁贴（可选） | 440×280 |
| `assets/promo-large-1400x560.png` | 大促销磁贴（可选） | 1400×560 |

截图与促销图的 HTML/CSS 源文件在 `artwork/`，可直接用浏览器预览和修改后重新截图。`artwork/demo-window.png` 是从官网社交预览图截取的演示画面，用来生成第 3 张商店截图。

## 认证测试说明

完整文案见 [`certification-notes.md`](certification-notes.md)。关键测试页：

<https://zta-misaki.github.io/WheelSeek/try.html>

## 素材来源

商店截图中的视频界面是 WheelSeek 的交互演示（夜航）。官网试用页的示例视频是 Sintel trailer（© Blender Foundation，CC BY 3.0），署名见仓库的 `THIRD_PARTY_NOTICES.md` 和试用页。
