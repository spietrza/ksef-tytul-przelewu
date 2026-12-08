// Run: node check.test.mjs (no dependencies). Prints one "ok …" line per section.
import assert from 'node:assert/strict';
import {
  checkTitle, buildTitle, vatShortfall, parseKsefNumber, findKsefNumbers, isValidNip, ksefChecksum, ksefStart, PROBLEM,
} from './check.js';

const TODAY = new Date('2026-12-08T12:00:00Z'); // fixed "today", so date rules do not drift with the calendar
const withSum = (body) => `${body}-${ksefChecksum(body)}`;

// Valid fixtures: NIP 1111111111 passes the NIP check (MF uses it in its own examples).
const N = '1111111111-20261201-0A1B2C3D4E5F-D6';
const B = '1111111111-20261202-0A1B2C3D4E60-84';
const IZ = '1111111111-IZ202612-0A1B2C3D4E5F-7A';
const TYPO = '1111111111-20261201-0A1B2C3D4E5E-D6'; // one technical char changed, checksum no longer matches
// Official MF examples, CIRFMF/ksef-docs (faktury/numer-ksef.md and open-api.json).
const OFFICIAL = ['5265877635-20250826-0100001AF629-AF', '1111111111-IZ202607-65ED02180000-E7', '8631941578-IZ202607-323B52184000-CD'];

// --- parseKsefNumber: the one place that decides whether a number can be real
{
  for (const id of [...OFFICIAL, N, B, IZ]) assert.equal(parseKsefNumber(id, TODAY).status, 'ok', id);
  assert.equal(parseKsefNumber(' 5265877635-20250826-0100001af629-af ', TODAY).status, 'ok'); // spaces and lowercase
  assert.equal(parseKsefNumber('', TODAY).status, 'empty');
  assert.equal(parseKsefNumber('5265877635-2025082-0100001AF629-AF', TODAY).status, 'format');
  assert.equal(parseKsefNumber(`${N}X`, TODAY).status, 'format');

  const typo = parseKsefNumber(TYPO, TODAY);
  assert.equal(typo.status, 'checksum');
  assert.equal(typo.expectedSum, 'DF');
  assert.equal(parseKsefNumber('1111111111-IZ202607-65ED02180000-E6', TODAY).status, 'checksum'); // IZ typo

  assert.equal(parseKsefNumber(IZ, TODAY).kind, 'collective');
  assert.equal(parseKsefNumber(N, TODAY).kind, 'invoice');
  console.log('ok parse');
}

// --- NIP: mod-11 check digit, never starts with 0
{
  for (const nip of ['1111111111', '5265877635', '8631941578', '5260250274']) assert.equal(isValidNip(nip), true, nip);
  for (const nip of ['1234567890', '0000000000', '1111111112', '111111111', 'ABCDEFGHIJ']) assert.equal(isValidNip(nip), false, nip);
  // checksum is right, so only the NIP rejects these
  assert.equal(parseKsefNumber(withSum('1234567890-20261201-0A1B2C3D4E5F'), TODAY).status, 'nip');
  assert.equal(parseKsefNumber(withSum('0000000000-20261201-0A1B2C3D4E5F'), TODAY).status, 'nip');
  console.log('ok nip');
}

