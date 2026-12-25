// Picks the theme: the choice saved in this browser, or the one of the system. It is a file of its
// own, because the server allows no inline scripts. src/lib/theme.ts calls `applyTheme` later on.
(function () {
  var light = matchMedia('(prefers-color-scheme: light)');
  window.applyTheme = function () {
    var saved = null;
    try {
      saved = localStorage.getItem('evdnt-theme');
    } catch (error) {
      // Storage can be blocked. Then the system decides.
    }
    var isLight = saved === 'light' || (saved !== 'dark' && light.matches);
    document.documentElement.classList.toggle('light', isLight);
    document.documentElement.classList.toggle('dark', !isLight);
  };
  window.applyTheme();
  light.addEventListener('change', window.applyTheme);
  // Another tab of the dashboard changed it.
  addEventListener('storage', window.applyTheme);
})();
