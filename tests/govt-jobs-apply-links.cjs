const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const rootDir = path.resolve(__dirname, '..');
const indexHtml = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
const govtHtml = fs.readFileSync(path.join(rootDir, 'government-jobs.html'), 'utf8');

assert.ok(!indexHtml.includes('\ufffd'), 'index.html must not contain replacement chars');
assert.ok(!govtHtml.includes('\ufffd'), 'government-jobs.html must not contain replacement chars');

// 1. Parse both Government Jobs inline scripts to guarantee zero syntax errors.
const homeScriptMatch = indexHtml.match(/<script id="cl-govt-jobs-home-script-20261225">([\s\S]*?)<\/script>/);
assert.ok(homeScriptMatch, 'Homepage Government Jobs script must exist');
new vm.Script(homeScriptMatch[1]);

const govtScripts = [...govtHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)];
assert.ok(govtScripts.length >= 1, 'government-jobs.html inline script must exist');
govtScripts.forEach(m => new vm.Script(m[1]));

// 2. Extract and test helper functions from government-jobs.html.
const helperBlock = govtHtml.match(/function isValidHttps\([\s\S]*?function makeLink\(/);
assert.ok(helperBlock, 'Helper functions must exist in government-jobs.html');
const fnSource = helperBlock[0].replace(/function makeLink\($/, '') +
  '\nmodule.exports = { isValidHttps, isSelfPlaceholder, extractExternalUrlFromText, resolveApplyUrl, extractApplyInstructions };';
const ctx = { module: { exports: {} }, URL };
vm.runInNewContext(fnSource, ctx);
const { isSelfPlaceholder, extractExternalUrlFromText, resolveApplyUrl, extractApplyInstructions } = ctx.module.exports;

// Self-link detection
assert.equal(isSelfPlaceholder('https://www.cleanlanka.lk/government-jobs.html'), true);
assert.equal(isSelfPlaceholder('https://cleanlanka.lk/'), true);
assert.equal(isSelfPlaceholder('https://applications.doenets.lk/exams'), false);
assert.equal(isSelfPlaceholder('https://www.cbsl.gov.lk'), false);

// Embedded official URL extraction (ignoring cleanlanka.lk)
assert.equal(
  extractExternalUrlFromText('7. முடிவு: 03.01.2027, ஒன்லைனில் மட்டும் (www.cbsl.gov.lk careers)'),
  'https://www.cbsl.gov.lk'
);
assert.equal(
  extractExternalUrlFromText('அறிவித்தல்: www.cleanlanka.lk/government-jobs.html\nவிண்ணப்பம்: Online – doenets.lk'),
  'https://doenets.lk'
);
assert.equal(
  extractExternalUrlFromText('Apply via ppscep.lk before closing date.'),
  'https://ppscep.lk'
);
assert.equal(
  extractExternalUrlFromText('www.cleanlanka.lk/government-jobs.html only'),
  ''
);

// resolveApplyUrl prefers real apply_url, falls back to official_url, then description URL, never cleanlanka.lk
assert.equal(
  resolveApplyUrl({
    official_url: 'https://www.cleanlanka.lk/government-jobs.html',
    apply_url: 'https://www.cleanlanka.lk/government-jobs.html',
    description: 'Apply online at www.nddcb.gov.lk'
  }),
  'https://www.nddcb.gov.lk'
);
assert.equal(
  resolveApplyUrl({
    official_url: 'https://www.cleanlanka.lk/government-jobs.html',
    apply_url: 'https://www.cleanlanka.lk/government-jobs.html',
    description: 'பதிவுத் தபாலில்: Chairman, AASL, Katunayake'
  }),
  ''
);
assert.equal(
  resolveApplyUrl({
    official_url: 'https://applications.doenets.lk/exams',
    apply_url: 'https://applications.doenets.lk/exams',
    description: ''
  }),
  'https://applications.doenets.lk/exams'
);

// extractApplyInstructions captures single-line and multi-line postal addresses and filters by language
const multiLineJob = {
  description: [
    'අයදුම්පත ලියාපදිංචි තැපෑලෙන්:',
    'Director (Admin) 07 Branch, Ministry of Health,',
    'No. 106, Dudley Senanayake Mawatha, Colombo 08',
    'www.cleanlanka.lk/government-jobs.html',
    'பதிவுத் தபாலில் அனுப்பவும்:',
    'Director (Admin) 07 Branch, Ministry of Health,',
    'No. 106, Dudley Senanayake Mawatha, Colombo 08'
  ].join('\n')
};
const taLines = extractApplyInstructions(multiLineJob, 'ta');
assert.equal(taLines.length, 1);
assert.ok(taLines[0].includes('பதிவுத் தபாலில் அனுப்பவும்:'));
assert.ok(taLines[0].includes('Colombo 08'));

const siLines = extractApplyInstructions(multiLineJob, 'si');
assert.equal(siLines.length, 1);
assert.ok(siLines[0].includes('ලියාපදිංචි තැපෑලෙන්:'));
assert.ok(siLines[0].includes('Colombo 08'));

// 3. Verify Admin form blocks saving cleanlanka.lk self-links and homepage suppresses them too.
assert.ok(
  govtHtml.includes("if(isSelfPlaceholder(obj.official_url)||(obj.apply_url&&isSelfPlaceholder(obj.apply_url)))"),
  'Admin form must reject cleanlanka.lk placeholder URLs'
);
assert.ok(
  indexHtml.includes('if(!url||!isValidHttps(url)||isSelfPlaceholder(url))return \'\';'),
  'Homepage makeSafeLink must block cleanlanka.lk self-links'
);
assert.ok(
  indexHtml.includes('cl-govt-modal-actions') && govtHtml.includes('apply-box-actions'),
  'Both homepage modal and government-jobs.html modal must stack apply actions vertically'
);

// 4. Verify outer homepage cards only have View Details button (uniform alignment) and no extra outer Apply/PDF/Post chips.
const renderMatch = indexHtml.match(/function renderGovtJobs\(\)\{[\s\S]*?\n  \}/);
assert.ok(renderMatch, 'renderGovtJobs must exist');
assert.ok(!renderMatch[0].includes('tr.postChip'), 'Outer homepage cards must not add extra Registered Post chip row');
assert.ok(!renderMatch[0].includes('primaryLink'), 'Outer homepage cards must show View Details button only');
assert.ok(!renderMatch[0].includes('pdfLink'), 'Outer homepage cards must not add extra outer PDF button');

// 5. Verify modal vertical order: Official Apply -> Gazette -> Application (with direct ?download= PDF download).
const modalMatch = indexHtml.match(/function openGovtModal\(jobId\)\{[\s\S]*?\n  \}/);
assert.ok(modalMatch, 'openGovtModal must exist');
const idxApply = modalMatch[0].indexOf('tr.officialApply');
const idxGaz = modalMatch[0].indexOf('tr.gazettePdf');
const idxApp = modalMatch[0].indexOf('tr.applicationPdf');
assert.ok(idxApply > 0 && idxGaz > idxApply && idxApp > idxGaz, 'Homepage modal order must be Official Apply -> Gazette -> Application');
assert.ok(indexHtml.includes("'?download='+encodeURIComponent(downloadName)"), 'Homepage PDF links must trigger direct download');
assert.ok(govtHtml.includes("'?download='+encodeURIComponent(downloadName)"), 'government-jobs.html PDF links must trigger direct download');

const govtModalIdxApply = govtHtml.indexOf("makeLink('Official Apply ↗'");
const govtModalIdxGaz = govtHtml.indexOf("makeLink('📄 Gazette Form (Download PDF)'");
const govtModalIdxApp = govtHtml.indexOf("makeLink('📥 Application (Download Form)'");
assert.ok(
  govtModalIdxApply > 0 && govtModalIdxGaz > govtModalIdxApply && govtModalIdxApp > govtModalIdxGaz,
  'government-jobs.html modal order must be Official Apply -> Gazette -> Application'
);

console.log('PASS govt-jobs-apply-links');
