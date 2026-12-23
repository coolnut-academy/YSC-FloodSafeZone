# Technical Architecture & Systems Engineering Design (FHEG)
## ระบบแบบจำลองกราฟถ่วงน้ำหนักความเสี่ยงอุทกภัย (Flood Hazard-Weighted Evacuation Graph)

เอกสารฉบับนี้อธิบายสถาปัตยกรรมทางเทคนิค โครงสร้างข้อมูล และการเชื่อมต่อของระบบ **Flood Safe Zone (FSZ)** อย่างละเอียด เพื่อใช้เป็นมาตรฐานทางวิศวกรรมซอฟต์แวร์และการพิสูจน์ทางคณิตศาสตร์

---

## 1. ผังการทำงานของระบบ (End-to-End System Architecture)

```mermaid
flowchart TD
    subgraph Layer_1 [1. Geospatial & Hydro Data Ingestion]
        D1["OpenStreetMap Overpass API<br>(Nodes, Edges, Junctions)"]
        D2["Copernicus 30m Global DEM<br>(Elevations z_i, z_j)"]
        D3["GloFAS & ECMWF Weather API<br>(Discharge Q, Rain R)"]
    end

    subgraph Layer_2 [2. FHEG Mathematical Graph Engine]
        M1["Haversine Distance L_e & Slope s_e"]
        M2["Hydrodynamic Hazard H_e = h(v + 0.5) + D"]
        M3{"Feasibility Check<br>H_e < 1.25 ?"}
        M4["Excluded Cutoff<br>(e ∉ E_F)"]
        M5["Speed Attenuation φ_p(H_e) & Tobler Speed u_e"]
        M6["Risk Time r_e & Cost w_e(λ) = t_e + λ r_e"]
    end

    subgraph Layer_3 [3. Optimization & Decision Solvers]
        S1["A* (h_1 = d_2 / V_max)<br>& A* ALT (4 Leak-Free Landmarks)"]
        S2["Dijkstra Reference Solver<br>(Ground Truth C_D)"]
        S3["Solver Identity & Eq. (8) Bound<br>|C - C_D| <= 10^-6"]
        S4["Reachability Filter Z_F & 6-Step TOPSIS<br>(C1: ETA, C2: Δz, C3: Buffer, C4: Cap)"]
    end

    subgraph Layer_4 [4. Presentation & Visualization Stage]
        V1["MapLibre GL 3D WebGL Engine<br>(Isometric 55°, Red/Yellow/Green Zones)"]
        V2["Chart.js Analytical Switching Curves<br>(λ_ij Threshold Detection)"]
        V3["Progressive Disclosure Drawers<br>(Settings & KaTeX Math Proofs)"]
        V4["Evidence Exporter<br>(Research JSON & CSV Audit Logs)"]
    end

    D1 & D2 & D3 --> M1
    M1 --> M2 --> M3
    M3 -- No --> M4
    M3 -- Yes --> M5 --> M6
    M6 --> S1 & S2
    S1 & S2 --> S3
    S1 --> S4
    S3 & S4 --> V1 & V2 & V3 & V4
```

---

## 2. โมดูลระบบและการแบ่งส่วนหน้าที่ (Modular Component Breakdown)

ระบบถูกออกแบบด้วยสถาปัตยกรรม **Modular Decoupled Client-Side Engine** โดยแบ่งเป็น 4 กลุ่มโมดูลหลัก:

```text
d:\YSC-FloodSafeZone/
├── index.html                    # Master Presentation UI (Pure Light Mode)
├── css/
│   ├── design-tokens.css         # HSL Color Variables, Typography & Elevation Shadows
│   ├── layout.css                # Fluid Grid, KPI Cards, Map Stage, Slide-out Drawers
│   ├── components.css            # Console Buttons, Zone Filter Pills, Tables, Modals
│   └── visualizers.css           # KaTeX No-Wrap Rules, 3D Markers, Glowing Polyline
└── js/
    ├── config.js                 # Global Parameters (Hc=1.25, H0=0.25, p=q=2, Vmax=100), APIs, GeoJSON
    ├── data-network.js           # Mae Hong Son Road Graph (14 Nodes / 38 Directed Edges)
    ├── fheg-core.js              # Slope, Hazard, Feasibility, Attenuation, Tobler, Eq. 8–9 Weight
    ├── solvers.js                # Dijkstra, A* (h1) & A* ALT (Directed Landmark Triangle Inequality)
    ├── topsis-engine.js          # Dynamic 6-Step TOPSIS + Reachability Filter Z_F (Eq. 13–16)
    ├── map-visualizer.js         # MapLibre GL 3D Engine with Zone Polygons, Camera & Start Picker
    ├── chart-visualizer.js       # Chart.js Route Switching & Sensitivity Plots
    ├── live-compute-anim.js      # 3D Node Exploration Simulation & KPI Ticker
    ├── exporter.js               # Research Evidence Exporter (JSON & CSV)
    └── app.js                    # Lab Console Controller, Acceptance Suite (UT-01–NF-01) & Events
```

---

## 3. รายละเอียดการคำนวณและข้อกำหนดทางคณิตศาสตร์ (Mathematical Specifications)

### 3.1 การคำนวณระยะทางและความลาดชัน (Haversine & Topographical Slope)
1. **Haversine Distance ($L_e$)**:
   $$a = \sin^2\left(\frac{\Delta \phi}{2}\right) + \cos(\phi_1)\cos(\phi_2)\sin^2\left(\frac{\Delta \lambda}{2}\right)$$
   $$L_e = 2 R \cdot \text{atan2}(\sqrt{a}, \sqrt{1 - a}), \quad R = 6,371,000\text{ m}$$
2. **Topographical Slope ($s_e$)**:
   $$s_e = \frac{z_j - z_i}{L_e}$$

### 3.2 ฟังก์ชันระดับอันตรายและความเป็นไปได้ (Flood Hazard & Feasibility Cutoff)
1. **Hazard Level ($H_e$)**:
   $$H_e = h_e(v_e + 0.5) + D_e$$
2. **Feasible Subgraph Definition ($G_F$)**:
   $$G_F = (V, E_F), \quad E_F = \{ e \in E \mid H_e < 1.25 \}$$

### 3.3 การลดทอนความเร็วและการเดินเท้า (Speed Attenuation & Movement)
1. **Attenuation Factor ($\phi_p(H_e)$)**:
   $$\phi_p(H_e) = \begin{cases}
   1.0 & H_e \le 0.25 \\
   \left(\frac{1.25 - H_e}{1.0}\right)^p & 0.25 < H_e < 1.25 \\
   0.0 & H_e \ge 1.25
   \end{cases}$$
2. **Effective Walking Speed ($u_e$)**:
   $$u_e = 6.0 \exp(-3.5 |s_e + 0.05|) \cdot \phi_p(H_e) \quad (\text{km/h} \to \text{m/min})$$

### 3.4 ฟังก์ชันต้นทุน FHEG (Eq. 8–9: FHEG Edge Cost & Path Optimization)
1. **Edge Weight ($w_e(\lambda)$)**:
   $$t_e = \frac{L_e}{u_e}, \quad r_e = \frac{L_e}{V_{\max}}\left(\frac{H_e}{H_c}\right)^q, \quad V_{\max} = \frac{6}{3.6}\text{ m/s} = 100.0\text{ m/min}, \quad q \ge 1$$
   $$w_e(\lambda) = t_e + \lambda \cdot r_e$$
   ทุกขอบที่เป็นไปได้สอดคล้องกับขอบเขตบน $0 \le r_e < L_e / V_{\max}$
2. **Optimal Evacuation Path ($P^*$)**:
   $$P^* = \arg\min_{P \in \mathcal{P}(S, Z_k)} \sum_{e \in P} w_e(\lambda) = \arg\min [T(P) + \lambda R(P)]$$

---

## 4. อัลกอริทึมการค้นหาเส้นทางและการพิสูจน์ความสมมูล (Solvers & Identity Verification)

