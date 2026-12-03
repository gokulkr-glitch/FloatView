(function () {
  const palette = createPalette();

  function tint(image, color) {
    validateImage(image);
    for (let index = 0; index < image.data.length; index += 4) {
      if (image.data[index + 3] === 0) continue;
      image.data[index] = color.r;
      image.data[index + 1] = color.g;
      image.data[index + 2] = color.b;
    }
    return image;
  }

  function replaceColor(image, target, color, tolerance) {
    validateImage(image);
    const threshold = clampTolerance(tolerance);
    const limit = threshold * threshold * 3;
    let replaced = 0;
    for (let index = 0; index < image.data.length; index += 4) {
      if (image.data[index + 3] === 0 || colorDistanceSquared(image.data, index, target) > limit) continue;
      image.data[index] = color.r;
      image.data[index + 1] = color.g;
      image.data[index + 2] = color.b;
      replaced++;
    }
    return replaced;
  }

  function floodFill(image, x, y, color, tolerance) {
    validateImage(image);
    const startX = Math.floor(x);
    const startY = Math.floor(y);
    if (startX < 0 || startY < 0 || startX >= image.width || startY >= image.height) return 0;
    const start = (startY * image.width + startX) * 4;
    const alpha = image.data[start + 3];
    if (alpha === 0) return 0;
    const target = { r: image.data[start], g: image.data[start + 1], b: image.data[start + 2] };
    if (target.r === color.r && target.g === color.g && target.b === color.b) return 0;

    const threshold = clampTolerance(tolerance);
    const limit = threshold * threshold * 3;
    const pixels = image.width * image.height;
    const visited = new Uint8Array(pixels);
    const pending = [startY * image.width + startX];
    let filled = 0;
    const matches = (pixel) => {
      if (pixel < 0 || pixel >= pixels || visited[pixel]) return false;
      const offset = pixel * 4;
      return image.data[offset + 3] > 0 && colorDistanceSquared(image.data, offset, target) <= limit;
    };

    while (pending.length > 0) {
      const seed = pending.pop();
      const row = Math.floor(seed / image.width);
      let left = seed % image.width;
      while (left > 0 && matches(row * image.width + left - 1)) left--;
      let right = seed % image.width;
      while (right + 1 < image.width && matches(row * image.width + right + 1)) right++;
      for (let column = left; column <= right; column++) {
        const pixel = row * image.width + column;
        if (!matches(pixel)) continue;
        visited[pixel] = 1;
        const offset = pixel * 4;
        image.data[offset] = color.r;
        image.data[offset + 1] = color.g;
        image.data[offset + 2] = color.b;
        filled++;
      }
      for (const adjacentRow of [row - 1, row + 1]) {
        if (adjacentRow < 0 || adjacentRow >= image.height) continue;
        let column = left;
        while (column <= right) {
          while (column <= right && !matches(adjacentRow * image.width + column)) column++;
          if (column > right) break;
          pending.push(adjacentRow * image.width + column);
          while (column <= right && matches(adjacentRow * image.width + column)) column++;
        }
      }
    }
    return filled;
  }

  function brush(image, source, start, end, color, size, paintOpaque) {
    validateImage(image);
    validateImage(source);
    if (image.width !== source.width || image.height !== source.height) throw new Error('Brush source dimensions do not match.');
    return paintLine(image, source, start, end, color, size, paintOpaque, false);
  }

  function erase(image, source, start, end, size) {
    validateImage(image);
    validateImage(source);
    if (image.width !== source.width || image.height !== source.height) throw new Error('Eraser source dimensions do not match.');
    return paintLine(image, source, start, end, null, size, false, true);
  }

  function paintLine(image, source, start, end, color, size, paintOpaque, isEraser) {
    const radius = Math.max(0.5, Math.min(256, Number(size) / 2));
    const minX = Math.max(0, Math.floor(Math.min(start.x, end.x) - radius - 1));
    const maxX = Math.min(image.width - 1, Math.ceil(Math.max(start.x, end.x) + radius + 1));
    const minY = Math.max(0, Math.floor(Math.min(start.y, end.y) - radius - 1));
    const maxY = Math.min(image.height - 1, Math.ceil(Math.max(start.y, end.y) + radius + 1));
    let touched = 0;
    const segmentX = end.x - start.x;
    const segmentY = end.y - start.y;
    const segmentLengthSquared = segmentX * segmentX + segmentY * segmentY;

    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const pointX = x + 0.5;
        const pointY = y + 0.5;
        const projection = segmentLengthSquared === 0
          ? 0
          : Math.max(0, Math.min(1, ((pointX - start.x) * segmentX + (pointY - start.y) * segmentY) / segmentLengthSquared));
        const distance = Math.hypot(pointX - (start.x + projection * segmentX), pointY - (start.y + projection * segmentY));
        const coverage = Math.max(0, Math.min(1, radius + 0.5 - distance));
        if (coverage <= 0) continue;
        const index = (y * image.width + x) * 4;
        const sourceAlpha = source.data[index + 3];
        if (!isEraser && sourceAlpha === 0 && !paintOpaque) continue;
        if (isEraser) {
          image.data.set(source.data.subarray(index, index + 4), index);
          touched++;
          continue;
        }
        const mix = sourceAlpha === 0 ? 1 : coverage * 0.9;
        for (let channel = 0; channel < 3; channel++) {
          const target = color[['r', 'g', 'b'][channel]];
          image.data[index + channel] = Math.round(image.data[index + channel] * (1 - mix) + target * mix);
        }
        image.data[index + 3] = sourceAlpha === 0 && paintOpaque
          ? Math.max(image.data[index + 3], Math.round(coverage * 255))
          : sourceAlpha;
        touched++;
      }
    }
    return touched;
  }

  class History {
    constructor(initial, maxBytes) {
      validateImage(initial);
      this.maxBytes = Number.isFinite(maxBytes) && maxBytes > 0 ? maxBytes : 256 * 1024 * 1024;
      this.entries = [cloneImage(initial)];
      this.index = 0;
      this.bytes = initial.data.byteLength;
    }
    push(image) {
      validateImage(image);
      this.entries.splice(this.index + 1);
      this.bytes = this.entries.reduce((sum, entry) => sum + entry.data.byteLength, 0);
      const copy = cloneImage(image);
      this.entries.push(copy);
      this.index = this.entries.length - 1;
      this.bytes += copy.data.byteLength;
      while (this.bytes > this.maxBytes && this.entries.length > 2) {
        this.bytes -= this.entries.shift().data.byteLength;
        this.index--;
      }
    }
    undo() {
      if (this.index === 0) return null;
      return cloneImage(this.entries[--this.index]);
    }
    redo() {
      if (this.index >= this.entries.length - 1) return null;
      return cloneImage(this.entries[++this.index]);
    }
    reset(image) {
      validateImage(image);
      this.entries = [cloneImage(image)];
      this.index = 0;
      this.bytes = image.data.byteLength;
    }
    get canUndo() { return this.index > 0; }
    get canRedo() { return this.index < this.entries.length - 1; }
  }

  function cloneImage(image) {
    return { width: image.width, height: image.height, data: new Uint8ClampedArray(image.data) };
  }

  function validateImage(image) {
    if (!image || !Number.isInteger(image.width) || !Number.isInteger(image.height) ||
      image.width < 1 || image.height < 1 || !image.data ||
      image.data.length !== image.width * image.height * 4) {
      throw new Error('The image pixel data is invalid.');
    }
  }

  function colorDistanceSquared(data, index, color) {
    const red = data[index] - color.r;
    const green = data[index + 1] - color.g;
    const blue = data[index + 2] - color.b;
    return red * red + green * green + blue * blue;
  }

  function clampTolerance(value) {
    return Math.max(0, Math.min(255, Math.round(Number(value) || 0)));
  }

  function createPalette() {
    const vivid = [
      '#000000', '#7F7F7F', '#880015', '#ED1C24', '#FF7F27', '#FFF200',
      '#22B14C', '#00A2E8', '#3F48CC', '#A349A4', '#FFFFFF', '#C3C3C3',
      '#B97A57', '#FFAEC9', '#FFC90E', '#EFE4B0', '#B5E61D', '#99D9EA',
      '#7092BE', '#C8BFE7', '#F4CCCC', '#FCE5CD', '#FFF2CC', '#D9EAD3',
      '#D0E0E3', '#CFE2F3', '#D9D2E9', '#EAD1DC', '#E6B8AF', '#F9CB9C',
      '#FFE599', '#B6D7A8', '#A2C4C9', '#A4C2F4', '#B4A7D6', '#D5A6BD'
    ];
    const grayscale = Array.from({ length: 12 }, (_value, index) => {
      const channel = Math.round(255 - index * (255 / 11)).toString(16).padStart(2, '0');
      return `#${channel}${channel}${channel}`;
    });
    const shades = ['#7F0000', '#FF0000', '#FF7F00', '#FFFF00', '#7FFF00', '#00FF00',
      '#00FF7F', '#00FFFF', '#007FFF', '#0000FF', '#7F00FF', '#FF00FF',
      '#7F7F00', '#007F00', '#007F7F', '#00007F', '#7F007F', '#7F3F00',
      '#FFB6C1', '#FFDAB9', '#FFFACD', '#D8F3DC', '#BFEFFF', '#D8D0FF'];
    return [...vivid, ...grayscale, ...shades];
  }

  window.FloatViewColorEditorCore = Object.freeze({ tint, replaceColor, floodFill, brush, erase, History, cloneImage, palette });
})();
