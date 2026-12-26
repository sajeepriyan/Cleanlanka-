const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const rootDir = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');

assert.ok(!html.includes('\ufffd'), 'index.html must not contain UTF-8 replacement characters');

// 1. Parse and simulate cl-admin-return-v2: Admin sign-out must completely hide ← Admin Dashboard button.
const adminReturnMatch = html.match(/<script id="cl-admin-return-v2">([\s\S]*?)<\/script>/);
assert.ok(adminReturnMatch, 'cl-admin-return-v2 script must exist');
new vm.Script(adminReturnMatch[1]);

const bodyClasses = new Set();
const makeClassList = (set) => ({
  add(...cs) { cs.forEach(c => set.add(c)); },
  remove(...cs) { cs.forEach(c => set.delete(c)); },
  contains(c) { return set.has(c); }
});
const homeButton = {
  dataset: {},
  style: {},
  textContent: '',
  attrs: {},
  setAttribute(k, v) { this.attrs[k] = v; },
  addEventListener() {}
};
let authCallback = null;
let bodyMutationCb = null;
const logoutListeners = [];
const logoutButton = {
  addEventListener(evt, fn) { if (evt === 'click') logoutListeners.push(fn); }
};
const adminReturnCtx = {
  console,
  window: {
    clCurrentAdminSignedIn: true,
    supabaseClient: {
      auth: {
        async getUser() { return { data: { user: adminReturnCtx.window.clCurrentAdminSignedIn ? { id: 'adm-1' } : null } }; },
        onAuthStateChange(cb) { authCallback = cb; }
      },
      from() {
        return {
          select() { return this; },
          eq() { return this; },
          async maybeSingle() {
            return { data: adminReturnCtx.window.clCurrentAdminSignedIn ? { role: 'main_admin', is_active: true } : null };
          }
        };
      }
    }
  },
  document: {
    hidden: false,
    body: { classList: makeClassList(bodyClasses) },
    getElementById(id) {
      if (id === 'clDashboardHomeButton') return homeButton;
      if (id === 'adminDashboard') return { classList: makeClassList(new Set()), scrollTop: 0 };
      if (id === 'admin-login') return { classList: makeClassList(new Set(['hidden'])) };
      if (id === 'adminDashboardLogoutButton') return logoutButton;
      return null;
    },
    addEventListener() {}
  },
  MutationObserver: class {
    constructor(cb) { bodyMutationCb = cb; }
    observe() {}
  }
};
vm.runInNewContext(adminReturnMatch[1], adminReturnCtx);

// Admin enters Admin Dashboard -> visits public site -> ← Admin Dashboard is shown while signed in
bodyClasses.add('admin-dashboard-mode');
bodyMutationCb();
bodyClasses.delete('admin-dashboard-mode');
bodyMutationCb();
assert.equal(homeButton.dataset.clAdminReturn, 'true', 'Signed-in admin on home should see return button');
assert.equal(homeButton.style.display, 'inline-flex');

// Admin clicks Sign Out -> SIGNED_OUT fires -> ← Admin Dashboard MUST disappear!
adminReturnCtx.window.clCurrentAdminSignedIn = false;
logoutListeners.forEach(fn => fn());
authCallback('SIGNED_OUT', null);
bodyMutationCb();
assert.equal(homeButton.dataset.clAdminReturn, 'false', 'Signed-out admin must NOT see ← Admin Dashboard button');
assert.equal(homeButton.style.display, 'none', 'clDashboardHomeButton must be hidden after Admin logout');

// 2. Verify cleanLankaSignOut resets /admin URL, calls clClearAdminReturn, and clears auth flags.
assert.ok(html.includes('window.clClearAdminReturn?.()'), 'cleanLankaSignOut must clear Admin return button');
assert.ok(html.includes("const nextUrl = /^\\/admin\\/?$/.test(window.location.pathname) ? '/'"), 'cleanLankaSignOut must reset /admin URL back to /');

