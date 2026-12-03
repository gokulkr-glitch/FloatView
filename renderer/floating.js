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
const colorEditorToggle = document.querySelector('#color-editor-toggle');
const colorEditorPanel = document.querySelector('#color-editor');
const editorCanvas = document.querySelector('#editor-canvas');
const editPreviewCanvas = document.querySelector('#edit-preview-canvas');
const editorFilename = document.querySelector('#editor-filename');
const editorError = document.querySelector('#editor-error');
const editorPalette = document.querySelector('#editor-palette');
const editorColorPicker = document.querySelector('#editor-color-picker');
const editorHexInput = document.querySelector('#editor-hex');
const editorRgbInputs = [
  document.querySelector('#editor-red'),
  document.querySelector('#editor-green'),
  document.querySelector('#editor-blue')
];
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
let originalImageSource;
let editorOriginalPixels;
let editorWorkingPixels;
let editorHistory;
let editorCurrentTool = 'tint';
let editorActiveSlot = 'primary';
let editorColors = { primary: '#10251B', secondary: '#FFFFFF' };
let editorBrushGesture;
let editorCanvasContext;
let editPreviewContext;
let editorIsOpen = false;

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
colorEditorToggle.addEventListener('click', toggleColorEditor);
document.querySelector('#color1-select').addEventListener('click', () => selectEditorColorSlot('primary'));
document.querySelector('#color2-select').addEventListener('click', () => selectEditorColorSlot('secondary'));
editorColorPicker.addEventListener('input', () => setEditorColor(editorColorPicker.value));
editorHexInput.addEventListener('change', updateEditorColorFromHex);
for (const input of editorRgbInputs) input.addEventListener('change', updateEditorColorFromRgb);
document.querySelectorAll('.editor-tool').forEach((button) => {
  button.addEventListener('click', () => chooseEditorTool(button.dataset.tool));
});
document.querySelector('#editor-tolerance').addEventListener('input', (event) => {
  document.querySelector('#editor-tolerance-value').value = event.target.value;
});
document.querySelector('#editor-brush-size').addEventListener('input', (event) => {
  document.querySelector('#editor-brush-size-value').value = `${event.target.value} px`;
});
document.querySelector('#editor-undo').addEventListener('click', undoEditorChange);
document.querySelector('#editor-redo').addEventListener('click', redoEditorChange);
document.querySelector('#editor-reset').addEventListener('click', resetEditorImage);
document.querySelector('#editor-cancel').addEventListener('click', () => closeColorEditor(true));
document.querySelector('#editor-save-copy').addEventListener('click', () => saveEditedImage(false));
document.querySelector('#editor-apply').addEventListener('click', () => saveEditedImage(true));
editorCanvas.addEventListener('pointerdown', beginEditorPointer);
editorCanvas.addEventListener('pointermove', updateEditorPointer);
editorCanvas.addEventListener('pointerup', endEditorPointer);
editorCanvas.addEventListener('pointercancel', endEditorPointer);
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
  originalImageSource = overlay.image.src;
  imageElement.addEventListener('load', () => {
    loadingElement.hidden = true;
    imageElement.hidden = false;
    renderSettings();
    renderImageGeometry();
  }, { once: true });
  imageElement.addEventListener('error', () => showError('The image file could not be displayed.'), { once: true });
  imageElement.crossOrigin = 'anonymous';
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
  if (editorIsOpen) closeColorEditor(true, false);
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
  if (editorIsOpen) tintLayer.hidden = true;
  tintLayer.style.opacity = String(opacity);
  tintLayer.style.transform = `rotate(${rotation}deg)`;
}

function toggleColorEditor() {
  if (editorIsOpen) {
    closeColorEditor(true);
    return;
  }
  openColorEditor();
}

