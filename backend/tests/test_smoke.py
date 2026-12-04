"""Run from backend: python -m unittest discover -s tests"""
import unittest
from app.services.data import create_demo_csv, load_csv_bytes, DATASETS
from app.services.modeling import train_model
from app.services.validation import validate_model, out_of_time_report
from app.services.reporting import build_validation_pdf
from app.services.validation import explain_model

class ModelGuardSmokeTest(unittest.TestCase):
    def test_end_to_end_chronological_validation(self):
        df = load_csv_bytes(create_demo_csv())
        DATASETS["smoke-test"] = {"df": df, "target": "default", "group_column": "region"}
        model_id, *_ = train_model("smoke-test", "logistic_regression", .25, 42, "application_date")
        report = validate_model(model_id, .5, "region")
        self.assertEqual(report["split_strategy"], "out_of_time")
        self.assertGreater(len(report["calibration_curve"]), 0)
        self.assertGreater(len(report["distribution_tests"]["comparisons"]), 0)
        self.assertTrue(report["fairness"]["available"])
        self.assertEqual(out_of_time_report(model_id)["strategy"], "chronological holdout")
        self.assertTrue(build_validation_pdf(report).startswith(b"%PDF"))
        explanation = explain_model(model_id, rows=2)
        self.assertGreater(len(explanation["global_importance"]), 0)
        self.assertEqual(len(explanation["local_explanations"]), 2)

if __name__ == "__main__":
    unittest.main()