### 4.1 A* Search ($h_1$, Theorem 5) & A* ALT ($h_{\text{ALT}}$, Theorem 6)
เพื่อรับประกันว่า A\* และ A\* ALT จะค้นพบต้นทุนที่เหมาะสมที่สุดเสมอ Heuristic ต้องมีคุณสมบัติ **Admissible** และ **Consistent**:
$$h_1(u) = \frac{d_2(u, z)}{V_{\max}}, \quad V_{\max} = 100.0\text{ m/min } (6.0\text{ km/h})$$
$$h_{\text{ALT}}(u) = \max_{\ell \in \mathcal{L}}\{d(\ell, z) - d(\ell, u),\, d(u, \ell) - d(z, \ell),\, 0\}$$
โดยคัดเลือกจุดอ้างอิง $\mathcal{L}$ จำนวน 4 จุดที่ไม่ซ้ำกับจุดเริ่มต้นที่เลือกและ `Z1–Z4` (Leak-free) เนื่องจากสำหรับทุกขอบ $e=(u,v) \in E_F$:
$$w_e(\lambda) \ge t_e = \frac{L_e}{u_e} \ge \frac{L_e}{V_{\max}} \ge \frac{d_2(u,v)}{V_{\max}}$$
ดังนั้น $h_1(u) \le w^*(u, z)$ และ $h_{\text{ALT}}(u) \le w^*(u, z)$ เสมอ

### 4.2 Dijkstra Reference Solver & Acceptance Test Suite (`UT-01`–`NF-01`)
ทุกครั้งที่มีการประมวลผล ระบบจะรัน **Dijkstra's Algorithm** เป็น Reference Ground Truth และคำนวณ:
$$\Delta C = \max\left(|C_{A^*} - C_{\text{Dijkstra}}|,\; |C_{\text{ALT}} - C_{\text{Dijkstra}}|\right)$$
หาก $\Delta C \le 10^{-6}$ และผ่านขอบเขตสมการ (8) ระบบจะออกสถานะ **PASS (100%)** พร้อมรันชุดทดสอบสด `UT-01`, `RT-01`, `SW-01`, `TP-01`, `SP-01`, และ `NF-01`

---

## 5. กระบวนการตัดสินใจแบบพหุเกณฑ์ (Reachability Filter $Z_F$ & 6-Step TOPSIS)

ก่อนทำ Vector Normalization ระบบคัดกรองเฉพาะจุดอพยพที่เข้าถึงได้จริง:
$$Z_F = \{z \in Z : \mathcal{P}_{G_F}(s, z) \neq \emptyset\}$$

1. **Normalized Matrix ($R$)**:
   $$r_{ij} = \frac{x_{ij}}{\sqrt{\sum_{k=1}^m x_{kj}^2}}$$
2. **Weighted Normalized Matrix ($Y$)**:
   $$y_{ij} = w_j \cdot r_{ij}, \quad \sum w_j = 1.0$$
3. **Ideal Solutions ($A^+, A^-$)**:
   $$A^+ = \{ \min(y_{i1}), \max(y_{i2}), \max(y_{i3}), \max(y_{i4}) \}$$
   $$A^- = \{ \max(y_{i1}), \min(y_{i2}), \min(y_{i3}), \min(y_{i4}) \}$$
4. **Separation Distances & Relative Closeness ($C_i^*$)**:
   $$D_i^+ = \sqrt{\sum (y_{ij} - A_j^+)^2}, \quad D_i^- = \sqrt{\sum (y_{ij} - A_j^-)^2}$$
   $$C_i^* = \frac{D_i^-}{D_i^+ + D_i^-}$$

---

## 6. ข้อกำหนดด้านความปลอดภัยและประสิทธิภาพ (Security & Performance)

1. **Zero External Billing / Zero Payment Guarantee**:
   - ไม่มี Third-party services ที่ต้องผูกบัตรเครดิต หรือมีค่าใช้จ่ายแอบแฝง
2. **Client-Side Real-Time Execution**:
   - การประมวลผลกราฟ 14 Nodes / 38 Directed Edges, ALT preprocessing และ TOPSIS Matrix ทำงานแบบ client-side ทันทีบนเบราว์เซอร์มาตรฐาน
3. **Responsive Web Design**:
   - รองรับ Viewport ตั้งแต่ 375px (Mobile Phone) ถึง 4K Resolution (Desktop Presentation)
