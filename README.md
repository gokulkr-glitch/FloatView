# FloatView

FloatView is a Windows floating transparent image and logo overlay utility. PNG alpha is preserved from the source file through its persistent copy and the transparent Electron overlay window. Imported files are copied into Electron's per-user application data folder and remain available after the app restarts.

## Run locally

1. Install Node.js (LTS recommended).
2. From the project folder run `npm install`.
3. Run the alpha/overlay regression test with `npm test`.
4. Start the desktop app with `npm start`.

## Build a Windows release

Run `npm install`, then `npm run dist:win` on Windows. This creates a per-user Windows x64 NSIS installer at `dist/FloatView-Setup-1.0.0-x64.exe`, with Start Menu and desktop shortcuts. The installer bundles `assets` as resources outside `app.asar`; the app resolves the built-in manifest from that installed resources directory. Imported images and settings remain in Electron's per-user application data folder, outside the installation. Updates preserve that folder, and uninstall is configured not to remove it.

The installer is currently unsigned because no code-signing certificate is configured. Windows may show an unverified-publisher or SmartScreen warning. Do not bypass warnings on builds from untrusted sources.

### Batch 7 release verification

- Build result: Windows x64 NSIS installer built successfully with Electron 45.5.0 and electron-builder 26.18.0.
- Installer: `dist/FloatView-Setup-1.0.0-x64.exe` (121,506,587 bytes; unsigned).
- Automated tests: `npm test` passed, 3/3 tests.
- Dependency audit: `npm audit` reported 0 vulnerabilities.
- Package inspection: `app.asar` contains the main process, preload, selector, and floating-window files; all 5 built-in manifest assets and the 7-frame icon were verified in packaged resources.
- The packaged app was launched for a desktop smoke test, but no FloatView window appeared in the desktop window inventory. The installer was not installed. Therefore tray interaction, global shortcuts in a real desktop session, visible alpha transparency, and physical multi-monitor behavior have not been verified.

The NSIS configuration creates a per-user installation with Start Menu and desktop shortcuts, keeps personal data outside the installation, and disables app-data deletion on uninstall. These installer/update/uninstall behaviors are configured but have not been exercised by installing and uninstalling the installer.

The regression tests import four distinct generated PNGs containing transparent and opaque pixels, confirm source bytes and alpha survive persistent copying and custom-protocol serving, and exercise independent overlay settings, visibility, replacement, and closing.

The first window is a selector with separate **Built-in assets** and **My images** sources. Built-in artwork is offline and manifest-driven: add an asset file under `assets/built-in`, then add its ID, display name, category, and relative path to `assets/built-in/manifest.json`. The manifest includes Logos, Watermarks, Icons, and Graphics categories. Search, filter, sort by name/date/recent use, mark favorites, and import multiple PNG, JPG, JPEG, WEBP, GIF, or BMP files into personal categories. **Manage categories** supports creating, renaming, and deleting custom categories; deleting a category moves its images to Uncategorized. Personal image cards support rename/recategorize, replace-from-file, and confirmed deletion.

Preview shows image dimensions and whether transparent pixels were detected; the checkerboard appears only behind the preview image. Choose a monitor for a new overlay, then click **Place on Screen** and confirm. Canceling the preview creates no overlay. By default, each placement creates a new overlay; choose an existing overlay in the preview only when you intend to replace it. **Manage overlays** lists every open window by its unique overlay ID, filename, and display. Hide or show overlays independently, use **Hide all** or **Show all**, and close one or all overlays without affecting the others. Overlays are independent, always-on-top, frameless, and transparent. A newly placed overlay shows only its image. Click the image to reveal that overlay's editing controls; **Hide Controls** returns it to image-only mode without changing its settings. Clicking outside the image or switching to another window hides the controls. Control visibility is independent for each overlay. Drag the image or its compact handle to move it; drag a corner handle to resize. Aspect ratio is maintained by default; **Stretch** enables free stretching. Each overlay has its own 10–100% opacity, clockwise/counterclockwise rotation, movement lock, click-through, stretch, and size settings. Use **Reset size**, **Reset rotation**, and **Reset opacity** independently, or **Reset all**. Focus a corner resize handle and press an arrow key to resize in 10-pixel steps. Click-through hides the editing controls while mouse input passes through; use the configured global click-through shortcut to disable it and restore controls, or turn it off for that specific overlay in **Manage overlays**.

