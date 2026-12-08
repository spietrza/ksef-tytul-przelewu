import assert from 'node:assert/strict';
import { checkTitle } from './check.js';

const N = '1234567890-20261218-0A1B2C3D4E5F-49';
const IZ = '1234567890-IZ202701-0A1B2C3D4E5F-17';

assert.equal(checkTitle(N, `FV 18/12/2026, ${N}`).status, 'ok');
assert.equal(checkTitle(N.toLowerCase(), `fv ${N.toLowerCase()}`).status, 'ok');
assert.equal(checkTitle(IZ, `Faktury styczeń ${IZ}`).status, 'ok');
assert.equal(checkTitle(N, 'FV 18/12/2026').status, 'missing');
assert.equal(checkTitle(N, 'FV 1234567890-20261218-0A1B2C3D4E5F-7D').status, 'other');
assert.equal(checkTitle(N, 'FV 1234567890-20261218-0A1B2C').status, 'truncated');
assert.equal(checkTitle(N, `${'x'.repeat(120)} ${N}`).status, 'truncated');
assert.equal(checkTitle(N, `${'x'.repeat(120)} ${N}`).warnings.length, 1);
assert.equal(checkTitle('', 'FV').status, 'no-expected');
assert.equal(checkTitle('FV 18/12/2026', 'FV').status, 'bad-expected');
console.log('ok');

const { vatShortfall, buildTitle } = await import('./check.js');
// 10 000 zł gross at 23%: VAT 1869.92, net 8130.08
assert.equal(vatShortfall('10000', '0', 23).vat, 186992);
assert.equal(vatShortfall('10000', '0', 23).net, 813008);
assert.equal(vatShortfall('10 000,00', '9000', 23).status, 'short');
assert.equal(vatShortfall('10000', '9000', 23).vat, 18699);
assert.equal(vatShortfall('10000', '9000', 23).net + vatShortfall('10000', '9000', 23).vat, 100000);
assert.equal(vatShortfall('100', '100', 23).status, 'paid');
assert.equal(vatShortfall('100', '110', 23).status, 'over');
assert.equal(vatShortfall('abc', '1', 23).status, 'invalid');
assert.equal(vatShortfall('100', '1.234', 23).status, 'invalid');

const B = '1234567890-20261219-0A1B2C3D4E5F-7D';
const t2 = buildTitle('FV', `${N}\n${B}\n${N}\nśmieci`);
assert.deepEqual(t2.ids, [N, B]);
assert.deepEqual(t2.invalid, ['ŚMIECI']);
assert.equal(t2.title, `FV ${N} ${B}`);
assert.equal(t2.fits, true);
assert.equal(buildTitle('', [N, B, IZ, N.replace('-49', '-00')].join('\n')).fits, false); // 4 numbers = 143 chars
console.log('ok 2');

const { parseKsefNumber, ksefChecksum, ksefStart } = await import('./check.js');
assert.equal(ksefChecksum('5265877635-20250826-0100001AF629'), 'AF'); // official example, CIRFMF/ksef-docs
assert.equal(parseKsefNumber('5265877635-20250826-0100001AF629-AF').status, 'ok');
assert.equal(parseKsefNumber(' 5265877635-20250826-0100001af629-af ').status, 'ok');
assert.equal(parseKsefNumber('5265877635-20250826-0100001AF629-AE').expectedSum, 'AF');
assert.equal(parseKsefNumber('5265877635-20250826-0100001AF629-AE').status, 'checksum');
assert.equal(parseKsefNumber('5265877635-20250231-0100001AF629-AF').status, 'date');
assert.equal(parseKsefNumber('5265877635-2025082-0100001AF629-AF').status, 'format');
assert.equal(parseKsefNumber(IZ).kind, 'collective');
assert.equal(parseKsefNumber('1111111111-IZ202607-65ED02180000-E7').status, 'ok'); // official IZ example, open-api.json
assert.equal(parseKsefNumber('1111111111-IZ202607-65ED02180000-E6').status, 'checksum');
assert.equal(parseKsefNumber('1111111111-IZ202613-65ED02180000-E7').status, 'date');
assert.equal(parseKsefNumber('').status, 'empty');
assert.equal(checkTitle('5265877635-20250826-0100001AF629-AE', 'FV').status, 'bad-expected');
assert.match(checkTitle(N, 'FV 1234567890-20261218-0A1B2C3D4E5E-49').message, /literówka/);
assert.deepEqual(buildTitle('', `${N}\n1234567890-20261218-0A1B2C3D4E5E-49`).typos, ['1234567890-20261218-0A1B2C3D4E5E-49']);

const dec8 = new Date(2026, 11, 8);
assert.deepEqual(ksefStart('small', dec8), { date: '2027-01-01', days: 24, started: false });
assert.equal(ksefStart('rest', dec8).started, true);
assert.equal(ksefStart('big', dec8).started, true);
assert.equal(ksefStart('till', new Date(2027, 0, 1)).started, true);
assert.equal(ksefStart('nope', dec8), null);
console.log('ok 3');

// Every tool must agree with parseKsefNumber: a number it rejects never passes the title check or the generator.
// The numbers below have a correct checksum, so only the date is wrong (the bug: IZ with month 13 showed "OK").
const withSum = (body) => `${body}-${ksefChecksum(body)}`;
const BAD_DATES = [
  withSum('1234567890-IZ202613-0A1B2C3D4E5F'), // month 13
  withSum('1234567890-IZ202600-0A1B2C3D4E5F'), // month 00
  withSum('1234567890-20261332-0A1B2C3D4E5F'), // day 32, month 13
  withSum('1234567890-20260230-0A1B2C3D4E5F'), // 30 February
  withSum('1234567890-20270229-0A1B2C3D4E5F'), // 29 February in a common year
];
const TYPO = '1234567890-20261218-0A1B2C3D4E5E-49'; // checksum typo
const OFFICIAL = ['5265877635-20250826-0100001AF629-AF', '1111111111-IZ202607-65ED02180000-E7']; // MF examples, CIRFMF/ksef-docs
for (const id of BAD_DATES) {
  assert.equal(parseKsefNumber(id).status, 'date', id);
  assert.equal(checkTitle(id, `Zapłata ${id}`).status, 'bad-expected', id);
  assert.match(checkTitle(id, id).message, /kalendarzu/, id);
  assert.equal(checkTitle(N, `FV ${id}`).status, 'other', id);
  assert.match(checkTitle(N, `FV ${id}`).message, /kalendarzu/, id);
  assert.deepEqual(buildTitle('FV', `${N}\n${id}`).badDates, [id], id);
  assert.deepEqual(buildTitle('FV', id).typos, [], id);
}
for (const id of [...BAD_DATES, TYPO]) {
  const r = buildTitle('', id);
  assert.equal(r.typos.length + r.badDates.length, 1, id); // generator flags every number parseKsefNumber rejects
  assert.notEqual(checkTitle(id, id).status, 'ok', id);
}
for (const id of [...OFFICIAL, N, IZ]) {
  assert.equal(parseKsefNumber(id).status, 'ok', id);
  assert.equal(checkTitle(id, `FV ${id}`).status, 'ok', id);
  assert.deepEqual(buildTitle('FV', id), { title: `FV ${id}`, ids: [id], invalid: [], typos: [], badDates: [], fits: true }, id);
}
// Leap day is a real date.
assert.equal(checkTitle(withSum('1234567890-20280229-0A1B2C3D4E5F'), withSum('1234567890-20280229-0A1B2C3D4E5F')).status, 'ok');
console.log('ok 4');
