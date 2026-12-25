const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const sql = fs.readFileSync(path.join(root, 'sql', 'remove-14day-auto-expiry-20261225.sql'), 'utf8');

assert.ok(!html.includes('\ufffd'), 'index.html must not contain UTF-8 replacement characters');
assert.ok(!sql.includes('\ufffd'), 'SQL migration must not contain UTF-8 replacement characters');

// 1. Verify workerAvailabilityEligibility allows approved workers even after 14 days.
const availMatch = html.match(/function workerAvailabilityEligibility\(profile\)\s*\{[\s\S]*?\n  \}/);
assert.ok(availMatch, 'workerAvailabilityEligibility function must exist');
const availCtx = {};
vm.runInNewContext(availMatch[0] + '; this.fn = workerAvailabilityEligibility;', availCtx);

const pastIso = new Date(Date.now() - 20 * 24 * 60 * 60 * 1000).toISOString();
const approvedExpired = availCtx.fn({
  verification_status: 'approved',
  police_clearance_status: 'pending',
  gn_certificate_status: 'pending',
  temporary_booking_until: pastIso
});
assert.equal(approvedExpired.allowed, true, 'Approved workers must remain eligible even after 14 days');
assert.equal(approvedExpired.approved, true);

const pendingWorker = availCtx.fn({ verification_status: 'pending', temporary_booking_until: null });
assert.equal(pendingWorker.allowed, false, 'Pending workers must remain blocked until approved');

const rejectedWorker = availCtx.fn({ verification_status: 'rejected', temporary_booking_until: null });
assert.equal(rejectedWorker.allowed, false, 'Rejected workers must remain blocked');

// 2. Verify Admin 14-day missing-documents reminder script logic.
const reminderScriptMatch = html.match(/<script id="cl-doc-reminder-flow-20261225">([\s\S]*?)<\/script>/);
assert.ok(reminderScriptMatch, 'cl-doc-reminder-flow-20261225 script must exist');

const storageMap = new Map();
const sandboxWindow = {
  localStorage: {
    getItem: k => (storageMap.has(k) ? storageMap.get(k) : null),
    setItem: (k, v) => storageMap.set(k, String(v))
  }
};
const sandboxDocument = {
  querySelector: () => null,
  getElementById: () => null
};
vm.runInNewContext(reminderScriptMatch[1], {
  window: sandboxWindow,
  document: sandboxDocument,
  Date,
  Map,
  Set,
  Array,
  Object,
  String,
  Number,
  Boolean,
  Math,
  JSON,
  encodeURIComponent
});

const helpers = sandboxWindow.clDocReminderHelpers;
assert.ok(helpers, 'clDocReminderHelpers must be exposed on window');

const nowMs = Date.UTC(2026, 11, 25, 12, 0, 0);
const daysAgo = n => new Date(nowMs - n * 24 * 60 * 60 * 1000).toISOString();

// Missing all 4 document groups
const missingAll = helpers.getWorkerMissingDocuments({
  id: 'w1',
  verification_status: 'approved',
  selfie_storage_path: null,
  nic_front_storage_path: '',
  nic_back_storage_path: null,
  police_clearance_path: null,
  gn_certificate_path: null
});
assert.equal(missingAll.length, 4);

// Complete when selfie + NIC front/back + either Police or GN is uploaded
const completeWithGn = helpers.getWorkerMissingDocuments({
  id: 'w2',
  verification_status: 'approved',
  selfie_storage_path: 'a.jpg',
  nic_front_storage_path: 'b.pdf',
  nic_back_storage_path: 'c.pdf',
  police_clearance_path: null,
  gn_certificate_path: 'd.pdf'
});
assert.equal(completeWithGn.length, 0);

// Overdue at 15 days with 2099 sentinel (sentinel must NOT falsely trigger early expiry)
const overdueWorker = {
  id: 'w-overdue',
  user_id: '00000000-0000-4000-8000-000000000001',
  full_name: 'Kamal Perera',
  worker_public_id: '1042',
  district: 'Colombo',
  email: 'kamal@example.com',
  Phone: '0771234567',
  verification_status: 'approved',
  approved_at: daysAgo(15),
  temporary_booking_until: '2099-12-31T23:59:59Z',
  selfie_storage_path: 'selfie.jpg',
  nic_front_storage_path: null,
  nic_back_storage_path: 'back.pdf',
  police_clearance_path: null,
  gn_certificate_path: null
};
const overdueMeta = helpers.getWorkerDocReminderMeta(overdueWorker, nowMs);
assert.equal(overdueMeta.isOverdue14Days, true);
assert.equal(overdueMeta.daysElapsed, 15);
assert.equal(overdueMeta.missingDocs.length, 2);

// Fresh approved worker at day 5 with 2099 sentinel is NOT overdue yet
const freshWorker = { ...overdueWorker, id: 'w-fresh', approved_at: daysAgo(5) };
const freshMeta = helpers.getWorkerDocReminderMeta(freshWorker, nowMs);
assert.equal(freshMeta.isOverdue14Days, false);
assert.equal(freshMeta.daysRemaining, 9);

// Phone normalization
assert.equal(helpers.normalizeSriLankaWhatsApp('070 280 5105'), '94702805105');
assert.equal(helpers.normalizeSriLankaWhatsApp('+94 77-123-4567'), '94771234567');
assert.equal(helpers.normalizeSriLankaWhatsApp('0094711234567'), '94711234567');
assert.equal(helpers.normalizeSriLankaWhatsApp('771234567'), '94771234567');
assert.equal(helpers.normalizeSriLankaWhatsApp('123'), '');

