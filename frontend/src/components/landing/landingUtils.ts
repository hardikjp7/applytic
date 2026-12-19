import { EXTENSION_README_URL } from './siteConfig'

// matchMedia does not exist in every environment (jsdom, very old browsers),
// so every use goes through these guards.
function matches(query: string): boolean {
  return typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia(query).matches
}

export const prefersReducedMotion = () => matches('(prefers-reduced-motion: reduce)')
export const isSmallScreen = () => matches('(max-width: 767px)')

// Smooth-scrolls to a section, or jumps if the user asked for reduced motion.
// Returns false when the section is not on the page.
export function scrollToId(id: string): boolean {
  const el = document.getElementById(id)
  if (!el) return false
  el.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
  return true
}

// Used by the nav link and the announcement bar. Falls back to the extension
// README if the page has no #extension section.
export function goToExtension(): void {
  if (scrollToId('extension')) return
  window.open(EXTENSION_README_URL, '_blank', 'noopener,noreferrer')
}
