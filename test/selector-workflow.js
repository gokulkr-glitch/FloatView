const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

class MockElement {
  constructor(selector) {
    this.selector = selector;
    this.listeners = new Map();
    this.children = [];
    this.options = [];
    this.attributes = new Map();
    this.dataset = {};
    this.value = '';
    this.hidden = false;
    this.disabled = false;
    this.classList = {
      toggle: (name, enabled) => this.attributes.set(`class:${name}`, enabled),
      add: (name) => this.attributes.set(`class:${name}`, true),
      remove: (name) => this.attributes.delete(`class:${name}`)
    };
  }

  addEventListener(name, callback) {
    const listeners = this.listeners.get(name) || [];
    listeners.push(callback);
    this.listeners.set(name, listeners);
  }

  async dispatch(name) {
    if (name === 'focus') this.focus();
    for (const listener of this.listeners.get(name) || []) await listener({ target: this });
  }

  replaceChildren(...children) {
    this.children = children;
    this.options = children;
    if (children.length > 0) this.value = children[0].value || '';
  }

  append(...children) { this.children.push(...children); }
  add(option) { this.options.push(option); if (!this.value) this.value = option.value || ''; }
  setAttribute(name, value) { this.attributes.set(name, value); }
  removeAttribute(name) { this.attributes.delete(name); }
  showModal() { this.open = true; }
  close() {
    this.open = false;
    for (const listener of this.listeners.get('close') || []) listener({ target: this });
  }

  focus() {
    if (this.document) this.document.activeElement = this;
  }
}

