import assert from 'node:assert/strict';
import { checkTitle } from './check.js';

const N = '1234567890-20261218-0A1B2C3D4E5F-7C';
const IZ = '1234567890-IZ202701-0A1B2C3D4E5F-7C';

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
assert.equal(buildTitle('', [N, B, IZ, N.replace('7C', '00')].join('\n')).fits, false); // 4 numbers = 143 chars
console.log('ok 2');
