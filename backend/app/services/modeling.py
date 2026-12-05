import time
import uuid

import joblib
import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import RandomForestClassifier
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

from .data import ARTIFACT_DIR, encode_target, feature_issue, get_dataset, to_number, update_dataset_settings
from .registry import register_model, save_model_meta

MODELS = {}
MODEL_DIR = ARTIFACT_DIR / "models"

MODEL_LABELS = {"logistic_regression": "Logistic regression", "random_forest": "Random forest"}


def get_model(model_id: str):
    """Return a trained model bundle, loading it from disk after an API restart."""
    if model_id in MODELS:
        return MODELS[model_id]
    path = MODEL_DIR / f"{model_id}.joblib"
    if path.exists():
        MODELS[model_id] = joblib.load(path)
        return MODELS[model_id]
    raise ValueError("Model not found. Train a model first.")


def _feature_effects(pipeline, features):
    """Signed coefficients (logistic regression) or importances (random forest) per original column."""
    pre, est = pipeline.named_steps["preprocess"], pipeline.named_steps["model"]
    try:
        names = [str(n) for n in pre.get_feature_names_out()]
    except Exception:
        return []
    signed = hasattr(est, "coef_")
    values = est.coef_[0] if signed else est.feature_importances_
    totals = {}
    for name, value in zip(names, values):
        raw = name.split("__", 1)[-1]
        source = next((f for f in sorted(features, key=len, reverse=True)
                       if raw == f or raw.startswith(f + "_")), raw)
        totals.setdefault(source, []).append(float(value))
    rows = []
    for feature, vals in totals.items():
        value = vals[0] if len(vals) == 1 else (float(np.mean(vals)) if signed else float(np.sum(vals)))
        rows.append({"feature": feature, "value": round(value, 4), "signed": signed})
    rows.sort(key=lambda r: abs(r["value"]), reverse=True)
    return rows


def _clean_features(X: pd.DataFrame):
    """Make an arbitrary CSV safe to model: numbers stored as text become numbers, and
    identifier / free-text / constant columns are dropped because they cannot generalise."""
    X = X.copy()
    steps, converted, dropped = [], [], []
    for c in list(X.columns):
        issue = feature_issue(c, X[c])
        if issue == "numeric_text":
            X[c] = to_number(X[c])
            converted.append(c)
        elif issue:
            dropped.append(c)
    if converted:
        steps.append({"step": "Convert numeric text", "detail": ", ".join(converted)})
    if dropped:
        X = X.drop(columns=dropped)
        steps.append({"step": "Drop ID / free-text / constant columns", "detail": ", ".join(dropped)})
    return X, steps


