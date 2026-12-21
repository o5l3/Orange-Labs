/**
 * 빌드 산출물(dist)에 SEO 자산을 채워 넣는다.
 *
 *  1. sitemap.xml 생성 (정적 라우트 + 기술 블로그 글 전체)
 *  2. robots.txt의 Sitemap 주소를 실제 배포 도메인으로 교정
 *  3. 경로별 index.html 사전 생성 — JS를 실행하지 않는 크롤러와
 *     카카오톡·슬랙 같은 공유 미리보기 봇이 올바른 메타태그를 보게 한다.
 *
 * Vercel은 rewrites보다 파일 시스템을 먼저 확인하므로,
 * dist/company/about/index.html 이 있으면 /company/about 요청에 그 파일이 응답된다.
 *
 * 사용: node scripts/generate-seo.mjs   (package.json의 build 마지막 단계)
 */
import fs from 'node:fs';
import path from 'node:path';
import dns from 'node:dns/promises';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');

const SITE_URL = (process.env.VITE_SITE_URL || 'https://www.orangelabs.xyz').replace(/\/+$/, '');

/**
 * SITE_URL의 호스트가 실제로 존재하는지 확인한다.
 *
 * 한 번 크게 데인 자리다. 도메인을 사기만 하고 DNS 연결은 안 된 상태에서
 * SITE_URL을 그 도메인으로 바꿔 배포한 적이 있다. 그러면 사이트는 멀쩡히
 * 뜨는데 —
 *   - 모든 canonical이 존재하지 않는 호스트를 가리키고,
 *   - sitemap.xml의 URL이 사이트맵 자신과 다른 호스트가 되어 구글이 통째로
 *     거부한다("가져올 수 없음", 발견된 페이지 0).
 * 화면상 아무 증상이 없어서 한 달을 모르고 지나갔다.
 *
 * 도메인을 옮길 때는 DNS가 붙은 뒤에 이 값을 바꿔야 한다. 이 검사가 그 순서를
 * 강제한다.
 *
 * 다만 DNS를 아예 못 쓰는 환경에서도 빌드는 돌아야 한다. 외부 조회가 막힌
 * 샌드박스에서 이 검사가 오탐으로 빌드를 세운 적이 있다. 그래서 실패했을 때
 * 대조군 호스트도 함께 확인한다 — 대조군까지 전부 실패하면 도메인이 아니라
 * 이 환경이 DNS를 못 쓰는 것이므로 경고만 남기고 통과시킨다. 대조군은 되는데
 * SITE_URL만 안 되면 그때가 진짜 사고다.
 *
 * 대조군에는 github.com·registry.npmjs.org 같은 개발 인프라를 쓰지 않는다.
 * 프록시로 외부 DNS를 막은 환경도 이런 호스트는 허용 목록에 넣어두기 때문에,
 * 일반 도메인은 하나도 못 찾는데 대조군만 통과해서 오탐이 난다.
 * 일반 공개 도메인만 대조군으로 둔다.
 */
const siteHost = new URL(SITE_URL).hostname;
const CONTROL_HOSTS = ['example.com', 'cloudflare.com', 'iana.org'];

const resolves = async (host) => {
  try {
    await dns.lookup(host);
    return true;
  } catch {
    return false;
  }
};

if (!(await resolves(siteHost))) {
  const controlOk = (await Promise.all(CONTROL_HOSTS.map(resolves))).some(Boolean);
  if (controlOk) {
    console.error(
      `[seo] SITE_URL의 호스트 '${siteHost}'를 DNS에서 찾을 수 없습니다.\n` +
        `  이대로 배포하면 canonical과 sitemap이 존재하지 않는 도메인을 가리켜\n` +
        `  검색엔진이 사이트맵을 거부하고 색인이 무너집니다.\n` +
        `  도메인을 옮기는 중이라면 DNS 연결을 먼저 끝내세요.\n` +
        `  (현재 값은 VITE_SITE_URL 환경변수 또는 scripts/generate-seo.mjs·src/seo/site.ts의 기본값)`,
    );
    process.exit(1);
  }
  console.warn(
    `[seo] DNS 조회가 불가능한 환경이라 SITE_URL 호스트 검사를 건너뜁니다 ` +
      `(대조군 ${CONTROL_HOSTS.join('·')} 전부 실패). 배포 환경에서는 이 검사가 동작합니다.`,
  );
}
const SITE_NAME = 'OrangeLabs';
const OG_IMAGE = `${SITE_URL}/images/orangebox.png`;
const OG_IMAGE_WIDTH = 720;
const OG_IMAGE_HEIGHT = 720;

const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));

