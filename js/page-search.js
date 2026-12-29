// 页面脚本各加载一次，进入新页面时由各自的 pjax:complete 处理器重建界面。
(function () {
    if (window.flamechoPageSearch) return;
    window.flamechoPageSearch = true;

    var assets = document.currentScript.dataset;
    var components = [
        ['#trans-search', 'trans', 'trans-search'],
        ['#guide-search', 'guide', 'guide-search'],
        ['.bangumi-tabs', 'bangumi', 'bangumi-search']
    ];
    var loaded = new Set();

    function loadPageScripts() {
        components.forEach(function (component) {
            var selector = component[0], key = component[1], name = component[2];
            if (loaded.has(name) || !document.querySelector(selector)) return;
            var script = document.createElement('script');
            var version = assets[key];
            script.src = '/js/' + name + '.js' + (version ? '?v=' + version : '');
            script.addEventListener('error', function () {
                loaded.delete(name);
                script.remove();
                var container = document.querySelector(selector);
                if (!container || container.classList.contains('bangumi-tabs')) return;
                var retry = document.createElement('button');
                retry.type = 'button';
                retry.textContent = '重新加载列表';
                retry.addEventListener('click', loadPageScripts, {once: true});
                container.replaceChildren(retry);
            });
            loaded.add(name);
            document.head.appendChild(script);
        });
    }
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', loadPageScripts);
    } else {
        loadPageScripts();
    }
    document.addEventListener('pjax:complete', loadPageScripts);
})();
