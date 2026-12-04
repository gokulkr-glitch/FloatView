const { app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, nativeImage, net, protocol, screen, shell, Tray } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { fileURLToPath, pathToFileURL } = require('node:url');

protocol.registerSchemesAsPrivileged([
  { scheme: 'floatview', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }
]);

const imageExtensions = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp']);
const builtInAssetExtensions = new Set([...imageExtensions, '.svg']);
const requiredBuiltInCategories = ['Logos', 'Watermarks', 'Icons', 'Graphics'];
const isMac = process.platform === 'darwin';
const recoveryClickThroughAccelerator = 'CommandOrControl+Alt+Shift+F10';
const shortcutChoices = {
  toggleSelector: isMac
    ? [
        'CommandOrControl+Shift+F10',
        'CommandOrControl+Alt+Space',
        'CommandOrControl+Shift+Space'
      ]
    : [
        'CommandOrControl+Shift+Space',
        'CommandOrControl+Alt+Space',
        'CommandOrControl+Shift+F10'
      ],
  nextImage: [
    'CommandOrControl+Shift+Right',
    'CommandOrControl+Alt+Right',
    'CommandOrControl+Shift+PageDown'
  ],
  previousImage: [
    'CommandOrControl+Shift+Left',
    'CommandOrControl+Alt+Left',
    'CommandOrControl+Shift+PageUp'
  ],
  toggleClickThrough: [
    'CommandOrControl+Shift+Alt+I',
    'CommandOrControl+Shift+F11',
    'CommandOrControl+Alt+Shift+F10'
  ]
};
const defaultShortcutSettings = {
  toggleSelector: isMac ? 'CommandOrControl+Shift+F10' : 'CommandOrControl+Shift+Space',
  nextImage: 'CommandOrControl+Shift+Right',
  previousImage: 'CommandOrControl+Shift+Left',
  toggleClickThrough: 'CommandOrControl+Shift+Alt+I',
  quickSwitchEnabled: true
};
let builtInImages = [];
let builtInCategories = [];
const imageCatalog = new Map();
const imageMetadataCache = new Map();
const personalCategories = new Set(['Uncategorized']);
const overlayWindows = new Map();
const recentImages = [];
const favoriteImageIds = new Set();
let mainWindow;
let splashWindow;
let tray;
let focusedOverlayId;
let isQuitting = false;
let imageDirectory;
let libraryFile;
let recentsFile;
let favoritesFile;
let categoriesFile;
let settingsFile;
let overlaySessionFile;
let previousSessionFile;
let shortcutSettings = { ...defaultShortcutSettings };
let registeredShortcuts = new Map();
let shortcutConflicts = new Map();
let overlaySessionRecords = new Map();
let previousSessionRecords = [];
let overlaySaveTimer;
let overlaySavePromise = Promise.resolve();
let isSavingBeforeQuit = false;
let isRestoringSession = false;
let displayChangeTimer;
let selectorInitialized = false;
let startupProgress = {
  stage: 'Initializing FloatView',
  status: 'Preparing your workspace',
  progress: 5,
  version: app.getVersion()
};

app.setName('FloatView');
if (process.platform === 'win32') app.setAppUserModelId('com.floatview.desktop');
const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => showMainWindow());
  if (isMac) app.on('activate', () => showMainWindow());
  app.whenReady().then(startApplication).catch((error) => {
    console.error('Unable to start FloatView:', error);
    showStartupError(error);
  });
}

app.on('before-quit', (event) => {
  isQuitting = true;
  if (isSavingBeforeQuit) return;
  event.preventDefault();
  isSavingBeforeQuit = true;
  saveOverlaySession()
    .then(async (records) => {
      if (records.length > 0) {
        await writeAtomicJson(previousSessionFile, { version: 1, overlays: records });
        previousSessionRecords = records;
      }
    })
    .catch((error) => console.error('Unable to save the previous overlay session:', error))
    .finally(() => app.quit());
});

app.on('window-all-closed', () => {});

async function startApplication() {
  createSplashWindow();
  publishStartupProgress('Initializing FloatView', 'Preparing your workspace', 8);
  const dataDirectory = app.getPath('userData');
  imageDirectory = path.join(dataDirectory, 'images');
  libraryFile = path.join(dataDirectory, 'library.json');
  recentsFile = path.join(dataDirectory, 'recent-images.json');
  favoritesFile = path.join(dataDirectory, 'favorite-images.json');
  categoriesFile = path.join(dataDirectory, 'personal-categories.json');
  settingsFile = path.join(dataDirectory, 'settings.json');
  overlaySessionFile = path.join(dataDirectory, 'overlay-session.json');
  previousSessionFile = path.join(dataDirectory, 'previous-overlay-session.json');
  await fs.mkdir(imageDirectory, { recursive: true });
  publishStartupProgress('Loading built-in assets', 'Loading the offline asset catalog', 24);
  await loadBuiltInManifest();
  publishStartupProgress('Loading personal image library', 'Restoring your images and preferences', 42);
  await loadLibrary();
  await loadCategories();
  await loadRecents();
  await loadFavorites();
  await loadSettings();
  registerImageProtocol();
  registerIpcHandlers();
  publishStartupProgress('Restoring previous workspace', 'Loading saved overlays and positions', 64);
  await loadOverlaySession();
  await loadPreviousSession();
  publishStartupProgress('Preparing display system', 'Checking displays and restoring overlays', 78);
  registerDisplayListeners();
  await restoreOverlayRecords([...overlaySessionRecords.values()]);
  createTray();
  registerGlobalShortcut();
  createMainWindow();
}

function getBuiltInAssetPath(relativePath) {
  return app.isPackaged
    ? path.join(process.resourcesPath, relativePath)
    : path.join(__dirname, relativePath);
}

function getApplicationIconPath() {
  return app.isPackaged
    ? path.join(process.resourcesPath, isMac ? 'icon.png' : 'icon.ico')
    : path.join(__dirname, 'build', isMac ? 'icon.png' : 'icon.ico');
}

async function loadBuiltInManifest() {
  const assetDirectory = getBuiltInAssetPath(path.join('assets', 'built-in'));
  const manifestPath = path.join(assetDirectory, 'manifest.json');
  const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
  if (
    manifest.version !== 1 ||
    !Array.isArray(manifest.categories) ||
    !Array.isArray(manifest.assets) ||
    !requiredBuiltInCategories.every((category) => manifest.categories.includes(category))
  ) {
    throw new Error('The built-in asset manifest is not in a supported format.');
  }

  const categories = new Set();
  for (const category of manifest.categories) {
    if (typeof category !== 'string' || category.trim() !== category || category.length === 0 || category.length > 40) {
      throw new Error('The built-in asset manifest contains an invalid category.');
    }
    if (categories.has(category)) throw new Error(`The built-in category "${category}" is duplicated.`);
    categories.add(category);
  }

  const ids = new Set();
  const loadedImages = [];
  for (const entry of manifest.assets) {
    if (
      !entry ||
      typeof entry.id !== 'string' ||
      !/^builtin:[a-z0-9][a-z0-9-]*$/.test(entry.id) ||
      typeof entry.name !== 'string' ||
      entry.name.trim() !== entry.name ||
      entry.name.length === 0 ||
      typeof entry.category !== 'string' ||
      !categories.has(entry.category) ||
      typeof entry.path !== 'string' ||
      path.isAbsolute(entry.path) ||
      ids.has(entry.id)
    ) {
      throw new Error('The built-in asset manifest contains an invalid asset entry.');
    }

    const assetPath = path.resolve(assetDirectory, entry.path);
    const relativeAssetPath = path.relative(assetDirectory, assetPath);
    if (
      relativeAssetPath === '' ||
      relativeAssetPath === '..' ||
      relativeAssetPath.startsWith(`..${path.sep}`) ||
      path.isAbsolute(relativeAssetPath) ||
      !builtInAssetExtensions.has(path.extname(assetPath).toLowerCase())
    ) {
      throw new Error(`The built-in asset "${entry.id}" has an invalid asset path.`);
    }
    await fs.access(assetPath);
    ids.add(entry.id);
    loadedImages.push({
      id: entry.id,
      filename: entry.name,
      category: entry.category,
      source: 'builtin',
      storedFilename: path.join('assets', 'built-in', relativeAssetPath)
    });
  }

  builtInCategories = [...categories];
  builtInImages = loadedImages;
}