function openColorEditor() {
  try {
    if (!window.FloatViewColorEditorCore) throw new Error('The image editing tools could not be loaded.');
    const width = imageElement.naturalWidth;
    const height = imageElement.naturalHeight;
    if (!width || !height || width * height > 24000000) {
      throw new Error('This image is unavailable or exceeds the 24-megapixel editor limit.');
    }
    editorCanvas.width = width;
    editorCanvas.height = height;
    const previewScale = Math.min(4, 500 / width, 220 / height);
    editorCanvas.style.width = `${Math.max(1, width * previewScale)}px`;
    editorCanvas.style.height = `${Math.max(1, height * previewScale)}px`;
    editorCanvasContext = editorCanvas.getContext('2d', { willReadFrequently: true });
    editPreviewCanvas.width = width;
    editPreviewCanvas.height = height;
    editPreviewContext = editPreviewCanvas.getContext('2d');
    editorCanvasContext.clearRect(0, 0, width, height);
    editorCanvasContext.drawImage(imageElement, 0, 0, width, height);
    editorOriginalPixels = editorCanvasContext.getImageData(0, 0, width, height);
    editorWorkingPixels = window.FloatViewColorEditorCore.cloneImage(editorOriginalPixels);
    editorHistory = new window.FloatViewColorEditorCore.History(editorWorkingPixels);
    editorIsOpen = true;
    originalImageSource = imageElement.src;
    editorFilename.value = `${imageElement.alt.replace(/\.[^.]+$/, '')} - edited.png`;
    document.querySelector('#editor-image-name').textContent = imageElement.alt;
    colorEditorToggle.setAttribute('aria-expanded', 'true');
    colorEditorPanel.hidden = false;
    controlsElement.classList.add('is-color-editing');
    document.querySelector('#color-editor-toggle').classList.add('is-active');
    editorCanvas.style.cursor = 'crosshair';
    editorError.hidden = true;
    renderEditorPalette();
    renderEditorColorFields();
    chooseEditorTool('tint', false);
    setEditorPreviewVisible(true);
    refreshControlsLayout();
  } catch (error) {
    editorError.textContent = error.message || 'The image editor could not be opened.';
    editorError.hidden = false;
    colorEditorPanel.hidden = false;
    controlsElement.classList.add('is-color-editing');
    refreshControlsLayout();
  }
}

function closeColorEditor(discardChanges, relayout = true) {
  if (!editorIsOpen) {
    colorEditorPanel.hidden = true;
    controlsElement.classList.remove('is-color-editing');
    return;
  }
  editorIsOpen = false;
  editorBrushGesture = undefined;
  colorEditorPanel.hidden = true;
  controlsElement.classList.remove('is-color-editing');
  colorEditorToggle.setAttribute('aria-expanded', 'false');
  colorEditorToggle.classList.remove('is-active');
  setEditorPreviewVisible(false);
  if (discardChanges) imageElement.src = originalImageSource;
  imageElement.style.visibility = '';
  renderSettings();
  editorOriginalPixels = undefined;
  editorWorkingPixels = undefined;
  editorHistory = undefined;
  editorCanvasContext = undefined;
  editPreviewContext = undefined;
  if (relayout && controlsVisible) refreshControlsLayout();
}

function setEditorPreviewVisible(visible) {
  editPreviewCanvas.hidden = !visible;
  imageElement.style.visibility = visible ? 'hidden' : '';
  tintLayer.hidden = visible || !tintColor;
  if (visible) updateEditorPreview();
}

function renderEditorPalette() {
  const swatches = window.FloatViewColorEditorCore.palette.map((color) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'editor-swatch';
    button.style.backgroundColor = color;
    button.title = color;
    button.setAttribute('aria-label', `Select ${color}`);
    button.addEventListener('click', () => setEditorColor(color));
    return button;
  });
  editorPalette.replaceChildren(...swatches);
}

function selectEditorColorSlot(slot) {
  editorActiveSlot = slot;
  document.querySelector('#color1-select').classList.toggle('is-active', slot === 'primary');
  document.querySelector('#color2-select').classList.toggle('is-active', slot === 'secondary');
  document.querySelector('#color1-select').setAttribute('aria-pressed', String(slot === 'primary'));
  document.querySelector('#color2-select').setAttribute('aria-pressed', String(slot === 'secondary'));
  renderEditorColorFields();
}

function setEditorColor(hex) {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return;
  editorColors[editorActiveSlot] = hex.toUpperCase();
  renderEditorColorFields();
}

function renderEditorColorFields() {
  const color = editorColors[editorActiveSlot];
  const rgb = hexToRgb(color);
  document.querySelector('#color1-swatch').style.backgroundColor = editorColors.primary;
  document.querySelector('#color2-swatch').style.backgroundColor = editorColors.secondary;
  editorColorPicker.value = color;
  editorHexInput.value = color;
  editorRgbInputs[0].value = String(rgb.r);
  editorRgbInputs[1].value = String(rgb.g);
  editorRgbInputs[2].value = String(rgb.b);
}

function updateEditorColorFromHex() {
  const color = editorHexInput.value.trim();
  if (!/^#[0-9a-f]{6}$/i.test(color)) {
    showEditorError('Enter a HEX color in the format #RRGGBB.');
    renderEditorColorFields();
    return;
  }
  setEditorColor(color);
  editorError.hidden = true;
}

function updateEditorColorFromRgb() {
  const channels = editorRgbInputs.map((input) => Number(input.value));
  if (channels.some((channel) => !Number.isInteger(channel) || channel < 0 || channel > 255)) {
    showEditorError('RGB values must be whole numbers from 0 to 255.');
    renderEditorColorFields();
    return;
  }
  setEditorColor(`#${channels.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`);
  editorError.hidden = true;
}

