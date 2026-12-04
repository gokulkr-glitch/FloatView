const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('floatView', {
  platform: process.platform,
  getImages: () => ipcRenderer.invoke('library:list'),
  getBuiltInImages: () => ipcRenderer.invoke('library:list-builtins'),
  getCategories: () => ipcRenderer.invoke('library:list-categories'),
  getRecentImages: () => ipcRenderer.invoke('library:list-recents'),
  createCategory: (name) => ipcRenderer.invoke('library:create-category', name),
  renameCategory: (currentName, newName) => ipcRenderer.invoke('library:rename-category', currentName, newName),
  deleteCategory: (name) => ipcRenderer.invoke('library:delete-category', name),
  updateImage: (id, updates) => ipcRenderer.invoke('library:update-image', id, updates),
  replaceImage: (id) => ipcRenderer.invoke('library:replace-image', id),
  deleteImage: (id) => ipcRenderer.invoke('library:delete-image', id),
  getImageDetails: (id) => ipcRenderer.invoke('library:get-image-details', id),
  getDisplays: () => ipcRenderer.invoke('window:list-displays'),
  openAssetsFolder: () => ipcRenderer.invoke('window:open-assets-folder'),
  controlSelectorWindow: (action) => ipcRenderer.invoke('window:control-selector', action),
  selectorReady: () => ipcRenderer.invoke('window:selector-ready'),
  onSelectorMaximizedChanged: (callback) => {
    if (typeof callback !== 'function') throw new TypeError('A window state callback is required.');
    ipcRenderer.on('window:maximized-changed', (_event, maximized) => callback(maximized));
  },
  setOverlayVisible: (overlayId, visible) => ipcRenderer.invoke('window:set-overlay-visible', overlayId, visible),
  setOverlayClickThrough: (overlayId, enabled) => ipcRenderer.invoke('window:set-overlay-click-through', overlayId, enabled),
  setAllOverlaysVisible: (visible) => ipcRenderer.invoke('window:set-all-overlays-visible', visible),
  closeManagedOverlay: (overlayId) => ipcRenderer.invoke('window:close-managed-overlay', overlayId),
  closeAllOverlays: () => ipcRenderer.invoke('window:close-all-overlays'),
  resetOverlayLayout: () => ipcRenderer.invoke('window:reset-overlay-layout'),
  getPreviousSession: () => ipcRenderer.invoke('window:get-previous-session'),
  restorePreviousSession: () => ipcRenderer.invoke('window:restore-previous-session'),
  setFavorite: (id, favorite) => ipcRenderer.invoke('library:set-favorite', id, favorite),
  getShortcutSettings: () => ipcRenderer.invoke('settings:get-shortcuts'),
  updateShortcutSettings: (settings) => ipcRenderer.invoke('settings:update-shortcuts', settings),
  hideSelector: () => ipcRenderer.invoke('window:hide-selector'),
  getOverlays: () => ipcRenderer.invoke('window:list-overlays'),
  onOverlaysChanged: (callback) => {
    if (typeof callback !== 'function') throw new TypeError('An overlay list callback is required.');
    ipcRenderer.on('window:overlays-changed', (_event, overlays) => callback(overlays));
  },
  importImages: (category) => ipcRenderer.invoke('library:import', category),
  openFloatingImage: (id, displayId) => ipcRenderer.invoke('window:open-image', id, displayId),
  replaceOverlay: (overlayId, imageId) => ipcRenderer.invoke('window:replace-image', overlayId, imageId),
  getOverlayImage: () => ipcRenderer.invoke('overlay:get-image'),
  getOverlayBounds: () => ipcRenderer.invoke('overlay:get-bounds'),
  setOverlayBounds: (bounds) => ipcRenderer.invoke('overlay:set-bounds', bounds),
  setOverlayControlsVisible: (visible, panelSize) => ipcRenderer.invoke('overlay:set-controls-visible', visible, panelSize),
  onOverlayLayoutChanged: (callback) => {
    if (typeof callback !== 'function') throw new TypeError('An overlay layout callback is required.');
    ipcRenderer.on('overlay:layout-changed', (_event, layout) => callback(layout));
  },
  setOverlaySetting: (setting, value) => ipcRenderer.invoke('overlay:set-setting', setting, value),
  saveEditedOverlayImage: (dataUrl, filename, applyToOverlay) => ipcRenderer.invoke(
    'overlay:save-edited-image',
    dataUrl,
    filename,
    applyToOverlay
  ),
  onClickThroughChanged: (callback) => {
    if (typeof callback !== 'function') throw new TypeError('A click-through change callback is required.');
    ipcRenderer.on('overlay:click-through-changed', (_event, enabled) => callback(enabled));
  },
  onSelectorShown: (callback) => {
    if (typeof callback !== 'function') throw new TypeError('A selector visibility callback is required.');
    ipcRenderer.on('selector:shown', () => callback());
  },
  onPreferencesRequested: (callback) => {
    if (typeof callback !== 'function') throw new TypeError('A preferences callback is required.');
    ipcRenderer.on('settings:open', () => callback());
  },
  resetOverlaySize: () => ipcRenderer.invoke('overlay:reset-size'),
  resetOverlay: () => ipcRenderer.invoke('overlay:reset'),
  closeOverlay: () => ipcRenderer.invoke('overlay:close')
});
