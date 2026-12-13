import { useState } from 'react';

const DISMISSED = 'pba.previous-version-banner';

/**
 * This app is the previous version, served at /old. The new app owns /.
 * A small pill says so and links across; it can be dismissed for the session.
 */
export default function PreviousVersionBanner() {
  const [hidden, setHidden] = useState(() => {
    try {
      return sessionStorage.getItem(DISMISSED) === '1';
    } catch {
      return false;
    }
  });
  if (hidden) return null;

  const dismiss = () => {
    try {
      sessionStorage.setItem(DISMISSED, '1');
    } catch {
      // Storage blocked: hide for this page view only.
    }
    setHidden(true);
  };

  return (
    <div
      role="note"
      style={{
        position: 'fixed',
        top: 'calc(env(safe-area-inset-top, 0px) + 8px)',
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 10000,
        display: 'flex',
        alignItems: 'center',
        gap: '0.5rem',
        padding: '0.35rem 0.5rem 0.35rem 0.85rem',
        borderRadius: '999px',
        background: 'rgba(12,12,14,0.88)',
        border: '1px solid rgba(197,160,89,0.35)',
        color: '#e7e5e4',
        font: '500 12px/1.3 system-ui, -apple-system, sans-serif',
        whiteSpace: 'nowrap',
      }}
    >
      <span>You’re viewing the previous version.</span>
      <a href="/" style={{ color: '#C5A059', fontWeight: 600, textDecoration: 'none' }}>
        Open the new app →
      </a>
      <button
        type="button"
        onClick={dismiss}
        aria-label="Dismiss"
        style={{
          background: 'none',
          border: 'none',
          color: '#a8a29e',
          cursor: 'pointer',
          fontSize: '14px',
          lineHeight: 1,
          padding: '0 0.25rem',
        }}
      >
        ×
      </button>
    </div>
  );
}
