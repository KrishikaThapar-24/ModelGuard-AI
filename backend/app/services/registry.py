import json
import sqlite3
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path

DB_PATH = Path(__file__).resolve().parents[2] / "modelguard_registry.sqlite3"


def _connect():
    con = sqlite3.connect(DB_PATH)
    con.row_factory = sqlite3.Row
    con.execute("""CREATE TABLE IF NOT EXISTS models (
        model_id TEXT PRIMARY KEY, dataset_id TEXT, model_type TEXT, target TEXT,
        version INTEGER, split_strategy TEXT, status TEXT DEFAULT 'pending_review',
        reviewer TEXT, decision TEXT, notes TEXT, created_at TEXT)""")
    con.execute("""CREATE TABLE IF NOT EXISTS audit (
        id INTEGER PRIMARY KEY AUTOINCREMENT, model_id TEXT, action TEXT,
        actor TEXT, details TEXT, created_at TEXT)""")
    # Each successful validation is an immutable, timestamped snapshot.
    con.execute("""CREATE TABLE IF NOT EXISTS validation_runs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        model_id TEXT NOT NULL,
        dataset_id TEXT,
        model_version INTEGER,
        threshold REAL NOT NULL,
        group_column TEXT,
        metrics_json TEXT NOT NULL,
        validation_findings INTEGER DEFAULT 0,
        overall_status TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY(model_id) REFERENCES models(model_id))""")
    con.execute("CREATE INDEX IF NOT EXISTS idx_validation_runs_model_time ON validation_runs(model_id, created_at)")
    con.execute("""CREATE TABLE IF NOT EXISTS model_meta (
        model_id TEXT PRIMARY KEY, meta_json TEXT NOT NULL)""")
    # Older databases: add the full report column used to reopen past runs.
    cols = {r["name"] for r in con.execute("PRAGMA table_info(validation_runs)")}
    if "report_json" not in cols:
        con.execute("ALTER TABLE validation_runs ADD COLUMN report_json TEXT")
    con.commit()
    return con


def _now():
    return datetime.now(timezone.utc).isoformat()


def run_code(run_id):
    return f"RUN-{int(run_id):04d}"


def _audit(con, model_id, action, actor, details):
    con.execute("INSERT INTO audit(model_id,action,actor,details,created_at) VALUES(?,?,?,?,?)",
                (model_id, action, actor or "system", details, _now()))


def log_event(subject_id, action, actor, details):
    with closing(_connect()) as con:
        _audit(con, subject_id, action, actor, details)
        con.commit()


def register_model(model_id, dataset_id, model_type, target, split_strategy):
    with closing(_connect()) as con:
        version = con.execute("SELECT COALESCE(MAX(version),0)+1 FROM models WHERE model_type=?",
                              (model_type,)).fetchone()[0]
        con.execute("""INSERT INTO models(model_id,dataset_id,model_type,target,version,split_strategy,status,created_at)
                    VALUES(?,?,?,?,?,?,?,?)""",
                    (model_id, dataset_id, model_type, target, version, split_strategy, "pending_review", _now()))
        con.commit()
        return version


def save_model_meta(model_id, meta, duration, actor=None):
    with closing(_connect()) as con:
        con.execute("INSERT OR REPLACE INTO model_meta(model_id,meta_json) VALUES(?,?)",
                    (model_id, json.dumps(meta)))
        split = "out-of-time" if meta["split_strategy"] == "out_of_time" else "random holdout"
        _audit(con, model_id, "model_trained", actor or meta.get("actor") or "system",
               f"{meta['model_type']} v{meta['version']} · {split} · seed {meta['random_state']} · {(f'{duration*1000:.0f} ms' if duration < 0.1 else f'{duration:.2f} s')}")
        con.commit()


def get_model_meta(model_id):
    with closing(_connect()) as con:
        row = con.execute("SELECT meta_json FROM model_meta WHERE model_id=?", (model_id,)).fetchone()
    return json.loads(row["meta_json"]) if row else None


def list_registry():
    with closing(_connect()) as con:
        rows = con.execute("""SELECT m.model_id,m.dataset_id,m.model_type,m.target,m.version,m.split_strategy,m.status,
            m.reviewer,m.decision,m.notes,m.created_at,mm.meta_json,
            (SELECT id FROM validation_runs v WHERE v.model_id=m.model_id ORDER BY id DESC LIMIT 1) AS latest_run_id,
            (SELECT metrics_json FROM validation_runs v WHERE v.model_id=m.model_id ORDER BY id DESC LIMIT 1) AS latest_metrics,
            (SELECT validation_findings FROM validation_runs v WHERE v.model_id=m.model_id ORDER BY id DESC LIMIT 1) AS latest_findings
            FROM models m LEFT JOIN model_meta mm ON mm.model_id=m.model_id
            ORDER BY m.created_at DESC""").fetchall()
    out = []
    for r in rows:
        item = dict(r)
        item["meta"] = json.loads(item.pop("meta_json") or "null")
        item["latest_metrics"] = json.loads(item["latest_metrics"]) if item["latest_metrics"] else None
        item["latest_run"] = run_code(item["latest_run_id"]) if item["latest_run_id"] else None
        out.append(item)
    return out


