/* ==========================================================================
   FHEG MATHEMATICAL CORE ENGINE — EXACT EQUATIONS (4)–(9)
   Synchronized with YSC Final Report (29YMAN00558T)
   ========================================================================== */

const FHEG_Math = {
  // Haversine great-circle distance between two GPS coordinates (meters)
  haversine(lat1, lon1, lat2, lon2) {
    const R = 6371000;
    const toRad = deg => (deg * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
              Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
              Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  },

  // Eq. (3): Road slope s_e = (z_j - z_i) / L_e
  calculateSlope(zi, zj, lengthMeters) {
    if (lengthMeters <= 0) return 0;
    return (zj - zi) / lengthMeters;
  },

  // Eq. (4): Flood Hazard Index H_e = h_e(v_e + 0.5) + D_e (DEFRA et al., 2006)
  calculateHazard(he, ve, De) {
    return he * (ve + 0.5) + De;
  },

  // Eq. (5): Feasibility Check (e in E_F <=> H_e < H_c)
  isFeasible(He, Hc = CONFIG.Hc) {
    return He < Hc;
  },

  // Eq. (6): Tobler's Hiking Function (1993) — EXACT, no artificial clamps
  // V_T(s) = (6 / 3.6) * exp(-3.5 * |s + 0.05|) in m/s; max = 1.6667 m/s = 100.0 m/min at s = -0.05
  toblerSpeedMS(slope) {
    return (6.0 / 3.6) * Math.exp(-3.5 * Math.abs(slope + 0.05));
  },

  toblerSpeed(slope) {
    return this.toblerSpeedMS(slope) * 60.0; // m/min
  },

  // Eq. (7): Continuous Non-Increasing Hazard Attenuation Function \phi_p(H) for p >= 1
  hazardAttenuation(He, p = CONFIG.defaultP, H0 = CONFIG.H0, Hc = CONFIG.Hc) {
    const safeP = Math.max(1.0, p);
    if (He <= H0) return 1.0;
    if (He >= Hc) return 0.0;
    return Math.pow((Hc - He) / (Hc - H0), safeP);
  },

  // Net walking speed u_e = V_T(s_e) * \phi_p(H_e) — EXACT, no artificial speed floor
  effectiveSpeedMS(slope, He, p = CONFIG.defaultP) {
    return this.toblerSpeedMS(slope) * this.hazardAttenuation(He, p);
  },

  effectiveSpeed(slope, He, p = CONFIG.defaultP) {
    return this.effectiveSpeedMS(slope, He, p) * 60.0; // m/min
  },

  // Travel time t_e = L_e / u_e (minutes)
  calculateTravelTime(lengthMeters, uSpeedMPerMin) {
    if (uSpeedMPerMin <= 0) return Infinity;
    return lengthMeters / uSpeedMPerMin;
  },

  // Eq. (8a): Dimensionless Risk Ratio \rho_q(H) = (H / H_c)^q (q >= 1)
  calculateRiskRatio(He, q = CONFIG.defaultQ, Hc = CONFIG.Hc) {
    const safeQ = Math.max(1.0, q);
    if (He <= 0) return 0.0;
    return Math.pow(He / Hc, safeQ);
  },

  // Eq. (8b): Risk-Equivalent Time r_e = (L_e / V_max) * (H_e / H_c)^q (minutes-equivalent)
  // Strictly satisfies 0 <= r_e < L_e / V_max on every feasible edge (H_e < H_c)!
  calculateRiskTerm(lengthMeters, He, q = CONFIG.defaultQ, Hc = CONFIG.Hc) {
    if (He >= Hc) return Infinity;
    const rho = this.calculateRiskRatio(He, q, Hc);
    return (lengthMeters / CONFIG.vMaxMPerMin) * rho;
  },

  // Eq. (9): Generalized FHEG Edge Weight w_e(\lambda) = t_e + \lambda * r_e (min-eq)
  calculateEdgeWeight(te, re, lambda) {
    if (!isFinite(te) || !isFinite(re)) return Infinity;
    return te + lambda * re;
  },

  // Verify Eq. (8) theoretical upper bound: R(P) < sum(L_e) / V_max
  checkEq8Bound(totalDistMeters, totalRiskMinEq) {
    const upperBoundMin = totalDistMeters / CONFIG.vMaxMPerMin;
    return {
      upperBoundMin,
      satisfied: isFinite(totalRiskMinEq) && totalRiskMinEq < upperBoundMin + 1e-12
    };
  },

  // Single-edge SI evaluation helper (seconds & m/s) for UT-01 & Controlled Graph verification
  evalEdgeSI(L, s, h, v, D, p = 2.0, q = 2.0, lam = 2.0) {
    const H = this.calculateHazard(h, v, D);
    const VT = this.toblerSpeedMS(s);
    if (!this.isFeasible(H, CONFIG.Hc)) {
      return { H, feasible: false, VT, phi: 0, u: 0, t: Infinity, r: Infinity, w: Infinity };
    }
    const phi = this.hazardAttenuation(H, p, CONFIG.H0, CONFIG.Hc);
    const u = VT * phi;
    const t = L / u;
    const r = (L / CONFIG.vMaxMPerSec) * this.calculateRiskRatio(H, q, CONFIG.Hc);
    const w = t + lam * r;
    return { H, feasible: true, VT, phi, u, t, r, w };
  }
};
