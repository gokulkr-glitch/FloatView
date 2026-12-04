const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { fileURLToPath } = require('node:url');
const vm = require('node:vm');
const zlib = require('node:zlib');
const test = require('node:test');

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const chunk = Buffer.alloc(12 + data.length);
  chunk.writeUInt32BE(data.length, 0);
  Buffer.from(type).copy(chunk, 4);
  data.copy(chunk, 8);
  chunk.writeUInt32BE(crc32(chunk.subarray(4, 8 + data.length)), 8 + data.length);
  return chunk;
}

function createAlphaPng(red = 255, green = 80, blue = 80) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(2, 0);
  header.writeUInt32BE(1, 4);
  header[8] = 8;
  header[9] = 6;
  const pixels = Buffer.from([0, 255, 0, 0, 0, red, green, blue, 255]);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', zlib.deflateSync(pixels)),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

function toPlainObject(value) {
  return JSON.parse(JSON.stringify(value));
}

class MockBrowserWindow {
  static instances = [];
  static splashInstances = [];

  constructor(options) {
    this.options = options;
    this.events = new Map();
    this.webContents = {
      id: MockBrowserWindow.instances.length + 1,
      sent: [],
      events: new Map(),
      send: (...args) => this.webContents.sent.push(args),
      on: (name, callback) => this.webContents.events.set(name, callback),
      once: (name, callback) => this.webContents.events.set(name, callback),
      isLoading: () => false,
      isDestroyed: () => this.destroyed,
      setWindowOpenHandler: (callback) => { this.webContents.windowOpenHandler = callback; }
    };
    this.bounds = { x: options.x || 0, y: options.y || 0, width: options.width, height: options.height };
    this.destroyed = false;
    if (options.webPreferences.preload.endsWith('splash-preload.js')) MockBrowserWindow.splashInstances.push(this);
    else MockBrowserWindow.instances.push(this);
  }

  once(name, callback) {
    this.events.set(name, callback);
    if (name === 'ready-to-show' && this.options.transparent) callback();
  }
  on(name, callback) { this.events.set(name, callback); }
  loadFile(file, options) { this.loadedFile = file; this.loadOptions = options; return Promise.resolve(); }
  show() { this.visible = true; }
  focus() {}
  close() { this.destroyed = true; }
  isVisible() { return Boolean(this.visible); }
  setTitle(title) { this.title = title; }
  setSize(width, height) { this.bounds = { ...this.bounds, width, height }; }
  setBounds(bounds) { this.bounds = { ...bounds }; }
  setResizable(resizable) { this.resizable = resizable; }
  getBounds() { return { ...this.bounds }; }
  setIgnoreMouseEvents(...args) { this.ignoreMouseEvents = args; }
  isDestroyed() { return this.destroyed; }
  isMinimized() { return false; }
  hide() { this.visible = false; }
  focus() {}
  restore() {}
  close() {
    this.destroyed = true;
    const handler = this.events.get('closed');
    if (handler) handler();
  }
}