function chooseEditorTool(tool, applyTint = true) {
  const descriptions = {
    tint: 'Tint recolors visible pixels and preserves their alpha. Select Tint again to apply the current colour.',
    replace: 'Click a colour in the image preview to replace matching pixels using the tolerance setting.',
    fill: 'Click an enclosed region in the preview to fill connected pixels without crossing colour boundaries.',
    brush: 'Paint on the preview. Transparent pixels are preserved unless the opaque-paint option is enabled.',
    eraser: 'Erase brush edits back to the original pixels without changing the source asset.',
    eyedropper: 'Click a visible pixel in the preview to select its colour.'
  };
  editorCurrentTool = tool;
  document.querySelectorAll('.editor-tool').forEach((button) => {
    button.classList.toggle('is-active', button.dataset.tool === tool);
    button.setAttribute('aria-pressed', String(button.dataset.tool === tool));
  });
  editorCanvas.style.cursor = tool === 'brush' || tool === 'eraser' ? 'crosshair' : 'copy';
  document.querySelector('#editor-hint').textContent = descriptions[tool] || '';
  if (tool === 'tint' && applyTint) applyEditorTint();
}

function applyEditorTint() {
  if (!editorIsOpen || !editorWorkingPixels) return;
  const updated = window.FloatViewColorEditorCore.cloneImage(editorWorkingPixels);
  window.FloatViewColorEditorCore.tint(updated, hexToRgb(editorColors[editorActiveSlot]));
  commitEditorPixels(updated);
}

function beginEditorPointer(event) {
  if (!editorIsOpen || event.button !== 0 || !editorWorkingPixels) return;
  event.preventDefault();
  editorCanvas.setPointerCapture(event.pointerId);
  const point = getEditorPoint(event);
  if (editorCurrentTool === 'eyedropper') {
    const offset = (point.y * editorWorkingPixels.width + point.x) * 4;
    if (editorWorkingPixels.data[offset + 3] > 0) {
      setEditorColor(rgbToHex(
        editorWorkingPixels.data[offset],
        editorWorkingPixels.data[offset + 1],
        editorWorkingPixels.data[offset + 2]
      ));
    }
    return;
  }
  if (editorCurrentTool === 'fill') {
    const updated = window.FloatViewColorEditorCore.cloneImage(editorWorkingPixels);
    const filled = window.FloatViewColorEditorCore.floodFill(
      updated, point.x, point.y, hexToRgb(editorColors[editorActiveSlot]), editorTolerance()
    );
    if (filled) commitEditorPixels(updated);
    return;
  }
  if (editorCurrentTool === 'replace') {
    const offset = (point.y * editorWorkingPixels.width + point.x) * 4;
    if (editorWorkingPixels.data[offset + 3] === 0) return;
    const updated = window.FloatViewColorEditorCore.cloneImage(editorWorkingPixels);
    const replaced = window.FloatViewColorEditorCore.replaceColor(
      updated,
      { r: updated.data[offset], g: updated.data[offset + 1], b: updated.data[offset + 2] },
      hexToRgb(editorColors[editorActiveSlot]),
      editorTolerance()
    );
    if (replaced) commitEditorPixels(updated);
    return;
  }
  if (editorCurrentTool !== 'brush' && editorCurrentTool !== 'eraser') return;
  editorBrushGesture = {
    pointerId: event.pointerId,
    previous: point,
    start: window.FloatViewColorEditorCore.cloneImage(editorWorkingPixels)
  };
  applyEditorBrush(point, point);
}

function updateEditorPointer(event) {
  if (!editorBrushGesture || editorBrushGesture.pointerId !== event.pointerId || !editorIsOpen) return;
  const point = getEditorPoint(event);
  applyEditorBrush(editorBrushGesture.previous, point);
  editorBrushGesture.previous = point;
}

function endEditorPointer(event) {
  if (!editorBrushGesture || editorBrushGesture.pointerId !== event.pointerId) return;
  const gesture = editorBrushGesture;
  editorBrushGesture = undefined;
  if (editorCanvas.hasPointerCapture(event.pointerId)) editorCanvas.releasePointerCapture(event.pointerId);
  if (pixelsDiffer(gesture.start, editorWorkingPixels)) {
    editorHistory.push(editorWorkingPixels);
    updateEditorHistoryButtons();
  }
}

function applyEditorBrush(start, end) {
  if (editorCurrentTool === 'brush') {
    window.FloatViewColorEditorCore.brush(
      editorWorkingPixels,
      editorOriginalPixels,
      start,
      end,
      hexToRgb(editorColors[editorActiveSlot]),
      Number(document.querySelector('#editor-brush-size').value),
      document.querySelector('#editor-paint-opaque').checked
    );
  } else {
    window.FloatViewColorEditorCore.erase(
      editorWorkingPixels,
      editorOriginalPixels,
      start,
      end,
      Number(document.querySelector('#editor-brush-size').value)
    );
  }
  drawEditorPixels();
}

