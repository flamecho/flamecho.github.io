/* 域名锁（增强版，与主题 inject.head 里的内联脚本保持一致）：
 * - 白名单：5 个自有域名 + localhost / 127.0.0.1（本地预览）
 * - 额外检测 window.top !== window.self：站点被塞进 iframe 时同样跳回主站
 * - 非白名单：先停止加载并清空文档，再 location.replace 跳回主站
 * 注：为防止被简单删掉外部 script，实际注入用的是主题 inject.head 中的内联版本。
 */
(function () {
  var A = ['www.flamecho.top','flamecho.top','flamecho.github.io','flamecho.netlify.app','twikoo.netlify.app','localhost','127.0.0.1'];
  if (A.indexOf(location.hostname) !== -1 && window.top === window.self) return;
  try { window.stop(); } catch (e) {}
  try { document.documentElement.innerHTML = ''; } catch (e) {}
  location.replace('https://www.flamecho.top/');
})();
