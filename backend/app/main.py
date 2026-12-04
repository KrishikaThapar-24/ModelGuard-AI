import os
import time

from fastapi import FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response

from .schemas import ReviewRequest, TrainRequest, ValidateRequest
from .services.data import create_demo_csv, get_dataset, list_datasets, load_csv_bytes, profile, save_dataset
from .services.drift import compare_drift
from .services.modeling import MODELS, get_model
from .services.modeling import train_model
from .services.registry import (audit_events, get_model_meta, get_run, list_registry, log_event, record_validation,
                                submit_review, validation_history, workspace_stats)
from .services.reporting import build_validation_pdf
from .services.statistical_tests import compare_distributions
from .services.validation import POLICY, explain_model, out_of_time_report, validate_model

VERSION = "1.1.0"
app = FastAPI(title="ModelGuard AI", version=VERSION,
              description="Educational model risk validation, monitoring and reviewer workflow platform.")

origins = [o.strip() for o in os.getenv("FRONTEND_ORIGINS", "").split(",") if o.strip()]
app.add_middleware(CORSMiddleware,
                   allow_origins=origins + ["http://localhost:5173", "http://127.0.0.1:5173",
                                            "http://localhost:4173", "http://127.0.0.1:4173"],
                   allow_credentials=True, allow_methods=["*"], allow_headers=["*"])


@app.get("/")
def root():
    return {"message": "Welcome to ModelGuard AI", "description": "AI Model Risk Assessment and Validation Platform",
            "status": "running", "version": VERSION, "documentation": "/docs", "health_check": "/api/health"}


@app.get("/api/health")
def health():
    import sklearn, shap, scipy
    return {"status": "ok", "service": "ModelGuard AI", "version": VERSION, "loaded_models": len(MODELS),
            "libraries": {"sklearn": sklearn.__version__, "shap": shap.__version__, "scipy": scipy.__version__}}


@app.get("/api/policy")
def policy():
    return POLICY


@app.get("/api/workspace")
def workspace():
    return {**workspace_stats(), "datasets": len(list_datasets())}


@app.get("/api/demo-data")
def demo_data():
    return Response(create_demo_csv(), media_type="text/csv",
                    headers={"Content-Disposition": 'attachment; filename="credit_demo.csv"'})


@app.post("/api/datasets")
async def upload_dataset(file: UploadFile = File(...), target: str = Form(...), group_column: str = Form(None),
                         time_column: str = Form(None), actor: str = Form(None)):
    if not file.filename or not file.filename.lower().endswith(".csv"):
        raise HTTPException(400, "Please upload a CSV file.")
    try:
        df = load_csv_bytes(await file.read())
        if target not in df.columns:
            raise ValueError(f"Target column '{target}' does not exist.")
        if group_column and group_column not in df.columns:
            raise ValueError(f"Group column '{group_column}' does not exist.")
        if time_column and time_column not in df.columns:
            raise ValueError(f"Time column '{time_column}' does not exist.")
        meta = save_dataset(df, file.filename, target, group_column or None, time_column or None)
        prof = profile(df, target, group_column, time_column)
        log_event(meta["dataset_id"], "dataset_ingested", actor or "system",
                  f"{file.filename} · {prof['rows']:,} rows · {prof['columns']} columns · {prof['missing_cells']} missing")
        return {**meta, "profile": prof}
    except ValueError as exc:
        raise HTTPException(400, str(exc))


@app.get("/api/datasets")
def datasets():
    return list_datasets()


@app.get("/api/datasets/{dataset_id}")
def dataset_detail(dataset_id: str):
    try:
        item = get_dataset(dataset_id)
    except ValueError as exc:
        raise HTTPException(404, str(exc))
    meta = {k: v for k, v in item.items() if k != "df"}
    return {**meta, "profile": profile(item["df"], item.get("target"), item.get("group_column"), item.get("time_column"))}


@app.post("/api/train")
def train(req: TrainRequest):
    try:
        model_id, *_ = train_model(req.dataset_id, req.model_type, req.test_size, req.random_state,
                                   req.time_column, req.group_column, req.actor)
        return get_model(model_id)["meta"]
    except ValueError as exc:
        raise HTTPException(400, str(exc))


@app.post("/api/validate")
def validate(req: ValidateRequest):
    try:
        report = validate_model(req.model_id, req.threshold, req.group_column)
        record_validation(req.model_id, report, req.threshold, report.get("group_column"), req.actor)
        return report
    except ValueError as exc:
        raise HTTPException(404, str(exc))


