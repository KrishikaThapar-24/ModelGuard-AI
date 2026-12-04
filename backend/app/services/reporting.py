from io import BytesIO
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle

def build_validation_pdf(report):
    out = BytesIO()
    doc = SimpleDocTemplate(out, pagesize=A4, rightMargin=18*mm, leftMargin=18*mm,
                            topMargin=17*mm, bottomMargin=17*mm)
    styles = getSampleStyleSheet()
    styles.add(ParagraphStyle(name="SmallMG", parent=styles["BodyText"], fontSize=8, leading=11))
    story = [Paragraph("ModelGuard AI — Model Validation Report", styles["Title"]),
             Paragraph("Credit-risk classification | Independent holdout assessment", styles["Heading2"]),
             Spacer(1, 5*mm),
             Paragraph(f"Model ID: {report['model_id']} | Model: {report['model_type']} v{report.get('version','')} | Target: {report['target']}", styles["BodyText"]),
             Paragraph(f"Run: {report.get('run_code','live')} | Split: {report.get('split_strategy','')} | Cutoff: {report.get('cutoff') or 'n/a'} | Policy: {report.get('policy',{}).get('id','MRM-CR-07')}", styles["BodyText"]),
             Spacer(1, 4*mm),
             Paragraph("Automated screening outcome: " + report["overall_status"], styles["Heading2"]),
             Paragraph("Decision-support artifact for analyst review only. Not regulatory approval or authorization for lending decisions.", styles["SmallMG"]),
             Spacer(1, 4*mm), Paragraph("Performance metrics", styles["Heading2"])]
    m = report["metrics"]
    rows = [["Metric", "Value"]] + [[k, str(m.get(k, "N/A"))] for k in
        ["roc_auc","gini","ks","pr_auc","accuracy","precision","recall","f1","brier_score","expected_calibration_error","train_roc_auc","auc_gap","threshold","test_rows","default_rate"]]
    t = Table(rows, colWidths=[70*mm, 55*mm])
    t.setStyle(TableStyle([("BACKGROUND",(0,0),(-1,0),colors.HexColor("#17334a")),
        ("TEXTCOLOR",(0,0),(-1,0),colors.white),("GRID",(0,0),(-1,-1),.35,colors.HexColor("#cbd5df")),
        ("ROWBACKGROUNDS",(0,1),(-1,-1),[colors.white,colors.HexColor("#f1f5f9")]),("PADDING",(0,0),(-1,-1),6)]))
    story += [t, Spacer(1,5*mm), Paragraph("Validation checks", styles["Heading2"])]
    checks = [["Check","Value","Limit","Status","Details"]] + [
        [c["name"], str(c.get("value","")), f"{c.get('op','')} {c.get('limit','')}", c["status"],
         Paragraph(c["detail"], styles["SmallMG"])] for c in report.get("checks",[])]
    ct = Table(checks, colWidths=[36*mm,18*mm,18*mm,16*mm,82*mm], repeatRows=1)
    ct.setStyle(TableStyle([("BACKGROUND",(0,0),(-1,0),colors.HexColor("#17334a")),
        ("TEXTCOLOR",(0,0),(-1,0),colors.white),("GRID",(0,0),(-1,-1),.3,colors.HexColor("#cbd5df")),
        ("FONTSIZE",(0,0),(-1,-1),7),("VALIGN",(0,0),(-1,-1),"TOP"),("PADDING",(0,0),(-1,-1),5)]))
    story += [ct, Spacer(1,5*mm), Paragraph("Calibration diagnostics", styles["Heading2"])]
    cal = [["Mean predicted probability", "Observed event rate"]] + [
        [str(x["mean_predicted"]), str(x["observed_rate"])] for x in report.get("calibration_curve", [])]
    if len(cal) > 1:
        calt = Table(cal, colWidths=[65*mm, 65*mm])
        calt.setStyle(TableStyle([("BACKGROUND",(0,0),(-1,0),colors.HexColor("#17334a")),
            ("TEXTCOLOR",(0,0),(-1,0),colors.white),("GRID",(0,0),(-1,-1),.3,colors.HexColor("#cbd5df")),
            ("FONTSIZE",(0,0),(-1,-1),7),("PADDING",(0,0),(-1,-1),4)]))
        story += [calt, Paragraph("Expected calibration error: " + str(report.get("expected_calibration_error")), styles["SmallMG"])]
    story += [Spacer(1,4*mm), Paragraph("Distribution tests", styles["Heading2"])]
    dist = [["Feature","Test","Statistic","p-value"]] + [
        [x["feature"],x["test"],str(x["statistic"]),str(x["p_value"])]
        for x in report.get("distribution_tests",{}).get("comparisons",[])]
    if len(dist) > 1:
        dt = Table(dist, colWidths=[45*mm,45*mm,30*mm,30*mm], repeatRows=1)
        dt.setStyle(TableStyle([("BACKGROUND",(0,0),(-1,0),colors.HexColor("#17334a")),
            ("TEXTCOLOR",(0,0),(-1,0),colors.white),("GRID",(0,0),(-1,-1),.3,colors.HexColor("#cbd5df")),
            ("FONTSIZE",(0,0),(-1,-1),6),("PADDING",(0,0),(-1,-1),4)]))
        story.append(dt)
    story += [Spacer(1,5*mm), Paragraph("Fairness diagnostics", styles["Heading2"])]
    fair = report.get("fairness", {})
    if fair.get("available"):
        fr = [["Group","N","Selection rate","TPR"]] + [
            [x["group"],str(x["n"]),str(x["selection_rate"]),str(x["true_positive_rate"])]
            for x in fair.get("groups",[])]
        ft = Table(fr, colWidths=[45*mm,20*mm,40*mm,35*mm], repeatRows=1)
        ft.setStyle(TableStyle([("BACKGROUND",(0,0),(-1,0),colors.HexColor("#17334a")),
            ("TEXTCOLOR",(0,0),(-1,0),colors.white),("GRID",(0,0),(-1,-1),.3,colors.HexColor("#cbd5df")),
            ("FONTSIZE",(0,0),(-1,-1),7),("PADDING",(0,0),(-1,-1),4)]))
        story.append(ft)
    else:
        story.append(Paragraph(fair.get("reason","Not assessed"), styles["SmallMG"]))
    story += [Spacer(1,5*mm), Paragraph("Limitations and reviewer considerations", styles["Heading2"])]
    for item in report.get("limitations",[]):
        story.append(Paragraph("• " + item, styles["SmallMG"]))
        story.append(Spacer(1,2*mm))
    doc.build(story)
    return out.getvalue()
