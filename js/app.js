/* ==========================================================================
   APP MAIN CONTROLLER (PURE LIGHT LABORATORY DASHBOARD)
   Synchronized 100% with YSC Final Report (29YMAN00558T) — 8-Step Unified Pipeline
   ========================================================================== */

const App = {
  state: {
    lambda: CONFIG.defaultLambda,      // 5.0
    waterScale: 1.0,
    debris: 0.15,
    powerP: CONFIG.defaultP,           // 2.0 (p >= 1)
    powerQ: CONFIG.defaultQ,           // 2.0 (q >= 1)
    weights: [...CONFIG.defaultWeights], // [0.40, 0.25, 0.20, 0.15]
    isolateOrigin: false,              // True for S3-NF01 (No Feasible Path test)
    startNodeId: "S",                  // Active start node (snapped to graph node)
    pickStartMode: false,              // Interactive map click to move Start S
    clickedLatLon: null,               // Last clicked map coordinate before snapping
    snapDistanceM: 0,
    selectedZoneId: null,
    selectedEdge: null,
    currentScenario: "s2",
    currentWeightPreset: "baseline"
  },

  computedEdges: [],
  routeResults: {},
  topsisData: null,
  solverComparison: [],
  altTable: null,
  acceptanceSuite: [],
  lastExecTimeMs: 0,

  init() {
    MapVisualizer.init(
      "maplibreContainer",
      edge => this.openEdgeInspector(edge),
      zoneId => this.selectShelter(zoneId),
      (lat, lon, explicitNodeId) => this.pickStartFromMap(lat, lon, explicitNodeId)
    );

    if (window.renderMathInElement) {
      window.renderMathInElement(document.body, {
        delimiters: [
          { left: "$$", right: "$$", display: true },
          { left: "$", right: "$", display: false }
        ]
      });
    }

    this.bindEvents();
    this.recomputeAll();
    this.fetchLiveAPIData();
  },

  // Snap clicked map coordinate to the nearest non-shelter graph node (simulation demo)
  pickStartFromMap(lat, lon, explicitNodeId = null) {
    let bestId = explicitNodeId;
    let bestDist = 0;

    if (!bestId) {
      bestDist = Infinity;
      Object.values(MAEHONGSON_NODES).forEach(n => {
        if (n.type === "shelter") return;
        const d = FHEG_Math.haversine(lat, lon, n.lat, n.lon);
        if (d < bestDist) {
          bestDist = d;
          bestId = n.id;
        }
      });
    }

    if (!bestId || !MAEHONGSON_NODES[bestId]) return;
    this.state.startNodeId = bestId;
    this.state.clickedLatLon = explicitNodeId ? null : { lat, lon };
    this.state.snapDistanceM = explicitNodeId ? 0 : bestDist;
    this.state.selectedZoneId = null;

    // Auto-turn off pick mode after selecting so user can click edges/shelters again
    this.state.pickStartMode = false;
    MapVisualizer.setPickStartMode(false);
    const btnPick = document.getElementById("btnPickStart");
    if (btnPick) {
      btnPick.classList.remove("active");
      btnPick.style.background = "";
      btnPick.style.color = "";
      btnPick.style.borderColor = "";
    }

    this.updateStartNodeBanner();
    this.recomputeAll();
  },

  resetStartNode() {
    this.state.startNodeId = "S";
    this.state.clickedLatLon = null;
    this.state.snapDistanceM = 0;
    this.state.selectedZoneId = null;
    this.state.pickStartMode = false;
    MapVisualizer.setPickStartMode(false);
    const btnPick = document.getElementById("btnPickStart");
    if (btnPick) {
      btnPick.classList.remove("active");
      btnPick.style.background = "";
      btnPick.style.color = "";
      btnPick.style.borderColor = "";
    }
    this.updateStartNodeBanner();
    this.recomputeAll();
  },

  updateStartNodeBanner() {
    const el = document.getElementById("activeStartLabel");
    if (!el) return;
    const node = MAEHONGSON_NODES[this.state.startNodeId];
    const lmText = this.altTable?.landmarks?.length ? ` · ALT landmarks: {${this.altTable.landmarks.join(",")}}` : "";
    if (this.state.startNodeId === "S" && !this.state.clickedLatLon) {
      el.textContent = `จุดเริ่มจำลอง: S (${node.z}m MSL)${lmText}`;
    } else if (this.state.clickedLatLon) {
      el.textContent = `จับคู่ใกล้สุด → ${node.id}: ${node.name} (ห่าง ${this.state.snapDistanceM.toFixed(0)} m — Simulation Demo)${lmText}`;
    } else {
      el.textContent = `จุดเริ่มจำลอง: ${node.id}: ${node.name} (${node.z}m MSL)${lmText}`;
    }
  },

  // Unified 8-Step FHEG + ALT/Dijkstra + 6-Step TOPSIS Pipeline (Section 4.2.5)
  recomputeAll() {
    const t0 = performance.now();

    // Step 1: Read Parameters from Controls
    this.state.lambda = parseFloat(document.getElementById("paramLambda").value);
    this.state.waterScale = parseFloat(document.getElementById("paramWater").value);
    this.state.debris = parseFloat(document.getElementById("paramDebris").value);
    this.state.powerP = Math.max(1.0, parseFloat(document.getElementById("paramPowerP").value));
    const qInput = document.getElementById("paramPowerQ");
    this.state.powerQ = qInput ? Math.max(1.0, parseFloat(qInput.value)) : CONFIG.defaultQ;

    const w1 = parseFloat(document.getElementById("weightW1").value);
    const w2 = parseFloat(document.getElementById("weightW2").value);
    const w3 = parseFloat(document.getElementById("weightW3").value);
    const w4 = parseFloat(document.getElementById("weightW4").value);
    this.state.weights = [w1, w2, w3, w4];

    // Update UI numerical badges
    document.getElementById("valLambda").textContent = this.state.lambda.toFixed(2);
    document.getElementById("valWater").textContent = this.state.waterScale.toFixed(2) + "×";
    document.getElementById("valDebris").textContent = this.state.debris.toFixed(2);
    document.getElementById("valPowerP").textContent = this.state.powerP.toFixed(2);
    if (document.getElementById("valPowerQ")) {
      document.getElementById("valPowerQ").textContent = this.state.powerQ.toFixed(2);
    }
    const modelParamsLabel = document.getElementById("activeModelParamsLabel");
    if (modelParamsLabel) {
      modelParamsLabel.textContent = `📐 p=${this.state.powerP.toFixed(1)}, q=${this.state.powerQ.toFixed(1)}, V_max=${CONFIG.vMaxMPerMin.toFixed(0)} m/min`;
    }

    const sumW = w1 + w2 + w3 + w4;
    document.getElementById("valW1").textContent = (w1 / sumW).toFixed(2);
    document.getElementById("valW2").textContent = (w2 / sumW).toFixed(2);
    document.getElementById("valW3").textContent = (w3 / sumW).toFixed(2);
    document.getElementById("valW4").textContent = (w4 / sumW).toFixed(2);

    // Step 2–4: Compute Edge Attributes, Hazard Filter (Eq. 4–5), Speed & Risk (Eq. 6–8), Weight (Eq. 9)
    this.computedEdges = MAEHONGSON_EDGES.map(base => {
      const u = MAEHONGSON_NODES[base.from];
      const v = MAEHONGSON_NODES[base.to];
      const length = FHEG_Math.haversine(u.lat, u.lon, v.lat, v.lon);
      const slope = FHEG_Math.calculateSlope(u.z, v.z, length);

      let he = base.baseDepth * this.state.waterScale;
      let ve = base.baseVelocity * Math.sqrt(this.state.waterScale);
      let De = this.state.debris * (base.floodRisk === "safe" ? 0.0 : (base.floodRisk === "low" ? 0.4 : 1.0));

      // S3-NF01: Severe inundation directly surrounds active Start node (H = 1.76 >= 1.25)
      if (this.state.isolateOrigin && base.from === this.state.startNodeId) {
        he = 0.60;
        ve = 1.60;
        De = 0.50;
      }

      const He = FHEG_Math.calculateHazard(he, ve, De);
      const feasible = FHEG_Math.isFeasible(He, CONFIG.Hc);
      const phi = feasible ? FHEG_Math.hazardAttenuation(He, this.state.powerP, CONFIG.H0, CONFIG.Hc) : 0;
      const baseSpeed = FHEG_Math.toblerSpeed(slope);
      const effectiveSpeed = feasible ? FHEG_Math.effectiveSpeed(slope, He, this.state.powerP) : 0;
      const te = feasible ? FHEG_Math.calculateTravelTime(length, effectiveSpeed) : Infinity;
      const rho = FHEG_Math.calculateRiskRatio(He, this.state.powerQ, CONFIG.Hc);
      const re = feasible ? FHEG_Math.calculateRiskTerm(length, He, this.state.powerQ, CONFIG.Hc) : Infinity;
      const weight = feasible ? FHEG_Math.calculateEdgeWeight(te, re, this.state.lambda) : Infinity;

      return {
        ...base,
        length,
        slope,
        he,
        ve,
        De,
        He,
        feasible,
        phi,
        rho,
        baseSpeed,
        effectiveSpeed,
        te,
        re,
        weight
      };
    });

    // Step 5: Precompute Leak-Free ALT Landmarks (disjoint from active startNodeId & shelters!) & Solve Routes
    const startId = this.state.startNodeId;
    const shelters = ["Z1", "Z2", "Z3", "Z4"];
    this.altTable = GraphSolvers.precomputeALT(MAEHONGSON_NODES, this.computedEdges, [startId, ...shelters], 4);
    this.updateStartNodeBanner();

    this.routeResults = {};
    this.solverComparison = [];

    shelters.forEach(zId => {
      const dijkstra = GraphSolvers.dijkstra(startId, zId, MAEHONGSON_NODES, this.computedEdges);
      const aStar = GraphSolvers.aStar(startId, zId, MAEHONGSON_NODES, this.computedEdges);
      const aStarALT = GraphSolvers.aStarALT(startId, zId, MAEHONGSON_NODES, this.computedEdges, this.altTable);

      let totalDist = 0;
      let totalTime = 0;
      let totalRisk = 0;

      if (aStarALT.path.length > 1) {
        for (let i = 0; i < aStarALT.path.length - 1; i++) {
          const u = aStarALT.path[i];
          const v = aStarALT.path[i + 1];
          const edge = this.computedEdges.find(e => e.from === u && e.to === v);
          if (edge) {
            totalDist += edge.length;
            totalTime += edge.te;
            totalRisk += edge.re;
          }
        }
      }

      const eq8Check = FHEG_Math.checkEq8Bound(totalDist, totalRisk);
      const isFeasible = isFinite(dijkstra.cost);

      this.routeResults[zId] = {
        zoneId: zId,
        name: MAEHONGSON_NODES[zId].name,
        feasible: isFeasible,
        cost: dijkstra.cost,
        path: aStarALT.path,
        distance: totalDist,
        travelTime: totalTime,
        riskTime: totalRisk,
        eq8UpperBoundMin: eq8Check.upperBoundMin,
        eq8Satisfied: isFeasible ? eq8Check.satisfied : true,
        aStarResult: aStar,
        aStarALTResult: aStarALT,
        dijkstraResult: dijkstra
      };

      const diffA1 = (isFinite(aStar.cost) && isFinite(dijkstra.cost))
        ? Math.abs(aStar.cost - dijkstra.cost)
        : (aStar.cost === dijkstra.cost ? 0 : Infinity);
      const diffALT = (isFinite(aStarALT.cost) && isFinite(dijkstra.cost))
        ? Math.abs(aStarALT.cost - dijkstra.cost)
        : (aStarALT.cost === dijkstra.cost ? 0 : Infinity);
      const maxDiff = Math.max(diffA1, diffALT);

      this.solverComparison.push({
        zoneId: zId,
        dijkstraCost: dijkstra.cost,
        aStarCost: aStar.cost,
        altCost: aStarALT.cost,
        diff: maxDiff,
        dijkstraNodes: dijkstra.expandedNodes,
        aStarNodes: aStar.expandedNodes,
        altNodes: aStarALT.expandedNodes,
        eq8Satisfied: isFeasible ? eq8Check.satisfied : true,
        runtime: aStarALT.runtimeMs,
        verified: maxDiff <= CONFIG.toleranceEpsilon && (isFeasible ? eq8Check.satisfied : true)
      });
    });

    // Step 6: Filter Reachable Safe Zones Z_F & Run 6-Step TOPSIS (Eq. 13–16)
    this.topsisData = TOPSIS_Engine.compute(
      shelters,
      MAEHONGSON_NODES,
      this.routeResults,
      this.state.weights,
      startId
    );

    // Step 7: Select Recommended Safe Zone z* (TOPSIS Rank #1) unless user explicitly chose another reachable zone
    const rank1Item = this.topsisData.results.find(r => r.rank === 1);
    if (rank1Item) {
      if (!this.state.selectedZoneId || !this.routeResults[this.state.selectedZoneId]?.feasible) {
        this.state.selectedZoneId = rank1Item.zoneId;
      }
    } else {
      this.state.selectedZoneId = null;
    }

    // Step 8: Run Live Acceptance Test Suite (UT-01 .. NF-01 matching Table 11 of Final Report)
    this.acceptanceSuite = this.runAcceptanceSuite();

    const t1 = performance.now();
    this.lastExecTimeMs = t1 - t0;
    this.renderUI(this.lastExecTimeMs);
  },

  // Live 6-Item Acceptance Test Suite (Table 11 of YSC Final Report)
  runAcceptanceSuite() {
    // UT-01: Single Edge Hand Calculation (L=120m, s=0.02, h=0.40, v=1.0, D=0, p=2, q=2, lam=2)
    const ut = FHEG_Math.evalEdgeSI(120, 0.02, 0.40, 1.0, 0.0, 2.0, 2.0, 2.0);
    const utOk = Math.abs(ut.w - 250.9024155047382) < 1e-6;

    // RT-01 & SW-01: Controlled 3-Route Directed Graph (Table 4 & Appendix ค-1)
    const ctrlEdges = [
      { route: "P1", L: 320, zi: 240.0, zj: 240.0, h: 0.25, v: 0.50, D: 0.10 },
      { route: "P1", L: 330, zi: 240.0, zj: 243.3, h: 0.25, v: 0.70, D: 0.10 },
      { route: "P2", L: 300, zi: 240.0, zj: 246.0, h: 0.20, v: 0.45, D: 0.05 },
      { route: "P2", L: 290, zi: 246.0, zj: 251.8, h: 0.20, v: 0.65, D: 0.05 },
      { route: "P2", L: 290, zi: 251.8, zj: 243.3, h: 0.20, v: 0.35, D: 0.05 },
      { route: "P3", L: 280, zi: 240.0, zj: 256.8, h: 0.10, v: 0.30, D: 0.00 },
      { route: "P3", L: 270, zi: 256.8, zj: 273.0, h: 0.10, v: 0.50, D: 0.02 },
      { route: "P3", L: 280, zi: 273.0, zj: 259.0, h: 0.10, v: 0.50, D: 0.00 },
      { route: "P3", L: 270, zi: 259.0, zj: 243.3, h: 0.10, v: 0.30, D: 0.00 }
    ];
    const totals = { P1: { T: 0, R: 0 }, P2: { T: 0, R: 0 }, P3: { T: 0, R: 0 } };
    ctrlEdges.forEach(ce => {
      const s = (ce.zj - ce.zi) / ce.L;
      const ev = FHEG_Math.evalEdgeSI(ce.L, s, ce.h, ce.v, ce.D, 2.0, 2.0, 0.0);
      totals[ce.route].T += ev.t;
      totals[ce.route].R += ev.r;
    });
    const rtOk = Math.abs(totals.P1.T / 60 - 10.3409504) < 1e-5 &&
                 Math.abs(totals.P2.T / 60 - 10.8884817) < 1e-5 &&
                 Math.abs(totals.P3.T / 60 - 13.6609872) < 1e-5;
    const lam12 = (totals.P2.T - totals.P1.T) / (totals.P1.R - totals.P2.R);
    const lam23 = (totals.P3.T - totals.P2.T) / (totals.P2.R - totals.P3.R);
    const swOk = Math.abs(lam12 - 2.2544472) < 1e-5 && Math.abs(lam23 - 9.8805764) < 1e-5;

    // TP-01: Synthetic 3-Zone TOPSIS Identity Check (Table 5)
    const tp = TOPSIS_Engine.computeMatrix(
      ["Z1", "Z2", "Z3"],
      ["Z1", "Z2", "Z3"],
      [[12.0, 15.0, 600.0, 800.0], [10.5, 10.0, 450.0, 1100.0], [14.0, 24.0, 950.0, 600.0]],
      [0.40, 0.25, 0.20, 0.15]
    );
    const refTP = [0.3847737225326434, 0.36756872665338475, 0.6324312733466152];
    const tpMaxErr = Math.max(...tp.results.map((r, i) => Math.abs(r.closeness - refTP[i])));
    const tpOk = tpMaxErr <= CONFIG.toleranceEpsilon;

    // SP-01: Live A* (h1) & A* ALT vs Dijkstra on Active Graph + Eq. (8) Bound
    const spMaxErr = Math.max(0, ...this.solverComparison.map(s => s.diff));
    const spOk = this.solverComparison.every(s => s.verified);

    // NF-01: Simulated No-Feasible-Path Check (all outgoing edges from S cut at H >= 1.25)
    const blockedEdges = this.computedEdges.map(e => e.from === "S" ? { ...e, feasible: false, weight: Infinity } : e);
    const nfRes = GraphSolvers.dijkstra("S", "Z3", MAEHONGSON_NODES, blockedEdges);
    const nfOk = !isFinite(nfRes.cost) && nfRes.path.length === 0;

    return [
      { id: "UT-01", target: "หนึ่งขอบ (L=120m, s=0.02, H=0.60, λ=2)", measured: `w = ${ut.w.toFixed(3)} s (t=${ut.t.toFixed(3)}s, r=${ut.r.toFixed(3)}s)`, pass: utOk },
      { id: "RT-01", target: "ผลรวมกราฟควบคุม P₁–P₃ (ตารางที่ 4)", measured: `T=(${(totals.P1.T/60).toFixed(3)}, ${(totals.P2.T/60).toFixed(3)}, ${(totals.P3.T/60).toFixed(3)}) min`, pass: rtOk },
      { id: "SW-01", target: "จุดเปลี่ยนเส้นทางเชิงวิเคราะห์ λ* (สมการ 17)", measured: `λ*₁₂ = ${lam12.toFixed(4)}, λ*₂₃ = ${lam23.toFixed(4)}`, pass: swOk },
      { id: "TP-01", target: "TOPSIS 3 ทางเลือก (ตารางที่ 5)", measured: `ΔC = ${tpMaxErr.toExponential(2)} ≤ 10⁻⁶ (Z₃ #1)`, pass: tpOk },
      { id: "SP-01", target: "A* (h₁) & A* ALT เทียบ Dijkstra + ขอบเขตสมการ (8)", measured: `max |ΔC| = ${spMaxErr.toExponential(2)} (ทุกจุดอพยพ)`, pass: spOk },
      { id: "NF-01", target: "กรณีไม่มีเส้นทางที่เป็นไปได้ (H ≥ 1.25)", measured: nfOk ? "คืนค่า NO FEASIBLE PATH (ไม่สร้างเส้นทางเทียม)" : "FAIL", pass: nfOk }
    ];
  },

  renderUI(execTimeMs) {
    const feasibleCount = this.computedEdges.filter(e => e.feasible).length;
    const bestRoute = this.state.selectedZoneId ? this.routeResults[this.state.selectedZoneId] : null;
    const rank1Item = this.topsisData?.results?.find(r => r.rank === 1);
    const allVerified = this.solverComparison.every(s => s.verified);

    LiveComputeAnim.updateKPIs(
      execTimeMs,
      feasibleCount,
      bestRoute?.cost,
      rank1Item,
      this.state.selectedZoneId,
      this.routeResults,
      allVerified
    );

    MapVisualizer.renderNetwork(
      MAEHONGSON_NODES,
      this.computedEdges,
      this.topsisData,
      this.state.selectedZoneId,
      this.routeResults,
      this.state.startNodeId,
      this.state.clickedLatLon
    );

    this.renderRouteTable();
    this.renderTOPSISTables();
    this.renderVerificationTable();

    ChartVisualizer.renderSwitching("switchingChart", this.routeResults, this.state.lambda);
    ChartVisualizer.renderSensitivity("sensitivityFloodChart", "attenuationChart", this.state.powerP, this.state.debris);

    const statusEl = document.getElementById("topsisFeasibleBanner");
    if (statusEl && window.renderMathInElement) {
      window.renderMathInElement(statusEl, {
        delimiters: [
          { left: "$$", right: "$$", display: true },
          { left: "$", right: "$", display: false }
        ]
      });
    }
  },

  renderRouteTable() {
    const tbody = document.getElementById("routeTableBody");
    if (!tbody) return;
    tbody.innerHTML = "";

    const rank1Id = this.topsisData?.results?.find(t => t.rank === 1)?.zoneId;
    const sorted = Object.values(this.routeResults).sort((a, b) => {
      if (a.feasible !== b.feasible) return a.feasible ? -1 : 1;
      const ra = this.topsisData?.results?.find(t => t.zoneId === a.zoneId)?.rank || 99;
      const rb = this.topsisData?.results?.find(t => t.zoneId === b.zoneId)?.rank || 99;
      return ra - rb;
    });

    sorted.forEach(r => {
      const tr = document.createElement("tr");
      const isSelected = this.state.selectedZoneId === r.zoneId && r.feasible;
      if (isSelected) tr.className = "selected-row";

      const topsis = this.topsisData?.results?.find(t => t.zoneId === r.zoneId);
      let statusBadge = '<span class="badge badge-red">NO FEASIBLE PATH</span>';
      if (r.feasible) {
        if (r.zoneId === rank1Id) {
          statusBadge = '<span class="badge badge-cyan">TOPSIS #1 (z*)</span>';
        } else {
          statusBadge = '<span class="badge badge-green">FEASIBLE</span>';
        }
      }

      tr.innerHTML = `
        <td><strong>${r.zoneId}</strong></td>
        <td style="font-family:inherit;">${r.name}</td>
        <td>${r.feasible ? r.distance.toFixed(0) + " m" : "—"}</td>
        <td>${r.feasible ? r.travelTime.toFixed(2) + " min" : "—"}</td>
        <td>${r.feasible ? `${r.riskTime.toFixed(3)} min-eq <span style="color:var(--ink-muted);font-size:10.5px;">(&lt;${r.eq8UpperBoundMin.toFixed(2)})</span>` : "—"}</td>
        <td><strong>${r.feasible ? r.cost.toFixed(2) : "∞"}</strong></td>
        <td>${topsis ? topsis.closeness.toFixed(4) + ` (#${topsis.rank})` : '<span style="color:#dc2626;">Filtered (∉ Z_F)</span>'}</td>
        <td>${statusBadge}</td>
      `;

      tr.style.cursor = r.feasible ? "pointer" : "default";
      tr.onclick = () => {
        if (r.feasible) this.selectShelter(r.zoneId);
      };
      tbody.appendChild(tr);
    });
  },

  renderTOPSISTables() {
    const rawBody = document.getElementById("topsisRawBody");
    const normBody = document.getElementById("topsisNormWeightedBody");
    const resBody = document.getElementById("topsisResultBody");
    const statusEl = document.getElementById("topsisFeasibleBanner");
    if (!rawBody || !resBody || !this.topsisData) return;

    const td = this.topsisData;
    if (statusEl) {
      const zfText = td.feasibleIds.length > 0 ? `{${td.feasibleIds.join(", ")}}` : "∅ (ไม่มีจุดอพยพที่เข้าถึงได้)";
      const cutText = td.unreachableIds.length > 0 ? ` | ตัดออกก่อนคำนวณ: {${td.unreachableIds.join(", ")}}` : " | เข้าถึงได้ครบทุกจุด";
      statusEl.innerHTML = `<strong>Reachable Set $Z_F$ (Eq. 13):</strong> ${zfText}${cutText} · <strong>Weights ω:</strong> (${td.weights.map(w => w.toFixed(2)).join(", ")})`;
    }

    rawBody.innerHTML = "";
    resBody.innerHTML = "";
    if (normBody) normBody.innerHTML = "";

    td.allResults.forEach(t => {
      const signedElev = (typeof t.signedElev === "number") ? t.signedElev : t.raw[1];
      const elevStr = `${signedElev >= 0 ? "+" : ""}${signedElev.toFixed(1)} m`;
      const floorNote = t.elevClamped ? ` <span style="color:#d97706;font-size:10px;">(norm ≥ 0.1)</span>` : "";
      const rawTr = document.createElement("tr");
      rawTr.innerHTML = `
        <td><strong>${t.zoneId}</strong> (${MAEHONGSON_NODES[t.zoneId].name.split(" ")[0]})</td>
        <td>${t.feasible ? t.raw[0].toFixed(2) : '<span style="color:#dc2626;font-weight:700;">∞ (Unreachable)</span>'}</td>
        <td>${elevStr}${floorNote} <span style="color:var(--ink-muted);font-size:10.5px;">(${MAEHONGSON_NODES[t.zoneId].z} MSL)</span></td>
        <td>${t.raw[2].toLocaleString()} m</td>
        <td>${t.raw[3].toLocaleString()} คน</td>
      `;
      rawBody.appendChild(rawTr);

      if (normBody && t.feasible) {
        const nwTr = document.createElement("tr");
        nwTr.innerHTML = `
          <td><strong>${t.zoneId}</strong></td>
          <td>${t.norm[0].toFixed(4)} / <strong>${t.weighted[0].toFixed(4)}</strong></td>
          <td>${t.norm[1].toFixed(4)} / <strong>${t.weighted[1].toFixed(4)}</strong></td>
          <td>${t.norm[2].toFixed(4)} / <strong>${t.weighted[2].toFixed(4)}</strong></td>
          <td>${t.norm[3].toFixed(4)} / <strong>${t.weighted[3].toFixed(4)}</strong></td>
        `;
        normBody.appendChild(nwTr);
      }

      const resTr = document.createElement("tr");
      if (t.feasible) {
        resTr.innerHTML = `
          <td><strong>${t.zoneId}</strong></td>
          <td>${t.dPlus.toFixed(4)}</td>
          <td>${t.dMinus.toFixed(4)}</td>
          <td><strong style="color:var(--cyan-primary);">${t.closeness.toFixed(4)}</strong></td>
          <td><span class="badge ${t.rank === 1 ? "badge-cyan" : "badge-green"}">RANK #${t.rank}</span></td>
        `;
      } else {
        resTr.innerHTML = `
          <td><strong>${t.zoneId}</strong></td>
          <td>—</td>
          <td>—</td>
          <td>—</td>
          <td><span class="badge badge-red">FILTERED (∉ Z_F)</span></td>
        `;
      }
      resBody.appendChild(resTr);
    });

    // Append A+ and A- ideal solution rows in Weighted table
    if (normBody && td.idealPlus.length === 4) {
      const trPos = document.createElement("tr");
      trPos.style.background = "#f0f9ff";
      trPos.innerHTML = `
        <td><strong>A⁺ (Ideal+)</strong></td>
        <td><strong>${td.idealPlus[0].toFixed(4)}</strong> (min)</td>
        <td><strong>${td.idealPlus[1].toFixed(4)}</strong> (max)</td>
        <td><strong>${td.idealPlus[2].toFixed(4)}</strong> (max)</td>
        <td><strong>${td.idealPlus[3].toFixed(4)}</strong> (max)</td>
      `;
      const trNeg = document.createElement("tr");
      trNeg.style.background = "#fef2f2";
      trNeg.innerHTML = `
        <td><strong>A⁻ (Ideal−)</strong></td>
        <td><strong>${td.idealMinus[0].toFixed(4)}</strong> (max)</td>
        <td><strong>${td.idealMinus[1].toFixed(4)}</strong> (min)</td>
        <td><strong>${td.idealMinus[2].toFixed(4)}</strong> (min)</td>
        <td><strong>${td.idealMinus[3].toFixed(4)}</strong> (min)</td>
      `;
      normBody.appendChild(trPos);
      normBody.appendChild(trNeg);
    }
  },

  renderVerificationTable() {
    const tbody = document.getElementById("solverVerifyBody");
    if (!tbody) return;
    tbody.innerHTML = "";

    let allPassed = true;
    let maxError = 0;
    let totalDijkNodes = 0;
    let totalAltNodes = 0;

    this.solverComparison.forEach(s => {
      if (!s.verified) allPassed = false;
      if (isFinite(s.diff) && s.diff > maxError) maxError = s.diff;
      totalDijkNodes += s.dijkstraNodes;
      totalAltNodes += s.altNodes;

      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td><strong>${s.zoneId}</strong></td>
        <td>${isFinite(s.dijkstraCost) ? s.dijkstraCost.toFixed(6) : "∞ (No Path)"}</td>
        <td>${isFinite(s.aStarCost) ? s.aStarCost.toFixed(6) : "∞ (No Path)"}</td>
        <td>${isFinite(s.altCost) ? s.altCost.toFixed(6) : "∞ (No Path)"}</td>
        <td>${s.diff.toExponential(2)}</td>
        <td>${s.dijkstraNodes} / ${s.aStarNodes} / <strong>${s.altNodes}</strong></td>
        <td>${s.eq8Satisfied ? '<span class="badge badge-green">R &lt; L/Vmax</span>' : '<span class="badge badge-red">FAIL</span>'}</td>
        <td>${s.verified ? '<span class="badge badge-green">PASS</span>' : '<span class="badge badge-red">FAIL</span>'}</td>
      `;
      tbody.appendChild(tr);
    });

    const nodeSavedPct = totalDijkNodes > 0 ? ((1 - totalAltNodes / totalDijkNodes) * 100) : 0;
    const badgeEl = document.getElementById("verifyOverallBadge");
    if (badgeEl) {
      badgeEl.textContent = allPassed ? "PASS (100%)" : "FAIL";
      badgeEl.style.color = allPassed ? "var(--green-primary)" : "var(--red-primary)";
    }
    const errEl = document.getElementById("verifyMaxError");
    if (errEl) errEl.textContent = maxError.toExponential(2);

    const altEl = document.getElementById("verifyAltPruning");
    if (altEl) {
      altEl.textContent = `${nodeSavedPct >= 0 ? "−" : "+"}${Math.abs(nodeSavedPct).toFixed(1)}% Nodes (${totalAltNodes}/${totalDijkNodes})`;
    }

    // Render Live 6-Item Acceptance Test Suite (Table 11 of Report)
    const accBody = document.getElementById("acceptanceSuiteBody");
    if (accBody) {
      accBody.innerHTML = "";
      this.acceptanceSuite.forEach(item => {
        const tr = document.createElement("tr");
        tr.innerHTML = `
          <td><strong>${item.id}</strong></td>
          <td style="font-family:inherit;">${item.target}</td>
          <td>${item.measured}</td>
          <td>${item.pass ? '<span class="badge badge-green">PASS</span>' : '<span class="badge badge-red">FAIL</span>'}</td>
        `;
        accBody.appendChild(tr);
      });
    }
  },

  selectShelter(zoneId) {
    if (this.routeResults[zoneId]?.feasible) {
      this.state.selectedZoneId = zoneId;
      MapVisualizer.renderNetwork(
        MAEHONGSON_NODES,
        this.computedEdges,
        this.topsisData,
        this.state.selectedZoneId,
        this.routeResults,
        this.state.startNodeId,
        this.state.clickedLatLon
      );
      this.renderRouteTable();
      LiveComputeAnim.updateKPIs(
        this.lastExecTimeMs,
        this.computedEdges.filter(e => e.feasible).length,
        this.routeResults[zoneId].cost,
        this.topsisData?.results?.find(r => r.rank === 1),
        this.state.selectedZoneId,
        this.routeResults,
        this.solverComparison.every(s => s.verified)
      );
    }
  },

  openEdgeInspector(edge) {
    this.state.selectedEdge = edge;
    document.getElementById("inspectEdgeId").textContent = edge.id;
    document.getElementById("inspectFrom").textContent = `${edge.from} (${MAEHONGSON_NODES[edge.from].name})`;
    document.getElementById("inspectTo").textContent = `${edge.to} (${MAEHONGSON_NODES[edge.to].name})`;
    document.getElementById("inspectLength").textContent = `${edge.length.toFixed(1)} m`;
    document.getElementById("inspectElevation").textContent = `${MAEHONGSON_NODES[edge.from].z.toFixed(1)}m → ${MAEHONGSON_NODES[edge.to].z.toFixed(1)}m`;
    document.getElementById("inspectSlope").textContent = `${(edge.slope * 100).toFixed(2)}%`;

    document.getElementById("inspectDepth").textContent = `${edge.he.toFixed(2)} m`;
    document.getElementById("inspectVelocity").textContent = `${edge.ve.toFixed(2)} m/s`;
    document.getElementById("inspectDebris").textContent = edge.De.toFixed(2);
    document.getElementById("inspectHazard").textContent = edge.He.toFixed(4);

    const badge = document.getElementById("inspectFeasibleBadge");
    if (edge.feasible) {
      badge.className = "badge badge-green";
      badge.textContent = "FEASIBLE (H < 1.25)";
    } else {
      badge.className = "badge badge-red";
      badge.textContent = "CUTOFF (H ≥ 1.25)";
    }

    const eq8Upper = edge.length / CONFIG.vMaxMPerMin;
    const calcText = `[Step 1: Topography & Slope — Eq. (3)]
  s_e = (z_j - z_i) / L_e = (${MAEHONGSON_NODES[edge.to].z.toFixed(1)} - ${MAEHONGSON_NODES[edge.from].z.toFixed(1)}) / ${edge.length.toFixed(1)} = ${edge.slope.toFixed(4)} (${(edge.slope * 100).toFixed(2)}%)

[Step 2: Flood Hazard Rating — Eq. (4)–(5)]
  H_e = h_e · (v_e + 0.5) + D_e
      = ${edge.he.toFixed(2)} · (${edge.ve.toFixed(2)} + 0.50) + ${edge.De.toFixed(2)} = ${edge.He.toFixed(4)}
  Filter: H_e ${edge.feasible ? "<" : "≥"} 1.25  ==>  ${edge.feasible ? "INCLUDED IN E_F" : "CUTOFF (w_e = ∞)"}

[Step 3: Tobler Speed & Attenuation — Eq. (6)–(7), p = ${this.state.powerP.toFixed(2)}]
  V_T(s_e)  = (6/3.6) · exp(-3.5|s_e + 0.05|) = ${(edge.baseSpeed / 60).toFixed(4)} m/s (${edge.baseSpeed.toFixed(2)} m/min)
  φ_p(H_e)  = ${edge.phi.toFixed(4)}
  u_e       = V_T · φ_p = ${(edge.effectiveSpeed / 60).toFixed(4)} m/s (${edge.effectiveSpeed.toFixed(2)} m/min)

[Step 4: Travel Time, Eq. (8) Risk & Eq. (9) Weight (q = ${this.state.powerQ.toFixed(2)}, λ = ${this.state.lambda.toFixed(2)})]
  t_e = L_e / u_e = ${isFinite(edge.te) ? `${edge.te.toFixed(4)} min (${(edge.te * 60).toFixed(2)} s)` : "∞"}
  ρ_q = (H_e / 1.25)^${this.state.powerQ.toFixed(2)} = ${edge.rho.toFixed(4)}
  r_e = (L_e / V_max) · ρ_q = ${isFinite(edge.re) ? `${edge.re.toFixed(4)} min-eq  [Eq. 8 Bound: < ${eq8Upper.toFixed(4)} OK]` : "∞"}
  w_e = t_e + λ · r_e = ${isFinite(edge.weight) ? `${edge.weight.toFixed(4)} min-eq` : "∞"}`;

    document.getElementById("inspectCalcText").textContent = calcText;
    document.getElementById("modalEdgeInspector").classList.add("open");
  },

  async fetchLiveAPIData() {
    try {
      const floodUrl = `${CONFIG.apis.flood}?latitude=${CONFIG.studyArea.lat}&longitude=${CONFIG.studyArea.lon}&daily=river_discharge&forecast_days=1`;
      const floodRes = await fetch(floodUrl).then(r => r.json()).catch(() => null);
      if (floodRes?.daily?.river_discharge?.[0]) {
        const discharge = floodRes.daily.river_discharge[0];
        document.getElementById("kpiPaiFlow").textContent = `${discharge.toFixed(1)} m³/s`;
      }
    } catch (err) {
      console.warn("Live API ingestion fallback:", err);
    }
  },

  applyWeightPreset(presetKey) {
    const preset = CONFIG.weightPresets[presetKey];
    if (!preset) return;
    this.state.currentWeightPreset = presetKey;
    const [w1, w2, w3, w4] = preset.weights;
    document.getElementById("weightW1").value = w1;
    document.getElementById("weightW2").value = w2;
    document.getElementById("weightW3").value = w3;
    document.getElementById("weightW4").value = w4;
    document.querySelectorAll(".weight-preset-btn").forEach(b => {
      b.classList.toggle("active", b.dataset.wpreset === presetKey);
    });
    // Reset selectedZoneId so UI immediately reflects Rank-Flip to new z*!
    this.state.selectedZoneId = null;
    this.recomputeAll();
  },

  bindEvents() {
    // Scenario Preset Buttons (S1, S2, S3, S3-NF01)
    document.querySelectorAll(".preset-btn-chip").forEach(btn => {
      btn.addEventListener("click", () => {
        document.querySelectorAll(".preset-btn-chip").forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        const p = btn.dataset.preset;
        this.state.currentScenario = p;
        this.state.isolateOrigin = false;
        this.state.selectedZoneId = null;

        if (p === "s1") {
          document.getElementById("paramLambda").value = 2.0;
          document.getElementById("paramWater").value = 0.60;
          document.getElementById("paramDebris").value = 0.05;
        } else if (p === "s2") {
          document.getElementById("paramLambda").value = 5.0;
          document.getElementById("paramWater").value = 1.00;
          document.getElementById("paramDebris").value = 0.15;
        } else if (p === "s3") {
          document.getElementById("paramLambda").value = 5.0;
          document.getElementById("paramWater").value = 1.65;
          document.getElementById("paramDebris").value = 0.40;
        } else if (p === "s3_nf01") {
          document.getElementById("paramLambda").value = 5.0;
          document.getElementById("paramWater").value = 2.00;
          document.getElementById("paramDebris").value = 0.60;
          this.state.isolateOrigin = true;
        }
        this.recomputeAll();
      });
    });

    // TOPSIS Weight Policy Preset Buttons (Rank-Flip Sensitivity Demo)
    document.querySelectorAll(".weight-preset-btn").forEach(btn => {
      btn.addEventListener("click", () => this.applyWeightPreset(btn.dataset.wpreset));
    });

    // Zone Filter Pills
    document.getElementById("pillRedZone").addEventListener("click", function() {
      const active = MapVisualizer.toggleZone("red");
      this.classList.toggle("active", active);
    });
    document.getElementById("pillYellowZone").addEventListener("click", function() {
      const active = MapVisualizer.toggleZone("yellow");
      this.classList.toggle("active", active);
    });
    document.getElementById("pillGreenZone").addEventListener("click", function() {
      const active = MapVisualizer.toggleZone("green");
      this.classList.toggle("active", active);
    });

    // 3D Camera Presets & Layer Switcher
    const camButtons = document.querySelectorAll(".cam-preset-btn");
    camButtons.forEach(btn => {
      btn.addEventListener("click", () => {
        camButtons.forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        MapVisualizer.set3DCameraMode(btn.dataset.cam);
      });
    });

    const layerSelect = document.getElementById("mapLayerSelect");
    if (layerSelect) {
      layerSelect.addEventListener("change", e => MapVisualizer.switchTileLayer(e.target.value));
    }

    const terrainSlider = document.getElementById("paramTerrainExaggeration");
    if (terrainSlider) {
      terrainSlider.addEventListener("input", e => {
        document.getElementById("valTerrainExaggeration").textContent = `${parseFloat(e.target.value).toFixed(1)}x`;
        MapVisualizer.setTerrainExaggeration(e.target.value);
      });
    }

    document.getElementById("btnResetMap").addEventListener("click", () => MapVisualizer.resetCenter());

    // Interactive Start Point Picker toggle & Reset
    const btnPickStart = document.getElementById("btnPickStart");
    if (btnPickStart) {
      btnPickStart.addEventListener("click", () => {
        this.state.pickStartMode = !this.state.pickStartMode;
        MapVisualizer.setPickStartMode(this.state.pickStartMode);
        btnPickStart.classList.toggle("active", this.state.pickStartMode);
        if (this.state.pickStartMode) {
          btnPickStart.style.background = "#d97706";
          btnPickStart.style.color = "#ffffff";
          btnPickStart.style.borderColor = "#d97706";
        } else {
          btnPickStart.style.background = "";
          btnPickStart.style.color = "";
          btnPickStart.style.borderColor = "";
        }
        MapVisualizer.renderNetwork(
          MAEHONGSON_NODES,
          this.computedEdges,
          this.topsisData,
          this.state.selectedZoneId,
          this.routeResults,
          this.state.startNodeId,
          this.state.clickedLatLon
        );
      });
    }
    const btnResetStart = document.getElementById("btnResetStart");
    if (btnResetStart) {
      btnResetStart.addEventListener("click", () => this.resetStartNode());
    }

    // Simulation Button (uses ALT exploration history!)
    document.getElementById("btnSimulateSolver").addEventListener("click", () => {
      if (this.state.selectedZoneId && this.routeResults[this.state.selectedZoneId]?.aStarALTResult) {
        LiveComputeAnim.simulateSearch(
          MapVisualizer,
          this.routeResults[this.state.selectedZoneId].aStarALTResult,
          MAEHONGSON_NODES
        );
      }
    });

    // Settings Drawer Controls
    const drawerSettings = document.getElementById("drawerSettings");
    document.getElementById("btnOpenSettings").onclick = () => drawerSettings.classList.add("open");
    document.getElementById("btnCloseSettings").onclick = () => drawerSettings.classList.remove("open");
    document.getElementById("btnApplySettings").onclick = () => {
      this.recomputeAll();
      drawerSettings.classList.remove("open");
    };

    ["paramLambda", "paramWater", "paramDebris", "paramPowerP", "paramPowerQ", "weightW1", "weightW2", "weightW3", "weightW4"].forEach(id => {
      const el = document.getElementById(id);
      if (el) {
        el.addEventListener("input", () => {
          if (id === "paramWater" || id === "paramDebris") this.state.isolateOrigin = false;
          if (id.startsWith("weightW")) {
            this.state.currentWeightPreset = null;
            document.querySelectorAll(".weight-preset-btn").forEach(b => b.classList.remove("active"));
          }
          this.recomputeAll();
        });
      }
    });

    // Math Proofs Drawer
    const drawerMath = document.getElementById("drawerMathProofs");
    document.getElementById("btnOpenMathDrawer").onclick = () => drawerMath.classList.add("open");
    document.getElementById("btnCloseMathDrawer").onclick = () => drawerMath.classList.remove("open");

    // Modal Events
    const modalGuide = document.getElementById("modalGuide");
    if (modalGuide) {
      document.getElementById("btnOpenGuide").onclick = () => modalGuide.classList.add("open");
      document.getElementById("btnCloseGuide").onclick = () => modalGuide.classList.remove("open");
      document.getElementById("btnCloseGuideBottom").onclick = () => modalGuide.classList.remove("open");
    }

    const modalSources = document.getElementById("modalDataSources");
    document.getElementById("btnDataSources").onclick = () => modalSources.classList.add("open");
    document.getElementById("btnCloseSources").onclick = () => modalSources.classList.remove("open");
    document.getElementById("btnCloseSourcesBottom").onclick = () => modalSources.classList.remove("open");

    const modalInspector = document.getElementById("modalEdgeInspector");
    document.getElementById("btnCloseInspector").onclick = () => modalInspector.classList.remove("open");
    document.getElementById("btnCloseInspectorBottom").onclick = () => modalInspector.classList.remove("open");

    // Exporter
    document.getElementById("btnExportData").onclick = () => {
      ResearchExporter.exportEvidence(
        this.computedEdges,
        this.routeResults,
        this.topsisData,
        this.solverComparison,
        this.acceptanceSuite,
        this.state
      );
    };

    // Deck Tabs
    document.querySelectorAll(".deck-tab-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        document.querySelectorAll(".deck-tab-btn").forEach(b => b.classList.remove("active"));
        document.querySelectorAll(".deck-pane-content").forEach(c => c.classList.remove("active"));

        btn.classList.add("active");
        const tabId = btn.dataset.tab;
        document.getElementById(tabId).classList.add("active");

        ChartVisualizer.resizeAll();
      });
    });
  }
};

window.addEventListener("DOMContentLoaded", () => {
  App.init();
});
