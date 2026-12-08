// Checks a bank transfer title against the KSeF number of the invoice being paid.
// Runs only in the browser: nothing is sent anywhere.

export const TITLE_LIMIT = 140;
// NIP-RRRRMMDD (invoice) or NIP-IZRRRRMM (collective identifier), 12 technical hex chars, 2-char checksum.
const ID_BODY = String.raw`(\d{10})-(\d{8}|IZ\d{6})-([0-9A-F]{12})-([0-9A-F]{2})`;
// Not glued to digits before ("9" + number is a different NIP) or to letters/digits after (a longer checksum).
// Letters before are fine: "KSEF1111111111-…" or "nr1111111111-…" still holds the whole number.
const ID_IN_TEXT = new RegExp(`(?<![0-9])${ID_BODY}(?![0-9A-Z])`, 'g');
const ID_WHOLE = new RegExp(`^${ID_BODY}$`);
const BROKEN_ID = /\d{10}-(?:\d{8}|IZ\d{6})-[0-9A-Z-]*/;
const KSEF_LAUNCH = '20220101'; // KSeF went live on 1.01.2022, so no number is older

/** Why a well-formed number cannot be real, as a phrase after "Ten numer …" (one wording for every page). */
export const PROBLEM = {
  nip: 'ma błędny NIP (pierwsze 10 cyfr)',
  date: 'ma datę albo miesiąc, których nie ma w kalendarzu albo które są z przyszłości',
  checksum: 'ma błędną sumę kontrolną (ostatnie dwa znaki)',
  format: 'ma brakujące albo zbędne znaki (numer KSeF ma 35)',
};

/** Uppercases a–z only, so the text keeps its length (toUpperCase turns "ß" into "SS"). */
const upper = (s) => String(s || '').replace(/[a-z]+/g, (m) => m.toUpperCase());

/** Every KSeF number or collective identifier in free text, in order, without repeats. */
export function findKsefNumbers(text) {
  return [...new Set(upper(text).match(ID_IN_TEXT) || [])];
}

/**
 * @param {string} expected KSeF number or collective identifier (identyfikator zbiorczy) from the invoice
 * @param {string} title bank transfer title
 * @returns {{status: 'ok'|'no-expected'|'bad-expected'|'truncated'|'other'|'missing', message: string, warnings: string[]}}
 */
export function checkTitle(expected, title, today = new Date()) {
  const exp = upper(expected).trim();
  const t = upper(title);
  const warnings = [];
  if (t.length > TITLE_LIMIT) {
    warnings.push(`Tytuł ma ${t.length} znaków. Bank zwykle przyjmuje ${TITLE_LIMIT}, więc koniec może zostać ucięty.`);
  }
  if (!exp) {
    return { status: 'no-expected', message: 'Wpisz numer KSeF z faktury.', warnings };
  }
  const own = parseKsefNumber(exp, today);
  if (own.status === 'format') {
    return { status: 'bad-expected', message: 'To nie wygląda na numer KSeF ani identyfikator zbiorczy (35 znaków, np. 5265877635-20250826-0100001AF629-AF). Skopiuj go jeszcze raz z faktury.', warnings };
  }
  if (own.status !== 'ok') {
    return { status: 'bad-expected', message: `Ten numer KSeF ${PROBLEM[own.status]}, więc jest w nim literówka. Skopiuj go jeszcze raz z faktury.`, warnings };
  }
  const found = t.match(ID_IN_TEXT) || [];
  if (found.includes(exp)) {
    const cut = t.indexOf(exp) + exp.length > TITLE_LIMIT;
    return cut
      ? { status: 'truncated', message: `Numer jest w tytule, ale kończy się za znakiem ${TITLE_LIMIT}. Przenieś go na początek tytułu.`, warnings }
      : { status: 'ok', message: 'Numer KSeF jest w tytule i zgadza się z fakturą.', warnings };
  }
  if (found.length) {
    const other = found.find((id) => parseKsefNumber(id, today).status !== 'ok') ?? found[0];
    const why = PROBLEM[parseKsefNumber(other, today).status];
    const hint = why ? ` Ten numer ${why}, więc to prawie na pewno literówka.` : ' To numer z innej faktury albo literówka.';
    return { status: 'other', message: `W tytule jest inny numer (${other}).${hint}`, warnings };
  }
  if (t.includes(exp.slice(0, 20))) {
    return { status: 'truncated', message: 'W tytule jest tylko początek numeru. Numer jest ucięty albo ma literówkę.', warnings };
  }
  return { status: 'missing', message: 'W tytule nie ma numeru KSeF. Dopisz go przed wysłaniem przelewu.', warnings };
}

const toGrosze = (s) => {
  const t = String(s ?? '').replace(/[\s ]/g, '').replace(',', '.');
  if (!/^\d+(\.\d{0,2})?$/.test(t)) return NaN;
  return Math.round(Number(t) * 100);
};

/**
 * Splits an underpayment into net and VAT, in grosze (integer math, no float drift).
 * Missing VAT = VAT of the invoice minus VAT contained in the payment, so paid VAT + missing VAT
 * always equals the invoice VAT (rounding the shortfall on its own can be 1 grosz off).
 * shortcut: one VAT rate per invoice; mixed-rate invoices need a per-rate split.
 * @returns {{status: 'invalid'|'paid'|'over'|'short', missing: number, net: number, vat: number, invoiceVat: number}}
 */
