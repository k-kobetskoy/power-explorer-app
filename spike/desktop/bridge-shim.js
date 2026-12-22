// PER-230 spike, throwaway. A frame has no preload, so it borrows the bridge of the top frame (variant C).
(function () {
  window.__sessionId = new URLSearchParams(location.search).get('session');
  try {
    if (window.parent !== window && !window.electron && window.parent.electron) {
      window.electron = window.parent.electron;
    }
  } catch (error) {
    window.__shimError = String(error);
  }
})();
