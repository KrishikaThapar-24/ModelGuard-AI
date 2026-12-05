import numpy as np
import pandas as pd
from sklearn.metrics import (accuracy_score, average_precision_score, brier_score_loss, confusion_matrix,
                             f1_score, precision_score, recall_score, roc_auc_score, roc_curve)

from .modeling import get_model
from .statistical_tests import compare_distributions

# Policy MRM-CR-07: thresholds that gate approval. Versioned with every validation report.
POLICY = {
    "id": "MRM-CR-07", "version": "1.1",
    "checks": [
        {"key": "roc_auc", "name": "Discrimination", "metric": "roc_auc", "op": ">=", "limit": 0.65,
         "label": "ROC-AUC"},
        {"key": "auc_gap", "name": "Train vs holdout gap", "metric": "auc_gap", "op": "<=", "limit": 0.10,
         "label": "Train/holdout AUC gap"},
        {"key": "minority_share", "name": "Class balance", "metric": "minority_share", "op": ">=", "limit": 0.05,
         "label": "Minority class share"},
        {"key": "brier_score", "name": "Calibration", "metric": "brier_score", "op": "<=", "limit": 0.20,
         "label": "Brier score"},
    ],
    "screening": [
        {"label": "PSI screening", "value": "< 0.10 low"},
        {"label": "Distribution tests", "value": "p < 0.05 flags"},
    ],
    "psi_bands": {"low": 0.10, "high": 0.25},
    "alpha": 0.05,
}


def _safe_auc(y, p):
    try:
        return round(float(roc_auc_score(y, p)), 4)
    except Exception:
        return None


def _fairness(df, y_true, pred, group_col):
    if not group_col or group_col not in df.columns:
        return {"available": False, "reason": "No valid group column selected."}
    temp = pd.DataFrame({"group": df[group_col].astype(str).values, "y": np.asarray(y_true),
                         "pred": np.asarray(pred)})
    rows = []
    for group, part in temp.groupby("group"):
        positives = int((part.y == 1).sum())
        rows.append({"group": group, "n": int(len(part)),
                     "selection_rate": round(float(part.pred.mean()), 4),
                     "true_positive_rate": round(float(part.loc[part.y == 1, "pred"].mean()), 4) if positives else None,
                     "positive_support": positives,
                     "flagged": int(part.pred.sum())})
    best = max((r["selection_rate"] for r in rows), default=0)
    for r in rows:
        r["ratio_to_best"] = round(r["selection_rate"] / best, 4) if best else None
    rates = [r["selection_rate"] for r in rows]
    tprs = [r["true_positive_rate"] for r in rows if r["true_positive_rate"] is not None]
    return {"available": True, "group_column": group_col, "groups": rows,
            "demographic_parity_difference": round(max(rates) - min(rates), 4) if len(rates) > 1 else None,
            "equal_opportunity_difference": round(max(tprs) - min(tprs), 4) if len(tprs) > 1 else None,
            "min_ratio_to_best": round(min(r["ratio_to_best"] for r in rows if r["ratio_to_best"] is not None), 4) if best else None,
            "caveat": "Descriptive diagnostics only; group selection, sample sizes, context and applicable law matter."}


def _roc(y, probs, threshold):
    fpr, tpr, thr = roc_curve(y, probs)
    idx = np.unique(np.linspace(0, len(fpr) - 1, min(len(fpr), 160)).astype(int))
    points = [{"fpr": round(float(fpr[i]), 4), "tpr": round(float(tpr[i]), 4)} for i in idx]
    pred = probs >= threshold
    pos, neg = (y == 1), (y == 0)
    op = {"threshold": threshold,
          "tpr": round(float(pred[pos].mean()), 4) if pos.any() else None,
          "fpr": round(float(pred[neg].mean()), 4) if neg.any() else None}
    return points, op


def _score_distribution(y, probs, bins=24):
    edges = np.linspace(0, 1, bins + 1)
    neg, pos = probs[y == 0], probs[y == 1]
    h0, _ = np.histogram(neg, edges)
    h1, _ = np.histogram(pos, edges)
    d0 = h0 / max(len(neg), 1)
    d1 = h1 / max(len(pos), 1)
    # KS: maximum distance between the two empirical CDFs, and the score where it occurs.
    grid = np.unique(probs)
    cdf0 = np.searchsorted(np.sort(neg), grid, side="right") / max(len(neg), 1)
    cdf1 = np.searchsorted(np.sort(pos), grid, side="right") / max(len(pos), 1)
    gap = np.abs(cdf0 - cdf1)
    k = int(gap.argmax()) if len(gap) else 0
    return {"edges": [round(float(e), 4) for e in edges],
            "repaid": [round(float(v), 5) for v in d0], "defaulted": [round(float(v), 5) for v in d1],
            "repaid_n": int(len(neg)), "defaulted_n": int(len(pos)),
            "ks": round(float(gap[k]), 4) if len(gap) else None,
            "ks_at": round(float(grid[k]), 4) if len(grid) else None}