test('asset selection previews first and places only after explicit confirmation', async () => {
  const rendererPath = path.join(__dirname, '..', 'renderer', 'app.js');
  const rendererSource = await fs.readFile(rendererPath, 'utf8');
  const elements = new Map();
  const document = {
    activeElement: undefined,
    listeners: new Map(),
    querySelector(selector) {
      if (!elements.has(selector)) {
        const element = new MockElement(selector);
        if (selector === '#preview-panel') element.hidden = true;
        element.document = document;
        elements.set(selector, element);
      }
      return elements.get(selector);
    },
    createElement(tagName) {
      const element = new MockElement(tagName);
      element.document = document;
      return element;
    },
    addEventListener(name, callback) {
      const listeners = this.listeners.get(name) || [];
      listeners.push(callback);
      this.listeners.set(name, listeners);
    },
    async dispatch(name, event) {
      for (const listener of this.listeners.get(name) || []) await listener(event);
    }
  };
  const image = {
    id: 'builtin:logo-aurora',
    filename: 'Aurora',
    category: 'Logos',
    source: 'builtin',
    src: 'floatview://image/builtin%3Alogo-aurora'
  };
  const secondImage = {
    ...image,
    id: 'builtin:logo-starlight',
    filename: 'Starlight',
    src: 'floatview://image/builtin%3Alogo-starlight'
  };
  const calls = [];
  let managerOverlays = [];
  let personalImages = [];
  let personalCategories = ['Uncategorized', 'Artwork'];
  const floatView = {
    getBuiltInImages: async () => [image, secondImage],
    getImages: async () => personalImages,
    getRecentImages: async () => [personalImages.find((asset) => asset.id === 'personal:z'), image].filter(Boolean),
    getOverlays: async () => managerOverlays.map((overlay) => ({ ...overlay })),
    getCategories: async () => ({
      builtin: ['Logos', 'Watermarks', 'Icons', 'Graphics'],
      personal: [...personalCategories]
    }),
    getPreviousSession: async () => ({ available: false, count: 0 }),
    getDisplays: async () => [{ id: 1, label: 'Primary', scaleFactor: 1 }],
    getImageDetails: async () => ({ width: 120, height: 80, hasTransparency: true }),
    openAssetsFolder: async () => '',
    controlSelectorWindow: async () => ({ maximized: false }),
    createCategory: async (name) => {
      personalCategories.push(name.trim());
      return [...personalCategories];
    },
    renameCategory: async (currentName, newName) => {
      personalCategories = personalCategories.map((name) => name === currentName ? newName : name);
      personalImages.forEach((asset) => { if (asset.category === currentName) asset.category = newName; });
      return [...personalCategories];
    },
    deleteCategory: async (name) => {
      personalCategories = personalCategories.filter((category) => category !== name);
      personalImages.forEach((asset) => { if (asset.category === name) asset.category = 'Uncategorized'; });
      return [...personalCategories];
    },
    updateImage: async (id, updates) => {
      const asset = personalImages.find((item) => item.id === id);
      asset.filename = updates.name;
      asset.category = updates.category;
      return asset;
    },
    replaceImage: async (id) => {
      const asset = personalImages.find((item) => item.id === id);
      asset.filename = 'replacement.webp';
      return { canceled: false, image: asset };
    },
    deleteImage: async (id) => {
      personalImages = personalImages.filter((asset) => asset.id !== id);
      return { deleted: true, closedOverlays: 0 };
    },
    setFavorite: async (id, favorite) => {
      const asset = personalImages.find((item) => item.id === id) || image;
      asset.favorite = favorite;
      return { id, favorite };
    },
    setOverlayVisible: async (id, visible) => {
      managerOverlays.find((overlay) => overlay.id === id).visible = visible;
    },
    setOverlayClickThrough: async (id, enabled) => {
      managerOverlays.find((overlay) => overlay.id === id).clickThrough = enabled;
    },
    setAllOverlaysVisible: async (visible) => {
      managerOverlays.forEach((overlay) => { overlay.visible = visible; });
    },
    closeManagedOverlay: async (id) => {
      managerOverlays = managerOverlays.filter((overlay) => overlay.id !== id);
    },
    closeAllOverlays: async () => { managerOverlays = []; },
    hideSelector: async () => { calls.push(['hide']); },
    openFloatingImage: async (id, displayId) => {
      calls.push(displayId === undefined ? ['open', id] : ['open', id, displayId]);
      managerOverlays.push({ id: 'overlay-one-uuid', filename: image.filename, visible: true, clickThrough: false });
      return 'overlay-one-uuid';
    },
    replaceOverlay: async (overlayId, imageId) => {
      calls.push(['replace', overlayId, imageId]);
      managerOverlays.find((overlay) => overlay.id === overlayId).filename = secondImage.filename;
    }
  };

  vm.runInNewContext(rendererSource, {
    document,
    window: { floatView, confirm: () => true },
    Option: class { constructor(text, value) { this.text = text; this.value = value; } },
    console
  }, { filename: rendererPath });

  await new Promise((resolve) => setImmediate(resolve));
  const previewPanel = document.querySelector('#preview-panel');
  const confirmation = document.querySelector('#placement-confirmation');
  const previewOverlaySelect = document.querySelector('#preview-overlay-select');
  const imageGrid = document.querySelector('#image-grid');
  const recentGrid = document.querySelector('#recent-grid');
  const overlayList = document.querySelector('#overlay-list');
  const categoryList = document.querySelector('#category-list');
  assert.equal(imageGrid.children.length, 2);
  assert.equal(recentGrid.children.length, 1);

  const firstPreview = imageGrid.children[0].children[0];
  await firstPreview.dispatch('focus');
  let prevented = false;
  await document.dispatch('keydown', { key: 'ArrowRight', preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(document.activeElement.assetId, secondImage.id, 'arrow keys move focus through the asset grid');
  await document.dispatch('keydown', { key: 'Enter', preventDefault() {} });
  assert.equal(previewPanel.hidden, false, 'Enter previews the focused asset');
  assert.equal(document.querySelector('#preview-title').textContent, secondImage.filename);
  await document.querySelector('#cancel-preview').dispatch('click');

  await recentGrid.children[0].dispatch('click');
  assert.equal(previewPanel.hidden, false);
  assert.equal(calls.length, 0, 'recent selection only opens a preview');
  await document.querySelector('#cancel-preview').dispatch('click');
  assert.equal(previewPanel.hidden, true);
  assert.equal(calls.length, 0, 'cancelling the preview does not create an overlay');

  await imageGrid.children[0].children[0].dispatch('click');
  await document.querySelector('#preview-place-button').dispatch('click');
  assert.equal(confirmation.open, true);
  await document.querySelector('#cancel-placement').dispatch('click');
  assert.equal(previewPanel.hidden, false, 'canceling confirmation returns to preview');
  assert.equal(calls.length, 0, 'cancelling confirmation does not create an overlay');

  await document.querySelector('#preview-place-button').dispatch('click');
  await document.querySelector('#confirm-placement').dispatch('click');
  assert.deepEqual(calls, [['open', image.id]]);
  assert.equal(previewPanel.hidden, true);
  assert.equal(confirmation.open, false);
  assert.equal(overlayList.children.length, 1, 'placed overlays appear in the manager');
  assert.equal(overlayList.children[0].dataset.overlayId, 'overlay-one-uuid');

  previewOverlaySelect.value = 'overlay-one-uuid';
  await imageGrid.children[1].children[0].dispatch('click');
  await document.querySelector('#preview-place-button').dispatch('click');
  await document.querySelector('#confirm-placement').dispatch('click');
  assert.deepEqual(calls[1], ['replace', 'overlay-one-uuid', secondImage.id]);
  assert.equal(managerOverlays.length, 1, 'replacing through the selector keeps the existing window');

  managerOverlays.push({ id: 'overlay-two-uuid', filename: image.filename, visible: false, clickThrough: false });
  await document.querySelector('#show-all-overlays').dispatch('click');
  assert.ok(managerOverlays.every((overlay) => overlay.visible), 'Show All reveals every independent overlay');
  await document.querySelector('#hide-all-overlays').dispatch('click');
  assert.ok(managerOverlays.every((overlay) => !overlay.visible), 'Hide All hides every independent overlay');
  await overlayList.children[0].children[1].children[0].dispatch('click');
  assert.equal(managerOverlays.find((overlay) => overlay.id === 'overlay-one-uuid').visible, true);
  assert.equal(managerOverlays.find((overlay) => overlay.id === 'overlay-two-uuid').visible, false);
  await overlayList.children[0].children[1].children[1].dispatch('click');
  assert.equal(managerOverlays.find((overlay) => overlay.id === 'overlay-one-uuid').clickThrough, true);
  await overlayList.children[0].children[1].children[1].dispatch('click');
  assert.equal(managerOverlays.find((overlay) => overlay.id === 'overlay-one-uuid').clickThrough, false);
  await overlayList.children[1].children[1].children[2].dispatch('click');
  assert.deepEqual(managerOverlays.map((overlay) => overlay.id), ['overlay-one-uuid']);
  await document.querySelector('#close-all-overlays').dispatch('click');
  assert.deepEqual(managerOverlays, []);
  assert.equal(overlayList.children.length, 0, 'Close All removes every overlay from the manager');

  await document.dispatch('keydown', { key: 'Escape' });
  assert.deepEqual(
    calls,
    [['open', image.id], ['replace', 'overlay-one-uuid', secondImage.id], ['hide']],
    'Escape hides the selector when no dialog is open'
  );

  personalImages = [
    { id: 'personal:z', filename: 'Zebra.png', category: 'Artwork', source: 'personal', importedAt: '2025-01-01', favorite: false },
    { id: 'personal:a', filename: 'Alpha.png', category: 'Artwork', source: 'personal', importedAt: '2025-02-01', favorite: false }
  ];
  await document.querySelector('#retry-button').dispatch('click');
  await document.querySelector('#personal-tab').dispatch('click');
  document.querySelector('#sort-order').value = 'name';
  await document.querySelector('#sort-order').dispatch('change');
  assert.equal(imageGrid.children[0].children[0].assetId, 'personal:a', 'name sorting is applied to personal images');
  document.querySelector('#sort-order').value = 'date';
  await document.querySelector('#sort-order').dispatch('change');
  assert.equal(imageGrid.children[0].children[0].assetId, 'personal:a', 'date sorting places newer imports first');
  document.querySelector('#sort-order').value = 'name';
  await document.querySelector('#sort-order').dispatch('change');
  await imageGrid.children[0].children[1].children[0].children[1].dispatch('click');
  document.querySelector('#favorites-only').checked = true;
  await document.querySelector('#favorites-only').dispatch('change');
  assert.equal(imageGrid.children.length, 1, 'favorite filtering shows only favorited assets');
  document.querySelector('#favorites-only').checked = false;
  await document.querySelector('#favorites-only').dispatch('change');
  document.querySelector('#search-input').value = 'zebra';
  await document.querySelector('#search-input').dispatch('input');
  assert.equal(imageGrid.children.length, 1, 'search filters personal image names');
  document.querySelector('#search-input').value = '';
  await document.querySelector('#search-input').dispatch('input');

  await document.querySelector('#manage-categories').dispatch('click');
  document.querySelector('#new-category-name').value = 'Campaign';
  await document.querySelector('#create-category-button').dispatch('click');
  assert.ok(personalCategories.includes('Campaign'), 'custom categories can be created from the UI');
  const campaignRow = categoryList.children.find((row) => row.children[0].value === 'Campaign');
  campaignRow.children[0].value = 'Launch';
  await campaignRow.children[1].dispatch('click');
  assert.ok(personalCategories.includes('Launch'), 'custom categories can be renamed from the UI');

  const alphaCard = imageGrid.children.find((card) => card.children[0].assetId === 'personal:a');
  await alphaCard.children[1].children[3].children[0].dispatch('click');
  assert.equal(document.querySelector('#asset-edit-dialog').open, true);
  document.querySelector('#asset-name-input').value = 'Alpha renamed.png';
  document.querySelector('#asset-category-input').value = 'Launch';
  await document.querySelector('#save-asset-edit').dispatch('click');
  assert.equal(personalImages.find((asset) => asset.id === 'personal:a').filename, 'Alpha renamed.png');
  assert.equal(personalImages.find((asset) => asset.id === 'personal:a').category, 'Launch');

  const launchRow = categoryList.children.find((row) => row.children[0].value === 'Launch');
  await launchRow.children[2].dispatch('click');
  assert.equal(personalImages.find((asset) => asset.id === 'personal:a').category, 'Uncategorized');

  const replacedCard = imageGrid.children.find((card) => card.children[0].assetId === 'personal:a');
  await replacedCard.children[1].children[3].children[1].dispatch('click');
  assert.equal(personalImages.find((asset) => asset.id === 'personal:a').filename, 'replacement.webp');
  document.querySelector('#sort-order').value = 'recent';
  await document.querySelector('#sort-order').dispatch('change');
  assert.equal(imageGrid.children[0].children[0].assetId, 'personal:z', 'recent-use sorting puts recent items first');
  const deleteCard = imageGrid.children.find((card) => card.children[0].assetId === 'personal:a');
  await deleteCard.children[1].children[3].children[2].dispatch('click');
  assert.ok(!personalImages.some((asset) => asset.id === 'personal:a'), 'personal images can be deleted after confirmation');

  await document.querySelector('#done-category-manager').dispatch('click');
  await document.querySelector('#builtins-tab').dispatch('click');
  await imageGrid.children[0].children[0].dispatch('click');
  await new Promise((resolve) => setImmediate(resolve));
  assert.match(document.querySelector('#preview-metadata').textContent, /120 × 80 px · Transparency detected/);
  document.querySelector('#preview-display-select').value = '1';
  await document.querySelector('#preview-place-button').dispatch('click');
  await document.querySelector('#confirm-placement').dispatch('click');
  assert.deepEqual(calls[calls.length - 1], ['open', image.id, '1'], 'preview placement passes the selected display to Electron');
});