export function vatShortfall(gross, paid, rate) {
  const g = toGrosze(gross), p = toGrosze(paid), r = Number(rate);
  const invoiceVat = Math.round(g * r / (100 + r));
  if (!(g > 0) || Number.isNaN(p) || !(r >= 0)) return { status: 'invalid', missing: 0, net: 0, vat: 0, invoiceVat: 0 };
  const missing = g - p;
  if (missing === 0) return { status: 'paid', missing, net: 0, vat: 0, invoiceVat };
  const vat = invoiceVat - Math.round(p * r / (100 + r));
  return { status: missing > 0 ? 'short' : 'over', missing, net: missing - vat, vat, invoiceVat };
}

/**
 * Builds a transfer title from free text with KSeF numbers (one per line or mixed with other text).
 * `rejected` lists numbers that cannot be real, with the reason; the title is not safe to use while it is non-empty.
 * A line that starts like a number (NIP-date) but holds no whole number is a broken number, not other text.
 * @returns {{title: string, ids: string[], invalid: string[], rejected: {id: string, problem: string}[], fits: boolean}}
 */
export function buildTitle(prefix, numbersText, today = new Date()) {
  const lines = String(numbersText || '').split('\n');
  const ids = findKsefNumbers(lines.join('\n'));
  const leftover = lines.filter((l) => l.trim() && !findKsefNumbers(l).length);
  const broken = leftover.map((l) => upper(l).match(BROKEN_ID)?.[0]).filter(Boolean);
  const invalid = leftover.filter((l) => !BROKEN_ID.test(upper(l))).map((l) => l.trim());
  const rejected = [
    ...ids.map((id) => ({ id, problem: PROBLEM[parseKsefNumber(id, today).status] })).filter((r) => r.problem),
    ...broken.map((id) => ({ id, problem: PROBLEM.format })),
  ];
  const title = [String(prefix || '').trim(), ...ids].filter(Boolean).join(' ');
  return { title, ids, invalid, rejected, fits: title.length <= TITLE_LIMIT };
}

/** CRC-8 (poly 0x07, init 0x00) over the first 32 characters, as specified in CIRFMF/ksef-docs faktury/numer-ksef.md. */
export function ksefChecksum(data) {
  let c = 0;
  for (const ch of data) {
    c ^= ch.charCodeAt(0);
    for (let i = 0; i < 8; i++) c = c & 0x80 ? ((c << 1) ^ 0x07) & 0xff : (c << 1) & 0xff;
  }
  return c.toString(16).toUpperCase().padStart(2, '0');
}

/** NIP check digit: weights 6,5,7,2,3,4,5,6,7, sum mod 11 equals the last digit. Real NIPs never start with 0. */
export function isValidNip(nip) {
  if (!/^[1-9]\d{9}$/.test(nip)) return false;
  const r = [6, 5, 7, 2, 3, 4, 5, 6, 7].reduce((a, w, i) => a + w * Number(nip[i]), 0) % 11;
  return r === Number(nip[9]);
}

// KSeF dates numbers in Polish time, so "today" is the date in Warsaw, not on the user's clock.
const ymdWarsaw = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Warsaw' }).format(d).replaceAll('-', '');

/**
 * Splits and validates a KSeF number or collective identifier (IZ). Both use the same CRC-8;
 * verified against the IZ examples in CIRFMF/ksef-docs open-api.json (…-E7, …-CD).
 * The date must exist and fall between the KSeF launch and today (an IZ month: up to this month).
 * @returns {{status: 'empty'|'format'|'nip'|'date'|'checksum'|'ok', kind?: 'invoice'|'collective', nip?: string, date?: string, tech?: string, sum?: string, expectedSum?: string}}
 */
export function parseKsefNumber(input, today = new Date()) {
  const n = upper(input).trim();
  if (!n) return { status: 'empty' };
  const m = n.match(ID_WHOLE);
  if (!m) return { status: 'format' };
  const [, nip, date, tech, sum] = m;
  const kind = date.startsWith('IZ') ? 'collective' : 'invoice';
  const parts = { kind, nip, date, tech, sum };
  if (!isValidNip(nip)) return { status: 'nip', ...parts };
  const ymd = kind === 'collective' ? `${date.slice(2)}01` : date;
  const d = new Date(`${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6)}T00:00:00Z`);
  const latest = kind === 'collective' ? `${ymdWarsaw(today).slice(0, 6)}01` : ymdWarsaw(today);
  const real = !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10).replaceAll('-', '') === ymd;
  if (!real || ymd < KSEF_LAUNCH || ymd > latest) return { status: 'date', ...parts };
  const expectedSum = ksefChecksum(n.slice(0, 32));
  return { status: expectedSum === sum ? 'ok' : 'checksum', ...parts, expectedSum };
}

const START = {
  big: '2026-02-01',    // sales above 200 mln zł gross in 2024
  rest: '2026-04-01',   // everyone else, apart from the two groups below
  small: '2027-01-01',  // monthly invoiced sales up to 10 000 zł gross
  till: '2027-01-01',   // invoices issued from a cash register (incl. receipts with buyer NIP up to 450 zł or 100 EUR)
};

/** When a business must start issuing invoices in KSeF (source: podatki.gov.pl, 16.11.2026). */
export function ksefStart(group, today = new Date()) {
  const date = START[group];
  if (!date) return null;
  const w = ymdWarsaw(today); // the deadline is a Polish date, so count days in Warsaw time like parseKsefNumber
  const days = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${w.slice(0, 4)}-${w.slice(4, 6)}-${w.slice(6)}T00:00:00Z`)) / 86400000);
  return { date, days, started: days <= 0 };
}
