import "server-only";
import type { AnalyticsUIMessage } from "@/shared/analytics";
import { getWriter } from "./connections";

/** Audit trail of every analytics SQL attempt (ADR 003 §3.6 layer 7). Besides `CaseRepository`, the only writer user. */

export type AuditStatus = "ok" | "rejected" | "error" | "timeout";

export interface AuditEntry {
  sessionId: string;
  attempt: number;
  sqlText: string;
  status: AuditStatus;
  rejectReason?: string | null;
  error?: string | null;
  rowCount?: number | null;
  truncated?: boolean;
  durationMs: number;
}

export interface AuditRow {
  id: number;
  sessionId: string;
  createdAt: string;
  attempt: number;
  sqlText: string;
  status: AuditStatus;
  rejectReason: string | null;
  error: string | null;
  rowCount: number | null;
  truncated: boolean;
  durationMs: number;
}

export interface AuditLog {
  record(entry: AuditEntry): number;
  listBySession(sessionId: string): AuditRow[];
  /** Analytics chat transcript: idempotent by message id, `seq` increases per session. */
  appendMessages(sessionId: string, messages: AnalyticsUIMessage[]): void;
  listMessages(sessionId: string): AnalyticsUIMessage[];
}

export function createAuditLog(dataDir?: string): AuditLog {
  return {
    record(entry) {
      const result = getWriter(dataDir)
        .prepare(
          `INSERT INTO analytics_audit_log
             (session_id, created_at, attempt, sql_text, status, reject_reason, error, row_count, truncated, duration_ms)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          entry.sessionId,
          new Date().toISOString(),
          entry.attempt,
          entry.sqlText,
          entry.status,
          entry.rejectReason ?? null,
          entry.error ?? null,
          entry.rowCount ?? null,
          entry.truncated ? 1 : 0,
          Math.max(0, Math.round(entry.durationMs)),
        );
      return Number(result.lastInsertRowid);
    },

    listBySession(sessionId) {
      const rows = getWriter(dataDir)
        .prepare("SELECT * FROM analytics_audit_log WHERE session_id = ? ORDER BY id")
        .all(sessionId) as Record<string, unknown>[];
      return rows.map((r) => ({
        id: Number(r.id),
        sessionId: String(r.session_id),
        createdAt: String(r.created_at),
        attempt: Number(r.attempt),
        sqlText: String(r.sql_text),
        status: r.status as AuditStatus,
        rejectReason: (r.reject_reason as string | null) ?? null,
        error: (r.error as string | null) ?? null,
        rowCount: r.row_count === null ? null : Number(r.row_count),
        truncated: Number(r.truncated) === 1,
        durationMs: Number(r.duration_ms),
      }));
    },

    appendMessages(sessionId, messages) {
      const db = getWriter(dataDir);
      db.exec("BEGIN IMMEDIATE");
      try {
        const exists = db.prepare("SELECT 1 AS x FROM analytics_messages WHERE session_id = ? AND id = ?");
        const maxSeq = db.prepare("SELECT COALESCE(MAX(seq), 0) AS m FROM analytics_messages WHERE session_id = ?");
        const insert = db.prepare(
          "INSERT INTO analytics_messages (id, session_id, seq, ui_message_json, created_at) VALUES (?, ?, ?, ?, ?)",
        );
        for (const m of messages) {
          if (exists.get(sessionId, m.id)) continue;
          const seq = (maxSeq.get(sessionId) as { m: number }).m + 1;
          insert.run(m.id, sessionId, seq, JSON.stringify(m), m.metadata?.createdAt ?? new Date().toISOString());
        }
        db.exec("COMMIT");
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
    },

    listMessages(sessionId) {
      const rows = getWriter(dataDir)
        .prepare("SELECT ui_message_json FROM analytics_messages WHERE session_id = ? ORDER BY seq")
        .all(sessionId) as { ui_message_json: string }[];
      return rows.map((r) => JSON.parse(r.ui_message_json) as AnalyticsUIMessage);
    },
  };
}
