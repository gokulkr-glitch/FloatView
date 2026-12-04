const importButton = document.querySelector('#import-button');
const previewPanel = document.querySelector('#preview-panel');
const emptyImportButton = document.querySelector('#empty-import-button');
const retryButton = document.querySelector('#retry-button');
const loadingState = document.querySelector('#loading-state');
const emptyState = document.querySelector('#empty-state');
const loadErrorState = document.querySelector('#load-error-state');
const imageGrid = document.querySelector('#image-grid');
const imageCount = document.querySelector('#image-count');
const errorNotice = document.querySelector('#error-notice');
const errorMessage = document.querySelector('#error-message');
const categoryFilter = document.querySelector('#category-filter');
const sortOrder = document.querySelector('#sort-order');
const searchInput = document.querySelector('#search-input');
const previewOverlaySelect = document.querySelector('#preview-overlay-select');
const previewDisplaySelect = document.querySelector('#preview-display-select');
const previewMetadata = document.querySelector('#preview-metadata');
const previewDisplayError = document.querySelector('#preview-display-error');
const recentSection = document.querySelector('#recent-section');
const recentGrid = document.querySelector('#recent-grid');
const overlayList = document.querySelector('#overlay-list');
const overlayEmptyState = document.querySelector('#overlay-empty-state');
const overlayCount = document.querySelector('#overlay-count');
const hideAllOverlaysButton = document.querySelector('#hide-all-overlays');
const showAllOverlaysButton = document.querySelector('#show-all-overlays');
const resetOverlayLayoutButton = document.querySelector('#reset-overlay-layout');
const restorePreviousSessionButton = document.querySelector('#restore-previous-session');
const closeAllOverlaysButton = document.querySelector('#close-all-overlays');
const personalTools = document.querySelector('#personal-tools');
const placementConfirmation = document.querySelector('#placement-confirmation');
const previewImage = document.querySelector('#preview-image');
const favoritesOnly = document.querySelector('#favorites-only');
const assetEditDialog = document.querySelector('#asset-edit-dialog');
const assetEditError = document.querySelector('#asset-edit-error');
const categoryManagerDialog = document.querySelector('#category-manager-dialog');
const categoryManagerError = document.querySelector('#category-manager-error');
const categoryList = document.querySelector('#category-list');
const createCategoryButton = document.querySelector('#create-category-button');
const shortcutSettingsDialog = document.querySelector('#shortcut-settings-dialog');
const saveShortcutSettingsButton = document.querySelector('#save-shortcut-settings');

let builtInImages = [];
let personalImages = [];
let categories = { builtin: [], personal: [] };
let currentImages = [];
let visibleImages = [];
let assetButtons = [];
let recentImages = [];
let overlays = [];
let displays = [];
let activeSource = 'builtin';
let selectedPreviewImage;
let selectedAssetId;
let editingImage;

if (document.documentElement && window.floatView.platform) {
  document.documentElement.dataset.platform = window.floatView.platform;
}
document.querySelector('#click-through-recovery-hint').textContent =
  `Fallback click-through recovery: ${formatShortcut('CommandOrControl+Alt+Shift+F10')}. Check shortcut status if unavailable.`;

