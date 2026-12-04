import numpy as np
import pandas as pd
from scipy.stats import ks_2samp, chi2_contingency

def compare_distributions(reference: pd.DataFrame, comparison: pd.DataFrame):
    common = [c for c in reference.columns if c in comparison.columns]
    results = []
    for col in common:
        a, b = reference[col].dropna(), comparison[col].dropna()
        if len(a) < 2 or len(b) < 2:
            results.append({"feature":col,"test":"insufficient_data","statistic":None,"p_value":None,
                            "interpretation":"Insufficient non-missing observations."})
            continue
        if pd.api.types.is_numeric_dtype(a) and pd.api.types.is_numeric_dtype(b):
            stat, p = ks_2samp(a.astype(float), b.astype(float))
            test = "two_sample_KS"
        else:
            aa, bb = a.astype(str).value_counts(), b.astype(str).value_counts()
            cats = sorted(set(aa.index) | set(bb.index))
            table = np.array([[aa.get(x,0) for x in cats],[bb.get(x,0) for x in cats]], dtype=float)
            if table.shape[1] < 2:
                results.append({"feature":col,"test":"chi_square","statistic":0.0,"p_value":1.0,
                                "interpretation":"Only one category observed across both samples."})
                continue
            stat, p, _, _ = chi2_contingency(table)
            test = "chi_square_homogeneity"
        results.append({"feature":col,"test":test,"statistic":round(float(stat),5),
                        "p_value":round(float(p),6),
                        "interpretation":"Potential distribution shift (p < 0.05)" if p < .05 else
                                         "No statistically significant shift detected (p >= 0.05)"})
    return {"comparisons":results,
            "caveat":"Tests are sensitive to sample size and multiple comparisons. Statistical significance is not necessarily material risk."}