def _calibration(y, probs, n_bins=10):
    order = np.argsort(probs, kind="stable")
    chunks = np.array_split(order, n_bins)
    rows, ece = [], 0.0
    for i, idx in enumerate(chunks, start=1):
        if len(idx) == 0:
            continue
        pred_mean = float(probs[idx].mean())
        obs = float(y[idx].mean())
        gap = pred_mean - obs
        ece += len(idx) / len(probs) * abs(gap)
        rows.append({"bin": i, "mean_predicted": round(pred_mean, 4), "observed_rate": round(obs, 4),
                     "gap": round(gap, 4), "defaults": int(y[idx].sum()), "n": int(len(idx))})
    return rows, round(ece, 4)


def _evaluate(name, value, op, limit):
    if value is None:
        return "review", None
    ok = value >= limit if op == ">=" else value <= limit if op == "<=" else value < limit
    margin = value - limit if op == ">=" else limit - value
    return ("pass" if ok else "review"), round(margin, 4)


def validate_model(model_id: str, threshold: float, group_column=None):
    m = get_model(model_id)
    pipe = m["pipeline"]
    X_test, y_test = m["X_test"], m["y_test"]
    y = np.asarray(y_test).astype(int)
    probs = pipe.predict_proba(X_test)[:, 1]
    pred = (probs >= threshold).astype(int)
    cm = confusion_matrix(y, pred, labels=[0, 1]).tolist()
    metrics = {"accuracy": round(float(accuracy_score(y, pred)), 4),
               "precision": round(float(precision_score(y, pred, zero_division=0)), 4),
               "recall": round(float(recall_score(y, pred, zero_division=0)), 4),
               "f1": round(float(f1_score(y, pred, zero_division=0)), 4),
               "roc_auc": _safe_auc(y, probs),
               "pr_auc": round(float(average_precision_score(y, probs)), 4),
               "brier_score": round(float(brier_score_loss(y, probs)), 4),
               "confusion_matrix": cm, "threshold": threshold, "test_rows": int(len(y)),
               "default_rate": round(float(y.mean()), 4), "mean_predicted": round(float(probs.mean()), 4)}
    metrics["gini"] = round(2 * metrics["roc_auc"] - 1, 4) if metrics["roc_auc"] is not None else None
    calibration_bins, ece = _calibration(y, probs)
    score_dist = _score_distribution(y, probs)
    metrics["ks"] = score_dist["ks"]
    roc_points, operating_point = _roc(y, probs, threshold)

    y_train = np.asarray(m["y_train"]).astype(int)
    train_probs = pipe.predict_proba(m["X_train"])[:, 1]
    train_auc = _safe_auc(y_train, train_probs)
    auc_gap = round(abs(train_auc - metrics["roc_auc"]), 4) if train_auc is not None and metrics["roc_auc"] is not None else None
    minority = round(min(float(y_train.mean()), 1 - float(y_train.mean())), 4)
    metrics.update({"train_roc_auc": train_auc, "auc_gap": auc_gap, "minority_share": minority,
                    "expected_calibration_error": ece})

    checks = []
    for rule in POLICY["checks"]:
        value = metrics.get(rule["metric"])
        status, margin = _evaluate(rule["name"], value, rule["op"], rule["limit"])
        detail = {
            "roc_auc": f"Holdout ROC-AUC {value} {'meets' if status == 'pass' else 'is below'} the {rule['limit']:.2f} limit"
                       + ("" if status == "pass" else f" by {abs(margin):.3f}"),
            "auc_gap": f"Absolute train/holdout ROC-AUC gap {value} (train {train_auc}).",
            "minority_share": f"Training minority-class share {value}.",
            "brier_score": f"Brier score {value} {'within' if status == 'pass' else 'is above'} the {rule['limit']:.2f} limit; calibration error (ECE) is {ece}.",
        }[rule["metric"]]
        checks.append({**rule, "value": value, "status": status, "margin": margin, "detail": detail})

    distribution = compare_distributions(m["X_train"], m["X_test"])
    df = m.get("df")
    gc = group_column or m.get("group_column")
    if df is None:
        from .data import get_dataset
        df = get_dataset(m["dataset_id"])["df"]
    fairness = _fairness(df.loc[X_test.index], y, pred, gc)
    risk_count = sum(1 for c in checks if c["status"] == "review")
    shifted = sum(1 for c in distribution["comparisons"] if c.get("p_value") is not None and c["p_value"] < POLICY["alpha"])
    meta = m.get("meta", {})
    return {"model_id": model_id, "model_type": m["model_type"], "target": m["target"],
            "version": m["version"], "split_strategy": m["split_strategy"], "time_column": m.get("time_column"),
            "cutoff": m.get("cutoff"), "threshold": threshold, "group_column": gc,
            "metrics": metrics, "checks": checks, "fairness": fairness,
            "feature_effects": meta.get("feature_effects", []),
            "distribution_tests": distribution, "features_shifted": shifted,
            "calibration_curve": [{"mean_predicted": b["mean_predicted"], "observed_rate": b["observed_rate"]} for b in calibration_bins],
            "calibration_bins": calibration_bins, "expected_calibration_error": ece,
            "roc_curve": roc_points, "operating_point": operating_point, "score_distribution": score_dist,
            "model": meta, "policy": {"id": POLICY["id"], "version": POLICY["version"]},
            "validation_findings": risk_count,
            "overall_status": "REVIEW REQUIRED" if risk_count else "NO AUTOMATED FLAGS",
            "limitations": ["Automated checks are screening indicators, not independent expert conclusions.",
                            "A random holdout may not reflect future performance. A chronological split is used when a time column exists.",
                            "Distribution tests are affected by sample size and multiple comparisons.",
                            "Fairness metrics are descriptive and do not establish legal compliance.",
                            "No assessment of conceptual soundness, data lineage, business rationale or operational controls.",
                            "Do not use this tool to make real lending decisions."]}


