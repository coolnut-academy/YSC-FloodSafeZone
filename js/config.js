/* ==========================================================================
   CONFIG & 3D GEOSPATIAL MAP DEFINITIONS (SATELLITE & 3D TERRAIN MESH)
   Synchronized 100% with YSC Final Report (29YMAN00558T) — FHEG Eq. (1)–(17)
   ========================================================================== */

const CONFIG = {
  // Model Constants (Canonical Final Report Eq. 2–16)
  Hc: 1.25,                    // Critical Hazard Threshold (DEFRA et al., 2006)
  H0: 0.25,                    // Attenuation Lower Boundary (Eq. 7)
  defaultP: 2.0,               // Attenuation Curvature p >= 1 (Quadratic baseline)
  defaultQ: 2.0,               // Risk Sensitivity Curvature q >= 1 (Quadratic baseline)
  defaultLambda: 5.0,          // Risk-Aversion Coefficient lambda >= 0
  defaultWeights: [0.40, 0.25, 0.20, 0.15], // TOPSIS baseline weights (ETA, Δz, Buffer, Capacity)
  vMaxMPerSec: 6.0 / 3.6,      // Theoretical Tobler max speed = 1.6666667 m/s (at s = -0.05)
  vMaxMPerMin: 100.0,          // Theoretical Tobler max speed = 100.0 m/min (admissible A* bound)
  baseElevationMSL: 236.0,     // Start node S reference elevation (m MSL) for relative height Δz
  toleranceEpsilon: 1e-6,      // Numerical verification tolerance (ΔC <= 10^-6)

  // TOPSIS Weight Policy Presets (Table 8 of Final Report)
  weightPresets: {
    baseline: { label: "ฐาน (Baseline)", weights: [0.40, 0.25, 0.20, 0.15] },
    time:     { label: "เน้นความเร็ว (Time)", weights: [0.60, 0.15, 0.15, 0.10] },
    safety:   { label: "เน้นที่สูง/ห่างน้ำ (Safety)", weights: [0.20, 0.35, 0.35, 0.10] },
    capacity: { label: "เน้นความจุ (Capacity)", weights: [0.25, 0.15, 0.15, 0.45] }
  },

  // Coordinates of Mae Hong Son Municipal Study Area
  studyArea: {
    name: "เทศบาลเมืองแม่ฮ่องสอน, ประเทศไทย",
    lat: 19.3015,
    lon: 97.9640,
    zoom: 14.6,
    pitch: 62,
    bearing: -28
  },

  // 100% Free Satellite & Vector Tile Layer Styles
  tileLayers: {
    "satellite": {
      name: "ESRI World Imagery (3D Satellite)",
      tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"],
      maxzoom: 19,
      attribution: "© ESRI World Imagery, Maxar, Earthstar Geographics"
    },
    "voyager": {
      name: "CartoDB Voyager (Light Vector)",
      tiles: [
        "https://a.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}@2x.png",
        "https://b.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}@2x.png"
      ],
      maxzoom: 19,
      attribution: "© CARTO, © OpenStreetMap"
    },
    "osm": {
      name: "OpenStreetMap Standard",
      tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
      maxzoom: 19,
      attribution: "© OpenStreetMap contributors"
    },
    "opentopo": {
      name: "OpenTopoMap (Contours)",
      tiles: ["https://a.tile.opentopomap.org/{z}/{x}/{y}.png"],
      maxzoom: 17,
      attribution: "© OpenTopoMap, © OpenStreetMap"
    }
  },

  // 100% Free Global 3D Terrain DEM Tiles (AWS Open Data Terrarium Mesh)
  terrain: {
    tiles: ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"],
    encoding: "terrarium",
    tileSize: 256,
    maxzoom: 15,
    exaggeration: 1.6
  },

  // Open APIs (100% Free Public Endpoints)
  apis: {
    elevation: "https://api.open-meteo.com/v1/elevation",
    flood: "https://flood-api.open-meteo.com/v1/flood",
    weather: "https://api.open-meteo.com/v1/forecast",
    overpass: "https://overpass-api.de/api/interpreter"
  }
};

/* ==========================================================================
   RED, YELLOW, GREEN FLOOD INUNDATION RISK ZONES (SYNTHETIC DEMO POLYGONS)
   ========================================================================== */
const FLOOD_ZONES_GEOJSON = {
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      properties: {
        zoneType: "red",
        name: "🔴 Red Zone (เขตวิกฤต H ≥ 1.25 — ตัดขอบออกจาก G_F)",
        hazardLevel: "Critical (H ≥ 1.25)",
        waterDepth: "0.4 – 1.6 m (รวมกระแสน้ำเชี่ยว)",
        description: "พื้นที่ลุ่มต่ำริมลำน้ำ/สะพานข้ามคลองที่มีค่าดัชนีอันตรายเกินเกณฑ์วิกฤตในฉากทัศน์สังเคราะห์"
      },
      geometry: {
        type: "Polygon",
        coordinates: [[
          [97.9650, 19.2930],
          [97.9715, 19.2950],
          [97.9730, 19.3015],
          [97.9705, 19.3060],
          [97.9675, 19.3030],
          [97.9665, 19.2980],
          [97.9635, 19.2955],
          [97.9650, 19.2930]
        ]]
      }
    },
    {
      type: "Feature",
      properties: {
        zoneType: "yellow",
        name: "🟡 Yellow Zone (เขตเฝ้าระวัง 0.25 < H < 1.25)",
        hazardLevel: "Attenuated (0.25 < H < 1.25)",
        waterDepth: "0.2 – 0.7 m",
        description: "พื้นที่ราบตอนกลางและชุมชนตลาดที่ผ่านเกณฑ์แต่ความเร็วเดินถูกลดทอนด้วย φ_p(H)"
      },
      geometry: {
        type: "Polygon",
        coordinates: [[
          [97.9610, 19.2965],
          [97.9670, 19.2985],
          [97.9700, 19.3050],
          [97.9680, 19.3085],
          [97.9630, 19.3070],
          [97.9615, 19.3010],
          [97.9610, 19.2965]
        ]]
      }
    },
    {
      type: "Feature",
      properties: {
        zoneType: "green",
        name: "🟢 Green Zone (พื้นที่สูงผ่านข้อจำกัดแบบจำลอง H ≤ 0.25)",
        hazardLevel: "Low Hazard (H ≤ 0.25)",
        waterDepth: "0.0 – 0.1 m",
        description: "พื้นที่ดอยกองมู เนินโรงเรียนห้องสอนศึกษา และศาลากลางจังหวัด (252–325 m MSL) ผ่านข้อจำกัดของแบบจำลองเพื่อการสาธิต"
      },
      geometry: {
        type: "Polygon",
        coordinates: [[
          [97.9510, 19.2980],
          [97.9585, 19.2990],
          [97.9605, 19.3050],
          [97.9595, 19.3100],
          [97.9530, 19.3080],
          [97.9510, 19.2980]
        ]]
      }
    }
  ]
};
