const stageElement = document.querySelector('#stage');
const statusElement = document.querySelector('#status');
const percentageElement = document.querySelector('#percentage');
const progressTrack = document.querySelector('#progress-track');
const progressValue = document.querySelector('#progress-value');
const versionElement = document.querySelector('#version');
const loadingPanel = document.querySelector('#loading-panel');
const errorPanel = document.querySelector('#startup-error');
const errorMessage = document.querySelector('#error-message');

window.floatViewStartup.onProgress((state) => {
  stageElement.textContent = state.stage;
  statusElement.textContent = state.status;
  percentageElement.textContent = `${state.progress}%`;
  progressTrack.setAttribute('aria-valuenow', String(state.progress));
  progressValue.style.width = `${state.progress}%`;
  versionElement.textContent = `FloatView ${state.version}`;
});

window.floatViewStartup.onError((message) => {
  loadingPanel.hidden = true;
  errorPanel.hidden = false;
  errorMessage.textContent = message;
});

document.querySelector('#quit-button').addEventListener('click', () => {
  window.floatViewStartup.quit().catch((error) => {
    errorMessage.textContent = error.message || 'FloatView could not close cleanly.';
  });
});
