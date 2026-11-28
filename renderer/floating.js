const overlayElement = document.querySelector('.overlay');
const imageElement = document.querySelector('#image');
const imageStage = document.querySelector('#image-stage');
const tintLayer = document.querySelector('#tint-layer');
const controlsElement = document.querySelector('.overlay-controls');
const hideControlsButton = document.querySelector('#hide-controls-button');
const loadingElement = document.querySelector('#loading');
const errorElement = document.querySelector('#error');
const opacityInput = document.querySelector('#opacity');
const opacityValue = document.querySelector('#opacity-value');
const rotateButton = document.querySelector('#rotate-button');
const rotateCounterclockwiseButton = document.querySelector('#rotate-counterclockwise-button');
const lockButton = document.querySelector('#lock-button');
const stretchButton = document.querySelector('#stretch-button');
const clickThroughButton = document.querySelector('#click-through-button');
const tintPicker = document.querySelector('#tint-picker');
const tintHexInput = document.querySelector('#tint-hex');
const resizeHandles = [
  document.querySelector('#resize-top-left'),
  document.querySelector('#resize-top-right'),
  document.querySelector('#resize-bottom-left'),
  document.querySelector('#resize-bottom-right')
];
let opacity = 1;
let rotation = 0;
let freeStretch = false;
let locked = false;
let clickThrough = false;
let tintColor = null;
let controlsVisible = false;
let controlsRequestId = 0;
let moveGesture;
let pendingMoveBounds;
let moveUpdateInProgress = false;
let resizeGesture;
let pendingResizeBounds;
let resizeUpdateInProgress = false;

document.querySelector('#close-button').addEventListener('click', () => runOverlayAction(
  () => window.floatView.closeOverlay()
));
hideControlsButton.addEventListener('click', hideControls);
imageElement.addEventListener('pointerdown', beginImageMove);
imageElement.addEventListener('pointermove', updateImageMove);
imageElement.addEventListener('pointerup', endImageMove);
imageElement.addEventListener('pointercancel', endImageMove);
imageElement.addEventListener('keydown', handleImageKeydown);
opacityInput.addEventListener('input', handleOpacityInput);
rotateButton.addEventListener('click', () => updateSetting('rotation', (rotation + 90) % 360));
rotateCounterclockwiseButton.addEventListener('click', () => updateSetting('rotation', (rotation + 270) % 360));
lockButton.addEventListener('click', () => updateSetting('locked', !locked));
stretchButton.addEventListener('click', () => updateSetting('freeStretch', !freeStretch));
clickThroughButton.addEventListener('click', () => updateSetting('clickThrough', !clickThrough));
tintPicker.addEventListener('input', () => updateSetting('tintColor', tintPicker.value.toUpperCase()));
tintHexInput.addEventListener('change', () => {
  const value = tintHexInput.value.trim();
  if (!value) {
    updateSetting('tintColor', null);
    return;
  }
  if (!/^#[0-9a-f]{6}$/i.test(value)) {
    showError('Enter a HEX color in the format #RRGGBB.');
    renderSettings();
    return;
  }
  updateSetting('tintColor', value.toUpperCase());
});
document.querySelector('#restore-colors-button').addEventListener('click', () => updateSetting('tintColor', null));
document.querySelector('#reset-size-button').addEventListener('click', () => runOverlayAction(async () => {
  await window.floatView.resetOverlaySize();
  renderImageGeometry();
}));
document.querySelector('#reset-rotation-button').addEventListener('click', () => updateSetting('rotation', 0));
document.querySelector('#reset-opacity-button').addEventListener('click', () => updateSetting('opacity', 1));
document.querySelector('#reset-button').addEventListener('click', () => runOverlayAction(async () => {
  await window.floatView.resetOverlay();
  opacity = 1;
  rotation = 0;
  freeStretch = false;
  clickThrough = false;
  tintColor = null;
  renderSettings();
}));

