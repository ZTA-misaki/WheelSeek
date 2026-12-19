# Privacy practices 填写稿

## Single Purpose Description

WheelSeek 的唯一用途是用鼠标滚轮控制网页 HTML5 视频的播放位置：仅在指针位于视频画面内或视频全屏时，按用户设置的秒数或帧数快进、快退。

## Permission justification

### storage

保存用户选择的设置：总开关、界面语言、按秒 / 按帧单位、秒数、帧数、帧率、方向、触发按键、按帧自动暂停和步进提示。设置保存在 `chrome.storage.sync` 中，用于持久化，并在用户开启浏览器同步时跟随浏览器账号同步。不会存储页面内容或浏览记录。

### Host permission（内容脚本，匹配所有网站）

WheelSeek 必须在用户访问的任意网页上本地判断鼠标指针是否位于 HTML5 视频画面内，或当前文档是否处于视频全屏状态。只有这个本地判断为真时，内容脚本才会把滚轮事件用作视频快进 / 快退；它读取视频元素的位置、播放时间、时长、可寻址范围和帧时间戳，不向任何服务器发送网页内容或这些读数。没有仅限具体网站的更窄匹配模式可以实现“在任意网页的视频上生效”。

## Are you using remote code?

**No, I am not using remote code.**

扩展的脚本、样式和图片全部包含在 ZIP 中，不加载远程脚本、远程字体或远程配置。

## Data usage

- **What user data do you plan to collect from users now or in the future?**
  - 不勾选任何类别。WheelSeek 不收集、不上传、不出售个人数据，也没有分析、广告或账号系统。
- **I certify that the following disclosures are true**：
  - 不向第三方出售或转让用户数据（与扩展核心功能无关的用途）。
  - 不将用户数据用于与扩展核心功能无关的用途。
  - 不将用户数据用于确定信用度或用于放贷。
  - 仅收集实现核心功能所需的最少数据（实际为零）。

如果表单文案略有不同，按上述含义选择“不收集数据”的选项并勾选所有适用的合规声明。

## Privacy policy URL

`https://zta-misaki.github.io/WheelSeek/privacy.html`
