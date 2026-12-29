const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const rootDir = path.resolve(__dirname, '..');
const indexHtml = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
const govtHtml = fs.readFileSync(path.join(rootDir, 'government-jobs.html'), 'utf8');

assert.ok(!indexHtml.includes('\ufffd'), 'index.html must not contain replacement chars');
assert.ok(!govtHtml.includes('\ufffd'), 'government-jobs.html must not contain replacement chars');

// 0. Ensure Clean Lanka NEVER generates synthetic/fake application form PDFs.
for (const forbidden of [
  'buildSpecimenApplicationPdf',
  'downloadSpecimenApplicationPdf',
  'data-cl-govt-specimen',
  'Standard specimen template generated via Clean Lanka'
]) {
  assert.ok(!indexHtml.includes(forbidden), `index.html must not contain synthetic PDF generator token: ${forbidden}`);
  assert.ok(!govtHtml.includes(forbidden), `government-jobs.html must not contain synthetic PDF generator token: ${forbidden}`);
}

// 1. Parse both Government Jobs inline scripts to guarantee zero syntax errors.
const homeScriptMatch = indexHtml.match(/<script id="cl-govt-jobs-home-script-20261225">([\s\S]*?)<\/script>/);
assert.ok(homeScriptMatch, 'Homepage Government Jobs script must exist');
new vm.Script(homeScriptMatch[1]);

const govtScripts = [...govtHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)];
assert.ok(govtScripts.length >= 1, 'government-jobs.html inline script must exist');
govtScripts.forEach(m => new vm.Script(m[1]));

