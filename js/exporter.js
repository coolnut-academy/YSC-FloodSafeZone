/* ==========================================================================
   EVIDENCE & AUDIT EXPORTER (JSON & CSV — REPORT-SYNCED)
   ========================================================================== */

const ResearchExporter = {
  exportEvidence(computedEdges, routeResults, topsisData, solverComparison, acceptanceSuite, currentParams) {
    const researchPackage = {
      project: "Flood Safe Zone (FSZ) — FHEG Mathematical Graph Model (YSC 29: 29YMAN00558T)",
      academicYear: 2569,
      caseStudy: "Mae Hong Son Municipality, Thailand (Synthetic Proof-of-Model Scenarios)",
      constants: {
        Hc: CONFIG.Hc,
        H0: CONFIG.H0,
        vMaxMPerSec: CONFIG.vMaxMPerSec,
        vMaxMPerMin: CONFIG.vMaxMPerMin,
        toleranceEpsilon: CONFIG.toleranceEpsilon
      },
      generatedAt: new Date().toISOString(),
      parameters: currentParams,
      nodes: MAEHONGSON_NODES,
      edges: computedEdges,
      routes: routeResults,
      topsis: topsisData,
      solverVerification: solverComparison,
      acceptanceSuite: acceptanceSuite
    };

    // 1. Download JSON Research Package
    const jsonStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(researchPackage, null, 2));
    const jsonLink = document.createElement("a");
    jsonLink.setAttribute("href", jsonStr);
    jsonLink.setAttribute("download", `fsz_fheg_evidence_29YMAN00558T_${Date.now()}.json`);
    document.body.appendChild(jsonLink);
    jsonLink.click();
    jsonLink.remove();

    // 2. Download CSV Edge Audit Table (with Eq. 8 bound verification)
    let csv = "data:text/csv;charset=utf-8,";
    csv += "Edge_ID,From,To,Length_m,Slope_pct,Depth_m,Velocity_ms,Debris,Hazard_H,Feasible,Atten_phi,Speed_m_min,TravelTime_min,Risk_min_eq,Eq8_UpperBound_min,Weight_w_min_eq\n";
    computedEdges.forEach(e => {
      const upperMin = e.length / CONFIG.vMaxMPerMin;
      csv += `${e.id},${e.from},${e.to},${e.length.toFixed(1)},${(e.slope * 100).toFixed(2)},${e.he.toFixed(2)},${e.ve.toFixed(2)},${e.De.toFixed(2)},${e.He.toFixed(4)},${e.feasible},${e.phi.toFixed(4)},${e.effectiveSpeed.toFixed(2)},${isFinite(e.te) ? e.te.toFixed(4) : "Inf"},${isFinite(e.re) ? e.re.toFixed(4) : "Inf"},${upperMin.toFixed(4)},${isFinite(e.weight) ? e.weight.toFixed(4) : "Inf"}\n`;
    });

    const csvLink = document.createElement("a");
    csvLink.setAttribute("href", encodeURI(csv));
    csvLink.setAttribute("download", `fsz_edge_audit_29YMAN00558T_${Date.now()}.csv`);
    document.body.appendChild(csvLink);
    csvLink.click();
    csvLink.remove();
  }
};
