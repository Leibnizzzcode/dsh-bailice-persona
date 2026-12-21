# Third-party notices

## `icon.png`

`icon.png` is the application icon inherited from the original 大肥鱼桌宠 project (`sprites/icon.png`) and is redistributed here without visual modification. The same artwork is also embedded as a data URI in `client.js`.

## Bundled desktop pet runtime (`pet-runtime/`)

The Windows release asset `dsh-bailice-persona-pet-runtime-win-x64-2.1.0.zip`, and the full release archive, include a PyInstaller `onedir` build of the original 大肥鱼桌宠 desktop application. Its `桌宠.py`, `ui_console.py`, and supporting modules and artwork are copied from that project under the MIT License below. The bundled build additionally adds only: (a) a `quit` command handled by the existing single-instance pipe, so the plugin can stop the pet process it launched; and (b) an optional `BAILICE_PET_DATA_DIR` environment override so an existing user data directory can be reused.

The frozen runtime contains third-party components, including Python, PySide6/Qt, requests, mss, and PyInstaller bootloader components. They remain under their respective licenses; license notices shipped inside the runtime (for example under `_internal/assets/icons` and `_internal/*.dist-info`) are kept intact. Qt/PySide6 are available under LGPLv3/GPLv3/commercial terms; this repository's MIT License applies only to the plugin's own code, not to those components. The runtime archive is provided as-is for use with this plugin; users who redistribute it should review the third-party notices bundled with it.

```
MIT License

Copyright (c) 2026 mdd111

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
