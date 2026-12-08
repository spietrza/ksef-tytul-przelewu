// Pure logic for all pages: KSeF number validation, transfer titles, VAT shortfall, KSeF start dates.
// No DOM and no network, so it runs the same in the browser and in Node (check.test.mjs).

export const TITLE_LIMIT = 140;
// NIP-RRRRMMDD (invoice) or NIP-IZRRRRMM (collective identifier), 12 technical hex chars, 2-char checksum.
const ID_BODY = String.raw`(\d{10})-(\d{8}|IZ\d{6})-([0-9A-F]{12})-([0-9A-F]{2})`;
// Not glued to digits before ("9" + number is a different NIP) or to letters/digits after (a longer checksum).
// Letters before are fine: "KSEF1111111111-…" or "nr1111111111-…" still holds the whole number.
const ID_IN_TEXT = new RegExp(`(?<![0-9])${ID_BODY}(?![0-9A-Z])`, 'g');
const ID_WHOLE = new RegExp(`^${ID_BODY}$`);
// Starts like a number (NIP-date-) but is not a whole one: a character was lost or added while copying.
const BROKEN_ID = /\d{10}-(?:\d{8}|IZ\d{6})-[0-9A-Z-]*/g;
const KSEF_LAUNCH = '2022-01-01'; // KSeF went live on 1.01.2022, so no number is older
const MS_PER_DAY = 86400000;

/** Why a number cannot be real, as a phrase after "Ten numer …" (one wording for every page). */
export const PROBLEM = {
  nip: 'ma błędny NIP (pierwsze 10 cyfr)',
  date: 'ma datę albo miesiąc, których nie ma w kalendarzu albo które są z przyszłości',
  checksum: 'ma błędną sumę kontrolną (ostatnie dwa znaki)',
  format: 'ma brakujące albo zbędne znaki (numer KSeF ma 35)',
};

/** Uppercases a–z only, so the text keeps its length (toUpperCase turns "ß" into "SS"). */
const upper = (s) => String(s || '').replace(/[a-z]+/g, (m) => m.toUpperCase());

// KSeF dates numbers in Polish time, so "today" is the date in Warsaw, not on the user's clock.
// en-CA formats as YYYY-MM-DD, the same shape as the ISO dates used below.
const isoWarsaw = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Warsaw' }).format(d);

/** Every KSeF number or collective identifier in free text, in order, without repeats. */
export function findKsefNumbers(text) {
  return [...new Set(upper(text).match(ID_IN_TEXT) || [])];
}

/**
 * Checks that a transfer title holds the invoice's KSeF number, whole and within the bank's limit.
 * @param {string} expected KSeF number or collective identifier (identyfikator zbiorczy) from the invoice
 * @param {string} title bank transfer title
 * @param {Date} [today] injected in tests; pages use the default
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
  const found = [...t.matchAll(ID_IN_TEXT)];
  // Position of the whole-number match, not of indexOf: "9" + number also contains the text, earlier.
  const hit = found.find((m) => m[0] === exp);
  if (hit) {
    return hit.index + exp.length > TITLE_LIMIT
      ? { status: 'truncated', message: `Numer jest w tytule, ale kończy się za znakiem ${TITLE_LIMIT}. Przenieś go na początek tytułu.`, warnings }
      : { status: 'ok', message: 'Numer KSeF jest w tytule i zgadza się z fakturą.', warnings };
  }
  if (found.length) {
    const others = found.map((m) => ({ id: m[0], problem: PROBLEM[parseKsefNumber(m[0], today).status] }));
    const other = others.find((o) => o.problem) ?? others[0]; // name a broken number first: that is the likely typo
    const hint = other.problem ? ` Ten numer ${other.problem}, więc to prawie na pewno literówka.` : ' To numer z innej faktury albo literówka.';
    return { status: 'other', message: `W tytule jest inny numer (${other.id}).${hint}`, warnings };
  }
  if (t.includes(exp.slice(0, 20))) {
    return { status: 'truncated', message: 'W tytule jest tylko początek numeru. Numer jest ucięty albo ma literówkę.', warnings };
  }
  return { status: 'missing', message: 'W tytule nie ma numeru KSeF. Dopisz go przed wysłaniem przelewu.', warnings };
}

/** "10 000,50" or "10000.5" → 1000050 grosze; NaN for anything else (negative, 3 decimals, thousands dots). */
const toGrosze = (s) => {
  const t = String(s ?? '').replace(/\s/g, '').replace(',', '.');
  if (!/^\d+(\.\d{0,2})?$/.test(t)) return NaN;
  return Math.round(Number(t) * 100);
};

/**
 * Splits an underpayment into net and VAT, in grosze (integer math, no float drift).
 * Missing VAT = VAT of the invoice minus VAT contained in the payment, so paid VAT + missing VAT
 * always equals the invoice VAT (rounding the shortfall on its own can be 1 grosz off).
 * shortcut: one VAT rate per invoice; mixed-rate invoices need a per-rate split.
 * @param {string} gross invoice amount with VAT, as typed (comma or dot, spaces allowed)
 * @param {string} paid amount received, as typed
 * @param {number|string} rate VAT rate in percent, e.g. 23
 * @returns {{status: 'invalid'|'paid'|'over'|'short', missing: number, net: number, vat: number, invoiceVat: number}}
 *   amounts in grosze; for 'over' (paid too much) missing, net and vat are negative
 */