importButton.addEventListener('click', importImages);
document.querySelector('#open-assets-folder').addEventListener('click', async () => {
  try {
    const error = await window.floatView.openAssetsFolder();
    if (error) throw new Error(error);
  } catch (error) {
    console.error('Unable to open the personal assets folder:', error);
    showError(error.message || 'The personal assets folder could not be opened.');
  }
});
document.querySelector('#minimize-window').addEventListener('click', () => controlSelectorWindow('minimize'));
document.querySelector('#maximize-window').addEventListener('click', () => controlSelectorWindow('toggle-maximize'));
document.querySelector('#close-window').addEventListener('click', () => controlSelectorWindow('close'));
emptyImportButton.addEventListener('click', importImages);
retryButton.addEventListener('click', loadImages);
searchInput.addEventListener('input', renderImages);
categoryFilter.addEventListener('change', () => {
  favoritesOnly.checked = false;
  updateCategoryNavigationSelection(categoryFilter.value);
  renderImages();
});
sortOrder.addEventListener('change', renderImages);
favoritesOnly.addEventListener('change', renderImages);
document.querySelector('#builtins-tab').addEventListener('click', () => setSource('builtin'));
document.querySelector('#personal-tab').addEventListener('click', () => setSource('personal'));
document.querySelector('#close-preview').addEventListener('click', clearPreview);
document.querySelector('#cancel-preview').addEventListener('click', clearPreview);
document.querySelector('#preview-place-button').addEventListener('click', showPlacementConfirmation);
document.querySelector('#cancel-placement').addEventListener('click', () => placementConfirmation.close());
document.querySelector('#confirm-placement').addEventListener('click', placeSelectedImage);
document.querySelector('#shortcut-settings-button').addEventListener('click', openShortcutSettings);
document.querySelector('#close-shortcut-settings').addEventListener('click', () => shortcutSettingsDialog.close());
document.querySelector('#cancel-shortcut-settings').addEventListener('click', () => shortcutSettingsDialog.close());
saveShortcutSettingsButton.addEventListener('click', saveShortcutSettings);
document.querySelector('#quick-switch-enabled').addEventListener('change', updateQuickSwitchControls);
document.querySelector('#manage-categories').addEventListener('click', openCategoryManager);
document.querySelector('#close-category-manager').addEventListener('click', () => categoryManagerDialog.close());
document.querySelector('#done-category-manager').addEventListener('click', () => categoryManagerDialog.close());
createCategoryButton.addEventListener('click', createCategory);
document.querySelector('#close-asset-edit').addEventListener('click', () => assetEditDialog.close());
document.querySelector('#cancel-asset-edit').addEventListener('click', () => assetEditDialog.close());
document.querySelector('#save-asset-edit').addEventListener('click', saveAssetEdit);
hideAllOverlaysButton.addEventListener('click', () => runOverlayManagerAction(
  () => window.floatView.setAllOverlaysVisible(false)
));
showAllOverlaysButton.addEventListener('click', () => runOverlayManagerAction(
  () => window.floatView.setAllOverlaysVisible(true)
));
resetOverlayLayoutButton.addEventListener('click', () => runOverlayManagerAction(
  () => window.floatView.resetOverlayLayout()
));
restorePreviousSessionButton.addEventListener('click', () => {
  if (overlays.length > 0 && !window.confirm('Restore the previous session and replace the currently open overlays?')) return;
  runOverlayManagerAction(() => window.floatView.restorePreviousSession());
});
closeAllOverlaysButton.addEventListener('click', () => runOverlayManagerAction(
  () => window.floatView.closeAllOverlays()
));
document.addEventListener('keydown', handleSelectorKeyboard);
document.querySelector('#dismiss-error').addEventListener('click', () => {
  errorNotice.hidden = true;
});
if (typeof window.floatView.onSelectorShown === 'function') {
  window.floatView.onSelectorShown(async () => {
    searchInput.focus();
    try {
      const data = await window.floatView.getShortcutSettings();
      updateToggleShortcutLabel(data.settings.toggleSelector);
    } catch (error) {
      console.error('Unable to refresh the selector shortcut:', error);
    }
  });
}
if (typeof window.floatView.onPreferencesRequested === 'function') {
  window.floatView.onPreferencesRequested(openShortcutSettings);
}
if (typeof window.floatView.onOverlaysChanged === 'function') {
  window.floatView.onOverlaysChanged((updatedOverlays) => {
    overlays = updatedOverlays;
    renderOverlayTargets();
  });
}
if (typeof window.floatView.onSelectorMaximizedChanged === 'function') {
  window.floatView.onSelectorMaximizedChanged(updateMaximizeButton);
}

loadImages();

async function loadImages() {
  setView('loading');
  try {
    const [builtIns, personal, recent, activeOverlays, imageCategories, previousSession, availableDisplays] = await Promise.all([
      window.floatView.getBuiltInImages(),
      window.floatView.getImages(),
      window.floatView.getRecentImages(),
      window.floatView.getOverlays(),
      window.floatView.getCategories(),
      window.floatView.getPreviousSession(),
      window.floatView.getDisplays()
    ]);
    builtInImages = builtIns;
    personalImages = personal;
    recentImages = recent;
    overlays = activeOverlays;
    categories = imageCategories;
    displays = availableDisplays;
    setSource(activeSource);
    renderRecentImages();
    renderOverlayTargets();
    updatePreviousSessionButton(previousSession);
    populatePreviewDisplays(displays);
  } catch (error) {
    console.error('Unable to load the image library:', error);
    document.querySelector('#load-error-message').textContent = error.message || 'Check your application data and try again.';
    setView('load-error');
  } finally {
    if (typeof window.floatView.selectorReady === 'function') {
      try {
        await window.floatView.selectorReady();
      } catch (error) {
        console.error('Unable to finish application startup:', error);
      }
    }
  }
}

function updatePreviousSessionButton(session) {
  restorePreviousSessionButton.disabled = !session.available;
  restorePreviousSessionButton.textContent = session.available
    ? `Restore previous session (${session.count})`
    : 'Restore previous session';
}

async function refreshRecentAndOverlays() {
  try {
    [recentImages, overlays] = await Promise.all([
      window.floatView.getRecentImages(),
      window.floatView.getOverlays()
    ]);
    renderImages();
    renderRecentImages();
    renderOverlayTargets();
  } catch (error) {
    console.error('Unable to refresh overlay status:', error);
    showError(error.message || 'Overlay status could not be refreshed.');
  }
}

