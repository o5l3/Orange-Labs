import { useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Seo from './Seo';
import { organizationJsonLd } from '../seo/organization';
import routes from '../seo/routes.json';
import { SITE_NAME, ORG_ID, absoluteUrl } from '../seo/site';
import { breadcrumbLd } from '../seo/breadcrumb';
import { localeOf, localizedPath, splitLangPath } from '../i18n/locales';

/** 블로그 글·릴리즈 노트 상세는 각 데이터를 가진 페이지 컴포넌트가 직접 Seo를 렌더링한다. */
const DETAIL_PATH = /^\/resources\/(tech-blog|release-notes)\/[^/]+$/;

const FAQ_COUNT = 7;

/**
 * 경로 → 메타데이터 매핑을 한곳에서 처리한다.
 * Layout에 한 번만 붙여두면 모든 정적 라우트가 자동으로 커버된다.
 */
export default function RouteSeo() {
  const { pathname } = useLocation();
  const { t } = useTranslation();

  /*
   * 언어 접두어(/en, /ja …)를 떼고 기준 경로로 라우트를 찾는다.
   *
   * 언어별 URL을 도입하면서 이걸 빠뜨려, /en/pricing 같은 비한국어 페이지가
   * 전부 라우트 목록에서 못 찾혀 "페이지 없음 + noindex"로 렌더링됐다.
   * 사전 렌더링 HTML은 정상이었지만 구글은 JS 실행 뒤의 화면을 색인하므로
   * 비한국어 페이지 104개가 색인 거부 신호를 내고 있었다(2026-11-10 ~ 12-21).
   */
  const { lang, basePath } = splitLangPath(pathname);
  const path = basePath === '/' ? '/' : basePath.replace(/\/+$/, '');
  const here = absoluteUrl(localizedPath(path, lang));
  const publisher = {
    '@type': 'Organization',
    '@id': ORG_ID,
    name: SITE_NAME,
    url: absoluteUrl('/'),
  };

  if (DETAIL_PATH.test(path)) return null;

  const route = routes.find((r) => r.path === path);
  if (!route) return <Seo seoKey="notFound" path={path} noindex />;

  const jsonLd: Record<string, unknown>[] = [];

  if (route.key === 'home') {
    jsonLd.push(...organizationJsonLd);
  } else {
    // 홈 외의 페이지는 "홈 > 현재 페이지" 2단 브레드크럼을 노출한다.
    jsonLd.push(
      breadcrumbLd([
        { name: localeOf(lang).brandName, path: localizedPath('/', lang) },
        { name: t(`seo.${route.key}.title`), path: localizedPath(path, lang) },
      ]),
    );
  }

  if (route.key === 'otc') {
    jsonLd.push({
      '@context': 'https://schema.org',
      '@type': 'SoftwareApplication',
      name: 'Orange The Client',
      applicationCategory: 'BusinessApplication',
      operatingSystem: 'Windows',
      description: t('seo.otc.description'),
      url: here,
      publisher,
    });
  }

  if (route.key === 'support') {
    jsonLd.push({
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: Array.from({ length: FAQ_COUNT }, (_, i) => ({
        '@type': 'Question',
        name: t(`support.faq_${i + 1}_q`),
        acceptedAnswer: { '@type': 'Answer', text: t(`support.faq_${i + 1}_a`) },
      })),
    });
  }

  if (route.key === 'techBlog') {
    jsonLd.push({
      '@context': 'https://schema.org',
      '@type': 'Blog',
      name: t('seo.techBlog.title'),
      description: t('seo.techBlog.description'),
      url: here,
      publisher,
    });
  }

  return <Seo seoKey={route.key} path={path} jsonLd={jsonLd} />;
}