/*
 * 언어별 URL.
 *
 * 기본 언어(한국어)는 접두어가 없고 나머지는 /en, /ja, /zh-Hans, /zh-Hant 를
 * 쓴다. 설정은 src/seo/locales.json 한 곳에 있고 앱도 같은 파일을 읽는다.
 *
 * 블로그 개별 글은 언어별로 만들지 않는다. 제목·요약은 5개 언어로 번역돼
 * 있지만 본문 마크다운은 한국어뿐이어서, 언어별 URL을 만들면 영어 제목에
 * 한국어 본문이 붙은 페이지가 수백 개 생긴다. 목록 페이지는 번역된
 * 제목·요약만으로 완결되므로 언어별로 만든다.
 */
const localeCfg = readJson(path.join(root, 'src/seo/locales.json'));
const LANGS = localeCfg.languages;
const BASE_LANG = localeCfg.default;
const baseLocaleEntry = LANGS.find((l) => l.code === BASE_LANG);

const localeText = Object.fromEntries(
  LANGS.map((l) => [l.code, readJson(path.join(root, `src/i18n/locales/${l.code}.json`))]),
);

/** 기준 언어 경로를 해당 언어 경로로. src/i18n/locales.ts 의 localizedPath 와 같은 규칙. */
function localizedPath(basePath, lang) {
  const { prefix } = LANGS.find((l) => l.code === lang) ?? baseLocaleEntry;
  if (!prefix) return basePath;
  return basePath === '/' ? prefix : prefix + basePath;
}

const absUrl = (p) => (p === '/' ? `${SITE_URL}/` : SITE_URL + p);

const routes = readJson(path.join(root, 'src/seo/routes.json'));
const locale = localeText[BASE_LANG];
const blogData = readJson(path.join(root, 'public/tech_blog/tech_blog.json'));
const releases = readJson(path.join(root, 'public/release_notes/index.json'));
const orgSchema = readJson(path.join(root, 'src/seo/organization.json'));

if (!fs.existsSync(dist)) {
  console.error('[seo] dist 디렉터리가 없습니다. vite build 후에 실행하세요.');
  process.exit(1);
}

// ---------------------------------------------------------------- 블로그 글

const basePosts =
  blogData.find((d) => d.language === BASE_LANG)?.posts ??
  blogData.find((d) => d.language === 'en')?.posts ??
  [];

const slugOf = (md) => (md.split('/').at(-1) ?? '').replace(/\.md$/, '');
const isoDate = (s) => {
  const [y, m, d] = String(s).split('.');
  return y && m && d ? `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}` : undefined;
};

const posts = basePosts
  .map((p) => ({
    slug: slugOf(p.md),
    path: `/resources/tech-blog/${slugOf(p.md)}`,
    title: p.subject,
    description: p.content,
    lastmod: isoDate(p.createdAt),
    section: p.category,
  }))
  .filter((p) => p.slug);

// ------------------------------------------------------------- 릴리즈 노트

const releaseTitle = locale.releaseNotes?.title ?? '릴리즈 노트';

const releasePages = releases
  .filter((r) => r.slug)
  .map((r) => ({
    path: `/resources/release-notes/${r.slug}`,
    title: `${r.version} ${releaseTitle}`,
    description: (r.i18n?.[BASE_LANG] ?? r.i18n?.ko)?.excerpt ?? '',
    lastmod: r.date,
    body: r.body,
  }));

// ---------------------------------------------------------------- sitemap

const xmlEscape = (s) =>
  String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

/*
 * basePath 를 주면 언어판을 xhtml:link 로 함께 신고한다. HTML 의 hreflang 과
 * 같은 내용을 사이트맵에도 넣는 것으로, 구글은 둘 중 하나만 있어도 되지만
 * 양쪽이 일치하면 언어판을 더 빨리 묶는다.
 */
const urlEntry = ({ loc, lastmod, changefreq, priority, basePath }) =>
  [
    '  <url>',
    `    <loc>${xmlEscape(loc)}</loc>`,
    lastmod ? `    <lastmod>${lastmod}</lastmod>` : null,
    changefreq ? `    <changefreq>${changefreq}</changefreq>` : null,
    priority !== undefined ? `    <priority>${priority.toFixed(1)}</priority>` : null,
    ...(basePath
      ? [
          ...LANGS.map(
            (l) =>
              `    <xhtml:link rel="alternate" hreflang="${l.hreflang}" href="${xmlEscape(absUrl(localizedPath(basePath, l.code)))}" />`,
          ),
          `    <xhtml:link rel="alternate" hreflang="x-default" href="${xmlEscape(absUrl(localizedPath(basePath, BASE_LANG)))}" />`,
        ]
      : []),
    '  </url>',
  ]
    .filter(Boolean)
    .join('\n');

// 글 목록 페이지는 하위 글 중 가장 최근 날짜가 곧 수정일이다. 나머지 정적 페이지는
// 믿을 만한 날짜원이 없어 lastmod를 비운다. 틀린 날짜는 구글이 lastmod 전체를 무시하게 만든다.
const newest = (items) =>
  items
    .map((i) => i.lastmod)
    .filter(Boolean)
    .sort()
    .at(-1);