new ResizeObserver(renderImageGeometry).observe(imageStage);
document.addEventListener('pointerdown', hideControlsWhenClickingOutside);
window.addEventListener('blur', hideControls);
for (const handle of resizeHandles) {
  handle.addEventListener('pointerdown', (event) => beginResize(event, handle));
  handle.addEventListener('pointermove', updateResize);
  handle.addEventListener('pointerup', endResize);
  handle.addEventListener('pointercancel', endResize);
  handle.addEventListener('keydown', resizeFromKeyboard);
}
window.floatView.onClickThroughChanged((enabled) => {
  clickThrough = enabled;
  if (enabled) hideControls();
  else showControls();
  renderSettings();
});
window.floatView.onOverlayLayoutChanged(handleOverlayLayoutChanged);

window.floatView.getOverlayImage().then((overlay) => {
  document.title = overlay.image.filename;
  document.querySelector('#image-name').textContent = overlay.image.filename;
  opacity = overlay.opacity;
  rotation = overlay.rotation;
  locked = overlay.locked;
  clickThrough = overlay.clickThrough;
  freeStretch = overlay.freeStretch;
  tintColor = overlay.tintColor || null;
  renderSettings();

  imageElement.alt = overlay.image.filename;
  imageElement.addEventListener('load', () => {
    loadingElement.hidden = true;
    imageElement.hidden = false;
    renderSettings();
    renderImageGeometry();
  }, { once: true });
  imageElement.addEventListener('error', () => showError('The image file could not be displayed.'), { once: true });
  imageElement.src = overlay.image.src;
}).catch((error) => {
  console.error('Unable to load floating image:', error);
  showError(error.message || 'Image could not be loaded.');
});

async function updateSetting(setting, value) {
  try {
    const result = await window.floatView.setOverlaySetting(setting, value);
    if (setting === 'opacity') opacity = result.value;
    if (setting === 'rotation') rotation = result.value;
    if (setting === 'locked') locked = result.value;
    if (setting === 'freeStretch') freeStretch = result.value;
    if (setting === 'clickThrough') clickThrough = result.value;
    if (setting === 'tintColor') tintColor = result.value;
    renderSettings();
    if (setting === 'rotation') refreshControlsLayout();
  } catch (error) {
    console.error(`Unable to update overlay ${setting}:`, error);
    renderSettings();
    showError(error.message || 'The overlay setting could not be updated.');
  }
}

async function showControls() {
  if (controlsVisible) return;
  controlsVisible = true;
  const requestId = ++controlsRequestId;
  overlayElement.setAttribute('data-controls-visible', 'measuring');
  controlsElement.hidden = false;
  controlsElement.inert = true;
  controlsElement.setAttribute('aria-hidden', 'true');
  controlsElement.style.width = '';
  controlsElement.style.height = '';
  const panelRect = controlsElement.getBoundingClientRect();
  try {
    const layout = await window.floatView.setOverlayControlsVisible(true, {
      width: panelRect.width,
      height: panelRect.height
    });
    if (requestId !== controlsRequestId || !controlsVisible) return;
    applyOverlayLayout(layout);
    setControlsDomVisibility(true);
  } catch (error) {
    if (requestId !== controlsRequestId) return;
    controlsVisible = false;
    setControlsDomVisibility(false);
    console.error('Unable to show overlay controls:', error);
    showError(error.message || 'The overlay controls could not be shown.');
  }
}

function setControlsDomVisibility(visible) {
  overlayElement.setAttribute('data-controls-visible', String(visible));
  controlsElement.hidden = !visible;
  controlsElement.inert = !visible;
  controlsElement.setAttribute('aria-hidden', String(!visible));
  for (const handle of resizeHandles) {
    handle.hidden = !visible;
    handle.inert = !visible;
    handle.setAttribute('aria-hidden', String(!visible));
  }
}

function hideControls(updateMain = true) {
  const wasVisible = controlsVisible;
  controlsVisible = false;
  const requestId = ++controlsRequestId;
  if (controlsElement.contains(document.activeElement)) document.activeElement.blur();
  setControlsDomVisibility(false);
  if (updateMain && wasVisible) {
    window.floatView.setOverlayControlsVisible(false).then((layout) => {
      if (requestId === controlsRequestId) applyOverlayLayout(layout);
    }).catch((error) => {
      if (requestId !== controlsRequestId) return;
      console.error('Unable to hide overlay controls:', error);
      showError(error.message || 'The overlay controls could not be hidden.');
    });
  }
}

