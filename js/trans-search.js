/* ==========================================================================
   汉化检索器 trans-search
   仅在含 #trans-search 的页面生效；支持 pjax 重复进入
   ========================================================================== */
(function () {
    var DATA_URL = '/trans-games.json';
    var PLATS = ['PC', 'PS2', 'PSP', 'PSV', 'NS'];
    var TYPES = ['补丁', '预翻译', '补丁/预翻译'];
    var ORIENTS = ['乙女向', '蔷薇向', '其他'];
    var TRANSLATIONS = ['初翻', '校对'];
    var LANGS = ['JP', 'EN', 'KR'];
    // 语言值为 zip 名里的 [平台-语言]，展示时转成中文
    var LANG_LABEL = { JP: '日语', EN: '英语', KR: '韩语' };

    var DATA = [];
    // 默认隐藏「补丁」相关：类型筛选器的「补丁 / 补丁 · 未测试」chip、卡片上的补丁按钮与
    // 补丁 type 徽章都不显示；点计数行右侧「显示补丁」才全部显示。
    var showPatch = false;
    var ST = {
        q: '', orient: [], plat: [], type: [], lang: [], translation: [], brand: '',
        sort: 'trans', dir: 'desc', page: 1, size: 10
    };
    var io = null;
    var root = null;

    /* ---------------- 工具 ---------------- */

    function esc(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;')
            .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    // 封面路径 → 可安全放进 URL 的形式（只编码文件名那一段）：
    // 若不做，`MARGINAL#4` 这类名字里的 `#` 会被浏览器当成锚点 → 实际请求被截断、图片 404
    function encPath(p) {
        if (!p) return '';
        var i = p.lastIndexOf('/');
        return p.slice(0, i + 1) + encodeURIComponent(p.slice(i + 1));
    }

    function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

    // 取向列表：绝大多数条目是单个字符串；个别作品同时属于乙女向和蔷薇向时用数组，
    // 顺序即徽章显示顺序（乙女在左、蔷薇在右），勾选任一取向都能筛到
    function orientsOf(g) {
        var v = g.orient;
        if (!v) return [];
        return Object.prototype.toString.call(v) === '[object Array]' ? v : [v];
    }

    // 一个游戏的开发/品牌列表：优先用 brands 数组（可能有多个），回退到单个 brand
    function brandsOf(g) {
        if (g.brands && g.brands.length) return g.brands;
        return g.brand ? [g.brand] : [];
    }

    // 发行商列表：优先用 publishers 数组（可能不止一个，如 ネオ アンジェリーク 天使の涙
    // = Idea Factory + Otomate），回退到单个 publisher
    function publishersOf(g) {
        if (g.publishers && g.publishers.length) return g.publishers;
        return g.publisher ? [g.publisher] : [];
    }

    // 品牌筛选池：开发商 + 发行商（选任意一个都能筛到）
    function brandPool(g) {
        var a = brandsOf(g).slice();
        var ps = publishersOf(g);
        for (var i = 0; i < ps.length; i++) {
            if (a.indexOf(ps[i]) < 0) a.push(ps[i]);
        }
        return a;
    }

    // 缺失值恒沉底
    function cmpDate(a, b, dir) {
        var am = !a, bm = !b;
        if (am && bm) return 0;
        if (am) return 1;
        if (bm) return -1;
        return dir === 'asc' ? a.localeCompare(b) : b.localeCompare(a);
    }

    /* ---------------- URL 同步 ---------------- */

    function readUrl() {
        var p = new URLSearchParams(location.search);
        ST.q = p.get('q') || '';
        ST.orient = (p.get('orient') || '').split(',').filter(Boolean);
        ST.plat = (p.get('plat') || '').split(',').filter(Boolean);
        ST.translation = (p.get('translation') || '').split(',').filter(function (v) {
            return TRANSLATIONS.indexOf(v) >= 0;
        });
        ST.type = (p.get('type') || '').split(',').filter(Boolean);
        ST.lang = (p.get('lang') || '').split(',').filter(Boolean);
        ST.brand = p.get('brand') || '';
        ST.sort = p.get('sort') === 'release' ? 'release' : 'trans';
        ST.dir = p.get('dir') === 'asc' ? 'asc' : 'desc';
        ST.size = parseInt(p.get('size'), 10) || 10;
        ST.page = parseInt(p.get('page'), 10) || 1;
        // 分享链接里带了补丁类型筛选时自动切到「显示补丁」，避免选中项不可见
        showPatch = ST.type.some(isPatchType);
    }

    function writeUrl() {
        var p = new URLSearchParams();
        if (ST.q) p.set('q', ST.q);
        if (ST.orient.length) p.set('orient', ST.orient.join(','));
        if (ST.plat.length) p.set('plat', ST.plat.join(','));
        if (ST.translation.length) p.set('translation', ST.translation.join(','));
        if (ST.type.length) p.set('type', ST.type.join(','));
        if (ST.lang.length) p.set('lang', ST.lang.join(','));
        if (ST.brand) p.set('brand', ST.brand);
        if (ST.sort !== 'trans') p.set('sort', ST.sort);
        if (ST.dir !== 'desc') p.set('dir', ST.dir);
        if (ST.size !== 10) p.set('size', ST.size);
        if (ST.page > 1) p.set('page', ST.page);
        var qs = p.toString();
        var url = location.pathname + (qs ? '?' + qs : '') + location.hash;
        try { history.replaceState(null, '', url); } catch (e) {}
    }

    /* ---------------- 筛选 + 排序 ---------------- */

    function isProofread(g, d) {
        if (typeof d.proofread === 'boolean') return d.proofread;
        return d.t === '预翻译' && (g.history || []).some(function (entry) {
            return entry.ev === '预翻译校对';
        });
    }

    function downloadType(g, d) {
        return isPatchType(d.t) && isPatchUntested(g) ? '补丁 · 未测试' : d.t;
    }

    function visibleDownloads(g) {
        return (g.dls || []).filter(function (d) {
            if (!d || !(d.t || d.u)) return false;
            var type = downloadType(g, d);
            if (ST.type.length) return ST.type.indexOf(type) >= 0;
            return !isPatchType(type) || showPatch || ST.translation.length > 0;
        });
    }

    function matchesTranslation(g, d) {
        var label = isProofread(g, d) ? '校对' : '初翻';
        return !ST.translation.length || ST.translation.indexOf(label) >= 0;
    }

    function translationOf(g) {
        return visibleDownloads(g).some(function (d) {
            return matchesTranslation(g, d) && isProofread(g, d);
        }) ? '校对' : '初翻';
    }

    function proofreadNote(g) {
        var downloads = g.dls || [];
        var patches = downloads.filter(function (d) { return isPatchType(d.t); });
        var pretrans = downloads.filter(function (d) { return d.t === '预翻译'; });
        if (!patches.length && pretrans.length > 1) {
            var reviewed = pretrans.filter(function (d) { return isProofread(g, d); });
            if (reviewed.length === 1 && reviewed[0].label === '校对by加盐') {
                return '仅代发版本已校对。';
            }
        }
        if (!patches.length || !pretrans.length) return '';
        var patchDone = patches.some(function (d) { return isProofread(g, d); });
        var pretransDone = pretrans.some(function (d) { return isProofread(g, d); });
        if (patchDone === pretransDone) return '';
        return patchDone ? '仅校对补丁。' : '仅校对预翻译。';
    }

    function filtered() {
        var q = ST.q.trim().toLowerCase();
        return DATA.filter(function (g) {
            // 类型与翻译状态必须由同一份下载文件匹配。
            if (!visibleDownloads(g).some(function (d) {
                return matchesTranslation(g, d);
            })) return false;
            if (ST.orient.length && !orientsOf(g).some(function (o) {
                    return ST.orient.indexOf(o) >= 0;
                })) return false;
            if (ST.plat.length && ST.plat.indexOf(g.plat) < 0) return false;
            if (ST.lang.length && ST.lang.indexOf(g.lang || 'JP') < 0) return false;
            // brand 可命中开发商或发行商
            if (ST.brand && brandPool(g).indexOf(ST.brand) < 0) return false;
            if (q) {
                // alias 只进搜索、不在卡片显示：VNDB 罗马音/英文/日文别名 + Bangumi/百科中文名
                var hay = ((g.name || '') + ' ' + (g.nameSrc || '') + ' ' +
                           (g.alias || []).join(' ') + ' ' +
                           brandPool(g).join(' ')).toLowerCase();
                if (hay.indexOf(q) < 0) return false;
            }
            return true;
        });
    }

    function sorted(list) {
        if (ST.sort === 'release') {                     // 纯按发售时间排序
            return list.slice().sort(function (a, b) {
                return cmpDate(a.release, b.release, ST.dir);
            });
        }
        return list.slice().sort(function (a, b) {       // 默认：汉化时间倒序
            var c = cmpDate(a.transDate, b.transDate, ST.dir);
            if (c !== 0) return c;
            return cmpDate(a.release, b.release, 'desc');
        });
    }

    /* ---------------- 渲染 ---------------- */

    /* 下载按钮（文案不带「获取」）：
       - 单个下载项 -> 按类型显示「预翻译 / 补丁」（无类型才用「汉化」）
       - 同时有「补丁 + 预翻译」两个文件（如 INNOCENT INCEST）-> 拆成两个按钮
       - 「补丁 · 未测试」卡片：只要带补丁下载，按钮一律叫「补丁」，
         绝不能拿 type 标签拼成「补丁 · 未测试」
       - 每个按钮悬停显示该文件自己的更新日期（数据字段 dls[].d） */
    function tipFor(url) {
        if (url.startsWith('https://dl.flamecho.top/share/')) return '验证后打开网盘分享页';
        if (url.startsWith('https://dl.flamecho.top/')) return '下载链接有效期 30 分钟，过期后请重新点击';
        if (url.startsWith('https://www.otoame.top/')) return '前往 OtoAme';
        if (url.startsWith('https://github.com/')) return '从独立项目下载';
        return '前往网盘下载';
    }

    // 补丁相关 type：类型筛选 chip、卡片 type 徽章、按钮都按这两个值判断
    function isPatchType(t) {
        return t === '补丁' || t === '补丁 · 未测试';
    }

    // 这张卡是否属于「补丁 · 未测试」类型
    function isPatchUntested(g) {
        return (g.type || []).indexOf('补丁 · 未测试') >= 0;
    }

    // 单个下载项的按钮文字；未测试类若被误写成标签名，兜底回「补丁」
    function dlText(g, d) {
        if (d && d.label) return d.label;
        var t = (d && d.t) || '汉化';
        if (isPatchUntested(g) && t === '补丁 · 未测试') t = '补丁';
        return t;
    }

    // 悬停提示：优先显示该文件自己的更新日期（d.d，来自数据里的 dls[].d），
    function dlTitle(d, url) {
        var tip = tipFor(url);
        if (d && d.d) return '更新于 ' + d.d + ' · ' + tip;
        return tip;
    }

    // 按钮排序权重：补丁类最左，预翻译其次，其余保持原顺序
    function dlRank(d) {
        var t = (d && d.t) || '';
        if (t === '补丁' || t === '补丁 · 未测试') return 0;
        if (t === '预翻译') return 1;
        return 2;
    }

    function dlButtons(g) {
        var downloads = visibleDownloads(g);
        var mixed = downloads.some(function (d) { return !isProofread(g, d); });
        return downloads.sort(function (a, b) {
            return dlRank(a) - dlRank(b);
        }).map(function (d) {
            var label = dlText(g, d);
            if (mixed && isProofread(g, d) && label.indexOf('校对') < 0) label += ' · 校对';
            if (!d.u) {
                return '<span class="ts-dl" aria-disabled="true" style="opacity:.7;cursor:default">' +
                    esc(label) + ' · 网盘待补</span>';
            }
            return '<button type="button" class="ts-dl" data-download="' + esc(d.u) + '"' +
                ' data-t="' + esc(label) + '" title="' + esc(dlTitle(d, d.u)) + '">' +
                '<i class="fa fa-download"></i>' + esc(label) + '</button>';
        }).join('');
    }

    /* pangu 会在「拉丁字母 ↔ 汉字」交界处插空格（校对by加盐 → 校对 by 加盐），
       按钮文案是我们自己定的，必须原样显示：按 data-t 还原，并清掉它塞进来的 <pangu>。
       pangu 的 autoSpacingPage 是「DOMContentLoaded + 1s」一次性执行，卡片是异步渲染的，
       所以不能只在 render 后修 —— 要盯着列表的 DOM 变化。（与 guide-search.js 同一套做法） */
    function fixDlLabels() {
        if (!root) return;
        Array.prototype.forEach.call(root.querySelectorAll('.ts-dl[data-t]'), function (a) {
            var want = a.getAttribute('data-t') || '';
            Array.prototype.forEach.call(a.querySelectorAll('pangu'), function (n) {
                n.parentNode.removeChild(n);
            });
            var text = '';
            Array.prototype.forEach.call(a.childNodes, function (n) {
                if (n.nodeType === 3) text += n.nodeValue;
            });
            if (text === want) return;                 // 已经是对的，别动（避免观察器自激）
            Array.prototype.forEach.call(a.childNodes, function (n) {
                if (n.nodeType === 3) a.removeChild(n);
            });
            a.appendChild(document.createTextNode(want));
        });
    }

    var dlObserver = null;
    var labelTimers = [];
    function stopWatchingLabels() {
        labelTimers.forEach(clearTimeout);
        labelTimers = [];
        if (dlObserver) dlObserver.disconnect();
        dlObserver = null;
        if (io) io.disconnect();
        io = null;
    }
    function watchDlLabels() {
        var container = root;
        function refresh() {
            if (container === root && container.isConnected) fixDlLabels();
        }
        refresh();
        labelTimers = [300, 1300, 2200].map(function (ms) { return setTimeout(refresh, ms); });
        if (typeof MutationObserver === 'undefined') return;
        dlObserver = new MutationObserver(refresh);
        dlObserver.observe(container, { childList: true, subtree: true, characterData: true });
    }

    // 同一天的更新共用一个日期，按录入顺序显示各项内容。
    function newsTitle(g) {
        var history = g.history || [];
        if (!history.length) return '重新翻译';
        var groups = [];
        var byDate = Object.create(null);
        history.forEach(function (entry) {
            var date = entry.d || '';
            var group = date && byDate[date];
            if (!group) {
                group = { date: date, events: [] };
                groups.push(group);
                if (date) byDate[date] = group;
            }
            if (entry.ev && group.events.indexOf(entry.ev) < 0) {
                group.events.push(entry.ev);
            }
        });
        return groups.map(function (group) {
            return [group.date].concat(group.events).filter(Boolean).join('，');
        }).join('；');
    }

    // 类型徽章固定顺序：补丁 → 补丁 · 未测试 → 预翻译 → 其它(保持数据原序)
    function typeRank(t) {
        if (t === '补丁') return 0;
        if (t === '补丁 · 未测试') return 1;
        if (t === '预翻译') return 2;
        return 3;
    }

    function cardHtml(g) {
        var badges = '';
        var note = [g.note, proofreadNote(g)].filter(Boolean).join(' ');
        if (g.plat) badges += '<span class="ts-badge plat">' + esc(g.plat) + '</span>';
        var types = (g.type || []).filter(Boolean)
            .filter(function (t) { return ST.type.length ? ST.type.indexOf(t) >= 0 : showPatch || ST.translation.length || !isPatchType(t); })
            .map(function (t, i) { return { t: t, i: i }; })
            .sort(function (a, b) {
                var ra = typeRank(a.t), rb = typeRank(b.t);
                return ra !== rb ? ra - rb : a.i - b.i;
            }).map(function (x) { return x.t; });
        types.forEach(function (t) {                 // type 是数组，渲染多个徽章
            if (t) badges += '<span class="ts-badge type">' + esc(t) + '</span>';
        });
        // 语言徽章（样式同「类型」，绿）：值取自 zip 名的 [平台-语言]
        var lk = g.lang || 'JP';
        badges += '<span class="ts-badge lang">' + esc(LANG_LABEL[lk] || lk) + '</span>';
        badges += '<span class="ts-badge translation">' + translationOf(g) + '</span>';
        orientsOf(g).forEach(function (o) {
            badges += '<span class="ts-badge orient">' + esc(o) + '</span>';
        });

        // 开发/品牌、发行商都可能不止一个 —— 全部展示，任选其一都能筛到
        var bs = brandsOf(g);
        var ps = publishersOf(g).filter(function (p) { return bs.indexOf(p) < 0; });
        // 只有开发商或只有发行商时，直接显示该名字，不加「发行」字样
        var maker = '';
        if (bs.length) {
            maker = esc(bs.join(' / '));
            if (ps.length) {
                maker += ' <span class="ts-pub">/ 发行 ' + esc(ps.join(' / ')) + '</span>';
            }
        } else if (ps.length) {
            maker = esc(ps.join(' / '));
        }

        // 日期改成带小标签的胶囊，避免「纯文字 + 分隔点」的廉价感
        var meta =
            '<span class="ts-date"><i class="ts-date-k">发售</i>' +
              (g.release ? esc(g.release) : '—') + '</span>' +
            '<span class="ts-daterow">' +
              '<span class="ts-date"><i class="ts-date-k">汉化</i>' +
                (g.transDate ? esc(g.transDate) : '—') + '</span>' +
              (g.retrans ? '<span class="ts-new" title="' + esc(newsTitle(g)) + '">NEW !</span>' : '') +
            '</span>';

        return '' +
            '<div class="ts-card">' +
              '<div class="ts-cover">' +
                '<img data-src="' + esc(encPath(g.cover)) + '" alt="' + esc(g.name) + '" loading="lazy" decoding="async">' +
              '</div>' +
              '<div class="ts-body">' +
                (g.vndb
                    ? '<a class="ts-name" href="' + esc(g.vndb) + '" target="_blank" rel="noopener">' + esc(g.name) + '</a>'
                    : '<div class="ts-name">' + esc(g.name) + '</div>') +
                (maker ? '<div class="ts-maker">' + maker + '</div>' : '') +
                (note
                    ? '<div class="ts-note"><i class="fa fa-info-circle"></i>' +
                      '<span>' + esc(note) + '</span></div>'
                    : '') +
                (badges ? '<div class="ts-badges">' + badges + '</div>' : '') +
                '<div class="ts-bottom">' +
                  '<div class="ts-meta">' + meta + '</div>' +
                  '<div class="ts-actions">' + dlButtons(g) + '</div>' +
                '</div>' +
              '</div>' +
            '</div>';
    }

    function pagerHtml(total, pages) {
        if (pages <= 1) return '';
        var h = '';
        h += '<button class="ts-page' + (ST.page === 1 ? ' disabled' : '') +
             '" data-p="' + (ST.page - 1) + '">‹</button>';
        var nums = [];
        for (var i = 1; i <= pages; i++) {
            if (i === 1 || i === pages || Math.abs(i - ST.page) <= 1) nums.push(i);
            else if (nums[nums.length - 1] !== '...') nums.push('...');
        }
        nums.forEach(function (n) {
            if (n === '...') { h += '<span class="ts-page gap">…</span>'; return; }
            h += '<button class="ts-page' + (n === ST.page ? ' current' : '') +
                 '" data-p="' + n + '">' + n + '</button>';
        });
        h += '<button class="ts-page' + (ST.page === pages ? ' disabled' : '') +
             '" data-p="' + (ST.page + 1) + '">›</button>';
        return h;
    }

    function lazyLoad(scope) {
        if (io) { io.disconnect(); io = null; }
        var imgs = scope.querySelectorAll('img[data-src]');
        if (!imgs.length) return;
        var load = function (img) {
            var src = img.getAttribute('data-src');
            if (!src) return;
            img.removeAttribute('data-src');
            img.onload = function () { img.classList.add('ts-loaded'); };
            img.onerror = function () { img.removeAttribute('src'); };  // 加载失败：保持透明，不显示占位
            img.src = src;
        };
        if (typeof window.IntersectionObserver !== 'function') {   // 老浏览器降级
            Array.prototype.forEach.call(imgs, load);
            return;
        }
        io = new IntersectionObserver(function (entries, obs) {
            entries.forEach(function (e) {
                if (e.isIntersecting) { load(e.target); obs.unobserve(e.target); }
            });
        }, { rootMargin: '200px 0px' });
        Array.prototype.forEach.call(imgs, function (img) { io.observe(img); });
    }

    function render() {
        var list = sorted(filtered());
        var total = list.length;
        var pages = Math.max(1, Math.ceil(total / ST.size));
        if (ST.page > pages) ST.page = pages;
        var start = (ST.page - 1) * ST.size;
        var page = list.slice(start, start + ST.size);

        var listEl = root.querySelector('.ts-list');
        var pagerEl = root.querySelector('.ts-pager');
        var countEl = root.querySelector('.ts-count');

        listEl.innerHTML = total === 0
            ? '<div class="ts-empty">没有匹配的游戏，请改用英文或日文原名搜索，并缩短关键词。</div>'
            : page.map(cardHtml).join('');
        pagerEl.innerHTML = pagerHtml(total, pages);
        countEl.textContent = '共 ' + total + ' 个游戏 ・ 第 ' + ST.page + ' / ' + pages + ' 页';

        lazyLoad(listEl);
        watchDlLabels();
        writeUrl();
    }

    /* ---------------- 构建 UI ---------------- */

    function uniqSorted(vals) {
        return vals.filter(Boolean).filter(function (v, i, a) {
            return a.indexOf(v) === i;
        }).sort(function (a, b) { return a.localeCompare(b, 'ja'); });
    }

    function chipsHtml(name, values, selected, labels) {
        return values.map(function (v) {
            var lab = labels && labels[v] ? labels[v] : v;   // labels 可把值映射成展示文案
            var patch = name === 'type' && isPatchType(v);
            return '<button class="ts-chip' + (selected.indexOf(v) >= 0 ? ' active' : '') +
                   '" data-f="' + name + '" data-v="' + esc(v) + '"' +
                   (patch ? ' data-patch="1"' : '') +
                   (patch && !showPatch ? ' style="display:none"' : '') +
                   '>' + esc(lab) + '</button>';
        }).join('');
    }

    /* 自绘下拉：原生 <select> 的弹层由浏览器绘制，滚动条配色/圆角都无法控制，
       所以品牌与每页数量改用自绘控件（顺带给品牌加了搜索框） */
    function ddHtml(name, items, selected) {
        var cur = items.filter(function (x) { return x.v === selected; })[0] || items[0];
        var search = items.length > 12
            ? '<input type="text" class="ts-dd-search" placeholder="搜索…">' : '';
        return '<div class="ts-dd" data-dd="' + name + '">' +
                 '<button type="button" class="ts-dd-btn">' +
                   '<span class="ts-dd-cur">' + esc(cur.t) + '</span>' +
                   '<i class="ts-dd-caret"></i>' +
                 '</button>' +
                 '<div class="ts-dd-panel">' + search +
                   '<div class="ts-dd-list">' +
                     items.map(function (x) {
                         return '<div class="ts-dd-item' + (x.v === selected ? ' on' : '') +
                                '" data-v="' + esc(x.v) + '">' + esc(x.t) + '</div>';
                     }).join('') +
                   '</div>' +
                 '</div>' +
               '</div>';
    }

    function closeAllDd() {
        if (!root) return;
        root.querySelectorAll('.ts-dd.open').forEach(function (d) { d.classList.remove('open'); });
    }

    /* 弹层定位：默认贴触发器左缘；右侧空间不够就整体左移，始终留在视口内（左右都兜住）。
       窄屏下弹层还会先收窄到视口能容纳的宽度，避免出现横向溢出条。 */
    function placePanel(dd) {
        var btn = dd.querySelector('.ts-dd-btn');
        var panel = dd.querySelector('.ts-dd-panel');
        if (!btn || !panel) return;
        var GAP = 10;                                   // 与视口边缘的留白
        panel.style.left = '';
        panel.style.maxWidth = '';
        panel.style.minWidth = '';
        var vw = document.documentElement.clientWidth || window.innerWidth || 0;
        if (!vw) return;
        var avail = vw - GAP * 2;
        var r = btn.getBoundingClientRect();
        if (r.width > avail) panel.style.minWidth = '0';        // min-width:100% 会压过 max-width，先让位
        if (panel.offsetWidth > avail) panel.style.maxWidth = avail + 'px';
        var pw = panel.offsetWidth;
        var left = 0;                                   // 相对触发器左缘的偏移
        if (r.left + pw > vw - GAP) left = (vw - GAP) - (r.left + pw);   // 右侧越界 -> 左移
        if (r.left + left < GAP) left = GAP - r.left;                    // 左侧越界 -> 拉回
        panel.style.left = Math.round(left) + 'px';
    }

    function placeOpenPanel() {
        if (!root) return;
        var d = root.querySelector('.ts-dd.open');
        if (d) placePanel(d);
    }

    function filterDd(dd, q) {
        q = (q || '').trim().toLowerCase();
        dd.querySelectorAll('.ts-dd-item').forEach(function (it) {
            it.style.display = (!q || it.textContent.toLowerCase().indexOf(q) >= 0) ? '' : 'none';
        });
    }

    function buildUi() {
        var brands = uniqSorted([].concat.apply([], DATA.map(brandPool)));
        // 筛选项全部由数据动态提取，避免写死值与数据不一致
        var plats = PLATS.filter(function (v) {
            return DATA.some(function (g) { return g.plat === v; });
        });
        if (!plats.length) plats = PLATS.slice();
        var orients = ORIENTS.filter(function (v) {
            return DATA.some(function (g) { return orientsOf(g).indexOf(v) >= 0; });
        });
        if (!orients.length) orients = ORIENTS.slice();
        var types = uniqSorted([].concat.apply([], DATA.map(function (g) { return g.type || []; })));
        if (!types.length) types = TYPES.slice();
        // 只保留数据里出现过的语言，顺序固定为 日语→英语→韩语
        var present = uniqSorted(DATA.map(function (g) { return g.lang || 'JP'; }));
        var langs = LANGS.filter(function (v) { return present.indexOf(v) >= 0; });
        present.forEach(function (v) { if (langs.indexOf(v) < 0) langs.push(v); });
        if (!langs.length) langs = LANGS.slice();

        root.innerHTML = '' +
          '<div class="ts-toolbar">' +
            '<div class="ts-row">' +
              '<div class="ts-search"><input type="text" class="ts-q" placeholder="搜索游戏...（输入英文或日文）" value="' + esc(ST.q) + '"></div>' +
              '<button class="ts-btn ts-clear">清空筛选</button>' +
            '</div>' +
            '<div class="ts-row ts-row-wrap">' +
              '<span class="ts-label">取向</span>' + chipsHtml('orient', orients, ST.orient) +
            '</div>' +
            '<div class="ts-row ts-row-wrap">' +
              '<span class="ts-label">语言</span>' + chipsHtml('lang', langs, ST.lang, LANG_LABEL) +
            '</div>' +
            '<div class="ts-row ts-row-wrap">' +
              '<span class="ts-label">平台</span>' + chipsHtml('plat', plats, ST.plat) +
            '</div>' +
            '<div class="ts-row ts-row-wrap">' +
              '<span class="ts-label">翻译</span>' + chipsHtml('translation', TRANSLATIONS, ST.translation) +
            '</div>' +
            '<div class="ts-row ts-row-wrap">' +
              '<span class="ts-label">类型</span>' + chipsHtml('type', types, ST.type) +
              ddHtml('brand', [{ v: '', t: '全部品牌' }].concat(brands.map(function (b) {
                  return { v: b, t: b };
              })), ST.brand) +
            '</div>' +
            '<div class="ts-row ts-row-wrap">' +
              '<span class="ts-label">排序</span>' +
              '<button class="ts-btn ts-sort' + (ST.sort === 'trans' ? ' on' : '') + '" data-s="trans">汉化时间</button>' +
              '<button class="ts-btn ts-sort' + (ST.sort === 'release' ? ' on' : '') + '" data-s="release">发售时间</button>' +
              '<button class="ts-btn ts-dir" title="切换升降序">' +
                (ST.dir === 'desc' ? '新 → 旧' : '旧 → 新') + '</button>' +
              ddHtml('size', [10, 20, 50].map(function (n) {
                  return { v: String(n), t: '每页 ' + n };
              }), String(ST.size)) +
            '</div>' +
            '<div class="ts-row"><span class="ts-count"></span>' +
              '<button type="button" class="ts-patch-toggle">' +
                (showPatch ? '隐藏补丁' : '显示补丁') + '</button>' +
            '</div>' +
          '</div>' +
          '<div class="ts-list"><div class="ts-loading">加载中…</div></div>' +
          '<div class="ts-pager"></div>';

        bindUi();
    }

    // 应用「显示补丁 / 隐藏补丁」状态：同步筛选 chip、toggle 文案并重绘卡片
    function setShowPatch(next) {
        showPatch = !!next;
        if (!showPatch) {
            ST.type = ST.type.filter(function (v) { return !isPatchType(v); });
            ST.page = 1;
        }
        root.querySelectorAll('.ts-chip[data-patch="1"]').forEach(function (c) {
            c.style.display = showPatch ? '' : 'none';
            if (!showPatch) c.classList.remove('active');
        });
        var tg = root.querySelector('.ts-patch-toggle');
        if (tg) tg.textContent = showPatch ? '隐藏补丁' : '显示补丁';
        render();
    }

    // 关闭可能残留的确认框
    var dismissConfirm = null;
    function closeConfirm() {
        if (dismissConfirm) dismissConfirm();
    }

    function downloadHelp() {
        var help = document.createElement('details');
        help.className = 'ts-download-help';
        help.innerHTML =
            '<summary>下载报错怎么办？</summary>' +
            '<dl>' +
              '<dt>404 · 找不到文件</dt>' +
              '<dd>回到汉化发布页，按 <kbd>Ctrl + F5</kbd> 强制刷新，再点下载。Mac 上的 Chrome、Edge 或 Firefox 请按 <kbd>⌘ + Shift + R</kbd>。手机上可用无痕窗口重新打开发布页。仍报错时，请反馈游戏名和平台。</dd>' +
              '<dt>403 · 下载被拒绝</dt>' +
              '<dd>从发布页重新点击下载，按提示完成验证。临时链接有效期为 30 分钟，切换网络后需重新获取。若浏览器隐藏了来源，请允许发送本站来源。</dd>' +
              '<dt>429 · 请求过多</dt>' +
              '<dd>同一公网 IP 共享额度。等提示页倒计时结束后再点下载，期间无需刷新。</dd>' +
              '<dt>400 / 405 · 地址或请求方式有误</dt>' +
              '<dd>用浏览器打开汉化发布页，直接点下载按钮，避免复制或修改下载地址。</dd>' +
              '<dt>410 · 网盘分享已失效</dt>' +
              '<dd>查看发布页是否有新链接。若没有，请反馈游戏名和平台，等待补链。</dd>' +
              '<dt>416 · 无法续传</dt>' +
              '<dd>取消未完成的下载，回到发布页重新下载完整文件。</dd>' +
              '<dt>503 等 5xx · 服务暂时不可用</dt>' +
              '<dd>稍后从发布页重试。若持续报错，请反馈游戏名、平台和错误码。</dd>' +
            '</dl>';
        return help;
    }

    function confirmAction(trigger, title, message, onYes) {
        closeConfirm();
        var mask = document.createElement('div');
        mask.className = 'ts-confirm-mask';
        mask.innerHTML =
            '<div class="ts-confirm" role="dialog" aria-modal="true" tabindex="-1" aria-labelledby="ts-question" aria-describedby="ts-notice ts-wait">' +
              '<div id="ts-question" class="ts-confirm-title"></div>' +
              '<div id="ts-notice" class="ts-confirm-text"></div>' +
              '<div id="ts-wait" class="ts-confirm-wait" role="status"></div>' +
              '<div class="ts-confirm-actions">' +
                '<button type="button" disabled class="ts-confirm-btn ts-confirm-yes">是</button>' +
                '<button type="button" disabled class="ts-confirm-btn ts-confirm-no">否</button>' +
              '</div>' +
            '</div>';
        var dialog = mask.querySelector('.ts-confirm');
        var yes = dialog.querySelector('.ts-confirm-yes');
        var no = dialog.querySelector('.ts-confirm-no');
        var status = dialog.querySelector('.ts-confirm-wait');
        dialog.querySelector('.ts-confirm-title').textContent = title;
        var notice = dialog.querySelector('.ts-confirm-text');
        notice.textContent = message;
        if (trigger.hasAttribute('data-download')) {
            var usage = document.createElement('a');
            usage.className = 'ts-usage-link';
            usage.href = 'https://www.flamecho.top/copyright/';
            usage.target = '_blank';
            usage.rel = 'noopener';
            usage.textContent = '使用须知';
            notice.append(document.createElement('br'), usage);
            [
                '点击【是】后稍等片刻，\n浏览器会自动开始下载。',
                '如果加载时间过长，\n建议切换流量或挂个梯子。',
                '请勿使用AI或脚本批量下载，\n会定期封禁可疑IP。'
            ].forEach(function (text) {
                var note = document.createElement('div');
                note.className = 'ts-download-note';
                note.textContent = text;
                notice.appendChild(note);
            });
            if (trigger.getAttribute('data-download').startsWith('https://dl.flamecho.top/')) {
                dialog.insertBefore(downloadHelp(), status);
            }
        }
        document.body.appendChild(mask);
        var deadline = performance.now() + 5000;
        var timer;
        function tick() {
            var left = deadline - performance.now();
            if (left > 0) {
                var seconds = Math.ceil(left / 1000);
                status.textContent = seconds + ' 秒后可选择';
                timer = setTimeout(tick, Math.max(1, Math.ceil(left - (seconds - 1) * 1000)));
                return;
            }
            status.textContent = '请选择';
            yes.disabled = no.disabled = false;
            if (document.activeElement === dialog) no.focus({preventScroll: true});
        }
        function close() {
            clearTimeout(timer);
            document.removeEventListener('keydown', onKey, true);
            mask.remove();
            dismissConfirm = null;
            if (trigger && trigger.isConnected) trigger.focus({preventScroll: true});
        }
        function onKey(e) {
            if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                close();
            } else if (e.key === 'Tab') {
                e.preventDefault();
                var controls = dialog.querySelectorAll('a[href], summary, button:enabled');
                if (!controls.length) {
                    dialog.focus();
                    return;
                }
                var index = Array.prototype.indexOf.call(controls, document.activeElement);
                var next = index < 0 ? (e.shiftKey ? controls.length - 1 : 0)
                    : (index + (e.shiftKey ? -1 : 1) + controls.length) % controls.length;
                controls[next].focus();
            } else if (!dialog.contains(e.target)) {
                e.stopPropagation();
                if (e.key === 'Enter' || e.key === ' ') e.preventDefault();
            }
        }
        mask.addEventListener('click', function (e) {
            if (e.target === mask) { close(); return; }
            if (yes.disabled || performance.now() < deadline) return;
            if (e.target === no) close();
            if (e.target === yes) {
                close();
                onYes();
            }
        });
        dismissConfirm = close;
        document.addEventListener('keydown', onKey, true);
        tick();
        dialog.focus({preventScroll: true});
    }

    function confirmDownload(button) {
        var label = button.getAttribute('data-t');

        var url = button.getAttribute('data-download');
        confirmAction(button, '确定要下载' + label + '吗？',
            '仅供个人非商业使用。\n请勿转载、贩卖或与游戏本体捆绑分发。',
            function () {
                var link = document.createElement('a');
                link.href = url;
                link.target = '_blank';
                link.rel = 'noopener';
                link.referrerPolicy = 'origin';
                link.setAttribute('data-no-instant', '');
                link.className = 'ts-dl';
                link.click();
            });
    }

    function onRootClick(e) {
        var t = e.target.closest ? e.target : null;
        if (!t) return;
        var download = t.closest('button.ts-dl[data-download]');
        if (download) {
            e.preventDefault();
            confirmDownload(download);
            return;
        }


        // ---- 自绘下拉 ----
        var ddBtn = t.closest('.ts-dd-btn');
        if (ddBtn) {
            var dd = ddBtn.parentNode;
            var wasOpen = dd.classList.contains('open');
            closeAllDd();
            if (!wasOpen) {
                dd.classList.add('open');
                placePanel(dd);                     // 先定位（此时才量得到弹层宽度）
                var inp = dd.querySelector('.ts-dd-search');
                if (inp) {
                    inp.value = '';                     // 每次打开都清空并复位过滤
                    filterDd(dd, '');
                    // 触屏设备不自动聚焦（否则会立刻弹出输入法）；鼠标设备保留「打开即打字」的便利。
                    // 混合设备（触屏笔记本）按「本次交互方式」判断：手指/笔点的不聚焦。
                    var pt = e.pointerType || '';
                    var touchByPointer = (pt === 'touch' || pt === 'pen');
                    var coarseDevice = !window.matchMedia ||
                        !window.matchMedia('(hover: hover) and (pointer: fine)').matches;
                    if (!touchByPointer && !coarseDevice) {
                        setTimeout(function () { inp.focus(); }, 0);
                    }
                }
            }
            return;
        }
        var ddIt = t.closest('.ts-dd-item');
        if (ddIt) {
            var box = ddIt.closest('.ts-dd');
            var nm = box.getAttribute('data-dd');
            var val = ddIt.getAttribute('data-v');
            if (nm === 'brand') {
                ST.brand = val; ST.page = 1;
            } else if (nm === 'size') {
                ST.size = parseInt(val, 10) || 10; ST.page = 1;
            }
            box.querySelector('.ts-dd-cur').textContent = ddIt.textContent;
            box.querySelectorAll('.ts-dd-item').forEach(function (x) {
                x.classList.toggle('on', x === ddIt);
            });
            closeAllDd();
            render();
            return;
        }
        if (t.closest('.ts-dd-panel')) return;      // 面板内部点击不收起

        var tg = t.closest('.ts-patch-toggle');
        if (tg) {                                   // 显示补丁 / 隐藏补丁 切换
            if (showPatch) {                        // 隐藏：直接收起
                setShowPatch(false);
            } else {                                // 显示：先弹确认框
                confirmAction(tg, '确定要显示汉化补丁吗？', '可能含有不适配正版游戏的内容。', function () { setShowPatch(true); });
            }
            return;
        }

        var chip = t.closest('.ts-chip');
        if (chip) {
            var f = chip.getAttribute('data-f'), v = chip.getAttribute('data-v');
            var arr = ST[f];
            var i = arr.indexOf(v);
            if (i >= 0) arr.splice(i, 1); else arr.push(v);
            ST.page = 1;
            chip.classList.toggle('active');
            render();
            return;
        }
        var s = t.closest('.ts-sort');
        if (s) {
            ST.sort = s.getAttribute('data-s');
            root.querySelectorAll('.ts-sort').forEach(function (b) {
                b.classList.toggle('on', b === s);
            });
            ST.page = 1; render();
            return;
        }
        var d = t.closest('.ts-dir');
        if (d) {
            ST.dir = ST.dir === 'desc' ? 'asc' : 'desc';
            d.textContent = ST.dir === 'desc' ? '新 → 旧' : '旧 → 新';
            ST.page = 1; render();
            return;
        }
        var pg = t.closest('.ts-page[data-p]');
        if (pg && !pg.classList.contains('disabled') && !pg.classList.contains('current')) {
            ST.page = parseInt(pg.getAttribute('data-p'), 10) || 1;
            render();
            if (root.scrollIntoView) root.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
    }

    function bindUi() {
        var q = root.querySelector('.ts-q');
        var timer = null;
        q.addEventListener('input', function () {
            clearTimeout(timer);
            var owner = root;
            timer = setTimeout(function () {
                if (root !== owner || !owner.isConnected) return;
                ST.q = q.value; ST.page = 1; render();
            }, 200);
        });

        root.querySelector('.ts-clear').addEventListener('click', function () {
            ST.q = ''; ST.orient = []; ST.plat = []; ST.type = []; ST.lang = []; ST.translation = [];
            ST.brand = ''; ST.page = 1;
            ST.sort = 'trans'; ST.dir = 'desc';
            buildUi(); render();
        });

        // 委托只在容器上绑一次，避免重建 UI 时重复叠加
        if (!root.dataset.tsDeleg) {
            root.addEventListener('click', onRootClick);
            root.addEventListener('input', function (e) {
                var inp = e.target && e.target.closest ? e.target.closest('.ts-dd-search') : null;
                if (inp) filterDd(inp.closest('.ts-dd'), inp.value);
            });
            root.dataset.tsDeleg = '1';
        }
    }

    /* 排序完全由用户决定：筛选/搜索**不会**改动排序。
       （曾有过「一筛选就自动切发售时间」的逻辑，会让汉化时间新、发售时间老的作品
         沉到后面几页 —— 新加的游戏一筛就看不见，故移除。） */

    function bindGlobalKeys() {
        if (!window.__tsGlobal) {
            window.__tsGlobal = 1;
            // 点击下拉以外的地方 -> 收起
            document.addEventListener('click', function (e) {
                if (!e.target || !e.target.closest || !e.target.closest('.ts-dd')) closeAllDd();
            });
            // Esc 收起
            document.addEventListener('keydown', function (e) {
                if (e.key === 'Escape') closeAllDd();
            });
            // 视口尺寸变化（窗口缩放、手机横竖屏）后重新定位已展开的弹层
            window.addEventListener('resize', placeOpenPanel);
            window.addEventListener('orientationchange', placeOpenPanel);
        }
        document.addEventListener('keydown', function (e) {
            if (e.key !== '/' || !root) return;
            var tag = (document.activeElement && document.activeElement.tagName) || '';
            if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
            var q = root.querySelector('.ts-q');
            if (!q) return;
            e.preventDefault();
            q.focus();
        });
    }

    /* ---------------- 入口 ---------------- */

    // 同一标签页内的重复进入共享进行中的请求。过期后交给浏览器重新验证。
    var pendingGames;
    var validUntil = 0;
    function loadGames() {
        if (pendingGames) return pendingGames;
        if (validUntil > Date.now()) return Promise.resolve(DATA);
        pendingGames = fetch(DATA_URL)
            .then(function (response) {
                if (!response.ok) throw new Error('HTTP ' + response.status);
                return response.json();
            })
            .then(function (games) {
                if (!Array.isArray(games)) throw new Error('列表格式错误');
                DATA = games;
                validUntil = Date.now() + 60000;
                return games;
            })
            .finally(function () { pendingGames = null; });
        return pendingGames;
    }

    function init() {
        var nextRoot = document.getElementById('trans-search');
        if (root !== nextRoot) stopWatchingLabels();
        root = nextRoot;
        if (!root || root.dataset.tsInited) return;
        root.dataset.tsInited = '1';
        if (!document.head.querySelector('link[rel="preconnect"][href="https://dl.flamecho.top"]')) {
            var hint = document.createElement('link');
            hint.rel = 'preconnect';
            hint.setAttribute('href', 'https://dl.flamecho.top');
            document.head.appendChild(hint);
        }
        closeConfirm();                             // 清理 pjax 切换可能残留的确认框
        readUrl();
        buildUi();
        bindGlobalKeys();

        var container = root;
        loadGames()
            .then(function () {
                if (container !== root || !container.isConnected) return;
                buildUi();
                render();
            })
            .catch(function (err) {
                if (container !== root || !container.isConnected) return;
                root.querySelector('.ts-list').innerHTML =
                    '<div class="ts-empty">数据加载失败：' + esc(err.message) + '</div>';
            });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
    document.addEventListener('pjax:send', closeConfirm);
    window.addEventListener('pagehide', closeConfirm);
    document.addEventListener('pjax:complete', init);
})();
