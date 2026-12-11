// Applytic - LinkedIn adapter (v3.2 popup flow, hardened in v3.4)
// Loaded after shared.js and card.js on https://www.linkedin.com/jobs/*
//
// LinkedIn's own top-card markup uses fully hashed, build-specific CSS
// classes (e.g. "fe4f64b5 _90758c2f ...") with zero semantic meaning and no
// data-*/aria-* attributes on the title or company elements - confirmed via
// live inspection. document.title is the stable source instead: format
// "{Role} | {Company} in {Location} | LinkedIn" (location segment is
// sometimes absent). The <title> tag is SEO-load-bearing, so its format
// survives redesigns that gut the internal DOM.
//
// v3.4 changes (auto-prompt makes these matter - the popup only ran on demand,
// the card runs on every LinkedIn jobs page):
//   - A job id is now required. A search/list page with nothing selected has
//     a title like "Software Engineer jobs in India | LinkedIn", which used to
//     parse as company "LinkedIn". No job id -> no job.
//   - The company "LinkedIn" itself is rejected, and the title must be
//     job-shaped before the company profile link is consulted.
//   - The canonical URL is built from the job id, including the currentJobId
//     query param used on search/collections pages, so different jobs no
//     longer collapse to one URL (which broke duplicate detection and the
//     once-per-job prompt key).
//   - A leading notification count "(3) " is stripped from the title, so the
//     role (and therefore the job key) does not change when the count does.

(function () {
  function parseTitle() {
    // "LLM Model Developer | Accenture in India | LinkedIn" (confirmed live)
    const title = document.title.replace(/^\(\d+\)\s*/, '');
    const parts = title.split('|').map((p) => p.trim());
    if (parts.length < 2) return { role: '', company: '' };

    const role = parts[0];
    const companySegment = parts[1];

    // "Company in Location" - split on " in " only when surrounded by
    // spaces, so a company name containing "in" (e.g. "Intuit") doesn't
    // get mis-split.
    const inMatch = companySegment.match(/^(.*?)\s+in\s+.+$/);
    const company = (inMatch ? inMatch[1] : companySegment).trim();

    return { role, company };
  }

  // Cross-check against the company profile link when present - sidesteps
  // the "in Location" ambiguity entirely. Falls back to the title-parsed
  // value if this link isn't found.
  function companyFromProfileLink() {
    const el = document.querySelector('a[href*="/company/"]');
    return el ? el.textContent.trim() : '';
  }

  // Job id sources, in order:
  //   /jobs/view/123456789/            direct link
  //   /jobs/view/some-title-123456789/ slug form (defensive - id is the trailing digits)
  //   ?currentJobId=123456789          search / collections pages with a job selected
  function currentJobId() {
    const pathMatch = window.location.pathname.match(/\/jobs\/view\/(?:[^/]*-)?(\d+)/);
    if (pathMatch) return pathMatch[1];
    const param = new URLSearchParams(window.location.search).get('currentJobId');
    return param && /^\d+$/.test(param) ? param : null;
  }

  function isLinkedInItself(name) {
    return name.trim().toLowerCase() === 'linkedin';
  }

  function getJobData() {
    const jobId = currentJobId();
    if (!jobId) return null;

    const { role, company: titleCompany } = parseTitle();
    // The title must itself be job-shaped ("Role | Company ... | LinkedIn").
    // Checked before the profile link is consulted: a generic list title such
    // as "Software Engineer jobs in India | LinkedIn" has no company, and the
    // first /company/ link on that page (sidebar, feed) must not fill the gap.
    if (!role || !titleCompany || isLinkedInItself(titleCompany)) return null;

    const company = companyFromProfileLink() || titleCompany;
    if (isLinkedInItself(company)) return null;

    return {
      company,
      role,
      source: 'linkedin',
      // Same /jobs/view/{id}/ shape as before, so already-tracked records
      // still match for duplicate detection.
      jobDescUrl: `${window.location.origin}/jobs/view/${jobId}/`,
    };
  }

  window.ApplyticContent.registerJobDataProvider(getJobData, 'linkedin');
})();