// --- dates: must exist, not before KSeF launch (1.01.2022), not in the future
{
  const bad = [
    '1111111111-IZ202613-0A1B2C3D4E5F', // month 13
    '1111111111-IZ202600-0A1B2C3D4E5F', // month 00
    '1111111111-20260230-0A1B2C3D4E5F', // 30 February
    '1111111111-20250229-0A1B2C3D4E5F', // 29 February, common year
    '1111111111-20211231-0A1B2C3D4E5F', // before KSeF existed
    '1111111111-00000101-0A1B2C3D4E5F', // year 0
    '1111111111-20261209-0A1B2C3D4E5F', // tomorrow
    '1111111111-20991231-0A1B2C3D4E5F', // far future
    '1111111111-IZ202701-0A1B2C3D4E5F', // next month's IZ
  ].map(withSum);
  for (const id of bad) assert.equal(parseKsefNumber(id, TODAY).status, 'date', id);
  for (const body of ['1111111111-20220101-0A1B2C3D4E5F', '1111111111-20261208-0A1B2C3D4E5F', '1111111111-IZ202201-0A1B2C3D4E5F', '1111111111-20240229-0A1B2C3D4E5F']) {
    assert.equal(parseKsefNumber(withSum(body), TODAY).status, 'ok', body); // launch day, today, first IZ month, leap day
  }
  // "today" is the date in Warsaw: just after midnight in Poland, a New York user (still the previous day) can paste today's number
  const justAfterMidnight = new Date('2026-12-08T23:30:00Z'); // 9.12 00:30 in Warsaw, 8.12 18:30 in New York
  const fresh = withSum('1111111111-20261209-0A1B2C3D4E5F');
  assert.equal(parseKsefNumber(fresh, justAfterMidnight).status, 'ok');
  assert.equal(parseKsefNumber(withSum('1111111111-20261210-0A1B2C3D4E5F'), justAfterMidnight).status, 'date'); // tomorrow in Warsaw
  console.log('ok dates');
}

// --- findKsefNumbers: numbers inside text, not glued to other letters or digits
{
  assert.deepEqual(findKsefNumbers(`FV 1/12, ${N}; ${B}.`), [N, B]);
  assert.deepEqual(findKsefNumbers(`${N} ${N.toLowerCase()}`), [N]); // repeats and lowercase
  assert.deepEqual(findKsefNumbers(`9${N}`), []);
  assert.deepEqual(findKsefNumbers(`${N}A`), []);
  assert.deepEqual(findKsefNumbers(`x${N}0`), []);
  assert.deepEqual(findKsefNumbers(`(${N})`), [N]);
  console.log('ok find');
}

// --- checkTitle
{
  const st = (exp, title) => checkTitle(exp, title, TODAY).status;
  assert.equal(st(N, `FV 1/12/2026, ${N}`), 'ok');
  assert.equal(st(N.toLowerCase(), `fv ${N.toLowerCase()}`), 'ok');
  assert.equal(st(IZ, `Faktury grudzień ${IZ}`), 'ok');
  for (const id of OFFICIAL) assert.equal(st(id, `FV ${id}`), 'ok', id);
  assert.equal(st('', 'FV'), 'no-expected');
  assert.equal(st('FV 1/12/2026', 'FV'), 'bad-expected');
  assert.equal(st(N, 'FV 1/12/2026'), 'missing');
  assert.equal(st(N, 'FV 1111111111-20261201-0A1B2C'), 'truncated');
  assert.equal(st(N, `${'x'.repeat(120)} ${N}`), 'truncated');
  assert.equal(checkTitle(N, `${'x'.repeat(120)} ${N}`, TODAY).warnings.length, 1);

  // a number glued to other characters is not the number
  assert.notEqual(st(N, `9${N}`), 'ok');
  assert.notEqual(st(N, `${N}A`), 'ok');
  // letters glued before the NIP do not break the number: it is whole, so it is not "truncated"
  for (const t of [`KSEF${N}`, `nr${N}`, `KSeF:${N}`, `FV/${N}`]) assert.equal(st(N, t), 'ok', t);

  // the whole number counts from where it really starts, not from an earlier glued copy
  assert.equal(st(N, `9${N} ${'x'.repeat(100)} ${N}`), 'truncated');
  assert.equal(st(N, `9${N} ${N}`), 'ok');

  // every reason parseKsefNumber gives rejects the expected number, with its own wording
  for (const [id, problem] of [[TYPO, 'checksum'], [withSum('1234567890-20261201-0A1B2C3D4E5F'), 'nip'], [withSum('1111111111-IZ202613-0A1B2C3D4E5F'), 'date']]) {
    const r = checkTitle(id, id, TODAY);
    assert.equal(r.status, 'bad-expected', id);
    assert.ok(r.message.includes(PROBLEM[problem]), id);
  }

  // a different number in the title: says whether it is a typo
  const other = checkTitle(N, `FV ${TYPO}`, TODAY);
  assert.equal(other.status, 'other');
  assert.match(other.message, /literówka/);
  assert.ok(other.message.includes(PROBLEM.checksum));
  assert.match(checkTitle(N, `FV ${B}`, TODAY).message, /innej faktury/);
  // two other numbers: the broken one is named, not just the first
  assert.ok(checkTitle(N, `FV ${B} ${TYPO}`, TODAY).message.includes(TYPO));

  // length counts characters as typed: "ß" stays one character (toUpperCase would make it "SS")
  const sharp = `${'ß'.repeat(100)} ${N}`;
  assert.equal(sharp.length, 136);
  const r = checkTitle(N, sharp, TODAY);
  assert.equal(r.status, 'ok');
  assert.deepEqual(r.warnings, []);
  console.log('ok title');
}

