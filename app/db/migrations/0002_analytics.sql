-- Phase 2 tables of app.db (ADR 003 §3.3): analytics chat transcript, audit log, outcomes view.

CREATE TABLE analytics_messages (
  id              TEXT NOT NULL,
  session_id      TEXT NOT NULL,
  seq             INTEGER NOT NULL,
  ui_message_json TEXT NOT NULL,
  created_at      TEXT NOT NULL,
  PRIMARY KEY (session_id, id),
  UNIQUE (session_id, seq)
);

CREATE TABLE analytics_audit_log (
  id            INTEGER PRIMARY KEY,
  session_id    TEXT NOT NULL,
  created_at    TEXT NOT NULL,
  attempt       INTEGER NOT NULL,
  sql_text      TEXT NOT NULL,
  status        TEXT NOT NULL CHECK (status IN ('ok', 'rejected', 'error', 'timeout')),
  reject_reason TEXT,
  error         TEXT,
  row_count     INTEGER,
  truncated     INTEGER NOT NULL DEFAULT 0 CHECK (truncated IN (0, 1)),
  duration_ms   INTEGER NOT NULL
);
CREATE INDEX idx_analytics_audit_session_created ON analytics_audit_log (session_id, created_at);

-- One row per case: the initial proposal (seq = 1) and the final decision (NULL while the case is open).
CREATE VIEW v_case_outcomes AS
SELECT
  c.id                AS case_id,
  c.created_at        AS created_at,
  c.case_type         AS case_type,
  c.status            AS status,
  c.product_id        AS product_id,
  c.reason_category   AS reason_category,
  c.equipment_category AS equipment_category,
  p.decision          AS initial_decision,
  p.route             AS initial_route,
  f.decision          AS final_decision,
  f.decision_source   AS decision_source,
  f.decided_at        AS decided_at
FROM cases c
LEFT JOIN proposals p ON p.case_id = c.id AND p.seq = 1
LEFT JOIN final_decisions f ON f.case_id = c.id;
