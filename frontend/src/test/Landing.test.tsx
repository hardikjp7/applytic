/**
 * v3.4 Session 4 - landing foundation: announcement bar, version pill, nav
 * links, reduced-motion-aware scrolling.
 *
 * The heavy landing sections are mocked out (they use canvas, observers and
 * animation that jsdom does not implement); this file covers only what
 * Session 4 added.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import Landing from '../pages/Landing'
import Navbar from '../components/landing/Navbar'
import { useAnnouncement } from '../components/landing/useAnnouncement'
import {
  ANNOUNCEMENT, APP_VERSION, CHANGELOG_URL, EXTENSION_README_URL, GITHUB_URL,
} from '../components/landing/siteConfig'
import { scrollToId, goToExtension } from '../components/landing/landingUtils'

vi.mock('../components/landing/useAuthStatus', () => ({ useAuthStatus: () => false }))
for (const name of ['Hero', 'LogoMarquee', 'FeatureShowcase', 'HowItWorks', 'DeepDive', 'About', 'FAQ', 'CTABand', 'Footer']) {
  vi.mock(`../components/landing/${name}`, () => ({ default: () => null }))
}

const STORAGE_KEY = 'applytic-announcement-dismissed'

function mockReducedMotion(reduce: boolean) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: reduce && query.includes('prefers-reduced-motion'),
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })) as unknown as typeof window.matchMedia
}

function Host() {
  const announcement = useAnnouncement()
  return <MemoryRouter><Navbar announcement={announcement} /></MemoryRouter>
}

beforeEach(() => {
  localStorage.clear()
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
  Element.prototype.scrollIntoView = vi.fn()
  // jsdom has no matchMedia; delete any stub left by a previous test
  // @ts-expect-error - removing a property that is not optional in the DOM typings
  delete window.matchMedia
})

afterEach(() => { vi.restoreAllMocks(); document.body.innerHTML = '' })

describe('announcement bar', () => {
  it('shows on a first visit with the configured text', () => {
    render(<Host />)
    const bar = screen.getByRole('region', { name: /announcement/i })
    expect(bar).toHaveTextContent(ANNOUNCEMENT.text)
    expect(bar).toHaveTextContent(ANNOUNCEMENT.cta)
  })

  it('dismiss hides it and remembers the announcement id', () => {
    render(<Host />)
    fireEvent.click(screen.getByRole('button', { name: /dismiss announcement/i }))
    expect(screen.queryByRole('region', { name: /announcement/i })).not.toBeInTheDocument()
    expect(localStorage.getItem(STORAGE_KEY)).toBe(ANNOUNCEMENT.id)
  })

  it('stays hidden after a reload once dismissed', () => {
    localStorage.setItem(STORAGE_KEY, ANNOUNCEMENT.id)
    render(<Host />)
    expect(screen.queryByRole('region', { name: /announcement/i })).not.toBeInTheDocument()
  })

  it('a different announcement id shows the bar again (new release, new message)', () => {
    localStorage.setItem(STORAGE_KEY, 'v3.3.0-something-older')
    render(<Host />)
    expect(screen.getByRole('region', { name: /announcement/i })).toBeInTheDocument()
  })

  it('still works when localStorage throws (private mode)', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    render(<Host />)
    expect(screen.getByRole('region', { name: /announcement/i })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /dismiss announcement/i }))
    expect(screen.queryByRole('region', { name: /announcement/i })).not.toBeInTheDocument()
  })

  it('Landing marks the page root with land-has-bar only while the bar is visible', () => {
    const { container } = render(<MemoryRouter><Landing /></MemoryRouter>)
    const root = container.querySelector('.land-page')!
    expect(root).toHaveClass('land-has-bar')
    fireEvent.click(screen.getByRole('button', { name: /dismiss announcement/i }))
    expect(root).not.toHaveClass('land-has-bar')
  })
})

describe('navbar', () => {
  it('lists Features, Extension, How it works and FAQ - and no longer About', () => {
    render(<Host />)
    for (const label of ['Features', 'Extension', 'How it works', 'FAQ']) {
      expect(screen.getAllByRole('button', { name: label }).length).toBeGreaterThanOrEqual(1)
    }
    expect(screen.queryByRole('button', { name: 'About' })).not.toBeInTheDocument()
  })

  it('has a GitHub link (desktop and mobile menu) that opens safely in a new tab', () => {
    render(<Host />)
    const links = screen.getAllByRole('link', { name: /github/i })
    expect(links.length).toBe(2)
    for (const a of links) {
      expect(a).toHaveAttribute('href', GITHUB_URL)
      expect(a).toHaveAttribute('target', '_blank')
      expect(a.getAttribute('rel')).toMatch(/noreferrer/)
    }
  })

  it('shows the version pill linking to the changelog', () => {
    render(<Host />)
    const pill = screen.getByRole('link', { name: `v${APP_VERSION}` })
    expect(pill).toHaveAttribute('href', CHANGELOG_URL)
  })

  it('the Extension link scrolls to #extension when that section exists', () => {
    const section = document.createElement('section')
    section.id = 'extension'
    document.body.appendChild(section)
    render(<Host />)
    fireEvent.click(screen.getAllByRole('button', { name: 'Extension' })[0])
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth' })
  })

  it('the Extension link opens the extension README when there is no #extension section yet', () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null)
    render(<Host />)
    fireEvent.click(screen.getAllByRole('button', { name: 'Extension' })[0])
    expect(open).toHaveBeenCalledWith(EXTENSION_README_URL, '_blank', 'noopener,noreferrer')
  })

  it('the bar CTA behaves the same as the Extension link', () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null)
    render(<Host />)
    fireEvent.click(within(screen.getByRole('region', { name: /announcement/i })).getByRole('button', { name: new RegExp(ANNOUNCEMENT.text) }))
    expect(open).toHaveBeenCalledTimes(1)
  })

  it('other section links just scroll', () => {
    const section = document.createElement('section')
    section.id = 'faq'
    document.body.appendChild(section)
    render(<Host />)
    fireEvent.click(screen.getAllByRole('button', { name: 'FAQ' })[0])
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth' })
  })
})

describe('landingUtils', () => {
  it('scrollToId returns false and does nothing for a missing section', () => {
    expect(scrollToId('nope')).toBe(false)
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled()
  })

  it('scrolling is instant, not smooth, when the user prefers reduced motion', () => {
    mockReducedMotion(true)
    const section = document.createElement('section')
    section.id = 'features'
    document.body.appendChild(section)
    expect(scrollToId('features')).toBe(true)
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith({ behavior: 'auto' })
  })

  it('scrolling is smooth when reduced motion is not requested', () => {
    mockReducedMotion(false)
    const section = document.createElement('section')
    section.id = 'features'
    document.body.appendChild(section)
    scrollToId('features')
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth' })
  })

  it('goToExtension prefers the on-page section over the README', () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null)
    const section = document.createElement('section')
    section.id = 'extension'
    document.body.appendChild(section)
    goToExtension()
    expect(open).not.toHaveBeenCalled()
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled()
  })
})