test('preserves transparent PNGs and creates secure controllable overlays', async (t) => {
  const userData = await fs.mkdtemp(path.join(os.tmpdir(), 'floatview-overlay-test-'));
  const inputImages = [];
  const logoColors = [[255, 80, 80], [80, 190, 255], [120, 230, 120], [240, 190, 70]];
  for (let index = 0; index < logoColors.length; index++) {
    const inputImage = path.join(userData, `transparent-logo-${index + 1}.png`);
    await fs.writeFile(inputImage, createAlphaPng(...logoColors[index]));
    inputImages.push(inputImage);
  }
  const originalPng = await fs.readFile(inputImages[0]);
  t.after(() => fs.rm(userData, { recursive: true, force: true }));

  const ipcHandlers = new Map();
  const protocolHandlers = new Map();
  const appEvents = new Map();
  const startupErrors = [];
  const registeredShortcuts = [];
  const activeShortcuts = new Map();
  let trayMenu;
  const displayEvents = new Map();
  const displays = [
    {
      id: 1,
      label: 'Primary',
      bounds: { x: 0, y: 0, width: 1920, height: 1080 },
      workArea: { x: 0, y: 0, width: 1920, height: 1040 },
      scaleFactor: 1
    },
    {
      id: 2,
      label: 'Secondary',
      bounds: { x: 1920, y: -200, width: 1080, height: 1920 },
      workArea: { x: 1920, y: -160, width: 1080, height: 1840 },
      scaleFactor: 1.5
    }
  ];
  const screen = {
    on: (name, callback) => displayEvents.set(name, callback),
    getAllDisplays: () => displays.slice(),
    getPrimaryDisplay: () => displays.find((display) => display.id === 1) || displays[0],
    getDisplayMatching: (bounds) => {
      const matches = displays.map((display) => {
        const area = display.workArea;
        const width = Math.max(0, Math.min(bounds.x + bounds.width, area.x + area.width) - Math.max(bounds.x, area.x));
        const height = Math.max(0, Math.min(bounds.y + bounds.height, area.y + area.height) - Math.max(bounds.y, area.y));
        return { display, intersection: width * height };
      });
      return matches.sort((left, right) => right.intersection - left.intersection)[0].display;
    },
    getDisplayNearestPoint: (point) => displays.reduce((nearest, display) => {
      const area = display.workArea;
      const centerX = area.x + area.width / 2;
      const centerY = area.y + area.height / 2;
      const distance = Math.hypot(point.x - centerX, point.y - centerY);
      return !nearest || distance < nearest.distance ? { display, distance } : nearest;
    }, undefined).display
  };
  let conflictingShortcut;
  await fs.writeFile(
    path.join(userData, 'favorite-images.json'),
    JSON.stringify(['builtin:logo-aurora']),
    'utf8'
  );
  await fs.writeFile(
    path.join(userData, 'previous-overlay-session.json'),
    JSON.stringify({
      version: 1,
      overlays: [{
        id: 'previous-session-overlay',
        imageId: 'builtin:logo-aurora',
        bounds: { x: 1940, y: -140, width: 500, height: 300 },
        opacity: 0.6,
        rotation: 90,
        tintColor: '#2b644b',
        locked: true,
        clickThrough: false,
        freeStretch: true,
        visible: false,
        displayId: 2,
        displayLabel: 'Secondary',
        displayScaleFactor: 1.5,
        displayWorkArea: { x: 1920, y: -160, width: 1080, height: 1840 }
      }]
    }),
    'utf8'
  );
  const dialog = {
    showOpenDialog: async (_window, options) => ({
      canceled: false,
      filePaths: options.title && options.title.startsWith('Replace ')
        ? [inputImages[1]]
        : inputImages
    }),
    showErrorBox: (...args) => startupErrors.push(args)
  };
  const fakeElectron = {
    app: {
      setName() {},
      setAppUserModelId() {},
      getVersion: () => '1.0.0',
      requestSingleInstanceLock: () => true,
      whenReady: () => Promise.resolve(),
      getPath: () => userData,
      quit() {},
      on: (name, callback) => appEvents.set(name, callback)
    },
    BrowserWindow: MockBrowserWindow,
    dialog,
    globalShortcut: {
      register: (accelerator, callback) => {
        registeredShortcuts.push(accelerator);
        if (accelerator === conflictingShortcut) return false;
        activeShortcuts.set(accelerator, callback);
        return true;
      },
      unregisterAll: () => activeShortcuts.clear()
    },
    ipcMain: { handle: (name, handler) => ipcHandlers.set(name, handler) },
    Menu: { buildFromTemplate: (items) => items },
    nativeImage: {
      createFromDataURL: (value) => value,
      createFromPath: () => ({
        isEmpty: () => false,
        getSize: () => ({ width: 2, height: 1 }),
        toBitmap: () => Buffer.from([0, 0, 255, 0, 0, 255, 0, 255])
      }),
      createFromBuffer: () => ({
        isEmpty: () => false,
        getSize: () => ({ width: 2, height: 1 }),
        toBitmap: () => Buffer.from([0, 0, 255, 0, 0, 255, 0, 255])
      })
    },
    net: { fetch: async (url) => new Response(await fs.readFile(fileURLToPath(url))) },
    protocol: {
      registerSchemesAsPrivileged() {},
      handle: (scheme, handler) => protocolHandlers.set(scheme, handler)
    },
    screen,
    shell: { openPath: async () => '' },
    Tray: class {
      setToolTip() {}
      setContextMenu(menu) { trayMenu = menu; }
      on() {}
    }
  };
  const mockedProcess = { pid: process.pid, resourcesPath: userData };

  MockBrowserWindow.instances = [];
  MockBrowserWindow.splashInstances = [];
  const mainPath = path.join(__dirname, '..', 'main.js');
  const mainSource = await fs.readFile(mainPath, 'utf8');
  vm.runInNewContext(mainSource, {
    require: (id) => id === 'electron' ? fakeElectron : require(id),
    __dirname: path.dirname(mainPath),
    process: mockedProcess,
    console,
    Buffer,
    URL,
    Response,
    Headers,
    setTimeout,
    clearTimeout
  }, { filename: mainPath });

  const startupDeadline = Date.now() + 3000;
  while (MockBrowserWindow.instances.length === 0 && startupErrors.length === 0 && Date.now() < startupDeadline) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.equal(startupErrors.length, 0, startupErrors[0] && startupErrors[0][1]);
  assert.equal(MockBrowserWindow.splashInstances.length, 1, 'startup creates a dedicated splash window');
  assert.equal(MockBrowserWindow.splashInstances[0].options.webPreferences.contextIsolation, true);
  assert.equal(MockBrowserWindow.splashInstances[0].options.webPreferences.nodeIntegration, false);
  const mainWindow = MockBrowserWindow.instances[0];
  assert.ok(mainWindow, 'main library window should start');
  const splashWindow = MockBrowserWindow.splashInstances[0];
  splashWindow.webContents.events.get('did-finish-load')();
  assert.equal(splashWindow.isVisible(), true, 'the splash becomes visible after its renderer loads');
  const visibleProgress = splashWindow.webContents.sent[splashWindow.webContents.sent.length - 1][1];
  assert.ok(visibleProgress.progress >= 8 && visibleProgress.progress < 100);
  assert.equal(visibleProgress.version, '1.0.0');
  const startupComplete = await ipcHandlers.get('window:selector-ready')({ sender: mainWindow.webContents });
  assert.equal(startupComplete, true);
  assert.ok(mainWindow.isVisible(), 'the selector is shown when its initial library work completes');
  assert.equal(
    splashWindow.webContents.sent[splashWindow.webContents.sent.length - 1][1].progress,
    100,
    'startup completion reports real readiness'
  );
  assert.equal(mainWindow.webContents.windowOpenHandler({ url: 'https://example.com' }).action, 'deny');
  let blockedNavigation = false;
  mainWindow.webContents.events.get('will-navigate')({
    preventDefault: () => { blockedNavigation = true; }
  }, 'https://example.com');
  assert.equal(blockedNavigation, true, 'the selector blocks external navigation');
  const trayLabels = trayMenu.filter((entry) => entry.label).map((entry) => entry.label);
  assert.ok(trayLabels.includes('Show selector'));
  assert.ok(trayLabels.includes('Hide all overlays'));
  assert.ok(trayLabels.includes('Show all overlays'));
  assert.ok(trayLabels.includes('Reset overlay layout'));
  assert.ok(trayLabels.includes('Quit FloatView'));
  assert.ok(registeredShortcuts.includes('CommandOrControl+Shift+Space'));
  assert.ok(registeredShortcuts.includes('CommandOrControl+Shift+Alt+I'));
  assert.ok(activeShortcuts.has('CommandOrControl+Alt+Shift+F10'), 'the independent click-through recovery shortcut remains registered');
  assert.ok(registeredShortcuts.includes('CommandOrControl+Shift+Right'));
  const shortcutData = await ipcHandlers.get('settings:get-shortcuts')({ sender: mainWindow.webContents });
  assert.equal(shortcutData.settings.quickSwitchEnabled, true);
  assert.equal(shortcutData.settings.toggleSelector, 'CommandOrControl+Shift+Space');
  activeShortcuts.get('CommandOrControl+Shift+Space')();
  assert.equal(mainWindow.isVisible(), false, 'the selector shortcut hides the visible main window');
  activeShortcuts.get('CommandOrControl+Shift+Space')();
  assert.equal(mainWindow.isVisible(), true, 'the selector shortcut shows the hidden main window');
  const mainEvent = { sender: mainWindow.webContents };
  const previousSessionInfo = await ipcHandlers.get('window:get-previous-session')(mainEvent);
  assert.equal(previousSessionInfo.available, true);
  assert.equal(previousSessionInfo.count, 1);
  const builtInImages = await ipcHandlers.get('library:list-builtins')(mainEvent);
  assert.deepEqual(
    Array.from(builtInImages, (image) => image.category),
    ['Logos', 'Logos', 'Watermarks', 'Icons', 'Graphics']
  );
  assert.equal(builtInImages[0].favorite, true, 'saved favorites are loaded at startup');
  const assetCategories = await ipcHandlers.get('library:list-categories')(mainEvent);
  assert.deepEqual(Array.from(assetCategories.builtin), ['Logos', 'Watermarks', 'Icons', 'Graphics']);
  assert.deepEqual(Array.from(await ipcHandlers.get('window:list-displays')(mainEvent), (display) => display.label), [
    'Primary',
    'Secondary'
  ]);
  assert.equal(MockBrowserWindow.instances.length, 1, 'opening the selector does not create an image overlay');

  const result = await ipcHandlers.get('library:import')(mainEvent, 'Transparent logos');
  assert.equal(result.imported.length, 4);
  assert.equal(result.imported[0].category, 'Transparent logos');
  const imageId = result.imported[0].id;
  await ipcHandlers.get('library:set-favorite')(mainEvent, imageId, true);
  assert.deepEqual(
    JSON.parse(await fs.readFile(path.join(userData, 'favorite-images.json'), 'utf8')).sort(),
    ['builtin:logo-aurora', imageId].sort()
  );

  const response = await protocolHandlers.get('floatview')({ url: `floatview://image/${imageId}` });
  assert.equal(response.headers.get('access-control-allow-origin'), 'null', 'overlay image pixels can be read from canvas without exposing filesystem access');
  const copiedPng = Buffer.from(await response.arrayBuffer());
  assert.deepEqual(copiedPng, originalPng, 'image bytes including alpha must remain unchanged');
  const imageChunks = [];
  for (let offset = 8; offset < copiedPng.length;) {
    const length = copiedPng.readUInt32BE(offset);
    const type = copiedPng.toString('ascii', offset + 4, offset + 8);
    if (type === 'IDAT') imageChunks.push(copiedPng.subarray(offset + 8, offset + 8 + length));
    offset += length + 12;
  }
  const decodedPixels = zlib.inflateSync(Buffer.concat(imageChunks));
  assert.equal(decodedPixels[4], 0, 'transparent pixel alpha should remain zero');
  assert.equal(decodedPixels[8], 255, 'opaque pixel alpha should remain fully opaque');

  const builtInResponse = await protocolHandlers.get('floatview')({
    url: 'floatview://image/builtin%3Alogo-aurora'
  });
  assert.match(await builtInResponse.text(), /<svg/);

  await fs.cp(path.join(__dirname, '..', 'assets'), path.join(userData, 'assets'), { recursive: true });
  fakeElectron.app.isPackaged = true;
  const packagedBuiltInResponse = await protocolHandlers.get('floatview')({
    url: 'floatview://image/builtin%3Alogo-aurora'
  });
  assert.match(await packagedBuiltInResponse.text(), /<svg/, 'packaged built-ins resolve from resourcesPath');
  fakeElectron.app.isPackaged = false;

  const imageDetails = await ipcHandlers.get('library:get-image-details')(mainEvent, imageId);
  assert.equal(imageDetails.width, 2);
  assert.equal(imageDetails.height, 1);
  assert.equal(imageDetails.hasTransparency, true);
  const replacement = await ipcHandlers.get('library:replace-image')(mainEvent, imageId);
  assert.equal(replacement.canceled, false);
  assert.equal(replacement.image.id, imageId, 'replacement keeps the stable asset ID');
  assert.equal(replacement.image.filename, 'transparent-logo-2.png');
  const replacementResponse = await protocolHandlers.get('floatview')({ url: `floatview://image/${imageId}` });
  assert.deepEqual(Buffer.from(await replacementResponse.arrayBuffer()), await fs.readFile(inputImages[1]));

  await ipcHandlers.get('library:create-category')(mainEvent, 'Campaign');
  await assert.rejects(
    ipcHandlers.get('library:update-image')(mainEvent, 'builtin:logo-aurora', {
      name: 'Not allowed.svg',
      category: 'Campaign'
    }),
    /Only personal images/
  );
  await assert.rejects(
    ipcHandlers.get('library:delete-category')(mainEvent, 'Uncategorized'),
    /Choose an existing custom category/
  );
  await assert.rejects(
    ipcHandlers.get('library:update-image')(mainEvent, imageId, {
      name: 'invalid-name.jpg',
      category: 'Campaign'
    }),
    /keep its \.png extension/
  );
  await ipcHandlers.get('library:update-image')(mainEvent, imageId, {
    name: 'brand-logo.png',
    category: 'Campaign'
  });
  assert.equal((await ipcHandlers.get('library:list')(mainEvent)).find((image) => image.id === imageId).category, 'Campaign');
  await ipcHandlers.get('library:rename-category')(mainEvent, 'Campaign', 'Launch');
  assert.equal((await ipcHandlers.get('library:list')(mainEvent)).find((image) => image.id === imageId).category, 'Launch');
  await ipcHandlers.get('library:delete-category')(mainEvent, 'Launch');
  assert.equal((await ipcHandlers.get('library:list')(mainEvent)).find((image) => image.id === imageId).category, 'Uncategorized');

  const overlayId = await ipcHandlers.get('window:open-image')(mainEvent, imageId);
  const overlayWindow = MockBrowserWindow.instances[1];
  assert.equal(overlayWindow.options.transparent, true);
  assert.equal(overlayWindow.options.frame, false);
  assert.equal(overlayWindow.options.alwaysOnTop, true);
  assert.equal(overlayWindow.options.resizable, true);
  assert.equal(overlayWindow.options.webPreferences.contextIsolation, true);
  assert.equal(overlayWindow.options.webPreferences.nodeIntegration, false);
  const overlayEvent = { sender: overlayWindow.webContents };

  await ipcHandlers.get('overlay:set-setting')(overlayEvent, 'opacity', 0.5);
  await ipcHandlers.get('overlay:set-setting')(overlayEvent, 'rotation', 90);
  await ipcHandlers.get('overlay:set-setting')(overlayEvent, 'tintColor', '#2b644b');
  assert.equal((await ipcHandlers.get('overlay:get-image')(overlayEvent)).tintColor, '#2B644B');
  await assert.rejects(
    Promise.resolve().then(() => ipcHandlers.get('overlay:set-setting')(overlayEvent, 'tintColor', 'not-a-color')),
    /valid six-digit HEX color/
  );
  await ipcHandlers.get('overlay:set-setting')(overlayEvent, 'locked', true);
  await ipcHandlers.get('overlay:set-setting')(overlayEvent, 'freeStretch', true);
  await ipcHandlers.get('overlay:set-setting')(overlayEvent, 'clickThrough', true);
  assert.equal(overlayWindow.ignoreMouseEvents[0], true);
  assert.equal(overlayWindow.ignoreMouseEvents[1].forward, true);
  assert.equal((await ipcHandlers.get('overlay:get-image')(overlayEvent)).opacity, 0.5);
  assert.equal((await ipcHandlers.get('overlay:get-image')(overlayEvent)).clickThrough, true);
  await ipcHandlers.get('window:set-overlay-click-through')(mainEvent, overlayId, false);
  assert.equal(overlayWindow.ignoreMouseEvents[0], false, 'the selector can recover a click-through overlay');
  assert.equal((await ipcHandlers.get('overlay:get-image')(overlayEvent)).opacity, 0.5);
  await ipcHandlers.get('window:set-overlay-click-through')(mainEvent, overlayId, true);
  assert.equal(overlayWindow.ignoreMouseEvents[0], true);
  const overlayList = await ipcHandlers.get('window:list-overlays')(mainEvent);
  assert.equal(overlayList.find((overlay) => overlay.id === overlayId).clickThrough, true);

  const startingBounds = await ipcHandlers.get('overlay:get-bounds')(overlayEvent);
  assert.deepEqual(toPlainObject(startingBounds), { x: 0, y: 0, width: 640, height: 480 });
  let overlayLayout = await ipcHandlers.get('overlay:set-controls-visible')(overlayEvent, true, {
    width: 280,
    height: 300
  });
  assert.equal(overlayLayout.placement, 'right');
  assert.deepEqual(toPlainObject(overlayLayout.panel), { x: 652, y: 90, width: 280, height: 300 });
  assert.deepEqual(overlayWindow.getBounds(), { x: 0, y: 0, width: 932, height: 480 });
  assert.equal(overlayWindow.resizable, false, 'the expanded control window cannot be resized independently');

  await ipcHandlers.get('overlay:set-bounds')(overlayEvent, {
    x: 1280,
    y: 200,
    width: 600,
    height: 400
  });
  overlayLayout = overlayWindow.webContents.sent.filter(([channel]) => channel === 'overlay:layout-changed').at(-1)[1];
  assert.equal(overlayLayout.placement, 'left', 'the panel moves left when there is no room on the right');
  assert.deepEqual(toPlainObject(overlayLayout.image), { x: 292, y: 0, width: 600, height: 400 });
  assert.deepEqual(toPlainObject(overlayLayout.panel), { x: 0, y: 50, width: 280, height: 300 });
  assert.deepEqual(toPlainObject(await ipcHandlers.get('overlay:get-bounds')(overlayEvent)), {
    x: 1280,
    y: 200,
    width: 600,
    height: 400
  }, 'overlay bounds refer to the image frame, not the expanded BrowserWindow');

  await ipcHandlers.get('overlay:set-bounds')(overlayEvent, {
    x: 100,
    y: 0,
    width: 1700,
    height: 500
  });
  overlayLayout = overlayWindow.webContents.sent.filter(([channel]) => channel === 'overlay:layout-changed').at(-1)[1];
  assert.equal(overlayLayout.placement, 'below', 'the panel moves below when neither side has room');
  assert.deepEqual(toPlainObject(overlayLayout.panel), { x: 710, y: 512, width: 280, height: 300 });
  await ipcHandlers.get('overlay:set-bounds')(overlayEvent, {
    x: 100,
    y: 400,
    width: 1700,
    height: 300
  });
  overlayLayout = overlayWindow.webContents.sent.filter(([channel]) => channel === 'overlay:layout-changed').at(-1)[1];
  assert.equal(overlayLayout.placement, 'above', 'the panel moves above when there is no room below');
  assert.deepEqual(toPlainObject(overlayLayout.panel), { x: 710, y: 0, width: 280, height: 300 });
  assert.deepEqual(toPlainObject(overlayLayout.image), { x: 0, y: 312, width: 1700, height: 300 });
  await new Promise((resolve) => setTimeout(resolve, 300));
  const expandedWindowSession = JSON.parse(await fs.readFile(path.join(userData, 'overlay-session.json'), 'utf8'));
  assert.deepEqual(expandedWindowSession.overlays[0].bounds, {
    x: 100,
    y: 400,
    width: 1700,
    height: 300
  }, 'session persistence stores the image frame rather than the expanded control window');
  await assert.rejects(
    async () => ipcHandlers.get('overlay:set-controls-visible')(overlayEvent, true, { width: 10, height: 300 }),
    /outside the supported range/
  );
  overlayLayout = await ipcHandlers.get('overlay:set-controls-visible')(overlayEvent, false);
  assert.equal(overlayLayout.controlsVisible, false);
  assert.deepEqual(overlayWindow.getBounds(), { x: 100, y: 400, width: 1700, height: 300 });
  assert.equal(overlayWindow.resizable, true, 'the window is resizable again when controls are hidden');

  const customBounds = await ipcHandlers.get('overlay:set-bounds')(overlayEvent, {
    x: 55,
    y: 75,
    width: 800,
    height: 600
  });
  assert.deepEqual(toPlainObject(customBounds), { x: 55, y: 75, width: 800, height: 600 });
  await assert.rejects(
    async () => ipcHandlers.get('overlay:set-bounds')(overlayEvent, { x: 0, y: 0, width: 10, height: 10 }),
    /outside the supported range/
  );

  const secondOverlayId = await ipcHandlers.get('window:open-image')(mainEvent, 'builtin:logo-aurora', 2);
  const secondOverlayWindow = MockBrowserWindow.instances[2];
  const secondOverlayEvent = { sender: secondOverlayWindow.webContents };
  assert.notEqual(secondOverlayId, overlayId);
  assert.deepEqual(secondOverlayWindow.getBounds(), { x: 2140, y: 520, width: 640, height: 480 });
  let secondaryLayout = await ipcHandlers.get('overlay:set-controls-visible')(secondOverlayEvent, true, {
    width: 280,
    height: 300
  });
  assert.equal(secondaryLayout.placement, 'above');
  assert.deepEqual(toPlainObject(secondaryLayout.panel), { x: 180, y: 0, width: 280, height: 300 });
  assert.deepEqual(toPlainObject(secondaryLayout.image), { x: 0, y: 312, width: 640, height: 480 });
  secondaryLayout = await ipcHandlers.get('overlay:set-controls-visible')(secondOverlayEvent, false);
  assert.equal(secondaryLayout.controlsVisible, false);
  assert.deepEqual(secondOverlayWindow.getBounds(), { x: 2140, y: 520, width: 640, height: 480 });
  assert.equal((await ipcHandlers.get('overlay:get-image')(secondOverlayEvent)).image.id, 'builtin:logo-aurora');
  assert.equal((await ipcHandlers.get('overlay:get-image')(overlayEvent)).opacity, 0.5);
  assert.equal((await ipcHandlers.get('overlay:get-image')(secondOverlayEvent)).opacity, 1);
  activeShortcuts.get('CommandOrControl+Shift+Alt+I')();
  assert.equal(secondOverlayWindow.ignoreMouseEvents[0], true, 'the click-through shortcut targets the active overlay');
  activeShortcuts.get('CommandOrControl+Shift+Alt+I')();
  assert.equal(secondOverlayWindow.ignoreMouseEvents[0], false);

  await activeShortcuts.get('CommandOrControl+Shift+Right')();
  assert.equal(MockBrowserWindow.instances.length, 3, 'quick switching reuses the active overlay window');
  assert.equal((await ipcHandlers.get('overlay:get-image')(secondOverlayEvent)).image.id, builtInImages[1].id);
  await activeShortcuts.get('CommandOrControl+Shift+Left')();
  assert.equal((await ipcHandlers.get('overlay:get-image')(secondOverlayEvent)).image.id, 'builtin:logo-aurora');
  assert.equal((await ipcHandlers.get('window:list-overlays')(mainEvent)).length, 2);

  await ipcHandlers.get('window:replace-image')(mainEvent, overlayId, 'builtin:logo-aurora');
  assert.equal(overlayWindow.title, 'Aurora');
  assert.equal((await ipcHandlers.get('overlay:get-image')(overlayEvent)).image.source, 'builtin');
  await ipcHandlers.get('overlay:reset')(overlayEvent);
  assert.deepEqual(overlayWindow.bounds, { x: 55, y: 75, width: 640, height: 480 });
  assert.equal(overlayWindow.ignoreMouseEvents[0], false);
  assert.equal((await ipcHandlers.get('overlay:get-image')(overlayEvent)).opacity, 1);
  assert.equal((await ipcHandlers.get('overlay:get-image')(overlayEvent)).rotation, 0);
  assert.equal((await ipcHandlers.get('overlay:get-image')(overlayEvent)).freeStretch, false);
  assert.equal((await ipcHandlers.get('window:list-overlays')(mainEvent)).length, 2);
  assert.throws(
    () => ipcHandlers.get('library:list')(overlayEvent),
    /only available to the FloatView library window/
  );

  const savedLibrary = JSON.parse(await fs.readFile(path.join(userData, 'library.json'), 'utf8'));
  const savedRecents = JSON.parse(await fs.readFile(path.join(userData, 'recent-images.json'), 'utf8'));
  assert.equal(savedLibrary[0].filename, 'brand-logo.png');
  assert.equal(savedLibrary[0].category, 'Uncategorized');
  assert.deepEqual(savedRecents, ['builtin:logo-aurora', builtInImages[1].id, imageId]);

  conflictingShortcut = 'CommandOrControl+Alt+Space';
  await assert.rejects(
    ipcHandlers.get('settings:update-shortcuts')(mainEvent, {
      ...shortcutData.settings,
      toggleSelector: conflictingShortcut
    }),
    /unavailable/
  );
  assert.ok(activeShortcuts.has('CommandOrControl+Shift+Space'), 'failed updates restore the previous registrations');
  conflictingShortcut = undefined;
  const updatedSettings = {
    ...shortcutData.settings,
    toggleSelector: 'CommandOrControl+Alt+Space'
  };
  await ipcHandlers.get('settings:update-shortcuts')(mainEvent, updatedSettings);
  assert.ok(activeShortcuts.has('CommandOrControl+Alt+Space'));
  assert.deepEqual(
    JSON.parse(await fs.readFile(path.join(userData, 'settings.json'), 'utf8')).shortcuts,
    updatedSettings
  );

  await ipcHandlers.get('window:close-managed-overlay')(mainEvent, overlayId);
  await ipcHandlers.get('window:close-managed-overlay')(mainEvent, secondOverlayId);
  assert.equal((await ipcHandlers.get('window:list-overlays')(mainEvent)).length, 0);

  const transparentOverlayIds = [];
  for (const image of result.imported) {
    transparentOverlayIds.push(await ipcHandlers.get('window:open-image')(mainEvent, image.id));
  }
  assert.equal(transparentOverlayIds.length, 4);
  assert.equal(new Set(transparentOverlayIds).size, 4, 'each placed image receives a stable unique overlay ID');
  const fourOverlays = await ipcHandlers.get('window:list-overlays')(mainEvent);
  assert.equal(fourOverlays.length, 4, 'four transparent PNG overlays can remain open together');
  assert.ok(fourOverlays.every((overlay) => overlay.visible));
  const fourOverlayWindows = MockBrowserWindow.instances.slice(-4);
  assert.ok(fourOverlayWindows.every((window) => window.options.transparent));
  assert.ok(fourOverlayWindows.every((window) => window.options.alwaysOnTop));
  trayMenu.find((entry) => entry.label === 'Hide all overlays').click();
  assert.ok(fourOverlayWindows.every((window) => !window.isVisible()), 'the tray can hide every overlay');
  trayMenu.find((entry) => entry.label === 'Show all overlays').click();
  assert.ok(fourOverlayWindows.every((window) => window.isVisible()), 'the tray can restore every overlay');

  const firstManagedEvent = { sender: fourOverlayWindows[0].webContents };
  const secondManagedEvent = { sender: fourOverlayWindows[1].webContents };
  await ipcHandlers.get('overlay:set-setting')(firstManagedEvent, 'opacity', 0.4);
  await ipcHandlers.get('overlay:set-setting')(secondManagedEvent, 'opacity', 0.8);
  assert.equal((await ipcHandlers.get('overlay:get-image')(firstManagedEvent)).opacity, 0.4);
  assert.equal((await ipcHandlers.get('overlay:get-image')(secondManagedEvent)).opacity, 0.8);
  assert.equal((await ipcHandlers.get('overlay:get-image')({ sender: fourOverlayWindows[2].webContents })).opacity, 1);

  await ipcHandlers.get('window:set-overlay-visible')(mainEvent, transparentOverlayIds[0], false);
  let managedOverlays = await ipcHandlers.get('window:list-overlays')(mainEvent);
  assert.equal(managedOverlays.find((overlay) => overlay.id === transparentOverlayIds[0]).visible, false);
  assert.ok(managedOverlays.filter((overlay) => overlay.id !== transparentOverlayIds[0]).every((overlay) => overlay.visible));
  assert.equal(fourOverlayWindows[0].isVisible(), false);
  assert.equal(fourOverlayWindows[1].isVisible(), true);

  await ipcHandlers.get('window:set-all-overlays-visible')(mainEvent, false);
  assert.ok((await ipcHandlers.get('window:list-overlays')(mainEvent)).every((overlay) => !overlay.visible));
  await ipcHandlers.get('window:set-all-overlays-visible')(mainEvent, true);
  assert.ok((await ipcHandlers.get('window:list-overlays')(mainEvent)).every((overlay) => overlay.visible));

  await ipcHandlers.get('window:close-managed-overlay')(mainEvent, transparentOverlayIds[0]);
  managedOverlays = await ipcHandlers.get('window:list-overlays')(mainEvent);
  assert.equal(managedOverlays.length, 3);
  assert.ok(!managedOverlays.some((overlay) => overlay.id === transparentOverlayIds[0]));
  assert.equal(fourOverlayWindows[0].destroyed, true);
  assert.ok(fourOverlayWindows.slice(1).every((window) => !window.destroyed));

  await ipcHandlers.get('window:close-all-overlays')(mainEvent);
  assert.equal((await ipcHandlers.get('window:list-overlays')(mainEvent)).length, 0);
  assert.ok(fourOverlayWindows.every((window) => window.destroyed));
  const deletedImageId = result.imported[3].id;
  const deletedImagePath = path.join(userData, 'images', `${deletedImageId}.png`);
  const imageOverlayId = await ipcHandlers.get('window:open-image')(mainEvent, deletedImageId);
  const deletedImageWindow = MockBrowserWindow.instances[MockBrowserWindow.instances.length - 1];
  const deletionResult = await ipcHandlers.get('library:delete-image')(mainEvent, deletedImageId);
  assert.equal(deletionResult.deleted, true);
  assert.equal(deletionResult.closedOverlays, 1);
  assert.equal(deletedImageWindow.destroyed, true, 'deleting an image closes its dependent overlay');
  assert.ok(!(await ipcHandlers.get('window:list-overlays')(mainEvent)).some((overlay) => overlay.id === imageOverlayId));
  await assert.rejects(fs.access(deletedImagePath), { code: 'ENOENT' });

  const restored = await ipcHandlers.get('window:restore-previous-session')(mainEvent);
  assert.equal(restored.restored, 1);
  assert.equal(restored.overlays[0].id, 'previous-session-overlay');
  assert.equal(restored.overlays[0].visible, false);
  const restoredWindow = MockBrowserWindow.instances[MockBrowserWindow.instances.length - 1];
  assert.deepEqual(restoredWindow.getBounds(), { x: 1940, y: -140, width: 500, height: 300 });
  assert.equal(restoredWindow.ignoreMouseEvents[0], false);
  assert.equal(restoredWindow.ignoreMouseEvents[1].forward, true);
  const restoredEvent = { sender: restoredWindow.webContents };
  const restoredSettings = await ipcHandlers.get('overlay:get-image')(restoredEvent);
  assert.equal(restoredSettings.image.id, 'builtin:logo-aurora');
  assert.equal(restoredSettings.rotation, 90);
  assert.equal(restoredSettings.tintColor, '#2B644B', 'validated overlay tint settings survive workspace restoration');
  assert.equal(restoredSettings.locked, true);
  assert.equal(restoredSettings.freeStretch, true);

  displays.splice(1, 1);
  displayEvents.get('display-removed')();
  await new Promise((resolve) => setTimeout(resolve, 150));
  assert.deepEqual(
    restoredWindow.getBounds(),
    { x: 1420, y: 0, width: 500, height: 300 },
    'an overlay on a disconnected display is recovered inside the remaining work area'
  );
  await ipcHandlers.get('window:reset-overlay-layout')(mainEvent);
  assert.deepEqual(restoredWindow.getBounds(), { x: 0, y: 0, width: 640, height: 480 });
  const editedOverlayId = await ipcHandlers.get('window:open-image')(mainEvent, imageId);
  const editedOverlayWindow = MockBrowserWindow.instances[MockBrowserWindow.instances.length - 1];
  const editedOverlayEvent = { sender: editedOverlayWindow.webContents };
  const originalImageBytes = await fs.readFile(inputImages[1]);
  const encodedEdit = `data:image/png;base64,${createAlphaPng(20, 90, 45).toString('base64')}`;
  await assert.rejects(
    Promise.resolve().then(() => ipcHandlers.get('overlay:save-edited-image')(mainEvent, encodedEdit, 'edited.png', true)),
    /only available to a FloatView overlay/
  );
  const copyResult = await ipcHandlers.get('overlay:save-edited-image')(
    editedOverlayEvent,
    encodedEdit,
    'edited-copy.png',
    false
  );
  assert.equal(copyResult.applied, false);
  assert.equal(copyResult.image.filename, 'edited-copy.png');
  assert.equal((await ipcHandlers.get('overlay:get-image')(editedOverlayEvent)).image.id, imageId);
  const originalAssetResponse = await protocolHandlers.get('floatview')({ url: `floatview://image/${imageId}` });
  assert.deepEqual(Buffer.from(await originalAssetResponse.arrayBuffer()), originalImageBytes, 'saving an edit copy leaves the original asset unchanged');
  const appliedResult = await ipcHandlers.get('overlay:save-edited-image')(
    editedOverlayEvent,
    encodedEdit,
    'edited-applied.png',
    true
  );
  assert.equal(appliedResult.applied, true);
  assert.equal((await ipcHandlers.get('overlay:get-image')(editedOverlayEvent)).image.id, appliedResult.image.id);
  assert.equal(
    (await ipcHandlers.get('library:list')(mainEvent)).some((image) => image.id === appliedResult.image.id),
    true,
    'applied edits are saved as a new personal asset'
  );
  const originalAfterApply = await protocolHandlers.get('floatview')({ url: `floatview://image/${imageId}` });
  assert.deepEqual(Buffer.from(await originalAfterApply.arrayBuffer()), originalImageBytes, 'applying an edit does not overwrite the source asset');
  await ipcHandlers.get('window:close-managed-overlay')(mainEvent, editedOverlayId);
  const persistedSession = JSON.parse(await fs.readFile(path.join(userData, 'overlay-session.json'), 'utf8'));
  assert.equal(persistedSession.version, 1);
  assert.equal(persistedSession.overlays[0].id, 'previous-session-overlay');
  assert.deepEqual(persistedSession.overlays[0].bounds, { x: 0, y: 0, width: 640, height: 480 });
  assert.equal(persistedSession.overlays[0].displayId, 1);
  assert.equal(persistedSession.overlays[0].displayScaleFactor, 1);

  let quitPrevented = false;
  appEvents.get('before-quit')({ preventDefault: () => { quitPrevented = true; } });
  assert.equal(quitPrevented, true, 'overlay persistence completes before the app quits');
  const saveDeadline = Date.now() + 2000;
  let previousSession;
  while (Date.now() < saveDeadline) {
    try {
      previousSession = JSON.parse(await fs.readFile(path.join(userData, 'previous-overlay-session.json'), 'utf8'));
      if (previousSession.overlays[0].bounds.x === 0) break;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.equal(previousSession.overlays.length, 1);
  assert.equal(previousSession.overlays[0].bounds.x, 0);

  const restartedHandlers = new Map();
  const restartedAppEvents = new Map();
  const restartedErrors = [];
  MockBrowserWindow.instances = [];
  MockBrowserWindow.splashInstances = [];
  const restartedElectron = {
    ...fakeElectron,
    app: {
      setName() {},
      setAppUserModelId() {},
      getVersion: () => '1.0.0',
      requestSingleInstanceLock: () => true,
      whenReady: () => Promise.resolve(),
      getPath: () => userData,
      quit() {},
      on: (name, callback) => restartedAppEvents.set(name, callback)
    },
    ipcMain: { handle: (name, handler) => restartedHandlers.set(name, handler) }
  };
  vm.runInNewContext(mainSource, {
    require: (id) => id === 'electron' ? restartedElectron : require(id),
    __dirname: path.dirname(mainPath),
    process,
    console: {
      ...console,
      error: (...args) => {
        restartedErrors.push(args);
        console.error(...args);
      }
    },
    Buffer,
    URL,
    Response,
    Headers,
    setTimeout,
    clearTimeout
  }, { filename: `${mainPath} (restart)` });
  const restartDeadline = Date.now() + 3000;
  while (MockBrowserWindow.instances.length < 2 && restartedErrors.length === 0 && Date.now() < restartDeadline) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.equal(restartedErrors.length, 0, restartedErrors[0] && restartedErrors[0][1]);
  const restartedOverlayWindow = MockBrowserWindow.instances[0];
  const restartedMainWindow = MockBrowserWindow.instances[1];
  const restartedMainEvent = { sender: restartedMainWindow.webContents };
  const restartedCategories = await restartedHandlers.get('library:list-categories')(restartedMainEvent);
  assert.ok(Array.from(restartedCategories.personal).includes('Transparent logos'), 'custom categories persist across application restart');
  assert.ok(!Array.from(restartedCategories.personal).includes('Launch'), 'deleted categories stay deleted after restart');
  const restartedOverlay = (await restartedHandlers.get('window:list-overlays')(restartedMainEvent))[0];
  assert.equal(restartedOverlay.id, 'previous-session-overlay');
  assert.equal(restartedOverlay.visible, false);
  const restartedOverlayState = await restartedHandlers.get('overlay:get-image')({
    sender: restartedOverlayWindow.webContents
  });
  assert.equal(restartedOverlayState.image.id, 'builtin:logo-aurora');
  assert.equal(restartedOverlayState.opacity, 0.6);
  assert.equal(restartedOverlayState.rotation, 90);
  assert.equal(restartedOverlayState.locked, true);
  assert.equal(restartedOverlayState.freeStretch, true);
});
