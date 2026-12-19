<p align="center">
  <a href="https://zta-misaki.github.io/WheelSeek/en/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/en/og-card-dark.png">
      <img src="docs/en/og-card.png" alt="WheelSeek — Let the wheel move time." width="760">
    </picture>
  </a>
</p>

# WheelSeek · Scroll to seek

Turn your mouse wheel into a timeline for web video. **Only when the pointer is over a video, or a video is fullscreen**, scroll down to fast-forward and up to rewind. Set each step in seconds or in frames.

Manifest V3 · Chrome 114+ · v1.1.0

**Language:** English · [简体中文](README.md)

[Website](https://zta-misaki.github.io/WheelSeek/en/) · [Live test](https://zta-misaki.github.io/WheelSeek/en/try.html) · [Download v1.1.0](https://github.com/ZTA-misaki/WheelSeek/releases/latest) · [Feedback](https://github.com/ZTA-misaki/WheelSeek/issues)

## A look inside

| Light theme (seconds) | Dark theme (frames) |
| --- | --- |
| ![WheelSeek popup, light theme, 5-second step, English interface](docs/en/popup-light.png) | ![WheelSeek popup, dark theme, frame stepping, English interface](docs/en/popup-dark.png) |

> Screenshots show the English interface. The same popup also switches to Simplified Chinese, Japanese, Korean, and Russian.

## Features

- **Takes the wheel only over video.** It works when the pointer is inside the video picture, or anywhere inside a video's fullscreen container. Elsewhere, page scrolling is untouched.
- **Step in seconds.** Five seconds by default, adjustable from **0.1 to 600 seconds** (decimals allowed), with `1 / 3 / 5 / 10 / 30 s` presets.
- **Step in frames.** One frame by default, adjustable from **1 to 600 frames**. Frame rate can be detected automatically or set by hand.
- **Frame-accurate positioning.** Uses the presented frame timestamp from `requestVideoFrameCallback` to land on the target frame, so rounding `currentTime` does not leave you on the previous frame.
- **Direction and trigger key.** Scroll down to go forward by default, or reverse it. Use no modifier, hold `Alt`, or hold `Shift`. `Ctrl` / `⌘` + wheel always passes through.
- **Auto-pause for frames.** Frame stepping pauses playback so you can inspect a frame; this can be turned off.
- **Step toast.** A short message above the video shows “Forward 5s”, “Rewind 1 frame”, and the current time. It also works in fullscreen and can be disabled.
- **Touchpad-friendly.** Each regular wheel notch is one step. Small high-resolution trackpad events accumulate to a threshold; inertia after a step does not keep accumulating.
- **Five interface languages.** Simplified Chinese, English, Japanese, Korean and Russian. Switch from the bottom row of the popup; Auto follows the browser. Labels and step toasts change together.
- **And more.** Master switch, autosave, reset to defaults, light/dark themes, videos inside iframes, and clamping at `0`, the end, or the seekable range.

## Install

### Load the release package

1. Download `WheelSeek-1.1.0.zip` from [Releases](https://github.com/ZTA-misaki/WheelSeek/releases/latest) and extract it to a permanent folder. You should see `manifest.json` directly inside it.
2. Open `chrome://extensions` in Chrome (or `edge://extensions` in Edge).
3. Turn on **Developer mode** in the top right.
4. Click **Load unpacked** and choose the extracted folder.
5. Pin **WheelSeek** to the toolbar.
6. Refresh video pages that were already open before installation.

You can also load the `WheelSeek` source folder directly as an unpacked extension. Chrome **114 or newer** is required.

After installation, try it on the [live test page](https://zta-misaki.github.io/WheelSeek/en/try.html) with a real HTML5 video.

### Local files

To control videos opened via `file://`, open WheelSeek's details in `chrome://extensions` or `edge://extensions` and enable **Allow access to file URLs**.

### Pages where extensions cannot run

Chrome and Edge block extensions from modifying built-in pages such as `chrome://`, `edge://`, and the browser's extension store. Regular `http://` and `https://` pages, plus local files with the permission above, work normally.

## Usage

### Scroll on a video

1. Click the WheelSeek toolbar icon and check that the top-right switch says **On**.
2. Put the mouse pointer on the video picture and scroll the wheel:
   - **Scroll down:** fast-forward (5 seconds by default)
   - **Scroll up:** rewind (5 seconds by default)
3. Move the pointer outside the player, to the page background, or sidebar, and the wheel goes back to normal page scrolling.

The “video area” means the rectangle occupied by the video element, including player buttons and overlays on top of it. In fullscreen, any pointer position within a fullscreen `<video>` or a container that holds a video controls that video — including empty space beside it.

### Popup settings

Click the toolbar icon to open the popup. Changes save immediately; there is no separate Save button.

| Setting | Default | Description |
| --- | --- | --- |
| Main switch (top right) | On | When paused, WheelSeek does not intercept the wheel at all |
| Interface language | Auto (browser) | Simplified Chinese / English / 日本語 / 한국어 / Русский; changes apply immediately |
| Unit | Seconds | Switch between **Seconds / Frames**; each remembers its own step |
| Step | 5 s | Seconds: 0.1–600, up to two decimals; frames: integer 1–600 |
| Presets | 5 s | Seconds: 1 / 3 / 5 / 10 / 30; frames: 1 / 5 / 10 / 30 / 60 |
| Frame rate | Auto (30 fallback) | Frames mode only; choose 23.976, 24, 25, 29.97, 30, 48, 50, 59.94, 60 or 120 fps |
| Scroll down | Fast-forward | Switching to “Rewind” reverses both directions |
| Trigger key | None | Optional Alt or Shift, held with the wheel |
| Pause on frames | On | Frames mode only; pauses playback before stepping |
| Show step toast | On | Displays the short overlay above the video |
| Restore defaults | — | Resets every setting above and turns the switch back on |

Type into the step field or use the `−` / `+` buttons. Out-of-range or invalid values are corrected at the allowed boundary when the field loses focus; invalid intermediate values are not saved.

### Frames and frame rate

- Frames mode converts N frames to `N / fps` seconds and anchors the seek to the timestamp of the frame that is actually displayed.
- **Auto** learns the real frame rate while a video plays using `requestVideoFrameCallback`, comparing changes in `presentedFrames` and `mediaTime`.
- If a video has been paused since page load and no frames could be observed, auto mode starts from the **30 fps** fallback and keeps learning during frame steps. For frame-rate-sensitive or variable-frame-rate (VFR) videos, choose a fixed frame rate in the popup.
- Stepping stops at the start, at the end, or at the limits of the seekable range. Live/DVR streams move inside the range supplied by the browser.
- How exact a frame is depends on the video codec, the decoder, and the browser's ability to seek precisely. WheelSeek uses timestamp anchoring to avoid the common off-by-one problem.

### Touchpads and fast scrolling

- Regular wheel: each standard notch is one step, including rapid consecutive notches.
- Precision touchpad: small `wheel` events accumulate to a threshold and then trigger one step. After a step, small inertial events do not accumulate again until a short pause. Reversing direction starts a new gesture immediately.

## Permissions and privacy

- `storage`: saves and syncs settings through `chrome.storage.sync`.
- The content script is declared for `<all_urls>` so it can work on any site with a video. Chrome/Edge therefore warn that it can “read and change all your data on all websites”. Locally, and only on a wheel event, it reads the video element's geometry and playback state to decide whether to take the wheel.
- **No network requests, remote scripts, analytics, ads or accounts.** Settings live in extension storage and sync only if browser sync is enabled.
- The extension does not put variables in the page's main world; its toast lives in an isolated Shadow DOM.

Full details: [Privacy Notice](https://zta-misaki.github.io/WheelSeek/en/privacy.html).

## FAQ

**Enabled, but nothing happens?**

Refresh the video page first. Check that the pointer is actually on the video picture, not a sidebar, comments or empty background, and confirm the main switch and trigger-key options. If the page is a built-in browser page or extension store, extensions cannot run there. Canvas/WebGL-drawn players without a `<video>` element are not supported.

**Frame stepping looks like it did not move?**

Check that the frame rate matches the video. Auto mode needs some playback or a few steps to calibrate; a video that was paused from the start first uses the 30 fps estimate. Choose 24 / 25 / 30 fps manually when needed. Stepping forward at the very end also stops at the boundary.

**Why does scrolling over a video no longer scroll the page?**

That is exactly WheelSeek's scope: with the pointer inside the video area, the wheel controls playback. Move the pointer outside the video to scroll the page, or turn the main switch off in the popup.

**Which videos work?**

Any HTML5 `<video>` that allows changing its playback position, including videos inside iframes. Custom players that avoid `<video>` or refuse seeking are out of scope. DRM-protected videos depend on the player and browser.

## Project layout

```text
WheelSeek/
├── manifest.json          # Manifest V3
├── shared.js              # settings model and pure logic (browser / Node)
├── content.js             # wheel interception, video targeting, frame control, toast
├── popup.html/css/js      # settings popup
├── icons/                 # 16 / 32 / 48 / 128 icons
├── _locales/              # browser-facing locale messages: zh_CN / en / ja / ko / ru
├── docs/                  # GitHub Pages site (Chinese + English), screenshots, icons
├── store/                 # Microsoft Edge Add-ons listing copy and assets
├── tests/                 # unit tests, E2E, test pages and sample video
├── tools/                 # icon generation and packaging scripts
├── README.md
├── README.en.md
├── DEVELOPMENT.md
├── THIRD_PARTY_NOTICES.md
└── LICENSE
```

## Development

```bash
node --test tests/core.test.mjs     # 15 pure-logic unit tests
node tests/e2e.mjs                  # 23 headless Chromium E2E scenarios
python tools/package.py             # builds the release into dist/
```

The E2E suite loads the real extension, sends wheel/mouse input and keyboard modifiers with the Chrome DevTools Protocol, and verifies second/frame stepping, real presented-frame timestamps, fullscreen, iframe, popup overflow and setting persistence. See [DEVELOPMENT.md](DEVELOPMENT.md) for implementation notes (in Chinese).

## License

Code is released under the MIT License; see [LICENSE](LICENSE). The Sintel trailer used by the test fixture and live test page is © Blender Foundation and licensed under CC BY 3.0; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
