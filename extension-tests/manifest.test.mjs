// manifest.json guard rails. These catch the mistakes that only show up when
// someone loads the extension: a script missing from a content_scripts block,
// a permission that crept in, an altered key (which changes the extension ID
// and silently breaks sign-in), or a README that disagrees with the version.

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { EXT_DIR, read } from './harness.mjs';

const manifest = JSON.parse(read('manifest.json'));

// The ID of the Chrome Web Store listing. The manifest's pinned key makes unpacked and store
// builds share it. Cognito's callback URLs and the API's CORS allowlist must accept it.
const EXPECTED_EXTENSION_ID = 'fgmjgnncbdddpnaghpekhdkfkacnbghf';
// The ID of the 1.0 zip (a key whose private half was not kept). Still accepted so existing
// installs keep signing in; remove it from the infrastructure and from here once they are gone.
const LEGACY_EXTENSION_ID = 'eghmfcibiaehpeaekkpnogbfbnelfakj';

const GLASSDOOR_DOMAINS = ['com', 'co.in', 'co.uk', 'ca', 'com.au', 'de', 'fr', 'ie', 'sg'];

test('manifest: MV3 with a semver version', () => {
  assert.equal(manifest.manifest_version, 3);
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
});

test('manifest: the pinned key still derives the registered extension ID', () => {
  const hex = crypto.createHash('sha256').update(Buffer.from(manifest.key, 'base64')).digest('hex').slice(0, 32);
  const id = [...hex].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');
  assert.equal(id, EXPECTED_EXTENSION_ID);
});

test('manifest: permissions are exactly identity, storage, activeTab', () => {
  assert.deepEqual([...manifest.permissions].sort(), ['activeTab', 'identity', 'storage']);
});

test('manifest: no leftovers from the abandoned iframe/injection designs', () => {
  assert.equal(manifest.externally_connectable, undefined);
  assert.ok(!manifest.permissions.includes('webNavigation'));
  assert.ok(!manifest.permissions.includes('tabs'));
  assert.ok(!manifest.permissions.includes('scripting'));
  for (const block of manifest.content_scripts) {
    assert.equal(block.all_frames, undefined);
    assert.equal(block.match_origin_as_fallback, undefined);
  }
});

test('manifest: host permissions are only the Applytic API and Cognito', () => {
  assert.deepEqual(manifest.host_permissions, [
    'https://mbjyu0w1k5.execute-api.us-east-1.amazonaws.com/*',
    'https://applytic-auth.auth.us-east-1.amazoncognito.com/*',
  ]);
});

test('manifest: every content_scripts block loads shared.js, then card.js, then one adapter', () => {
  assert.equal(manifest.content_scripts.length, 3);
  for (const block of manifest.content_scripts) {
    assert.equal(block.js[0], 'content-scripts/shared.js');
    assert.equal(block.js[1], 'content-scripts/card.js');
    assert.equal(block.js.length, 3);
    assert.match(block.js[2], /^content-scripts\/(linkedin|indeed|glassdoor)\.js$/);
    assert.equal(block.run_at, 'document_idle');
  }
});

test('manifest: each site is covered by exactly one block', () => {
  const adapters = manifest.content_scripts.map((b) => b.js[2]).sort();
  assert.deepEqual(adapters, [
    'content-scripts/glassdoor.js', 'content-scripts/indeed.js', 'content-scripts/linkedin.js',
  ]);
});

test('manifest: Glassdoor lists both URL shapes for every supported domain', () => {
  const block = manifest.content_scripts.find((b) => b.js[2].endsWith('glassdoor.js'));
  for (const d of GLASSDOOR_DOMAINS) {
    assert.ok(block.matches.includes(`https://www.glassdoor.${d}/job-listing/*`), `${d} job-listing`);
    assert.ok(block.matches.includes(`https://www.glassdoor.${d}/Job/*`), `${d} Job`);
  }
  assert.equal(block.matches.length, GLASSDOOR_DOMAINS.length * 2);
});

test('manifest: Indeed uses a subdomain wildcard so every region works', () => {
  const block = manifest.content_scripts.find((b) => b.js[2].endsWith('indeed.js'));
  assert.deepEqual(block.matches, ['https://*.indeed.com/viewjob*', 'https://*.indeed.com/jobs*']);
});

test('manifest: Alt+Shift+A is bound to the toolbar popup', () => {
  const cmd = manifest.commands && manifest.commands._execute_action;
  assert.ok(cmd, '_execute_action command present');
  assert.equal(cmd.suggested_key.default, 'Alt+Shift+A');
  assert.ok(manifest.action.default_popup, 'a popup exists for the shortcut to open');
});

test('manifest: every file it references exists', () => {
  const files = new Set([
    manifest.background.service_worker,
    manifest.action.default_popup,
    manifest.options_ui.page,
    ...Object.values(manifest.icons),
    ...Object.values(manifest.action.default_icon),
    ...manifest.content_scripts.flatMap((b) => b.js),
  ]);
  for (const f of files) {
    assert.ok(fs.existsSync(path.join(EXT_DIR, f)), `missing: ${f}`);
  }
});

test('manifest: background is an ES module worker (it imports lib/pkce.js)', () => {
  assert.equal(manifest.background.type, 'module');
});

test('docs: the extension README states the manifest version', () => {
  assert.match(read('README.md'), new RegExp(`\\*\\*Version:\\*\\* ${manifest.version.replace(/\./g, '\\.')}\\b`));
});

test('no source file in extension/ starts with an underscore (Chrome refuses to load those)', () => {
  const bad = [];
  (function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name.startsWith('_')) bad.push(path.join(dir, e.name));
      if (e.isDirectory()) walk(path.join(dir, e.name));
    }
  })(EXT_DIR);
  assert.deepEqual(bad, []);
});

test('no dev tooling inside extension/ (node_modules breaks unpacked loading)', () => {
  assert.equal(fs.existsSync(path.join(EXT_DIR, 'node_modules')), false);
  assert.equal(fs.existsSync(path.join(EXT_DIR, 'package.json')), false);
});

// ── infrastructure must accept every extension ID in circulation ─────────────
// Sign-in (Cognito callback URL) and API calls (CORS) only fail in production, after
// a release, if an ID is missing - so check the source files here.
const REPO_DIR = process.env.APPLYTIC_REPO_DIR || path.resolve(EXT_DIR, '..');
const readRepo = (rel) => fs.readFileSync(path.join(REPO_DIR, rel), 'utf8');

for (const [label, id] of [['store', EXPECTED_EXTENSION_ID], ['legacy 1.0', LEGACY_EXTENSION_ID]]) {
  test(`infra: Cognito callback URLs include the ${label} extension ID`, () => {
    assert.ok(readRepo('cdk/lib/applytic-stack.ts').includes(`https://${id}.chromiumapp.org/`));
  });
  test(`infra: API Gateway CORS includes the ${label} extension ID`, () => {
    assert.ok(readRepo('cdk/lib/applytic-stack.ts').includes(`chrome-extension://${id}`));
  });
  test(`infra: Lambda ALLOWED_ORIGINS includes the ${label} extension ID`, () => {
    assert.ok(readRepo('lambdas/shared_layer/python/shared/middleware.py').includes(`chrome-extension://${id}`));
  });
}
