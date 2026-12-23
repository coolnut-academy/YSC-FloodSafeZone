/* ==========================================================================
   TOPSIS MULTI-CRITERIA DECISION ENGINE — EXACT 6-STEP EQ. (13)–(16)
   Hwang & Yoon (1981) + Reachable Safe Zone Filter Z_F
   ========================================================================== */

const TOPSIS_Engine = {
  // Core 6-step TOPSIS on an explicit decision matrix X [m x 4]
  // Criteria signs: [Cost (-), Benefit (+), Benefit (+), Benefit (+)]
  computeMatrix(ids, names, rawMatrix, rawWeights) {
    const m = ids.length;
    const n = 4;
    const sumW = rawWeights.reduce((a, b) => a + b, 0);
    const weights = rawWeights.map(w => sumW > 0 ? w / sumW : 0.25);

    if (m === 0) {
      return {
        weights,
        colNorms: [0, 0, 0, 0],
        rawMatrix: [],
        normMatrix: [],
        weightedMatrix: [],
        idealPlus: [],
        idealMinus: [],
        results: []
      };
    }

    // Step 1 (Eq. 13): Vector Normalization r_ij = x_ij / sqrt(sum_k x_kj^2)
    const colNorms = [];
    for (let j = 0; j < n; j++) {
      let sumSq = 0;
      for (let i = 0; i < m; i++) {
        sumSq += rawMatrix[i][j] * rawMatrix[i][j];
      }
      colNorms.push(Math.sqrt(sumSq));
    }

    const normMatrix = rawMatrix.map(row =>
      row.map((val, j) => colNorms[j] > 0 ? val / colNorms[j] : 0)
    );

    // Step 2 (Eq. 14a): Weighted Normalized Matrix v_ij = w_j * r_ij
    const weightedMatrix = normMatrix.map(row =>
      row.map((val, j) => val * weights[j])
    );

    // Step 3 (Eq. 14b): Positive Ideal (A+) & Negative Ideal (A-)
    // C1 (ETA) is Cost (min better); C2 (Δz), C3 (River Buffer), C4 (Capacity) are Benefit (max better)
    const idealPlus = [
      Math.min(...weightedMatrix.map(r => r[0])),
      Math.max(...weightedMatrix.map(r => r[1])),
      Math.max(...weightedMatrix.map(r => r[2])),
      Math.max(...weightedMatrix.map(r => r[3]))
    ];

    const idealMinus = [
      Math.max(...weightedMatrix.map(r => r[0])),
      Math.min(...weightedMatrix.map(r => r[1])),
      Math.min(...weightedMatrix.map(r => r[2])),
      Math.min(...weightedMatrix.map(r => r[3]))
    ];

    // Step 4–6 (Eq. 15–16): Euclidean Separation & Relative Closeness C_i*
    const results = ids.map((zId, i) => {
      const row = weightedMatrix[i];
      let dPlusSq = 0;
      let dMinusSq = 0;
      for (let j = 0; j < n; j++) {
        dPlusSq += Math.pow(row[j] - idealPlus[j], 2);
        dMinusSq += Math.pow(row[j] - idealMinus[j], 2);
      }
      const dPlus = Math.sqrt(dPlusSq);
      const dMinus = Math.sqrt(dMinusSq);
      // When only 1 feasible alternative exists (m = 1), dPlus = dMinus = 0 -> sole feasible choice gets C* = 1.0
      const closeness = (dPlus + dMinus) > 0 ? (dMinus / (dPlus + dMinus)) : (m === 1 ? 1.0 : 0.0);

      return {
        zoneId: zId,
        name: names[i],
        feasible: true,
        raw: rawMatrix[i],
        norm: normMatrix[i],
        weighted: row,
        dPlus,
        dMinus,
        closeness,
        rank: 1
      };
    });

    const sorted = [...results].sort((a, b) => b.closeness - a.closeness);
    sorted.forEach((item, idx) => {
      const found = results.find(r => r.zoneId === item.zoneId);
      if (found) found.rank = idx + 1;
    });

    return {
      weights,
      colNorms,
      rawMatrix,
      normMatrix,
      weightedMatrix,
      idealPlus,
      idealMinus,
      results
    };
  },

  // Full Pipeline TOPSIS with Eq. (13) Reachability Filter Z_F
  compute(shelterIds, nodes, routeResults, rawWeights, startNodeId = "S") {
    const baseZ = nodes[startNodeId] ? nodes[startNodeId].z : CONFIG.baseElevationMSL;
    const feasibleIds = shelterIds.filter(zId => routeResults[zId]?.feasible);
    const unreachableIds = shelterIds.filter(zId => !routeResults[zId]?.feasible);

    const names = feasibleIds.map(zId => nodes[zId].name);
    const elevMeta = {};
    const rawMatrix = feasibleIds.map(zId => {
      const node = nodes[zId];
      const route = routeResults[zId];
      const signedElev = node.z - baseZ;
      // Keep positive floor 0.1 for vector normalization when start node >= shelter elevation
      const relElev = Math.max(0.1, signedElev);
      elevMeta[zId] = { signedElev, elevClamped: signedElev <= 0 };
      return [route.travelTime, relElev, node.riverDist, node.capacity];
    });

    const core = this.computeMatrix(feasibleIds, names, rawMatrix, rawWeights);
    core.results.forEach(item => {
      item.signedElev = elevMeta[item.zoneId].signedElev;
      item.elevClamped = elevMeta[item.zoneId].elevClamped;
    });

    // Append unreachable shelters as explicitly filtered-out entries (excluded from normalization!)
    const unreachableEntries = unreachableIds.map(zId => {
      const node = nodes[zId];
      const signedElev = node.z - baseZ;
      const relElev = Math.max(0.1, signedElev);
      return {
        zoneId: zId,
        name: node.name,
        feasible: false,
        raw: [Infinity, relElev, node.riverDist, node.capacity],
        signedElev,
        elevClamped: signedElev <= 0,
        norm: null,
        weighted: null,
        dPlus: null,
        dMinus: null,
        closeness: null,
        rank: null
      };
    });

    return {
      ...core,
      baseElevationMSL: baseZ,
      feasibleIds,
      unreachableIds,
      allResults: [...core.results, ...unreachableEntries]
    };
  }
};
