// Checks a bank transfer title against the KSeF number of the invoice being paid.
// Runs only in the browser: nothing is sent anywhere.

export const TITLE_LIMIT = 140;
const ID_PATTERN = /\d{10}-(?:\d{8}|IZ\d{6})-[0-9A-F]{12}-[0-9A-F]{2}/g;

/**
 * @param {string} expected KSeF number or collective identifier (identyfikator zbiorczy) from the invoice
 * @param {string} title bank transfer title
 * @returns {{status: 'ok'|'no-expected'|'bad-expected'|'truncated'|'other'|'missing', message: string, warnings: string[]}}
 */
export function checkTitle(expected, title) {
  const exp = (expected || '').trim().toUpperCase();
  const t = (title || '').toUpperCase();
  const warnings = [];
  if (t.length > TITLE_LIMIT) {
    warnings.push(`Tytuł ma ${t.length} znaków. Bank zwykle przyjmuje ${TITLE_LIMIT}, więc koniec może zostać ucięty.`);
  }
  if (!exp) {
    return { status: 'no-expected', message: 'Wpisz numer KSeF z faktury.', warnings };
  }
  if (!new RegExp(`^${ID_PATTERN.source}$`).test(exp)) {
    return { status: 'bad-expected', message: 'To nie wygląda na numer KSeF ani identyfikator zbiorczy (35 znaków, np. 1234567890-20261218-0A1B2C3D4E5F-7C). Skopiuj go jeszcze raz z faktury.', warnings };
  }
  const expFlaw = flaw(exp);
  if (expFlaw) {
    const why = expFlaw === 'checksum' ? 'ma błędną sumę kontrolną (ostatnie dwa znaki)' : 'ma datę albo miesiąc, których nie ma w kalendarzu';
    return { status: 'bad-expected', message: `Ten numer KSeF ${why}, więc jest w nim literówka. Skopiuj go jeszcze raz z faktury.`, warnings };
  }
  const found = t.match(ID_PATTERN) || [];
  if (found.includes(exp)) {
    const cut = t.indexOf(exp) + exp.length > TITLE_LIMIT;
    return cut
      ? { status: 'truncated', message: `Numer jest w tytule, ale kończy się za znakiem ${TITLE_LIMIT}. Przenieś go na początek tytułu.`, warnings }
      : { status: 'ok', message: 'Numer KSeF jest w tytule i zgadza się z fakturą.', warnings };
  }
  if (found.length) {
    const typo = {
      checksum: ' Jego suma kontrolna się nie zgadza, więc to prawie na pewno literówka.',
      date: ' Ma datę albo miesiąc, których nie ma w kalendarzu, więc to prawie na pewno literówka.',
    }[flaw(found[0])] ?? ' To numer z innej faktury albo literówka.';
    return { status: 'other', message: `W tytule jest inny numer (${found[0]}).${typo}`, warnings };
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
 * shortcut: one VAT rate per invoice; mixed-rate invoices need a per-rate split.
 * @returns {{status: 'invalid'|'paid'|'over'|'short', missing: number, net: number, vat: number, invoiceVat: number}}
 */
export function vatShortfall(gross, paid, rate) {
  const g = toGrosze(gross), p = toGrosze(paid), r = Number(rate);
  const invoiceVat = Math.round(g * r / (100 + r));
  if (!(g > 0) || Number.isNaN(p) || !(r >= 0)) return { status: 'invalid', missing: 0, net: 0, vat: 0, invoiceVat: 0 };
  const missing = g - p;
  if (missing === 0) return { status: 'paid', missing, net: 0, vat: 0, invoiceVat };
  const vat = Math.round(Math.abs(missing) * r / (100 + r)) * Math.sign(missing);
  return { status: missing > 0 ? 'short' : 'over', missing, net: missing - vat, vat, invoiceVat };
}

/**
 * Builds a transfer title from free text with KSeF numbers (one per line or mixed with other text).
 * @returns {{title: string, ids: string[], invalid: string[], typos: string[], badDates: string[], fits: boolean}}
 */
export function buildTitle(prefix, numbersText) {
  const ids = [];
  const invalid = [];
  for (const line of String(numbersText || '').toUpperCase().split(/\n/)) {
    const found = line.match(ID_PATTERN) || [];
    if (!found.length && line.trim()) invalid.push(line.trim());
    for (const id of found) if (!ids.includes(id)) ids.push(id);
  }
  const title = [String(prefix || '').trim(), ...ids].filter(Boolean).join(' ');
  const typos = ids.filter((id) => flaw(id) === 'checksum');
  const badDates = ids.filter((id) => flaw(id) === 'date');
  return { title, ids, invalid, typos, badDates, fits: title.length <= TITLE_LIMIT };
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

/**
 * Splits and validates a KSeF number or collective identifier (IZ). Both use the same CRC-8;
 * verified against the IZ examples in CIRFMF/ksef-docs open-api.json (…-E7, …-CD).
 * @returns {{status: 'empty'|'format'|'date'|'checksum'|'ok', kind?: 'invoice'|'collective', nip?: string, date?: string, tech?: string, sum?: string, expectedSum?: string}}
 */
export function parseKsefNumber(input) {
  const n = String(input || '').trim().toUpperCase();
  if (!n) return { status: 'empty' };
  const m = n.match(/^(\d{10})-(\d{8}|IZ\d{6})-([0-9A-F]{12})-([0-9A-F]{2})$/);
  if (!m) return { status: 'format' };
  const [, nip, date, tech, sum] = m;
  const kind = date.startsWith('IZ') ? 'collective' : 'invoice';
  const ymd = kind === 'collective' ? `${date.slice(2)}01` : date;
  const d = new Date(`${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6)}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10).replaceAll('-', '') !== ymd) return { status: 'date', kind, nip, date, tech, sum };
  const expectedSum = ksefChecksum(n.slice(0, 32));
  return { status: expectedSum === sum ? 'ok' : 'checksum', kind, nip, date, tech, sum, expectedSum };
}

/** Why a well-formed number cannot be real: 'checksum' or 'date' (a day or month that does not exist), else null. */
const flaw = (id) => ({ checksum: 'checksum', date: 'date' })[parseKsefNumber(id).status] ?? null;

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
  const days = Math.ceil((Date.parse(`${date}T00:00:00Z`) - Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())) / 86400000);
  return { date, days, started: days <= 0 };
}