function measureControls() {
  controlsElement.style.width = '';
  controlsElement.style.height = '';
  const rect = controlsElement.getBoundingClientRect();
  return { width: rect.width, height: rect.height };
}

function refreshControlsLayout() {
  if (!controlsVisible) return;
  const requestId = controlsRequestId;
  window.floatView.setOverlayControlsVisible(true, measureControls()).then((layout) => {
    if (requestId === controlsRequestId && controlsVisible) applyOverlayLayout(layout);
  }).catch((error) => {
    if (requestId !== controlsRequestId) return;
    console.error('Unable to reposition overlay controls:', error);
    showError(error.message || 'The overlay controls could not be repositioned.');
  });
}

function handleOverlayLayoutChanged(layout) {
  applyOverlayLayout(layout);
  if (layout && !layout.controlsVisible && controlsVisible) hideControls(false);
}

function applyOverlayLayout(layout) {
  if (!layout || !layout.image) return;
  imageStage.style.left = `${layout.image.x}px`;
  imageStage.style.top = `${layout.image.y}px`;
  imageStage.style.width = `${layout.image.width}px`;
  imageStage.style.height = `${layout.image.height}px`;
  if (layout.panel) {
    controlsElement.style.left = `${layout.panel.x}px`;
    controlsElement.style.top = `${layout.panel.y}px`;
    controlsElement.style.width = `${layout.panel.width}px`;
    controlsElement.style.height = `${layout.panel.height}px`;
  } else {
    controlsElement.style.left = '';
    controlsElement.style.top = '';
    controlsElement.style.width = '';
    controlsElement.style.height = '';
  }
  renderImageGeometry();
}

function hideControlsWhenClickingOutside(event) {
  if (
    event.target === imageElement ||
    controlsElement.contains(event.target) ||
    resizeHandles.includes(event.target)
  ) return;
  hideControls();
}

function handleImageKeydown(event) {
  if (event.key !== 'Enter' && event.key !== ' ') return;
  event.preventDefault();
  showControls();
}

async function beginImageMove(event) {
  if (event.button !== 0) return;
  showControls();
  if (locked || clickThrough) return;
  event.preventDefault();
  const gesture = {
    pointerId: event.pointerId,
    startX: event.screenX,
    startY: event.screenY,
    currentX: event.screenX,
    currentY: event.screenY,
    bounds: undefined
  };
  moveGesture = gesture;
  try {
    imageElement.setPointerCapture(event.pointerId);
    gesture.bounds = await window.floatView.getOverlayBounds();
    if (moveGesture === gesture) queueImageMove(gesture);
  } catch (error) {
    moveGesture = undefined;
    console.error('Unable to read overlay bounds:', error);
    showError(error.message || 'The overlay could not be moved.');
  }
}

function updateImageMove(event) {
  if (!moveGesture || moveGesture.pointerId !== event.pointerId) return;
  moveGesture.currentX = event.screenX;
  moveGesture.currentY = event.screenY;
  if (moveGesture.bounds) queueImageMove(moveGesture);
}

function endImageMove(event) {
  if (!moveGesture || moveGesture.pointerId !== event.pointerId) return;
  moveGesture = undefined;
  if (imageElement.hasPointerCapture(event.pointerId)) imageElement.releasePointerCapture(event.pointerId);
}

function queueImageMove(gesture) {
  const deltaX = gesture.currentX - gesture.startX;
  const deltaY = gesture.currentY - gesture.startY;
  if (!gesture.bounds || deltaX * deltaX + deltaY * deltaY < 9) return;
  pendingMoveBounds = {
    ...gesture.bounds,
    x: Math.round(gesture.bounds.x + deltaX),
    y: Math.round(gesture.bounds.y + deltaY)
  };
  if (!moveUpdateInProgress) flushMoveQueue();
}