The **Recently used** row remembers the last 12 opened images across restarts. Click a star on an asset to save it as a favorite, then use the **Favorites** filter to find it quickly. Favorites are saved across restarts.

Overlay bounds and settings are saved in Electron's user-data folder and restored when FloatView starts. Coordinates use Electron screen-coordinate device-independent pixels; display IDs, labels, work areas, and scale factors are recorded for recovery. If a display is disconnected or its work area changes, overlays are brought back into a connected display's work area. In **Manage overlays**, **Reset layout** arranges active overlays on the primary display and **Restore previous session** replaces the current overlays with the last saved non-empty session.

## Keyboard shortcuts

Global shortcuts work while another application is active. On Windows, `CommandOrControl` is displayed and handled as `Ctrl`.

| Action | Default shortcut | Other choices in Settings | Notes |
| --- | --- | --- | --- |
| Show/hide the selector | `Ctrl+Shift+Space` | `Ctrl+Alt+Space`; `Ctrl+Shift+F10` | Remains enabled globally. |
| Switch the active overlay to the next library image | `Ctrl+Shift+Right` | `Ctrl+Alt+Right`; `Ctrl+Shift+PageDown` | Quick switching can be disabled in Settings. It changes the active overlay rather than opening a duplicate. |
| Switch the active overlay to the previous library image | `Ctrl+Shift+Left` | `Ctrl+Alt+Left`; `Ctrl+Shift+PageUp` | Quick switching can be disabled in Settings. |
| Toggle click-through on the active overlay | `Ctrl+Shift+Alt+I` | `Ctrl+Shift+F11`; `Ctrl+Alt+Shift+F10` | Recovery shortcut when the overlay ignores mouse input. |

Shortcut assignments are configurable in **Settings**. Enabled actions must use distinct combinations. If Windows or another application already owns a combination, FloatView reports the conflict and restores the previous working shortcuts.

| In-app keyboard action | Key |
| --- | --- |
| Move selection across the thumbnail grid | `ArrowLeft`, `ArrowRight`, `ArrowUp`, `ArrowDown` |
| Select the first or last thumbnail | `Home`, `End` |
| Preview the selected asset | `Enter` |
| Cancel/back out of a dialog, or hide the selector when no dialog is open | `Escape` |
| Resize a focused floating-window corner handle | `ArrowLeft`, `ArrowRight`, `ArrowUp`, `ArrowDown` (10-pixel steps) |

When browsing the asset grid, arrow keys move the selected thumbnail; `Home` and `End` jump to the first and last thumbnail. `Enter` previews the focused asset. `Escape` cancels or returns from an open preview/confirmation/settings dialog; when no dialog is open, it hides the selector. Closing the main window also hides FloatView; use the tray icon or selector shortcut to show it again. The tray menu can show/hide overlays, reset their layout, and quit FloatView.

## Architecture and security

Electron main-process code and window lifecycle/IPC handlers are in `main.js`; `preload.js` exposes only the narrow `window.floatView` API used by the renderer; selector and overlay UI code is under `renderer/`. Electron windows use `contextIsolation: true`, `nodeIntegration: false`, and sandboxing. IPC handlers validate their sender and inputs; external navigation and pop-up windows are blocked. The renderer does not receive unrestricted Node.js or filesystem APIs.

## Manual validation

