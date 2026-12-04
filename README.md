# ModelGuard AI — Model Risk Assessment & Validation Platform

A portfolio-grade educational platform for credit-risk model development, independent validation, monitoring diagnostics and reviewer governance. It demonstrates practical model-risk workflows; it is **not** regulatory certification software and must not be used to make real lending decisions.

## Implemented capabilities

- CSV ingestion, schema profiling, missingness and duplicate-row summaries.
- Reproducible Logistic Regression and Random Forest pipelines with preprocessing fitted on training data only.
- Random stratified holdout validation or chronological out-of-time (OOT) holdout when a date/time column is supplied.
- Performance metrics: ROC-AUC, PR-AUC, accuracy, precision, recall, F1, Brier score and confusion matrix.
- Probability calibration curve and expected calibration error (ECE).
- Numerical two-sample Kolmogorov–Smirnov tests and categorical chi-square homogeneity tests comparing train and holdout feature distributions.
- PSI population-stability screening between separately uploaded reference/current CSV files.
- Fairness diagnostics by selected group: selection rate, demographic parity difference and equal opportunity difference.
- SHAP global feature attribution and local per-row explanations using a model-agnostic explainer.
- Versioned model metadata registry, SQLite audit events and reviewer decisions (approved / rejected / needs changes).
- PDF and JSON validation report exports.
- React + TypeScript dashboard and FastAPI backend.

## Quick start

### Requirements
- Python 3.10+
- Node.js 18+

### Backend
```bash
cd backend
python -m venv .venv
# Windows: .venv\\Scripts\\activate
# macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload
```
API: http://localhost:8000  
Swagger: http://localhost:8000/docs

### Frontend
```bash
cd frontend
npm install
npm run dev
```
Open http://localhost:5173. Set `VITE_API_URL` in `frontend/.env` if the backend is hosted somewhere other than `http://localhost:8000`.

## Demo workflow

1. Ingest the synthetic demo dataset.
2. Choose Logistic Regression or Random Forest.
3. For OOT validation, enter `application_date` as the optional time column before training. The latest chronological segment is held out; otherwise a stratified random holdout is used.
4. Run validation to inspect predictive performance, calibration, feature distribution tests and fairness metrics.
5. Generate SHAP explanations for global feature importance and a small number of local holdout rows.
6. Submit a reviewer decision and notes. Inspect the audit events and model version in the registry.
7. Export the validation report as JSON or PDF.

## API endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/health` | Service health |
| GET | `/api/demo-data` | Synthetic sample CSV |
| POST | `/api/datasets` | Upload and profile CSV |
| POST | `/api/train` | Train a model; optional `time_column` activates chronological split |
| POST | `/api/validate` | Holdout performance, calibration, distribution and fairness diagnostics |
| GET | `/api/models` | Models loaded in current API process |
| GET | `/api/registry` | Persistent SQLite model metadata and version history |
| GET | `/api/audit?model_id=...` | Audit events |
| POST | `/api/models/{id}/review` | Reviewer sign-off / decision |
| GET | `/api/models/{id}/explain` | SHAP global and local explanations |
| GET | `/api/models/{id}/out-of-time` | OOT holdout assessment (for chronologically trained model) |
| POST | `/api/drift` | PSI reference/current comparison |
| POST | `/api/distribution-tests` | KS and chi-square comparison for two uploaded CSVs |
| POST | `/api/reports/{id}/pdf` | Download PDF validation report |

## Important methodology and limitations

- The target must be binary, encoded as `0` and `1`, with `1` representing the risk event.
- The selected group column is excluded from model predictors and used only for descriptive fairness diagnostics.
- When a time column is provided, rows are sorted chronologically and the latest segment is held out. The date column itself is excluded from predictors. Invalid dates are excluded from that split.
- KS and chi-square tests are statistical screening tools. They are sample-size sensitive, multiple testing is not adjusted, and significance is not the same as material model risk.
- PSI is a screening statistic; it does not prove concept drift or model degradation.
- SHAP values describe model output relative to a background sample; they are not causal explanations.
- Fairness metrics are descriptive and do not establish legal compliance or prove absence of discrimination.
- The registry and audit trail persist in SQLite (`backend/app/services/modelguard_registry.sqlite3`); trained model objects and uploaded datasets are held in API process memory. After an API restart, retrain/re-upload to restore in-session artifacts. This MVP does not persist serialized model binaries.
- No authentication, role-based access control, encryption, approval segregation-of-duties enforcement, production monitoring, legal review or regulatory certification is provided.
- Do not upload real personal, financial or customer data. Use synthetic or properly de-identified data only.

## Project structure

```text
backend/app/
  main.py
  schemas.py
  services/
    data.py
    modeling.py
    validation.py
    statistical_tests.py
    drift.py
    registry.py
    reporting.py
frontend/src/
  App.tsx
  api.ts
  styles.css
data/
  synthetic_credit_demo.csv
```