def _select_rows(m, rows, selection, seed=7):
    X = m["X_test"]
    y = np.asarray(m["y_test"]).astype(int)
    probs = m["pipeline"].predict_proba(X)[:, 1]
    order = np.argsort(-probs, kind="stable")
    rows = max(1, min(rows, 12))
    if selection == "random":
        picked = np.random.default_rng(seed).choice(len(X), size=min(rows, len(X)), replace=False)
        picked = picked[np.argsort(-probs[picked])]
    elif selection == "misclassified":
        wrong = np.where((probs >= .5).astype(int) != y)[0]
        if len(wrong) == 0:
            wrong = order
        wrong = wrong[np.argsort(-np.abs(probs[wrong] - .5))]
        picked = wrong[:rows]
    else:  # extremes: highest, middle and lowest scores, spread evenly
        picked = order[np.unique(np.linspace(0, len(order) - 1, rows).round().astype(int))]
    return picked, probs, y


def explain_model(model_id, rows=3, selection="extremes", background="median"):
    m = get_model(model_id)
    try:
        import shap
    except ImportError:
        raise ValueError("SHAP is not installed. Install backend requirements and restart the API.")
    features, pipe = m["features"], m["pipeline"]
    X_train, X_test = m["X_train"], m["X_test"]
    if background == "median":
        bg = {}
        for c in features:
            bg[c] = X_train[c].median() if pd.api.types.is_numeric_dtype(X_train[c]) else X_train[c].mode().iloc[0]
        bg_frame = pd.DataFrame([bg], columns=features)
    else:
        bg_frame = X_train.sample(min(60, len(X_train)), random_state=7)

    # SHAP's permutation masker needs numbers, so text columns are passed as category codes
    # and decoded back to their original labels before the pipeline sees them.
    cats = {c: pd.Index(pd.concat([X_train[c], X_test[c]]).dropna().astype(str).unique())
            for c in features if not pd.api.types.is_numeric_dtype(X_train[c])}

    def encode(frame):
        out = frame[features].copy()
        for c, idx in cats.items():
            out[c] = idx.get_indexer(out[c].astype(str).where(out[c].notna(), None)).astype(float)
            out.loc[out[c] < 0, c] = np.nan
        return out.astype(float)

    def decode(data):
        frame = pd.DataFrame(np.asarray(data, dtype=float), columns=features)
        for c, idx in cats.items():
            codes = frame[c].to_numpy()
            ok = ~np.isnan(codes) & (codes >= 0) & (codes < len(idx))
            labels = np.full(len(codes), None, dtype=object)
            labels[ok] = idx.to_numpy()[codes[ok].round().astype(int)]
            frame[c] = labels
        for c in features:
            if c not in cats:
                frame[c] = frame[c].astype(X_train[c].dtype) if not frame[c].isna().any() else frame[c]
        return frame

    def predict(data):
        return pipe.predict_proba(decode(data))[:, 1]

    bg_frame = encode(bg_frame)

    est = pipe.steps[-1][1]
    if hasattr(est, "n_jobs"):
        est.n_jobs = 1  # SHAP makes many small predict calls; process start-up per call would dominate
    picked, probs, y = _select_rows(m, rows, selection)
    global_X = X_test.sample(min(200, len(X_test)), random_state=11) if len(X_test) > 200 else X_test
    tree_vals = _tree_shap(shap, pipe, features, global_X, X_test.iloc[picked]) if hasattr(est, "estimators_") else None
    if tree_vals is not None:
        g, arr, base_values = tree_vals
    else:
        g, arr, base_values = _permutation_shap(shap, predict, encode, bg_frame, features, global_X, X_test.iloc[picked])

    mean_abs = np.abs(g).mean(axis=0)
    total = float(mean_abs.sum()) or 1.0
    effects = {e["feature"]: e for e in m.get("meta", {}).get("feature_effects", [])}
    global_rows = []
    for f, v, signed in zip(features, mean_abs, g.mean(axis=0)):
        eff = effects.get(f)
        global_rows.append({"feature": f, "mean_abs_shap": round(float(v), 6), "share": round(float(v) / total, 4),
                            "mean_shap": round(float(signed), 6),
                            "coefficient": eff["value"] if eff and eff.get("signed") else None,
                            "importance": eff["value"] if eff and not eff.get("signed") else None})
    global_rows.sort(key=lambda x: x["mean_abs_shap"], reverse=True)
    local = []
    for i, pos in enumerate(picked):
        row = X_test.iloc[pos]
        values = {f: (None if pd.isna(row[f]) else (float(row[f]) if pd.api.types.is_numeric_dtype(X_test[f]) else str(row[f])))
                  for f in features}
        local.append({"row": str(X_test.index[pos]), "base_value": round(float(base_values[i]), 6),
                      "prediction": round(float(probs[pos]), 6), "actual": int(y[pos]),
                      "values": values,
                      "contributions": [{"feature": f, "shap_value": round(float(v), 6)}
                                        for f, v in sorted(zip(features, arr[i]), key=lambda z: abs(z[1]), reverse=True)]})
    return {"model_id": model_id, "method": "SHAP tree explainer (exact for tree ensembles)" if tree_vals is not None else "SHAP permutation explainer (model-agnostic)",
            "background": "training set median" if background == "median" else f"{len(bg_frame)}-row training sample",
            "selection": selection, "rows_explained": len(local), "global_rows": int(len(global_X)),
            "base_value": round(float(predict(bg_frame).mean()), 6),
            "mean_score": round(float(probs.mean()), 6),
            "global_importance": global_rows, "local_explanations": local,
            "caveat": "SHAP values explain model output relative to the selected background sample; they are not causal explanations."}