async function importImages() {
  setImporting(true);
  errorNotice.hidden = true;
  try {
    const category = document.querySelector('#import-category').value.trim();
    const result = await window.floatView.importImages(category);
    if (result.canceled) return;
    if (result.errors.length > 0) showError(result.errors.join(' '));
    await loadImages();
    setSource('personal');
  } catch (error) {
    console.error('Unable to import images:', error);
    showError(error.message || 'The selected images could not be imported.');
  } finally {
    setImporting(false);
  }
}

function setSource(source) {
  activeSource = source;
  currentImages = source === 'builtin' ? builtInImages : personalImages;
  document.querySelector('#builtins-tab').classList.toggle('is-active', source === 'builtin');
  document.querySelector('#personal-tab').classList.toggle('is-active', source === 'personal');
  document.querySelector('#builtins-tab').setAttribute('aria-selected', String(source === 'builtin'));
  document.querySelector('#personal-tab').setAttribute('aria-selected', String(source === 'personal'));
  document.querySelector('#collection-title').textContent = source === 'builtin' ? 'Built-in assets' : 'My images';
  personalTools.hidden = source !== 'personal';
  updateCategoryOptions();
  updateCategoryNavigation();
  renderImages();
}

function updateCategoryOptions() {
  const previousCategory = categoryFilter.value;
  const sourceCategories = categories[activeSource];
  categoryFilter.replaceChildren(new Option('All categories', 'all'));
  for (const category of sourceCategories) categoryFilter.add(new Option(category, category));
  categoryFilter.value = sourceCategories.includes(previousCategory) ? previousCategory : 'all';
}

function updateCategoryNavigation() {
  const navigation = document.querySelector('#category-navigation');
  const categoriesForSource = categories[activeSource];
  const entries = [
    { category: 'all', label: 'All Assets', icon: '▦' },
    ...categoriesForSource.map((category) => ({
      category,
      label: category,
      icon: category === 'Logos' ? '◉' : category === 'Watermarks' ? '♙' : category === 'Icons' ? '⌘' : category === 'Graphics' ? '⚒' : '▧'
    })),
    { category: 'favorites', label: 'Favorites', icon: '♡' }
  ];
  navigation.replaceChildren(...entries.map((entry) => {
    const button = document.createElement('button');
    button.className = 'category-link';
    button.type = 'button';
    button.dataset.category = entry.category;
    const icon = document.createElement('span');
    icon.className = 'nav-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = entry.icon;
    const label = document.createElement('span');
    label.textContent = entry.label;
    button.append(icon, label);
    button.addEventListener('click', () => {
      favoritesOnly.checked = entry.category === 'favorites';
      categoryFilter.value = entry.category === 'favorites' ? 'all' : entry.category;
      updateCategoryNavigationSelection(entry.category);
      renderImages();
    });
    return button;
  }));
  updateCategoryNavigationSelection(favoritesOnly.checked ? 'favorites' : categoryFilter.value || 'all');
}

