const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

class MockElement {
  constructor(selector) {
    this.selector = selector;
    this.listeners = new Map();
    this.attributes = new Map();
    this.dataset = {};
    if (selector.startsWith('#resize-')) this.dataset.corner = selector.slice('#resize-'.length);
    this.style = {};
    this.children = [];
    this.hidden = selector === '.overlay-controls' || selector === '#image' || selector.startsWith('#resize-');
    this.value = selector === '#opacity' ? '1' : '';
    this.textContent = '';
    this.naturalWidth = selector === '#image' ? 200 : 0;
    this.naturalHeight = selector === '#image' ? 100 : 0;
    this.clientWidth = selector === '#image-stage' ? 640 : 0;
    this.clientHeight = selector === '#image-stage' ? 480 : 0;
    this.pointerCapture = new Set();
    this.parentElement = undefined;
    this.classList = {
      add: (name) => this.attributes.set(`class:${name}`, true),
      remove: (name) => this.attributes.delete(`class:${name}`),
      toggle: (name, enabled) => this.attributes.set(`class:${name}`, enabled)
    };
  }

  addEventListener(name, callback, options = {}) {
    const listeners = this.listeners.get(name) || [];
    listeners.push({ callback, once: Boolean(options.once) });
    this.listeners.set(name, listeners);
  }

  async dispatch(name, event = {}) {
    const listeners = this.listeners.get(name) || [];
    for (const listener of [...listeners]) {
      await listener.callback({
        button: 0,
        pointerId: 1,
        screenX: 0,
        screenY: 0,
        key: '',
        currentTarget: this,
        target: this,
        preventDefault() {},
        stopPropagation() {},
        ...event
      });
      if (listener.once) {
        this.listeners.set(name, (this.listeners.get(name) || []).filter((entry) => entry !== listener));
      }
    }
  }

  setAttribute(name, value) { this.attributes.set(name, value); }
  replaceChildren(...children) { this.children = children; }
  setPointerCapture(pointerId) { this.pointerCapture.add(pointerId); }
  hasPointerCapture(pointerId) { return this.pointerCapture.has(pointerId); }
  releasePointerCapture(pointerId) { this.pointerCapture.delete(pointerId); }
  contains(element) {
    for (let current = element; current; current = current.parentElement) {
      if (current === this) return true;
    }
    return false;
  }
  blur() {}
  getBoundingClientRect() { return { left: 0, top: 0, width: 280, height: 300 }; }
  getContext() {
    if (!this.context) {
      this.context = {
        clearRect() {},
        drawImage() {},
        putImageData: (pixels) => { this.lastPixels = pixels; },
        getImageData: (_x, _y, width, height) => {
          const data = new Uint8ClampedArray(width * height * 4);
          for (let index = 0; index < data.length; index += 4) {
            data.set([200, 100, 50, 255], index);
          }
          data.set([200, 100, 50, 0], 0);
          return { width, height, data };
        }
      };
    }
    return this.context;
  }
  toDataURL() { return 'data:image/png;base64,AA=='; }
}