const indexLastmod = {
  '/resources/tech-blog': newest(posts),
  '/resources/release-notes': newest(releasePages),
};

/*
 * 정적 라우트와 릴리즈 노트는 언어마다 한 줄씩 넣는다.
 * 블로그 개별 글은 기본 언어 한 줄만 — 언어판을 만들지 않았으므로
 * basePath 를 주지 않아 alternate 도 붙지 않는다.
 */
const localizedEntries = LANGS.flatMap(({ code: lang }) => [
  ...routes.map((r) =>
    urlEntry({
      loc: absUrl(localizedPath(r.path, lang)),
      lastmod: indexLastmod[r.path],
      changefreq: r.changefreq,
      priority: lang === BASE_LANG ? r.priority : Math.max(0.1, r.priority - 0.1),
      basePath: r.path,
    }),
  ),
  ...releasePages.map((r) =>
    urlEntry({
      loc: absUrl(localizedPath(r.path, lang)),
      lastmod: r.lastmod,
      changefreq: 'yearly',
      priority: 0.6,
      basePath: r.path,
    }),
  ),
]);

const sitemap = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"' +
    ' xmlns:xhtml="http://www.w3.org/1999/xhtml">',
  ...localizedEntries,
  ...posts.map((p) =>
    urlEntry({
      loc: absUrl(p.path),
      lastmod: p.lastmod,
      changefreq: 'yearly',
      priority: 0.6,
    }),
  ),
  '</urlset>',
  '',
].join('\n');

const sitemapUrlCount = localizedEntries.length + posts.length;

fs.writeFileSync(path.join(dist, 'sitemap.xml'), sitemap, 'utf8');

// Google Search Console이 실제로 읽는 사이트맵. 내용은 sitemap.xml과 바이트
// 단위로 같고 경로만 다르다. 지우지 말 것 — 이유는 아래.
//
// /sitemap.xml 은 GSC에서 한 달 넘게 "가져올 수 없음 / 발견된 페이지 0 /
// 마지막으로 읽은 날짜 없음"으로 굳어 있다. 그 URL은 초기에 페이지 URL을 잘못
// 제출해 몇 번 실패했고, 이어서 SITE_URL이 연결되지 않은 도메인을 가리키던
// 기간 내내 거부당했다. 구글은 반복 실패한 사이트맵 URL의 재시도 간격을 크게
// 늘리므로, 파일을 고친 뒤에도 그 URL은 한동안 다시 시도되지 않는다.
//
// 같은 내용을 이력 없는 경로로 내보내자 즉시 읽혔다 (118 URL 전부 발견).
// 파일·서빙 문제가 아니라 그 URL에 붙은 실패 이력의 문제라는 뜻이다.
//
// robots.txt 에는 두 경로를 모두 적는다. 전에는 sitemap.xml 만 적어 뒀는데,
// 그러면 크롤러가 자동발견으로 찾을 수 있는 건 실패 이력이 박힌 URL 하나뿐이다.
// 실제로 동작하는 sitemap-1.xml 은 GSC에 수동 제출한 기록으로만 알려져 있어,
// 그 제출이 사라지면 구글은 읽히는 경로를 잃는다. robots.txt 는 Sitemap 줄을
// 여러 개 허용하고 두 파일은 내용이 같으므로, 둘 다 적어 두는 쪽이 안전하다.
//
// GSC의 /sitemap.xml 항목이 언젠가 성공으로 바뀌면 이 블록과 파일을 지워도 된다.
fs.writeFileSync(path.join(dist, 'sitemap-1.xml'), sitemap, 'utf8');

// ---------------------------------------------------------------------- RSS

/**
 * 기술 블로그 RSS 피드.
 *
 * 네이버 서치어드바이저의 'RSS 제출'용이자 일반 구독용이다. 네이버는 사이트맵만
 * 두면 새 글을 늦게 잡는데, RSS는 갱신 확인 주기가 짧아 주 1회 발행되는 블로그에
 * 효과가 크다. 구글도 RSS를 사이트맵 대체 포맷으로 받는다.
 *
 * 전문이 아니라 제목·요약·링크만 싣는다. 본문은 각 글 페이지에서 읽게 한다.
 */
const RSS_MAX = 50; // 피드 관례상 최근분만. 전체 목록은 사이트맵이 담당한다.

/** YYYY-MM-DD → RFC 822 (KST 기준). 형식이 어긋나면 undefined를 돌려 항목에서 뺀다. */
function rfc822(isoDate) {
  if (!isoDate) return undefined;
  const t = Date.parse(`${isoDate}T00:00:00+09:00`);
  if (Number.isNaN(t)) return undefined;
  // Date는 UTC로 들고 있으므로 +9시간 보정 후 UTC 필드를 읽으면 KST 벽시계가 된다.
  const k = new Date(t + 9 * 3600 * 1000);
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][k.getUTCDay()];
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][
    k.getUTCMonth()
  ];
  const p = (n) => String(n).padStart(2, '0');
  return `${day}, ${p(k.getUTCDate())} ${mon} ${k.getUTCFullYear()} ${p(k.getUTCHours())}:${p(k.getUTCMinutes())}:${p(k.getUTCSeconds())} +0900`;
}

