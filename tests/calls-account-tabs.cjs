const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const rootDir = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');

assert.ok(!html.includes('\ufffd'), 'index.html must not contain UTF-8 replacement characters');

// 1. Validate CSS brace balance for our new style blocks.
for (const id of ['cl-international-sizing-20261225', 'cl-calls-account-polish-20261225']) {
  const m = html.match(new RegExp(`<style id="${id}">([\\s\\S]*?)<\\/style>`));
  assert.ok(m, `Style block #${id} must exist`);
  let depth = 0;
  for (const ch of m[1]) {
    if (ch === '{') depth++;
    else if (ch === '}') depth--;
    assert.ok(depth >= 0, `Unmatched closing brace in #${id}`);
  }
  assert.equal(depth, 0, `Unclosed brace in #${id}`);
}

// 2. Verify Calls & Messages high-contrast text & clear Refresh button labels.
const callsCss = html.match(/<style id="cl-calls-account-polish-20261225">([\s\S]*?)<\/style>/)[1];
assert.ok(html.includes('id="customerRefreshConversations"') && html.includes('<span class="cl-refresh-label">Refresh</span>'), 'Customer Refresh button must include visible Refresh label');
assert.ok(html.includes('id="workerRefreshConversations"'), 'Worker Refresh button must exist');
assert.ok(callsCss.includes('#workerConversationList > p') && callsCss.includes('color: #0f172a !important'), 'Calls & Messages empty/info text must be high-contrast dark');
assert.ok(callsCss.includes('#workerRefreshConversations') && callsCss.includes('#customerRefreshConversations'), 'Both Refresh buttons must be clearly styled');

// 3. Verify signed-in homepage header hides duplicate Login + Register and shows Name, Job, District.
assert.ok(callsCss.includes('body.cl-auth-home #clPublicHeader .cl-home-nav-actions .cl-home-login[onclick*="openLoginPage"]'), 'Duplicate Login button must be hidden when signed in');
const idx050 = html.match(/<script id="clean-lanka-index050-script">([\s\S]*?)<\/script>/)[1];
new vm.Script(idx050);
assert.ok(idx050.includes('cl-home-account-chip job') && idx050.includes('cl-home-account-chip district'), 'Signed-in homepage header must render Job and District chips');
const v042 = html.match(/<script id="clean-lanka-account-home-v042">([\s\S]*?)<\/script>/)[1];
new vm.Script(v042);
assert.ok(v042.includes("nameBtn.querySelector('.cl-home-account-info')"), 'v042 fallback avatar insertBefore must be safely guarded');

// 4. Verify dedicated Worker Status (availability) top view CSS.
assert.ok(callsCss.includes('body #workerDashboard[data-active-tab="availability"]'), 'Worker Status tab must have dedicated top-focused CSS');

// 5. Runtime simulation: Worker Dashboard tab switches reset all scroll containers to 0 and set activeTab="availability" for Status.
const workerTabsScript = html.match(/<script id="cl065-single-worker-tabs">([\s\S]*?)<\/script>/)[1];
new vm.Script(workerTabsScript);

function makeNode(attrs = {}) {
  const classes = new Set();
  const styles = {};
  return {
    dataset: { ...(attrs.dataset || {}) },
    hidden: false,
    scrollTop: 0,
    style: { setProperty(k, v) { styles[k] = v; }, getPropertyValue(k) { return styles[k] || ''; } },
    classList: {
      toggle(c, force) { if (force === undefined) { classes.has(c) ? classes.delete(c) : classes.add(c); } else if (force) classes.add(c); else classes.delete(c); },
      remove(...cs) { cs.forEach(c => classes.delete(c)); },
      has(c) { return classes.has(c); }
    },
    attrs: {},
    setAttribute(k, v) { this.attrs[k] = v; },
    getAttribute(k) { return this.attrs[k]; }
  };
}

const pages = {
  profile: makeNode({ dataset: { clPage: 'profile' } }),
  jobs: makeNode({ dataset: { clPage: 'jobs' } }),
  messages: makeNode({ dataset: { clPage: 'messages' } }),
  notifications: makeNode({ dataset: { clPage: 'notifications' } })
};
const navBtns = [
  makeNode({ dataset: { clGo: 'workerProfileEditCard' } }),
  makeNode({ dataset: { clGo: 'workerAvailabilityCard' } }),
  makeNode({ dataset: { clGo: 'workerJobBoard' } }),
  makeNode({ dataset: { clGo: 'workerChatPanel' } }),
  makeNode({ dataset: { clGo: 'workerNotificationsPanel' } })
];
const innerMain = makeNode();
const chatPanel = makeNode();
const workerRoot = {
  dataset: { activeTab: 'profile' },
  scrollTop: 0,
  querySelectorAll(sel) {
    if (sel.includes('.cl-tab-page[data-cl-page]')) return Object.values(pages);
    if (sel.includes('.cl-dash-nav [data-cl-go]')) return navBtns;
    if (sel.includes('.cl-reference-main')) return [innerMain, ...Object.values(pages)];
    return [];
  },
  querySelector(sel) {
    if (sel === '#workerChatPanel') return chatPanel;
    return null;
  }
};

let scrollY = 0;
const docEl = { scrollTop: 0 };
const bodyEl = { scrollTop: 0 };
const ctx = {
  window: {
    scrollTo(a, b) { scrollY = typeof a === 'object' ? (a.top || 0) : (b || 0); },
    addEventListener() {}
  },
  document: {
    documentElement: docEl,
    body: bodyEl,
    getElementById(id) { return id === 'workerDashboard' ? workerRoot : null; }
  },
  requestAnimationFrame(fn) { fn(); },
  setTimeout(fn) { fn(); }
};
vm.runInNewContext(workerTabsScript, ctx);

for (const tab of ['availability', 'jobs', 'messages', 'notifications', 'profile']) {
  scrollY = 950;
  docEl.scrollTop = 950;
  bodyEl.scrollTop = 950;
  workerRoot.scrollTop = 950;
  innerMain.scrollTop = 420;
  pages.profile.scrollTop = 300;
  workerRoot._clShowTab(tab);
  assert.equal(scrollY, 0, `window.scrollY must reset to 0 on Worker tab "${tab}"`);
  assert.equal(docEl.scrollTop, 0, `documentElement.scrollTop must reset to 0 on Worker tab "${tab}"`);
  assert.equal(bodyEl.scrollTop, 0, `body.scrollTop must reset to 0 on Worker tab "${tab}"`);
  assert.equal(workerRoot.scrollTop, 0, `workerDashboard.scrollTop must reset to 0 on Worker tab "${tab}"`);
  assert.equal(innerMain.scrollTop, 0, `inner .cl-reference-main.scrollTop must reset to 0 on Worker tab "${tab}"`);
  assert.equal(workerRoot.dataset.activeTab, tab, `workerDashboard.dataset.activeTab must equal "${tab}"`);
}

// 6. Verify Customer Dashboard tab script parses & includes comprehensive scrollTop reset.
const customerTabsScript = html.match(/<script id="cl-final-unified-dashboard-script">([\s\S]*?)<\/script>/)[1];
new vm.Script(customerTabsScript);
assert.ok(customerTabsScript.includes('function scrollTopAll()') && customerTabsScript.includes('requestAnimationFrame(scrollTopAll)'), 'Customer Dashboard tabs must reset all scroll containers to top');

console.log('PASS calls-account-tabs');