test('floating controls preserve proportions and keep overlay interactions independent', async () => {
  const rendererPath = path.join(__dirname, '..', 'renderer', 'floating.js');
  const overlayMarkup = await fs.readFile(path.join(__dirname, '..', 'renderer', 'floating.html'), 'utf8');
  const overlayStyles = await fs.readFile(path.join(__dirname, '..', 'renderer', 'floating.css'), 'utf8');
  const rendererSource = await fs.readFile(rendererPath, 'utf8');
  const editorCoreSource = await fs.readFile(path.join(__dirname, '..', 'renderer', 'color-editor-core.js'), 'utf8');
  assert.match(overlayMarkup, /<main class="overlay" data-controls-visible="false">/);
  assert.match(overlayMarkup, /<section class="overlay-controls"[^>]*\shidden>/);
  assert.equal((overlayMarkup.match(/class="resize-handle[^"]*"[^>]*\shidden>/g) || []).length, 4);
  assert.match(overlayStyles, /\.overlay:not\(\[data-controls-visible="true"\]\)[\s\S]*\.overlay-controls,[\s\S]*display: none !important;/);
  assert.match(overlayStyles, /pointer-events: none !important;/);
  assert.match(overlayStyles, /\.image-stage::after/);
  assert.match(overlayMarkup, /id="color-editor"[^>]*hidden/);
  assert.match(overlayMarkup, /id="color-editor-toggle"[^>]*hidden/);
  assert.match(overlayMarkup, /data-tool="replace"/);
  assert.match(overlayMarkup, /data-tool="fill"/);
  const elements = new Map();
  const documentListeners = new Map();
  const windowListeners = new Map();
  const document = {
    title: '',
    activeElement: null,
    querySelector(selector) {
      if (!elements.has(selector)) elements.set(selector, new MockElement(selector));
      return elements.get(selector);
    },
    querySelectorAll(selector) {
      if (selector === '.editor-tool') {
        return ['tint', 'replace', 'fill', 'brush', 'eraser', 'eyedropper'].map((tool) => {
          const element = this.querySelector(`[data-tool="${tool}"]`);
          element.dataset.tool = tool;
          return element;
        });
      }
      return [];
    },
    createElement(tagName) { return new MockElement(tagName); },
    addEventListener(name, callback) {
      const listeners = documentListeners.get(name) || [];
      listeners.push(callback);
      documentListeners.set(name, listeners);
    },
    async dispatch(name, event) {
      for (const listener of documentListeners.get(name) || []) {
        await listener({ target: null, ...event });
      }
    }
  };
  const state = {
    image: {
      filename: 'Transparent logo',
      src: 'floatview://image/logo'
    },
    opacity: 1,
    rotation: 0,
    locked: false,
    clickThrough: false,
    freeStretch: false
  };
  let bounds = { x: 0, y: 0, width: 640, height: 480 };
  let clickThroughChanged;
  let overlayLayoutChanged;
  let fakeControlsVisible = false;
  const editorSaveCalls = [];
  let resizeObserver;
  const overlayRoot = document.querySelector('.overlay');
  const imageStage = document.querySelector('#image-stage');
  const controlsElement = document.querySelector('.overlay-controls');
  const hideControlsButton = document.querySelector('#hide-controls-button');
  hideControlsButton.parentElement = controlsElement;
  const makeOverlayLayout = () => ({
    controlsVisible: fakeControlsVisible,
    placement: fakeControlsVisible ? 'right' : null,
    image: { x: 0, y: 0, width: bounds.width, height: bounds.height },
    panel: fakeControlsVisible
      ? { x: bounds.width + 12, y: 0, width: 280, height: 300 }
      : null
  });
  const floatView = {
    getOverlayImage: async () => ({ ...state, image: { ...state.image } }),
    setOverlaySetting: async (setting, value) => {
      state[setting] = value;
      if (setting === 'clickThrough') clickThroughChanged(value);
      return { setting, value };
    },
    saveEditedOverlayImage: async (_dataUrl, filename, applyToOverlay) => {
      editorSaveCalls.push({ filename, applyToOverlay });
      return {
        image: {
          filename,
          src: applyToOverlay ? 'floatview://image/edited-applied' : 'floatview://image/edited-copy'
        },
        applied: applyToOverlay
      };
    },
    onClickThroughChanged: (callback) => { clickThroughChanged = callback; },
    onOverlayLayoutChanged: (callback) => { overlayLayoutChanged = callback; },
    setOverlayControlsVisible: async (visible) => {
      fakeControlsVisible = visible;
      return makeOverlayLayout();
    },
    getOverlayBounds: async () => ({ ...bounds }),
    setOverlayBounds: async (nextBounds) => {
      bounds = { ...nextBounds };
      imageStage.clientWidth = bounds.width;
      imageStage.clientHeight = bounds.height;
      resizeObserver.callback();
      overlayLayoutChanged(makeOverlayLayout());
      return { ...bounds };
    },
    resetOverlaySize: async () => {
      bounds = { ...bounds, width: 640, height: 480 };
      imageStage.clientWidth = bounds.width;
      imageStage.clientHeight = bounds.height;
      resizeObserver.callback();
      overlayLayoutChanged(makeOverlayLayout());
    },
    resetOverlay: async () => {
      state.opacity = 1;
      state.rotation = 0;
      state.freeStretch = false;
      state.clickThrough = false;
      clickThroughChanged(false);
      bounds = { ...bounds, width: 640, height: 480 };
      imageStage.clientWidth = bounds.width;
      imageStage.clientHeight = bounds.height;
      resizeObserver.callback();
      overlayLayoutChanged(makeOverlayLayout());
    },
    closeOverlay: async () => {}
  };
  const mockWindow = {
    floatView,
    addEventListener(name, callback) {
      const listeners = windowListeners.get(name) || [];
      listeners.push(callback);
      windowListeners.set(name, listeners);
    }
  };

  vm.runInNewContext(editorCoreSource, { window: mockWindow }, { filename: 'color-editor-core.js' });
  vm.runInNewContext(rendererSource, {
    document,
    window: mockWindow,
    console,
    ImageData: class {
      constructor(data, width, height) {
        this.data = data;
        this.width = width;
        this.height = height;
      }
    },
    ResizeObserver: class {
      constructor(callback) {
        this.callback = callback;
        resizeObserver = this;
      }
      observe() {}
    }
  }, { filename: rendererPath });

  await new Promise((resolve) => setImmediate(resolve));
  const image = document.querySelector('#image');
  await image.dispatch('load');

  const resizeHandles = [
    document.querySelector('#resize-top-left'),
    document.querySelector('#resize-top-right'),
    document.querySelector('#resize-bottom-left'),
    document.querySelector('#resize-bottom-right')
  ];
  assert.equal(controlsElement.hidden, true, 'new overlays start with editing controls hidden');
  assert.ok(resizeHandles.every((handle) => handle.hidden), 'new overlays start without visible resize handles');

  await image.dispatch('pointerdown', { pointerId: 20, screenX: 20, screenY: 30 });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(controlsElement.hidden, false, 'clicking the image shows controls');
  assert.equal(overlayRoot.attributes.get('data-controls-visible'), 'true');
  assert.equal(controlsElement.style.left, `${bounds.width + 12}px`, 'the panel is laid out outside the image frame');
  assert.equal(controlsElement.style.top, '0px');
  assert.ok(resizeHandles.every((handle) => !handle.hidden), 'resize handles appear with the controls');
  await image.dispatch('pointerup', { pointerId: 20 });

  const unchangedSettings = { ...state };
  const unchangedBounds = { ...bounds };
  await hideControlsButton.dispatch('click');
  assert.equal(controlsElement.hidden, true, 'Hide Controls removes the control panel');
  assert.equal(overlayRoot.attributes.get('data-controls-visible'), 'false');
  assert.ok(resizeHandles.every((handle) => handle.hidden), 'Hide Controls removes every resize handle');
  assert.deepEqual(state, unchangedSettings, 'hiding controls preserves overlay settings');
  assert.deepEqual(bounds, unchangedBounds, 'hiding controls preserves overlay bounds');

  await image.dispatch('pointerdown', { pointerId: 21, screenX: 20, screenY: 30 });
  await image.dispatch('pointerup', { pointerId: 21 });
  assert.equal(controlsElement.hidden, false, 'clicking the image again restores controls');
  await document.dispatch('pointerdown', { target: imageStage });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(controlsElement.hidden, true, 'clicking outside the image hides controls');

  await image.dispatch('pointerdown', { pointerId: 22, screenX: 20, screenY: 30 });
  await image.dispatch('pointerup', { pointerId: 22 });
  for (const listener of windowListeners.get('blur') || []) listener();
  assert.equal(controlsElement.hidden, true, 'losing window focus hides controls');

  state.clickThrough = true;
  clickThroughChanged(true);
  assert.equal(controlsElement.hidden, true, 'click-through hides controls that can no longer receive input');
  state.clickThrough = false;
  clickThroughChanged(false);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(controlsElement.hidden, false, 'the recovery shortcut restores controls when click-through is disabled');

  const opacity = document.querySelector('#opacity');
  opacity.value = '0.5';
  await opacity.dispatch('input');
  assert.equal(state.opacity, 0.5);
  assert.equal(image.style.opacity, '0.5');
  assert.equal(document.querySelector('#opacity-value').value, '50%');

  const tintPicker = document.querySelector('#tint-picker');
  const tintLayer = document.querySelector('#tint-layer');
  tintPicker.value = '#2B644B';
  await tintPicker.dispatch('input');
  assert.equal(state.tintColor, '#2B644B');
  assert.equal(image.style.opacity, '0', 'tint rendering avoids compositing the original image twice');
  assert.equal(tintLayer.hidden, false);
  assert.equal(tintLayer.style.maskImage, `url("${image.src}")`, 'tint uses the original image alpha as its mask');
  assert.equal(tintLayer.style.opacity, '0.5', 'tint opacity follows the saved overlay opacity');
  await document.querySelector('#restore-colors-button').dispatch('click');
  assert.equal(state.tintColor, null);
  assert.equal(image.style.opacity, '0.5', 'restoring original colors restores the original image');
  assert.equal(tintLayer.hidden, true);

  await document.querySelector('#click-through-button').dispatch('click');
  assert.equal(state.clickThrough, true);
  assert.equal(image.style.opacity, '0.5', 'click-through does not reset or replace image opacity');
  state.clickThrough = false;
  clickThroughChanged(false);
  assert.equal(state.clickThrough, false, 'the recovery shortcut can restore mouse interaction');

  await document.querySelector('#rotate-button').dispatch('click');
  assert.equal(state.rotation, 90);
  await document.querySelector('#rotate-counterclockwise-button').dispatch('click');
  assert.equal(state.rotation, 0);
  await document.querySelector('#rotate-button').dispatch('click');
  assert.equal(state.rotation, 90);

  const bottomRight = document.querySelector('#resize-bottom-right');
  await bottomRight.dispatch('pointerdown', { pointerId: 4, screenX: 20, screenY: 30 });
  await bottomRight.dispatch('pointermove', { pointerId: 4, screenX: 120, screenY: 30 });
  await new Promise((resolve) => setImmediate(resolve));
  await bottomRight.dispatch('pointerup', { pointerId: 4 });
  assert.deepEqual(bounds, { x: 0, y: 0, width: 740, height: 555 });
  assert.equal(Number.parseFloat(image.style.width) / Number.parseFloat(image.style.height), 2);

  await document.querySelector('#stretch-button').dispatch('click');
  const freeStretchStart = { ...bounds };
  await bottomRight.dispatch('pointerdown', { pointerId: 5, screenX: 0, screenY: 0 });
  await bottomRight.dispatch('pointermove', { pointerId: 5, screenX: 100, screenY: 50 });
  await new Promise((resolve) => setImmediate(resolve));
  await bottomRight.dispatch('pointerup', { pointerId: 5 });
  assert.deepEqual(bounds, {
    x: freeStretchStart.x,
    y: freeStretchStart.y,
    width: freeStretchStart.width + 100,
    height: freeStretchStart.height + 50
  });
  assert.equal(image.style.objectFit, 'fill');

  const topLeft = document.querySelector('#resize-top-left');
  const beforeTopLeftResize = { ...bounds };
  await topLeft.dispatch('pointerdown', { pointerId: 6, screenX: 0, screenY: 0 });
  await topLeft.dispatch('pointermove', { pointerId: 6, screenX: 20, screenY: 15 });
  await new Promise((resolve) => setImmediate(resolve));
  await topLeft.dispatch('pointerup', { pointerId: 6 });
  assert.deepEqual(bounds, {
    x: beforeTopLeftResize.x + 20,
    y: beforeTopLeftResize.y + 15,
    width: beforeTopLeftResize.width - 20,
    height: beforeTopLeftResize.height - 15
  });

  const editedSettings = { ...state };
  const editedBounds = { ...bounds };
  await hideControlsButton.dispatch('click');
  assert.equal(controlsElement.hidden, true);
  assert.ok(resizeHandles.every((handle) => handle.hidden));
  assert.deepEqual(state, editedSettings, 'hiding controls preserves edited opacity, rotation, and stretch settings');
  assert.deepEqual(bounds, editedBounds, 'hiding controls preserves edited dimensions and position');
  await image.dispatch('pointerdown', { pointerId: 26, screenX: 20, screenY: 30 });
  await image.dispatch('pointerup', { pointerId: 26 });
  assert.equal(controlsElement.hidden, false, 'the image remains clickable after hiding its controls');

  await document.querySelector('#reset-rotation-button').dispatch('click');
  await document.querySelector('#reset-opacity-button').dispatch('click');
  assert.equal(state.rotation, 0);
  assert.equal(state.opacity, 1);
  await document.querySelector('#reset-size-button').dispatch('click');
  assert.equal(bounds.width, 640);
  assert.equal(bounds.height, 480);
  await document.querySelector('#reset-button').dispatch('click');
  assert.equal(state.clickThrough, false);
  assert.equal(state.freeStretch, false);
  assert.equal(state.opacity, 1);
  assert.equal(state.rotation, 0);

  const colorEditorToggle = document.querySelector('#color-editor-toggle');
  const colorEditorPanel = document.querySelector('#color-editor');
  await colorEditorToggle.dispatch('click');
  assert.equal(colorEditorPanel.hidden, false, 'Colour Editor opens only from selected overlay controls');
  assert.equal(document.querySelector('#editor-canvas').width, image.naturalWidth);
  await document.querySelector('#color2-select').dispatch('click');
  document.querySelector('#editor-hex').value = '#AABBCC';
  await document.querySelector('#editor-hex').dispatch('change');
  assert.equal(document.querySelector('#color2-swatch').style.backgroundColor, '#AABBCC', 'Color 2 retains its own custom colour');
  await document.querySelector('#color1-select').dispatch('click');
  document.querySelector('#editor-hex').value = '#123ABC';
  await document.querySelector('#editor-hex').dispatch('change');
  assert.equal(document.querySelector('#editor-color-picker').value, '#123ABC', 'custom HEX selects the active colour');
  document.querySelector('#editor-red').value = '12';
  document.querySelector('#editor-green').value = '34';
  document.querySelector('#editor-blue').value = '56';
  await document.querySelector('#editor-blue').dispatch('change');
  assert.equal(document.querySelector('#editor-hex').value, '#0C2238', 'RGB input updates the HEX value');
  const selectedSwatch = document.querySelector('#editor-palette').children[3];
  await selectedSwatch.dispatch('click');
  assert.equal(document.querySelector('#editor-color-picker').value, selectedSwatch.title, 'palette selects its displayed colour');
  await document.querySelector('[data-tool="tint"]').dispatch('click');
  const editedPixels = document.querySelector('#editor-canvas').lastPixels.data;
  assert.deepEqual(Array.from(editedPixels.slice(0, 4)), [200, 100, 50, 0], 'tint leaves transparent source pixels unchanged');
  assert.equal(document.querySelector('#editor-undo').disabled, false);
  await document.querySelector('#editor-undo').dispatch('click');
  assert.equal(document.querySelector('#editor-redo').disabled, false);
  await document.querySelector('#editor-redo').dispatch('click');
  await document.querySelector('[data-tool="eyedropper"]').dispatch('click');
  await document.querySelector('#editor-canvas').dispatch('pointerdown', { clientX: 10, clientY: 10 });
  assert.equal(document.querySelector('#editor-color-picker').value, selectedSwatch.title, 'eyedropper samples the edited preview');
  await document.querySelector('#color2-select').dispatch('click');
  await document.querySelector('[data-tool="brush"]').dispatch('click');
  const editorCanvasElement = document.querySelector('#editor-canvas');
  await editorCanvasElement.dispatch('pointerdown', { pointerId: 31, clientX: 20, clientY: 30 });
  await editorCanvasElement.dispatch('pointerup', { pointerId: 31, clientX: 20, clientY: 30 });
  const brushedPixels = editorCanvasElement.lastPixels.data;
  assert.notDeepEqual(
    Array.from(brushedPixels.slice((10 * editorCanvasElement.width + 14) * 4, (10 * editorCanvasElement.width + 14) * 4 + 3)),
    Array.from(editedPixels.slice((10 * editorCanvasElement.width + 14) * 4, (10 * editorCanvasElement.width + 14) * 4 + 3)),
    'brush strokes paint with the active Color 2'
  );
  await document.querySelector('[data-tool="eraser"]').dispatch('click');
  await editorCanvasElement.dispatch('pointerdown', { pointerId: 32, clientX: 20, clientY: 30 });
  await editorCanvasElement.dispatch('pointerup', { pointerId: 32, clientX: 20, clientY: 30 });
  assert.deepEqual(
    Array.from(editorCanvasElement.lastPixels.data.slice((10 * editorCanvasElement.width + 14) * 4, (10 * editorCanvasElement.width + 14) * 4 + 4)),
    [200, 100, 50, 255],
    'eraser restores the original pixel'
  );
  await document.querySelector('#editor-reset').dispatch('click');
  document.querySelector('#editor-filename').value = 'A separate edit.png';
  await document.querySelector('#editor-save-copy').dispatch('click');
  assert.deepEqual(editorSaveCalls[0], { filename: 'A separate edit.png', applyToOverlay: false });
  assert.equal(image.src, 'floatview://image/logo', 'saving a copy does not replace the active overlay source');
  await document.querySelector('#editor-apply').dispatch('click');
  assert.deepEqual(editorSaveCalls[1], { filename: 'A separate edit.png', applyToOverlay: true });
  assert.equal(image.src, 'floatview://image/edited-applied', 'Apply switches the overlay to the new personal asset');
  assert.equal(colorEditorPanel.hidden, true, 'applying closes the editor panel');
  await colorEditorToggle.dispatch('click');
  await document.querySelector('[data-tool="tint"]').dispatch('click');
  await document.querySelector('#editor-cancel').dispatch('click');
  assert.equal(image.src, 'floatview://image/edited-applied', 'cancel discards unsaved edits from only this editing session');

  const moveStart = { ...bounds };
  await image.dispatch('pointerdown', { pointerId: 23, screenX: 40, screenY: 60 });
  await image.dispatch('pointermove', { pointerId: 23, screenX: 73, screenY: 92 });
  await new Promise((resolve) => setImmediate(resolve));
  await image.dispatch('pointerup', { pointerId: 23 });
  assert.deepEqual(bounds, { ...moveStart, x: moveStart.x + 33, y: moveStart.y + 32 }, 'dragging the image moves only its overlay');

  await document.querySelector('#lock-button').dispatch('click');
  const lockedBounds = { ...bounds };
  await image.dispatch('pointerdown', { pointerId: 24, screenX: 40, screenY: 60 });
  await image.dispatch('pointermove', { pointerId: 24, screenX: 100, screenY: 100 });
  await image.dispatch('pointerup', { pointerId: 24 });
  assert.deepEqual(bounds, lockedBounds, 'locked overlays do not move when dragged');

  for (const listener of windowListeners.get('blur') || []) listener();
  assert.equal(controlsElement.hidden, true, 'the first overlay hides controls when it loses focus');

  const secondElements = new Map();
  const secondDocument = {
    title: '',
    activeElement: null,
    querySelector(selector) {
      if (!secondElements.has(selector)) secondElements.set(selector, new MockElement(selector));
      return secondElements.get(selector);
    },
    querySelectorAll() { return []; },
    addEventListener() {}
  };
  const secondState = { ...state, image: { ...state.image }, locked: false, clickThrough: false };
  const secondFloatView = {
    getOverlayImage: async () => ({ ...secondState, image: { ...secondState.image } }),
    setOverlaySetting: async (setting, value) => ({ setting, value }),
    onClickThroughChanged() {},
    onOverlayLayoutChanged() {},
    setOverlayControlsVisible: async (visible) => ({
      controlsVisible: visible,
      image: { x: 0, y: 0, width: 640, height: 480 },
      panel: visible ? { x: 652, y: 0, width: 280, height: 300 } : null
    }),
    getOverlayBounds: async () => ({ x: 400, y: 300, width: 640, height: 480 }),
    setOverlayBounds: async () => {},
    resetOverlaySize: async () => {},
    resetOverlay: async () => {},
    closeOverlay: async () => {}
  };
  vm.runInNewContext(rendererSource, {
    document: secondDocument,
    window: { floatView: secondFloatView, addEventListener() {} },
    console,
    ResizeObserver: class {
      constructor() {}
      observe() {}
    }
  }, { filename: rendererPath });
  await new Promise((resolve) => setImmediate(resolve));
  const secondControls = secondDocument.querySelector('.overlay-controls');
  const secondImage = secondDocument.querySelector('#image');
  await secondImage.dispatch('load');
  assert.equal(secondControls.hidden, true, 'a second overlay starts with its own controls hidden');
  await secondImage.dispatch('pointerdown', { pointerId: 25, screenX: 10, screenY: 10 });
  await secondImage.dispatch('pointerup', { pointerId: 25 });
  assert.equal(secondControls.hidden, false, 'the second overlay can show its own controls');
  assert.equal(controlsElement.hidden, true, 'showing the second overlay controls does not affect the first');
});
