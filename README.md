# Kiedy do kina?

Repertuary kin z całej Polski w jednym miejscu. Katalog obejmuje 207 kin w 92 miastach.

<img src="docs/screenshot-dark.png" alt="Trójkino – tryb ciemny" width="375">

<details>
<summary>Tryb jasny</summary>

<img src="docs/screenshot-light.png" alt="Trójkino – tryb jasny" width="375">

</details>

## Co potrafi

- **Repertuar** — na górze kafelki wyboru kina (wszystkie lub wybrane kino), pod nimi dni w jednym
  przewijanym rzędzie i filmy z godzinami; seanse zapisane w Biletach są wyróżnione kolorem, a pozostałe
  kafelki w układzie plakatów mają neutralne wypełnienie i biletową perforację. Logotypy kin
  można włączyć w Ustawieniach; logotyp Heliosa dopasowuje się do jasnego lub ciemnego motywu i jest widoczny
  także przy grupach seansów.
  Godziny pokazują format i wersję językową, a karta filmu dodatkowo salę. Wyszukiwarka po tytule,
  reżyserze i obsadzie, sortowanie oraz układ listy albo plakatów.
  Przy przewijaniu seansów pod nagłówkiem zostaje pasek z plakatem, tytułem i ocenami filmu.
  Gdy kin jest więcej, niż mieści ekran, kropki przy liście pokazują, że można ją przewinąć i gdzie się jest.
- **Filtry** — panel z dolnego menu: pora dnia, wersja językowa, format (2D/3D/IMAX/Dream/Atmos),
  minimalna ocena, rodzaj, ulubione, gatunek.
- **Premiery** — lista albo kalendarz miesięczny z logotypami kin przy ich nazwach i liczbą osób, które chcą zobaczyć film.
- **Karta filmu** — szczegóły seansów pokazują format, wersję
  językową i nazwę sali, gdy jest dostępna (Helios udostępnia typ sali bez numeru), a lista seansów
  i wybór godziny do kalendarza respektują wybrane kino;
  opis, zwiastun, daty premier udostępnione przez kino, liczba dni i tygodni wyświetlania oraz pełna data ostatnich seansów.
- **Dodaj do kalendarza** — wybór dnia, godziny i kina, zapis seansu w Biletach oraz plik `.ics` z tytułem,
  adresem kina i czasem trwania, który można otworzyć w Kalendarzu na iPhonie.
- **Dodaj do Biletów** — zapisuje wybrany seans w aplikacji bez tworzenia wydarzenia w kalendarzu.
- **Bilety** — widok listy, kalendarza lub miesięcy; można oznaczać seanse jako obejrzane. Kalendarz pokazuje
  okładki i bilet wybranego dnia nad siatką miesiąca. Bilet zawiera też format i wersję językową seansu oraz
  salę, jeśli kino udostępnia jej nazwę. Okładki zapisanych filmów są zachowywane na urządzeniu,
  także gdy film zniknie z repertuaru. W Ustawieniach można wyeksportować bilety do pliku JSON i zaimportować
  je na innym urządzeniu; import pozwala dopisać bilety lub zastąpić nimi lokalne dane i nie wymaga serwera.
  Opcjonalne statystyki pokazują liczbę obejrzanych seansów oraz najczęstszy dzień tygodnia, godzinę i kino.
- **Ustawienia** — odświeżanie repertuaru oraz data, liczby tytułów i seansów i źródła danych; sześć motywów:
  jasny, ciemny, AMOLED, zgodny z systemem, wysoki kontrast i sepia. Motywy wybiera się na kafelkach z ikonami.
  Dostępne są też kolor przycisków, szklane menu, duże kafelki polecanych filmów, wybór rodzaju i widocznych źródeł ocen oraz logotypów. Kategorie
  ustawień można zwijać, a ich stan jest zapamiętywany. Wyłączony rodzaj etykiety (np. Kino Kobiet) ukrywa
  swoje seanse w repertuarze.
- Wygląd dopasowany do iPhone'a, ulubione i ustawienia zapamiętywane na urządzeniu.

## Uruchomienie

Wymagany tylko **Node 20+**. Strona nie ma zależności ani kroku budowania.

```bash
npm start        # uruchom w katalogu projektu; http://localhost:4173
# inny port: PORT=8080 npm start
```

Repozytorium zawiera sam kod. Przy pierwszym otwarciu strony serwer sam pobiera repertuar
(od pół minuty do kilku minut) i zapisuje go w `public/data/` oraz `data/`.

## Na serwerze i na iPhonie

Uruchom `npm start` jako stałą usługę (systemd, pm2, Docker) za serwerem z HTTPS (np. nginx, Caddy).
Katalogi `public/data/` i `data/` muszą być zapisywalne i trwałe. Samo podanie `public/` jako plików
statycznych nie wystarczy: odświeżanie i pliki kalendarza obsługuje `scripts/serve.mjs`.

Skrót na iPhonie: otwórz adres strony w Safari, stuknij Udostępnij, potem „Do ekranu początkowego”.

## Odświeżanie danych