function updateCategoryNavigationSelection(category) {
  const navigation = document.querySelector('#category-navigation');
  for (const button of navigation.children) {
    const active = button.dataset.category === category;
    button.classList.toggle('is-active', active);
    if (active) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
}

function renderImages() {
  const query = searchInput.value.trim().toLocaleLowerCase();
  const category = categoryFilter.value;
  const recentOrder = new Map(recentImages.map((image, index) => [image.id, index]));
  const matchingImages = currentImages.filter((image) => (
    (category === 'all' || image.category === category) &&
    (!favoritesOnly.checked || image.favorite) &&
    `${image.filename} ${image.category}`.toLocaleLowerCase().includes(query)
  ));
  const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
  const sorting = sortOrder.value || 'name';
  visibleImages = matchingImages.sort((left, right) => {
    if (sorting === 'date') {
      const dateDifference = (Date.parse(right.importedAt || '') || 0) - (Date.parse(left.importedAt || '') || 0);
      if (dateDifference !== 0) return dateDifference;
    } else if (sorting === 'recent') {
      const leftRecent = recentOrder.has(left.id) ? recentOrder.get(left.id) : Number.MAX_SAFE_INTEGER;
      const rightRecent = recentOrder.has(right.id) ? recentOrder.get(right.id) : Number.MAX_SAFE_INTEGER;
      if (leftRecent !== rightRecent) return leftRecent - rightRecent;
    }
    return collator.compare(left.filename, right.filename);
  });
  if (!visibleImages.some((image) => image.id === selectedAssetId)) {
    selectedAssetId = visibleImages.length > 0 ? visibleImages[0].id : undefined;
  }
  assetButtons = [];
  imageCount.textContent = visibleImages.length.toString();
  imageGrid.replaceChildren(...visibleImages.map(createImageCard));
  for (const card of imageGrid.children) {
    card.classList.toggle('is-selected', Boolean(selectedPreviewImage && card.dataset.assetId === selectedPreviewImage.id));
  }
  setView(visibleImages.length === 0 ? 'empty' : 'grid');
  document.querySelector('#empty-state h3').textContent = currentImages.length === 0
    ? (activeSource === 'personal' ? 'Your personal library is empty' : 'No built-in assets found')
    : 'No matching images';
  document.querySelector('#empty-state p').textContent = currentImages.length === 0
    ? 'Import a few images to keep them ready for your desktop.'
    : 'Try a different search or category.';
  emptyImportButton.hidden = activeSource !== 'personal' || currentImages.length !== 0;
}

function createImageCard(image, index) {
  const card = document.createElement('article');
  card.className = 'image-card';
  card.dataset.assetId = image.id;

  const preview = document.createElement('button');
  preview.className = 'image-preview';
  preview.type = 'button';
  preview.tabIndex = image.id === selectedAssetId ? 0 : -1;
  preview.assetId = image.id;
  preview.title = `Open ${image.filename} as an overlay`;
  preview.setAttribute('aria-label', `Open ${image.filename} as a floating overlay`);
  const thumbnail = document.createElement('img');
  thumbnail.src = image.src;
  thumbnail.alt = '';
  thumbnail.loading = 'lazy';
  thumbnail.addEventListener('error', () => preview.classList.add('preview-error'));
  preview.append(thumbnail);
  preview.addEventListener('focus', () => {
    selectedAssetId = image.id;
    updateGridSelection(index);
  });
  preview.addEventListener('click', () => {
    selectedAssetId = image.id;
    showPreview(image);
  });
  assetButtons.push(preview);

  const details = document.createElement('div');
  details.className = 'card-details';
  const nameRow = document.createElement('div');
  nameRow.className = 'card-name-row';
  const filename = document.createElement('span');
  filename.className = 'filename';
  filename.textContent = image.filename;
  filename.title = image.filename;
  const favoriteButton = document.createElement('button');
  favoriteButton.className = 'favorite-button';
  favoriteButton.type = 'button';
  favoriteButton.textContent = image.favorite ? '★' : '☆';
  favoriteButton.title = image.favorite ? 'Remove from favorites' : 'Add to favorites';
  favoriteButton.setAttribute('aria-label', favoriteButton.title);
  favoriteButton.setAttribute('aria-pressed', String(Boolean(image.favorite)));
  favoriteButton.addEventListener('click', async () => {
    try {
      const result = await window.floatView.setFavorite(image.id, !image.favorite);
      image.favorite = result.favorite;
      renderImages();
    } catch (error) {
      console.error('Unable to update favorite:', error);
      showError(error.message || 'The favorite setting could not be saved.');
    }
  });
  nameRow.append(filename, favoriteButton);
  const category = document.createElement('span');
  category.className = 'image-category';
  category.textContent = image.category;
  const openButton = document.createElement('button');
  openButton.className = 'open-button';
  openButton.type = 'button';
  openButton.textContent = 'Preview image';
  openButton.addEventListener('click', () => showPreview(image));
  details.append(nameRow, category, openButton);
  if (image.source === 'personal') {
    const actions = document.createElement('div');
    actions.className = 'asset-card-actions';
    const editButton = document.createElement('button');
    editButton.className = 'asset-action-button';
    editButton.type = 'button';
    editButton.textContent = 'Edit';
    editButton.setAttribute('aria-label', `Rename or recategorize ${image.filename}`);
    editButton.addEventListener('click', () => openAssetEditor(image));
    const replaceButton = document.createElement('button');
    replaceButton.className = 'asset-action-button';
    replaceButton.type = 'button';
    replaceButton.textContent = 'Replace';
    replaceButton.setAttribute('aria-label', `Replace ${image.filename}`);
    replaceButton.addEventListener('click', () => replacePersonalImage(image));
    const deleteButton = document.createElement('button');
    deleteButton.className = 'asset-action-button asset-delete-button';
    deleteButton.type = 'button';
    deleteButton.textContent = 'Delete';
    deleteButton.setAttribute('aria-label', `Delete ${image.filename}`);
    deleteButton.addEventListener('click', () => deletePersonalImage(image));
    actions.append(editButton, replaceButton, deleteButton);
    details.append(actions);
  }
  card.append(preview, details);
  return card;
}

function populatePreviewDisplays(availableDisplays) {
  const selectedDisplay = previewDisplaySelect.value;
  previewDisplayError.hidden = true;
  previewDisplaySelect.replaceChildren(new Option('Default display', ''));
  for (const display of availableDisplays) {
    const scale = Number.isFinite(display.scaleFactor) ? ` · ${Math.round(display.scaleFactor * 100)}%` : '';
    previewDisplaySelect.add(new Option(`${display.label}${scale}`, String(display.id)));
  }
  previewDisplaySelect.value = availableDisplays.some((display) => String(display.id) === selectedDisplay)
    ? selectedDisplay
    : '';
}

function openAssetEditor(image) {
  editingImage = image;
  assetEditError.hidden = true;
  document.querySelector('#asset-name-input').value = image.filename;
  const categorySelect = document.querySelector('#asset-category-input');
  categorySelect.replaceChildren(...categories.personal.map((category) => new Option(category, category)));
  categorySelect.value = image.category;
  assetEditDialog.showModal();
}

async function saveAssetEdit() {
  if (!editingImage) return;
  const saveButton = document.querySelector('#save-asset-edit');
  saveButton.disabled = true;
  try {
    await window.floatView.updateImage(editingImage.id, {
      name: document.querySelector('#asset-name-input').value,
      category: document.querySelector('#asset-category-input').value
    });
    assetEditDialog.close();
    await loadImages();
  } catch (error) {
    console.error('Unable to update image details:', error);
    assetEditError.textContent = error.message || 'Image changes could not be saved.';
    assetEditError.hidden = false;
  } finally {
    saveButton.disabled = false;
  }
}

async function replacePersonalImage(image) {
  try {
    const result = await window.floatView.replaceImage(image.id);
    if (result.canceled) return;
    await loadImages();
    if (result.warning) showError(result.warning);
  } catch (error) {
    console.error('Unable to replace image:', error);
    showError(error.message || 'The image could not be replaced.');
  }
}

async function deletePersonalImage(image) {
  if (!window.confirm(`Delete "${image.filename}" from My images? Any active overlays using it will also close.`)) return;
  try {
    const result = await window.floatView.deleteImage(image.id);
    await loadImages();
    if (result.warning) showError(result.warning);
  } catch (error) {
    console.error('Unable to delete image:', error);
    showError(error.message || 'The image could not be deleted.');
  }
}

function openCategoryManager() {
  categoryManagerError.hidden = true;
  renderCategoryManager();
  categoryManagerDialog.showModal();
  document.querySelector('#new-category-name').focus();
}

function renderCategoryManager() {
  categoryList.replaceChildren(...categories.personal.map((category) => {
    const row = document.createElement('div');
    row.className = 'category-row';
    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.value = category;
    nameInput.maxLength = 40;
    nameInput.setAttribute('aria-label', `Category name: ${category}`);
    const isDefault = category === 'Uncategorized';
    nameInput.disabled = isDefault;

    const saveButton = document.createElement('button');
    saveButton.className = 'overlay-action-button';
    saveButton.type = 'button';
    saveButton.textContent = 'Rename';
    saveButton.disabled = isDefault;
    saveButton.setAttribute('aria-label', `Rename category ${category}`);
    saveButton.addEventListener('click', () => renameManagedCategory(category, nameInput.value));

    const deleteButton = document.createElement('button');
    deleteButton.className = 'overlay-action-button asset-delete-button';
    deleteButton.type = 'button';
    deleteButton.textContent = 'Delete';
    deleteButton.disabled = isDefault;
    deleteButton.setAttribute('aria-label', `Delete category ${category}`);
    deleteButton.addEventListener('click', () => deleteManagedCategory(category));
    row.append(nameInput, saveButton, deleteButton);
    return row;
  }));
}

async function createCategory() {
  createCategoryButton.disabled = true;
  try {
    await window.floatView.createCategory(document.querySelector('#new-category-name').value);
    categoryManagerError.hidden = true;
    document.querySelector('#new-category-name').value = '';
    await loadImages();
    renderCategoryManager();
  } catch (error) {
    console.error('Unable to create category:', error);
    showCategoryError(error.message || 'The category could not be created.');
  } finally {
    createCategoryButton.disabled = false;
  }
}

async function renameManagedCategory(currentName, newName) {
  if (newName.trim() === currentName) return;
  try {
    await window.floatView.renameCategory(currentName, newName);
    categoryManagerError.hidden = true;
    if (document.querySelector('#import-category').value === currentName) {
      document.querySelector('#import-category').value = newName.trim();
    }
    await loadImages();
    renderCategoryManager();
  } catch (error) {
    console.error('Unable to rename category:', error);
    showCategoryError(error.message || 'The category could not be renamed.');
  }
}

async function deleteManagedCategory(category) {
  if (!window.confirm(`Delete "${category}"? Images in this category will move to Uncategorized.`)) return;
  try {
    await window.floatView.deleteCategory(category);
    categoryManagerError.hidden = true;
    if (document.querySelector('#import-category').value === category) {
      document.querySelector('#import-category').value = 'Uncategorized';
    }
    await loadImages();
    renderCategoryManager();
  } catch (error) {
    console.error('Unable to delete category:', error);
    showCategoryError(error.message || 'The category could not be deleted.');
  }
}

function showCategoryError(message) {
  categoryManagerError.textContent = message;
  categoryManagerError.hidden = false;
}

function updateGridSelection(index) {
  assetButtons.forEach((button, buttonIndex) => {
    button.tabIndex = buttonIndex === index ? 0 : -1;
    button.classList.toggle('is-keyboard-selected', buttonIndex === index);
  });
}

function handleSelectorKeyboard(event) {
  if (event.key === 'Escape') {
    if (
      placementConfirmation.open ||
      shortcutSettingsDialog.open ||
      assetEditDialog.open ||
      categoryManagerDialog.open
    ) return;
    if (!previewPanel.hidden) {
      clearPreview();
      return;
    }
    window.floatView.hideSelector().catch((error) => {
      console.error('Unable to hide the selector:', error);
      showError(error.message || 'The selector could not be hidden.');
    });
    return;
  }
  if (
    !previewPanel.hidden ||
    placementConfirmation.open ||
    shortcutSettingsDialog.open ||
    assetEditDialog.open ||
    categoryManagerDialog.open
  ) return;
  const currentIndex = assetButtons.indexOf(document.activeElement);
  if (currentIndex === -1) return;

  if (event.key === 'Enter') {
    event.preventDefault();
    showPreview(visibleImages[currentIndex]);
    return;
  }
  let nextIndex = currentIndex;
  if (event.key === 'ArrowLeft') nextIndex -= 1;
  else if (event.key === 'ArrowRight') nextIndex += 1;
  else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
    let columns = 1;
    if (typeof window.getComputedStyle === 'function') {
      const gridColumns = window.getComputedStyle(imageGrid).gridTemplateColumns;
      if (gridColumns) columns = gridColumns.split(' ').length;
    }
    nextIndex += event.key === 'ArrowDown' ? columns : -columns;
  } else if (event.key === 'Home') nextIndex = 0;
  else if (event.key === 'End') nextIndex = assetButtons.length - 1;
  else return;

  event.preventDefault();
  nextIndex = Math.max(0, Math.min(assetButtons.length - 1, nextIndex));
  const nextImage = visibleImages[nextIndex];
  if (!nextImage || nextIndex === currentIndex) return;
  selectedAssetId = nextImage.id;
  updateGridSelection(nextIndex);
  assetButtons[nextIndex].focus();
}