// --- buildTitle
{
  const r = buildTitle('FV', `${N}\n${B}\n${N}\nśmieci`, TODAY);
  assert.deepEqual(r.ids, [N, B]);
  assert.deepEqual(r.invalid, ['śmieci']);
  assert.equal(r.title, `FV ${N} ${B}`);
  assert.deepEqual(r.rejected, []);
  assert.equal(r.fits, true);

  assert.equal(buildTitle('', [N, B, IZ, TYPO].join('\n'), TODAY).fits, false); // 4 numbers + 3 spaces = 143 chars
  assert.equal(buildTitle('', [N, B, IZ].join('\n'), TODAY).title.length, 107);

  // the generator rejects every number parseKsefNumber rejects, for each reason
  for (const [id, problem] of [[TYPO, 'checksum'], [withSum('1234567890-20261201-0A1B2C3D4E5F'), 'nip'], [withSum('1111111111-IZ202613-0A1B2C3D4E5F'), 'date']]) {
    assert.deepEqual(buildTitle('FV', `${N}\n${id}`, TODAY).rejected, [{ id, problem: PROBLEM[problem] }], id);
  }

  const bad = buildTitle('FV', `${N}\n${TYPO}\n${withSum('1111111111-IZ202613-0A1B2C3D4E5F')}`, TODAY);
  assert.deepEqual(bad.rejected.map((x) => x.problem), [PROBLEM.checksum, PROBLEM.date]);
  assert.deepEqual(bad.rejected.map((x) => x.id), [TYPO, withSum('1111111111-IZ202613-0A1B2C3D4E5F')]);

  assert.deepEqual(buildTitle('', `9${N}A`, TODAY).ids, []); // glued number is not extracted

  // a number with a missing or extra character is not silently dropped: it blocks the title like a typo
  const short = N.slice(0, -1); // last checksum character lost while copying
  const cut = buildTitle('FV', `${B}\n${short}`, TODAY);
  assert.deepEqual(cut.ids, [B]);
  assert.deepEqual(cut.invalid, []);
  assert.deepEqual(cut.rejected, [{ id: short, problem: PROBLEM.format }]);
  assert.deepEqual(buildTitle('FV', `${B}\nFaktura ${N.slice(0, 30)} grudzień`, TODAY).rejected.map((x) => x.problem), [PROBLEM.format]);
  assert.deepEqual(buildTitle('FV', `${B}\n${N}0`, TODAY).rejected.map((x) => x.id), [`${N}0`]); // one character too many
  // a broken number next to a good one on the same line is caught too
  const sameLine = buildTitle('FV', `${B}, ${short}`, TODAY);
  assert.deepEqual(sameLine.ids, [B]);
  assert.deepEqual(sameLine.rejected, [{ id: short, problem: PROBLEM.format }]);
  // ordinary text lines stay "skipped", they do not block the title
  assert.deepEqual(buildTitle('FV', `${B}\nFaktury za grudzień 2026, NIP 1111111111`, TODAY).rejected, []);
  assert.deepEqual(buildTitle('  ', '', TODAY), { title: '', ids: [], invalid: [], rejected: [], fits: true });
  for (const id of OFFICIAL) assert.deepEqual(buildTitle('FV', id, TODAY), { title: `FV ${id}`, ids: [id], invalid: [], rejected: [], fits: true }, id);
  console.log('ok build');
}