const feedPosts = [...posts]
  .sort((a, b) => String(b.lastmod ?? '').localeCompare(String(a.lastmod ?? '')))
  .slice(0, RSS_MAX);

const rssChannel = locale.seo.techBlog;

const rss = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
  '  <channel>',
  `    <title>${xmlEscape(`${rssChannel.title} | ${SITE_NAME}`)}</title>`,
  `    <link>${xmlEscape(`${SITE_URL}/resources/tech-blog`)}</link>`,
  `    <description>${xmlEscape(rssChannel.description)}</description>`,
  '    <language>ko</language>',
  `    <atom:link href="${xmlEscape(`${SITE_URL}/rss.xml`)}" rel="self" type="application/rss+xml" />`,
  feedPosts.length && rfc822(feedPosts[0].lastmod)
    ? `    <lastBuildDate>${rfc822(feedPosts[0].lastmod)}</lastBuildDate>`
    : null,
  ...feedPosts.map((p) =>
    [
      '    <item>',
      `      <title>${xmlEscape(p.title)}</title>`,
      `      <link>${xmlEscape(SITE_URL + p.path)}</link>`,
      `      <guid isPermaLink="true">${xmlEscape(SITE_URL + p.path)}</guid>`,
      `      <description>${xmlEscape(p.description)}</description>`,
      p.section ? `      <category>${xmlEscape(p.section)}</category>` : null,
      rfc822(p.lastmod) ? `      <pubDate>${rfc822(p.lastmod)}</pubDate>` : null,
      '    </item>',
    ]
      .filter(Boolean)
      .join('\n'),
  ),
  '  </channel>',
  '</rss>',
  '',
]
  .filter(Boolean)
  .join('\n');

fs.writeFileSync(path.join(dist, 'rss.xml'), rss, 'utf8');

// ---------------------------------------------------------------- robots.txt

const robotsPath = path.join(dist, 'robots.txt');
if (fs.existsSync(robotsPath)) {
  // 두 경로를 모두 알린다 — 이유는 sitemap-1.xml 을 내보내는 위쪽 주석 참고.
  const robots = fs
    .readFileSync(robotsPath, 'utf8')
    .replace(
      /^Sitemap:.*(?:\nSitemap:.*)*$/m,
      `Sitemap: ${SITE_URL}/sitemap.xml\nSitemap: ${SITE_URL}/sitemap-1.xml`,
    );
  fs.writeFileSync(robotsPath, robots, 'utf8');
}

// ---------------------------------------------------------------- 사전 렌더링

const indexPath = path.join(dist, 'index.html');
const indexHtml = fs.readFileSync(indexPath, 'utf8');

const SEO_BLOCK = /<!--\s*seo:start\s*-->[\s\S]*?<!--\s*seo:end\s*-->/;
if (!SEO_BLOCK.test(indexHtml)) {
  console.error('[seo] index.html에서 seo:start ~ seo:end 마커를 찾지 못했습니다.');
  process.exit(1);
}

const attrEscape = (s) =>
  String(s)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

const htmlEscape = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * 홈에 넣을 Organization / WebSite 구조화 데이터.
 *
 * src/seo/organization.ts 도 같은 JSON을 읽어 런타임에 넣지만, 그쪽은 JS가
 * 실행돼야 나타난다. 네이버·다음은 JS를 실행하지 않고 구글도 렌더링을 별도
 * 큐로 미루므로, 브랜드 검색에 쓰이는 이 신호는 원본 HTML에 있어야 한다.
 *
 * data-seo-static을 붙인다 — main.tsx가 런타임에 걷어내고 Seo.tsx가 자기 것을
 * 다시 넣으므로 중복이 생기지 않는다.
 */
// organization.json 의 '_' 로 시작하는 키는 그 파일에 적어 둔 메모라 걷어낸다.
// src/seo/organization.ts 에도 같은 규칙이 있다.
const orgJsonLd = JSON.stringify(orgSchema, (k, v) =>
  k.startsWith('_') ? undefined : v,
).replaceAll('{{SITE_URL}}', SITE_URL);

/**
 * 언어별 URL 신고(hreflang). 모든 언어판이 서로를 가리켜야 구글이 묶어 준다.
 * x-default 는 언어가 맞지 않는 방문자에게 보여 줄 판으로 기본 언어를 쓴다.
 * basePath 가 없으면(언어판이 없는 페이지) 아무것도 내보내지 않는다.
 */
function alternateLinks(basePath) {
  if (!basePath) return [];
  return [
    ...LANGS.map(
      (l) =>
        `<link data-seo-static rel="alternate" hreflang="${l.hreflang}" href="${attrEscape(absUrl(localizedPath(basePath, l.code)))}" />`,
    ),
    `<link data-seo-static rel="alternate" hreflang="x-default" href="${attrEscape(absUrl(localizedPath(basePath, BASE_LANG)))}" />`,
  ];
}

