// Runs first, before the page draws (kept out of main.html so the page can forbid inline scripts).
// github.io is only the public link: open the app on the team server itself, so the browser
// talks to one site (no "access devices on your local network" prompt when Tailscale is on).
localStorage.removeItem('api');
if (location.hostname.endsWith('.github.io'))
  location.replace('https://zimaos-1.tail78c82d.ts.net/main.html' + location.hash);
// Theme and language before first paint (no flash).
(function () {
  var m = localStorage.getItem('sap_theme_mode') || 'light';
  if (m === 'system') m = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', m);
  var a = localStorage.getItem('sap_accent');
  if (a && /^#[0-9a-f]{6}$/i.test(a)) document.documentElement.style.setProperty('--accent-base', a);
  var l = localStorage.getItem('sap_lang') || ((navigator.language || '').toLowerCase().startsWith('zh') ? 'zh' : 'en');
  document.documentElement.lang = l === 'zh' ? 'zh-CN' : 'en';
})();