1. **Selector and confirmation:** open FloatView and confirm no overlay is created automatically. Click an asset card and verify the preview shows the image on a checkerboard. Cancel and verify no overlay appears. Reopen the preview, click **Place on Screen**, cancel the confirmation, and verify no overlay appears. Confirm placement and verify an overlay is created.
2. **Manifest and categories:** confirm the built-in selector offers Logos, Watermarks, Icons, and Graphics. Add a test SVG and manifest entry, restart the app, and verify it is available offline in its category.
3. **Alpha transparency:** create or choose a PNG with a transparent center and opaque colored pixels around it. Verify the preview checkerboard is visible only in the preview, then place the PNG over a desktop window with distinct content and confirm the hole reveals that content (not a checkerboard, black, or white fill). Repeat with an alpha WEBP when available. JPEG should appear as an ordinary opaque rectangle.
4. **Import and persistence:** click **My images**, set an import category, then use **Import images** to select multiple supported formats. Confirm filenames, previews, category filtering, and search. Quit from the tray and restart with `npm start`; confirm the personal images and recent images remain available.
5. **Clean controls and independent overlays:** place at least four different transparent PNG logos. Confirm each starts image-only, click one image to reveal only its controls, and use **Hide Controls** to hide the controls and resize handles without changing its appearance or position. Click the image again to restore controls; click outside the image or switch windows and confirm they hide. Repeat on another overlay and confirm each overlay's controls/settings are independent. Move each image and resize from each corner; verify the image stays proportional by default, then enable **Stretch** and test free resizing. Hide and show one overlay, then use **Hide all** and **Show all**. Change opacity or rotation on one overlay and confirm the others are unaffected.
6. **Replacement and recents:** select an existing overlay in the preview's placement target, confirm replacement, and confirm the existing overlay changes without creating another window. Open several assets and confirm the **Recently used** row updates and persists after restart.
7. **Opacity, rotation, and click-through:** set opacity to 50% and confirm transparent PNG areas still reveal the desktop. Rotate clockwise and counterclockwise, then resize and confirm the image remains undistorted. Enable click-through and test that clicks pass to the application underneath and controls disappear; use the configured recovery shortcut (default `Ctrl+Shift+Alt+I`) to disable click-through and restore controls, or use the per-overlay control in **Manage overlays**.
8. **Favorites and keyboard navigation:** star an asset, restart FloatView, and confirm the favorite remains set. Filter to favorites. Focus a thumbnail and use the arrow keys and **Enter** to open its preview; cancel it, then use **Escape** to hide the selector.
9. **Global shortcuts and settings:** while another application is active, test the default shortcuts in the table above, including the click-through recovery shortcut. Confirm next/previous replace the active overlay image without adding a window. In **Settings**, try each listed alternate combination, disable/re-enable quick switching, restart FloatView, and verify settings persist. To test conflict handling, assign a combination already registered by another application and confirm FloatView reports the conflict and retains the prior configuration. Check the terminal and renderer DevTools consoles for errors.
10. **Display persistence:** place overlays on displays with different resolutions and scaling, then quit FloatView and restart it. Confirm each overlay's position, size, visibility, image, opacity, rotation, lock, click-through, and stretch mode are restored. Change display resolution or scaling, disconnect the monitor holding an overlay, and verify the overlay returns within the remaining display work area. Test **Reset layout** and **Restore previous session**. Automated tests mock display geometry; physical multi-monitor behavior still requires manual Windows validation.
11. **Asset management:** create, rename, and delete a custom category; verify images in a deleted category move to Uncategorized. Rename, replace, and delete a personal image and confirm the library updates after restart. Sort by each available option, toggle favorites, and verify search and recently used results. In preview, check pixel dimensions, transparency status, and placement on each connected monitor. Test category dialogs and settings with keyboard focus and at a narrower window size.
12. **Windows release:** run `npm run dist:win`, then verify the installer and `dist/win-unpacked/resources/assets/built-in/manifest.json` exist and every manifest asset is present. In a Windows 10/11 test environment, install the unsigned installer only if you trust the build source; verify the Start Menu shortcut, tray, every global shortcut while another app is active, transparent overlays, and multiple monitors. Install an update over the existing installation and confirm the personal library remains. Uninstall and verify the user-data folder remains. These installation, tray, shortcut, and physical-display checks are not covered by the automated suite and remain outstanding for this release.
