const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

assert.ok(!html.includes('\ufffd'), 'index.html must not contain UTF-8 replacement characters');

// 1. Verify Admin mobile duplicate menu button is removed (only bottom bar Menu remains).
const adminCss = html.match(/<style id="cl-admin-modern-shell-20261225">([\s\S]*?)<\/style>/);
assert.ok(adminCss, 'Admin modern shell CSS must exist');
assert.match(adminCss[1], /@media\s*\(max-width:\s*1023px\)\s*\{\s*body #adminDashboard\.cl-admin-v3 #clAdminMenuToggle\s*\{\s*display:\s*none\s*!important;/, 'Duplicate top-left Admin mobile menu button must stay hidden on mobile');

// 2. Verify Unified Member Dashboards CSS & JS blocks exist and compile cleanly.
const memberCss = html.match(/<style id="cl-member-dashboards-v3-20261225">([\s\S]*?)<\/style>/);
const memberJs = html.match(/<script id="cl-member-dashboards-v3-js-20261225">([\s\S]*?)<\/script>/);
assert.ok(memberCss, 'cl-member-dashboards-v3-20261225 CSS must exist');
assert.ok(memberJs, 'cl-member-dashboards-v3-js-20261225 JS must exist');
new vm.Script(memberJs[1]);

// 3. Verify Worker Dashboard standard elements & 4 PDF document upgrade hooks.
const js = memberJs[1];
['workerNicFrontInput', 'workerNicBackInput', 'workerPoliceInput', 'workerGnInput'].forEach(id => {
  assert.ok(js.includes(`'${id}'`), `Worker verification document input ${id} must be upgraded`);
});
assert.ok(js.includes('clWorkerDocsProgress'), 'Worker docs progress pill must be created');
assert.ok(js.includes('workerSelfieBrowseFile'), 'Worker selfie photo picker must be enhanced');
assert.ok(js.includes('customerAvatarBrowseFile'), 'Customer avatar photo picker must be enhanced');

// 4. Verify CSS hides duplicate dropdown menus & loud hero banners and configures 5-tab mobile bottom bar.
const css = memberCss[1];
assert.ok(css.includes('.cl-account-menu-wrap'), 'Duplicate member avatar dropdown must be hidden');
assert.ok(css.includes('grid-template-columns: repeat(5, minmax(0, 1fr))'), 'Mobile bottom navigation bar must show 5 tabs cleanly');
assert.ok(css.includes('.cl-doc-pick-btn'), 'Standardized PDF file picker button must be styled');

console.log('PASS member-dashboards-v3');
