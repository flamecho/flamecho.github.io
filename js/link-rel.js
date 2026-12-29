/* 新窗口链接统一补 noopener，除本站下载外同时补 noreferrer。
 * 现代浏览器已对 target="_blank" 隐式加 noopener（2018+），这里显式补齐，兼容老内核。
 * 三类时机都要覆盖：首次加载 / PJAX 换页 / 动态插入的链接（如主题的分享按钮）。
 */
(function () {
  function patch(a) {
    var rel = a.getAttribute('rel') || '';
    var parts = rel ? rel.split(/\s+/) : [];
    if (parts.indexOf('noopener') === -1) parts.push('noopener');
    // 本站下载只发送来源站点。其他新窗口链接继续隐藏来源。
    var download = a.matches('a.ts-dl[referrerpolicy="origin"]') &&
      a.closest('#trans-search') &&
      (a.origin === 'https://dl.flamecho.top' ||
        (location.hostname === '127.0.0.1' && a.origin === location.origin &&
          a.pathname.indexOf('/local-download/') === 0));
    if (download) {
      parts = parts.filter(function (part) { return part.toLowerCase() !== 'noreferrer'; });
    } else if (parts.indexOf('noreferrer') === -1) {
      parts.push('noreferrer');
    }
    a.setAttribute('rel', parts.join(' ').trim());
  }
  function fixScope(root) {
    var scope = root || document;
    if (!scope.querySelectorAll) return;
    var links = scope.querySelectorAll('a[target="_blank"]');
    for (var i = 0; i < links.length; i++) patch(links[i]);
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { fixScope(); });
  } else {
    fixScope();
  }
  document.addEventListener('pjax:complete', function () { fixScope(); });

  // 动态插入的节点（主题的分享按钮等）
  try {
    var mo = new MutationObserver(function (mutations) {
      for (var i = 0; i < mutations.length; i++) {
        var nodes = mutations[i].addedNodes;
        for (var j = 0; j < nodes.length; j++) {
          var n = nodes[j];
          if (n.nodeType === 1) {
            if (n.matches && n.matches('a[target="_blank"]')) patch(n);
            if (n.querySelectorAll) fixScope(n);
          }
        }
      }
    });
    mo.observe(document.documentElement, { childList: true, subtree: true });
  } catch (e) { /* 老浏览器忽略 */ }

  // 点击兜底
  document.addEventListener('click', function (e) {
    var t = e.target;
    var a = t && t.closest ? t.closest('a[target="_blank"]') : null;
    if (a) patch(a);
  }, true);
})();
