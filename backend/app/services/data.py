import io
import json
import uuid
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd

# Uploaded datasets are cached in memory and persisted to disk so they survive API restarts.
DATASETS = {}
ARTIFACT_DIR = Path(__file__).resolve().parents[2] / "artifacts"
DATASET_DIR = ARTIFACT_DIR / "datasets"


def _now():
    return datetime.now(timezone.utc).isoformat()


def load_csv_bytes(content: bytes) -> pd.DataFrame:
    try:
        df = pd.read_csv(io.BytesIO(content))
    except Exception as exc:
        raise ValueError(f"Could not read CSV: {exc}")
    if df.empty:
        raise ValueError("CSV contains no rows.")
    if len(df.columns) < 2:
        raise ValueError("CSV must contain at least one feature and one target.")
    df.columns = [str(c).strip() for c in df.columns]
    if len(set(df.columns)) != len(df.columns):
        raise ValueError("Column names must be unique.")
    return df


def _is_date(series: pd.Series) -> bool:
    if pd.api.types.is_numeric_dtype(series):
        return False
    sample = series.dropna().astype(str).head(200)
    if sample.empty:
        return False
    parsed = pd.to_datetime(sample, errors="coerce", format="mixed")
    return bool(parsed.notna().mean() > 0.9)


POSITIVE_WORDS = {"1", "yes", "y", "true", "t", "bad", "default", "defaulted", "charged off", "fraud", "churn",
                  "churned", "positive", "pos", "risk", "high", "late", "delinquent", "fail", "failed", "event"}
TARGET_NAMES = ["default", "target", "label", "y", "class", "outcome", "is_default", "bad", "fraud", "churn",
                "loan_status", "risk", "seriousdlqin2yrs", "defaulted", "default_flag", "status"]


def encode_target(y: pd.Series):
    """Map a two-valued target to 0/1. Returns (encoded series, positive label as text)."""
    vals = pd.Series(y).dropna().unique().tolist()
    if len(vals) != 2:
        raise ValueError(f"Target must have exactly two values; found {len(vals)}. Pick a binary column such as default (0/1) or Yes/No.")
    as_num = pd.to_numeric(pd.Series(vals), errors="coerce")
    if as_num.notna().all() and set(as_num.tolist()) == {0.0, 1.0}:
        return pd.to_numeric(y).astype("Int64"), "1"
    words = {str(v).strip().lower(): v for v in vals}
    hit = [orig for w, orig in words.items() if w in POSITIVE_WORDS]
    if len(hit) == 1:
        positive = hit[0]
    else:
        counts = pd.Series(y).value_counts()
        positive = counts.index[-1]  # minority class is the risk event
    return (pd.Series(y) == positive).astype("Int64").where(pd.Series(y).notna()), str(positive)


def guess_target(df: pd.DataFrame):
    lower = {c.lower().strip(): c for c in df.columns}
    for name in TARGET_NAMES:
        c = lower.get(name)
        if c is not None and df[c].dropna().nunique() == 2:
            return c
    binary = [c for c in df.columns if df[c].dropna().nunique() == 2]
    return binary[-1] if binary else None


def guess_time_column(df: pd.DataFrame, exclude=()):
    for c in df.columns:
        if c in exclude or df[c].dtype.kind in "biuf":
            continue
        if any(k in c.lower() for k in ("date", "time", "month", "period", "issue_d")):
            parsed = pd.to_datetime(df[c], errors="coerce")
            if parsed.notna().sum() >= 20:
                return c
    return None


ID_NAMES = ("id", "uuid", "guid", "key", "index", "unnamed: 0")


def to_number(col: pd.Series) -> pd.Series:
    return pd.to_numeric(col.astype(str).str.strip().replace({"": None, "nan": None, "None": None}), errors="coerce")


def feature_issue(name: str, col: pd.Series):
    """None if the column can be used as is; 'numeric_text' if it is numbers stored as text;
    otherwise the reason it is left out of the model (id, free_text, constant)."""
    n = int(col.notna().sum())
    if col.dtype == object and n and to_number(col).notna().sum() >= 0.95 * n:
        return "numeric_text"
    uniq = col.nunique(dropna=True)
    low = str(name).lower().strip()
    id_name = low in ID_NAMES or low.endswith("_id") or low.endswith(" id") or (low.endswith("id") and len(low) <= 12)
    if id_name and uniq > 0.5 * n:
        return "id"
    if col.dtype == object and n and (uniq > 0.5 * n or uniq > 200):
        return "free_text"
    if uniq <= 1:
        return "constant"
    return None