function metaBlock({ title, description, url, type, lastmod, section, jsonLd, lang, basePath }) {
  const entry = LANGS.find((l) => l.code === (lang ?? BASE_LANG)) ?? baseLocaleEntry;
  const t = attrEscape(title);
  const d = attrEscape(description);
  const u = attrEscape(url);
  return [
    '<!-- seo:start -->',
    `<title data-seo-static>${htmlEscape(title)}</title>`,
    `<meta data-seo-static name="description" content="${d}" />`,
    `<link data-seo-static rel="canonical" href="${u}" />`,
    ...alternateLinks(basePath),
    '<meta data-seo-static name="robots" content="index, follow, max-image-preview:large" />',
    `<meta data-seo-static property="og:site_name" content="${SITE_NAME}" />`,
    `<meta data-seo-static property="og:type" content="${type}" />`,
    `<meta data-seo-static property="og:title" content="${t}" />`,
    `<meta data-seo-static property="og:description" content="${d}" />`,
    `<meta data-seo-static property="og:url" content="${u}" />`,
    `<meta data-seo-static property="og:image" content="${OG_IMAGE}" />`,
    `<meta data-seo-static property="og:image:width" content="${OG_IMAGE_WIDTH}" />`,
    `<meta data-seo-static property="og:image:height" content="${OG_IMAGE_HEIGHT}" />`,
    `<meta data-seo-static property="og:locale" content="${entry.ogLocale}" />`,
    lastmod
      ? `<meta data-seo-static property="article:published_time" content="${lastmod}" />`
      : null,
    section
      ? `<meta data-seo-static property="article:section" content="${attrEscape(section)}" />`
      : null,
    '<meta data-seo-static name="twitter:card" content="summary_large_image" />',
    `<meta data-seo-static name="twitter:title" content="${t}" />`,
    `<meta data-seo-static name="twitter:description" content="${d}" />`,
    `<meta data-seo-static name="twitter:image" content="${OG_IMAGE}" />`,
    jsonLd
      ? `<script type="application/ld+json" data-seo-static>${jsonLd.replace(/</g, '\\u003c')}</script>`
      : null,
    '<!-- seo:end -->',
  ]
    .filter(Boolean)
    .join('\n    ');
}

/**
 * JS를 실행하지 않는 크롤러(네이버 Yeti 등)에 보여줄 최소한의 본문.
 * createRoot().render()가 #root의 자식을 통째로 교체하므로 실제 화면에는 영향이 없다.
 */
function crawlerNavFor(lang) {
  const seo = localeText[lang].seo;
  return routes
    .filter((r) => seo[r.key])
    .map(
      (r) =>
        `<li><a href="${attrEscape(localizedPath(r.path, lang))}">${htmlEscape(seo[r.key].title)}</a></li>`,
    )
    .join('');
}

/**
 * 목록 페이지에서 개별 글로 내려가는 링크.
 *
 * 이게 없으면 블로그 68편과 릴리즈 노트는 사이트맵으로만 발견된다. 발견 경로가
 * 하나뿐이면 사이트맵 수집이 막히는 순간 84개 URL 중 14개만 남는다. 실제로
 * 네이버는 목록 페이지의 제목·설명만 읽고 개별 글은 하나도 보지 못했다.
 * 목록 → 글 링크를 원본 HTML에 박아 두면 JS를 실행하지 않는 크롤러도
 * 링크를 타고 전부 도달할 수 있다.
 */
const childLinks = {
  '/resources/tech-blog': posts,
  '/resources/release-notes': releasePages,
};

function linkList(items) {
  const li = items
    .map((i) => `<li><a href="${attrEscape(i.path)}">${htmlEscape(i.title)}</a></li>`)
    .join('');
  return `<nav><ul>${li}</ul></nav>`;
}

/*
 * 글 본문을 원본 HTML에 박아 넣는다.
 *
 * 이게 없으면 블로그 글 페이지는 제목과 요약 423자만 담긴 채로 나간다.
 * 본문은 클라이언트가 /tech_blog/md/*.md 를 fetch해서 그리므로, JS를 실행하지
 * 않는 크롤러에게는 118편 전부가 thin content로 보인다. 평균 4,481자짜리 글이
 * 423자로 보이면 개별 글이 롱테일 검색어로 잡히지 않고, thin page가 118개
 * 쌓이면 도메인 전체 평가에도 불리하다.
 *
 * 런타임에는 createRoot().render()가 #root를 통째로 교체하므로 여기 넣은
 * 본문은 저절로 사라진다. 이중 렌더링이나 hydration 불일치는 생기지 않는다.
 *
 * 클라이언트(src/components/Markdown.tsx)와 같은 react-markdown·remark-gfm을
 * 쓰되 Tailwind 클래스는 입히지 않는다. 크롤러에게 필요한 건 의미 구조(h2·p·
 * ul·code)와 텍스트뿐이고, 어차피 화면에는 쓰이지 않는다.
 *
 * react-markdown은 rehype-raw 없이는 원본 HTML을 렌더하지 않고 escape하므로,
 * 마크다운에 섞인 HTML이 우리 페이지 구조를 깨뜨릴 수 없다.
 */