// --- vatShortfall: integer grosze, no float drift
{
  // 10 000 zł gross at 23%: VAT 1869.92, net 8130.08
  assert.equal(vatShortfall('10000', '0', 23).vat, 186992);
  assert.equal(vatShortfall('10000', '0', 23).net, 813008);
  const s = vatShortfall('10 000,00', '9000', 23);
  assert.equal(s.status, 'short');
  assert.equal(s.vat, 18699);
  assert.equal(s.net + s.vat, s.missing);
  assert.equal(s.missing, 100000);

  // missing VAT = invoice VAT - VAT in the payment, so the three amounts always add up
  assert.equal(vatShortfall('100', '99.92', 23).vat, 2); // 18.70 - 18.68, not round(0.08 * 23 / 123) = 0.01
  assert.equal(vatShortfall('0.03', '0.02', 23).vat, 1);
  for (let g = 1; g <= 3000; g += 7) {
    for (let p = 0; p <= g + 50; p += 13) {
      for (const rate of [0, 5, 8, 23]) {
        const v = vatShortfall((g / 100).toFixed(2), (p / 100).toFixed(2), rate);
        const paidVat = Math.round(p * rate / (100 + rate));
        assert.equal(paidVat + v.vat, v.invoiceVat, `${g} ${p} ${rate}`);
        assert.equal(v.net + v.vat, v.missing, `${g} ${p} ${rate}`);
      }
    }
  }

  assert.equal(vatShortfall('100', '100', 23).status, 'paid');
  const over = vatShortfall('100', '110', 23);
  assert.deepEqual([over.status, over.missing, over.vat, over.net], ['over', -1000, -187, -813]);
  const zero = vatShortfall('100', '60', 0);
  assert.deepEqual([zero.status, zero.vat, zero.net, zero.invoiceVat], ['short', 0, 4000, 0]);
  assert.equal(vatShortfall('123', '100', 8).vat, 170); // 23 zł at 8%: 1.70 zł VAT

  for (const [g, p] of [['abc', '1'], ['100', '1.234'], ['-100', '0'], ['100', '-5'], ['0', '0'], ['1.000,50', '0'], ['100', '']]) {
    assert.equal(vatShortfall(g, p, 23).status, 'invalid', `${g} / ${p}`);
  }
  assert.equal(vatShortfall('.5', '0', 23).status, 'invalid');
  assert.equal(vatShortfall('100', '0', -1).status, 'invalid');
  console.log('ok vat');
}

// --- ksefStart
{
  assert.deepEqual(ksefStart('small', TODAY), { date: '2027-01-01', days: 24, started: false });
  assert.equal(ksefStart('rest', TODAY).started, true);
  assert.equal(ksefStart('big', TODAY).started, true);
  assert.deepEqual(ksefStart('till', new Date('2027-01-01T12:00:00Z')), { date: '2027-01-01', days: 0, started: true }); // the day itself
  assert.deepEqual(ksefStart('till', new Date('2026-12-31T12:00:00Z')), { date: '2027-01-01', days: 1, started: false });
  assert.equal(ksefStart('nope', TODAY), null);
  assert.equal(ksefStart('till', new Date('2026-12-31T23:30:00Z')).started, true); // already 1.01 in Warsaw
  console.log('ok start');
}
