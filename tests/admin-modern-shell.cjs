const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

assert.ok(!html.includes('\ufffd'), 'index.html must not contain UTF-8 replacement characters');

// 1. Verify Modern Admin Shell CSS & JS blocks exist and parse cleanly.
const cssMatch = html.match(/<style id="cl-admin-modern-shell-20261225">([\s\S]*?)<\/style>/);
const jsMatch = html.match(/<script id="cl-admin-modern-shell-js-20261225">([\s\S]*?)<\/script>/);
const routerMatch = html.match(/<script id="cl-admin-pages-v2">([\s\S]*?)<\/script>/);

assert.ok(cssMatch, 'cl-admin-modern-shell-20261225 style block must exist');
assert.ok(jsMatch, 'cl-admin-modern-shell-js-20261225 script block must exist');
assert.ok(routerMatch, 'cl-admin-pages-v2 router script must exist');

// Ensure JS compiles with zero syntax errors.
new vm.Script(routerMatch[1]);
new vm.Script(jsMatch[1]);

// 2. Verify router supports dedicated Worker Profile page, Breadcrumbs, and dynamic Reviews registration.
assert.ok(routerMatch[1].includes("workerprofile:'Worker Profile'"), 'Router must define workerprofile label');
assert.ok(routerMatch[1].includes("id='clAdminWorkerPage'"), 'Router must create dedicated #clAdminWorkerPage');
assert.ok(routerMatch[1].includes("id='clAdminPageBreadcrumb'"), 'Router must render #clAdminPageBreadcrumb');
assert.ok(routerMatch[1].includes('root._clRegisterAdminPage=function'), 'Router must expose _clRegisterAdminPage for Reviews isolation');
assert.ok(routerMatch[1].includes("← Back to Workers"), 'Worker Profile page must display Back to Workers button');
assert.ok(routerMatch[1].includes("← Back to Customers"), 'Customer Profile page must display Back to Customers button');

// 3. Verify Modern Admin Shell defines grouped navigation, mobile drawer, quick actions, and mobile bottom bar.
const js = jsMatch[1];
['Main', 'People & Verification', 'Jobs & Bookings', 'Messages & System'].forEach(group => {
  assert.ok(js.includes(`title: '${group}'`), `Sidebar must include logical group: ${group}`);
});
assert.ok(js.includes("id = 'clAdminMenuToggle'"), 'Mobile drawer menu button must be created');
assert.ok(js.includes("id = 'clAdminTopBell'"), 'Top notification bell shortcut must be created');
assert.ok(js.includes("id = 'clAdminDrawerBackdrop'"), 'Mobile drawer backdrop must be created');
assert.ok(js.includes("id = 'clAdminQuickActions'"), 'Overview Quick Actions strip must be created');
assert.ok(js.includes("id = 'clAdminMobileBar'"), 'Mobile bottom navigation bar must be created');
assert.ok(js.includes("root._clRegisterAdminPage('reviews'"), 'Worker Reviews section must be registered in router');

// 4. Verify CSS hides legacy redundant clutter strips and keeps responsive drawer & bottom bar rules.
const css = cssMatch[1];
assert.ok(css.includes('.cl-admin-welcome-strip'), 'Legacy duplicate welcome strip must be hidden');
assert.ok(css.includes('#clAdminMobileBar'), 'Mobile bottom bar must be styled');
assert.ok(css.includes('cl-drawer-open'), 'Mobile slide-out drawer open state must be styled');
assert.ok(css.includes('#clAdminWorkerPage'), 'Dedicated Worker Profile sheet must be styled');

console.log('PASS admin-modern-shell');
