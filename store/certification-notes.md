# Notes for certification

Thank you for reviewing WheelSeek. It is a Manifest V3 extension with no remote code and no data collection.

How to test:

1. Open https://zta-misaki.github.io/WheelSeek/try.html in Microsoft Edge. It contains a standard HTML5 `<video>` test clip.
2. Click the WheelSeek icon in the toolbar. Defaults: enabled, seconds mode, 5 seconds, "scroll down = forward", modifier = none.
3. Put the mouse pointer over the video image and scroll the mouse wheel down once. The video should jump forward 5 seconds, and a small "快进 5 秒" toast should appear at the top of the video.
4. Scroll the wheel up once to jump back 5 seconds.
5. Open the popup and switch to "按帧" (frames). Step with the wheel to advance or rewind the configured number of frames. Frame mode pauses playback by default.
6. Optional: Start video playback, press the fullscreen button on the native video controls, then scroll the wheel anywhere in the fullscreen area. The time should change and the toast should remain visible.
7. Move the pointer outside the video (for example, the page background). The wheel should scroll the page normally and the video time should not change. Ctrl/Cmd + wheel should also pass through.

Notes:

- The extension needs content-script access to all URLs so it can detect whether the pointer is over an HTML5 video, or whether a video is fullscreen, on any site.
- Only the `storage` permission is declared. Settings are stored with `chrome.storage.sync`.
- No network requests are made by the extension. There is no remote code.
- No test accounts or credentials are required.
- The extension does not collect or transmit user data. The privacy policy is at https://zta-misaki.github.io/WheelSeek/privacy.html.
- The popup's bottom row includes an interface-language menu (Simplified Chinese, English, Japanese, Korean, Russian; Auto follows the browser). Chrome's `_locales` directory localizes the extension name and description.

Source and usage documentation:

- https://github.com/ZTA-misaki/WheelSeek
- https://github.com/ZTA-misaki/WheelSeek/blob/main/README.md
