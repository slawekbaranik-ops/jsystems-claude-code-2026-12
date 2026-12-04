# Brief R2 — Eval and E2E data research (read-only SQL)

Plan row R2. Source: [ADR 005 §3.4–3.5](../ADR/005-testing-and-evaluation.md), [ADR 006 B-05](../ADR/006-plan-clarifications.md). **Do not modify any file.** Query the seeded SQLite database `app/data/lab.db` read-only, e.g. `node -e "const {DatabaseSync}=require('node:sqlite');const db=new DatabaseSync('app/data/lab.db',{readOnly:true});console.log(db.prepare(SQL).all())"` from the repo root. Tables: products(id,name,category,price,supplier), customers(id,name,country,created_at), orders(id,customer_id,order_date,status), order_items(id,order_id,product_id,quantity,unit_price), complaints(id,order_id,product_id,type,reason_category,created_at,resolved_at,decision,decision_source). Never use `complaints.decision` as a label; you may use complaints only to find customers with/without history.

Default business date is 2026-07-01. Return window: days = business date − order date ≤ 14. Warranty: business date ≤ order date + 24 months (day clamped).

## Find real IDs (give 2–3 candidates each, with the SQL you ran and the key columns)
1. Single-item completed orders and multi-item (≥ 2 distinct products) completed orders.
2. Orders with status `cancelled` and `pending` (single item preferred).
3. Return-window boundary with business date 2026-07-01: a single-item completed order dated 2026-06-17 (day 14) and one dated 2026-06-16 (day 15). If none exist on those exact dates, give orders on other dates plus the `businessDate` override that makes them day 14 / day 15.
4. Warranty month 24 / 25: single-item completed orders where a `businessDate` override makes them exactly at the warranty end (active, e.g. order 2024-07-xx with businessDate = same day 2026) and one day after (expired). Give the order, the order date and both business dates.
5. Known-issue products — for each productId 1 (Nexon X15, batch from 2025-10-01), 9 (SonicWave ANC 700, batch to 2024-10-31), 12, 3, 8, 5, 10, 7, 2: single-item completed orders within warranty at 2026-07-01; for 1 and 9 one order **inside** and one **outside** the batch period (by order date).
6. Customers with prior complaints/returns in `complaints` and customers with none, each with a usable single-item completed order within warranty.
7. **E2E at `BUSINESS_DATE=2026-07-10`:** (a) a single-item completed order dated between 2024-07-01 and 2024-07-09 (warranty expired at 2026-07-10) — E2E-03a; (b) a single-item completed order dated exactly 2026-06-30 (10 days before) — E2E-02; (c) a single-item completed order within warranty for a laptop or any category — E2E-01.
8. Return-eligible single-item orders (within 14 days of 2026-07-01, completed) for categories smartphone and tablet (Tab S8, productId 7, if any).

## Output
Markdown tables per item: order id, customer id, order date, status, product id, product name, category, notes (business date override if needed). Then the list of all SQL statements used. ≤ 1,200 words. Mark anything not found as **NOT FOUND** with the closest alternative.
