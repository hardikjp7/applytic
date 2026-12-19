import { ANNOUNCEMENT } from './siteConfig'
import { goToExtension } from './landingUtils'

interface Props {
  onDismiss: () => void
}

// Lives inside the fixed navbar header, so it hides and shows with the nav
// and never needs its own scroll handling. Styles: land-announce-* in landing.css.
export default function AnnouncementBar({ onDismiss }: Props) {
  return (
    <div className="land-announce" role="region" aria-label="Announcement">
      <button type="button" className="land-announce-link" onClick={goToExtension}>
        <span className="land-announce-tag">New</span>
        <span className="land-announce-msg">{ANNOUNCEMENT.text}</span>
        <span className="land-announce-cta">
          {ANNOUNCEMENT.cta}
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
            <line x1="5" y1="12" x2="19" y2="12" /><polyline points="12 5 19 12 12 19" />
          </svg>
        </span>
      </button>
      <button type="button" className="land-announce-x" onClick={onDismiss} aria-label="Dismiss announcement">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
        </svg>
      </button>
    </div>
  )
}