/** src/pages/Resources/TechBlogContent.tsx의 stripFrontMatter와 같은 규칙. */
const stripFrontMatter = (md) => md.replace(/^---[\s\S]*?---\n/, '');

/** 본문이 비어 보이는 페이지를 잡아내기 위한 집계. */
const bodyStats = [];

/**
 * 마크다운에서 오지 않은 본문도 같은 가드에 올린다.
 * 비한국어 릴리즈 노트는 번역된 항목으로 본문을 만들므로 파일이 없다.
 */
function recordBody(label, html) {
  bodyStats.push({
    publicPath: label,
    chars: html ? html.replace(/<[^>]+>/g, '').trim().length : 0,
    missing: !html,
  });
  return html;
}

/** publicPath는 public/ 기준 절대 경로(예: /tech_blog/md/foo.md). */
function renderMarkdownBody(publicPath) {
  const file = path.join(root, 'public', publicPath);
  if (!fs.existsSync(file)) {
    bodyStats.push({ publicPath, chars: 0, missing: true });
    return undefined;
  }
  const md = stripFrontMatter(fs.readFileSync(file, 'utf8'));
  const html = renderToStaticMarkup(createElement(Markdown, { remarkPlugins: [remarkGfm] }, md));
  bodyStats.push({ publicPath, chars: html.replace(/<[^>]+>/g, '').trim().length });
  return html;
}

/*
 * 본문 삽입이 조용히 되돌아가는 것을 막는다.
 *
 * 마크다운 경로 규칙이 바뀌거나 파일이 빠지면 페이지는 멀쩡히 생성되고 빌드도
 * 통과한다. 겉으로는 아무 증상이 없지만 크롤러에게는 그 글이 다시 제목·요약만
 * 있는 thin page로 보인다. 이번에 118편이 그 상태로 한참 나가 있었다.
 * 그래서 빈 본문은 경고로 넘기지 않고 빌드를 세운다.
 */
function assertBodiesRendered() {
  const MIN_CHARS = 400;
  const bad = bodyStats.filter((b) => b.missing || b.chars < MIN_CHARS);
  if (bad.length) {
    console.error(
      `[seo] 본문이 비어 있거나 ${MIN_CHARS}자 미만인 페이지가 ${bad.length}개 있습니다.\n` +
        bad
          .map((b) => `  ${b.missing ? '파일 없음' : `${b.chars}자`} — ${b.publicPath}`)
          .join('\n') +
        `\n  이대로 배포하면 해당 글이 크롤러에게 제목·요약만 있는 thin page로 보입니다.`,
    );
    process.exit(1);
  }
  const chars = bodyStats.map((b) => b.chars);
  const avg = Math.round(chars.reduce((a, c) => a + c, 0) / chars.length);
  console.log(
    `[seo] 본문 사전 렌더링 ${bodyStats.length}개 — 평균 ${avg}자 ` +
      `(최소 ${Math.min(...chars)} · 최대 ${Math.max(...chars)})`,
  );
}

function fallbackBody({ heading, title, description, links, body, nav }) {
  return (
    '<div id="root">' +
    '<div data-seo-fallback>' +
    `<h1>${htmlEscape(heading ?? title)}</h1>` +
    `<p>${htmlEscape(description)}</p>` +
    (body ? `<article>${body}</article>` : '') +
    (links?.length ? linkList(links) : '') +
    `<nav><ul>${nav}</ul></nav>` +
    '</div>' +
    '</div>'
  );
}

/*
 * routePath 는 이미 언어 접두어가 붙은 최종 경로다.
 * <html lang> 은 React가 렌더링하지 못하므로 여기서 직접 바꿔 둔다 —
 * JS를 실행하지 않는 크롤러에게는 이 값이 그 페이지의 언어다.
 */
function writePage(routePath, meta) {
  const entry = LANGS.find((l) => l.code === (meta.lang ?? BASE_LANG)) ?? baseLocaleEntry;
  const html = indexHtml
    .replace('<html lang="ko">', `<html lang="${entry.htmlLang}">`)
    .replace(SEO_BLOCK, metaBlock(meta))
    .replace('<div id="root"></div>', fallbackBody(meta));

  const outDir = routePath === '/' ? dist : path.join(dist, routePath);
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'index.html'), html, 'utf8');
}

