# Polityka reklamacji

Obowiązuje od: 2026-07-01 (data robocza PoC)

Polityka dotyczy reklamacji w ramach gwarancji. Każda reguła ma identyfikator, który agent decyzyjny cytuje w uzasadnieniu. Wartości dat i okresy wylicza kod, nie model językowy.

## Gwarancja

**RK-1** — Gwarancja trwa 24 miesiące od daty zakupu i obejmuje wszystkich klientów (konsumentów; PoC nie obsługuje klientów B2B).

**RK-2** — Gdy gwarancja wygasła (data robocza jest późniejsza niż data zakupu plus 24 miesiące kalendarzowe), reklamację się odrzuca.

**RK-3** — Uszkodzenia mechaniczne spowodowane przez użytkownika nie podlegają gwarancji. Jeśli zgłoszenie nie odpowiada kwalifikującej się znanej wadzie, reklamację się odrzuca.

**RK-4** — Uszkodzenie w transporcie ani dostarczenie niewłaściwego produktu nie są uszkodzeniem z winy użytkownika.

## Znane wady z kart produktów

**RK-5** — Zgłoszenie odpowiadające znanej wadzie kwalifikuje się do naprawy lub wymiany w ramach gwarancji tylko wtedy, gdy karta produktu stwierdza, że wada się kwalifikuje.

**RK-6** — Znana wada ograniczona do partii produkcyjnej ma zastosowanie tylko wtedy, gdy data zakupu mieści się w okresie tej partii. Partię ustala się na podstawie daty zakupu i uzasadnienie to wskazuje. Gdy data zakupu jest poza okresem partii, sprawę rozstrzyga pracownik.

**RK-7** — Znany problem, który karta opisuje jako niekwalifikujący się (usuwany aktualizacją firmware, mieszczący się w normie, uszkodzenie mechaniczne, użycie poza specyfikacją), prowadzi do odrzucenia reklamacji w ramach gwarancji. Agent może wspomnieć o płatnej naprawie tylko wtedy, gdy karta ją przewiduje.

**RK-8** — Produkt bez karty produktu nie ma w ewidencji znanych wad. Gdy karta nie wskazuje znanej wady dla danego produktu, agent to stwierdza i nie wymyśla wad.

## Sprawy rozstrzygane przez pracownika

**RK-9** — Gdy zamówienie jest anulowane lub oczekujące, sprawę zawsze rozstrzyga pracownik.

**RK-10** — O częściowym zwrocie środków decyduje wyłącznie pracownik. Agent może go tylko zasugerować.

## Rola AI

**RK-11** — Historyczne decyzje w reklamacjach są niespójne i nie są wzorcem ani podstawą decyzji.

**RK-12** — AI wyłącznie proponuje decyzję. Każdą decyzję końcową zatwierdza lub zmienia pracownik. Agent nie obiecuje kwoty, terminu naprawy ani niczego, czego nie ma w tej polityce.

## Skrót dla modelu decyzyjnego

- Gwarancja: 24 miesiące od daty zakupu; po jej upływie reklamacja jest odrzucana.
- Uszkodzenie mechaniczne z winy użytkownika nie podlega gwarancji; transport nie jest winą użytkownika.
- Znana wada kwalifikuje się do naprawy lub wymiany tylko, gdy karta produktu tak stanowi.
- Wada ograniczona do partii dotyczy tylko zakupów z okresu tej partii.
- Znany problem niekwalifikujący się według karty oznacza odrzucenie; płatna naprawa tylko, gdy karta ją przewiduje.
- Częściowy zwrot środków tylko decyzją pracownika; AI jedynie proponuje.