def record_validation(model_id, report, threshold, group_column=None, actor=None):
    """Persist one successful validation result as a historical snapshot."""
    metrics = report.get("metrics", {})
    with closing(_connect()) as con:
        model = con.execute("SELECT dataset_id,version,status FROM models WHERE model_id=?", (model_id,)).fetchone()
        if not model:
            raise ValueError("Model not found in registry; cannot persist validation history.")
        cur = con.execute("""INSERT INTO validation_runs
            (model_id,dataset_id,model_version,threshold,group_column,metrics_json,validation_findings,overall_status,created_at)
            VALUES(?,?,?,?,?,?,?,?,?)""",
            (model_id, model["dataset_id"], model["version"], float(threshold), group_column,
             json.dumps(metrics, separators=(",", ":")), int(report.get("validation_findings", 0)),
             report.get("overall_status", "UNKNOWN"), _now()))
        run_id = cur.lastrowid
        report["validation_run_id"] = run_id
        report["run_code"] = run_code(run_id)
        report["created_at"] = _now()
        con.execute("UPDATE validation_runs SET report_json=? WHERE id=?", (json.dumps(report), run_id))
        findings = int(report.get("validation_findings", 0))
        _audit(con, model_id, "validation_completed", actor or "validator",
               f"{run_code(run_id)} · threshold {threshold:.2f} · group {group_column or 'none'} · "
               f"{findings} finding{'s' if findings != 1 else ''}")
        if model["status"] in ("pending_review", None):
            _audit(con, model_id, "sent_to_review", "system",
                   f"{findings} finding{'s' if findings != 1 else ''}, status pending_review")
        con.commit()
        return run_id


def _run_row(row):
    item = dict(row)
    item["metrics"] = json.loads(item.pop("metrics_json") or "{}")
    item["run_code"] = run_code(item["id"])
    meta = item.pop("meta_json", None)
    item["meta"] = json.loads(meta) if meta else None
    return item


def validation_history(model_id=None, limit=100):
    limit = max(1, min(int(limit), 500))
    base = """SELECT v.id,v.model_id,v.dataset_id,v.model_version,v.threshold,v.group_column,
        v.metrics_json,v.validation_findings,v.overall_status,v.created_at,
        m.model_type,m.status,m.reviewer,mm.meta_json
        FROM validation_runs v LEFT JOIN models m ON m.model_id=v.model_id
        LEFT JOIN model_meta mm ON mm.model_id=v.model_id"""
    with closing(_connect()) as con:
        if model_id:
            rows = con.execute(base + " WHERE v.model_id=? ORDER BY v.id DESC LIMIT ?", (model_id, limit)).fetchall()
        else:
            rows = con.execute(base + " ORDER BY v.id DESC LIMIT ?", (limit,)).fetchall()
    return [_run_row(r) for r in reversed(rows)]


def get_run(run_id):
    with closing(_connect()) as con:
        row = con.execute("SELECT report_json FROM validation_runs WHERE id=?", (run_id,)).fetchone()
    if not row or not row["report_json"]:
        raise ValueError("Validation run not found or was stored before full reports were kept.")
    return json.loads(row["report_json"])


def submit_review(model_id, reviewer, decision, notes):
    status = {"approved": "approved", "rejected": "rejected", "needs_changes": "needs_changes"}[decision]
    with closing(_connect()) as con:
        exists = con.execute("SELECT 1 FROM models WHERE model_id=?", (model_id,)).fetchone()
        if not exists:
            raise ValueError("Model not found in registry.")
        con.execute("UPDATE models SET status=?,reviewer=?,decision=?,notes=? WHERE model_id=?",
                    (status, reviewer, decision, notes, model_id))
        _audit(con, model_id, "review_submitted", reviewer, f"decision={decision}; notes={notes}")
        con.commit()
    return {"model_id": model_id, "status": status, "reviewer": reviewer, "decision": decision, "notes": notes}


def audit_events(model_id=None, limit=200):
    with closing(_connect()) as con:
        if model_id:
            rows = con.execute("SELECT id,model_id,action,actor,details,created_at FROM audit WHERE model_id=? ORDER BY id DESC",
                               (model_id,)).fetchall()
        else:
            rows = con.execute("SELECT id,model_id,action,actor,details,created_at FROM audit ORDER BY id DESC LIMIT ?",
                               (limit,)).fetchall()
    return [dict(r) for r in rows]


def workspace_stats():
    with closing(_connect()) as con:
        return {
            "models": con.execute("SELECT COUNT(*) FROM models").fetchone()[0],
            "runs": con.execute("SELECT COUNT(*) FROM validation_runs").fetchone()[0],
            "audit_events": con.execute("SELECT COUNT(*) FROM audit").fetchone()[0],
            "status_counts": {r[0]: r[1] for r in con.execute("SELECT status,COUNT(*) FROM models GROUP BY status")},
        }
