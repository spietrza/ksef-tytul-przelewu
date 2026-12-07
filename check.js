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
  const found = t.match(ID_PATTERN) || [];
  if (found.includes(exp)) {
    const cut = t.indexOf(exp) + exp.length > TITLE_LIMIT;
    return cut
      ? { status: 'truncated', message: `Numer jest w tytule, ale kończy się za znakiem ${TITLE_LIMIT}. Przenieś go na początek tytułu.`, warnings }
      : { status: 'ok', message: 'Numer KSeF jest w tytule i zgadza się z fakturą.', warnings };
  }
  if (found.length) {
    return { status: 'other', message: `W tytule jest inny numer (${found[0]}). To numer z innej faktury albo literówka.`, warnings };
  }
  if (t.includes(exp.slice(0, 20))) {
    return { status: 'truncated', message: 'W tytule jest tylko początek numeru. Numer jest ucięty albo ma literówkę.', warnings };
  }
  return { status: 'missing', message: 'W tytule nie ma numeru KSeF. Dopisz go przed wysłaniem przelewu.', warnings };
}
