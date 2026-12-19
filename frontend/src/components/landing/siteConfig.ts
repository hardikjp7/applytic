// Landing-page constants that either change every release or must stay
// consistent across several files. Bump APP_VERSION and the announcement id
// as part of each release (it is on the release checklist).

export const APP_VERSION = '3.4.0'

// Canonical public home. index.html (canonical, og:url), the sitemap and
// robots.txt must all agree with this.
export const SITE_URL = 'https://hardikjp7.com/applytic/'

export const GITHUB_URL = 'https://github.com/hardikjp7/applytic'
export const CHANGELOG_URL = `${GITHUB_URL}/blob/main/CHANGELOG.md`
export const EXTENSION_README_URL = `${GITHUB_URL}/blob/main/extension/README.md`

// Top announcement bar. Dismissal is remembered per `id`, so shipping a new
// announcement (new id) shows the bar again to people who closed the last one.
export const ANNOUNCEMENT = {
  enabled: true,
  id: 'v3.4.0-extension',
  text: 'Chrome extension - add jobs in one click',
  cta: 'See how it works',
}
