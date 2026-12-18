import { useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { LEGAL_LAST_UPDATED, LEGAL_SECTIONS, normalizeLegalTab, type LegalSectionId } from '@metaserch/shared';
import { SegmentedPillTabs } from '../components/SegmentedPillTabs';

type LegalFilterTab = 'all' | LegalSectionId;

export function LegalPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = normalizeLegalTab(searchParams.get('tab'));

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [activeTab]);

  const visibleSections = activeTab === 'all'
    ? LEGAL_SECTIONS
    : LEGAL_SECTIONS.filter((s) => s.id === activeTab);

  const handleTabChange = (next: LegalFilterTab) => {
    const updated = new URLSearchParams(searchParams);
    if (next === 'all') {
      updated.delete('tab');
    } else {
      updated.set('tab', next);
    }
    setSearchParams(updated, { replace: true });
  };

  return (
    <>
      <header className="top-bar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button
            type="button"
            className="pill-btn"
            onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/settings'))}
          >
            Back
          </button>
          <span className="brand-mark">Legal &amp; Policies</span>
        </div>
        <span style={{ color: 'var(--text-muted)', fontSize: '0.78rem', fontWeight: 700 }}>
          Updated {LEGAL_LAST_UPDATED}
        </span>
      </header>

      <main className="page-container page-medium" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div className="horiz-chips-scroll" style={{ paddingBottom: 4 }}>
          <SegmentedPillTabs
            ariaLabel="Filter legal policies"
            className="seg-dock-fit"
            size="sm"
            value={activeTab}
            onChange={handleTabChange}
            options={[
              { id: 'all', label: 'All' },
              { id: 'disclaimer', label: 'Disclaimer' },
              { id: 'terms', label: 'Terms' },
              { id: 'privacy', label: 'Privacy' },
              { id: 'dmca', label: 'DMCA' },
              { id: 'attribution', label: 'Attribution' }
            ]}
          />
        </div>

        {visibleSections.map((section) => (
          <section
            key={section.id}
            id={`legal-${section.id}`}
            className="surface-card"
            style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 10 }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <span
                style={{
                  fontSize: '0.68rem',
                  fontWeight: 800,
                  letterSpacing: '0.07em',
                  color: 'var(--accent-cyan)',
                  background: 'rgba(25, 198, 230, 0.12)',
                  border: '1px solid rgba(25, 198, 230, 0.32)',
                  padding: '3px 8px',
                  borderRadius: 6
                }}
              >
                {section.badge}
              </span>
            </div>
            <h1 style={{ margin: 0, fontSize: '1.12rem', fontWeight: 800 }}>{section.title}</h1>
            <p style={{ margin: 0, color: 'var(--text-primary)', fontSize: '0.9rem', lineHeight: 1.55 }}>
              {section.summary}
            </p>
            <ul style={{ margin: '2px 0 0', paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 7, color: 'var(--text-muted)', fontSize: '0.86rem', lineHeight: 1.5 }}>
              {section.bullets.map((bullet, idx) => (
                <li key={idx}>{bullet}</li>
              ))}
            </ul>
          </section>
        ))}
      </main>
    </>
  );
}
