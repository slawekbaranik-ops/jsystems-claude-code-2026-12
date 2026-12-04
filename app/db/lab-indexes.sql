-- Indexes added on top of the exercise schema (ADR 003 §3.4). Applied by `npm run db:seed`.
CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items (order_id);
CREATE INDEX IF NOT EXISTS idx_orders_customer ON orders (customer_id, order_date);
CREATE INDEX IF NOT EXISTS idx_complaints_order ON complaints (order_id);
CREATE INDEX IF NOT EXISTS idx_complaints_product_type_date ON complaints (product_id, type, created_at);