/*
 * 구조화 데이터. src/seo/breadcrumb.ts · src/components/RouteSeo.tsx ·
 * 블로그/릴리즈 노트 페이지 컴포넌트가 런타임에 넣는 것과 같은 모양이다.
 * 사전 렌더링 쪽은 data-seo-static 으로 나가 main.tsx 가 걷어내고 React 쪽이
 * 다시 넣는다 — 구글은 JS 실행 뒤 화면을, JS를 안 쓰는 크롤러는 이쪽을 본다.
 */
const ORG_ID = `${SITE_URL}/#organization`;
const brandNameOf = (lang) => (LANGS.find((l) => l.code === lang) ?? baseLocaleEntry).brandName;
const PUBLISHER = {
  '@type': 'Organization',
  '@id': ORG_ID,
  name: SITE_NAME,
  url: `${SITE_URL}/`,
  logo: { '@type': 'ImageObject', url: `${SITE_URL}/images/orangelabs_mark_logo.png` },
};

/** crumbs: [{ name, path }] — path 는 언어 접두어까지 붙은 최종 경로 */
function breadcrumbLd(crumbs) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: crumbs.map((c, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: c.name,
      item: absUrl(c.path),
    })),
  };
}

const withBrand = (title, lang) => {
  const { brandSuffix } = LANGS.find((l) => l.code === lang) ?? baseLocaleEntry;
  return title.includes(SITE_NAME) ? title : `${title} | ${brandSuffix}`;
};

/** 해당 언어의 글 목록 (제목·요약만 번역돼 있다). 경로는 한국어 글 주소. */
function postsFor(lang) {
  const key = (LANGS.find((l) => l.code === lang) ?? baseLocaleEntry).dataKey;
  const list = blogData.find((d) => d.language === key)?.posts ?? basePosts;
  return list
    .map((p) => ({
      slug: slugOf(p.md),
      path: `/resources/tech-blog/${slugOf(p.md)}`,
      title: p.subject,
      description: p.content,
      lastmod: isoDate(p.createdAt),
      section: p.category,
    }))
    .filter((p) => p.slug);
}

/** 해당 언어의 릴리즈 노트. 항목(items)은 번역돼 있고 본문 마크다운은 한국어뿐이다. */
function releasesFor(lang) {
  const key = (LANGS.find((l) => l.code === lang) ?? baseLocaleEntry).dataKey;
  const title = localeText[lang].releaseNotes?.title ?? releaseTitle;
  return releases
    .filter((r) => r.slug)
    .map((r) => {
      const t = r.i18n?.[key] ?? r.i18n?.[BASE_LANG];
      return {
        path: `/resources/release-notes/${r.slug}`,
        title: `${r.version} ${title}`,
        description: t?.excerpt ?? '',
        lastmod: r.date,
        items: r.items,
        text: t,
        body: r.body,
      };
    });
}

/*
 * 비한국어 릴리즈 노트의 본문. ko.md 는 한국어뿐이라 그대로 넣으면 영어
 * 제목에 한국어 본문이 붙으므로, 번역된 항목(items)으로 본문을 만든다.
 * 화면에 보이는 내용과 같다 — ReleaseNoteContent 도 이 항목들을 그린다.
 */
function releaseItemsBody(release) {
  const { items, text } = release;
  if (!text?.items) return undefined;
  const html = items
    .map(({ key }) => {
      const it = text.items[key];
      if (!it) return '';
      return [
        it.title ? `<h2>${htmlEscape(it.title)}</h2>` : '',
        it.sub ? `<p><em>${htmlEscape(it.sub)}</em></p>` : '',
        it.desc ? `<p>${htmlEscape(it.desc)}</p>` : '',
      ].join('');
    })
    .join('');
  return html || undefined;
}

for (const { code: lang } of LANGS) {
  const seo = localeText[lang].seo;
  const nav = crawlerNavFor(lang);
  const langPosts = postsFor(lang);
  const langReleases = releasesFor(lang);

  // 목록 페이지 → 개별 글 링크. 블로그 글은 언어판이 없어 한국어 주소로 보낸다.
  const links = {
    '/resources/tech-blog': langPosts,
    '/resources/release-notes': langReleases.map((r) => ({
      ...r,
      path: localizedPath(r.path, lang),
    })),
  };

  for (const route of routes) {
    const entry = seo[route.key];
    if (!entry) {
      console.warn(`[seo] ${lang} 로케일에 seo.${route.key} 항목이 없어 건너뜁니다.`);
      continue;
    }
    writePage(localizedPath(route.path, lang), {
      lang,
      basePath: route.path,
      title: withBrand(entry.title, lang),
      heading: entry.title,
      description: entry.description,
      url: absUrl(localizedPath(route.path, lang)),
      type: 'website',
      links: links[route.path],
      nav,
      jsonLd:
        route.path === '/'
          ? orgJsonLd
          : JSON.stringify([
              breadcrumbLd([
                { name: brandNameOf(lang), path: localizedPath('/', lang) },
                { name: entry.title, path: localizedPath(route.path, lang) },
              ]),
            ]),
    });
  }

  for (const release of langReleases) {
    writePage(localizedPath(release.path, lang), {
      lang,
      basePath: release.path,
      title: withBrand(release.title, lang),
      heading: release.title,
      description: release.description,
      url: absUrl(localizedPath(release.path, lang)),
      type: 'article',
      lastmod: release.lastmod,
      nav,
      jsonLd: JSON.stringify([
        breadcrumbLd([
          { name: brandNameOf(lang), path: localizedPath('/', lang) },
          {
            name: seo.releaseNotes?.title ?? releaseTitle,
            path: localizedPath('/resources/release-notes', lang),
          },
          { name: release.title, path: localizedPath(release.path, lang) },
        ]),
      ]),
      body:
        lang === BASE_LANG
          ? release.body
            ? renderMarkdownBody(release.body)
            : undefined
          : recordBody(localizedPath(release.path, lang), releaseItemsBody(release)),
    });
  }
}

