// Twikoo 评论框提示：把最后一句「请勿许愿汉化补丁，可以许愿预翻译。」单独着色。
// 为什么需要 JS：那句提示是 textarea 的 placeholder（Twikoo 后台的「评论框占位符」），
//   placeholder 是纯文本属性、不支持 HTML，CSS 的 ::placeholder 也只能整体改色，
//   无法只给其中一句换颜色。所以这里把 placeholder 的内容搬到一个等宽等距的覆盖层上，
//   正文照抄、最后一句用 .tk-ph-accent 着色（白天 #3a62a0 / 夜间 #7a8fc9，在 custom.css 里）。
// 覆盖层 pointer-events:none，不挡输入；textarea 有内容时自动隐藏，清空后恢复。
(function () {
  'use strict';

  var ACCENT = '请勿许愿汉化补丁，可以许愿预翻译。';
  // Twikoo 2.0 起 Element UI 换成自绘 tk-* 组件（2026-12-27）：
  //   1.7.19 的容器是 #twikoo .tk-input.el-textarea > textarea.el-textarea__inner
  //   2.0    的容器是 #twikoo .tk-input.tk-textarea  > textarea.tk-textarea__inner
  // 两套都探测，先新后旧。
  var SEL2 = '#twikoo .tk-textarea';
  var SEL2_OLD = '#twikoo .tk-input.el-textarea';
  var SELS = '.tk-main .tk-textarea, .tk-main .tk-input.el-textarea';

  function esc(s) {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function findWrap() {
    return document.querySelector(SEL2) || document.querySelector(SEL2_OLD) || document.querySelector(SELS);
  }

  function apply() {
    var wrap = findWrap();
    if (!wrap) return;
    var ta = wrap.querySelector('.tk-textarea__inner') || wrap.querySelector('.el-textarea__inner') || wrap.querySelector('textarea');
    if (!ta) return;

    var ov = wrap.querySelector('.tk-ph-overlay');
    if (ov) {
      // 已经处理过：只同步显示状态（提交后 Twikoo 会直接清空 value，不一定触发 input）
      ov.style.display = ta.value ? 'none' : '';
      return;
    }

    var ph = ta.getAttribute('placeholder') || '';
    var idx = ph.indexOf(ACCENT);
    var accent = ACCENT;
    if (idx < 0) {
      // 后台那句的标点可能和预期不同：退化成「从『请勿许愿汉化补丁』截到末尾」
      idx = ph.indexOf('请勿许愿汉化补丁');
      if (idx < 0) return;              // 后台没配这句就什么都不做
      accent = ph.slice(idx).replace(/\s+$/, '');
    }

    var before = ph.slice(0, idx);      // 保留原有换行（含那句前面的空行）
    ov = document.createElement('div');
    ov.className = 'tk-ph-overlay';
    ov.innerHTML = esc(before).replace(/\n/g, '<br>') +
                   '<span class="tk-ph-accent">' + esc(accent) + '</span>';

    // 关键：逐项复制 textarea 的实际排版，保证换行位置与原生 placeholder 完全一致
    var cs = getComputedStyle(ta);
    ['fontSize', 'lineHeight', 'fontFamily', 'letterSpacing', 'fontWeight'].forEach(function (k) {
      ov.style[k] = cs[k];
    });
    // textarea 的文字起点 = 自身 border 内侧 + padding；而覆盖层 left/top 贴的是父容器内边缘，
    // 少算那 1px 边框就会整体往左上偏 —— 这里把 border 宽度并进 padding 里补回来。
    ov.style.paddingTop = (parseFloat(cs.paddingTop) + parseFloat(cs.borderTopWidth)) + 'px';
    ov.style.paddingLeft = (parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth)) + 'px';
    ov.style.paddingRight = (parseFloat(cs.paddingRight) + parseFloat(cs.borderRightWidth)) + 'px';

    wrap.appendChild(ov);
    ta.setAttribute('placeholder', '');   // 原 placeholder 清空，避免两层文字叠在一起

    ta.addEventListener('input', function () {
      ov.style.display = ta.value ? 'none' : '';
    });
    ta.addEventListener('change', function () {
      ov.style.display = ta.value ? 'none' : '';
    });
  }

  // Twikoo 是异步渲染 + 站点开了 PJAX：低频轮询最省事，
  // 每次成本只有一个 querySelector，且能同时覆盖首次渲染与换页后的重建。
  setInterval(apply, 1000);
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', apply);
  } else {
    apply();
  }
})();
