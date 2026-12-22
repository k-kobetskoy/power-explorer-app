// PER-230 spike, throwaway. Variant C: a tab strip and one iframe of the app per tab.
(function () {
  const strip = document.getElementById('strip');
  const frames = document.getElementById('frames');
  const tabs = [];
  let active = 0;
  let hideMode = 'visibility';

  function applyHide(frame, hidden) {
    frame.style.visibility = '';
    frame.style.left = '0';
    frame.style.display = '';
    if (!hidden) return;
    if (hideMode === 'visibility') frame.style.visibility = 'hidden';
    else if (hideMode === 'offscreen') frame.style.left = '-20000px';
    else if (hideMode === 'display') frame.style.display = 'none';
  }

  function render() {
    tabs.forEach((t, i) => { applyHide(t.frame, i !== active); t.button.className = i === active ? 'active' : ''; });
  }

  const api = {
    tabs,
    add(id, extra) {
      const frame = document.createElement('iframe');
      frame.src = `./?session=${id}${extra || ''}`;
      frame.dataset.session = id;
      frames.appendChild(frame);
      const button = document.createElement('button');
      button.textContent = `Tab ${id}`;
      button.onclick = () => api.select(tabs.findIndex(t => t.id === id));
      strip.appendChild(button);
      tabs.push({ id, frame, button });
      render();
      return frame;
    },
    select(i) { active = i; render(); },
    setHideMode(mode) { hideMode = mode; render(); },
    close(i) { const [t] = tabs.splice(i, 1); t.frame.remove(); t.button.remove(); if (active >= tabs.length) active = Math.max(0, tabs.length - 1); render(); },
    get active() { return active; }
  };
  window.__shell = api;

  const count = Number(new URLSearchParams(location.search).get('tabs') || 0);
  for (let i = 0; i < count; i++) api.add(String.fromCharCode(97 + i));
})();