export function vatShortfall(gross, paid, rate) {
  const g = toGrosze(gross);
  const p = toGrosze(paid);
  const r = Number(rate);
  if (!(g > 0) || Number.isNaN(p) || !(r >= 0)) return { status: 'invalid', missing: 0, net: 0, vat: 0, invoiceVat: 0 };
  const vatIn = (grosze) => Math.round(grosze * r / (100 + r));
  const invoiceVat = vatIn(g);
  const missing = g - p;
  if (missing === 0) return { status: 'paid', missing, net: 0, vat: 0, invoiceVat };
  const vat = invoiceVat - vatIn(p);
  return { status: missing > 0 ? 'short' : 'over', missing, net: missing - vat, vat, invoiceVat };
}

/**
 * Builds a transfer title from free text with KSeF numbers (one per line or mixed with other text).
 * `rejected` lists numbers that cannot be real, with the reason; the title is not safe to use while it is non-empty.
 * A fragment that starts like a number but is not a whole one is rejected too, even next to a good number.
 * @param {string} prefix text before the numbers, e.g. "FV"
 * @param {string} numbersText pasted numbers, any layout
 * @param {Date} [today] injected in tests; pages use the default
 * @returns {{title: string, ids: string[], invalid: string[], rejected: {id: string, problem: string}[], fits: boolean}}
 *   invalid: lines with no number at all (shown as skipped, they do not block the title)
 */
export function buildTitle(prefix, numbersText, today = new Date()) {
  const text = String(numbersText || '');
  const ids = findKsefNumbers(text);
  const broken = [...new Set(upper(text).replace(ID_IN_TEXT, ' ').match(BROKEN_ID) || [])];
  const invalid = text.split('\n')
    .filter((l) => l.trim() && !findKsefNumbers(l).length && !upper(l).match(BROKEN_ID))
    .map((l) => l.trim());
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
    for (let bit = 0; bit < 8; bit++) {
      c = c & 0x80 ? ((c << 1) ^ 0x07) & 0xff : (c << 1) & 0xff;
    }
  }
  return c.toString(16).toUpperCase().padStart(2, '0');
}

/** NIP check digit: weights 6,5,7,2,3,4,5,6,7, sum mod 11 equals the last digit. Real NIPs never start with 0. */
export function isValidNip(nip) {
  if (!/^[1-9]\d{9}$/.test(nip)) return false;
  const r = [6, 5, 7, 2, 3, 4, 5, 6, 7].reduce((a, w, i) => a + w * Number(nip[i]), 0) % 11;
  return r === Number(nip[9]);
}

/**
 * Splits and validates a KSeF number or collective identifier (IZ). Both use the same CRC-8;
 * verified against the IZ examples in CIRFMF/ksef-docs open-api.json (…-E7, …-CD).
 * The date must exist and fall between the KSeF launch and today (an IZ month: up to this month).
 * @param {string} input number as pasted (spaces and lowercase allowed)
 * @param {Date} [today] injected in tests; pages use the default
 * @returns {{status: 'empty'|'format'|'nip'|'date'|'checksum'|'ok', kind?: 'invoice'|'collective', nip?: string, date?: string, tech?: string, sum?: string, expectedSum?: string}}
 *   date as in the number: RRRRMMDD, or IZRRRRMM for a collective identifier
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
  const iso = `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6)}`;
  const parsed = new Date(`${iso}T00:00:00Z`);
  const exists = !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(iso); // rejects 30.02, month 13
  const todayIso = isoWarsaw(today);
  const latest = kind === 'collective' ? `${todayIso.slice(0, 7)}-01` : todayIso;
  if (!exists || iso < KSEF_LAUNCH || iso > latest) return { status: 'date', ...parts };
  const expectedSum = ksefChecksum(n.slice(0, 32));
  return { status: expectedSum === sum ? 'ok' : 'checksum', ...parts, expectedSum };
}

const START = {
  big: '2026-02-01',    // sales above 200 mln zł gross in 2024
  rest: '2026-04-01',   // everyone else, apart from the two groups below
  small: '2027-01-01',  // monthly invoiced sales up to 10 000 zł gross
  till: '2027-01-01',   // invoices issued from a cash register (incl. receipts with buyer NIP up to 450 zł or 100 EUR)
};

/**
 * When a business must start issuing invoices in KSeF (source: podatki.gov.pl, 16.11.2026).
 * @param {'big'|'rest'|'small'|'till'} group
 * @param {Date} [today] injected in tests; pages use the default
 * @returns {{date: string, days: number, started: boolean} | null} date as YYYY-MM-DD, days left counted in Warsaw time; null for an unknown group
 */
export function ksefStart(group, today = new Date()) {
  const date = START[group];
  if (!date) return null;
  const days = Math.round((Date.parse(date) - Date.parse(isoWarsaw(today))) / MS_PER_DAY);
  return { date, days, started: days <= 0 };
}
