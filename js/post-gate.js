/* 文章内容门禁（post-gate）
 * ------------------------------------------------------------
 * 只要文章正文里有 `.post-gate` 块，就锁住 #article-container 其余内容，
 * 点 Enter 才显示；解锁状态记在 sessionStorage（同一标签页不再拦）。
 * 没放该块的文章完全不受影响。
 *
 * 依赖：custom.css 里的 `#article-container.gate-locked > *:not(.post-gate)`。
 * PJAX 换页会重新执行 init()（data-pjax 加载），所以监听 pjax:complete。
 */
(function () {
  var KEY_PREFIX = 'postgate:';

  function init() {
    var box = document.getElementById('article-container');
    if (!box) return;
    var gate = box.querySelector(':scope > .post-gate') || box.querySelector('.post-gate');
    if (!gate) return;

    var key = KEY_PREFIX + location.pathname;
    var btn = gate.querySelector('.post-gate__btn');

    function unlock() {
      box.classList.remove('gate-locked');
      if (gate && gate.parentNode) gate.parentNode.removeChild(gate);
      gate = null;
    }

    try {
      if (sessionStorage.getItem(key) === '1') { unlock(); return; }
    } catch (e) { /* 隐私模式下忽略 */ }

    box.classList.add('gate-locked');

    if (btn) {
      btn.addEventListener('click', function () {
        try { sessionStorage.setItem(key, '1'); } catch (e) { /* ignore */ }
        unlock();
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
  document.addEventListener('pjax:complete', init);
})();