// 2. Extract and test helper functions + real official form resolver from government-jobs.html.
const helperBlock = govtHtml.match(/function isValidHttps\([\s\S]*?function safePdfFilename\(/);
assert.ok(helperBlock, 'Helper functions must exist in government-jobs.html');
const fnSource = helperBlock[0].replace(/function safePdfFilename\($/, '') +
  '\nmodule.exports = { isValidHttps, isSelfPlaceholder, isLocalOfficialForm, extractExternalUrlFromText, resolveApplyUrl, resolveOfficialFormEntry, resolveApplyButtonMode, extractApplyInstructions, OFFICIAL_JOB_FORMS_BY_ID, OFFICIAL_JOB_FORMS_BY_PATTERN };';
const ctx = { module: { exports: {} }, URL };
vm.runInNewContext(fnSource, ctx);
const {
  isSelfPlaceholder,
  isLocalOfficialForm,
  extractExternalUrlFromText,
  resolveApplyUrl,
  resolveOfficialFormEntry,
  resolveApplyButtonMode,
  extractApplyInstructions,
  OFFICIAL_JOB_FORMS_BY_ID,
  OFFICIAL_JOB_FORMS_BY_PATTERN
} = ctx.module.exports;

// Self-link detection & local official form allowlist
assert.equal(isSelfPlaceholder('https://www.cleanlanka.lk/government-jobs.html'), true);
assert.equal(isSelfPlaceholder('https://cleanlanka.lk/'), true);
assert.equal(isSelfPlaceholder('https://applications.doenets.lk/exams'), false);
assert.equal(isSelfPlaceholder('https://www.dgi.gov.lk/contact/vacancies'), false);

assert.equal(isLocalOfficialForm('/assets/govt-forms/dgi-web-editor-application.pdf'), true);
assert.equal(isLocalOfficialForm('/assets/govt-forms/../index.html'), false);
assert.equal(isLocalOfficialForm('https://www.cleanlanka.lk/government-jobs.html'), false);

// Every referenced local official PDF must exist on disk and be a real PDF (%PDF-)
const allPaths = new Set();
Object.values(OFFICIAL_JOB_FORMS_BY_ID).forEach(entry => {
  if (entry.gaz) allPaths.add(entry.gaz);
  if (entry.app) allPaths.add(entry.app);
});
OFFICIAL_JOB_FORMS_BY_PATTERN.forEach(([, entry]) => {
  if (entry.gaz) allPaths.add(entry.gaz);
  if (entry.app) allPaths.add(entry.app);
});
assert.ok(allPaths.size >= 25, `Expected at least 25 real official PDFs, found ${allPaths.size}`);
for (const relPath of allPaths) {
  assert.equal(isLocalOfficialForm(relPath), true, `Invalid official form path format: ${relPath}`);
  const diskPath = path.join(rootDir, relPath.replace(/^\//, ''));
  assert.ok(fs.existsSync(diskPath), `Missing official PDF on disk: ${relPath}`);
  const buf = fs.readFileSync(diskPath);
  assert.ok(buf.length > 5000, `Official PDF unexpectedly small (${buf.length} bytes): ${relPath}`);
  assert.equal(buf.subarray(0, 5).toString('ascii'), '%PDF-', `File does not start with %PDF- header: ${relPath}`);
}

// Embedded official URL extraction (ignoring cleanlanka.lk)
assert.equal(
  extractExternalUrlFromText('7. முடிவு: 03.01.2027, ஒன்லைனில் மட்டும் (www.cbsl.gov.lk careers)'),
  'https://www.cbsl.gov.lk'
);
assert.equal(
  extractExternalUrlFromText('அறிவித்தல்: www.cleanlanka.lk/government-jobs.html\nவிண்ணப்பம்: Online – doenets.lk'),
  'https://doenets.lk'
);

// Official department URL resolution for postal jobs with cleanlanka.lk placeholder
assert.equal(
  resolveApplyUrl({
    title: 'Web Editor and Layout Editor - Department of Government Information',
    department: 'Department of Government Information',
    official_url: 'https://www.cleanlanka.lk/government-jobs.html',
    apply_url: 'https://www.cleanlanka.lk/government-jobs.html',
    description: 'பதிவுத் தபாலில்: Director General of Government Information, No. 163, Kirulapana Mawatha, Colombo 05'
  }),
  'https://www.dgi.gov.lk/contact/vacancies'
);
assert.equal(
  resolveApplyUrl({
    title: 'Technical Officer (Electrical) - Parliament of Sri Lanka',
    department: 'Parliament of Sri Lanka',
    official_url: 'https://www.cleanlanka.lk/government-jobs.html',
    apply_url: 'https://www.cleanlanka.lk/government-jobs.html',
    description: ''
  }),
  'https://www.parliament.lk/en/get-involved/announcement'
);
assert.equal(
  resolveApplyUrl({
    title: 'Legal Officer - Airport and Aviation Services (AASL)',
    department: 'Airport and Aviation Services (AASL)',
    official_url: 'https://www.cleanlanka.lk/government-jobs.html',
    apply_url: 'https://www.cleanlanka.lk/government-jobs.html',
    description: ''
  }),
  'https://www.airport.lk/aasl/careers/careers'
);
assert.equal(
  resolveApplyUrl({
    title: 'Officer Cadet Intake 97 - Sri Lanka Army',
    department: 'Sri Lanka Army',
    official_url: 'https://www.cleanlanka.lk/government-jobs.html',
    apply_url: null,
    description: ''
  }),
  'https://www.army.lk/'
);
assert.equal(
  resolveApplyUrl({
    title: 'Unknown Agency Vacancy',
    department: 'Some New Agency',
    official_url: 'https://www.cleanlanka.lk/government-jobs.html',
    apply_url: null,
    description: ''
  }),
  'https://documents.gov.lk/web/gazettes'
);

// Real official PDF resolution by job ID & pattern
const dgiRes = resolveOfficialFormEntry({ id: '80d8727b-fc65-4d6a-835f-fd976a6ec597', title: 'Web Editor', department: 'DGI' });
assert.equal(dgiRes && dgiRes.gaz, '/assets/govt-forms/dgi-web-editor-gazette.pdf');
assert.equal(dgiRes && dgiRes.app, '/assets/govt-forms/dgi-web-editor-application.pdf');
const armyRes = resolveOfficialFormEntry({ title: 'Officer Cadet Intake 97 (Degree) - Sri Lanka Army', department: 'Sri Lanka Army' });
assert.equal(armyRes && armyRes.gaz, '/assets/govt-forms/army-intake97-notice.pdf');
assert.equal(armyRes && armyRes.app, '/assets/govt-forms/army-intake97-application.pdf');

// Online-only CBSL job must NOT fabricate an application form PDF, and must resolve to 'online' apply mode
const cbslJob = { id: '0f3573f0-54eb-4d05-b9e0-4b07c04631cd', title: 'Technical Officer', department: 'Central Bank of Sri Lanka' };
const cbslRes = resolveOfficialFormEntry(cbslJob);
assert.equal(cbslRes && cbslRes.app, undefined);
assert.equal(resolveApplyButtonMode(cbslJob, 'https://www.cbsl.gov.lk/en/careers', ''), 'online');
assert.equal(resolveApplyButtonMode({ id: 'aae0a2df-4cd0-4411-9397-e7328319f753', title: 'Driver', department: 'Ministry of Digital Economy' }, 'https://mode.gov.lk/notices', ''), 'cv');
assert.equal(resolveApplyButtonMode({ id: '80d8727b-fc65-4d6a-835f-fd976a6ec597' }, 'https://www.dgi.gov.lk/contact/vacancies', '/assets/govt-forms/dgi-web-editor-application.pdf'), 'default');

// Multi-line postal instruction extraction
const multiLineJob = {
  description: [
    'අයදුම්පත ලියාපදිංචි තැපෑලෙන්:',
    'Director (Admin) 07 Branch, Ministry of Health,',
    'No. 106, Dudley Senanayake Mawatha, Colombo 08',
    'பதிவுத் தபாலில் அனுப்பவும்:',
    'Director (Admin) 07 Branch, Ministry of Health,',
    'No. 106, Dudley Senanayake Mawatha, Colombo 08'
  ].join('\n')
};
const taLines = extractApplyInstructions(multiLineJob, 'ta');
assert.equal(taLines.length, 1);
assert.ok(taLines[0].includes('Colombo 08'));

// 3. Verify outer homepage cards only have View Details (uniform alignment).
const renderMatch = indexHtml.match(/function renderGovtJobs\(\)\{[\s\S]*?\n  \}/);
assert.ok(renderMatch, 'renderGovtJobs must exist');
assert.ok(!renderMatch[0].includes('tr.postChip'), 'Outer homepage cards must not add extra Registered Post chip');
assert.ok(!renderMatch[0].includes('primaryLink'), 'Outer homepage cards must show View Details button only');

// 4. Verify modal vertical order: Official Apply -> Gazette -> Application Form in both pages.
const modalMatch = indexHtml.match(/function openGovtModal\(jobId\)\{[\s\S]*?\n  \}/);
assert.ok(modalMatch, 'openGovtModal must exist');
const linksArr = modalMatch[0].match(/const links=\[[\s\S]*?\]/);
assert.ok(linksArr, 'openGovtModal links array must exist');
const idxApply = linksArr[0].indexOf('applyLabel');
const idxGaz = linksArr[0].indexOf('tr.gazettePdf');
const idxApp = linksArr[0].indexOf('tr.applicationPdf');
assert.ok(idxApply > 0 && idxGaz > idxApply && idxApp > idxGaz, 'Homepage modal order must be Official Apply -> Gazette -> Application Form');
assert.ok(indexHtml.includes('🌐 Apply Online (No PDF Form Required) ↗'), 'Homepage must include Apply Online (No PDF Form Required) label');

const gIdxApply = govtHtml.indexOf('makeLink(primaryLabel,applyTarget');
const gIdxGaz = govtHtml.indexOf("makeLink('📄 Gazette Form (Download PDF)'");
const gIdxApp = govtHtml.indexOf("makeLink('📥 Application Form (Download PDF)'");
assert.ok(
  gIdxApply > 0 && gIdxGaz > gIdxApply && gIdxApp > gIdxGaz,
  'government-jobs.html modal order must be Official Apply -> Gazette -> Application Form'
);
assert.ok(govtHtml.includes('🌐 Apply Online (No PDF Form Required) ↗'), 'government-jobs.html must include Apply Online (No PDF Form Required) label');

console.log('PASS govt-jobs-apply-links');