// 3. Verify cleanLankaRestoreView blocks restoring signed-out dashboards on Back and closeTopmostPanel handles Admin drawer & detail views.
const backNavMatch = html.match(/<script id="clean-lanka-mobile-back-navigation">([\s\S]*?)<\/script>/);
assert.ok(backNavMatch, 'clean-lanka-mobile-back-navigation must exist');
new vm.Script(backNavMatch[1]);
assert.ok(backNavMatch[1].includes('if(wantsAdmin && !window.clCurrentAdminSignedIn)'), 'Back restore must not reopen signed-out Admin dashboard');
assert.ok(backNavMatch[1].includes('if(wantsMember && !window.clCurrentUser)'), 'Back restore must not reopen signed-out Worker/Customer dashboard');
assert.ok(backNavMatch[1].includes("adminDash.classList.contains('cl-drawer-open')"), 'Back must close Admin drawer when open');
assert.ok(backNavMatch[1].includes("adminDash._clGoAdminPage('workers')") && backNavMatch[1].includes("adminDash._clGoAdminPage('customers')"), 'Back must return from Admin detail pages to list pages');

// 4. Verify keyboard guard script compiles, has no sink focus-bounce hack, and does NOT blur active input on viewport resize!
const kbMatch = html.match(/<script id="cl-navigation-keyboard-dismiss-20261117">([\s\S]*?)<\/script>/);
assert.ok(kbMatch, 'cl-navigation-keyboard-dismiss-20261117 must exist');
new vm.Script(kbMatch[1]);
assert.ok(!kbMatch[1].includes('sink.focus'), 'Keyboard guard must not use focus-flashing sink div hack');

let blurredCount = 0;
const fakeInput = {
  readOnly: false,
  disabled: false,
  isContentEditable: false,
  isConnected: true,
  matches(sel) { return sel.includes('input[type="text"]'); },
  blur() { blurredCount++; },
  getClientRects() { return [{}]; }
};
const winListeners = {};
const docListeners = {};
const vpListeners = {};
const kbCtx = {
  Date,
  Math,
  queueMicrotask,
  navigator: { maxTouchPoints: 5, userAgent: 'Mozilla/5.0 (Linux; Android 14)' },
  location: { href: 'https://cleanlanka.lk/' },
  history: { state: null, pushState() {}, replaceState() {} },
  window: {
    innerHeight: 844,
    innerWidth: 390,
    visualViewport: {
      height: 844,
      scale: 1,
      addEventListener(evt, fn) { vpListeners[evt] = fn; }
    },
    addEventListener(evt, fn) { winListeners[evt] = fn; }
  },
  document: {
    readyState: 'complete',
    activeElement: fakeInput,
    body: {},
    addEventListener(evt, fn) { docListeners[evt] = fn; }
  },
  getComputedStyle() { return { visibility: 'visible' }; },
  MutationObserver: class { observe() {} }
};
kbCtx.window.window = kbCtx.window;
kbCtx.window.document = kbCtx.document;
vm.runInNewContext(kbMatch[1], kbCtx);

// Simulate focusing input, keyboard opening (viewport shrinks to 500), then toolbar resize (viewport changes to 540 or 800)
docListeners.focusin({ target: fakeInput });
kbCtx.window.visualViewport.height = 500;
vpListeners.resize();
kbCtx.window.visualViewport.height = 800;
vpListeners.resize();
assert.equal(blurredCount, 0, 'Viewport resize while typing must NEVER force-blur the active input or bounce the keyboard');

// Simulate explicit Back button click (#clAdminPageBack) -> SHOULD blur cleanly once
docListeners.click({ target: { closest(sel) { return sel.includes('#clAdminPageBack') ? {} : null; } } });
assert.equal(blurredCount, 1, 'Explicit Back button click should cleanly dismiss keyboard');

// 5. Verify Worker/Customer 7-second chat refresh protects active Search chats input.
assert.ok(html.includes('if(host && host.contains(document.activeElement))return;'), '7s chat refresh must not wipe Search chats input while typing');

console.log('PASS admin-logout-back-keyboard');
