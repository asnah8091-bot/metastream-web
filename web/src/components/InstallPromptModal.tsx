import {
  canTriggerNativeInstall,
  isIosDevice,
  isRunningStandalone,
  triggerNativeInstall
} from '../services/installAndNotify';

interface Props {
  open: boolean;
  onClose: () => void;
}

export function InstallPromptModal({ open, onClose }: Props) {
  if (!open) return null;

  const installed = isRunningStandalone();
  const canPrompt = canTriggerNativeInstall();
  const ios = isIosDevice();

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Install MetaSerch">
      <div className="modal-sheet">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <h2 style={{ margin: 0, fontSize: '1.15rem' }}>Install MetaSerch App</h2>
          <button className="pill-btn" onClick={onClose}>Close</button>
        </div>

        {installed ? (
          <p style={{ color: 'var(--accent-green)', lineHeight: 1.5 }}>
            MetaSerch is currently running as an installed standalone Progressive Web App.
          </p>
        ) : canPrompt ? (
          <div>
            <p style={{ color: 'var(--text-muted)', lineHeight: 1.5 }}>
              Install MetaSerch directly onto your home screen or desktop for full-screen playback and quick access.
            </p>
            <button
              className="pill-btn primary"
              onClick={async () => {
                await triggerNativeInstall();
                onClose();
              }}
            >
              Install Now
            </button>
          </div>
        ) : ios ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, color: 'var(--text-muted)', lineHeight: 1.5 }}>
            <strong style={{ color: 'var(--text-primary)' }}>Install on iPhone or iPad (Safari):</strong>
            <div>1. Tap the Share button in Safari toolbar.</div>
            <div>2. Scroll down and select Add to Home Screen.</div>
            <div>3. Launch MetaSerch from your Home Screen icon.</div>
            <div style={{ padding: 10, borderRadius: 10, background: 'var(--surface-secondary)', fontSize: '0.84rem' }}>
              Note: On iOS, Home Screen web apps use an isolated storage partition. Open Settings to export/import your JSON state between Safari and the installed app.
            </div>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, color: 'var(--text-muted)', lineHeight: 1.5 }}>
            <div>
              Use your browser menu (&quot;Install app&quot; or &quot;Add to Home Screen&quot;) over HTTPS or localhost to install MetaSerch as a standalone app.
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
