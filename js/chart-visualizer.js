/* ==========================================================================
   CHART VISUALIZER (PURE LIGHT THEME — ROUTE SWITCHING & SENSITIVITY)
   Synchronized with YSC Final Report (Fig. 1, Fig. 6, Fig. 7)
   ========================================================================== */

const ChartVisualizer = {
  charts: {
    switching: null,
    sensitivityFlood: null,
    attenuation: null
  },

  // Inline Chart.js plugin to draw a clean vertical reference line at active lambda
  _verticalLinePlugin(targetValue, labelText) {
    return {
      id: "activeLambdaLine",
      afterDatasetsDraw(chart) {
        const { ctx, chartArea, scales } = chart;
        if (!scales.x || !chartArea) return;
        const xPos = scales.x.getPixelForValue(targetValue);
        if (!isFinite(xPos) || xPos < chartArea.left || xPos > chartArea.right) return;
        ctx.save();
        ctx.beginPath();
        ctx.setLineDash([5, 4]);
        ctx.strokeStyle = "#475569";
        ctx.lineWidth = 1.5;
        ctx.moveTo(xPos, chartArea.top);
        ctx.lineTo(xPos, chartArea.bottom);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = "#ffffff";
        ctx.strokeStyle = "#cbd5e1";
        ctx.lineWidth = 1;
        const boxW = 54, boxH = 20;
        const bx = Math.min(xPos + 6, chartArea.right - boxW - 4);
        const by = chartArea.top + 8;
        ctx.fillRect(bx, by, boxW, boxH);
        ctx.strokeRect(bx, by, boxW, boxH);
        ctx.fillStyle = "#0f172a";
        ctx.font = "600 11px Inter, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(labelText, bx + boxW / 2, by + boxH / 2);
        ctx.restore();
      }
    };
  },

  // 1. Generalized Path Cost W_lambda(P) vs lambda (min-eq)
  renderSwitching(canvasId, routeResults, currentLambda) {
    const ctx = document.getElementById(canvasId)?.getContext("2d");
    if (!ctx) return;

    const lambdaRange = [];
    for (let l = 0; l <= 20; l += 1) lambdaRange.push(l);

    const palette = {
      Z1: "#1f77b4",
      Z2: "#0f766e",
      Z3: "#7c3aed",
      Z4: "#d97706"
    };

    const datasets = Object.values(routeResults).map(r => ({
      label: `${r.zoneId}: ${r.name.split(" ")[0]}${r.feasible ? "" : " (Blocked)"}`,
      data: lambdaRange.map(l => r.feasible ? (r.travelTime + l * r.riskTime) : null),
      borderColor: palette[r.zoneId] || "#0284c7",
      backgroundColor: palette[r.zoneId] || "#0284c7",
      borderWidth: 2.4,
      tension: 0,
      pointRadius: 0,
      pointHoverRadius: 4
    }));

    if (this.charts.switching) this.charts.switching.destroy();

    this.charts.switching = new Chart(ctx, {
      type: "line",
      data: { labels: lambdaRange, datasets },
      plugins: [this._verticalLinePlugin(Math.min(20, Math.max(0, currentLambda)), `λ = ${currentLambda.toFixed(1)}`)],
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: "index", intersect: false },
        plugins: {
          legend: {
            position: "top",
            labels: { color: "#0f172a", font: { family: "Inter", size: 11.5, weight: "600" }, boxWidth: 16 }
          },
          tooltip: {
            callbacks: {
              title: items => `Risk-Aversion Parameter λ = ${items[0].label}`,
              label: item => ` ${item.dataset.label}: W_λ = ${item.raw !== null ? item.raw.toFixed(2) + " min-eq" : "No Feasible Path"}`
            }
          }
        },
        scales: {
          x: {
            type: "linear",
            min: 0,
            max: 20,
            title: { display: true, text: "Risk-Aversion Coefficient (λ)", color: "#334e68", font: { weight: "600" } },
            grid: { color: "rgba(15, 23, 42, 0.08)" },
            ticks: { color: "#334e68", stepSize: 2 }
          },
          y: {
            title: { display: true, text: "Generalized Path Cost W_λ(P) (min-eq)", color: "#334e68", font: { weight: "600" } },
            grid: { color: "rgba(15, 23, 42, 0.08)" },
            ticks: { color: "#334e68" },
            min: 0
          }
        }
      }
    });
  },

  // 2. Sensitivity Curves (Feasible Edges vs Flood Scale & Attenuation phi_p(H))
  renderSensitivity(floodCanvasId, attenCanvasId, currentP, currentDebris = 0.15) {
    // (a) Feasible Edges vs Flood Intensity Multiplier
    const ctxFlood = document.getElementById(floodCanvasId)?.getContext("2d");
    if (ctxFlood) {
      const waterScales = [0.4, 0.6, 0.8, 1.0, 1.2, 1.4, 1.6, 1.8, 2.0, 2.2];
      const feasibleCounts = waterScales.map(scale => {
        let count = 0;
        MAEHONGSON_EDGES.forEach(b => {
          const De = currentDebris * (b.floodRisk === "safe" ? 0.0 : (b.floodRisk === "low" ? 0.4 : 1.0));
          const H = FHEG_Math.calculateHazard(b.baseDepth * scale, b.baseVelocity * Math.sqrt(scale), De);
          if (FHEG_Math.isFeasible(H, CONFIG.Hc)) count++;
        });
        return count;
      });

      if (this.charts.sensitivityFlood) this.charts.sensitivityFlood.destroy();
      this.charts.sensitivityFlood = new Chart(ctxFlood, {
        type: "line",
        data: {
          labels: waterScales.map(s => s.toFixed(1) + "×"),
          datasets: [{
            label: `Feasible Edges |E_F| (H_e < 1.25, D=${currentDebris.toFixed(2)})`,
            data: feasibleCounts,
            borderColor: "#0284c7",
            backgroundColor: "rgba(2, 132, 199, 0.12)",
            borderWidth: 2.4,
            fill: true,
            tension: 0.2,
            pointRadius: 3
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { labels: { color: "#0f172a", font: { size: 11, weight: "600" } } }
          },
          scales: {
            x: {
              title: { display: true, text: "Flood Intensity Multiplier", color: "#334e68", font: { weight: "600" } },
              grid: { color: "rgba(15, 23, 42, 0.08)" },
              ticks: { color: "#334e68" }
            },
            y: {
              title: { display: true, text: "Feasible Edges |E_F|", color: "#334e68", font: { weight: "600" } },
              grid: { color: "rgba(15, 23, 42, 0.08)" },
              ticks: { color: "#334e68" },
              min: 0,
              max: MAEHONGSON_EDGES.length + 2
            }
          }
        }
      });
    }

    // (b) Hazard Attenuation Curve \phi_p(H) — Eq. (7), matching Report Fig. 1 (p = 1, 2, 3)
    const ctxAtten = document.getElementById(attenCanvasId)?.getContext("2d");
    if (ctxAtten) {
      const hRange = [];
      for (let i = 0; i <= 28; i++) hRange.push(Number((i * 0.05).toFixed(2)));

      const datasets = [
        {
          label: "p = 1 (Linear)",
          data: hRange.map(h => FHEG_Math.hazardAttenuation(h, 1.0)),
          borderColor: "#1f77b4",
          borderWidth: Math.abs(currentP - 1.0) < 0.05 ? 3.2 : 1.8,
          borderDash: Math.abs(currentP - 1.0) < 0.05 ? [] : [5, 4],
          pointRadius: 0
        },
        {
          label: "p = 2 (Quadratic, Baseline)",
          data: hRange.map(h => FHEG_Math.hazardAttenuation(h, 2.0)),
          borderColor: "#d95f02",
          borderWidth: Math.abs(currentP - 2.0) < 0.05 ? 3.2 : 1.8,
          borderDash: Math.abs(currentP - 2.0) < 0.05 ? [] : [5, 4],
          pointRadius: 0
        },
        {
          label: "p = 3 (Cubic)",
          data: hRange.map(h => FHEG_Math.hazardAttenuation(h, 3.0)),
          borderColor: "#2ca02c",
          borderWidth: Math.abs(currentP - 3.0) < 0.05 ? 3.2 : 1.8,
          borderDash: Math.abs(currentP - 3.0) < 0.05 ? [] : [5, 4],
          pointRadius: 0
        }
      ];

      if (![1.0, 2.0, 3.0].some(v => Math.abs(currentP - v) < 0.05)) {
        datasets.unshift({
          label: `Active p = ${currentP.toFixed(2)}`,
          data: hRange.map(h => FHEG_Math.hazardAttenuation(h, currentP)),
          borderColor: "#0284c7",
          borderWidth: 3.0,
          pointRadius: 0
        });
      }

      if (this.charts.attenuation) this.charts.attenuation.destroy();
      this.charts.attenuation = new Chart(ctxAtten, {
        type: "line",
        data: { labels: hRange.map(h => h.toFixed(2)), datasets },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { labels: { color: "#0f172a", font: { size: 11, weight: "600" }, boxWidth: 16 } }
          },
          scales: {
            x: {
              title: { display: true, text: "Flood Hazard Index (H)", color: "#334e68", font: { weight: "600" } },
              grid: { color: "rgba(15, 23, 42, 0.08)" },
              ticks: { color: "#334e68", maxTicksLimit: 8 }
            },
            y: {
              title: { display: true, text: "Attenuation Factor φ_p(H)", color: "#334e68", font: { weight: "600" } },
              grid: { color: "rgba(15, 23, 42, 0.08)" },
              ticks: { color: "#334e68" },
              min: 0,
              max: 1.05
            }
          }
        }
      });
    }
  },

  resizeAll() {
    Object.values(this.charts).forEach(c => {
      if (c) c.resize();
    });
  }
};
