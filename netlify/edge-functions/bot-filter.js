// Netlify Edge Function：UA 过滤 + 单 IP 限流 + 图片/字体 Referer 防盗链
// 1) 拦截 AI 训练/抓取类爬虫（名单与 robots.txt 一致）
// 2) 单 IP 限流：60 秒 600 次（实测首页约 124 请求/页，20 次会误伤正常访问）
// 3) 图片/字体防盗链：Referer 非空且域名不在白名单 → 403（空 Referer 放行，兼容直接打开/书签）
const BLOCKED_UA = [
  'gptbot',
  'claudebot',
  'ccbot',
  'google-extended',
  'applebot-extended',
  'bytespider',
  'perplexitybot',
  'amazonbot'
];

const ALLOWED_HOSTS = [
  'www.flamecho.top',
  'flamecho.top',
  'flamecho.github.io',
  'flamecho.netlify.app',
  'twikoo.netlify.app'
];

const IMAGE_RE = /\.(png|jpe?g|webp|gif|svg|ico|bmp|woff2?|ttf|otf|eot)$/i;

function isAsset(pathname) {
  return IMAGE_RE.test(pathname) ||
    pathname.startsWith('/img/') ||
    pathname.startsWith('/fonts/') ||
    pathname.startsWith('/font/');
}

export default async function handler(request, context) {
  const url = new URL(request.url);

  // 部署仓库根 = 发布根（hexo deploy 推 public/** 到仓库根），netlify/ 与 netlify.toml /
  // _headers 会随站点一起躺在根目录；不让它们被当静态文件读走（404）。
  if (url.pathname === '/netlify.toml' || url.pathname === '/_headers' ||
      url.pathname === '/netlify' || url.pathname.startsWith('/netlify/')) {
    return new Response('Not Found', { status: 404 });
  }

  const ua = (request.headers.get('user-agent') || '').toLowerCase();
  for (const key of BLOCKED_UA) {
    if (ua.includes(key)) {
      return new Response('Forbidden', {
        status: 403,
        headers: { 'content-type': 'text/plain; charset=utf-8' }
      });
    }
  }

  if (isAsset(url.pathname)) {
    const ref = request.headers.get('referer');
    if (ref) {
      let h = '';
      try { h = new URL(ref).hostname; } catch (e) { h = ''; }
      if (ALLOWED_HOSTS.indexOf(h) === -1) {
        return new Response('Forbidden', { status: 403 });
      }
    }
  }

  const upstream = await context.next({sendConditionalRequest: true});
  const response = new Response(upstream.body, upstream);
  response.headers.set('X-Frame-Options','SAMEORIGIN');
  if (!response.headers.has('Content-Security-Policy')) response.headers.set('Content-Security-Policy',"frame-ancestors 'self'");
  response.headers.set('X-Content-Type-Options','nosniff');
  response.headers.set('Referrer-Policy','strict-origin-when-cross-origin');
  response.headers.set('Permissions-Policy','camera=(), microphone=(), geolocation=()');
  if (response.status !== 200 && response.status !== 304) return response;
  const data = ['/trans-games.json', '/guide-games.json'].includes(url.pathname);
  if (data || isAsset(url.pathname)) {
    const seconds = data ? 60 : (/\.(woff2?|[ot]tf|eot)$/i.test(url.pathname) ? 604800 : 86400);
    response.headers.set('Cache-Control', 'public, max-age=' + seconds + ', must-revalidate');
  }
  return response;
}

export const config = {
  // 全站都进函数会把纯静态库/样式/脚本也算成 Edge 调用（实测首页 104 个同源请求里
  // /css、/js、/lib、/pluginsSrc、/zhheo 约 66 个）。排除这些静态目录后，每页约 36 个
  // 请求仍走防护（HTML 文档、/img/、/fonts/、json/xml 数据），1M 调用/月可支撑的
  // 整页冷加载从约 1 万次提到约 2.7 万次。静态库不含页面数据，爬虫拿不到 HTML 仍被 403。
  path: '/*',
  excludedPath: ['/css/*', '/js/*', '/lib/*', '/pluginsSrc/*', '/zhheo/*'],
  rateLimit: {
    windowLimit: 600,
    windowSize: 60,
    aggregateBy: ['ip']
  }
};
