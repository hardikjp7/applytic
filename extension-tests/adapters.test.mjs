// Site adapters, exercised the way the toolbar popup uses them: load the real
// content scripts into a jsdom page, then send GET_CURRENT_JOB.
//
// promptMode is 'off' here so the auto-prompt watcher stays quiet; the popup
// path must work regardless of that setting (also asserted below).

import test from 'node:test';
import assert from 'node:assert/strict';
import { openFixture, openPage, fixture } from './harness.mjs';

async function extract(fixtureName, url, adapter, { title } = {}) {
  const page = openFixture(fixtureName, { url, store: { promptMode: 'off' } });
  try {
    if (title != null) page.document.title = title;
    page.loadAdapter(adapter);
    const { data } = await page.getCurrentJob();
    // jsdom objects come from another realm; compare as plain data
    return data && JSON.parse(JSON.stringify(data));
  } finally {
    page.close();
  }
}

// ── LinkedIn ────────────────────────────────────────────────────────────────

test('linkedin: direct job page returns role, company, canonical url', async () => {
  const data = await extract('linkedin-job.html', 'https://www.linkedin.com/jobs/view/3912345678/?trk=abc', 'linkedin.js');
  assert.deepEqual(data, {
    company: 'Acme',
    role: 'Backend Engineer',
    source: 'linkedin',
    jobDescUrl: 'https://www.linkedin.com/jobs/view/3912345678/',
  });
});

test('linkedin: search page with a selected job uses currentJobId for the url', async () => {
  const data = await extract('linkedin-job.html', 'https://www.linkedin.com/jobs/search/?keywords=x&currentJobId=555', 'linkedin.js');
  assert.equal(data.jobDescUrl, 'https://www.linkedin.com/jobs/view/555/');
});

test('linkedin: two different selected jobs never share a url', async () => {
  const a = await extract('linkedin-job.html', 'https://www.linkedin.com/jobs/search/?currentJobId=1', 'linkedin.js');
  const b = await extract('linkedin-job.html', 'https://www.linkedin.com/jobs/search/?currentJobId=2', 'linkedin.js');
  assert.notEqual(a.jobDescUrl, b.jobDescUrl);
});

test('linkedin: slug-style view url still yields the numeric id', async () => {
  const data = await extract('linkedin-job.html', 'https://www.linkedin.com/jobs/view/backend-engineer-at-acme-789/', 'linkedin.js');
  assert.equal(data.jobDescUrl, 'https://www.linkedin.com/jobs/view/789/');
});

test('linkedin: no job id means no job (list page, nothing selected)', async () => {
  assert.equal(await extract('linkedin-nothing-selected.html', 'https://www.linkedin.com/jobs/search/', 'linkedin.js'), null);
});

test('linkedin: a generic list title never parses as company "LinkedIn"', async () => {
  // currentJobId present but the title is still the generic one (page mid-render)
  assert.equal(
    await extract('linkedin-nothing-selected.html', 'https://www.linkedin.com/jobs/search/?currentJobId=9', 'linkedin.js'),
    null
  );
});

test('linkedin: leading notification count is stripped from the role', async () => {
  const data = await extract(
    'linkedin-job.html', 'https://www.linkedin.com/jobs/view/1/', 'linkedin.js',
    { title: '(3) Backend Engineer | Acme in Pune | LinkedIn' }
  );
  assert.equal(data.role, 'Backend Engineer');
});

test('linkedin: company profile link wins over the title segment', async () => {
  const data = await extract(
    'linkedin-job.html', 'https://www.linkedin.com/jobs/view/1/', 'linkedin.js',
    { title: 'Backend Engineer | Acme Corporation Ltd in Pune | LinkedIn' }
  );
  assert.equal(data.company, 'Acme'); // text of the /company/ link
});

test('linkedin: company containing "in" is not mis-split when there is no link', async () => {
  const html = '<!doctype html><html><head><title>Staff Engineer | Intuit in Bengaluru | LinkedIn</title></head><body></body></html>';
  const page = openPage({ url: 'https://www.linkedin.com/jobs/view/4/', html, store: { promptMode: 'off' } });
  try {
    page.loadAdapter('linkedin.js');
    assert.equal((await page.getCurrentJob()).data.company, 'Intuit');
  } finally { page.close(); }
});

test('linkedin: title without a location segment still parses', async () => {
  const html = '<!doctype html><html><head><title>Staff Engineer | Globex | LinkedIn</title></head><body></body></html>';
  const page = openPage({ url: 'https://www.linkedin.com/jobs/view/4/', html, store: { promptMode: 'off' } });
  try {
    page.loadAdapter('linkedin.js');
    const { data } = await page.getCurrentJob();
    assert.equal(data.company, 'Globex');
    assert.equal(data.role, 'Staff Engineer');
  } finally { page.close(); }
});

