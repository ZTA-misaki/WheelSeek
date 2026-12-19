# Third-party notices

WheelSeek's extension code, interface, generated icons, test pages, and test
harness are original to this project. No third-party JavaScript, CSS, fonts,
analytics, or network services are bundled in the extension.

## Sample video (not part of the extension package)

**Sintel trailer**  
Files: `tests/fixtures/downloads/sintel-trailer.mp4` and `docs/media/sintel-trailer.mp4`
Source: <https://media.w3.org/2010/05/sintel/trailer.mp4>  
Credit: *Sintel* © Blender Foundation | <https://durian.blender.org/>  
License: Creative Commons Attribution 3.0 (<https://creativecommons.org/licenses/by/3.0/>)

The trailer is included unmodified as local sample media for the automated
test fixture and for the website's `/try.html` test page. Attribution is shown
on that page. It is excluded from the packaged extension directory and zip
produced by `tools/package.py`.

## Development-only libraries

Pillow and numpy are used only by `tools/generate_icons.py` to draw the icons
and are not distributed with the extension. They are covered by their own
respective licenses (HPND for Pillow; BSD-3-Clause for numpy).
