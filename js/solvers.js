/* ==========================================================================
   GRAPH SOLVERS: DIJKSTRA, A* (THEOREM 5 h1) & A* ALT (THEOREM 6 h_ALT)
   Goldberg & Harrelson (2005) — Leak-Free Directed Landmark Triangle Inequality
   ========================================================================== */

const GraphSolvers = {
  // Build forward or reverse adjacency list on feasible subgraph G_F
  buildAdjacency(nodes, edges, reverse = false) {
    const adj = {};
    Object.keys(nodes).forEach(id => adj[id] = []);
    edges.forEach(e => {
      if (e.feasible && isFinite(e.weight)) {
        const u = reverse ? e.to : e.from;
        const v = reverse ? e.from : e.to;
        adj[u].push({ to: v, weight: e.weight, edge: e });
      }
    });
    return adj;
  },

  // Full single-source Dijkstra (used for ALT landmark preprocessing)
  dijkstraAll(sourceId, nodes, edges, reverse = false) {
    const dist = {};
    const visited = new Set();
    Object.keys(nodes).forEach(id => dist[id] = Infinity);
    dist[sourceId] = 0;

    const adj = this.buildAdjacency(nodes, edges, reverse);
    const pq = [{ id: sourceId, d: 0 }];

    while (pq.length > 0) {
      pq.sort((a, b) => a.d - b.d);
      const { id: u } = pq.shift();
      if (visited.has(u)) continue;
      visited.add(u);

      (adj[u] || []).forEach(({ to: v, weight }) => {
        const nd = dist[u] + weight;
        if (!visited.has(v) && nd < dist[v]) {
          dist[v] = nd;
          pq.push({ id: v, d: nd });
        }
      });
    }
    return dist;
  },

  // Precompute leak-free ALT landmark tables (forward d(l, u) & reverse d(u, l))
  // Landmarks strictly disjoint from active startId and all candidate shelters (Z1..Z4)
  precomputeALT(nodes, edges, excludeIds = ["S", "Z1", "Z2", "Z3", "Z4"], maxLandmarks = 4) {
    const t0 = performance.now();
    const excluded = new Set(excludeIds);
    const preferredOrder = ["N03", "N04", "N07", "N09", "N02", "N05", "N06", "N08", "N01", "S"];
    const validLandmarks = preferredOrder
      .filter(id => Boolean(nodes[id]) && !excluded.has(id))
      .slice(0, maxLandmarks);
    const fwd = {};
    const rev = {};
    validLandmarks.forEach(lm => {
      fwd[lm] = this.dijkstraAll(lm, nodes, edges, false); // d_{G_F}(l, u)
      rev[lm] = this.dijkstraAll(lm, nodes, edges, true);  // d_{G_F}(u, l)
    });
    const t1 = performance.now();
    return {
      landmarks: validLandmarks,
      fwd,
      rev,
      preprocessMs: t1 - t0
    };
  },

  // Reference Dijkstra Solver with Step-by-Step Tracking
  dijkstra(startId, targetId, nodes, edges) {
    const t0 = performance.now();
    const dist = {};
    const prev = {};
    const visited = new Set();
    const expansionHistory = [];
    let expandedCount = 0;

    Object.keys(nodes).forEach(id => dist[id] = Infinity);
    dist[startId] = 0;

    const adj = this.buildAdjacency(nodes, edges, false);
    const pq = [{ id: startId, d: 0 }];

    while (pq.length > 0) {
      pq.sort((a, b) => a.d - b.d);
      const { id: u, d: currentDist } = pq.shift();

      if (visited.has(u)) continue;
      visited.add(u);
      expandedCount++;
      expansionHistory.push({ step: expandedCount, node: u, costSoFar: currentDist });

      if (u === targetId) break;

      (adj[u] || []).forEach(({ to: v, weight }) => {
        const nd = dist[u] + weight;
        if (!visited.has(v) && nd < dist[v]) {
          dist[v] = nd;
          prev[v] = u;
          pq.push({ id: v, d: nd });
        }
      });
    }

    const t1 = performance.now();
    const path = [];
    let curr = targetId;
    if (dist[targetId] < Infinity) {
      while (curr) {
        path.unshift(curr);
        curr = prev[curr];
      }
    }

    return {
      cost: dist[targetId],
      path,
      expandedNodes: expandedCount,
      history: expansionHistory,
      runtimeMs: t1 - t0
    };
  },

  // Shared A* Core Engine (guarantees proper openSet key-decrease updates)
  _runAStar(startId, targetId, nodes, edges, heuristicFn) {
    const t0 = performance.now();
    const gScore = {};
    const fScore = {};
    const prev = {};
    const closedSet = new Set();
    const expansionHistory = [];
    let expandedCount = 0;

    Object.keys(nodes).forEach(id => {
      gScore[id] = Infinity;
      fScore[id] = Infinity;
    });

    gScore[startId] = 0;
    fScore[startId] = heuristicFn(startId);

    const adj = this.buildAdjacency(nodes, edges, false);
    const openSet = [{ id: startId, f: fScore[startId] }];

    while (openSet.length > 0) {
      openSet.sort((a, b) => a.f - b.f);
      const { id: current } = openSet.shift();

      if (closedSet.has(current)) continue;
      closedSet.add(current);
      expandedCount++;
      expansionHistory.push({ step: expandedCount, node: current, g: gScore[current], f: fScore[current] });

      if (current === targetId) break;

      (adj[current] || []).forEach(({ to: neighbor, weight }) => {
        if (closedSet.has(neighbor)) return;
        const tentativeG = gScore[current] + weight;
        if (tentativeG < gScore[neighbor]) {
          prev[neighbor] = current;
          gScore[neighbor] = tentativeG;
          const nf = tentativeG + heuristicFn(neighbor);
          fScore[neighbor] = nf;

          const existing = openSet.find(item => item.id === neighbor);
          if (existing) {
            existing.f = nf;
          } else {
            openSet.push({ id: neighbor, f: nf });
          }
        }
      });
    }

    const t1 = performance.now();
    const path = [];
    let curr = targetId;
    if (gScore[targetId] < Infinity) {
      while (curr) {
        path.unshift(curr);
        curr = prev[curr];
      }
    }

    return {
      cost: gScore[targetId],
      path,
      expandedNodes: expandedCount,
      history: expansionHistory,
      runtimeMs: t1 - t0
    };
  },

  // Theorem 5: A* with Admissible & Consistent Lower-Bound h_1(u) = d_2(u, z) / V_max
  // V_max = 100.0 m/min (6 km/h = 1.6667 m/s, exact Tobler maximum at s = -0.05)
  aStar(startId, targetId, nodes, edges) {
    const targetNode = nodes[targetId];
    const vMax = CONFIG.vMaxMPerMin; // 100.0 m/min (strictly admissible!)
    const h1 = nodeId => {
      if (nodeId === targetId) return 0;
      const n = nodes[nodeId];
      return FHEG_Math.haversine(n.lat, n.lon, targetNode.lat, targetNode.lon) / vMax;
    };
    return this._runAStar(startId, targetId, nodes, edges, h1);
  },

  // Theorem 6: A* ALT using Directed Landmark Triangle Inequality (Goldberg & Harrelson, 2005)
  // h_ALT(u) = max_{l in L} max( d(l, z) - d(l, u), d(u, l) - d(z, l), 0 )
  aStarALT(startId, targetId, nodes, edges, altTable) {
    const table = altTable || this.precomputeALT(nodes, edges);
    const hALT = nodeId => {
      if (nodeId === targetId) return 0;
      let best = 0;
      for (let i = 0; i < table.landmarks.length; i++) {
        const lm = table.landmarks[i];
        const dlz = table.fwd[lm][targetId];
        const dlu = table.fwd[lm][nodeId];
        if (isFinite(dlz) && isFinite(dlu)) {
          const cand1 = dlz - dlu;
          if (cand1 > best) best = cand1;
        }
        const dul = table.rev[lm][nodeId];
        const dzl = table.rev[lm][targetId];
        if (isFinite(dul) && isFinite(dzl)) {
          const cand2 = dul - dzl;
          if (cand2 > best) best = cand2;
        }
      }
      return best;
    };
    return this._runAStar(startId, targetId, nodes, edges, hALT);
  }
};