/*
 * 블로그 개별 글은 기본 언어만 만든다 — 본문 마크다운이 한국어뿐이다.
 * 접두어가 붙은 주소로 들어와도 Seo 컴포넌트가 canonical을 이 주소로
 * 고정하므로 중복으로 색인되지 않는다.
 */
const nav = crawlerNavFor(BASE_LANG);
for (const post of posts) {
  writePage(post.path, {
    lang: BASE_LANG,
    title: withBrand(post.title, BASE_LANG),
    heading: post.title,
    description: post.description,
    url: absUrl(post.path),
    type: 'article',
    lastmod: post.lastmod,
    section: post.section,
    nav,
    jsonLd: JSON.stringify([
      {
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        headline: post.title,
        description: post.description,
        datePublished: post.lastmod,
        articleSection: post.section,
        inLanguage: BASE_LANG,
        mainEntityOfPage: { '@type': 'WebPage', '@id': absUrl(post.path) },
        author: { '@type': 'Organization', '@id': ORG_ID, name: SITE_NAME, url: `${SITE_URL}/` },
        publisher: PUBLISHER,
      },
      breadcrumbLd([
        { name: brandNameOf(BASE_LANG), path: '/' },
        { name: localeText[BASE_LANG].seo.techBlog.title, path: '/resources/tech-blog' },
        { name: post.title, path: post.path },
      ]),
    ]),
    body: renderMarkdownBody(`/tech_blog/md/${post.slug}.md`),
  });
}

assertBodiesRendered();

// ---------------------------------------------------- 검색엔진 소유권 확인

// 검색엔진은 meta 태그 하나로 사이트 소유권을 확인한다. Google·네이버 모두 JS를
// 실행하지 않고 원본 HTML만 읽으므로, 태그가 index.html에서 빠지거나
// seo:start ~ seo:end 안으로 들어가(경로별 교체 대상이 되어) 사라지면 인증이
// 조용히 풀린다. data-seo-static이 붙어도 main.tsx가 런타임에 걷어내므로
// 붙이면 안 된다.
// 생성된 모든 HTML에 남아 있는지 확인하고, 하나라도 빠지면 빌드를 세운다.
const VERIFICATION_METAS = [
  { label: 'Google Search Console', attr: 'name="google-site-verification"' },
  { label: '네이버 서치어드바이저', attr: 'name="naver-site-verification"' },
];

function collectHtml(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return collectHtml(full);
    return e.name.endsWith('.html') ? [full] : [];
  });
}

const htmlFiles = collectHtml(dist).map((f) => ({ f, html: fs.readFileSync(f, 'utf8') }));

let verificationFailed = false;
for (const { label, attr } of VERIFICATION_METAS) {
  const missing = htmlFiles.filter(({ html }) => !html.includes(attr));
  if (missing.length) {
    verificationFailed = true;
    console.error(
      `[seo] ${label} 확인 메타 태그(${attr})가 없는 HTML ${missing.length}개:\n` +
        missing.map(({ f }) => `  - ${path.relative(dist, f)}`).join('\n') +
        '\nindex.html의 seo:start ~ seo:end 바깥에 태그가 있는지 확인하세요.',
    );
  }
}
if (verificationFailed) process.exit(1);

console.log(`[seo] rss.xml — 기술 블로그 최근 ${feedPosts.length}편`);
console.log(
  `[seo] sitemap.xml (${sitemapUrlCount}개 URL) · ` +
    `라우트 ${routes.length}개 + 릴리즈 노트 ${releasePages.length}건을 ` +
    `${LANGS.length}개 언어로 (${LANGS.map((l) => l.code).join('·')}) + ` +
    `블로그 ${posts.length}편(${BASE_LANG} 전용) · 기준 도메인 ${SITE_URL}`,
);
console.log(
  `[seo] 소유권 확인 태그(${VERIFICATION_METAS.map((v) => v.label).join(' · ')}) — ` +
    `HTML ${htmlFiles.length}개 전부 확인`,
);