async function openShortcutSettings() {
  try {
    const data = await window.floatView.getShortcutSettings();
    const fields = {
      toggleSelector: '#shortcut-toggle-selector',
      nextImage: '#shortcut-next-image',
      previousImage: '#shortcut-previous-image',
      toggleClickThrough: '#shortcut-click-through'
    };
    for (const [key, selector] of Object.entries(fields)) {
      const select = document.querySelector(selector);
      select.replaceChildren(...data.choices[key].map((choice) => new Option(choice.label, choice.accelerator)));
      select.value = data.settings[key];
    }
    document.querySelector('#quick-switch-enabled').checked = data.settings.quickSwitchEnabled;
    updateQuickSwitchControls();
    updateShortcutStatus(data.conflicts);
    shortcutSettingsDialog.showModal();
  } catch (error) {
    console.error('Unable to load shortcut settings:', error);
    showError(error.message || 'Shortcut settings could not be loaded.');
  }
}

async function saveShortcutSettings() {
  const settings = {
    toggleSelector: document.querySelector('#shortcut-toggle-selector').value,
    nextImage: document.querySelector('#shortcut-next-image').value,
    previousImage: document.querySelector('#shortcut-previous-image').value,
    toggleClickThrough: document.querySelector('#shortcut-click-through').value,
    quickSwitchEnabled: document.querySelector('#quick-switch-enabled').checked
  };
  saveShortcutSettingsButton.disabled = true;
  try {
    const result = await window.floatView.updateShortcutSettings(settings);
    updateShortcutStatus(result.conflicts);
    updateToggleShortcutLabel(result.settings.toggleSelector);
    shortcutSettingsDialog.close();
  } catch (error) {
    console.error('Unable to save shortcut settings:', error);
    document.querySelector('#shortcut-status').textContent = error.message || 'Shortcut settings could not be saved.';
  } finally {
    saveShortcutSettingsButton.disabled = false;
  }
}