@app.get("/api/validation-history")
def get_validation_history(model_id: str = None, limit: int = Query(default=100, ge=1, le=500)):
    return validation_history(model_id, limit)


@app.get("/api/runs/{run_id}")
def run_detail(run_id: int):
    try:
        return get_run(run_id)
    except ValueError as exc:
        raise HTTPException(404, str(exc))


@app.get("/api/models/{model_id}/validation-history")
def get_model_validation_history(model_id: str, limit: int = Query(default=100, ge=1, le=500)):
    return validation_history(model_id, limit)


@app.get("/api/models")
def models():
    return list_registry()


@app.get("/api/models/{model_id}")
def model_card(model_id: str):
    meta = get_model_meta(model_id)
    if not meta:
        raise HTTPException(404, "Model not found in registry.")
    reg = next((r for r in list_registry() if r["model_id"] == model_id), {})
    return {**meta, "status": reg.get("status"), "reviewer": reg.get("reviewer"), "notes": reg.get("notes")}


@app.get("/api/registry")
def registry():
    return list_registry()


@app.get("/api/audit")
def audit(model_id: str = None, limit: int = Query(default=200, ge=1, le=1000)):
    return audit_events(model_id, limit)


@app.post("/api/models/{model_id}/review")
def review(model_id: str, req: ReviewRequest):
    try:
        return submit_review(model_id, req.reviewer, req.decision, req.notes)
    except ValueError as exc:
        raise HTTPException(404, str(exc))


@app.get("/api/models/{model_id}/explain")
def explain(model_id: str, rows: int = Query(default=3, ge=1, le=12),
            selection: str = Query(default="extremes", pattern="^(extremes|random|misclassified)$"),
            background: str = Query(default="median", pattern="^(median|sample)$")):
    try:
        started = time.perf_counter()
        out = explain_model(model_id, rows, selection, background)
        out["seconds"] = round(time.perf_counter() - started, 2)
        return out
    except ValueError as exc:
        raise HTTPException(400, str(exc))


@app.get("/api/models/{model_id}/out-of-time")
def out_of_time(model_id: str, threshold: float = .5):
    try:
        return out_of_time_report(model_id, threshold)
    except ValueError as exc:
        raise HTTPException(400, str(exc))


@app.post("/api/drift")
async def drift(reference: UploadFile = File(...), current: UploadFile = File(...), actor: str = Form(None)):
    try:
        ref = load_csv_bytes(await reference.read())
        cur = load_csv_bytes(await current.read())
        out = compare_drift(ref, cur)
        out["distribution_tests"] = compare_distributions(ref, cur)
        out["reference"] = {"filename": reference.filename, "rows": int(len(ref)), "columns": list(ref.columns)}
        out["current"] = {"filename": current.filename, "rows": int(len(cur)), "columns": list(cur.columns)}
        high = max((f["psi"] for f in out["features"]), default=0)
        log_event("drift", "drift_compared", actor or "system",
                  f"{reference.filename} vs {current.filename} · max PSI {high:.3f}")
        return out
    except ValueError as exc:
        raise HTTPException(400, str(exc))


@app.post("/api/distribution-tests")
async def distribution_tests(reference: UploadFile = File(...), comparison: UploadFile = File(...)):
    try:
        ref = load_csv_bytes(await reference.read())
        cur = load_csv_bytes(await comparison.read())
        return compare_distributions(ref, cur)
    except ValueError as exc:
        raise HTTPException(400, str(exc))


@app.post("/api/reports/{model_id}/pdf")
def validation_pdf(model_id: str, threshold: float = .5, group_column: str = None, run_id: int = None,
                   actor: str = None):
    try:
        report = get_run(run_id) if run_id else validate_model(model_id, threshold, group_column)
        pdf = build_validation_pdf(report)
        log_event(model_id, "report_exported", actor or "system",
                  f"PDF · {report.get('run_code') or 'live validation'}")
        return Response(pdf, media_type="application/pdf",
                        headers={"Content-Disposition": f'attachment; filename="modelguard-{model_id}-validation.pdf"'})
    except ValueError as exc:
        raise HTTPException(404, str(exc))


@app.post("/api/audit/export")
def audit_export(model_id: str, kind: str = "json", run: str = None, actor: str = None):
    log_event(model_id, "report_exported", actor or "system", f"{kind.upper()} · {run or 'latest run'}")
    return {"ok": True}
