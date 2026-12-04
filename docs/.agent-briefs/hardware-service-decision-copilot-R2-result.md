# Raport R2 — badanie danych eval/E2E

Odczyt `app/data/lab.db` w trybie tylko do odczytu. Zakupy oznaczam jako „single-item”, gdy mają jeden różny `product_id`; multi-item oznacza co najmniej dwa różne produkty. `complaints.decision` nie był używany. Zakres dat w bazie: 2024-07-01–2026-06-30.

## 1. Ukończone zamówienia: pojedynczy i wieloproduktowy zakup

| Order ID | Customer ID | Order date | Status | Product ID | Product name | Category | Notes |
|---:|---:|---|---|---:|---|---|---|
| 4998 | 655 | 2026-06-30 | completed | 28 | Aurix Plus 7 | monitor | 1 różny produkt |
| 4992 | 109 | 2026-06-30 | completed | 53 | Aurix Core 8 | monitor | 1 różny produkt |
| 4882 | 601 | 2026-06-30 | completed | 8 | Aurix View 27Q | monitor | 2 różne produkty; także product 7 poniżej |
| 4882 | 601 | 2026-06-30 | completed | 7 | Nexon Tab S8 | tablet | 2 różne produkty |
| 4870 | 729 | 2026-06-30 | completed | 56 | PrimeLink SE 16 | router | 2 różne produkty; także product 26 poniżej |
| 4870 | 729 | 2026-06-30 | completed | 26 | Pixelon Edge 15 | smartphone | 2 różne produkty |

## 2. Anulowane i oczekujące

| Order ID | Customer ID | Order date | Status | Product ID | Product name | Category | Notes |
|---:|---:|---|---|---:|---|---|---|
| 4902 | 555 | 2026-06-20 | cancelled | 52 | Nexon Core 26 | laptop | pojedynczy produkt |
| 4948 | 215 | 2026-06-14 | cancelled | 34 | Pixelon Edge 6 | smartwatch | pojedynczy produkt |
| 5033 | 799 | 2026-06-30 | pending | 50 | Pixelon Max 24 | smartphone | pojedynczy produkt |
| 4973 | 208 | 2026-06-29 | pending | 28 | Aurix Plus 7 | monitor | pojedynczy produkt |

## 3. Granica okna zwrotu przy `businessDate=2026-07-01`

| Order ID | Customer ID | Order date | Status | Product ID | Product name | Category | Notes |
|---:|---:|---|---|---:|---|---|---|
| 4903 | 244 | 2026-06-17 | completed | 1 | Nexon X15 | laptop | dzień 14 |
| 4897 | 231 | 2026-06-16 | completed | 45 | Aurix Neo 21 | laptop | dzień 15 |

## 4. Gwarancja: miesiąc 24 / 25

| Order ID | Customer ID | Order date | Status | Product ID | Product name | Category | Notes |
|---:|---:|---|---|---:|---|---|---|
| 93 | 490 | 2024-07-01 | completed | 52 | Nexon Core 26 | laptop | koniec gwarancji 2026-07-01: aktywna; dzień po: wygasła |

Użyj tego samego zamówienia: aktywna przy `businessDate=2026-07-01`, wygasła przy `businessDate=2026-07-02`.

## 5. Znane usterki — ukończone pojedyncze zamówienia, w gwarancji na 2026-07-01

| Order ID | Customer ID | Order date | Status | Product ID | Product name | Category | Notes |
|---:|---:|---|---|---:|---|---|---|
| 3223 | 68 | 2025-10-18 | completed | 1 | Nexon X15 | laptop | w batchu od 2025-10-01 |
| 3102 | 246 | 2025-09-27 | completed | 1 | Nexon X15 | laptop | poza batchem |
| 159 | 537 | 2024-07-11 | completed | 9 | SonicWave ANC 700 | headphones | w batchu do 2024-10-31 |
| 1000 | 427 | 2024-11-05 | completed | 9 | SonicWave ANC 700 | headphones | poza batchem |
| 4760 | 454 | 2026-05-08 | completed | 12 | Nexon X15 Creator | laptop | |
| 4930 | 772 | 2026-06-19 | completed | 3 | Aurix ProBook 14 | laptop | |
| 4549 | 389 | 2026-04-27 | completed | 8 | Aurix View 27Q | monitor | |
| 5023 | 102 | 2026-06-14 | completed | 5 | Pixelon P9 Pro | smartphone | |
| 4864 | 631 | 2026-06-22 | completed | 10 | Velar Watch 2 | smartwatch | |
| 4951 | 425 | 2026-06-16 | completed | 7 | Nexon Tab S8 | tablet | |
| 4800 | 755 | 2026-05-24 | completed | 2 | Nexon X13 Air | laptop | |

## 6. Historia reklamacji/zwrotów klienta

| Order ID | Customer ID | Order date | Status | Product ID | Product name | Category | Notes |
|---:|---:|---|---|---:|---|---|---|
| 446 | 790 | 2024-09-27 | completed | 43 | SonicWave Plus 15 | headphones | wcześniejszy wpis w `complaints` |
| 1 | 681 | 2024-07-12 | completed | 37 | Pixelon Edge 27 | smartphone | klient bez wpisów w `complaints` |

