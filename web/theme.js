// Applies the saved theme before the page paints. "system" (the default) sets nothing, so the page follows the device.
(function () {
  var t = null; try { t = localStorage.getItem('theme'); } catch (e) {}
  if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t);
})();