function updateQuickSwitchControls() {
  const enabled = document.querySelector('#quick-switch-enabled').checked;
  document.querySelector('#shortcut-next-image').disabled = !enabled;
  document.querySelector('#shortcut-previous-image').disabled = !enabled;
}

function updateShortcutStatus(conflicts) {
  const entries = Object.entries(conflicts || {});
  document.querySelector('#shortcut-status').textContent = entries.length === 0
    ? 'Shortcuts are registered. If an application uses the same shortcut, choose another combination.'
    : `Unavailable shortcuts: ${entries.map(([key, accelerator]) => `${key === 'recoveryClickThrough' ? 'Click-through recovery' : key} (${formatShortcut(accelerator)})`).join(', ')}.`;
}

function formatShortcut(accelerator) {
  const isMac = window.floatView.platform === 'darwin';
  return accelerator
    .replace(/^CommandOrControl/, isMac ? 'Command' : 'Ctrl')
    .replace(/\bAlt\b/g, isMac ? 'Option' : 'Alt')
    .replace(/\+/g, ' + ');
}

function updateToggleShortcutLabel(accelerator) {
  document.querySelector('#sidebar-toggle-shortcut').textContent = formatShortcut(accelerator);
}

async function controlSelectorWindow(action) {
  try {
    const state = await window.floatView.controlSelectorWindow(action);
    updateMaximizeButton(state.maximized);
  } catch (error) {
    console.error(`Unable to ${action} the selector window:`, error);
    showError(error.message || 'The selector window could not be updated.');
  }
}