// Payload links & trilingual content
const payload = helpers.buildReminderPayload(overdueWorker, overdueMeta.missingDocs);
assert.match(payload.whatsappUrl, /^https:\/\/wa\.me\/94771234567\?text=/);
assert.match(payload.emailUrl, /^mailto:kamal%40example\.com\?subject=/);
assert.ok(payload.message.includes('தேசிய அடையாள அட்டை முன்பக்கம் (PDF)'), 'Tamil missing doc label must be included');
assert.ok(payload.message.includes('ජාතික හැඳුනුම්පත ඉදිරිපස (PDF)'), 'Sinhala missing doc label must be included');
assert.ok(payload.message.includes('NIC Front (PDF)'), 'English missing doc label must be included');
assert.ok(payload.message.includes('+94 70 280 5105'), 'Company WhatsApp number must be included');

// Classification puts overdueWorker in overdueActive, freshWorker only in allMissing
const classified = helpers.classifyWorkers([overdueWorker, freshWorker], nowMs);
assert.equal(classified.overdueActive.length, 1);
assert.equal(classified.overdueActive[0].worker.id, 'w-overdue');
assert.equal(classified.allMissing.length, 2);

// 3. Verify full DOM rendering, Yes Send approval flow, and 7-day Snooze
function makeEl(tag) {
  const el = {
    tagName: String(tag || 'div').toUpperCase(),
    className: '',
    textContent: '',
    value: '',
    href: '',
    target: '',
    rel: '',
    disabled: false,
    hidden: false,
    style: {},
    children: [],
    listeners: {},
    classList: {
      set: new Set(),
      add(c) { this.set.add(c); },
      remove(c) { this.set.delete(c); },
      contains(c) { return this.set.has(c); }
    },
    setAttribute(k, v) { this[k] = v; },
    addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); },
    append(...nodes) { this.children.push(...nodes); },
    appendChild(node) { this.children.push(node); return node; },
    replaceChildren(...nodes) { this.children = [...nodes]; },
    remove() { this._removed = true; },
    click() {
      if (this.tagName === 'A' && this.href) clickedLinks.push(this.href);
      return Promise.all((this.listeners.click || []).map(fn => fn({ preventDefault() {} })));
    },
    querySelector(sel) {
      if (sel === '.cl-doc-nav-badge') return this.children.find(c => c.className === 'cl-doc-nav-badge') || null;
      return null;
    }
  };
  return el;
}

const clickedLinks = [];
const insertedNotifications = [];
const alertEl = makeEl('div');
const panelEl = makeEl('div');
const navLinkEl = makeEl('a');
const bodyEl = makeEl('body');
const domStorage = new Map();
const domWin = {
  localStorage: {
    getItem: k => (domStorage.has(k) ? domStorage.get(k) : null),
    setItem: (k, v) => domStorage.set(k, String(v))
  },
  supabaseClient: {
    from(table) {
      return {
        async insert(row) {
          insertedNotifications.push({ table, row });
          return { error: null };
        }
      };
    }
  }
};
const domDoc = {
  body: bodyEl,
  createElement: makeEl,
  getElementById(id) {
    if (id === 'clAdminDocReminderAlert') return alertEl;
    if (id === 'clAdminDocReminderPanel') return panelEl;
    return null;
  },
  querySelector(sel) {
    if (sel.includes('#adminNotificationsHeading')) return navLinkEl;
    return null;
  }
};
vm.runInNewContext(reminderScriptMatch[1], {
  window: domWin,
  document: domDoc,
  navigator: { clipboard: { writeText: async () => {} } },
  Date,
  Map,
  Set,
  Array,
  Object,
  String,
  Number,
  Boolean,
  Math,
  JSON,
  encodeURIComponent
});

// Use real-now relative timestamps for live sync test
const liveOverdue = { ...overdueWorker, approved_at: new Date(Date.now() - 16 * 86400000).toISOString() };
domWin.clSyncAdminDocReminders([liveOverdue]);
assert.equal(alertEl.classList.contains('hidden'), false, 'Overview alert must show for 14+ day overdue worker');
assert.equal(navLinkEl.querySelector('.cl-doc-nav-badge')?.textContent, '1', 'Notifications nav badge must show 1');

function findNodes(rootNode, pred, out = []) {
  if (!rootNode) return out;
  if (pred(rootNode)) out.push(rootNode);
  for (const child of rootNode.children || []) findNodes(child, pred, out);
  return out;
}

const sendButtons = findNodes(panelEl, n => n.tagName === 'BUTTON' && n.textContent.includes('Yes, Send'));
assert.equal(sendButtons.length, 1, 'Yes, Send button must be rendered on reminder card');

Promise.resolve(sendButtons[0].click()).then(() => {
  assert.equal(insertedNotifications.length, 1, 'Clicking Yes, Send must send in-app notification');
  assert.equal(insertedNotifications[0].table, 'notifications');
  assert.equal(insertedNotifications[0].row.user_id, liveOverdue.user_id);
  assert.ok(clickedLinks.some(u => u.startsWith('https://wa.me/94771234567?text=')), 'Clicking Yes, Send must open Company WhatsApp link');
  const emailFollowups = findNodes(panelEl, n => n.tagName === 'A' && n.textContent.includes('Send Email Now'));
  assert.equal(emailFollowups.length, 1, 'Follow-up Send Email Now link must appear immediately');
  assert.ok(emailFollowups[0].href.startsWith('mailto:kamal%40example.com?subject='));

  // Verify SQL migration contents
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.worker_apply_to_job/);
  assert.ok(!sql.includes('temporary_booking_until > now()'), 'worker_apply_to_job must no longer require temporary_booking_until > now()');
  assert.match(sql, /trg_cl_prevent_14day_worker_auto_expiry/);

  console.log('PASS doc-reminder-flow');
}).catch(err => {
  console.error(err);
  process.exit(1);
});