async function loadLibrary() {
  let contents;
  try {
    contents = await fs.readFile(libraryFile, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }

  const entries = JSON.parse(contents);
  if (!Array.isArray(entries)) {
    throw new Error('The saved image library is not in a valid format.');
  }

  for (const entry of entries) {
    if (
      typeof entry.id !== 'string' ||
      typeof entry.filename !== 'string' ||
      typeof entry.storedFilename !== 'string' ||
      path.basename(entry.storedFilename) !== entry.storedFilename ||
      !imageExtensions.has(path.extname(entry.storedFilename).toLowerCase())
    ) {
      throw new Error('The saved image library contains an invalid entry.');
    }
    const savedCategory = typeof entry.category === 'string' ? entry.category : 'Uncategorized';
    const category = findPersonalCategory(savedCategory) || savedCategory;
    imageCatalog.set(entry.id, {
      ...entry,
      category
    });
    if (!isPersonalCategory(category)) personalCategories.add(category);
  }
}

async function loadCategories() {
  let contents;
  try {
    contents = await fs.readFile(categoriesFile, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  const entries = JSON.parse(contents);
  if (!Array.isArray(entries)) throw new Error('The saved personal categories are not in a valid format.');
  for (const entry of entries) {
    const category = validateCategory(entry);
    if (!isPersonalCategory(category)) personalCategories.add(category);
  }
}

async function loadRecents() {
  let contents;
  try {
    contents = await fs.readFile(recentsFile, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  const entries = JSON.parse(contents);
  if (!Array.isArray(entries) || entries.some((id) => typeof id !== 'string')) {
    throw new Error('The saved recent images list is not in a valid format.');
  }
  for (const id of entries) {
    if (getImageRecord(id) && !recentImages.includes(id)) recentImages.push(id);
  }
}

async function loadFavorites() {
  let contents;
  try {
    contents = await fs.readFile(favoritesFile, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  const entries = JSON.parse(contents);
  if (!Array.isArray(entries) || entries.some((id) => typeof id !== 'string')) {
    throw new Error('The saved favorite images list is not in a valid format.');
  }
  for (const id of entries) {
    if (getImageRecord(id)) favoriteImageIds.add(id);
  }
}

async function loadSettings() {
  let contents;
  try {
    contents = await fs.readFile(settingsFile, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  const saved = JSON.parse(contents);
  shortcutSettings = validateShortcutSettings(saved.shortcuts);
}

async function loadOverlaySession() {
  const saved = await readOverlaySessionFile(overlaySessionFile);
  overlaySessionRecords = new Map(saved.map((record) => [record.id, record]));
}

async function loadPreviousSession() {
  previousSessionRecords = await readOverlaySessionFile(previousSessionFile);
}

async function readOverlaySessionFile(file) {
  let contents;
  try {
    contents = await fs.readFile(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  const saved = JSON.parse(contents);
  if (!saved || saved.version !== 1 || !Array.isArray(saved.overlays)) {
    throw new Error(`The saved overlay session "${path.basename(file)}" is not in a valid format.`);
  }
  const records = [];
  const recordIds = new Set();
  for (const entry of saved.overlays) {
    try {
      const record = validateOverlayRecord(entry);
      if (recordIds.has(record.id)) throw new Error('The saved overlay ID is duplicated.');
      records.push(record);
      recordIds.add(record.id);
    } catch (error) {
      console.error(`Ignoring an invalid overlay in "${path.basename(file)}":`, error);
    }
  }
  return records;
}

function validateOverlayRecord(record) {
  if (
    !record ||
    typeof record.id !== 'string' ||
    record.id.length === 0 ||
    record.id.length > 128 ||
    !getImageRecord(record.imageId) ||
    !isValidWindowBounds(record.bounds) ||
    typeof record.opacity !== 'number' ||
    !Number.isFinite(record.opacity) ||
    record.opacity < 0.1 ||
    record.opacity > 1 ||
    typeof record.rotation !== 'number' ||
    !Number.isFinite(record.rotation) ||
    typeof record.locked !== 'boolean' ||
    typeof record.clickThrough !== 'boolean' ||
    typeof record.freeStretch !== 'boolean' ||
    (record.tintColor !== undefined && record.tintColor !== null &&
      (typeof record.tintColor !== 'string' || !/^#[0-9a-f]{6}$/i.test(record.tintColor))) ||
    (record.visible !== undefined && typeof record.visible !== 'boolean')
  ) {
    throw new Error('The saved overlay contains invalid identity, image, bounds, or settings.');
  }
  return {
    id: record.id,
    imageId: record.imageId,
    bounds: { ...record.bounds },
    opacity: record.opacity,
    rotation: record.rotation % 360,
    locked: record.locked,
    clickThrough: record.clickThrough,
    freeStretch: record.freeStretch,
    tintColor: typeof record.tintColor === 'string' ? record.tintColor.toUpperCase() : null,
    visible: record.visible !== false,
    displayId: typeof record.displayId === 'string' || typeof record.displayId === 'number'
      ? record.displayId
      : undefined,
    displayLabel: typeof record.displayLabel === 'string' ? record.displayLabel : undefined,
    displayScaleFactor: Number.isFinite(record.displayScaleFactor) ? record.displayScaleFactor : undefined,
    displayWorkArea: isValidWindowBounds(record.displayWorkArea) ? { ...record.displayWorkArea } : undefined
  };
}

function isValidWindowBounds(bounds) {
  return Boolean(
    bounds &&
    typeof bounds === 'object' &&
    Number.isFinite(bounds.x) &&
    Number.isFinite(bounds.y) &&
    Number.isFinite(bounds.width) &&
    Number.isFinite(bounds.height) &&
    Math.abs(bounds.x) <= 100000 &&
    Math.abs(bounds.y) <= 100000 &&
    bounds.width >= 120 &&
    bounds.width <= 10000 &&
    bounds.height >= 100 &&
    bounds.height <= 10000
  );
}

async function saveLibrary() {
  const temporaryFile = `${libraryFile}.${process.pid}.tmp`;
  await fs.writeFile(temporaryFile, JSON.stringify([...imageCatalog.values()], null, 2), 'utf8');
  await fs.rename(temporaryFile, libraryFile);
}

async function saveRecents() {
  const temporaryFile = `${recentsFile}.${process.pid}.tmp`;
  await fs.writeFile(temporaryFile, JSON.stringify(recentImages, null, 2), 'utf8');
  await fs.rename(temporaryFile, recentsFile);
}

async function saveFavorites() {
  const temporaryFile = `${favoritesFile}.${process.pid}.tmp`;
  await fs.writeFile(temporaryFile, JSON.stringify([...favoriteImageIds], null, 2), 'utf8');
  await fs.rename(temporaryFile, favoritesFile);
}

async function saveCategories() {
  await writeAtomicJson(categoriesFile, [...personalCategories]);
}

async function saveSettings(settings) {
  const temporaryFile = `${settingsFile}.${process.pid}.tmp`;
  await fs.writeFile(temporaryFile, JSON.stringify({ shortcuts: settings }, null, 2), 'utf8');
  await fs.rename(temporaryFile, settingsFile);
}

async function writeAtomicJson(file, value) {
  const temporaryFile = `${file}.${process.pid}.tmp`;
  await fs.writeFile(temporaryFile, JSON.stringify(value, null, 2), 'utf8');
  await fs.rename(temporaryFile, file);
}

async function saveOverlaySession() {
  if (overlaySaveTimer) {
    clearTimeout(overlaySaveTimer);
    overlaySaveTimer = undefined;
  }
  if (!overlaySessionFile) return [];
  const records = [...overlayWindows.values()]
    .filter((overlay) => !overlay.window.isDestroyed())
    .map(serializeOverlay);
  overlaySessionRecords = new Map(records.map((record) => [record.id, record]));
  const previousWrite = overlaySavePromise.catch((error) => {
    console.error('A previous overlay session save failed:', error);
  });
  overlaySavePromise = previousWrite.then(() => writeAtomicJson(overlaySessionFile, {
    version: 1,
    overlays: records
  }));
  await overlaySavePromise;
  return records;
}

function scheduleOverlaySessionSave() {
  if (isQuitting || isRestoringSession || !overlaySessionFile) return;
  if (overlaySaveTimer) clearTimeout(overlaySaveTimer);
  overlaySaveTimer = setTimeout(() => {
    overlaySaveTimer = undefined;
    saveOverlaySession().catch((error) => {
      console.error('Unable to save overlay positions and settings:', error);
    });
  }, 250);
}

function registerImageProtocol() {
  protocol.handle('floatview', async (request) => {
    try {
      const url = new URL(request.url);
      const id = decodeURIComponent(url.pathname.slice(1));
      const image = url.hostname === 'image' ? getImageRecord(id) : undefined;
      if (!image) return new Response('Image not found', { status: 404 });

      const imagePath = image.source === 'builtin'
        ? getBuiltInAssetPath(image.storedFilename)
        : path.join(imageDirectory, image.storedFilename);
      const imageResponse = await net.fetch(pathToFileURL(imagePath).toString());
      const headers = new Headers(imageResponse.headers);
      headers.set('Access-Control-Allow-Origin', 'null');
      return new Response(imageResponse.body, {
        status: imageResponse.status,
        statusText: imageResponse.statusText,
        headers
      });
    } catch (error) {
      console.error('Unable to serve image:', error);
      return new Response('Unable to load image', { status: 500 });
    }
  });
}

function registerIpcHandlers() {
  ipcMain.handle('window:selector-ready', (event) => {
    assertMainWindow(event);
    if (selectorInitialized) return false;
    selectorInitialized = true;
    publishStartupProgress('Ready', 'Your workspace is ready', 100);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
      mainWindow.focus();
      mainWindow.webContents.send('selector:shown');
    }
    if (splashWindow && !splashWindow.isDestroyed()) {
      const completedSplash = splashWindow;
      setTimeout(() => {
        if (!completedSplash.isDestroyed()) completedSplash.close();
      }, 180);
    }
    return true;
  });
  ipcMain.handle('window:open-assets-folder', (event) => {
    assertMainWindow(event);
    return shell.openPath(imageDirectory);
  });
  ipcMain.handle('window:control-selector', (event, action) => {
    assertMainWindow(event);
    if (action === 'minimize') {
      mainWindow.minimize();
      return { maximized: mainWindow.isMaximized() };
    }
    if (action === 'toggle-maximize') {
      if (mainWindow.isMaximized()) mainWindow.unmaximize();
      else mainWindow.maximize();
      return { maximized: mainWindow.isMaximized() };
    }
    if (action === 'close') {
      mainWindow.hide();
      return { maximized: mainWindow.isMaximized() };
    }
    throw new Error('Unsupported selector window action.');
  });
  ipcMain.handle('startup:quit', (event) => {
    if (!splashWindow || splashWindow.isDestroyed() || event.sender !== splashWindow.webContents) {
      throw new Error('This operation is only available to the startup screen.');
    }
    app.quit();
    return true;
  });
  ipcMain.handle('library:list', (event) => {
    assertMainWindow(event);
    return [...imageCatalog.values()].map(toPublicImage);
  });
  ipcMain.handle('library:list-builtins', (event) => {
    assertMainWindow(event);
    return builtInImages.map(toPublicImage);
  });
  ipcMain.handle('library:list-categories', (event) => {
    assertMainWindow(event);
    return {
      builtin: [...builtInCategories],
      personal: [...personalCategories]
    };
  });
  ipcMain.handle('library:create-category', async (event, name) => {
    assertMainWindow(event);
    const category = validateCategory(name);
    if (isPersonalCategory(category)) throw new Error(`The category "${category}" already exists.`);
    personalCategories.add(category);
    try {
      await saveCategories();
    } catch (error) {
      personalCategories.delete(category);
      throw new Error(`The category could not be saved: ${error.message}`);
    }
    return [...personalCategories];
  });
  ipcMain.handle('library:rename-category', async (event, currentName, newName) => {
    assertMainWindow(event);
    return renameCategory(currentName, newName);
  });
  ipcMain.handle('library:delete-category', async (event, name) => {
    assertMainWindow(event);
    return deleteCategory(name);
  });
  ipcMain.handle('library:update-image', async (event, id, updates) => {
    assertMainWindow(event);
    return updatePersonalImage(id, updates);
  });
  ipcMain.handle('library:replace-image', async (event, id) => {
    assertMainWindow(event);
    return replacePersonalImage(id);
  });
  ipcMain.handle('library:delete-image', async (event, id) => {
    assertMainWindow(event);
    return deletePersonalImage(id);
  });
  ipcMain.handle('library:get-image-details', (event, id) => {
    assertMainWindow(event);
    const image = getImageRecord(id);
    if (!image) throw new Error('This image is no longer in the library.');
    return getImageDetails(image);
  });
  ipcMain.handle('library:list-recents', (event) => {
    assertMainWindow(event);
    return recentImages.map(getImageRecord).filter(Boolean).map(toPublicImage);
  });
  ipcMain.handle('library:set-favorite', async (event, id, favorite) => {
    assertMainWindow(event);
    if (!getImageRecord(id) || typeof favorite !== 'boolean') throw new Error('Choose a valid image and favorite setting.');
    const wasFavorite = favoriteImageIds.has(id);
    if (favorite) favoriteImageIds.add(id);
    else favoriteImageIds.delete(id);
    try {
      await saveFavorites();
    } catch (error) {
      if (wasFavorite) favoriteImageIds.add(id);
      else favoriteImageIds.delete(id);
      throw new Error(`Favorite settings could not be saved: ${error.message}`);
    }
    return { id, favorite };
  });
  ipcMain.handle('settings:get-shortcuts', (event) => {
    assertMainWindow(event);
    return {
      settings: { ...shortcutSettings },
      choices: Object.fromEntries(Object.entries(shortcutChoices).map(([key, choices]) => [
        key,
        choices.map((accelerator) => ({ accelerator, label: formatAccelerator(accelerator) }))
      ])),
      conflicts: Object.fromEntries(shortcutConflicts)
    };
  });
  ipcMain.handle('settings:update-shortcuts', async (event, settings) => {
    assertMainWindow(event);
    return updateShortcutSettings(settings);
  });
  ipcMain.handle('window:hide-selector', (event) => {
    assertMainWindow(event);
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.hide();
  });
  ipcMain.handle('library:import', (event, category) => {
    assertMainWindow(event);
    return importImages(category);
  });
  ipcMain.handle('window:list-displays', (event) => {
    assertMainWindow(event);
    return screen.getAllDisplays().map((display) => ({
      id: display.id,
      label: getDisplayLabel(display),
      workArea: { ...(display.workArea || display.bounds) },
      scaleFactor: display.scaleFactor
    }));
  });
  ipcMain.handle('window:open-image', (event, id, displayId) => {
    assertMainWindow(event);
    return openFloatingWindow(id, undefined, { displayId });
  });
  ipcMain.handle('window:list-overlays', (event) => {
    assertMainWindow(event);
    return listOverlays();
  });
  ipcMain.handle('window:set-overlay-visible', (event, overlayId, visible) => {
    assertMainWindow(event);
    if (typeof visible !== 'boolean') throw new Error('Overlay visibility must be enabled or disabled.');
    const overlay = getManagedOverlay(overlayId);
    if (!visible) hideOverlayControls(overlay);
    if (visible) overlay.window.show();
    else overlay.window.hide();
    return { id: overlay.id, visible: overlay.window.isVisible() };
  });
  ipcMain.handle('window:set-overlay-click-through', (event, overlayId, enabled) => {
    assertMainWindow(event);
    if (typeof enabled !== 'boolean') throw new Error('Click-through must be enabled or disabled.');
    return updateOverlaySetting(getManagedOverlay(overlayId), 'clickThrough', enabled);
  });
  ipcMain.handle('window:set-all-overlays-visible', (event, visible) => {
    assertMainWindow(event);
    if (typeof visible !== 'boolean') throw new Error('Overlay visibility must be enabled or disabled.');
    for (const overlay of overlayWindows.values()) {
      if (overlay.window.isDestroyed()) continue;
      if (!visible) hideOverlayControls(overlay);
      if (visible) overlay.window.show();
      else overlay.window.hide();
    }
    return listOverlays();
  });
  ipcMain.handle('window:close-managed-overlay', (event, overlayId) => {
    assertMainWindow(event);
    closeManagedOverlay(getManagedOverlay(overlayId));
    return true;
  });
  ipcMain.handle('window:close-all-overlays', (event) => {
    assertMainWindow(event);
    for (const overlay of [...overlayWindows.values()]) {
      closeManagedOverlay(overlay);
    }
    return true;
  });
  ipcMain.handle('window:get-previous-session', (event) => {
    assertMainWindow(event);
    return { available: previousSessionRecords.length > 0, count: previousSessionRecords.length };
  });
  ipcMain.handle('window:restore-previous-session', async (event) => {
    assertMainWindow(event);
    return restorePreviousSession();
  });
  ipcMain.handle('window:reset-overlay-layout', async (event) => {
    assertMainWindow(event);
    return resetOverlayLayout();
  });
  ipcMain.handle('window:replace-image', (event, overlayId, imageId) => {
    assertMainWindow(event);
    const overlay = overlayWindows.get(overlayId);
    const image = getImageRecord(imageId);
    if (!overlay || overlay.window.isDestroyed()) throw new Error('The overlay to replace is no longer open.');
    if (!image) throw new Error('This image is no longer in the library.');
    return replaceOverlayImage(overlay, image);
  });
  ipcMain.handle('overlay:get-image', (event) => {
    const overlay = getOverlayForSender(event);
    return {
      image: toPublicImage(getImageRecord(overlay.imageId)),
      opacity: overlay.opacity,
      rotation: overlay.rotation,
      locked: overlay.locked,
      clickThrough: overlay.clickThrough,
      freeStretch: overlay.freeStretch,
      tintColor: overlay.tintColor || null
    };
  });
  ipcMain.handle('overlay:set-setting', (event, setting, value) => {
    const overlay = getOverlayForSender(event);
    return updateOverlaySetting(overlay, setting, value);
  });
  ipcMain.handle('overlay:save-edited-image', async (event, dataUrl, filename, applyToOverlay) => {
    const overlay = getOverlayForSender(event);
    return saveEditedOverlayImage(overlay, dataUrl, filename, applyToOverlay);
  });
  ipcMain.handle('overlay:get-bounds', (event) => {
    const overlay = getOverlayForSender(event);
    return { ...(overlay.imageBounds || overlay.window.getBounds()) };
  });
  ipcMain.handle('overlay:set-bounds', (event, bounds) => {
    const overlay = getOverlayForSender(event);
    if (!bounds || typeof bounds !== 'object' || Array.isArray(bounds)) {
      throw new Error('Overlay bounds must be an object.');
    }
    const { x, y, width, height } = bounds;
    if (
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      !Number.isFinite(width) ||
      !Number.isFinite(height) ||
      Math.abs(x) > 100000 ||
      Math.abs(y) > 100000 ||
      width < 120 ||
      width > 10000 ||
      height < 100 ||
      height > 10000
    ) {
      throw new Error('Overlay bounds are outside the supported range.');
    }
    const nextBounds = {
      x: Math.round(x),
      y: Math.round(y),
      width: Math.round(width),
      height: Math.round(height)
    };
    overlay.imageBounds = nextBounds;
    const layout = applyOverlayWindowLayout(overlay);
    notifyOverlayLayoutChanged(overlay, layout);
    handleOverlayBoundsChanged(overlay);
    return { ...overlay.imageBounds };
  });
  ipcMain.handle('overlay:set-controls-visible', (event, visible, panelSize) => {
    const overlay = getOverlayForSender(event);
    if (typeof visible !== 'boolean') throw new Error('Overlay controls visibility must be enabled or disabled.');
    if (visible) {
      if (!panelSize || typeof panelSize !== 'object' || Array.isArray(panelSize)) {
        throw new Error('Overlay control panel dimensions are required.');
      }
      const { width, height } = panelSize;
      if (
        !Number.isFinite(width) ||
        !Number.isFinite(height) ||
        width < 100 ||
        width > 1000 ||
        height < 80 ||
        height > 2000
      ) {
        throw new Error('Overlay control panel dimensions are outside the supported range.');
      }
      overlay.controlsSize = { width: Math.ceil(width), height: Math.ceil(height) };
    }
    overlay.controlsVisible = visible;
    const layout = applyOverlayWindowLayout(overlay);
    notifyOverlayLayoutChanged(overlay, layout);
    if (!visible) scheduleOverlaySessionSave();
    return layout;
  });
  ipcMain.handle('overlay:reset-size', (event) => {
    const overlay = getOverlayForSender(event);
    overlay.imageBounds = {
      ...(overlay.imageBounds || overlay.window.getBounds()),
      width: overlay.defaultWidth,
      height: overlay.defaultHeight
    };
    applyOverlayWindowLayout(overlay);
    handleOverlayBoundsChanged(overlay);
  });
  ipcMain.handle('overlay:reset', (event) => {
    const overlay = getOverlayForSender(event);
    overlay.opacity = 1;
    overlay.rotation = 0;
    overlay.tintColor = null;
    overlay.freeStretch = false;
    if (overlay.clickThrough) updateOverlaySetting(overlay, 'clickThrough', false);
    overlay.imageBounds = {
      ...(overlay.imageBounds || overlay.window.getBounds()),
      width: overlay.defaultWidth,
      height: overlay.defaultHeight
    };
    applyOverlayWindowLayout(overlay);
    handleOverlayBoundsChanged(overlay);
  });
  ipcMain.handle('overlay:close', (event) => {
    getOverlayForSender(event).window.close();
  });
}

function assertMainWindow(event) {
  if (!mainWindow || mainWindow.isDestroyed() || event.sender !== mainWindow.webContents) {
    throw new Error('This operation is only available to the FloatView library window.');
  }
}

function getManagedOverlay(overlayId) {
  if (typeof overlayId !== 'string') throw new Error('Choose a valid overlay.');
  const overlay = overlayWindows.get(overlayId);
  if (!overlay || overlay.window.isDestroyed()) throw new Error('This overlay is no longer open.');
  return overlay;
}

function guardWindowNavigation(window, entryFile) {
  const normalizePath = (value) => {
    const resolved = path.resolve(value);
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  };
  const expectedPath = normalizePath(entryFile);
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event, url) => {
    let destinationPath;
    try {
      destinationPath = normalizePath(fileURLToPath(new URL(url)));
    } catch (error) {
      event.preventDefault();
      return;
    }
    if (destinationPath !== expectedPath) event.preventDefault();
  });
}

function listOverlays() {
  return [...overlayWindows.entries()]
    .filter(([, overlay]) => !overlay.window.isDestroyed())
    .map(([overlayId, overlay]) => ({
      id: overlayId,
      filename: getImageRecord(overlay.imageId).filename,
      visible: overlay.window.isVisible(),
      clickThrough: overlay.clickThrough,
      displayLabel: overlay.displayLabel
    }));
}

function notifyOverlayListChanged() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('window:overlays-changed', listOverlays());
}

function closeManagedOverlay(overlay) {
  overlayWindows.delete(overlay.id);
  if (focusedOverlayId === overlay.id) focusedOverlayId = undefined;
  if (!overlay.window.isDestroyed()) overlay.window.close();
  scheduleOverlaySessionSave();
}

function hideOverlayControls(overlay) {
  if (!overlay.controlsVisible) return;
  overlay.controlsVisible = false;
  const layout = applyOverlayWindowLayout(overlay);
  notifyOverlayLayoutChanged(overlay, layout);
}

function registerDisplayListeners() {
  screen.on('display-added', scheduleDisplayReconciliation);
  screen.on('display-removed', scheduleDisplayReconciliation);
  screen.on('display-metrics-changed', scheduleDisplayReconciliation);
}

function scheduleDisplayReconciliation() {
  if (displayChangeTimer) clearTimeout(displayChangeTimer);
  displayChangeTimer = setTimeout(() => {
    displayChangeTimer = undefined;
    reconcileOverlayDisplays();
  }, 100);
}

function reconcileOverlayDisplays() {
  const displays = screen.getAllDisplays();
  if (displays.length === 0) return;
  let displayChanged = false;
  for (const overlay of overlayWindows.values()) {
    if (overlay.window.isDestroyed()) continue;
    const bounds = overlay.imageBounds || overlay.window.getBounds();
    const storedDisplay = findDisplayForRecord(overlay, displays, bounds);
    const nextBounds = storedDisplay
      ? clampBoundsToDisplay(bounds, storedDisplay)
      : bounds;
    overlay.imageBounds = nextBounds;
    const layout = applyOverlayWindowLayout(overlay);
    notifyOverlayLayoutChanged(overlay, layout);
    if (updateOverlayDisplay(overlay, nextBounds)) displayChanged = true;
  }
  if (displayChanged) notifyOverlayListChanged();
  scheduleOverlaySessionSave();
}

function findDisplayForRecord(record, displays, bounds) {
  const byId = displays.find((display) => String(display.id) === String(record.displayId));
  if (byId) return byId;
  if (record.displayLabel) {
    const byLabel = displays.find((display) => display.label && display.label === record.displayLabel);
    if (byLabel) return byLabel;
  }
  return getDisplayForBounds(bounds);
}

function getDisplayForBounds(bounds) {
  const displays = screen.getAllDisplays();
  if (displays.length === 0) return undefined;
  try {
    const matching = screen.getDisplayMatching(bounds);
    if (matching && displays.some((display) => String(display.id) === String(matching.id))) return matching;
  } catch (error) {
    console.error('Unable to match an overlay to a display:', error);
  }
  if (typeof screen.getDisplayNearestPoint === 'function') {
    try {
      const nearest = screen.getDisplayNearestPoint({
        x: bounds.x + bounds.width / 2,
        y: bounds.y + bounds.height / 2
      });
      if (nearest && displays.some((display) => String(display.id) === String(nearest.id))) return nearest;
    } catch (error) {
      console.error('Unable to find the nearest display for an overlay:', error);
    }
  }
  return screen.getPrimaryDisplay() || displays[0];
}

function clampBoundsToDisplay(bounds, display) {
  const workArea = display.workArea || display.bounds;
  const maxWidth = Math.max(120, Math.min(10000, workArea.width));
  const maxHeight = Math.max(100, Math.min(10000, workArea.height));
  const width = Math.round(Math.max(120, Math.min(maxWidth, bounds.width)));
  const height = Math.round(Math.max(100, Math.min(maxHeight, bounds.height)));
  const maxX = Math.max(workArea.x, workArea.x + workArea.width - width);
  const maxY = Math.max(workArea.y, workArea.y + workArea.height - height);
  return {
    x: Math.round(Math.max(workArea.x, Math.min(maxX, bounds.x))),
    y: Math.round(Math.max(workArea.y, Math.min(maxY, bounds.y))),
    width,
    height
  };
}

function updateOverlayDisplay(overlay, bounds = overlay.imageBounds || overlay.window.getBounds()) {
  const display = getDisplayForBounds(bounds);
  if (!display) return false;
  const previousDisplayId = overlay.displayId;
  overlay.displayId = display.id;
  overlay.displayLabel = getDisplayLabel(display);
  overlay.displayScaleFactor = display.scaleFactor;
  overlay.displayWorkArea = { ...(display.workArea || display.bounds) };
  return String(previousDisplayId) !== String(display.id);
}

function getDisplayLabel(display) {
  return typeof display.label === 'string' && display.label.trim()
    ? display.label
    : `Display ${display.id}`;
}

function sameWindowBounds(left, right) {
  return left.x === right.x &&
    left.y === right.y &&
    left.width === right.width &&
    left.height === right.height;
}

function getOverlayWindowLayout(overlay) {
  const imageBounds = overlay.imageBounds || overlay.window.getBounds();
  const image = { x: 0, y: 0, width: imageBounds.width, height: imageBounds.height };
  if (!overlay.controlsVisible || !overlay.controlsSize) {
    return {
      controlsVisible: false,
      placement: null,
      windowBounds: { ...imageBounds },
      image,
      panel: null
    };
  }

  const display = getDisplayForBounds(imageBounds);
  const workArea = display && (display.workArea || display.bounds);
  if (!workArea) {
    return {
      controlsVisible: false,
      placement: null,
      windowBounds: { ...imageBounds },
      image,
      panel: null
    };
  }

  const margin = 8;
  const gap = 12;
  const maxWidth = Math.max(100, workArea.width - margin * 2);
  const maxHeight = Math.max(80, workArea.height - margin * 2);
  const panelWidth = Math.min(maxWidth, Math.max(100, overlay.controlsSize.width));
  const panelHeight = Math.min(maxHeight, Math.max(80, overlay.controlsSize.height));
  const rightEdge = workArea.x + workArea.width - margin;
  const bottomEdge = workArea.y + workArea.height - margin;
  let panelX;
  let placement;

  if (imageBounds.x + imageBounds.width + gap + panelWidth <= rightEdge) {
    panelX = imageBounds.x + imageBounds.width + gap;
    placement = 'right';
  } else if (imageBounds.x - gap - panelWidth >= workArea.x + margin) {
    panelX = imageBounds.x - gap - panelWidth;
    placement = 'left';
  } else {
    const centeredX = imageBounds.x + (imageBounds.width - panelWidth) / 2;
    const panelYAbove = imageBounds.y - gap - panelHeight;
    const panelYBelow = imageBounds.y + imageBounds.height + gap;
    if (panelYAbove >= workArea.y + margin) {
      placement = 'above';
      panelX = centeredX;
    } else if (panelYBelow + panelHeight <= bottomEdge) {
      placement = 'below';
      panelX = centeredX;
    } else {
      const availableAbove = imageBounds.y - (workArea.y + margin);
      const availableBelow = bottomEdge - (imageBounds.y + imageBounds.height);
      placement = availableAbove > availableBelow ? 'above' : 'below';
      panelX = centeredX;
    }
  }

  const panelY = placement === 'above'
    ? imageBounds.y - gap - panelHeight
    : placement === 'below'
      ? imageBounds.y + imageBounds.height + gap
      : imageBounds.y + (imageBounds.height - panelHeight) / 2;
  const minPanelX = workArea.x + margin;
  const maxPanelX = Math.max(minPanelX, rightEdge - panelWidth);
  const minPanelY = workArea.y + margin;
  const maxPanelY = Math.max(minPanelY, bottomEdge - panelHeight);
  const panelBounds = {
    x: Math.round(Math.max(minPanelX, Math.min(maxPanelX, panelX))),
    y: Math.round(Math.max(minPanelY, Math.min(maxPanelY, panelY))),
    width: Math.round(panelWidth),
    height: Math.round(panelHeight)
  };
  const left = Math.min(imageBounds.x, panelBounds.x);
  const top = Math.min(imageBounds.y, panelBounds.y);
  const right = Math.max(imageBounds.x + imageBounds.width, panelBounds.x + panelBounds.width);
  const bottom = Math.max(imageBounds.y + imageBounds.height, panelBounds.y + panelBounds.height);
  const windowBounds = {
    x: Math.round(left),
    y: Math.round(top),
    width: Math.round(right - left),
    height: Math.round(bottom - top)
  };

  return {
    controlsVisible: true,
    placement,
    windowBounds,
    image: {
      x: Math.round(imageBounds.x - left),
      y: Math.round(imageBounds.y - top),
      width: imageBounds.width,
      height: imageBounds.height
    },
    panel: {
      x: Math.round(panelBounds.x - left),
      y: Math.round(panelBounds.y - top),
      width: panelBounds.width,
      height: panelBounds.height
    }
  };
}

function applyOverlayWindowLayout(overlay) {
  if (overlay.window.isDestroyed()) return undefined;
  const layout = getOverlayWindowLayout(overlay);
  if (!layout.controlsVisible) overlay.controlsVisible = false;
  overlay.layout = layout;
  overlay.window.setResizable(!layout.controlsVisible);
  const currentBounds = overlay.window.getBounds();
  if (!sameWindowBounds(currentBounds, layout.windowBounds)) {
    overlay.window.setBounds(layout.windowBounds);
  }
  return layout;
}

function handleOverlayWindowMoved(overlay, shouldPersist) {
  if (overlay.window.isDestroyed()) return;
  const currentBounds = overlay.window.getBounds();
  if (overlay.controlsVisible && overlay.layout) {
    const deltaX = currentBounds.x - overlay.layout.windowBounds.x;
    const deltaY = currentBounds.y - overlay.layout.windowBounds.y;
    if (deltaX || deltaY) {
      const currentImageBounds = overlay.imageBounds || currentBounds;
      overlay.imageBounds = {
        ...currentImageBounds,
        x: currentImageBounds.x + deltaX,
        y: currentImageBounds.y + deltaY
      };
      const layout = applyOverlayWindowLayout(overlay);
      notifyOverlayLayoutChanged(overlay, layout);
    }
  } else {
    overlay.imageBounds = currentBounds;
    overlay.layout = getOverlayWindowLayout(overlay);
  }
  if (shouldPersist) handleOverlayBoundsChanged(overlay);
}

function handleOverlayWindowResized(overlay, shouldPersist) {
  if (overlay.window.isDestroyed() || overlay.controlsVisible) return;
  overlay.imageBounds = overlay.window.getBounds();
  overlay.layout = getOverlayWindowLayout(overlay);
  if (shouldPersist) handleOverlayBoundsChanged(overlay);
}

function notifyOverlayLayoutChanged(overlay, layout = overlay.layout) {
  if (
    !layout ||
    overlay.window.isDestroyed() ||
    overlay.window.webContents.isDestroyed()
  ) return;
  overlay.window.webContents.send('overlay:layout-changed', layout);
}

function handleOverlayBoundsChanged(overlay) {
  if (overlay.window.isDestroyed()) return;
  if (updateOverlayDisplay(overlay, overlay.imageBounds || overlay.window.getBounds())) notifyOverlayListChanged();
  scheduleOverlaySessionSave();
}

function serializeOverlay(overlay) {
  const bounds = { ...(overlay.imageBounds || overlay.window.getBounds()) };
  updateOverlayDisplay(overlay, bounds);
  return {
    id: overlay.id,
    imageId: overlay.imageId,
    bounds,
    opacity: overlay.opacity,
    rotation: overlay.rotation,
    locked: overlay.locked,
    clickThrough: overlay.clickThrough,
    freeStretch: overlay.freeStretch,
    tintColor: overlay.tintColor || null,
    visible: overlay.window.isVisible(),
    displayId: overlay.displayId,
    displayLabel: overlay.displayLabel,
    displayScaleFactor: overlay.displayScaleFactor,
    displayWorkArea: overlay.displayWorkArea
  };
}

async function restoreOverlayRecords(records) {
  isRestoringSession = true;
  try {
    for (const record of records) {
      await openFloatingWindow(record.imageId, record, { persist: false, remember: false });
    }
  } finally {
    isRestoringSession = false;
  }
  await saveOverlaySession();
}

async function restorePreviousSession() {
  if (previousSessionRecords.length === 0) {
    return { restored: 0, overlays: listOverlays() };
  }
  isRestoringSession = true;
  try {
    for (const overlay of [...overlayWindows.values()]) closeManagedOverlay(overlay);
    for (const record of previousSessionRecords) {
      await openFloatingWindow(record.imageId, record, { persist: false, remember: false });
    }
  } finally {
    isRestoringSession = false;
  }
  await saveOverlaySession();
  return { restored: previousSessionRecords.length, overlays: listOverlays() };
}

async function resetOverlayLayout() {
  const display = screen.getPrimaryDisplay() || screen.getAllDisplays()[0];
  if (!display) return listOverlays();
  const workArea = display.workArea || display.bounds;
  const width = Math.max(120, Math.min(640, workArea.width));
  const height = Math.max(100, Math.min(480, workArea.height));
  const columns = Math.max(1, Math.floor((workArea.width - width) / 36) + 1);
  let index = 0;
  for (const overlay of overlayWindows.values()) {
    const column = index % columns;
    const row = Math.floor(index / columns);
    const x = workArea.x + column * 36;
    const maxY = Math.max(workArea.y, workArea.y + workArea.height - height);
    const y = workArea.y + ((row * 36) % Math.max(1, maxY - workArea.y + 1));
    overlay.imageBounds = { x, y, width, height };
    const layout = applyOverlayWindowLayout(overlay);
    notifyOverlayLayoutChanged(overlay, layout);
    updateOverlayDisplay(overlay, overlay.imageBounds);
    index++;
  }
  await saveOverlaySession();
  return listOverlays();
}

function getOverlayForSender(event) {
  for (const overlay of overlayWindows.values()) {
    if (overlay.window.webContents === event.sender && !overlay.window.isDestroyed()) return overlay;
  }
  throw new Error('This operation is only available to a FloatView overlay.');
}

function getImageRecord(id) {
  if (typeof id !== 'string') return undefined;
  return imageCatalog.get(id) || builtInImages.find((image) => image.id === id);
}

function validateCategory(category) {
  if (typeof category !== 'string') throw new Error('Choose a valid image category.');
  const normalized = category.trim();
  if (normalized.length === 0 || normalized.length > 40 || /[<>:"/\\|?*\u0000-\u001f]/.test(normalized)) {
    throw new Error('Category names must be 1–40 characters and cannot contain file-name symbols.');
  }
  return normalized;
}

function findPersonalCategory(name) {
  if (typeof name !== 'string') return undefined;
  const normalized = name.trim().toLocaleLowerCase();
  return [...personalCategories].find((category) => category.toLocaleLowerCase() === normalized);
}

function isPersonalCategory(name) {
  return Boolean(findPersonalCategory(name));
}

async function renameCategory(currentName, newName) {
  const currentCategory = findPersonalCategory(currentName);
  if (!currentCategory || currentCategory === 'Uncategorized') {
    throw new Error('Choose an existing custom category to rename.');
  }
  const category = validateCategory(newName);
  if (isPersonalCategory(category)) throw new Error(`The category "${category}" already exists.`);
  const previousCategories = [...personalCategories];
  const changedImages = [];
  personalCategories.delete(currentCategory);
  personalCategories.add(category);
  for (const image of imageCatalog.values()) {
    if (image.category === currentCategory) {
      changedImages.push([image, image.category]);
      image.category = category;
    }
  }
  try {
    await saveLibrary();
    await saveCategories();
  } catch (error) {
    personalCategories.clear();
    previousCategories.forEach((value) => personalCategories.add(value));
    changedImages.forEach(([image, oldCategory]) => { image.category = oldCategory; });
    await saveLibrary().catch((saveError) => console.error('Unable to roll back category rename:', saveError));
    await saveCategories().catch((saveError) => console.error('Unable to roll back category list:', saveError));
    throw new Error(`The category could not be renamed: ${error.message}`);
  }
  return [...personalCategories];
}

async function deleteCategory(name) {
  const category = findPersonalCategory(name);
  if (!category || category === 'Uncategorized') {
    throw new Error('Choose an existing custom category to delete.');
  }
  const previousCategories = [...personalCategories];
  const changedImages = [];
  personalCategories.delete(category);
  for (const image of imageCatalog.values()) {
    if (image.category === category) {
      changedImages.push([image, image.category]);
      image.category = 'Uncategorized';
    }
  }
  try {
    await saveLibrary();
    await saveCategories();
  } catch (error) {
    personalCategories.clear();
    previousCategories.forEach((value) => personalCategories.add(value));
    changedImages.forEach(([image, oldCategory]) => { image.category = oldCategory; });
    await saveLibrary().catch((saveError) => console.error('Unable to roll back category deletion:', saveError));
    await saveCategories().catch((saveError) => console.error('Unable to roll back category list:', saveError));
    throw new Error(`The category could not be deleted: ${error.message}`);
  }
  return [...personalCategories];
}

function validateImageFilename(name, currentFilename) {
  if (typeof name !== 'string') throw new Error('Enter a valid image name.');
  const normalized = name.trim();
  const currentExtension = path.extname(currentFilename).toLowerCase();
  const requestedExtension = path.extname(normalized).toLowerCase();
  const filename = requestedExtension ? normalized : `${normalized}${currentExtension}`;
  const stem = filename.slice(0, -currentExtension.length).trim();
  if (
    !filename ||
    !stem ||
    stem === '.' ||
    stem === '..' ||
    filename.length > 180 ||
    path.basename(filename) !== filename ||
    /[<>:"/\\|?*\u0000-\u001f]/.test(filename) ||
    path.extname(filename).toLowerCase() !== currentExtension
  ) {
    throw new Error(`Use a valid filename and keep its ${currentExtension} extension.`);
  }
  return filename;
}

async function updatePersonalImage(id, updates) {
  const image = imageCatalog.get(id);
  if (!image) throw new Error('Only personal images can be edited.');
  if (!updates || typeof updates !== 'object' || Array.isArray(updates)) {
    throw new Error('Image updates must include a name and category.');
  }
  const filename = validateImageFilename(updates.name, image.filename);
  const category = findPersonalCategory(updates.category);
  if (!category) throw new Error('Choose an existing personal category.');
  const oldFilename = image.filename;
  const oldCategory = image.category;
  image.filename = filename;
  image.category = category;
  try {
    await saveLibrary();
  } catch (error) {
    image.filename = oldFilename;
    image.category = oldCategory;
    throw new Error(`Image changes could not be saved: ${error.message}`);
  }
  for (const overlay of overlayWindows.values()) {
    if (overlay.imageId === image.id) overlay.window.setTitle(filename);
  }
  notifyOverlayListChanged();
  return toPublicImage(image);
}

async function deletePersonalImage(id) {
  const image = imageCatalog.get(id);
  if (!image) throw new Error('Only personal images can be deleted.');
  const recentSnapshot = [...recentImages];
  const wasFavorite = favoriteImageIds.has(id);
  const activeOverlays = [...overlayWindows.values()].filter((overlay) => overlay.imageId === id);
  imageCatalog.delete(id);
  for (let index = recentImages.length - 1; index >= 0; index--) {
    if (recentImages[index] === id) recentImages.splice(index, 1);
  }
  favoriteImageIds.delete(id);
  try {
    await saveLibrary();
    await saveRecents();
    await saveFavorites();
  } catch (error) {
    imageCatalog.set(id, image);
    recentImages.splice(0, recentImages.length, ...recentSnapshot);
    if (wasFavorite) favoriteImageIds.add(id);
    await saveLibrary().catch((saveError) => console.error('Unable to roll back image deletion:', saveError));
    await saveRecents().catch((saveError) => console.error('Unable to roll back recent image deletion:', saveError));
    await saveFavorites().catch((saveError) => console.error('Unable to roll back favorite deletion:', saveError));
    throw new Error(`The image could not be deleted: ${error.message}`);
  }
  imageMetadataCache.delete(id);
  for (const overlay of activeOverlays) closeManagedOverlay(overlay);
  let warning;
  try {
    await fs.unlink(path.join(imageDirectory, image.storedFilename));
  } catch (error) {
    if (error.code !== 'ENOENT') {
      warning = `The image was removed from the library, but its stored file could not be deleted: ${error.message}`;
    }
  }
  return { deleted: true, closedOverlays: activeOverlays.length, warning };
}

async function replacePersonalImage(id) {
  const image = imageCatalog.get(id);
  if (!image) throw new Error('Only personal images can be replaced.');
  const selection = await dialog.showOpenDialog(mainWindow, {
    title: `Replace ${image.filename}`,
    properties: ['openFile'],
    filters: [{ name: 'Images', extensions: [...imageExtensions].map((extension) => extension.slice(1)) }]
  });
  if (selection.canceled) return { canceled: true };
  const sourcePath = selection.filePaths[0];
  if (!sourcePath) throw new Error('The image picker did not return a file.');
  const extension = path.extname(sourcePath).toLowerCase();
  if (!imageExtensions.has(extension)) throw new Error('Choose a supported image file.');
  const metadata = getImageMetadataFromPath(sourcePath);
  const storedFilename = `${crypto.randomUUID()}${extension}`;
  const temporaryPath = path.join(imageDirectory, `${storedFilename}.tmp`);
  const replacementPath = path.join(imageDirectory, storedFilename);
  const previous = { filename: image.filename, storedFilename: image.storedFilename };
  try {
    await fs.copyFile(sourcePath, temporaryPath);
    await fs.rename(temporaryPath, replacementPath);
    image.filename = path.basename(sourcePath);
    image.storedFilename = storedFilename;
    await saveLibrary();
  } catch (error) {
    image.filename = previous.filename;
    image.storedFilename = previous.storedFilename;
    await fs.unlink(temporaryPath).catch((cleanupError) => {
      if (cleanupError.code !== 'ENOENT') console.error('Unable to clean up a temporary replacement image:', cleanupError);
    });
    await fs.unlink(replacementPath).catch((cleanupError) => {
      if (cleanupError.code !== 'ENOENT') console.error('Unable to clean up an incomplete replacement image:', cleanupError);
    });
    throw new Error(`The image could not be replaced: ${error.message}`);
  }
  imageMetadataCache.set(id, metadata);
  const warnings = [];
  await fs.unlink(path.join(imageDirectory, previous.storedFilename)).catch((error) => {
    if (error.code !== 'ENOENT') {
      console.error('Unable to remove the replaced image file:', error);
      warnings.push(`The replacement succeeded, but the old image file could not be removed: ${error.message}`);
    }
  });
  for (const overlay of overlayWindows.values()) {
    if (overlay.imageId === id && !overlay.window.isDestroyed()) {
      try {
        await overlay.window.loadFile(path.join(__dirname, 'renderer', 'floating.html'), {
          query: { overlayId: overlay.id }
        });
        overlay.window.setTitle(image.filename);
      } catch (error) {
        console.error(`Unable to refresh overlay ${overlay.id} after replacing its image:`, error);
        warnings.push(`The replacement succeeded, but an open overlay could not be refreshed: ${error.message}`);
      }
    }
  }
  notifyOverlayListChanged();
  return { canceled: false, image: toPublicImage(image), warning: warnings.join(' ') || undefined };
}

function getImageMetadataFromPath(imagePath) {
  const bitmapImage = nativeImage.createFromPath(imagePath);
  return getImageMetadataFromNativeImage(bitmapImage);
}

function getImageMetadataFromNativeImage(bitmapImage) {
  if (bitmapImage.isEmpty()) throw new Error('The selected file is not a readable image.');
  const { width, height } = bitmapImage.getSize();
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error('The selected image has invalid dimensions.');
  }
  const bitmap = bitmapImage.toBitmap();
  if (!Buffer.isBuffer(bitmap) || bitmap.length === 0 || bitmap.length % 4 !== 0) {
    throw new Error('The image could not be decoded for transparency analysis.');
  }
  let hasTransparency = false;
  for (let index = 3; index < bitmap.length; index += 4) {
    if (bitmap[index] < 255) {
      hasTransparency = true;
      break;
    }
  }
  return { width, height, hasTransparency };
}

function getImageDetails(image) {
  let details = imageMetadataCache.get(image.id);
  if (!details) {
    const imagePath = image.source === 'builtin'
      ? getBuiltInAssetPath(image.storedFilename)
      : path.join(imageDirectory, image.storedFilename);
    details = getImageMetadataFromPath(imagePath);
    imageMetadataCache.set(image.id, details);
  }
  return { ...details };
}

function toPublicImage(image) {
  const metadata = imageMetadataCache.get(image.id);
  return {
    id: image.id,
    filename: image.filename,
    category: image.category || 'Uncategorized',
    source: image.source || (image.id.startsWith('builtin:') ? 'builtin' : 'personal'),
    favorite: favoriteImageIds.has(image.id),
    importedAt: image.importedAt,
    width: metadata && metadata.width,
    height: metadata && metadata.height,
    hasTransparency: metadata && metadata.hasTransparency,
    src: `floatview://image/${encodeURIComponent(image.id)}`
  };
}

function validateShortcutSettings(settings) {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) {
    throw new Error('Shortcut settings must be an object.');
  }
  for (const key of Object.keys(shortcutChoices)) {
    if (!shortcutChoices[key].includes(settings[key])) {
      throw new Error(`The shortcut for "${key}" is not supported.`);
    }
  }
  if (typeof settings.quickSwitchEnabled !== 'boolean') {
    throw new Error('Quick switching must be enabled or disabled.');
  }
  const activeAccelerators = [
    settings.toggleSelector,
    settings.toggleClickThrough,
    ...(settings.quickSwitchEnabled ? [settings.nextImage, settings.previousImage] : [])
  ];
  if (new Set(activeAccelerators).size !== activeAccelerators.length) {
    throw new Error('Each enabled action must use a different shortcut.');
  }
  return {
    toggleSelector: settings.toggleSelector,
    nextImage: settings.nextImage,
    previousImage: settings.previousImage,
    toggleClickThrough: settings.toggleClickThrough,
    quickSwitchEnabled: settings.quickSwitchEnabled
  };
}

function formatAccelerator(accelerator) {
  return accelerator
    .replace(/^CommandOrControl/, isMac ? 'Command' : 'Ctrl')
    .replace(/\bAlt\b/g, isMac ? 'Option' : 'Alt')
    .replace(/\+/g, ' + ');
}

function shortcutEntries(settings) {
  const entries = [
    { key: 'toggleSelector', accelerator: settings.toggleSelector, callback: toggleMainWindow },
    ...(settings.quickSwitchEnabled ? [
      {
        key: 'nextImage',
        accelerator: settings.nextImage,
        callback: () => switchActiveOverlay(1).catch((error) => console.error('Unable to switch to the next overlay image:', error))
      },
      {
        key: 'previousImage',
        accelerator: settings.previousImage,
        callback: () => switchActiveOverlay(-1).catch((error) => console.error('Unable to switch to the previous overlay image:', error))
      }
    ] : []),
    { key: 'toggleClickThrough', accelerator: settings.toggleClickThrough, callback: toggleActiveOverlayClickThrough }
  ];
  if (!entries.some((entry) => entry.accelerator === recoveryClickThroughAccelerator)) {
    entries.push({
      key: 'recoveryClickThrough',
      accelerator: recoveryClickThroughAccelerator,
      callback: toggleActiveOverlayClickThrough
    });
  }
  return entries;
}

function registerShortcutSet(settings) {
  const registered = new Map();
  const conflicts = new Map();
  for (const entry of shortcutEntries(settings)) {
    try {
      if (globalShortcut.register(entry.accelerator, entry.callback)) {
        registered.set(entry.key, entry.accelerator);
      } else {
        conflicts.set(entry.key, entry.accelerator);
      }
    } catch (error) {
      conflicts.set(entry.key, entry.accelerator);
      console.error(`Unable to register the "${entry.key}" shortcut:`, error);
    }
  }
  return { registered, conflicts };
}

async function updateShortcutSettings(candidate) {
  const nextSettings = validateShortcutSettings(candidate);
  const previousSettings = shortcutSettings;
  globalShortcut.unregisterAll();
  let registration = registerShortcutSet(nextSettings);
  if (registration.conflicts.size > 0) {
    const [key, accelerator] = registration.conflicts.entries().next().value;
    globalShortcut.unregisterAll();
    registration = registerShortcutSet(previousSettings);
    registeredShortcuts = registration.registered;
    shortcutConflicts = registration.conflicts;
    throw new Error(`The shortcut for "${key}" (${formatAccelerator(accelerator)}) is unavailable. It may be in use by another application; your previous shortcuts have been restored.`);
  }

  try {
    await saveSettings(nextSettings);
  } catch (error) {
    globalShortcut.unregisterAll();
    const restored = registerShortcutSet(previousSettings);
    registeredShortcuts = restored.registered;
    shortcutConflicts = restored.conflicts;
    throw new Error(`Shortcut settings could not be saved: ${error.message}`);
  }
  shortcutSettings = nextSettings;
  registeredShortcuts = registration.registered;
  shortcutConflicts = registration.conflicts;
  return {
    settings: { ...shortcutSettings },
    conflicts: Object.fromEntries(shortcutConflicts)
  };
}

function toggleMainWindow() {
  if (mainWindow && mainWindow.isVisible()) mainWindow.hide();
  else showMainWindow();
}

function getActiveOverlay() {
  const focusedOverlay = overlayWindows.get(focusedOverlayId);
  if (focusedOverlay && !focusedOverlay.window.isDestroyed()) return focusedOverlay;
  const activeOverlays = [...overlayWindows.values()].filter((overlay) => !overlay.window.isDestroyed());
  return activeOverlays[activeOverlays.length - 1];
}

function toggleActiveOverlayClickThrough() {
  const overlay = getActiveOverlay();
  if (overlay) updateOverlaySetting(overlay, 'clickThrough', !overlay.clickThrough);
}

async function switchActiveOverlay(direction) {
  const overlay = getActiveOverlay();
  const images = [...builtInImages, ...imageCatalog.values()];
  if (!overlay || images.length < 2) return false;
  const currentIndex = images.findIndex((image) => image.id === overlay.imageId);
  if (currentIndex === -1) return false;
  const nextIndex = (currentIndex + direction + images.length) % images.length;
  if (nextIndex === currentIndex) return false;
  return replaceOverlayImage(overlay, images[nextIndex]);
}

async function importImages(category) {
  const requestedCategory = validateCategory(category);
  const selectedCategory = findPersonalCategory(requestedCategory) || requestedCategory;
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Import images',
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Images', extensions: [...imageExtensions].map((extension) => extension.slice(1)) }]
  });
  if (result.canceled) return { canceled: true, imported: [], errors: [] };

  const imported = [];
  const errors = [];
  for (const sourcePath of result.filePaths) {
    const filename = path.basename(sourcePath);
    const extension = path.extname(filename).toLowerCase();
    if (!imageExtensions.has(extension)) {
      errors.push(`${filename}: unsupported image format.`);
      continue;
    }

    const id = crypto.randomUUID();
    const storedFilename = `${id}${extension}`;
    try {
      await fs.copyFile(sourcePath, path.join(imageDirectory, storedFilename));
      imageCatalog.set(id, { id, filename, storedFilename, category: selectedCategory, importedAt: new Date().toISOString() });
      imported.push(toPublicImage(imageCatalog.get(id)));
    } catch (error) {
      errors.push(`${filename}: ${error.message}`);
    }
  }

  if (imported.length > 0) {
    const categoryWasPresent = isPersonalCategory(selectedCategory);
    if (!categoryWasPresent) personalCategories.add(selectedCategory);
    try {
      await saveLibrary();
      await saveCategories();
    } catch (error) {
      for (const image of imported) {
        imageCatalog.delete(image.id);
        await fs.unlink(path.join(imageDirectory, `${image.id}${path.extname(image.filename).toLowerCase()}`)).catch((cleanupError) => {
          console.error('Unable to clean up an incomplete import:', cleanupError);
        });
      }
      if (!categoryWasPresent) personalCategories.delete(selectedCategory);
      await saveLibrary().catch((saveError) => console.error('Unable to roll back the imported library entries:', saveError));
      await saveCategories().catch((saveError) => console.error('Unable to roll back the imported category:', saveError));
      throw new Error(`Images were copied but the library could not be saved: ${error.message}`);
    }
  }

  return { canceled: false, imported, errors };
}

async function openFloatingWindow(id, restoreRecord, options = {}) {
  const image = getImageRecord(id);
  if (!image) throw new Error('This image is no longer in the library.');
  const shouldRemember = options.remember !== false;
  const shouldPersist = options.persist !== false;
  if (shouldRemember) await rememberImage(id);
  const overlayId = restoreRecord ? restoreRecord.id : crypto.randomUUID();
  if (overlayWindows.has(overlayId)) throw new Error('The saved overlay ID is already in use.');
  const savedBounds = restoreRecord && restoreRecord.bounds;
  let targetDisplay;
  if (restoreRecord) {
    targetDisplay = findDisplayForRecord(restoreRecord, screen.getAllDisplays(), savedBounds);
  } else if (options.displayId !== undefined && options.displayId !== null && options.displayId !== '') {
    targetDisplay = screen.getAllDisplays().find((display) => String(display.id) === String(options.displayId));
    if (!targetDisplay) throw new Error('The selected display is no longer connected. Choose another display.');
  }
  const displayWorkArea = targetDisplay && (targetDisplay.workArea || targetDisplay.bounds);
  const defaultWidth = displayWorkArea ? Math.max(120, Math.min(640, displayWorkArea.width)) : 640;
  const defaultHeight = displayWorkArea ? Math.max(100, Math.min(480, displayWorkArea.height)) : 480;
  const bounds = savedBounds
    ? (targetDisplay ? clampBoundsToDisplay(savedBounds, targetDisplay) : savedBounds)
    : displayWorkArea
      ? {
          x: Math.round(displayWorkArea.x + (displayWorkArea.width - defaultWidth) / 2),
          y: Math.round(displayWorkArea.y + (displayWorkArea.height - defaultHeight) / 2),
          width: defaultWidth,
          height: defaultHeight
        }
      : undefined;
  const window = new BrowserWindow({
    ...(bounds || {}),
    width: bounds ? bounds.width : 640,
    height: bounds ? bounds.height : 480,
    minWidth: 120,
    minHeight: 100,
    title: image.filename,
    transparent: true,
    backgroundColor: '#00000000',
    frame: false,
    thickFrame: true,
    hasShadow: false,
    alwaysOnTop: true,
    resizable: true,
    movable: true,
    skipTaskbar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  if (isMac) window.setAlwaysOnTop(true, 'floating');
  const floatingPage = path.join(__dirname, 'renderer', 'floating.html');
  guardWindowNavigation(window, floatingPage);
  const overlay = {
    id: overlayId,
    imageId: id,
    window,
    imageBounds: bounds ? { ...bounds } : window.getBounds(),
    controlsVisible: false,
    controlsSize: undefined,
    opacity: restoreRecord ? restoreRecord.opacity : 1,
    rotation: restoreRecord ? restoreRecord.rotation : 0,
    locked: restoreRecord ? restoreRecord.locked : false,
    clickThrough: restoreRecord ? restoreRecord.clickThrough : false,
    freeStretch: restoreRecord ? restoreRecord.freeStretch : false,
    tintColor: restoreRecord && typeof restoreRecord.tintColor === 'string' && /^#[0-9a-f]{6}$/i.test(restoreRecord.tintColor)
      ? restoreRecord.tintColor.toUpperCase()
      : null,
    defaultWidth,
    defaultHeight,
    displayId: restoreRecord ? restoreRecord.displayId : undefined,
    displayLabel: restoreRecord ? restoreRecord.displayLabel : undefined,
    displayScaleFactor: restoreRecord ? restoreRecord.displayScaleFactor : undefined,
    displayWorkArea: restoreRecord ? restoreRecord.displayWorkArea : undefined
  };
  overlay.layout = getOverlayWindowLayout(overlay);
  if (restoreRecord) {
    window.setIgnoreMouseEvents(overlay.clickThrough, { forward: true });
    updateOverlayDisplay(overlay, overlay.imageBounds);
  }
  overlayWindows.set(overlayId, overlay);
  const readyToShow = new Promise((resolve) => {
    window.once('ready-to-show', () => {
      if (restoreRecord && restoreRecord.visible === false) window.hide();
      else window.show();
      resolve();
    });
  });
  window.on('focus', () => { focusedOverlayId = overlayId; });
  window.on('show', () => {
    notifyOverlayListChanged();
    if (shouldPersist) scheduleOverlaySessionSave();
  });
  window.on('hide', () => {
    notifyOverlayListChanged();
    if (shouldPersist) scheduleOverlaySessionSave();
  });
  window.on('move', () => {
    handleOverlayWindowMoved(overlay, shouldPersist);
  });
  window.on('resize', () => {
    handleOverlayWindowResized(overlay, shouldPersist);
  });
  window.on('will-move', (event) => {
    if (overlay.locked) event.preventDefault();
  });
  window.on('closed', () => {
    overlayWindows.delete(overlayId);
    if (focusedOverlayId === overlayId) focusedOverlayId = undefined;
    notifyOverlayListChanged();
    if (shouldPersist) scheduleOverlaySessionSave();
  });
  await window.loadFile(floatingPage, { query: { overlayId } });
  await readyToShow;
  focusedOverlayId = overlayId;
  updateOverlayDisplay(overlay);
  if (shouldPersist) scheduleOverlaySessionSave();
  return overlayId;
}

async function rememberImage(id) {
  const previous = recentImages.indexOf(id);
  if (previous !== -1) recentImages.splice(previous, 1);
  recentImages.unshift(id);
  recentImages.splice(12);
  await saveRecents();
}

async function replaceOverlayImage(overlay, image) {
  await rememberImage(image.id);
  hideOverlayControls(overlay);
  overlay.imageId = image.id;
  overlay.defaultWidth = 640;
  overlay.defaultHeight = 480;
  overlay.window.setTitle(image.filename);
  await overlay.window.loadFile(path.join(__dirname, 'renderer', 'floating.html'), { query: { overlayId: overlay.id } });
  scheduleOverlaySessionSave();
  return true;
}

async function saveEditedOverlayImage(overlay, dataUrl, requestedFilename, applyToOverlay) {
  if (typeof applyToOverlay !== 'boolean') throw new Error('Choose whether to apply the edited image to this overlay.');
  if (typeof dataUrl !== 'string' || dataUrl.length > 45 * 1024 * 1024) {
    throw new Error('The edited image is too large to save (maximum 32 MB PNG).');
  }
  const match = /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
  if (!match) throw new Error('Edited images must be supplied as a PNG data URL.');
  const imageBuffer = Buffer.from(match[1], 'base64');
  if (
    imageBuffer.length === 0 ||
    imageBuffer.length > 32 * 1024 * 1024 ||
    imageBuffer.toString('hex', 0, 8) !== '89504e470d0a1a0a'
  ) {
    throw new Error('The edited image is not a valid PNG or exceeds the 32 MB limit.');
  }
  const decodedImage = nativeImage.createFromBuffer(imageBuffer);
  if (decodedImage.isEmpty()) throw new Error('The edited PNG could not be decoded.');
  const { width, height } = decodedImage.getSize();
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width * height > 24000000
  ) {
    throw new Error('The edited image dimensions exceed the supported 24-megapixel limit.');
  }

  const sourceImage = getImageRecord(overlay.imageId);
  if (!sourceImage) throw new Error('The original image is no longer available.');
  const fallbackName = `${path.parse(sourceImage.filename).name} - edited.png`;
  const filename = validateImageFilename(
    typeof requestedFilename === 'string' && requestedFilename.trim() ? requestedFilename.trim() : fallbackName,
    fallbackName
  );
  const id = crypto.randomUUID();
  const storedFilename = `${id}.png`;
  const destinationPath = path.join(imageDirectory, storedFilename);
  const temporaryPath = `${destinationPath}.tmp`;
  const image = {
    id,
    filename,
    storedFilename,
    category: 'Uncategorized',
    importedAt: new Date().toISOString()
  };
  try {
    await fs.writeFile(temporaryPath, imageBuffer, { flag: 'wx' });
    await fs.rename(temporaryPath, destinationPath);
    imageCatalog.set(id, image);
    imageMetadataCache.set(id, getImageMetadataFromNativeImage(decodedImage));
    await saveLibrary();
  } catch (error) {
    imageCatalog.delete(id);
    imageMetadataCache.delete(id);
    await fs.unlink(temporaryPath).catch((cleanupError) => {
      if (cleanupError.code !== 'ENOENT') console.error('Unable to remove a temporary edited image:', cleanupError);
    });
    await fs.unlink(destinationPath).catch((cleanupError) => {
      if (cleanupError.code !== 'ENOENT') console.error('Unable to remove an incomplete edited image:', cleanupError);
    });
    throw new Error(`The edited image could not be saved: ${error.message}`);
  }

  if (applyToOverlay) {
    overlay.imageId = id;
    overlay.tintColor = null;
    overlay.window.setTitle(filename);
  }
  notifyOverlayListChanged();
  if (applyToOverlay) scheduleOverlaySessionSave();
  return { image: toPublicImage(image), applied: applyToOverlay };
}

function updateOverlaySetting(overlay, setting, value) {
  if (setting === 'opacity') {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0.1 || value > 1) {
      throw new Error('Overlay opacity must be between 10% and 100%.');
    }
    overlay.opacity = value;
  } else if (setting === 'rotation') {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < -3600 || value > 3600) {
      throw new Error('Overlay rotation is outside the supported range.');
    }
    overlay.rotation = value % 360;
  } else if (setting === 'locked' || setting === 'clickThrough' || setting === 'freeStretch') {
    if (typeof value !== 'boolean') throw new Error(`Overlay setting "${setting}" must be a boolean.`);
    overlay[setting] = value;
    if (setting === 'clickThrough') {
      overlay.window.setIgnoreMouseEvents(value, { forward: true });
      overlay.window.webContents.send('overlay:click-through-changed', value);
      notifyOverlayListChanged();
    }
  } else if (setting === 'tintColor') {
    if (value !== null && (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value))) {
      throw new Error('Choose a valid six-digit HEX color or restore the original colors.');
    }
    overlay.tintColor = value === null ? null : value.toUpperCase();
  } else {
    throw new Error('Unsupported overlay setting.');
  }
  scheduleOverlaySessionSave();
  return { setting, value: overlay[setting] };
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1120,
    height: 760,
    minWidth: 760,
    minHeight: 560,
    icon: getApplicationIconPath(),
    frame: !isMac,
    ...(isMac ? {
      titleBarStyle: 'hiddenInset',
      trafficLightPosition: { x: 16, y: 15 }
    } : {}),
    show: false,
    backgroundColor: '#f1ead3',
    autoHideMenuBar: !isMac,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  const selectorPage = path.join(__dirname, 'renderer', 'index.html');
  guardWindowNavigation(mainWindow, selectorPage);
  mainWindow.loadFile(selectorPage).catch((error) => {
    console.error('Unable to load the selector window:', error);
    showStartupError(error);
  });
  mainWindow.once('ready-to-show', () => publishStartupProgress(
    'Preparing display system',
    'Finishing the workspace interface',
    92
  ));
  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });
  mainWindow.on('maximize', () => mainWindow.webContents.send('window:maximized-changed', true));
  mainWindow.on('unmaximize', () => mainWindow.webContents.send('window:maximized-changed', false));
  mainWindow.on('closed', () => {
    mainWindow = undefined;
  });
}

function publishStartupProgress(stage, status, progress) {
  startupProgress = {
    stage,
    status,
    progress: Math.max(0, Math.min(100, Math.round(progress))),
    version: app.getVersion()
  };
  if (splashWindow && !splashWindow.isDestroyed() && !splashWindow.webContents.isLoading()) {
    splashWindow.webContents.send('startup:progress', startupProgress);
  }
}

function createSplashWindow() {
  if (splashWindow && !splashWindow.isDestroyed()) return;
  splashWindow = new BrowserWindow({
    width: 650,
    height: 480,
    minWidth: 650,
    minHeight: 480,
    maxWidth: 650,
    maxHeight: 480,
    resizable: false,
    frame: false,
    center: true,
    show: false,
    backgroundColor: '#0d1b14',
    skipTaskbar: true,
    webPreferences: {
      preload: path.join(__dirname, 'splash-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  const splashPage = path.join(__dirname, 'renderer', 'splash.html');
  guardWindowNavigation(splashWindow, splashPage);
  splashWindow.webContents.on('did-finish-load', () => {
    if (!splashWindow || splashWindow.isDestroyed()) return;
    if (selectorInitialized) {
      splashWindow.close();
      return;
    }
    splashWindow.show();
    splashWindow.webContents.send('startup:progress', startupProgress);
  });
  splashWindow.on('closed', () => { splashWindow = undefined; });
  splashWindow.loadFile(splashPage).catch((error) => {
    console.error('Unable to load the startup screen:', error);
    dialog.showErrorBox('FloatView failed to start', error.message);
    app.quit();
  });
}

function showStartupError(error) {
  if (!splashWindow || splashWindow.isDestroyed()) createSplashWindow();
  const message = error && error.message ? error.message : 'An unexpected startup error occurred.';
  if (splashWindow && !splashWindow.isDestroyed()) {
    const showError = () => {
      splashWindow.webContents.send('startup:error', message);
      splashWindow.show();
    };
    if (splashWindow.webContents.isLoading()) splashWindow.webContents.once('did-finish-load', showError);
    else showError();
  } else {
    dialog.showErrorBox('FloatView failed to start', message);
    app.quit();
  }
}

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) createMainWindow();
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  mainWindow.webContents.send('selector:shown');
}

function toggleAllOverlays() {
  const activeOverlays = [...overlayWindows.values()].filter((overlay) => !overlay.window.isDestroyed());
  setAllOverlayVisibility(!activeOverlays.every((overlay) => overlay.window.isVisible()));
}

function showPreferences() {
  showMainWindow();
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const sendRequest = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.webContents.send('settings:open');
  };
  if (mainWindow.webContents.isLoading()) mainWindow.webContents.once('did-finish-load', sendRequest);
  else sendRequest();
}

function createTray() {
  const iconSvg = isMac
    ? '<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 32 32"><path d="M7 8h18v16H7zM10 21l5-5 4 4 3-3 3 4" fill="none" stroke="#000" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="21" cy="12" r="1.5" fill="#000"/></svg>'
    : '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><rect x="3" y="3" width="26" height="26" rx="8" fill="#6d8cff"/><path d="M9 10h14v12H9z" fill="none" stroke="#fff" stroke-width="2"/><circle cx="19.5" cy="14" r="1.5" fill="#fff"/><path d="m10 20 4-4 3 3 2-2 3 3" fill="none" stroke="#fff" stroke-width="1.5"/></svg>';
  const trayImage = nativeImage.createFromDataURL(`data:image/svg+xml;base64,${Buffer.from(iconSvg).toString('base64')}`);
  if (isMac) trayImage.setTemplateImage(true);
  tray = new Tray(trayImage);
  tray.setToolTip('FloatView');
  if (isMac) {
    const menuItems = [
      { label: 'Show Asset Library', click: showMainWindow },
      { label: 'Show/Hide Overlays', click: toggleAllOverlays },
      { label: 'Preferences…', click: showPreferences },
      { type: 'separator' },
      { label: 'Quit FloatView', click: () => app.quit() }
    ];
    tray.setContextMenu(Menu.buildFromTemplate(menuItems));
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      {
        label: 'FloatView',
        submenu: [
          { label: 'Show Asset Library', click: showMainWindow },
          { label: 'Show/Hide Overlays', click: toggleAllOverlays },
          { label: 'Preferences…', click: showPreferences },
          { type: 'separator' },
          { role: 'quit', label: 'Quit FloatView' }
        ]
      },
      {
        label: 'Edit',
        submenu: [
          { role: 'undo' },
          { role: 'redo' },
          { type: 'separator' },
          { role: 'cut' },
          { role: 'copy' },
          { role: 'paste' },
          { role: 'selectAll' }
        ]
      },
      {
        label: 'Window',
        submenu: [
          { role: 'minimize' },
          { role: 'zoom' },
          { type: 'separator' },
          { role: 'front' }
        ]
      }
    ]));
    if (app.dock) app.dock.setIcon(getApplicationIconPath());
  } else {
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Show selector', click: showMainWindow },
      { type: 'separator' },
      { label: 'Hide all overlays', click: () => setAllOverlayVisibility(false) },
      { label: 'Show all overlays', click: () => setAllOverlayVisibility(true) },
      {
        label: 'Reset overlay layout',
        click: () => resetOverlayLayout().catch((error) => console.error('Unable to reset the overlay layout from the tray:', error))
      },
      { type: 'separator' },
      { label: 'Quit FloatView', click: () => app.quit() }
    ]));
    tray.on('double-click', showMainWindow);
  }
}

function setAllOverlayVisibility(visible) {
  for (const overlay of overlayWindows.values()) {
    if (overlay.window.isDestroyed()) continue;
    if (!visible) hideOverlayControls(overlay);
    if (visible) overlay.window.show();
    else overlay.window.hide();
  }
}

function registerGlobalShortcut() {
  const registration = registerShortcutSet(shortcutSettings);
  registeredShortcuts = registration.registered;
  shortcutConflicts = registration.conflicts;
  for (const [key, accelerator] of shortcutConflicts) {
    console.error(`Unable to register the "${key}" shortcut (${formatAccelerator(accelerator)}); it may be in use by another application.`);
  }
}

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});
