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
    this.hidden = selector === '.overlay-controls' || selector === '#image' || selector.startsWith('#resize-');
    this.value = selector === '#opacity' ? '1' : '';
    this.textContent = '';
    this.naturalWidth = selector === '#image' ? 200 : 0;
    this.naturalHeight = selector === '#image' ? 100 : 0;
    this.clientWidth = selector === '#image-stage' ? 640 : 0;
    this.clientHeight = selector === '#image-stage' ? 480 : 0;
    this.pointerCapture = new Set();
    this.parentElement = undefined;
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
  getBoundingClientRect() { return { width: 280, height: 300 }; }
}

test('floating controls preserve proportions and keep overlay interactions independent', async () => {
  const rendererPath = path.join(__dirname, '..', 'renderer', 'floating.js');
  const overlayMarkup = await fs.readFile(path.join(__dirname, '..', 'renderer', 'floating.html'), 'utf8');
  const overlayStyles = await fs.readFile(path.join(__dirname, '..', 'renderer', 'floating.css'), 'utf8');
  const rendererSource = await fs.readFile(rendererPath, 'utf8');
  assert.match(overlayMarkup, /<main class="overlay" data-controls-visible="false">/);
  assert.match(overlayMarkup, /<section class="overlay-controls"[^>]*\shidden>/);
  assert.equal((overlayMarkup.match(/class="resize-handle[^"]*"[^>]*\shidden>/g) || []).length, 4);
  assert.match(overlayStyles, /\.overlay:not\(\[data-controls-visible="true"\]\)[\s\S]*\.overlay-controls,[\s\S]*display: none !important;/);
  assert.match(overlayStyles, /pointer-events: none !important;/);
  assert.match(overlayStyles, /\.image-stage::after/);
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

  vm.runInNewContext(rendererSource, {
    document,
    window: mockWindow,
    console,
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
