import { useTranslation } from 'react-i18next';

export default function Partners() {
  const { t } = useTranslation();

  return (
    <div>
      {/* Hero */}
      <section
        className="py-24 px-4 sm:px-6"
        style={{
          background: 'linear-gradient(135deg, var(--bg) 0%, var(--surface) 100%)',
          position: 'relative',
          overflow: 'hidden',
        }}
      >
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              'radial-gradient(ellipse 50% 50% at 50% 30%, rgba(249,115,22,0.08) 0%, transparent 70%)',
          }}
        />
        <div className="relative max-w-4xl mx-auto text-center">
          <div
            className="inline-block px-3 py-1 text-xs font-semibold rounded-full mb-6 tracking-wider"
            style={{
              backgroundColor: 'rgba(249,115,22,0.1)',
              color: 'var(--accent)',
              border: '1px solid rgba(249,115,22,0.3)',
            }}
          >
            {t('partners.badge')}
          </div>
          <h1 className="text-4xl sm:text-5xl font-bold mb-6" style={{ color: 'var(--fg)' }}>
            {t('partners.title')}
          </h1>
          <p className="text-lg max-w-2xl mx-auto" style={{ color: 'var(--fg-muted)', lineHeight: '1.7' }}>
            {t('partners.desc')}
          </p>
        </div>
      </section>

      {/* Become a Partner */}
      <section className="py-20 px-4 sm:px-6" style={{ backgroundColor: 'var(--bg-deep)' }}>
        <div
          className="max-w-3xl mx-auto rounded-2xl p-12 text-center"
          style={{
            background: 'linear-gradient(135deg, var(--surface) 0%, var(--surface) 100%)',
            border: '1px solid var(--border-2)',
          }}
        >
          <div
            className="inline-block px-3 py-1 text-xs font-semibold rounded-full mb-6 tracking-wider"
            style={{
              backgroundColor: 'rgba(249,115,22,0.1)',
              color: 'var(--accent)',
              border: '1px solid rgba(249,115,22,0.3)',
            }}
          >
            PARTNERSHIP
          </div>
          <h2 className="text-2xl sm:text-3xl font-bold mb-4" style={{ color: 'var(--fg)' }}>
            {t('partners.become_title')}
          </h2>
          <p className="mb-8 max-w-lg mx-auto" style={{ color: 'var(--fg-muted)', lineHeight: '1.7' }}>
            {t('partners.become_desc')}
          </p>
          <a
            href="https://orangesys.co.kr/contact/inquiry"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-block px-8 py-3 rounded-full font-semibold transition-all"
            style={{ backgroundColor: 'var(--accent)', color: '#fff' }}
            onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--accent-strong)')}
            onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'var(--accent)')}
          >
            {t('partners.become_cta')}
          </a>
        </div>
      </section>
    </div>
  );
}