async function flushMoveQueue() {
  moveUpdateInProgress = true;
  try {
    while (pendingMoveBounds) {
      const bounds = pendingMoveBounds;
      pendingMoveBounds = undefined;
      await window.floatView.setOverlayBounds(bounds);
    }
  } catch (error) {
    pendingMoveBounds = undefined;
    console.error('Unable to move overlay:', error);
    showError(error.message || 'The overlay could not be moved.');
  } finally {
    moveUpdateInProgress = false;
    if (pendingMoveBounds) flushMoveQueue();
  }
}

function handleOpacityInput() {
  const value = Number(opacityInput.value);
  imageElement.style.opacity = String(value);
  opacityValue.value = `${Math.round(value * 100)}%`;
  return updateSetting('opacity', value);
}

async function runOverlayAction(action) {
  try {
    await action();
  } catch (error) {
    console.error('Unable to update overlay:', error);
    showError(error.message || 'The overlay could not be updated.');
  }
}

function renderSettings() {
  opacityInput.value = String(opacity);
  opacityValue.value = `${Math.round(opacity * 100)}%`;
  imageElement.style.opacity = String(tintColor ? 0 : opacity);
  imageElement.style.transform = `rotate(${rotation}deg)`;
  imageElement.style.objectFit = freeStretch ? 'fill' : 'contain';
  renderImageGeometry();
  lockButton.setAttribute('aria-pressed', String(locked));
  lockButton.textContent = locked ? 'Unlock' : 'Lock';
  stretchButton.setAttribute('aria-pressed', String(freeStretch));
  stretchButton.textContent = freeStretch ? 'Free stretch' : 'Stretch';
  clickThroughButton.setAttribute('aria-pressed', String(clickThrough));
  clickThroughButton.textContent = clickThrough ? 'Click-through on' : 'Click-through';
  tintHexInput.value = tintColor || '';
  if (tintColor) tintPicker.value = tintColor;
  tintLayer.hidden = !tintColor;
  if (tintColor) {
    tintLayer.style.backgroundColor = tintColor;
    tintLayer.style.maskImage = `url("${imageElement.src}")`;
    tintLayer.style.webkitMaskImage = `url("${imageElement.src}")`;
  } else {
    tintLayer.style.maskImage = '';
    tintLayer.style.webkitMaskImage = '';
  }
  tintLayer.style.opacity = String(opacity);
  tintLayer.style.transform = `rotate(${rotation}deg)`;
}

async function beginResize(event, handle) {
  if (event.button !== 0) return;
  event.preventDefault();
  event.stopPropagation();
  const gesture = {
    handle,
    corner: handle.dataset.corner,
    pointerId: event.pointerId,
    startX: event.screenX,
    startY: event.screenY,
    currentX: event.screenX,
    currentY: event.screenY,
    bounds: undefined
  };
  resizeGesture = gesture;
  handle.setPointerCapture(event.pointerId);
  try {
    gesture.bounds = await window.floatView.getOverlayBounds();
    if (resizeGesture === gesture) queueResize(gesture);
  } catch (error) {
    resizeGesture = undefined;
    console.error('Unable to read overlay bounds:', error);
    showError(error.message || 'The overlay could not be resized.');
  }
}

function updateResize(event) {
  if (!resizeGesture || resizeGesture.pointerId !== event.pointerId) return;
  resizeGesture.currentX = event.screenX;
  resizeGesture.currentY = event.screenY;
  if (resizeGesture.bounds) queueResize(resizeGesture);
}

function endResize(event) {
  if (!resizeGesture || resizeGesture.pointerId !== event.pointerId) return;
  const { handle } = resizeGesture;
  resizeGesture = undefined;
  if (handle.hasPointerCapture(event.pointerId)) handle.releasePointerCapture(event.pointerId);
}

