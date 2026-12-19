import { useState, useEffect, useRef } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { useAuthStatus } from './useAuthStatus'
import AnnouncementBar from './AnnouncementBar'
import type { AnnouncementState } from './useAnnouncement'
import { APP_VERSION, CHANGELOG_URL, GITHUB_URL } from './siteConfig'
import { goToExtension, scrollToId } from './landingUtils'

interface Props {
  announcement: AnnouncementState
}

const GithubIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0 0 24 12c0-6.63-5.37-12-12-12z"/>
  </svg>
)

export default function Navbar({ announcement }: Props) {
  const [scrolled, setScrolled] = useState(false)
  const [hidden, setHidden] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const lastY = useRef(0)
  const navigate = useNavigate()
  const location = useLocation()
  const isAuthenticated = useAuthStatus()

  useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY
      setScrolled(y > 20)
      setHidden(y > lastY.current && y > 80)
      lastY.current = y
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  const goTo = (id: string) => {
    setMobileOpen(false)
    // The Extension link falls back to the extension README if the section
    // is not on the page.
    if (id === 'extension') goToExtension()
    else scrollToId(id)
  }

  // If already authenticated, go straight to dashboard.
  // Otherwise open the modal over the landing page.
  const openAuth = (path: '/login' | '/signup') => {
    setMobileOpen(false)
    if (isAuthenticated) {
      navigate('/dashboard', { replace: true })
      return
    }
    navigate(path, { state: { backgroundLocation: location } })
  }

  const navLinks = [
    { label: 'Features',     id: 'features' },
    { label: 'Extension',    id: 'extension' },
    { label: 'How it works', id: 'how-it-works' },
    { label: 'FAQ',          id: 'faq' },
  ]

  return (
    <header
      className={`land-nav fixed top-0 left-0 right-0 z-50 ${
        scrolled ? 'land-nav-scrolled' : ''
      } ${hidden ? 'land-nav-hidden' : ''}`}
    >
      {announcement.visible && <AnnouncementBar onDismiss={announcement.dismiss} />}

      <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between">
        {/* Logo + version pill */}
        <div className="flex items-center gap-2.5">
          <button
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            className="flex items-center gap-2.5"
          >
            <div className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0"
                 style={{ background: '#534ab7' }}>
              <span className="text-white font-bold text-base leading-none">A</span>
            </div>
            <span className="text-white font-semibold text-lg tracking-tight"
                  style={{ fontFamily: 'Syne, sans-serif' }}>
              applytic
            </span>
          </button>
          <a
            href={CHANGELOG_URL}
            target="_blank"
            rel="noreferrer"
            title="What's new - changelog"
            className="text-[10px] leading-none px-2 py-1 rounded-full border border-indigo-500/30 bg-indigo-500/10 text-indigo-300 hover:text-white hover:border-indigo-400/60 transition-colors"
          >
            v{APP_VERSION}
          </a>
        </div>

        {/* Desktop nav */}
        <nav className="hidden md:flex items-center gap-8">
          {navLinks.map(({ label, id }) => (
            <button
              key={id}
              onClick={() => goTo(id)}
              className="text-sm text-gray-400 hover:text-white transition-colors"
            >
              {label}
            </button>
          ))}
          <a
            href={GITHUB_URL}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-1.5 text-sm text-gray-400 hover:text-white transition-colors"
          >
            <GithubIcon />
            GitHub
          </a>
        </nav>

        {/* Desktop CTAs */}
        <div className="hidden md:flex items-center gap-3">
          {isAuthenticated ? (
            // Already logged in - show a single "Go to Dashboard" link
            <button
              onClick={() => navigate('/dashboard', { replace: true })}
              className="text-sm font-medium px-4 py-2 rounded-lg text-white transition-all hover:opacity-90 hover:scale-[1.02]"
              style={{ background: 'linear-gradient(135deg, #6366f1, #8b5cf6)' }}
            >
              Go to Dashboard
            </button>
          ) : (
            <>
              <button
                onClick={() => openAuth('/login')}
                className="text-sm text-gray-400 hover:text-white transition-colors px-3 py-2"
              >
                Log in
              </button>
              <button
                onClick={() => openAuth('/signup')}
                className="text-sm font-medium px-4 py-2 rounded-lg text-white transition-all hover:opacity-90 hover:scale-[1.02]"
                style={{ background: 'linear-gradient(135deg, #6366f1, #8b5cf6)' }}
              >
                Get Started Free
              </button>
            </>
          )}
        </div>

        {/* Mobile hamburger */}
        <button
          className="md:hidden p-2 text-gray-400 hover:text-white"
          onClick={() => setMobileOpen(o => !o)}
          aria-label="Toggle menu"
        >
          {mobileOpen ? (
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
          ) : (
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/>
            </svg>
          )}
        </button>
      </div>

      {/* Mobile menu */}
      <div
        className={`land-mobile-menu md:hidden border-t border-white/5 ${mobileOpen ? 'open' : ''}`}
        style={{ background: 'rgba(10,10,15,0.95)', backdropFilter: 'blur(20px)' }}
      >
        <div className="px-6 py-4 flex flex-col gap-4">
          {navLinks.map(({ label, id }) => (
            <button
              key={id}
              onClick={() => goTo(id)}
              className="text-sm text-gray-400 hover:text-white transition-colors text-left py-1"
            >
              {label}
            </button>
          ))}
          <a
            href={GITHUB_URL}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-2 text-sm text-gray-400 hover:text-white transition-colors py-1"
          >
            <GithubIcon />
            GitHub
          </a>
          <div className="pt-2 border-t border-white/5 flex flex-col gap-2">
            {isAuthenticated ? (
              <button
                onClick={() => navigate('/dashboard', { replace: true })}
                className="text-sm font-medium px-4 py-2.5 rounded-lg text-white text-center"
                style={{ background: 'linear-gradient(135deg, #6366f1, #8b5cf6)' }}
              >
                Go to Dashboard
              </button>
            ) : (
              <>
                <button
                  onClick={() => openAuth('/login')}
                  className="text-sm text-gray-400 hover:text-white text-left py-2"
                >
                  Log in
                </button>
                <button
                  onClick={() => openAuth('/signup')}
                  className="text-sm font-medium px-4 py-2.5 rounded-lg text-white text-center"
                  style={{ background: 'linear-gradient(135deg, #6366f1, #8b5cf6)' }}
                >
                  Get Started Free
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </header>
  )
}