def train_model(dataset_id: str, model_type: str, test_size: float, random_state: int, time_column=None,
                group_column=None, actor=None, target=None):
    item = get_dataset(dataset_id)
    if target and target != item["target"]:
        if target not in item["df"].columns:
            raise ValueError(f"Target column '{target}' does not exist.")
        update_dataset_settings(dataset_id, target=target)
    df, target = item["df"].copy(), item["target"]
    if group_column is not None:
        if group_column and group_column not in df.columns:
            raise ValueError("Selected fairness group column does not exist.")
        update_dataset_settings(dataset_id, group_column=group_column or None)
    if target not in df.columns:
        raise ValueError("Target column not found.")
    y = df[target]
    if y.isna().any():
        raise ValueError("Target contains missing values. Clean the target before training.")
    y, positive_label = encode_target(y)
    y = y.astype(int)
    df[target] = y
    if time_column and time_column not in df.columns:
        raise ValueError("Selected time column does not exist.")
    excluded = [target]
    group_col = item.get("group_column")
    if group_col and group_col in df.columns:
        excluded.append(group_col)
    if time_column and time_column not in excluded:
        excluded.append(time_column)
    X = df.drop(columns=excluded)
    X, cleaning = _clean_features(X)
    if X.shape[1] == 0:
        raise ValueError("No usable feature columns remain.")
    numeric = list(X.select_dtypes(include=np.number).columns)
    categorical = [c for c in X.columns if c not in numeric]
    transformers, steps = [], list(cleaning)
    if numeric:
        transformers.append(("num", Pipeline([("imputer", SimpleImputer(strategy="median")),
                                              ("scale", StandardScaler())]), numeric))
        steps += [{"step": "Impute missing numbers", "detail": "median"},
                  {"step": "Scale numeric features", "detail": "StandardScaler"}]
    if categorical:
        transformers.append(("cat", Pipeline([("imputer", SimpleImputer(strategy="most_frequent")),
                                              ("onehot", OneHotEncoder(handle_unknown="ignore"))]), categorical))
        steps += [{"step": "Impute missing categories", "detail": "most frequent"},
                  {"step": "Encode categories", "detail": "one-hot"}]
    pre = ColumnTransformer(transformers)
    if model_type == "logistic_regression":
        estimator = LogisticRegression(max_iter=1200, class_weight="balanced")
        steps.append({"step": "Fit model", "detail": "LogisticRegression · balanced · 1,200 iter"})
    elif model_type == "random_forest":
        estimator = RandomForestClassifier(n_estimators=250, min_samples_leaf=4,
                                           class_weight="balanced", random_state=random_state, n_jobs=-1)
        steps.append({"step": "Fit model", "detail": "RandomForest · 250 trees · balanced"})
    else:
        raise ValueError("Unsupported model type.")
    pipeline = Pipeline([("preprocess", pre), ("model", estimator)])
    if time_column:
        dates = pd.to_datetime(df[time_column], errors="coerce", format="mixed")
        valid = dates.notna()
        if valid.sum() < 20:
            raise ValueError("Time column must contain at least 20 valid date values.")
        order = dates[valid].sort_values(kind="stable").index
        split_at = int(len(order) * (1 - test_size))
        train_idx, test_idx = order[:split_at], order[split_at:]
        X_train, X_test = X.loc[train_idx], X.loc[test_idx]
        y_train, y_test = y.loc[train_idx], y.loc[test_idx]
        if y_train.nunique() < 2 or y_test.nunique() < 2:
            raise ValueError("Chronological split must contain both target classes in train and test periods.")
        split_strategy = "out_of_time"
        cutoff = str(dates.loc[test_idx].min().date())
    else:
        X_train, X_test, y_train, y_test = train_test_split(
            X, y, test_size=test_size, random_state=random_state, stratify=y)
        split_strategy, cutoff = "random_holdout", None
    started = time.perf_counter()
    pipeline.fit(X_train, y_train)
    duration = round(time.perf_counter() - started, 3)
    model_id = str(uuid.uuid4())[:8]
    version = register_model(model_id, dataset_id, model_type, target, split_strategy)
    features = list(X.columns)
    meta = {
        "model_id": model_id, "model_type": model_type, "label": MODEL_LABELS[model_type],
        "version": version, "dataset_id": dataset_id, "dataset_name": item.get("filename", dataset_id),
        "dataset_rows": int(len(df)), "dataset_columns": int(len(df.columns)),
        "target": target, "positive_label": positive_label, "group_column": group_col, "time_column": time_column or None,
        "split_strategy": split_strategy, "cutoff": cutoff, "test_size": test_size,
        "random_state": random_state, "features": features,
        "numeric_features": numeric, "categorical_features": categorical,
        "train_rows": int(len(X_train)), "test_rows": int(len(X_test)),
        "target_rate_all": round(float(y.mean()), 4),
        "target_rate_train": round(float(y_train.mean()), 4),
        "target_rate_test": round(float(y_test.mean()), 4),
        "train_seconds": duration, "pipeline_steps": steps,
        "class_weight": "balanced", "feature_effects": _feature_effects(pipeline, features),
        "actor": actor or "system",
    }
    bundle = {
        "pipeline": pipeline, "X_train": X_train, "X_test": X_test,
        "y_train": y_train, "y_test": y_test, "features": features,
        "dataset_id": dataset_id, "model_type": model_type, "target": target,
        "group_column": group_col, "time_column": time_column,
        "split_strategy": split_strategy, "cutoff": cutoff, "version": version,
        "df": df, "meta": meta,
    }
    MODELS[model_id] = bundle
    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    joblib.dump(bundle, MODEL_DIR / f"{model_id}.joblib")
    save_model_meta(model_id, meta, duration, actor)
    return model_id, pipeline, X_train, X_test, y_train, y_test