function getEditorPoint(event) {
  const rect = editorCanvas.getBoundingClientRect();
  return {
    x: Math.max(0, Math.min(editorWorkingPixels.width - 1, Math.floor((event.clientX - rect.left) * editorWorkingPixels.width / rect.width))),
    y: Math.max(0, Math.min(editorWorkingPixels.height - 1, Math.floor((event.clientY - rect.top) * editorWorkingPixels.height / rect.height)))
  };
}

function commitEditorPixels(pixels) {
  editorWorkingPixels = pixels;
  editorHistory.push(editorWorkingPixels);
  drawEditorPixels();
  updateEditorHistoryButtons();
}

function drawEditorPixels() {
  if (!editorCanvasContext || !editorWorkingPixels) return;
  const pixels = new ImageData(
    new Uint8ClampedArray(editorWorkingPixels.data),
    editorWorkingPixels.width,
    editorWorkingPixels.height
  );
  editorCanvasContext.putImageData(pixels, 0, 0);
  if (editorIsOpen) updateEditorPreview();
}

function updateEditorPreview() {
  if (!editPreviewContext || !editorCanvasContext || !editorIsOpen) return;
  editPreviewContext.clearRect(0, 0, editPreviewCanvas.width, editPreviewCanvas.height);
  editPreviewContext.drawImage(editorCanvas, 0, 0);
  editPreviewCanvas.style.width = imageElement.style.width;
  editPreviewCanvas.style.height = imageElement.style.height;
  editPreviewCanvas.style.opacity = String(opacity);
  editPreviewCanvas.style.transform = `translate(-50%, -50%) rotate(${rotation}deg)`;
}

function undoEditorChange() {
  const pixels = editorHistory && editorHistory.undo();
  if (!pixels) return;
  editorWorkingPixels = pixels;
  drawEditorPixels();
  updateEditorHistoryButtons();
}

function redoEditorChange() {
  const pixels = editorHistory && editorHistory.redo();
  if (!pixels) return;
  editorWorkingPixels = pixels;
  drawEditorPixels();
  updateEditorHistoryButtons();
}

function resetEditorImage() {
  if (!editorOriginalPixels || !editorHistory) return;
  editorWorkingPixels = window.FloatViewColorEditorCore.cloneImage(editorOriginalPixels);
  editorHistory.reset(editorWorkingPixels);
  drawEditorPixels();
  updateEditorHistoryButtons();
  editorError.hidden = true;
}

function updateEditorHistoryButtons() {
  document.querySelector('#editor-undo').disabled = !editorHistory || !editorHistory.canUndo;
  document.querySelector('#editor-redo').disabled = !editorHistory || !editorHistory.canRedo;
}

async function saveEditedImage(applyToOverlay) {
  if (!editorIsOpen || !editorWorkingPixels) return;
  try {
    const result = await window.floatView.saveEditedOverlayImage(
      editorCanvas.toDataURL('image/png'),
      editorFilename.value.trim(),
      applyToOverlay
    );
    if (applyToOverlay) {
      tintColor = null;
      originalImageSource = result.image.src;
      imageElement.src = result.image.src;
      imageElement.style.visibility = '';
      setEditorPreviewVisible(false);
      closeColorEditor(false);
      renderSettings();
    } else {
      editorError.textContent = `Saved ${result.image.filename} to My Images.`;
      editorError.hidden = false;
    }
  } catch (error) {
    console.error('Unable to save edited image:', error);
    showEditorError(error.message || 'The edited image could not be saved.');
  }
}

function showEditorError(message) {
  editorError.textContent = message;
  editorError.hidden = false;
}

function editorTolerance() {
  return Number(document.querySelector('#editor-tolerance').value);
}

function hexToRgb(hex) {
  return {
    r: Number.parseInt(hex.slice(1, 3), 16),
    g: Number.parseInt(hex.slice(3, 5), 16),
    b: Number.parseInt(hex.slice(5, 7), 16)
  };
}

function rgbToHex(red, green, blue) {
  return `#${[red, green, blue].map((channel) => channel.toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

function pixelsDiffer(left, right) {
  if (!left || !right || left.data.length !== right.data.length) return true;
  for (let index = 0; index < left.data.length; index++) {
    if (left.data[index] !== right.data[index]) return true;
  }
  return false;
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
    if (editorIsOpen) updateEditorPreview();
    return;
  }
  const scale = Math.min(availableWidth / imageElement.naturalWidth, availableHeight / imageElement.naturalHeight);
  imageElement.style.width = `${imageElement.naturalWidth * scale}px`;
  imageElement.style.height = `${imageElement.naturalHeight * scale}px`;
  positionTintLayer(Number.parseFloat(imageElement.style.width), Number.parseFloat(imageElement.style.height), stageWidth, stageHeight);
  if (editorIsOpen) updateEditorPreview();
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