async function resizeFromKeyboard(event) {
  const deltas = {
    ArrowLeft: [-10, 0],
    ArrowRight: [10, 0],
    ArrowUp: [0, -10],
    ArrowDown: [0, 10]
  };
  const delta = deltas[event.key];
  if (!delta) return;
  event.preventDefault();
  try {
    const bounds = await window.floatView.getOverlayBounds();
    queueResize({
      bounds,
      corner: event.currentTarget.dataset.corner,
      startX: 0,
      startY: 0,
      currentX: delta[0],
      currentY: delta[1]
    });
  } catch (error) {
    console.error('Unable to resize overlay with the keyboard:', error);
    showError(error.message || 'The overlay could not be resized.');
  }
}

function queueResize(gesture) {
  pendingResizeBounds = getResizedBounds(
    gesture.bounds,
    gesture.corner,
    gesture.currentX - gesture.startX,
    gesture.currentY - gesture.startY,
    freeStretch
  );
  if (!resizeUpdateInProgress) flushResizeQueue();
}

async function flushResizeQueue() {
  resizeUpdateInProgress = true;
  try {
    while (pendingResizeBounds) {
      const bounds = pendingResizeBounds;
      pendingResizeBounds = undefined;
      await window.floatView.setOverlayBounds(bounds);
    }
  } catch (error) {
    pendingResizeBounds = undefined;
    console.error('Unable to resize overlay:', error);
    showError(error.message || 'The overlay could not be resized.');
  } finally {
    resizeUpdateInProgress = false;
    if (pendingResizeBounds) flushResizeQueue();
  }
}

function getResizedBounds(bounds, corner, deltaX, deltaY, allowFreeStretch) {
  const fromLeft = corner.includes('left');
  const fromTop = corner.includes('top');
  let width = bounds.width + (fromLeft ? -deltaX : deltaX);
  let height = bounds.height + (fromTop ? -deltaY : deltaY);

  if (allowFreeStretch) {
    width = Math.max(120, Math.min(10000, width));
    height = Math.max(100, Math.min(10000, height));
  } else {
    const ratio = bounds.width / bounds.height;
    const widthFromHeight = height * ratio;
    const widthChange = Math.abs(width - bounds.width);
    const heightChange = Math.abs(widthFromHeight - bounds.width);
    const minWidth = Math.max(120, 100 * ratio);
    const maxWidth = Math.min(10000, 10000 * ratio);
    width = Math.max(minWidth, Math.min(maxWidth, widthChange >= heightChange ? width : widthFromHeight));
    height = width / ratio;
  }

  width = Math.round(width);
  height = Math.round(height);
  return {
    x: Math.round(fromLeft ? bounds.x + bounds.width - width : bounds.x),
    y: Math.round(fromTop ? bounds.y + bounds.height - height : bounds.y),
    width,
    height
  };
}

function renderImageGeometry() {
  if (!imageElement.naturalWidth || !imageElement.naturalHeight) return;
  const stageWidth = imageStage.clientWidth;
  const stageHeight = imageStage.clientHeight;
  const quarterTurn = Math.abs(rotation % 180) === 90;
  const availableWidth = quarterTurn ? stageHeight : stageWidth;
  const availableHeight = quarterTurn ? stageWidth : stageHeight;
  if (freeStretch) {
    imageElement.style.width = `${availableWidth}px`;
    imageElement.style.height = `${availableHeight}px`;
    positionTintLayer(availableWidth, availableHeight, stageWidth, stageHeight);
    return;
  }
  const scale = Math.min(availableWidth / imageElement.naturalWidth, availableHeight / imageElement.naturalHeight);
  imageElement.style.width = `${imageElement.naturalWidth * scale}px`;
  imageElement.style.height = `${imageElement.naturalHeight * scale}px`;
  positionTintLayer(Number.parseFloat(imageElement.style.width), Number.parseFloat(imageElement.style.height), stageWidth, stageHeight);
}

function positionTintLayer(width, height, stageWidth, stageHeight) {
  tintLayer.style.width = `${width}px`;
  tintLayer.style.height = `${height}px`;
  tintLayer.style.left = `${(stageWidth - width) / 2}px`;
  tintLayer.style.top = `${(stageHeight - height) / 2}px`;
}

function showError(message) {
  loadingElement.hidden = true;
  errorElement.textContent = message;
  errorElement.hidden = false;
}
