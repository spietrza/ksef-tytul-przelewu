# Numer KSeF w tytule przelewu

Darmowe narzędzia KSeF do przelewów (obowiązek numeru KSeF w tytule od 1 stycznia 2027):

- `index.html`: czy tytuł przelewu zawiera poprawny numer KSeF albo identyfikator zbiorczy,
- `tytul-kilka-faktur.html`: tytuł przelewu za kilka faktur, z limitem 140 znaków,
- `roznica-vat.html`: niedopłata faktury rozbita na netto i VAT,
- `numer-ksef.html`: walidator numeru KSeF i identyfikatora zbiorczego (NIP, data, suma kontrolna),
- `od-kiedy-ksef.html`: od kiedy firma musi wystawiać faktury w KSeF.

Wszystko działa w przeglądarce, nic nie jest wysyłane. Logika w `check.js`, test: `node check.test.mjs`.

Narzędzie sprawdza format, NIP, datę i sumę kontrolną numeru KSeF. To pomoc edukacyjna, nie porada podatkowa.

Adres: https://ksef.sebastianpietrzak.com (Cloudflare Workers, wdrożenie: `npx wrangler deploy`). Stary adres GitHub Pages przekierowuje na nowy.
