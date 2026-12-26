import { Download, PlusSquare, Share } from 'lucide-react';
import { promptInstall, type InstallInfo } from '../utils/install';

interface InstallAppProps {
  info: InstallInfo;
  compact?: boolean;
}

export function InstallAppActions({ info, compact = false }: InstallAppProps) {
  if (info.installed) return null;

  if (info.canPrompt) {
    return (
      <button
        type="button"
        className={`btn btn-sm btn-primary ${compact ? 'btn-compact' : ''}`}
        onClick={() => void promptInstall()}
        data-testid="install-app-btn"
      >
        <Download size={15} strokeWidth={1.6} aria-hidden="true" />
        <span>Install app</span>
      </button>
    );
  }

  if (info.ios) {
    return (
      <div className="install-steps" data-testid="install-ios-steps">
        <span className="install-step">
          <Share size={15} strokeWidth={1.6} aria-hidden="true" />
          <span>1. Tap Share</span>
        </span>
        <span className="install-step">
          <PlusSquare size={15} strokeWidth={1.6} aria-hidden="true" />
          <span>2. Add to Home Screen</span>
        </span>
      </div>
    );
  }

  return (
    <p className="install-browser-hint" data-testid="install-browser-hint">
      {info.browserHint}
    </p>
  );
}
