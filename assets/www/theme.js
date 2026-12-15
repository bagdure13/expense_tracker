// Appearance is saved on each device. Loaded in <head> so the right colours show immediately.
(() => {
  const THEMES = [
    { id: 'emerald', name: 'Emerald', swatch: '#1a7f37' },
    { id: 'violet', name: 'Violet', swatch: '#5b4ce6' },
    { id: 'ocean', name: 'Ocean', swatch: '#1668d6' },
    { id: 'sunset', name: 'Sunset', swatch: '#c2480c' },
    { id: 'rose', name: 'Rose', swatch: '#c92a68' },
    { id: 'graphite', name: 'Graphite', swatch: '#3f4a5c' },
  ];
  const MODES = ['light', 'dark', 'auto'];
  const TEXT_SIZES = ['small', 'normal', 'large', 'xlarge'];
  const systemDark = matchMedia('(prefers-color-scheme: dark)');
  const read = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
  const state = {
    mode: MODES.includes(read('mode')) ? read('mode') : 'auto',
    size: TEXT_SIZES.includes(read('size')) ? read('size') : 'normal',
    color: THEMES.some((t) => t.id === read('color')) ? read('color') : 'emerald',
  };

  function apply() {
    const root = document.documentElement;
    root.dataset.mode = state.mode === 'auto' ? (systemDark.matches ? 'dark' : 'light') : state.mode;
    root.dataset.color = state.color;
    root.dataset.size = state.size;
    const bar = root.dataset.mode === 'dark' ? '#0f1017' : THEMES.find((t) => t.id === state.color).swatch;
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', bar);
    dispatchEvent(new Event('themechange'));
  }
  function set(key, value) {
    state[key] = value;
    try { localStorage.setItem(key, value); } catch { /* still applies until the app is closed */ }
    apply();
  }
  systemDark.addEventListener('change', apply);
  window.appTheme = { THEMES, state, set };
  apply();
})();