// ── Indeed ──────────────────────────────────────────────────────────────────

test('indeed: search panel skips the "Work at Indeed" promo and finds the real company', async () => {
  // The promo link comes first in the DOM, so a document-wide first match would pick it.
  const data = await extract('indeed-search-panel.html', 'https://in.indeed.com/jobs?q=data&vjk=abc123', 'indeed.js');
  assert.deepEqual(data, {
    company: 'Acme Corp',
    role: 'Data Engineer',
    source: 'job-board',
    jobDescUrl: 'https://in.indeed.com/viewjob?jk=abc123',
  });
});

test('indeed: /viewjob reads the company from the test id (no link on that page)', async () => {
  const data = await extract('indeed-viewjob.html', 'https://www.indeed.com/viewjob?jk=xyz789', 'indeed.js');
  assert.equal(data.company, 'Acme Corp'); // whitespace collapsed
  assert.equal(data.jobDescUrl, 'https://www.indeed.com/viewjob?jk=xyz789');
});

test('indeed: jk and vjk give the same canonical url, on any regional host', async () => {
  const a = await extract('indeed-viewjob.html', 'https://uk.indeed.com/viewjob?jk=k1', 'indeed.js');
  const b = await extract('indeed-search-panel.html', 'https://uk.indeed.com/jobs?vjk=k1', 'indeed.js');
  assert.equal(a.jobDescUrl, 'https://uk.indeed.com/viewjob?jk=k1');
  assert.equal(b.jobDescUrl, a.jobDescUrl);
});

test('indeed: a results list with no job open returns null', async () => {
  assert.equal(await extract('indeed-list-only.html', 'https://www.indeed.com/jobs?q=data', 'indeed.js'), null);
});

test('indeed: the promo text alone is never accepted as a company', async () => {
  const html = `<!doctype html><html><head><title>t</title></head><body>
    <h1 data-testid="vj-job-title">Data Engineer</h1>
    <div data-testid="vj-company-name">Work at Indeed</div></body></html>`;
  const page = openPage({ url: 'https://www.indeed.com/viewjob?jk=1', html, store: { promptMode: 'off' } });
  try {
    page.loadAdapter('indeed.js');
    assert.equal((await page.getCurrentJob()).data, null);
  } finally { page.close(); }
});

// ── Glassdoor ───────────────────────────────────────────────────────────────

test('glassdoor: finds the employer through the CSS-module class prefix', async () => {
  const data = await extract('glassdoor-job.html', 'https://www.glassdoor.co.in/job-listing/data-engineer-beta-JV_IC1.htm', 'glassdoor.js');
  assert.deepEqual(data, {
    company: 'Beta Inc',
    role: 'Data Engineer',
    source: 'job-board',
    jobDescUrl: 'https://www.glassdoor.co.in/job-listing/data-engineer-beta-JV_IC1.htm',
  });
});

test('glassdoor: data-test attribute selectors work too', async () => {
  const data = await extract('glassdoor-data-test.html', 'https://www.glassdoor.com/Job/x.htm', 'glassdoor.js');
  assert.equal(data.company, 'Beta Inc');
  assert.equal(data.role, 'Data Engineer');
});

test('glassdoor: jobListingId param is folded into the canonical url', async () => {
  const data = await extract('glassdoor-job.html', 'https://www.glassdoor.com/Job/jobs.htm?jobListingId=42&foo=bar', 'glassdoor.js');
  assert.equal(data.jobDescUrl, 'https://www.glassdoor.com/Job/jobs.htm?jl=42');
});

test('glassdoor: missing employer returns null', async () => {
  assert.equal(await extract('glassdoor-no-employer.html', 'https://www.glassdoor.com/Job/x.htm', 'glassdoor.js'), null);
});

// ── the popup path is independent of the prompt setting ─────────────────────

test('popup path: GET_CURRENT_JOB works with promptMode off and with promptMode always', async () => {
  for (const promptMode of ['off', 'always']) {
    const page = openFixture('linkedin-job.html', { url: 'https://www.linkedin.com/jobs/view/1/', store: { promptMode } });
    try {
      page.loadAdapter('linkedin.js');
      const res = await page.getCurrentJob();
      assert.equal(res.ok, true);
      assert.equal(res.data.company, 'Acme', `promptMode=${promptMode}`);
    } finally { page.close(); }
  }
});

test('fixtures are marked synthetic', () => {
  for (const f of ['linkedin-job.html', 'indeed-viewjob.html', 'glassdoor-job.html']) {
    assert.match(fixture(f), /SYNTHETIC FIXTURE/);
  }
});
