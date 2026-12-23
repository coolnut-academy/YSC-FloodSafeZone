/* ==========================================================================
   LIVE COMPUTATION ANIMATION & 3D SEARCH FLOW SIMULATION
   ========================================================================== */

const LiveComputeAnim = {
  isSimulating: false,

  // Update Top KPI Cards (supports NO FEASIBLE PATH & ALT = A* = Dijkstra status)
  updateKPIs(execTimeMs, feasibleCount, optimalCost, topsisRank1Item, selectedZoneId, routeResults, allSolversVerified = true) {
    const elZone = document.getElementById("kpiSelectedZone");
    const elEta = document.getElementById("kpiEta");
    const elVerified = document.getElementById("kpiVerified");

    const activeRoute = selectedZoneId ? routeResults[selectedZoneId] : null;

    if (elZone) {
      if (activeRoute && activeRoute.feasible) {
        const rankSuffix = topsisRank1Item && topsisRank1Item.zoneId === activeRoute.zoneId
          ? ` (TOPSIS #1)`
          : "";
        elZone.textContent = `${activeRoute.zoneId}: ${activeRoute.name.split(" ")[0]}${rankSuffix}`;
        elZone.style.color = "var(--cyan-primary)";
      } else {
        elZone.textContent = "NO FEASIBLE PATH";
        elZone.style.color = "var(--red-primary)";
      }
    }

    if (elEta) {
      if (activeRoute && activeRoute.feasible) {
        elEta.textContent = `${activeRoute.travelTime.toFixed(2)} min`;
        elEta.style.color = "var(--green-primary)";
      } else {
        elEta.textContent = "ไม่พบเส้นทาง (Z_F = ∅)";
        elEta.style.color = "var(--red-primary)";
      }
    }

    if (elVerified) {
      elVerified.textContent = allSolversVerified
        ? `ALT = A* = Dijkstra (${execTimeMs.toFixed(2)} ms)`
        : `MISMATCH DETECTED`;
      elVerified.style.color = allSolversVerified ? "var(--purple-primary)" : "var(--red-primary)";
    }
  },

  // Animate node expansion step-by-step on 3D Map
  async simulateSearch(mapVisualizer, solverResult, nodes) {
    if (this.isSimulating || !solverResult || !solverResult.history || !mapVisualizer.map) return;
    this.isSimulating = true;

    const btn = document.getElementById("btnSimulateSolver");
    if (btn) {
      btn.innerHTML = `<span>⏳ Exploring 3D Graph (ALT)...</span>`;
      btn.disabled = true;
    }

    const simFeatures = [];
    const source = mapVisualizer.map.getSource("solver-sim-source");

    for (let i = 0; i < solverResult.history.length; i++) {
      const step = solverResult.history[i];
      const node = nodes[step.node];
      if (!node) continue;

      simFeatures.push({
        type: "Feature",
        geometry: {
          type: "Point",
          coordinates: [node.lon, node.lat]
        },
        properties: { step: step.step, node: step.node }
      });

      if (source) {
        source.setData({ type: "FeatureCollection", features: [...simFeatures] });
      }

      await new Promise(r => setTimeout(r, 110));
    }

    await new Promise(r => setTimeout(r, 600));

    if (source) {
      source.setData({ type: "FeatureCollection", features: [] });
    }

    if (btn) {
      btn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="5 3 19 12 5 21 5 3"></polygon></svg> Simulate Search Flow`;
      btn.disabled = false;
    }

    this.isSimulating = false;
  }
};
