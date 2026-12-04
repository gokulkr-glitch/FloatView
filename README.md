# FloatView

FloatView is a cross-platform desktop utility for Windows 10/11 (x64) and macOS (Apple Silicon and Intel). It places transparent PNG, WEBP, and other supported images as independent always-on-top overlays, with an offline built-in asset library, persistent personal image library, global shortcuts, multiple-monitor recovery, and per-overlay editing controls.

FloatView is an Electron desktop application. It is not a browser-only website.

## Table of contents

- [Project goals](#project-goals)
- [Current feature set](#current-feature-set)
- [User interface guide](#user-interface-guide)
- [Keyboard and mouse controls](#keyboard-and-mouse-controls)
- [Built-in asset library](#built-in-asset-library)
- [Personal asset library](#personal-asset-library)
- [Floating overlays](#floating-overlays)
- [Transparency and image rendering](#transparency-and-image-rendering)
- [Multiple monitors and persistence](#multiple-monitors-and-persistence)
- [Notification area and macOS menu bar](#notification-area-and-macos-menu-bar)
- [Architecture](#architecture)
- [Security](#security)
- [Project files](#project-files)
- [Data locations](#data-locations)
- [Development setup](#development-setup)
- [Running and testing](#running-and-testing)
- [Windows installer](#windows-installer)
- [macOS distribution and signing](#macos-distribution-and-signing)
- [Release status](#release-status)
- [Development history and problems solved](#development-history-and-problems-solved)
- [Testing status](#testing-status)
- [Known limitations](#known-limitations)
- [Manual validation checklist](#manual-validation-checklist)
- [Troubleshooting](#troubleshooting)
- [Maintaining built-in assets](#maintaining-built-in-assets)

## Project goals

FloatView was developed to allow users to:

1. Keep logos, watermarks, icons, graphics, and personal images visible above desktop applications.
2. Preserve image transparency, especially for PNG and supported WEBP alpha channels.
3. Open several images at once without accidentally replacing or affecting another overlay.
4. Edit each overlay independently.
5. Remember overlay image, position, size, opacity, rotation, lock state, click-through state, stretch state, and monitor.
6. Use global shortcuts while another application is in the foreground.
7. Keep personal assets outside the installation directory so updates and normal uninstall behavior do not delete the library.

## Current feature set

### Library

- Two image sources: **Built-in assets** and **My images**.
- Search by filename or category.
- Filter by category.
- Filter by favorites.
- Sort by name, date added, or recently used.
- Recently used row containing the latest assets.
- Persistent favorite assets.
- Persistent personal category management.
- Multi-file import for PNG, JPG, JPEG, WEBP, GIF, and BMP.
- Personal image rename, category assignment, replacement, and confirmed deletion.
- Loading, empty, and error states.
- Image preview with dimensions and transparency detection.
- Checkerboard preview background, displayed only for preview/selector transparency analysis.
- Colour-editor output is saved as a new personal PNG asset; source library files are never overwritten.

### Floating overlays

- Independent transparent frameless `BrowserWindow` for each placed asset.
- Stable UUID-based overlay identity.
- Always on top.
- Dragging and corner resizing.
- Optional free-stretch mode.
- 10–100% opacity.
- Clockwise and counterclockwise 90-degree rotation.
- Movement lock.
- Click-through with a global recovery shortcut.
- Hide Controls mode.
- Reset size, reset rotation, reset opacity, and reset all.
- Independent hide/show/close.
- Hide All, Show All, Close All, Reset Layout, and Restore Previous Session.
- Replace an existing overlay instead of opening a duplicate.
- Adaptive monitor-aware control-panel placement.
- Selected-overlay Colour Editor with standard palette, Color 1/Color 2, custom HEX/RGB entry, tint, tolerance-based replacement, boundary-aware flood fill, brush, eraser, eyedropper, undo/redo, and reset.

### Application

- Warm cream-and-forest creative workspace with a matching dark forest startup splash.
- Configurable global shortcuts.
- Quick switching between library assets.
- Windows notification-area and macOS menu-bar controls.
- Persistent settings and overlay session.
- Monitor disconnection and out-of-bounds recovery.
- Windows Start Menu and desktop shortcuts.
- Per-user NSIS installer.

## User interface guide

### Main window

The selector is a compact three-column creative workspace. Windows retains its custom frameless title bar; macOS uses native traffic-light controls with the content inset to avoid overlap:

1. **Title bar** — FloatView brand mark and name, My Images folder shortcut, Settings, and platform-appropriate window controls. Closing hides the library while FloatView stays available in the notification area or menu bar.
2. **Navigation sidebar** — Built-in Assets and My Images source tabs, All Assets, categories, Favorites, and the current selector shortcut.
3. **Asset workspace** — Search, date/name/recent sorting, multi-image import, a recently-used row, and a scrollable adaptive thumbnail grid. The personal-library category and edit tools remain available for My Images.
4. **Preview panel** — A dedicated right-side panel appears after selecting an asset. It shows the image, category, dimensions, transparency status, target overlay, monitor selector, and Place on Screen/Cancel actions.
5. **Overlay manager** — Active overlay count, Hide All, Show All, Reset Layout, Restore Previous Session, Close All, and per-overlay controls.

The selector uses warm cream/beige surfaces, forest-green text and actions, muted gold borders, rounded asset cards, refined Segoe UI/Georgia typography, and subtle hover/focus transitions. Sidebar and asset-grid scrolling are independent. The preview checkerboard is scoped to the preview only.

### Preview and placement

Selecting or activating an image updates the preview panel; it does not place the image. The panel contains:

- Asset name and category.
- A large checkerboard preview frame.
- Pixel dimensions.
- Transparency status.
- Placement target:
  - Create a new overlay.
  - Replace a selected active overlay.
- Monitor selection.
- **Cancel**.
- **Place on Screen**.

Canceling or clearing the preview does not create an overlay. Clicking **Place on Screen** opens a second confirmation dialog. The overlay is created only after the confirmation is accepted.

The placement confirmation describes the selected asset and, for replacements, the existing overlay ID and filename.

### Startup splash screen

At launch, FloatView creates a separate frameless splash window and initializes the asset catalog, personal library/settings, previous workspace, display system, and selector. The dark forest-green splash uses original FloatView branding, shows the application version, current stage/status, and an accessible progress bar. Progress updates are sent from main-process initialization checkpoints; the interface reaches 100% only after the selector reports its initial load complete. Initialization errors replace the progress view with a useful message and a quit action.

The splash has its own restricted `splash-preload.js` bridge. It does not expose filesystem or general IPC access. Opening/closing the asset preview does not create or reopen the splash.

### Settings dialog

The Settings dialog contains global shortcut selectors and quick-switch enablement.

- Show or hide selector.
- Next image.
- Previous image.
- Toggle click-through.
- Enable/disable next/previous shortcuts.
- Conflict status.

The application behavior section explains that FloatView remains available from the tray and that personal data is persistent.

### Category manager

The category manager allows:

- Creating a category.
- Renaming a category.
- Deleting a category.
- Viewing category entries.

Deleting a category moves its personal images to **Uncategorized**; it does not delete the images.

### Asset editor

Personal assets can be renamed and moved to a personal category in the asset editor. Built-in assets cannot be renamed or recategorized through this interface.

### Overlay editing UI

The normal state of a floating overlay is intentionally minimal:

- Only the image is visible.
- No control panel.
- No title.
- No filename.
- No selection border.
- No resize handles.
- No visible toolbar.
- No control window intercepting mouse input.

Clicking the image reveals controls for that overlay only. The controls appear outside the image frame:

- **FLOATVIEW** heading and image filename.
- Opacity slider, shown from 10% to 100%.
- Clockwise and counterclockwise 90-degree rotation.
- Lock/Unlock.
- Stretch/Free stretch.
- Click-through.
- Color palette with custom six-digit HEX entry and **Original colors** restoration.
- **Colour Editor**, shown only while this overlay is selected.
- Reset size.
- Reset rotation.
- Reset opacity.
- Reset all.
- Hide Controls.
- Close.
- Recovery help text.

The panel is positioned to the right by default. It falls back to the left, then above or below, and is kept inside the available work area of the image’s display. The panel moves when the image moves or resizes and does not cover the image.

Four small corner handles appear on selection. They provide mouse and keyboard resizing.

Clicking outside the overlay, losing the overlay window focus, or clicking **Hide Controls** removes the panel and selection frame completely. Click the image again to show it.

### Colour Editor

Open the selected overlay's **Colour Editor** control to expand the editing panel beside the image. Its compact 72-colour palette includes standard hues, shades, greys, pastels, and vivid colours. **Color 1** and **Color 2** are independent selections; the active slot is highlighted. The custom picker, `#RRGGBB` HEX field, and integer RGB fields update that slot.

Choose a tool, then act on the editor's checkerboard-backed canvas:

- **Tint** recolours non-transparent pixels while preserving their original alpha.
- **Replace colour** samples the clicked pixel and replaces matching visible pixels across the image using the tolerance slider.
- **Fill region** uses a four-connected flood fill and does not cross pixels outside the selected colour tolerance. Transparent pixels are not filled.
- **Brush** paints with a soft edge and preserves existing alpha by default. Enable **Paint transparent pixels opaque** to add visible pixels on transparent areas.
- **Eraser** restores original source pixels under its stroke.
- **Eyedropper** samples a visible pixel into the active colour slot.

Completed tool actions and brush strokes can be undone/redone. **Reset original** discards current edits in the editor. **Cancel** returns to the unchanged overlay image. **Save copy** writes a separate PNG asset to My Images without changing the displayed overlay. **Apply to overlay** writes a separate PNG and switches only that overlay to the new asset; the source library image remains untouched. Raster edits preserve source pixel dimensions and alpha. JPEG/SVG inputs are rasterized to PNG for edited output.

The editor is limited to 24 megapixels and saved PNGs to 32 MB. Undo snapshots are kept in memory per open overlay (up to 256 MB); closing the editor discards unsaved work. SVGs that Chromium cannot rasterize (for example, because of unsupported external references) cannot be pixel-edited. Animated image edits capture the rendered frame at edit time and save a still PNG.

### Colour Editor

Open the selected overlay's **Colour Editor** control to expand the editing panel beside the image. Its compact 72-colour palette includes standard hues, shades, greys, pastels, and vivid colours. **Color 1** and **Color 2** are independent selections; the active slot is highlighted. The custom picker, `#RRGGBB` HEX field, and integer RGB fields update that slot.

Choose an editing tool, then act on the editor's checkerboard-backed canvas:

- **Tint** recolours non-transparent pixels while preserving their original alpha.
- **Replace colour** samples the clicked pixel and replaces matching visible pixels across the image, using the tolerance slider.
- **Fill region** uses a four-connected flood fill and does not cross pixels outside the selected colour tolerance. Transparent pixels are not filled.
- **Brush** paints with a soft edge. It retains existing alpha by default; enable **Paint transparent pixels opaque** to add visible pixels on transparent areas.
- **Eraser** restores original source pixels under its stroke.
- **Eyedropper** samples a visible pixel into the active colour slot.

Each completed tool action (or brush stroke) can be undone/redone. **Reset original** discards current edits in the editor. **Cancel** returns to the unchanged overlay image. **Save copy** writes a separate PNG asset to My Images without changing the displayed overlay. **Apply to overlay** writes a separate PNG asset and switches only this overlay to that new asset; the imported/built-in source remains untouched. Raster edits preserve the source pixel dimensions and alpha channel. JPEG/SVG inputs are rasterized to PNG for edited output.

The editor is limited to 24 megapixels and saved PNGs to 32 MB. Undo snapshots are kept in memory per open overlay (up to 256 MB); closing the editor discards unsaved work. SVGs that cannot be rasterized by Chromium (for example, because of unsupported external references) cannot be pixel-edited. Animated image edits capture the rendered frame at edit time and save a still PNG.

## Keyboard and mouse controls

### Global shortcuts

`CommandOrControl` means `Ctrl` on Windows and `Command` on macOS. FloatView uses `Command+Shift+F10` as the macOS selector default; Windows keeps `Ctrl+Shift+Space`. The macOS default avoids the common Spotlight shortcut.

| Action | Default | Alternatives | Behavior |
| --- | --- | --- | --- |
| Show/hide selector | Windows: `Ctrl+Shift+Space`; macOS: `Command+Shift+F10` | Windows: `Ctrl+Alt+Space`, `Ctrl+Shift+F10`; macOS: `Command+Option+Space`, `Command+Shift+Space` | Works when another application is active. |
| Next image | `Ctrl+Shift+Right` | `Ctrl+Alt+Right`, `Ctrl+Shift+PageDown` | Switches the active overlay’s asset. |
| Previous image | `Ctrl+Shift+Left` | `Ctrl+Alt+Left`, `Ctrl+Shift+PageUp` | Switches the active overlay’s asset. |
| Toggle click-through | Windows: `Ctrl+Shift+Alt+I`; macOS: `Command+Shift+Option+I` | Also keeps `Ctrl/Command+Shift+Option+F10` registered as a recovery shortcut | Disables click-through even when an overlay does not accept direct mouse input. |

Quick switching is disabled independently through Settings if required.

### Selector keyboard navigation

| Key | Action |
| --- | --- |
| Arrow Left | Move selection left |
| Arrow Right | Move selection right |
| Arrow Up | Move selection up by a grid row |
| Arrow Down | Move selection down by a grid row |
| Home | Select the first asset |
| End | Select the last asset |
| Enter | Open the selected asset preview |
| Escape | Close the selector when no dialog is open; cancel or back out of an open dialog first |

Arrow-key movement uses the number of thumbnail columns visible in the grid. A focused thumbnail has an accent selection outline.

### Overlay mouse controls

- Click the image: show controls for that overlay.
- Drag the image: move the overlay.
- Drag a corner handle: resize.
- Open a corner handle in keyboard focus: arrow keys resize in 10-pixel steps.
- Lock: prevent moving.
- Stretch: allow each dimension to stretch independently.
- Hide Controls: remove panel and selection decorations without changing settings.
- Close: close only that overlay.

### Dialog keyboard behavior

Native `<dialog>` elements provide modal focus behavior. `Escape` is also handled by the selector when no preview, confirmation, settings, category, or asset-edit dialog is open.

## Built-in asset library

Built-in assets are stored in `assets/built-in` and are offline resources. The manifest is `assets/built-in/manifest.json`.

The current manifest is organized into:

- Logos
- Watermarks
- Icons
- Graphics

Current assets:

| ID | Name | Category | Asset |
| --- | --- | --- | --- |
| `builtin:logo-aurora` | Aurora | Logos | `logos/aurora.svg` |
| `builtin:logo-orbit` | Orbit | Logos | `logos/orbit.svg` |
| `builtin:watermark-floatview` | FloatView watermark | Watermarks | `watermarks/floatview.svg` |
| `builtin:icon-compass` | Compass | Icons | `icons/compass.svg` |
| `builtin:abstract-prism` | Prism | Graphics | `graphics/prism.svg` |

## Personal asset library

Personal image imports are copied into Electron’s application data directory, not into the installation directory.

Supported formats:

- PNG
- JPG
- JPEG
- WEBP
- GIF
- BMP

Images may be imported in a batch. Invalid or unsupported entries are reported individually where possible.

Personal assets support:

- Custom categories.
- Rename.
- Category move.
- Replacement of file contents while preserving the stable asset ID.
- Deletion with confirmation.
- Favorites.
- Search.
- Sorting.
- Recently used tracking.

Deleting a personal image:

1. Requires confirmation.
2. Removes the library record.
3. Removes it from favorites and recent tracking.
4. Closes active overlays that use the asset.
5. Attempts to delete the copied persistent file.

## Floating overlays

Each placed asset receives a random UUID independent of its filename or asset ID. Overlays remain independent even if they contain the same asset.

Opening another asset does not replace an existing overlay unless the selector’s **Placement target** explicitly chooses an existing overlay.

An active overlay stores:

- Unique overlay ID.
- Selected asset ID.
- Position.
- Width and height.
- Opacity.
- Rotation.
- Locked state.
- Click-through state.
- Free-stretch state.
- Visibility.
- Display ID and label.
- Display scale factor.
- Display work area.

The main application records and restores these values through the overlay session files.

## Transparency and image rendering

Floating overlay windows use:

- `transparent: true`.
- `backgroundColor: '#00000000'`.
- `frame: false`.
- No permanent CSS background behind the image.
- `object-fit: contain` by default.
- `object-fit: fill` for free-stretch mode.
- Alpha-preserving source loading and serving.

No checkerboard is added to floating overlays. The checkerboard exists only in the library preview panel. Transparent pixels reveal the desktop or application behind the overlay window.

JPEG files remain opaque as expected. PNG and supported WEBP alpha should remain transparent. GIF and BMP behavior follows Electron/browser decoding support.

When click-through is enabled, Electron uses `setIgnoreMouseEvents(true, { forward: true })`. Transparent portions do not need to contain a visible control panel to accept input. Controls are hidden and the window is collapsed to the image bounds before mouse input is passed through.

## Multiple monitors and persistence

Overlay persistence distinguishes the image frame from a temporarily expanded control-window frame.

When controls are hidden, the BrowserWindow bounds equal the persisted image bounds. When controls are shown, the window expands to include the outside control panel. The persisted session is tied to the image bounds rather than the expanded window bounds.

Display information includes:

- Display ID.
- Display label.
- Work area.
- Scale factor.
- Image bounds.

On display changes:

1. The app listens for display-added, display-removed, and display-metrics-changed events.
2. It matches the overlay to a known display using ID or label.
3. It falls back to display geometry matching and the nearest display.
4. It clamps the image inside a connected display work area.
5. It recalculates the outside control-panel placement.

The control panel placement algorithm:

1. Try to the right of the image.
2. Try to the left.
3. Try above.
4. Try below.
5. Clamp the final panel rectangle inside the work area.

This prevents panel coordinates from becoming unrelated to the image frame. It is recalculated for movement, resizing, rotation, display changes, and panel-size changes.

Reset Layout moves active overlays onto the primary display. Restore Previous Session replaces current overlays with the last non-empty saved session.

## Notification area and macOS menu bar

Closing or hiding the main window does not quit FloatView. Windows keeps its existing notification-area menu:

- Show selector.
- Show all overlays.
- Hide all overlays.
- Reset overlay layout.
- Quit FloatView.

On macOS, one template-style FloatView status icon provides **Show Asset Library**, **Show/Hide Overlays**, **Preferences**, and **Quit FloatView**. The application menu provides the same core actions, and activating the Dock icon shows the library. Hiding or closing the library leaves FloatView available in the menu bar; quitting is explicit. No additional notification-area icon is created.

FloatView also keeps an application instance lock. A second application launch asks the existing instance to show the selector instead of starting a second instance.

## Architecture

### Main process

`main.js` owns:

- Application startup and shutdown.
- Main selector window.
- Overlay BrowserWindows.
- Built-in manifest loading.
- Personal library loading.
- File imports and copies.
- Category management.
- Asset favorites and recent assets.
- Shortcuts.
- Tray.
- Display tracking.
- Overlay session persistence.
- IPC handlers.
- Navigation guards.
- Custom `floatview://` protocol.

### Preload bridge

`preload.js` uses `contextBridge` and `ipcRenderer`.

It exposes a narrow `window.floatView` API only. It does not expose:

- `require`.
- Electron modules.
- Node.js modules.
- The general filesystem.
- Arbitrary shell commands.
- Generic IPC send/invoke access.

### Renderer processes

`renderer/index.html`, `renderer/styles.css`, and `renderer/app.js` implement the main selector.

`renderer/floating.html`, `renderer/floating.css`, and `renderer/floating.js` implement each floating overlay.

`renderer/splash.html`, `renderer/splash.css`, and `renderer/splash.js` implement the startup view; `splash-preload.js` exposes only progress, error, and quit actions.

The selector, splash, and overlay renderer do not receive Node.js access.

### BrowserWindow policy

Both application window types use:

```text
contextIsolation: true
nodeIntegration: false
sandbox: true
```

The floating overlays use transparent, frameless, always-on-top BrowserWindows.

On macOS, overlays explicitly use Electron's `floating` always-on-top level. Click-through continues to use Electron's ignore-mouse-events API with event forwarding; click-through recovery is available from a registered global shortcut and the overlay manager. The library uses the native macOS traffic-light window controls while retaining FloatView's existing cream-and-forest interface and custom title-bar actions.

### IPC validation

IPC handlers validate:

- Sender identity for privileged selector operations.
- Sender identity for overlay operations.
- Overlay IDs0.
- Category names.
- Filename names and extensions.
- Asset IDs.
- Shortcut structures.
- Numeric opacity and rotation values.
- Boolean settings.
- Overlay bounds and minimum/maximum dimensions.
- Control-panel dimensions.

External navigation and pop-up windows are blocked.

## Security

Implemented Electron security controls include:

- Context isolation enabled.
- Node integration disabled.
- Sandbox enabled.
- Privileged operations limited to named IPC handlers.
- Main-window IPC operations require the selector webContents.
- Overlay IPC operations require the sender matching an active overlay.
- Edited-image saving is restricted to an active overlay sender and validates PNG data, image dimensions, file size, and filename before creating a new personal asset.
- External navigation blocked.
- Pop-ups denied.
- Custom protocol handling for image resources.
- Image responses allow canvas pixel access from the opaque `file://` renderer origin so image editing works without exposing filesystem access.
- Stable resource paths for personal images and built-in assets.
- No unrestricted renderer filesystem API.
- Filename and category validation.
- Imported file extensions restricted to supported formats.

The preload bridge is the only bridge between renderer code and main-process operations.

## Project files

| Path | Purpose |
| --- | --- |
| `main.js` | Electron main process, windows, IPC, library, tray, shortcuts, persistence, displays |
| `preload.js` | Secure contextBridge API |
| `splash-preload.js` | Restricted startup progress/error/quit bridge |
| `package.json` | npm scripts and platform-specific electron-builder configuration |
| `renderer/index.html` | Main quick-selector UI |
| `renderer/styles.css` | Warm cream and forest-green workspace styles |
| `renderer/app.js` | Selector state and interactions |
| `renderer/splash.html` | Startup screen markup |
| `renderer/splash.css` | Startup screen theme and progress presentation |
| `renderer/splash.js` | Startup stage/progress/error rendering |
| `renderer/floating.html` | Floating overlay markup |
| `renderer/floating.css` | Image-only and control-panel styles |
| `renderer/floating.js` | Drag, resize, controls, and overlay layout behavior |
| `renderer/color-editor-core.js` | Alpha-preserving pixel operations, flood fill, and bounded undo history |
| `assets/built-in/manifest.json` | Built-in asset categories and file paths |
| `assets/built-in/logos/` | Bundled logo assets |
| `assets/built-in/watermarks/` | Bundled watermark assets |
| `assets/built-in/icons/` | Bundled icon assets |
| `assets/built-in/graphics/` | Bundled graphic assets |
| `build/icon.ico` | Existing Windows application and installer icon |
| `build/icon.png` | macOS application and Dock icon |
| `build/entitlements.mac.plist` | Hardened-runtime entitlements for Electron on macOS |
| `test/selector-workflow.js` | Preview and confirmation workflow tests |
| `test/overlay-smoke.js` | Overlay, persistence, transparency, shortcut, and display integration tests |
| `test/floating-controls.js` | Floating control visibility and interaction tests |
| `test/color-editor-core.js` | Palette, alpha preservation, replacement, fill, brush, eraser, and history tests |

## Data locations

Development and installed personal data is stored under Electron's per-user `userData` directory.

Typical Windows location:

```text
%APPDATA%\FloatView\
```

On macOS, Electron places `userData` under the current user's Application Support directory. FloatView resolves both locations at runtime through `app.getPath('userData')`; personal assets and settings are never written inside the installed application bundle.

The exact location is determined by Electron’s `app.getPath('userData')`.

Personal data includes:

- `images/` for copied personal assets.
- `library.json`.
- `personal-categories.json`.
- `recent-images.json`.
- `favorite-images.json`.
- `settings.json`.
- `overlay-session.json`.
- `previous-overlay-session.json`.

Personal data is not placed inside `C:\Program Files` or the installer directory.

## Development setup

Requirements:

- Windows 10/11 x64 or macOS on Apple Silicon/Intel.
- Node.js LTS.
- npm.

Install dependencies:

```powershell
cd C:\Users\ADMIN\Desktop\floatview
npm install
```

Run:

```powershell
npm start
```

Run tests:

```powershell
npm test
```

Build installer:

```powershell
npm run dist:win
```

Build macOS DMG and ZIP distributions (run on a Mac):

```sh
npm run dist:mac:arm64
npm run dist:mac:x64
npm run dist:mac:universal
```

The universal target is available because this app currently has no native Node add-ons. Build each platform on its native OS; Windows does not produce macOS installers.

## Running and testing

The automated suite uses Node’s built-in test runner.

It currently covers:

- Preview-before-placement behavior.
- Confirmed placement.
- Personal and built-in library behavior.
- Image import and persistent copies.
- PNG byte and alpha preservation.
- Transparent custom-protocol serving.
- Independent overlay IDs.
- Independent settings.
- Replacement.
- Hide and close behavior.
- Global shortcut registration and conflicts.
- Mocked two-display geometry.
- Disconnected-display recovery.
- Session restoration.
- Control visibility.
- Hide Controls.
- Outside-click hiding.
- Dragging and resizing.
- Proportional and free-stretch resize behavior.
- Image-only state.
- Right, left, above, and below control-panel placement.
- Image-frame versus expanded-window bounds.

No automated test should claim live Windows compositor behavior unless it has been performed on Windows.

## Windows installer

electron-builder creates a per-user NSIS x64 installer.

`package.json` configures:

- Product: FloatView.
- Architecture: x64.
- Target: NSIS.
- Start Menu shortcut.
- Desktop shortcut.
- User-selectable installation directory.
- Per-user installation.
- App ID `com.floatview.desktop`.
- Built-in assets copied outside `app.asar`.
- Installer icon from `build/icon.ico`.
- `deleteAppDataOnUninstall: false`.

Updates and normal uninstall behavior are not configured to remove Electron userData. Personal images and settings remain unless the user manually removes them.

## macOS distribution and signing

The macOS builder configuration produces a `.app` bundle in both DMG and ZIP targets, with ARM64, x64, or universal architecture selected by the build command. It uses the FloatView PNG icon, bundle identifier `com.floatview.desktop`, hardened runtime, and the Electron runtime entitlements in `build/entitlements.mac.plist`.

For signed and notarized release builds, provide the Developer ID Application certificate through the normal macOS signing keychain and configure Apple notarization credentials using either `APPLE_API_KEY`, `APPLE_API_KEY_ID`, and `APPLE_API_ISSUER`, or `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, and `APPLE_TEAM_ID`. No credentials or certificate are included in this repository. Local builds without signing credentials are for development only; Gatekeeper may warn or block opening the unsigned app. Notarization has not been performed or claimed by this project.

The implemented features do not require Screen Recording or Accessibility permissions. Import/replace operations use native file dialogs and request access only when the user chooses files. Global shortcuts are registered through Electron; if macOS or another application reserves a chosen key combination, select another in FloatView's Settings.

## Release status

The Windows x64 installer was rebuilt successfully on 2026-12-03 using:

- Electron 45.5.0.
- electron-builder 26.18.0.
- Windows packaging target NSIS.

Installer:

```text
dist/FloatView-Setup-1.0.0-x64.exe
```

Absolute path:

```text
C:\Users\ADMIN\Desktop\floatview\dist\FloatView-Setup-1.0.0-x64.exe
```

Current output size:

```text
121,525,645 bytes
```

SHA-256:

```text
363EDB097226B536198505F069AF0C183EF99AEDF31B81BD89A42CC95E7A7D11
```

The installer is unsigned because no code-signing certificate was configured. Windows may show an unverified-publisher or SmartScreen warning.

## Development history and problems solved

### Batch 1–2: Image library and quick selection

Batch 1 established the import, persistent copy, thumbnail, and initial floating-window behavior.

Batch 2 added built-in/My Assets separation, preview selection, recent assets, favorites, search, keyboard navigation, configurable shortcuts, and quick switching.

The implementation avoids automatic overlay placement. A click opens a preview, and a separate confirmation opens the overlay.

### Batch 3: Multiple overlays

Each placed asset needed a stable identity and an independent BrowserWindow. Filenames were not used as overlay identities. UUIDs and per-window settings now isolate overlays.

The Manage overlays interface was added for independent hide/show, click-through, close, hide all, show all, reset layout, and previous-session restore.

### Batch 4: Advanced controls

Advanced controls were added for:

- 10–100% opacity.
- Optional image tint with color-picker and validated custom HEX input; restoring original colors preserves source alpha.
- 90-degree rotation.
- Movement lock.
- Free stretch.
- Click-through.
- Reset actions.
- Corner resize handles.
- Keyboard resize.

Opacity applies at the image element level and does not replace or erase PNG alpha.

### Batch 5: Display management

Display IDs, labels, work areas, scale factors, positions, and bounds were added to session persistence. Reconciliation handles display removal and changed work areas.

### Batch 6: Asset management and UI polish

Custom categories, favorites, recents, sorting, rename, replace, delete, preview metadata, settings, tray controls, loading states, empty states, error states, and dialog-based asset management were added.

### Batch 7: Windows packaging

electron-builder and NSIS were configured. Built-in assets are included as packaged resources outside `app.asar`. Personal images remain in the userData directory.

### Problem: Stale installer did not contain the latest overlay controls

The source was updated to hide overlay controls, but the existing installer had been built before the strict image-only behavior and outside-frame layout changes.

Resolution: rebuild using `npm run dist:win` after source changes and verify the new executable/package output exists. This README documents the rebuilt installer and hash.

### Problem: Controls remained visible or looked faded

The first control implementation hid controls visually but left part of the panel or window in a way that could interfere with the desktop.

Resolution:

- Added `display: none !important` for hidden controls.
- Added `visibility: hidden`.
- Added `pointer-events: none`.
- Added `aria-hidden="true"`.
- Added `inert` for the hidden panel.
- Hid and unhid all resize handles together.
- Collapsed the overlay BrowserWindow to image bounds.

Controls are not solved by lowering opacity. The hidden state is now a real visibility and interaction state.

### Problem: Panel was inside or above the image frame

The original overlay window used the image bounds for the complete window. The panel was laid inside that frame, at the top/right.

Resolution:

- Kept separate image-frame bounds and actual window bounds.
- Added a main-process layout calculation.
- Added a panel-size IPC request.
- Expanded the transparent window to a union rectangle only while controls are visible.
- Positioned the image stage inside the expanded window.
- Stored persisted bounds as image-frame bounds.
- Collapsed the window back to image bounds on hide.

### Problem: Panel positioning was not monitor-aware

Screen placement cannot assume that every monitor is the same size or starts at `(0,0)`. Negative or offset monitor coordinates must be supported.

Resolution:

- Added Electron `screen` work-area calculations.
- Used display matching and nearest-display recovery.
- Applied right/left/above/below placement.
- Clamped panel coordinates to the selected display work area.
- Added regression mocks for a primary 1920×1080 display and a secondary 1080×1920 display with negative Y and scale-factor 1.5.

### Problem: Moving or resizing an expanded window changed the wrong bounds

Native BrowserWindow bounds represented the union of image and panel while controls were visible. Saving those bounds would corrupt image position persistence.

Resolution:

- Added `overlay.imageBounds`.
- IPC `overlay:get-bounds` and `overlay:set-bounds` operate on image bounds.
- Session serialization reads `overlay.imageBounds`.
- Layout expansion updates only the actual Electron window bounds.
- Display reconciliation recalculates from image bounds.

### Problem: Click-through could make an overlay unrecoverable

Applying `setIgnoreMouseEvents(true)` can prevent direct interaction with the overlay.

Resolution:

- Added a global toggle-click-through shortcut.
- Added click-through recovery in the Manage overlays interface.
- Hide controls automatically before click-through is enabled.
- Keep the overlay lock and setting state independent.

### Problem: Native drag/resize could conflict with controls

The renderer previously needed reliable custom pointer movement and resize behavior.

Resolution:

- Pointer handling uses Electron IPC for validated bounds updates.
- Four independent corner handles are used.
- `will-move` rejects movement when locked.
- Keyboard resize is implemented for accessibility.
- Free-stretch and proportional resize are handled separately.

### Problem: Hidden controls could remain in the Electron window

Setting CSS opacity or panel opacity to zero was insufficient because a hidden browser rectangle could still intercept input or appear due to compositor effects.

Resolution:

- `hidden`, `inert`, `aria-hidden`, `display`, `visibility`, and `pointer-events` are all used.
- The BrowserWindow is collapsed to the image bounds.
- The control panel remains physically absent in the normal image-only state.

### Problem: Several overlays needed independent control selection

Showing controls in a shared or separate global window could affect every image.

Resolution:

- Controls remain inside each overlay’s own renderer and BrowserWindow.
- Each renderer owns its own visibility state.
- The main process owns independent overlay IDs and settings.
- The control layout IPC is sender-specific.

### Problem: Shortcut conflicts

Global shortcuts can already belong to Windows or other applications.

Resolution:

- FloatView validates enabled shortcut assignments.
- Electron reports failed registrations.
- Conflicting shortcuts are listed in Settings.
- Failed updates restore the previous registration set.

### Problem: Packaging and resource resolution

Builtin asset resources must not rely on a source path or internet connection after installation.

Resolution:

- Added `assets` as an electron-builder extraResource.
- Manifest resolution is aware of packaged `resourcesPath`.
- The personal image protocol remains separate from the built-in protocol path.
- NSIS keeps personal data outside the installation directory.

### Problem: Preview opening was confused with placement

Clicking an asset could accidentally place it immediately.

Resolution:

- Asset clicks open preview only.
- Preview **Place on Screen** opens a confirmation dialog.
- Only confirmation invokes new-window or replace IPC.
- Canceling every preview/confirmation stage creates no overlay.

### Problem: The requested preview workflow needed a persistent creative workspace

The earlier selector used a dark, compact library and a modal preview. The redesign reference called for a warm cream/forest-green creative-software layout, a persistent right-side preview, and an original FloatView launch screen.

Resolution:

- Retained the existing library, filters, asset actions, overlay manager, and confirmation flow while restructuring the existing selector into a title bar, source/category sidebar, asset workspace, and preview panel.
- Kept preview selection separate from placement; placement still requires the existing explicit confirmation.
- Added a splash window with progress updates tied to actual initialization checkpoints and a selector-ready signal, rather than a timer-driven progress animation.
- Kept splash communication in a dedicated narrow preload bridge and included it in the packaged application file list.

### Problem: Tinting an image could compound its opacity

Tinting by compositing a colored silhouette over a still-visible source image can make the result appear more opaque than the configured opacity.

Resolution:

- Use the source image as a CSS alpha mask for the tint layer.
- Hide the original image only while a tint is active and apply the overlay opacity once to the masked tint.
- Clear the tint to restore the original image and preserve its original alpha.

### Problem: Cross-realm test objects caused strict assertion failures

The Electron smoke test runs `main.js` inside a VM context. Objects returned from IPC can have a different JavaScript realm/prototype, so strict deep equality can report “Values have the same structure but are not reference-equal.”

Resolution:

- Test assertions use JSON/plain-object conversion where appropriate.
- Mock objects remain explicit.
- Package smoke tests compare values instead of relying on cross-realm prototype identity.

### Problem: Test-created temporary directories could disappear during scheduled writes

An overlay session save could run after a test cleaned its temporary directory. This could produce `ENOENT` for the `.tmp` session file.

Resolution:

- Tests wait for persistence writes before cleanup.
- Session persistence remains atomic and asynchronous.
- `saveOverlaySession` is serialized through `overlaySavePromise`.
- Failures are logged rather than silently changing user settings.

## Testing status

### Automated tests passed

Final local automated run:

```text
npm test
6 passed, 0 failed
```

The suite includes:

- `test/selector-workflow.js`
- `test/overlay-smoke.js`
- `test/floating-controls.js`
- `test/color-editor-core.js`

Passing coverage includes:

- Library and preview workflow.
- PNG imports and transparent pixels.
- Alpha custom-protocol response.
- Four independent sample overlays.
- Stable UUID IDs.
- Independent settings.
- Hotkey registration.
- Independent click-through recovery shortcut registration.
- Shortcut conflict rollback.
- Two-display mock.
- External navigation blocking.
- Expanded and collapsed control layout.
- Right/left/above/below control placement.
- Image-frame session bounds.
- Control hiding and independent renderer behavior.
- Colour palette, HEX/RGB input, tint preview, undo/redo, separate-copy save, and per-overlay apply workflow.
- Tint, replacement, enclosed-region fill, brush/eraser, and eyedropper pixel primitives with alpha-preservation checks.
- Edited asset IPC sender validation, PNG decoding, library persistence, and unchanged original image bytes.

### Syntax checks passed

JavaScript syntax checks were run for:

- `main.js`.
- `preload.js`.
- `renderer/color-editor-core.js`.
- `splash-preload.js`.
- `renderer/app.js`.
- `renderer/floating.js`.
- `renderer/splash.js`.
- `test/overlay-smoke.js`.
- `test/floating-controls.js`.
- `test/selector-workflow.js`.

Colour-editor pixel algorithms, alpha preservation, HEX/RGB and palette interaction, preview/undo/redo, save-copy/apply workflows, IPC validation, source asset preservation, and canvas-accessible image responses are covered by automated unit/smoke tests. The editor has not yet been visually exercised in a live Electron window; real Windows/macOS rendering, performance on large images, and brush/eyedropper usability remain manual validation items below.

### Installer build passed

The Windows x64 NSIS installer built successfully. The package output and executable hash were verified.

### Platform validation still required

The current automated tests run in the available Windows development environment. The following Windows behavior still needs physical desktop validation:

- Installing/uninstalling the installer.
- Windows SmartScreen behavior.
- Tray interaction.
- Real global shortcuts outside another app.
- Real transparent compositor behavior.
- Physical monitor movement.
- Mixed-resolution display scaling.
- Monitor unplugging during an active overlay session.
- Corner dragging by mouse on Windows.
- Display work-area edge behavior.
- Live click-through recovery.

The previous packaged-app smoke attempt did not produce a visible FloatView window in the desktop inventory. It was not treated as live desktop verification.

No macOS build or runtime behavior has been tested on an actual Mac. Validate the following on both Apple Silicon and Intel Macs where available:

- Launch, library loading, image import, and persistent userData paths.
- Transparent overlays, image-only idle state, click-to-show controls, outside-click hiding, and Hide Controls.
- Always-on-top behavior, drag, resize, rotation, opacity, click-through and recovery shortcut.
- Multiple overlays and displays, saved positions, and display reconnection.
- Menu-bar icon/menu, application menu, Dock icon/activation, and close-to-menu-bar behavior.
- Unsigned local app launch/Gatekeeper behavior, signed/notarized release, and DMG/ZIP installation.
- Native file-dialog access and any permission prompts.

## Known limitations

1. Windows installer signing and macOS Developer ID signing/notarization require credentials not provided in this repository.
2. Unsigned macOS builds may trigger Gatekeeper warnings.
3. Physical tray/menu-bar, shortcut, multi-monitor, transparency, and click-through behavior still needs live testing on each platform.
4. macOS packaging, permissions, and behavior have not been tested on a Mac.
5. Add/development asset support requires updating the source manifest and assets folder and rebuilding.
6. Some image format behavior depends on Electron/Chromium decoding support.
7. GIF animation behavior is not specially managed by the overlay control implementation.
8. Global shortcut conflict resolution depends on the operating system and other application registrations.
9. Click-through can hide direct controls; the registered recovery shortcut or Manage overlays row is required to regain control.
10. Real monitor geometry and DPI behavior can differ from mocked tests.
11. The app uses a compact desktop UI and may require further responsive adjustments on very small windows.

## Manual validation checklist

### Basic startup

1. Run `npm start`.
2. Confirm the FloatView splash appears and shows initialization stages.
3. Confirm the selector opens after the initial library and workspace load.
4. Confirm no overlay is placed automatically.
5. Confirm the tray icon appears.
6. Close the selector and confirm FloatView stays running in the tray.

### Import and library

1. Open My images.
2. Enter or select an import category.
3. Import several PNG/JPG/JPEG/WEBP/GIF/BMP files.
4. Confirm names and categories appear.
5. Search and filter.
6. Sort by name, date, and recent use.
7. Add/remove favorites.
8. Quit and restart, confirming personal files remain.

### Preview and placement

1. Click a built-in asset.
2. Confirm the right-side preview panel opens.
3. Confirm no overlay is created.
4. Cancel and confirm no overlay exists.
5. Reopen the preview.
6. Select a monitor.
7. Click Place on Screen.
8. Cancel the placement confirmation and confirm no overlay exists.
9. Confirm placement and verify exactly one overlay is created.

### Alpha transparency

1. Create or select a PNG with transparent pixels and opaque pixels.
2. Confirm the preview checkerboard appears.
3. Place the asset over a distinct desktop/application background.
4. Confirm transparent pixels reveal the desktop/application.
5. Confirm no white, black, or preview checkerboard is embedded behind the image.
6. Repeat with transparent WEBP if available.

### Clean overlay controls

1. Place a logo.
2. Wait without interacting.
3. Confirm only the logo is visible.
4. Confirm no title, filename, control panel, border, or handles are visible.
5. Click the image.
6. Confirm a selection frame appears.
7. Confirm the complete panel appears outside the frame.
8. Confirm the panel is to the right, or a valid left/above/below fallback.
9. Move and resize the image.
10. Confirm the panel follows it without covering it.
11. Click outside.
12. Confirm the panel, frame, and handles disappear.
13. Click the image again.
14. Confirm the controls return.

### Overlay editing

1. Set opacity to 50%.
2. Confirm transparent pixels remain transparent.
3. Rotate clockwise and counterclockwise.
4. Resize proportionally.
5. Enable Stretch and test free stretching.
6. Lock movement.
7. Unlock movement.
8. Reset size, rotation, opacity, and all.
9. Click Hide Controls.
10. Confirm settings remain unchanged.
11. Use a corner handle with the mouse and keyboard.

### Multiple overlays

1. Place at least four transparent PNG logos.
2. Confirm every window receives a unique overlay ID.
3. Open one control panel.
4. Confirm no other overlay shows its controls.
5. Move, resize, hide, and close one overlay.
6. Confirm the other overlays remain unchanged.
7. Hide All and Show All.
8. Close All.
9. Replace only one selected overlay.

### Click-through

1. Enable click-through from the overlay or Manage overlays.
2. Confirm controls hide.
3. Confirm mouse input passes through transparent/overlay areas to apps underneath.
4. Use `Ctrl+Shift+Alt+I` or the configured recovery shortcut.
5. Confirm click-through disables and controls become available.
6. Alternatively, disable click-through from Manage overlays.

### Displays

1. Place overlays on multiple monitors.
2. Mix resolution and DPI settings.
3. Move each overlay between monitors.
4. Disconnect the monitor holding an overlay.
5. Confirm the overlay returns to the remaining display work area.
6. Change resolution or scaling.
7. Restart FloatView.
8. Confirm positions, image, size, and settings restore.
9. Test Reset Layout.
10. Test Restore Previous Session.

### Colour Editor

1. Place an image with opaque and transparent pixels and click it to reveal its controls.
2. Open **Colour Editor** and confirm the palette panel appears beside, not over, the image.
3. Select Color 1 and Color 2; click swatches and verify the active slot and selected HEX/RGB values.
4. Enter a custom HEX value and RGB values, checking they update each other.
5. Apply Tint and confirm visible pixels change while transparent pixels stay clear.
6. Undo and redo the tint; test Reset original and Cancel.
7. Test colour replacement on a multi-colour image with low and high tolerance.
8. Fill a bounded region and verify the fill does not cross its boundary.
9. Paint, erase the stroke, and verify alpha is unchanged unless **Paint transparent pixels opaque** is enabled.
10. Eyedrop a visible pixel and confirm the active color updates.
11. Use Save copy and verify the displayed overlay and source asset are unchanged.
12. Use Apply to overlay and verify the selected overlay changes while the source asset stays unchanged.
13. Restart the application and verify applied images remain available as separate personal assets.

### Shortcuts

1. Focus another application.
2. Test the default selector shortcut.
3. Test next and previous quick switching.
4. Confirm quick switching updates an existing active overlay instead of creating duplicates.
5. Test the click-through recovery shortcut.
6. Open Settings.
7. Change each available shortcut.
8. Test conflict behavior.
9. Confirm failed updates restore previous working shortcuts.

### Windows packaging

1. Run `npm run dist:win`.
2. Verify the installer exists.
3. Verify app.asar exists.
4. Verify manifest and built-in assets exist under packaged resources.
5. Install on Windows 10/11.
6. Verify Start Menu and desktop shortcuts.
7. Verify tray behavior.
8. Verify shortcuts outside the app.
9. Verify transparency and multiple overlays.
10. Verify monitor movement and restoration.
11. Update the installation and confirm personal assets remain.
12. Uninstall and confirm personal userData remains.

### macOS validation

1. On a Mac, run `npm start` and confirm the startup screen and asset library load.
2. Import an image using the native file dialog; restart and confirm the library and settings persist under userData.
3. Create overlays and verify transparency, always-on-top, drag/resize, opacity, rotation, palette/editor, multiple overlays, and monitor placement.
4. Click an overlay to show controls; click outside and use **Hide Controls** to confirm controls and selection frame disappear completely.
5. Enable click-through and confirm the fixed `Command+Shift+Option+F10` recovery shortcut disables it.
6. Use the menu-bar icon, application menu, and Dock icon; close the library and confirm the app remains available in the menu bar.
7. Build ARM64, x64, and universal outputs; install from a DMG and test the ZIP-distributed app.
8. Test unsigned Gatekeeper warnings and, separately, Developer ID signing/notarization with valid release credentials.

## Troubleshooting

### The selector does not open

- Confirm FloatView is running in the tray.
- Use the configured selector shortcut.
- Double-click or use the tray menu.
- Check Windows shortcut conflicts.

### A shortcut does nothing

- Open Settings.
- Confirm quick-switch or the shortcut action is enabled.
- Choose a different combination.
- Check the conflict status.
- Restart FloatView after saving a shortcut change.

### I cannot click through or recover an overlay

- Use the default `Ctrl+Shift+Alt+I` recovery shortcut.
- Open the main selector.
- Find the overlay in Manage overlays.
- Turn off its Click-through setting.

### The overlay panel covers or misses the image

- Hide controls and click the image again.
- Move or resize the image.
- The layout should recalculate.
- Check the display work area and monitor disconnection state.
- If it persists, reset overlay layout.

### An overlay appears outside the visible area

- Disconnect/reconnect or change displays.
- Restart FloatView.
- Use Manage overlays → Reset layout.
- Use Restore Previous Session if a saved session exists.

### The personal library is missing

- Confirm the app is using the same Windows user account.
- Confirm Electron userData was not manually deleted.
- Do not place personal files inside the installation directory.
- Re-import if files were deleted or storage was cleared.

### The installer reports an unverified publisher

The current installer is unsigned. A warning can appear unless Windows trusts or verifies the build source. The project requires a code-signing certificate for a signed release.

### The built-in library is missing after install

Verify that:

- `assets/built-in/manifest.json` exists in packaged resources.
- Manifest IDs are unique.
- Relative paths match existing files.
- The app was rebuilt after adding assets.

### Tests fail with temporary-file errors

Use the project directory and run:

```powershell
npm test
```

If a test VM cleans a userData directory while a delayed session-save timer is active, wait for test completion or rerun after process cleanup. The application uses atomic JSON writes and serialized session-save writes.

## Maintaining built-in assets

1. Place the asset in the appropriate folder under `assets/built-in`.
2. Add a manifest entry in `assets/built-in/manifest.json`.
3. Use a unique ID with a stable built-in prefix, for example `builtin:logo-company`.
4. Use a human-readable name.
5. Use one of `Logos`, `Watermarks`, `Icons`, or `Graphics`, or add the category to the manifest category list.
6. Set `path` relative to `assets/built-in`.
7. Rebuild the application.
8. Test the asset through Built-in assets.
9. Rebuild the Windows installer.

Example:

```json
{
  "id": "builtin:logo-company",
  "name": "Company",
  "category": "Logos",
  "path": "logos/company.png"
}
```

The app should continue to work offline. Adding a built-in asset does not require a personal import.