Oba zamówienia są w gwarancji na 2026-07-01.

## 7. E2E przy `BUSINESS_DATE=2026-07-10`

| Order ID | Customer ID | Order date | Status | Product ID | Product name | Category | Notes |
|---:|---:|---|---|---:|---|---|---|
| 7 | 118 | 2024-07-01 | completed | 44 | Pixelon Go 17 | tablet | E2E-03a; gwarancja wygasła 2026-07-01 |
| 4968 | 180 | 2026-06-30 | completed | 33 | Iberia Go 3 | headphones | E2E-02; 10 dni |
| 5025 | 625 | 2026-06-27 | completed | 40 | Nexon One 29 | laptop | E2E-01; w gwarancji |

## 8. Zwroty kwalifikujące się na 2026-07-01

| Order ID | Customer ID | Order date | Status | Product ID | Product name | Category | Notes |
|---:|---:|---|---|---:|---|---|---|
| 5021 | 222 | 2026-06-19 | completed | 26 | Pixelon Edge 15 | smartphone | |
| 5026 | 640 | 2026-06-25 | completed | 24 | Pixelon One 15 | smartphone | |
| 5012 | 688 | 2026-06-17 | completed | 22 | Pixelon Mini 24 | tablet | dzień 14 |
| 5016 | 206 | 2026-06-23 | completed | 44 | Pixelon Go 17 | tablet | |
| **NOT FOUND** | — | — | — | 7 | Nexon Tab S8 | tablet | najbliższa alternatywa: order 4951 z 2026-06-16, dzień 15 |

## SQL użyty

Wszystkie zapytania poniżej korzystają z tego CTE (wspólny zestaw kolumn i liczba różnych produktów):

```sql
WITH s AS (
  SELECT order_id, COUNT(DISTINCT product_id) n
  FROM order_items GROUP BY order_id
),
x AS (
  SELECT o.id order_id, o.customer_id, o.order_date, o.status, s.n,
         i.product_id, p.name, p.category
  FROM orders o JOIN s ON s.order_id=o.id
  JOIN order_items i ON i.order_id=o.id
  JOIN products p ON p.id=i.product_id
)
```

Zapytania selekcyjne:

```sql
SELECT * FROM x WHERE status='completed' AND n=1 ORDER BY order_date DESC;
SELECT * FROM x WHERE status='completed' AND n>=2 ORDER BY order_date DESC;
SELECT * FROM x WHERE status IN ('cancelled','pending') AND n=1 ORDER BY order_date DESC;
SELECT * FROM x WHERE status='completed' AND n=1
  AND order_date IN ('2026-06-17','2026-06-16');
SELECT * FROM x WHERE status='completed' AND n=1
  AND order_date='2024-07-01';
SELECT * FROM x WHERE status='completed' AND n=1
  AND product_id IN (1,9,12,3,8,5,10,7,2)
  AND order_date BETWEEN '2024-07-01' AND '2026-07-01';
SELECT * FROM x WHERE status='completed' AND n=1 AND product_id=1
  AND order_date BETWEEN '2025-10-01' AND '2026-07-01';
SELECT * FROM x WHERE status='completed' AND n=1 AND product_id=1
  AND order_date BETWEEN '2024-07-01' AND '2025-09-30';
SELECT * FROM x WHERE status='completed' AND n=1 AND product_id=9
  AND order_date BETWEEN '2024-07-01' AND '2024-10-31';
SELECT * FROM x WHERE status='completed' AND n=1 AND product_id=9
  AND order_date BETWEEN '2024-11-01' AND '2026-07-01';
SELECT * FROM x WHERE status='completed' AND n=1
  AND EXISTS (
    SELECT 1 FROM complaints c JOIN orders co ON co.id=c.order_id
    WHERE co.customer_id=x.customer_id AND c.created_at<x.order_date
  );
SELECT * FROM x WHERE status='completed' AND n=1
  AND NOT EXISTS (
    SELECT 1 FROM complaints c JOIN orders co ON co.id=c.order_id
    WHERE co.customer_id=x.customer_id
  );
SELECT * FROM x WHERE status='completed' AND n=1
  AND order_date BETWEEN '2024-07-01' AND '2024-07-09';
SELECT * FROM x WHERE status='completed' AND n=1 AND order_date='2026-06-30';
SELECT * FROM x WHERE status='completed' AND n=1 AND category='laptop'
  AND order_date BETWEEN '2024-07-10' AND '2026-07-10';
SELECT * FROM x WHERE status='completed' AND n=1
  AND order_date BETWEEN '2026-06-17' AND '2026-07-01'
  AND category IN ('smartphone','tablet');
```

Do sprawdzenia schematu użyto `SELECT name, sql FROM sqlite_master WHERE type='table' ORDER BY name`; zakres dat: `SELECT MIN(order_date), MAX(order_date) FROM orders`.