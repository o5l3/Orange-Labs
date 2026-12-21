import { absoluteUrl } from './site';

export interface Crumb {
  name: string;
  /** 언어 접두어까지 붙은 최종 경로 (예: /en/resources/tech-blog) */
  path: string;
}

/**
 * 경로 표시용 구조화 데이터(BreadcrumbList).
 *
 * 이게 있으면 구글이 검색 결과의 주소 줄을 `www.orangelabs.xyz › tech-blog › …`
 * 대신 `오렌지랩스 › 기술 블로그`처럼 이름으로 보여 주고, 사이트 계층을 파악하는
 * 데도 쓴다. scripts/generate-seo.mjs 가 사전 렌더링 HTML에 같은 모양으로 넣는다.
 */
export function breadcrumbLd(crumbs: Crumb[]): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: crumbs.map((c, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: c.name,
      item: absoluteUrl(c.path),
    })),
  };
}