function updateMaximizeButton(maximized) {
  const button = document.querySelector('#maximize-window');
  button.title = maximized ? 'Restore' : 'Maximize';
  button.setAttribute('aria-label', maximized ? 'Restore' : 'Maximize');
  button.setAttribute('aria-pressed', String(maximized));
}

function showPreview(image) {
  selectedPreviewImage = image;
  previewPanel.hidden = false;
  document.querySelector('#preview-title').textContent = image.filename;
  document.querySelector('#preview-category').textContent = `${image.category} · ${image.source === 'builtin' ? 'Built-in asset' : 'My image'}`;
  previewImage.alt = image.filename;
  previewImage.src = image.src;
  previewMetadata.textContent = 'Reading image dimensions and transparency…';
  populatePreviewDisplays(displays);
  for (const card of imageGrid.children) {
    card.classList.toggle('is-selected', card.dataset.assetId === image.id);
  }
  window.floatView.getDisplays().then((availableDisplays) => {
    displays = availableDisplays;
    if (!previewPanel.hidden && selectedPreviewImage && selectedPreviewImage.id === image.id) {
      populatePreviewDisplays(displays);
    }
  }).catch((error) => {
    console.error('Unable to refresh connected displays:', error);
    previewDisplayError.textContent = error.message || 'The connected displays could not be loaded.';
    previewDisplayError.hidden = false;
  });
  window.floatView.getImageDetails(image.id).then((details) => {
    if (!selectedPreviewImage || selectedPreviewImage.id !== image.id) return;
    const transparency = details.hasTransparency ? 'Transparency detected' : 'No transparency';
    previewMetadata.textContent = `${details.width} × ${details.height} px · ${transparency}`;
  }).catch((error) => {
    console.error('Unable to read image preview details:', error);
    if (selectedPreviewImage && selectedPreviewImage.id === image.id) {
      previewMetadata.textContent = `Image details are unavailable: ${error.message || 'Unknown image error.'}`;
    }
  });
}

function clearPreview() {
  selectedPreviewImage = undefined;
  previewPanel.hidden = true;
  for (const card of imageGrid.children) card.classList.remove('is-selected');
}

function renderRecentImages() {
  recentGrid.replaceChildren(...recentImages.slice(0, 6).map((image) => {
    const button = document.createElement('button');
    button.className = 'recent-card';
    button.type = 'button';
    button.title = `Preview ${image.filename}`;
    const thumbnail = document.createElement('img');
    thumbnail.src = image.src;
    thumbnail.alt = '';
    const label = document.createElement('span');
    label.textContent = image.filename;
    button.append(thumbnail, label);
    button.addEventListener('click', () => showPreview(image));
    return button;
  }));
  recentSection.hidden = recentImages.length === 0;
}

function renderOverlayTargets() {
  previewOverlaySelect.replaceChildren(new Option('Create a new overlay', ''));
  for (const overlay of overlays) {
    const state = overlay.visible ? '' : ' (hidden)';
    previewOverlaySelect.add(new Option(
      `Replace: ${overlay.filename} · Overlay ${overlay.id.slice(0, 8)}${state}`,
      overlay.id
    ));
  }
  renderOverlayManager();
}

