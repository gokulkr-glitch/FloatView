const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

async function loadCore() {
  const source = await fs.readFile(path.join(__dirname, '..', 'renderer', 'color-editor-core.js'), 'utf8');
  const window = {};
  vm.runInNewContext(source, { window, Uint8ClampedArray, Uint8Array, Math, Number, Array, Object, Error });
  return window.FloatViewColorEditorCore;
}

function makeImage(width, height, color, alpha = 255) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let index = 0; index < data.length; index += 4) {
    data[index] = color.r;
    data[index + 1] = color.g;
    data[index + 2] = color.b;
    data[index + 3] = alpha;
  }
  return { width, height, data };
}

test('palette tint, replacement and flood fill preserve source alpha and boundaries', async () => {
  const core = await loadCore();
  assert.ok(core.palette.length >= 60);
  assert.ok(core.palette.includes('#ED1C24'));
  assert.ok(core.palette.includes('#D8F3DC'));
  assert.ok(core.palette.includes('#FFFFFF'));

  const image = makeImage(3, 2, { r: 210, g: 35, b: 35 });
  image.data[3] = 0;
  image.data[7] = 96;
  core.tint(image, { r: 20, g: 90, b: 45 });
  assert.deepEqual(Array.from(image.data.slice(0, 4)), [210, 35, 35, 0], 'fully transparent source pixels remain unchanged');
  assert.deepEqual(Array.from(image.data.slice(4, 8)), [20, 90, 45, 96], 'visible pixel alpha is retained');

  const replacement = makeImage(3, 1, { r: 100, g: 100, b: 100 });
  replacement.data.set([102, 99, 100, 255], 4);
  replacement.data.set([120, 100, 100, 0], 8);
  const count = core.replaceColor(replacement, { r: 100, g: 100, b: 100 }, { r: 1, g: 2, b: 3 }, 3);
  assert.equal(count, 2);
  assert.equal(replacement.data[4], 1, 'nearby shades inside tolerance are replaced');
  assert.equal(replacement.data[8], 120, 'transparent pixels are never recolored');

  const region = makeImage(5, 5, { r: 200, g: 0, b: 0 });
  for (let coordinate = 0; coordinate < 5; coordinate++) {
    for (const [x, y] of [[coordinate, 0], [coordinate, 4], [0, coordinate], [4, coordinate]]) {
      const offset = (y * 5 + x) * 4;
      region.data.set([0, 0, 0, 255], offset);
    }
  }
  const transparentOffset = (2 * 5 + 2) * 4;
  region.data[transparentOffset + 3] = 0;
  const fillCount = core.floodFill(region, 1, 1, { r: 0, g: 0, b: 255 }, 0);
  assert.equal(fillCount, 8);
  assert.deepEqual(Array.from(region.data.slice((1 * 5 + 1) * 4, (1 * 5 + 1) * 4 + 4)), [0, 0, 255, 255]);
  assert.deepEqual(Array.from(region.data.slice(transparentOffset, transparentOffset + 4)), [200, 0, 0, 0]);
  assert.deepEqual(Array.from(region.data.slice(0, 4)), [0, 0, 0, 255], 'the fill stays inside the black boundary');
});

test('brush and eraser retain source pixels unless opaque painting is selected', async () => {
  const core = await loadCore();
  const original = makeImage(3, 3, { r: 240, g: 240, b: 240 });
  original.data.set([0, 0, 0, 0], 0);
  const edited = core.cloneImage(original);
  core.brush(edited, original, { x: 1.5, y: 1.5 }, { x: 1.5, y: 1.5 }, { r: 255, g: 0, b: 0 }, 2, false);
  assert.notDeepEqual(Array.from(edited.data.slice(16, 20)), Array.from(original.data.slice(16, 20)));
  assert.equal(edited.data[19], original.data[19], 'brush alpha is unchanged for existing visible pixels');
  core.erase(edited, original, { x: 1.5, y: 1.5 }, { x: 1.5, y: 1.5 }, 2);
  assert.deepEqual(Array.from(edited.data), Array.from(original.data), 'eraser restores the original pixel data');

  core.brush(edited, original, { x: 0.5, y: 0.5 }, { x: 0.5, y: 0.5 }, { r: 0, g: 80, b: 180 }, 1, false);
  assert.equal(edited.data[3], 0, 'transparent pixels stay transparent by default');
  core.brush(edited, original, { x: 0.5, y: 0.5 }, { x: 0.5, y: 0.5 }, { r: 0, g: 80, b: 180 }, 1, true);
  assert.ok(edited.data[3] > 0, 'explicit opaque painting can create visible pixels');
});

test('history restores image edits with undo and redo', async () => {
  const core = await loadCore();
  const first = makeImage(1, 1, { r: 1, g: 2, b: 3 });
  const history = new core.History(first);
  const second = core.cloneImage(first);
  second.data[0] = 50;
  history.push(second);
  const third = core.cloneImage(second);
  third.data[1] = 75;
  history.push(third);
  assert.equal(history.undo().data[1], 2);
  assert.equal(history.undo().data[0], 1);
  assert.equal(history.canUndo, false);
  assert.equal(history.redo().data[0], 50);
  assert.equal(history.redo().data[1], 75);
  assert.equal(history.canRedo, false);
});