Strona prosi serwer o świeży repertuar przy każdym otwarciu i po powrocie do niej; w Ustawieniach jest też
przycisk „Odśwież dane z kin”. Poprzedni repertuar zostaje na ekranie, aż nowy będzie gotowy (zwykle około pół minuty).
Serwer pobiera dane najwyżej raz na 5 minut. Scraper aktualizuje repertuar, oceny oraz zdalne adresy plakatów i teł.

Dane można też pobierać bez otwierania strony:

```bash
npm run scrape             # ręcznie
npm run scrape:diagnose    # tylko diagnostyka kin; bez ocen i obrazów
npm run schedule:install   # codziennie o 6:30 (inna godzina: npm run schedule:install -- 7:15)
npm run schedule:status    # stan zadania i ostatnie wpisy logu
npm run schedule:uninstall
```

Harmonogram korzysta z `launchd`, czyli działa na **macOS**. Na Linuksie wystarczy wpis w cronie
uruchamiający `npm run scrape`.

Jeśli pobranie kina zakończy się błędem, będzie zablokowane albo nieobsługiwane, skrypt **zostawia jego poprzednie seanse**
i raportuje problem. Poprawnie rozpoznany pusty repertuar nie zachowuje nieaktualnych seansów. Raport ze statusem każdego
kina jest zapisywany w `data/scrape-report.json`; błędy i nieobsługiwane strony są w nim i w logu oznaczane
jako ostrzeżenia, więc nie przerywają zapisu ani publikacji strony. Kodem błędu kończy się tylko przebieg,
w którym nie udało się pobrać repertuaru żadnego kina.
Tryb diagnostyczny pobiera tylko repertuary i zapisuje ten raport, bez aktualizacji ocen, plakatów ani gotowych danych strony.
W Ustawieniach widać datę danych i status pobierania. Na GitHub Actions, gdzie nie ma
lokalnych danych, poprzedni repertuar pochodzi z opublikowanej strony (`https://<właściciel>.github.io/<repo>/`,
inny adres: zmienna `SITE_URL`). Źródła zablokowane, błędne lub nieobsługiwane trafiają do logu jako
ostrzeżenia (adnotacje w GitHub Actions), więc strona publikuje się dalej; przebieg jest nieudany tylko wtedy,
gdy nie udało się pobrać repertuaru żadnego kina.

## Skąd są dane

| Źródło  | Jak                                                                  | Plik                      |
|---------|----------------------------------------------------------------------|---------------------------|
| Katalog kin | 207 wpisów z miastami, adresami i linkami do repertuarów | `scripts/cinemas.json` |
| Helios | API `api.helios.pl/api/v1`, dopasowanie placówek według miasta i adresu | `scripts/lib/helios.js` |
| GCF | parsowanie stron repertuaru Gdyńskiego Centrum Filmowego | `scripts/lib/gcf.js` |
| Cinema City | API repertuaru z identyfikatorami wykrywanymi na stronie kina | `scripts/lib/catalog-scraper.js` |
| Multikino | mikroserwis repertuaru z identyfikatorem i sesją odczytanymi ze strony kina | `scripts/lib/catalog-scraper.js` |
| Pozostałe kina | adapter JSON-LD albo źródło biletowe/agregator z jawnym statusem obsługi | `scripts/lib/catalog-scraper.js` |

Scalanie (`scripts/lib/build.js`): ten sam film z różnych kin łączony jest po tytule i reżyserze,
ukraińskie wersje Heliosa trafiają pod film główny, a dopiski GCF w tytule („| NAPISY”, „| BALET W KINIE”)
stają się wersją językową albo etykietą cyklu. `data/history.json` pamięta, od kiedy tytuł jest na afiszu.
Strony kin różnią się formatem. Jeśli strona nie publikuje obsługiwanej struktury albo jest niedostępna, jej status
trafia do raportu, a poprzednie seanse zostają zachowane do czasu poprawienia źródła.

Dwie rzeczy, o których warto wiedzieć:

- **„Do kiedy grane”** to data ostatniego ogłoszonego seansu, a nie koniec wyświetlania —
  kina publikują repertuar z mniej więcej tygodniowym wyprzedzeniem.
- Etykiety „Premiera” i „Nowość” są wyliczane względem polskiej premiery kinowej i daty danego seansu.
- **„Od kiedy grane”** liczy się od polskiej premiery kinowej, jeśli już minęła; w pozostałych przypadkach
  od pierwszego seansu, który zobaczył scraper.

## Struktura

```
public/            strona (index.html, assets/*.js, assets/styles.css)
public/data/       wygenerowane dane i obrazy (poza repozytorium)
scripts/scrape.mjs zbieranie i zapisywanie danych (CLI)
scripts/lib/       źródła danych, scalanie, odświeżanie i pliki kalendarza
scripts/serve.mjs  serwer strony
scripts/schedule.mjs  codzienne odświeżanie (launchd)
scripts/cinemas.json  lista kin, adresów i stron repertuaru
```

## Zastrzeżenia

Projekt hobbystyczny, do użytku prywatnego. Nie jest powiązany z żadnym kinem ani serwisem repertuarowym.
Formaty ich stron i interfejsy mogą się zmienić albo przestać działać. Repertuar i opisy należą do ich właścicieli.
Serwer pobiera repertuar najwyżej raz na 5 minut; nie zwiększaj tej częstotliwości.

Kod na licencji [MIT](LICENSE).
