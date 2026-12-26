const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const rootDir = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');

const match = html.match(/const clSearchConcepts=\[[\s\S]*?window\.clMatchesMultilingual=clMatchesMultilingual;/);
assert.ok(match, 'clSearchConcepts and clMatchesMultilingual must exist in index.html');

const ctx = { window: {} };
vm.runInNewContext(match[0], ctx);
const { clMatchesMultilingual } = ctx.window;
assert.equal(typeof clMatchesMultilingual, 'function');

const workers = [
  { name: 'Mohamed Rizwan', skills: ['Driver'], district: 'Kandy' },
  { name: 'UKM.ISTHIKAR', skills: ['Driving'], district: 'Ampara' },
  { name: 'S.vijay', skills: ['Driving'], district: 'Badulla' },
  { name: 'Nimal Perera', skills: ['Heavy Drive'], district: 'Galle' },
  { name: 'Mihlar muhammed shifan', skills: ['Electrician', 'plumber', 'camera technician', 'PVC ceiling', 'painter'], district: 'Ampara' },
  { name: 'Yuvanithan', skills: ['Electrical &Plumbing'], district: 'Batticaloa' },
  { name: 'Mralitharan Thanushan', skills: ['Electric plaming  CCTV'], district: 'Kilinochchi' },
  { name: 'Abdulnaheem', skills: ['Electronic technician', 'repair electronic devices and TV'], district: 'Ampara' },
  { name: 'Hanifa Roshan', skills: ['Cleaning', 'garden clean.furniture fixing', 'tree cutting.etc'], district: 'Colombo' },
  { name: 'LOGANADHAN VINODHAN', skills: ['Delivery Rider'], district: 'Matale' },
  { name: 'Aabith AM', skills: ['Data entry'], district: 'Ampara' },
  { name: 'Kamal Silva', skills: ['AC Technician'], district: 'Colombo' },
  { name: 'Ravi Kumar', skills: ['Hotel Waiter'], district: 'Kandy' },
  { name: 'Sunil Fernando', skills: ['Patient Care', 'Nursing'], district: 'Gampaha' }
];

const filterBy = (q) => workers.filter(w => clMatchesMultilingual([w.name, w.skills, w.district], q)).map(w => w.name);

// 1. Tapping "Driver" icon matches Driver, Driving, and Drive — and NOT unrelated workers.
assert.deepEqual(filterBy('Driver'), ['Mohamed Rizwan', 'UKM.ISTHIKAR', 'S.vijay', 'Nimal Perera']);
assert.deepEqual(filterBy('Driving'), ['Mohamed Rizwan', 'UKM.ISTHIKAR', 'S.vijay', 'Nimal Perera']);
assert.deepEqual(filterBy('Drive'), ['Mohamed Rizwan', 'UKM.ISTHIKAR', 'S.vijay', 'Nimal Perera']);
assert.deepEqual(filterBy('டிரைவர்'), ['Mohamed Rizwan', 'UKM.ISTHIKAR', 'S.vijay', 'Nimal Perera']);
assert.deepEqual(filterBy('சாரதி'), ['Mohamed Rizwan', 'UKM.ISTHIKAR', 'S.vijay', 'Nimal Perera']);
assert.deepEqual(filterBy('රියදුරු'), ['Mohamed Rizwan', 'UKM.ISTHIKAR', 'S.vijay', 'Nimal Perera']);

// 2. Electrician matches Electrician, Electrical &Plumbing, Electric — and NOT Electronic technician.
assert.deepEqual(filterBy('Electrician'), ['Mihlar muhammed shifan', 'Yuvanithan', 'Mralitharan Thanushan']);

// 3. Plumber matches plumber, Plumbing, and common phonetic spelling plaming.
assert.deepEqual(filterBy('Plumber'), ['Mihlar muhammed shifan', 'Yuvanithan', 'Mralitharan Thanushan']);

// 4. Gardening matches "garden clean" and "tree cutting".
assert.deepEqual(filterBy('Gardening'), ['Hanifa Roshan']);

// 5. AC Repair matches AC Technician without matching unrelated words.
assert.deepEqual(filterBy('AC Repair'), ['Kamal Silva']);

// 6. Hotel Staff matches Hotel Waiter.
assert.deepEqual(filterBy('Hotel Staff'), ['Ravi Kumar']);

// 7. Caregiver matches Patient Care / Nursing.
assert.deepEqual(filterBy('Caregiver'), ['Sunil Fernando']);

// 8. Customer Dashboard worker search also uses clMatchesMultilingual.
assert.ok(
  html.includes('clMatchesMultilingual([w.full_name,w.skills,w.district],q)'),
  'Worker directory filtering must use clMatchesMultilingual'
);

console.log('PASS service-category-search');
