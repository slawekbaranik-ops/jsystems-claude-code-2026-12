-- Phase 1 tables of app.db (ADR 003 §3.3). IDs are TEXT UUIDs, timestamps ISO-8601 UTC TEXT.
-- Reference rows (orders, products, customers) are referenced by integer ID only: they live in lab.db.

CREATE TABLE cases (
  id                 TEXT PRIMARY KEY,
  created_at         TEXT NOT NULL,
  business_date      TEXT NOT NULL,
  case_type          TEXT NOT NULL CHECK (case_type IN ('return', 'complaint')),
  order_id           INTEGER,
  product_id         INTEGER,
  customer_id        INTEGER,
  reason_category    TEXT NOT NULL CHECK (reason_category IN (
    'battery issue', 'changed mind', 'connectivity issues', 'damaged in transport',
    'does not meet expectations', 'manufacturing defect', 'performance issues',
    'screen defect', 'wrong item delivered')),
  equipment_category TEXT NOT NULL CHECK (equipment_category IN (
    'headphones', 'laptop', 'monitor', 'router', 'smartphone', 'smartwatch', 'tablet')),
  model_text         TEXT NOT NULL,
  purchase_date      TEXT NOT NULL,
  description        TEXT NOT NULL DEFAULT '',
  form_json          TEXT NOT NULL,
  mismatches_json    TEXT NOT NULL DEFAULT '[]',
  image_path         TEXT NOT NULL,
  image_width        INTEGER NOT NULL,
  image_height       INTEGER NOT NULL,
  status             TEXT NOT NULL CHECK (status IN ('processing', 'open', 'closed', 'failed')),
  jev_status         TEXT NOT NULL CHECK (jev_status IN ('ok', 'unavailable')),
  warnings_json      TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX idx_cases_customer_created ON cases (customer_id, created_at);
CREATE INDEX idx_cases_created ON cases (created_at);
CREATE INDEX idx_cases_product ON cases (product_id);

CREATE TABLE image_analyses (
  case_id        TEXT PRIMARY KEY REFERENCES cases (id),
  model_id       TEXT NOT NULL,
  prompt_version TEXT NOT NULL,
  findings_json  TEXT NOT NULL,
  cost           REAL,
  latency_ms     INTEGER,
  created_at     TEXT NOT NULL
);

CREATE TABLE rule_results (
  case_id     TEXT NOT NULL REFERENCES cases (id),
  rule_code   TEXT NOT NULL CHECK (rule_code IN ('R1', 'R2', 'R3', 'R4', 'R5', 'R6')),
  status      TEXT NOT NULL CHECK (status IN ('pass', 'fail', 'not_verified', 'not_applicable')),
  -- JSON object {"values": {...}, "summaryPl": "..."}: the summary line has no column of its own.
  values_json TEXT NOT NULL,
  PRIMARY KEY (case_id, rule_code)
);

CREATE TABLE jev_requests (
  case_id         TEXT PRIMARY KEY REFERENCES cases (id),
  model_requested TEXT NOT NULL,
  model_snapshot  TEXT,
  request_id      TEXT,
  cost            REAL,
  latency_ms      INTEGER,
  state_json      TEXT,
  error_code      TEXT
);

CREATE TABLE jev_judgments (
  case_id             TEXT NOT NULL REFERENCES cases (id),
  question_key        TEXT NOT NULL CHECK (question_key IN (
    'known_issue_match', 'user_caused_damage', 'recommended_decision', 'next_step')),
  type                TEXT NOT NULL CHECK (type IN ('noul', 'choice')),
  value               TEXT NOT NULL,
  p_yes               REAL,
  probabilities_json  TEXT,
  confidence          REAL,
  -- JSON object {"threshold": {...}, "probability": n|null, "displayPercent": n|null, "used": bool}.
  threshold_json      TEXT NOT NULL,
  passed              INTEGER NOT NULL CHECK (passed IN (0, 1)),
  refusal             TEXT,
  PRIMARY KEY (case_id, question_key)
);

CREATE TABLE proposals (
  id                 TEXT PRIMARY KEY,
  case_id            TEXT NOT NULL REFERENCES cases (id),
  seq                INTEGER NOT NULL CHECK (seq >= 1),
  decision           TEXT CHECK (decision IS NULL OR decision IN ('accept', 'reject', 'partial_refund')),
  route              TEXT NOT NULL CHECK (route IN ('auto', 'human', 'ask_info')),
  reason_codes_json  TEXT NOT NULL,
  hard_rule          INTEGER NOT NULL CHECK (hard_rule IN (0, 1)),
  source             TEXT NOT NULL CHECK (source IN ('initial', 'chat_update')),
  requested_by_agent TEXT CHECK (requested_by_agent IS NULL OR requested_by_agent IN ('accept', 'reject', 'partial_refund')),
  created_at         TEXT NOT NULL,
  superseded_at      TEXT,
  UNIQUE (case_id, seq)
);
CREATE INDEX idx_proposals_case_superseded ON proposals (case_id, superseded_at);

CREATE TABLE chat_messages (
  id              TEXT NOT NULL,
  case_id         TEXT NOT NULL REFERENCES cases (id),
  seq             INTEGER NOT NULL,
  role            TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
  kind            TEXT NOT NULL CHECK (kind IN ('kickoff', 'normal')),
  ui_message_json TEXT NOT NULL,
  created_at      TEXT NOT NULL,
  PRIMARY KEY (case_id, id),
  UNIQUE (case_id, seq)
);

CREATE TABLE final_decisions (
  case_id         TEXT PRIMARY KEY REFERENCES cases (id),
  proposal_id     TEXT NOT NULL REFERENCES proposals (id),
  decision        TEXT NOT NULL CHECK (decision IN ('accept', 'reject', 'partial_refund')),
  decision_source TEXT NOT NULL CHECK (decision_source IN ('ai', 'human')),
  override_reason  TEXT,
  decided_at      TEXT NOT NULL,
  CHECK (decision_source = 'ai' OR length(override_reason) >= 10)
);
