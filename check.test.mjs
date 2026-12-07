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