function renderOverlayManager() {
  overlayCount.textContent = overlays.length.toString();
  overlayEmptyState.hidden = overlays.length !== 0;
  hideAllOverlaysButton.disabled = overlays.length === 0;
  showAllOverlaysButton.disabled = overlays.length === 0;
  closeAllOverlaysButton.disabled = overlays.length === 0;
  overlayList.replaceChildren(...overlays.map((overlay) => {
    const row = document.createElement('article');
    row.className = 'overlay-row';
    row.dataset.overlayId = overlay.id;

    const details = document.createElement('div');
    details.className = 'overlay-row-details';
    const title = document.createElement('span');
    title.className = 'overlay-row-title';
    title.textContent = overlay.filename;
    title.title = overlay.filename;
    const identifier = document.createElement('span');
    identifier.className = 'overlay-row-id';
    identifier.textContent = `Overlay ${overlay.id.slice(0, 8)} · ${overlay.visible ? 'Visible' : 'Hidden'} · ${overlay.displayLabel || 'Display unavailable'}`;
    details.append(title, identifier);

    const actions = document.createElement('div');
    actions.className = 'overlay-row-actions';
    const visibilityButton = document.createElement('button');
    visibilityButton.className = 'overlay-action-button';
    visibilityButton.type = 'button';
    visibilityButton.textContent = overlay.visible ? 'Hide' : 'Show';
    visibilityButton.setAttribute(
      'aria-label',
      `${overlay.visible ? 'Hide' : 'Show'} overlay ${overlay.id.slice(0, 8)}`
    );
    visibilityButton.addEventListener('click', () => runOverlayManagerAction(
      () => window.floatView.setOverlayVisible(overlay.id, !overlay.visible)
    ));

    const clickThroughButton = document.createElement('button');
    clickThroughButton.className = 'overlay-action-button';
    clickThroughButton.type = 'button';
    clickThroughButton.textContent = overlay.clickThrough ? 'Click-through on' : 'Click-through off';
    clickThroughButton.setAttribute(
      'aria-label',
      `${overlay.clickThrough ? 'Disable' : 'Enable'} click-through for overlay ${overlay.id.slice(0, 8)}`
    );
    clickThroughButton.setAttribute('aria-pressed', String(Boolean(overlay.clickThrough)));
    clickThroughButton.addEventListener('click', () => runOverlayManagerAction(
      () => window.floatView.setOverlayClickThrough(overlay.id, !overlay.clickThrough)
    ));

    const closeButton = document.createElement('button');
    closeButton.className = 'overlay-action-button overlay-close-button';
    closeButton.type = 'button';
    closeButton.textContent = 'Close';
    closeButton.setAttribute('aria-label', `Close overlay ${overlay.id.slice(0, 8)}`);
    closeButton.addEventListener('click', () => runOverlayManagerAction(
      () => window.floatView.closeManagedOverlay(overlay.id)
    ));
    actions.append(visibilityButton, clickThroughButton, closeButton);
    row.append(details, actions);
    return row;
  }));
}

async function runOverlayManagerAction(action) {
  try {
    await action();
    overlays = await window.floatView.getOverlays();
    renderOverlayTargets();
  } catch (error) {
    console.error('Unable to manage overlays:', error);
    showError(error.message || 'The overlay list could not be updated.');
  }
}

function showPlacementConfirmation() {
  if (!selectedPreviewImage) return;
  const targetId = previewOverlaySelect.value;
  const target = overlays.find((overlay) => overlay.id === targetId);
  const displayId = previewDisplaySelect.value;
  const display = displays.find((item) => String(item.id) === displayId);
  const destination = display ? ` on ${display.label}` : '';
  document.querySelector('#confirmation-message').textContent = target
    ? `Replace overlay ${target.id.slice(0, 8)} ("${target.filename}") with "${selectedPreviewImage.filename}"?${target.visible ? '' : ' It will remain hidden.'}`
    : `Place "${selectedPreviewImage.filename}" as a new floating overlay${destination}?`;
  placementConfirmation.showModal();
}

async function placeSelectedImage() {
  const image = selectedPreviewImage;
  if (!image) return;
  const targetId = previewOverlaySelect.value;
  try {
    if (targetId) await window.floatView.replaceOverlay(targetId, image.id);
    else await window.floatView.openFloatingImage(image.id, previewDisplaySelect.value || undefined);
    placementConfirmation.close();
    clearPreview();
    await refreshRecentAndOverlays();
  } catch (error) {
    console.error('Unable to place image on screen:', error);
    placementConfirmation.close();
    showError(error.message || 'The image could not be placed on screen.');
  }
}

function setView(view) {
  loadingState.hidden = view !== 'loading';
  emptyState.hidden = view !== 'empty';
  loadErrorState.hidden = view !== 'load-error';
  imageGrid.hidden = view !== 'grid';
}

function setImporting(importing) {
  importButton.disabled = importing;
  emptyImportButton.disabled = importing;
  importButton.classList.toggle('is-loading', importing);
}

function showError(message) {
  errorMessage.textContent = message;
  errorNotice.hidden = false;
}
