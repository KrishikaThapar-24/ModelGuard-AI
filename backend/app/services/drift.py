import numpy as np
import pandas as pd

def psi(reference: pd.Series, current: pd.Series, bins=10):
    ref = reference.dropna()
    cur = current.dropna()
    if len(ref) == 0 or len(cur) == 0:
        return None
    if pd.api.types.is_numeric_dtype(ref):
        edges = np.unique(np.quantile(ref, np.linspace(0, 1, bins + 1)))
        if len(edges) < 3:
            edges = np.array([-np.inf, float(ref.min()) - 1e-9, float(ref.max()) + 1e-9, np.inf])
        else:
            edges[0], edges[-1] = -np.inf, np.inf
        r = pd.cut(ref, edges, include_lowest=True).value_counts(sort=False)
        c = pd.cut(cur, edges, include_lowest=True).value_counts(sort=False)
    else:
        categories = list(ref.astype(str).value_counts().index[:bins])
        r = ref.astype(str).where(ref.astype(str).isin(categories), "__OTHER__").value_counts()
        c = cur.astype(str).where(cur.astype(str).isin(categories), "__OTHER__").value_counts()
        idx = sorted(set(r.index) | set(c.index))
        r, c = r.reindex(idx, fill_value=0), c.reindex(idx, fill_value=0)
    rp = np.asarray(r, dtype=float) / max(float(r.sum()), 1)
    cp = np.asarray(c, dtype=float) / max(float(c.sum()), 1)
    rp, cp = np.clip(rp, 1e-5, None), np.clip(cp, 1e-5, None)
    return round(float(np.sum((cp-rp) * np.log(cp/rp))), 4)

def compare_drift(reference: pd.DataFrame, current: pd.DataFrame):
    common = [c for c in reference.columns if c in current.columns]
    results = []
    for col in common:
        val = psi(reference[col], current[col])
        if val is not None:
            results.append({"feature": col, "psi": val,
                            "screening_band": "high" if val >= .25 else "moderate" if val >= .10 else "low"})
    return {"features": results,
            "note": "PSI is a screening statistic, not proof of concept drift or model performance degradation."}