def column_profile(df: pd.DataFrame, target=None, group_column=None, time_column=None):
    """Type, role, missingness and a compact range summary for every column."""
    cols = []
    for name in df.columns:
        s = df[name]
        missing = int(s.isna().sum())
        role = "feature"
        if name == target:
            role = "target"
        elif name == group_column:
            role = "fairness_group"
        elif name == time_column:
            role = "time_column"
        issue = feature_issue(name, s) if role == "feature" else None
        if issue == "numeric_text":
            s = to_number(s)
        if pd.api.types.is_integer_dtype(s) or (pd.api.types.is_float_dtype(s) and s.dropna().mod(1).eq(0).all() and s.nunique() < 50):
            kind = "integer"
        elif pd.api.types.is_numeric_dtype(s):
            kind = "float"
        elif _is_date(s):
            kind = "date"
        else:
            kind = "category"
        item = {"name": name, "type": kind, "role": role, "missing": missing,
                "unique": int(s.nunique(dropna=True))}
        if issue == "numeric_text":
            item["note"] = "numbers stored as text, converted"
        elif issue:
            item["excluded"] = {"id": "identifier", "free_text": "free text", "constant": "constant"}[issue]
        clean = s.dropna()
        if kind in ("integer", "float") and len(clean):
            item.update({"min": float(clean.min()), "max": float(clean.max()), "mean": float(clean.mean())})
            if name == target and set(clean.unique()).issubset({0, 1}):
                item["positive_rate"] = float(clean.mean())
        elif kind == "date" and len(clean):
            d = pd.to_datetime(clean, errors="coerce", format="mixed").dropna()
            if len(d):
                item.update({"min": str(d.min().date()), "max": str(d.max().date())})
        else:
            item["categories"] = [str(x) for x in clean.astype(str).value_counts().index[:6]]
        cols.append(item)
    return cols


def profile(df: pd.DataFrame, target=None, group_column=None, time_column=None):
    numeric = list(df.select_dtypes(include=np.number).columns)
    out = {
        "rows": int(len(df)),
        "columns": int(len(df.columns)),
        "column_names": list(df.columns),
        "missing_cells": int(df.isna().sum().sum()),
        "missing_percent": round(float(df.isna().sum().sum() / max(df.size, 1) * 100), 2),
        "duplicate_rows": int(df.duplicated().sum()),
        "numeric_columns": numeric,
        "categorical_columns": [c for c in df.columns if c not in numeric],
        "column_profile": column_profile(df, target, group_column, time_column),
        "sample": df.head(5).replace({np.nan: None}).to_dict(orient="records"),
    }
    if target and target in df.columns:
        try:
            y, positive = encode_target(df[target])
            y = y.dropna()
            if len(y):
                out["target_rate"] = round(float(y.mean()), 4)
                out["target_positives"] = int(y.sum())
                out["positive_label"] = positive
        except ValueError as exc:
            out["target_error"] = str(exc)
    return out


def save_dataset(df: pd.DataFrame, filename: str, target: str, group_column=None, time_column=None):
    dataset_id = str(uuid.uuid4())[:8]
    DATASET_DIR.mkdir(parents=True, exist_ok=True)
    df.to_csv(DATASET_DIR / f"{dataset_id}.csv", index=False)
    meta = {"dataset_id": dataset_id, "filename": filename, "target": target,
            "group_column": group_column, "time_column": time_column,
            "rows": int(len(df)), "columns": int(len(df.columns)), "created_at": _now()}
    (DATASET_DIR / f"{dataset_id}.json").write_text(json.dumps(meta))
    DATASETS[dataset_id] = {"df": df, **meta}
    return meta


def get_dataset(dataset_id: str):
    if dataset_id in DATASETS:
        return DATASETS[dataset_id]
    csv, meta = DATASET_DIR / f"{dataset_id}.csv", DATASET_DIR / f"{dataset_id}.json"
    if csv.exists() and meta.exists():
        info = json.loads(meta.read_text())
        DATASETS[dataset_id] = {"df": pd.read_csv(csv), **info}
        return DATASETS[dataset_id]
    raise ValueError("Dataset not found. Upload it again.")


def update_dataset_settings(dataset_id: str, **settings):
    item = get_dataset(dataset_id)
    item.update({k: v for k, v in settings.items()})
    meta_path = DATASET_DIR / f"{dataset_id}.json"
    if meta_path.exists():
        meta = json.loads(meta_path.read_text())
        meta.update(settings)
        meta_path.write_text(json.dumps(meta))


def list_datasets():
    items = []
    if DATASET_DIR.exists():
        for meta in DATASET_DIR.glob("*.json"):
            try:
                items.append(json.loads(meta.read_text()))
            except Exception:
                continue
    for k, v in DATASETS.items():
        if not any(i["dataset_id"] == k for i in items) and "filename" in v:
            items.append({x: y for x, y in v.items() if x != "df"})
    return sorted(items, key=lambda x: x.get("created_at", ""), reverse=True)


def create_demo_csv() -> bytes:
    rng = np.random.default_rng(21)
    n = 1200
    age = rng.integers(21, 70, n)
    income = np.clip(rng.normal(65000, 22000, n), 12000, 180000)
    debt = np.clip(rng.normal(18000, 12000, n), 0, 90000)
    utilization = np.clip(rng.beta(2, 3, n), 0, 1)
    late_payments = rng.poisson(0.7, n)
    employment_years = np.clip(rng.normal(7, 4, n), 0, 35)
    region = rng.choice(["North", "South", "East", "West"], n)
    logit = (-3.2 + 0.018 * late_payments + 2.4 * utilization
             + 0.000018 * debt - 0.000012 * income
             - 0.018 * employment_years + 0.012 * (age < 25))
    p = 1 / (1 + np.exp(-logit))
    default = rng.binomial(1, p)
    df = pd.DataFrame({
        "age": age, "annual_income": income.round(0), "debt": debt.round(0),
        "credit_utilization": utilization.round(3), "late_payments_12m": late_payments,
        "employment_years": employment_years.round(1), "region": region, "application_date": pd.date_range("2022-01-01", periods=n, freq="D").astype(str), "default": default
    })
    return df.to_csv(index=False).encode()