def out_of_time_report(model_id, threshold=.5):
    m = get_model(model_id)
    if m["split_strategy"] != "out_of_time":
        raise ValueError("This model was trained with a random split. Retrain with a time column to enable out-of-time validation.")
    return {"model_id": model_id, "strategy": "chronological holdout", "time_column": m["time_column"],
            "cutoff": m["cutoff"], "metrics": validate_model(model_id, threshold)["metrics"],
            "note": "The latest chronological segment was held out from model fitting."}


def _permutation_shap(shap, predict, encode, bg_frame, features, global_X, local_X):
    try:
        explainer = shap.Explainer(predict, bg_frame, algorithm="permutation" if len(features) > 1 else "auto")
        evals = max(2 * len(features) + 1, 100)
        g = np.asarray(explainer(encode(global_X), max_evals=evals, silent=True).values)
        if g.ndim == 3:
            g = g[:, :, 0]
        lv = explainer(encode(local_X), max_evals=evals, silent=True)
        arr = np.asarray(lv.values)
        if arr.ndim == 3:
            arr = arr[:, :, 0]
        return g, arr, np.asarray(lv.base_values).reshape(-1)
    except Exception as exc:
        raise ValueError(f"SHAP explanation failed: {exc}")


def _tree_shap(shap, pipe, features, global_X, local_X):
    """Exact, fast SHAP for tree ensembles. One-hot columns are summed back into their source column."""
    try:
        pre, est = pipe[:-1], pipe.steps[-1][1]
        names = list(pre.get_feature_names_out())
        owner = []
        for n in names:
            raw = n.split("__", 1)[-1]
            match = [f for f in features if raw == f or raw.startswith(f + "_")]
            owner.append(features.index(max(match, key=len)) if match else None)
        if any(o is None for o in owner):
            return None
        explainer = shap.TreeExplainer(est)

        def run(frame):
            Xt = pre.transform(frame[features])
            Xt = Xt.toarray() if hasattr(Xt, "toarray") else np.asarray(Xt)
            v = np.asarray(explainer.shap_values(Xt, check_additivity=False))
            if v.ndim == 3:  # (rows, columns, classes) or (classes, rows, columns)
                v = v[:, :, 1] if v.shape[-1] == 2 else v[1]
            out = np.zeros((v.shape[0], len(features)))
            for j, o in enumerate(owner):
                out[:, o] += v[:, j]
            return out

        ev = np.asarray(explainer.expected_value).reshape(-1)
        base = float(ev[1] if len(ev) > 1 else ev[0])
        arr = run(local_X)
        return run(global_X), arr, np.full(arr.shape[0], base)
    except Exception:
        return None