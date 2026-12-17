// Загрузчик /r/ и /<токен> (ссылка из QR): CSP ноды не пускает встроенные скрипты, поэтому он отдельным файлом.
(function () {
  var app = document.getElementById('app');
  var s = document.createElement('script');
  s.src = '/r/app.js?v=@STEER_ASSET_VERSION@';
  s.onload = function () {
    if (window.SteerLuci && window.SteerLuci.remote) window.SteerLuci.remote(app);
    else s.onerror();
  };
  s.onerror = function () { app.remove(); document.getElementById('sr-fail').style.display = 'block'; };
  document.head.appendChild(s);
  if ('serviceWorker' in navigator && window.isSecureContext)
    navigator.serviceWorker.register('/r/sw.js', { scope: '/' }).catch(function () {});
})();
