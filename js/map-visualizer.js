/* ==========================================================================
   3D MAP ENGINE (MAPLIBRE GL JS WITH TRUE 3D SATELLITE TERRAIN MESH)
   ========================================================================== */

const MapVisualizer = {
  map: null,
  markers: [],
  currentMode: "3d-mountain", // '3d-mountain' | '3d-valley' | '2d-top'
  currentLayer: "satellite",
  terrainEnabled: true,
  zoneVisibility: {
    red: true,
    yellow: true,
    green: true
  },
  layersReady: false,
  pendingRender: null,
  pickStartMode: false,

  init(containerId, onEdgeClick, onShelterClick, onMapPickStart) {
    this.onEdgeClick = onEdgeClick;
    this.onShelterClick = onShelterClick;
    this.onMapPickStart = onMapPickStart;

    const defaultSatellite = CONFIG.tileLayers["satellite"];

    // Build MapLibre Style with True 3D Satellite Raster + 3D Terrain DEM Mesh
    const styleSpec = {
      version: 8,
      sources: {
        "satellite-raster": {
          type: "raster",
          tiles: defaultSatellite.tiles,
          tileSize: 256,
          attribution: defaultSatellite.attribution
        },
        "terrain-dem": {
          type: "raster-dem",
          tiles: CONFIG.terrain.tiles,
          encoding: CONFIG.terrain.encoding,
          tileSize: 256,
          maxzoom: CONFIG.terrain.maxzoom
        }
      },
      layers: [
        {
          id: "satellite-layer",
          type: "raster",
          source: "satellite-raster",
          minzoom: 0,
          maxzoom: 19
        }
      ],
      terrain: {
        source: "terrain-dem",
        exaggeration: CONFIG.terrain.exaggeration
      },
      sky: {
        "sky-color": "#87ceeb",
        "sky-horizon-blend": 0.5,
        "horizon-color": "#ffffff",
        "horizon-fog-blend": 0.5,
        "fog-color": "#ffffff",
        "fog-ground-blend": 0.5
      }
    };

    this.map = new maplibregl.Map({
      container: containerId,
      style: styleSpec,
      center: [CONFIG.studyArea.lon, CONFIG.studyArea.lat],
      zoom: CONFIG.studyArea.zoom,
      pitch: CONFIG.studyArea.pitch,
      bearing: CONFIG.studyArea.bearing,
      maxPitch: 85,
      antialias: true
    });

    this.map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "bottom-right");

    this.map.on("load", () => {
      this.setupLayers();
      this.layersReady = true;
      if (this.pendingRender) {
        const fn = this.pendingRender;
        this.pendingRender = null;
        fn();
      }
    });
  },

  setupLayers() {
    if (!this.map) return;

    // 1. Add Flood Inundation Risk Zones GeoJSON Source
    if (!this.map.getSource("flood-zones-source")) {
      this.map.addSource("flood-zones-source", {
        type: "geojson",
        data: FLOOD_ZONES_GEOJSON
      });

      // Red Zone (Severe Inundation)
      this.map.addLayer({
        id: "zone-red-fill",
        type: "fill",
        source: "flood-zones-source",
        filter: ["==", "zoneType", "red"],
        paint: {
          "fill-color": "#ef4444",
          "fill-opacity": 0.38
        }
      });
      this.map.addLayer({
        id: "zone-red-line",
        type: "line",
        source: "flood-zones-source",
        filter: ["==", "zoneType", "red"],
        paint: {
          "line-color": "#ef4444",
          "line-width": 3,
          "line-dasharray": [3, 2]
        }
      });

      // Yellow Zone (Moderate Flood Caution)
      this.map.addLayer({
        id: "zone-yellow-fill",
        type: "fill",
        source: "flood-zones-source",
        filter: ["==", "zoneType", "yellow"],
        paint: {
          "fill-color": "#f59e0b",
          "fill-opacity": 0.30
        }
      });
      this.map.addLayer({
        id: "zone-yellow-line",
        type: "line",
        source: "flood-zones-source",
        filter: ["==", "zoneType", "yellow"],
        paint: {
          "line-color": "#f59e0b",
          "line-width": 2.5
        }
      });

      // Green Zone (Highland Safe Plateaus)
      this.map.addLayer({
        id: "zone-green-fill",
        type: "fill",
        source: "flood-zones-source",
        filter: ["==", "zoneType", "green"],
        paint: {
          "fill-color": "#10b981",
          "fill-opacity": 0.30
        }
      });
      this.map.addLayer({
        id: "zone-green-line",
        type: "line",
        source: "flood-zones-source",
        filter: ["==", "zoneType", "green"],
        paint: {
          "line-color": "#10b981",
          "line-width": 2.5
        }
      });

      // Add interactive hover popup for zones
      const zonePopup = new maplibregl.Popup({ closeButton: false, closeOnClick: false });
      ["zone-red-fill", "zone-yellow-fill", "zone-green-fill"].forEach(layerId => {
        this.map.on("mousemove", layerId, e => {
          this.map.getCanvas().style.cursor = "pointer";
          const props = e.features[0].properties;
          zonePopup.setLngLat(e.lngLat)
            .setHTML(`
              <div style="font-family:sans-serif;font-size:12px;padding:4px;">
                <strong style="color:${layerId.includes('red') ? '#ef4444' : (layerId.includes('yellow') ? '#d97706' : '#10b981')}">${props.name}</strong><br>
                ระดับอันตราย: <strong>${props.hazardLevel}</strong><br>
                ความลึกน้ำ: <strong>${props.waterDepth}</strong><br>
                <span style="color:#64748b;font-size:11px;">${props.description}</span>
              </div>
            `).addTo(this.map);
        });

        this.map.on("mouseleave", layerId, () => {
          this.map.getCanvas().style.cursor = "";
          zonePopup.remove();
        });
      });
    }

    // 2. Add Road Network Edges Source
    if (!this.map.getSource("road-edges-source")) {
      this.map.addSource("road-edges-source", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] }
      });

      this.map.addLayer({
        id: "road-edges-layer",
        type: "line",
        source: "road-edges-source",
        paint: {
          "line-color": ["get", "color"],
          "line-width": ["get", "width"],
          "line-opacity": 0.9
        }
      });

      // Edge click inspector listener (ignored when in Pick Start mode)
      this.map.on("click", "road-edges-layer", e => {
        if (this.pickStartMode) return;
        if (e.features && e.features[0] && this.onEdgeClick) {
          const edgeId = e.features[0].properties.id;
          const foundEdge = this.lastComputedEdges?.find(item => item.id === edgeId);
          if (foundEdge) this.onEdgeClick(foundEdge);
        }
      });

      this.map.on("mouseenter", "road-edges-layer", () => {
        if (!this.pickStartMode) this.map.getCanvas().style.cursor = "pointer";
      });
      this.map.on("mouseleave", "road-edges-layer", () => {
        if (!this.pickStartMode) this.map.getCanvas().style.cursor = "";
      });

      // Global map click listener for Interactive Start Point picker (snaps to nearest non-shelter graph node)
      this.map.on("click", e => {
        if (this.pickStartMode && this.onMapPickStart) {
          this.onMapPickStart(e.lngLat.lat, e.lngLat.lng);
        }
      });
    }

    // 3. Add Optimal Evacuation Path (3D Neon Polyline with Glow Casing)
    if (!this.map.getSource("optimal-path-source")) {
      this.map.addSource("optimal-path-source", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] }
      });

      this.map.addLayer({
        id: "optimal-path-glow",
        type: "line",
        source: "optimal-path-source",
        paint: {
          "line-color": "#00d2ff",
          "line-width": 12,
          "line-opacity": 0.5,
          "line-blur": 4
        }
      });

      this.map.addLayer({
        id: "optimal-path-core",
        type: "line",
        source: "optimal-path-source",
        paint: {
          "line-color": "#ffffff",
          "line-width": 5,
          "line-opacity": 1.0
        }
      });
    }

    // 4. Add Solver Node Exploration Animation Source
    if (!this.map.getSource("solver-sim-source")) {
      this.map.addSource("solver-sim-source", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] }
      });

      this.map.addLayer({
        id: "solver-sim-layer",
        type: "circle",
        source: "solver-sim-source",
        paint: {
          "circle-radius": 10,
          "circle-color": "#00d2ff",
          "circle-stroke-width": 3,
          "circle-stroke-color": "#ffffff",
          "circle-opacity": 0.95
        }
      });
    }
  },

  set3DCameraMode(mode) {
    if (!this.map) return;
    this.currentMode = mode;

    if (mode === "3d-mountain") {
      // Look from the river valley up towards Wat Phra That Doi Kong Mu mountain ridge
      this.map.flyTo({
        center: [97.9625, 19.3000],
        zoom: 14.5,
        pitch: 65,
        bearing: -35,
        duration: 1400
      });
    } else if (mode === "3d-valley") {
      // Overview of the entire Mae Hong Son municipal basin
      this.map.flyTo({
        center: [CONFIG.studyArea.lon, CONFIG.studyArea.lat],
        zoom: 14.2,
        pitch: 50,
        bearing: 0,
        duration: 1400
      });
    } else if (mode === "2d-top") {
      // 2D Orthographic Top-down perspective
      this.map.flyTo({
        center: [CONFIG.studyArea.lon, CONFIG.studyArea.lat],
        zoom: 14.8,
        pitch: 0,
        bearing: 0,
        duration: 1200
      });
    }
  },

  setTerrainExaggeration(val) {
    if (!this.map) return;
    this.map.setTerrain({ source: "terrain-dem", exaggeration: parseFloat(val) });
  },

  switchTileLayer(type) {
    if (!this.map) return;
    this.currentLayer = type;
    const tileInfo = CONFIG.tileLayers[type] || CONFIG.tileLayers["satellite"];

    if (this.map.getSource("satellite-raster")) {
      this.map.removeLayer("satellite-layer");
      this.map.removeSource("satellite-raster");

      this.map.addSource("satellite-raster", {
        type: "raster",
        tiles: tileInfo.tiles,
        tileSize: 256,
        attribution: tileInfo.attribution
      });

      this.map.addLayer({
        id: "satellite-layer",
        type: "raster",
        source: "satellite-raster",
        minzoom: 0,
        maxzoom: 19
      }, "zone-red-fill");
    }
  },

  toggleZone(zoneType) {
    this.zoneVisibility[zoneType] = !this.zoneVisibility[zoneType];
    const visible = this.zoneVisibility[zoneType] ? "visible" : "none";

    if (this.map.getLayer(`zone-${zoneType}-fill`)) {
      this.map.setLayoutProperty(`zone-${zoneType}-fill`, "visibility", visible);
      this.map.setLayoutProperty(`zone-${zoneType}-line`, "visibility", visible);
    }
    return this.zoneVisibility[zoneType];
  },

  resetCenter() {
    if (!this.map) return;
    this.set3DCameraMode("3d-mountain");
  },

  setPickStartMode(enabled) {
    this.pickStartMode = Boolean(enabled);
    if (this.map) {
      this.map.getCanvas().style.cursor = this.pickStartMode ? "crosshair" : "";
    }
    return this.pickStartMode;
  },

  renderNetwork(nodes, computedEdges, topsisData, selectedZoneId, routeResults, startNodeId = "S", clickedLatLon = null) {
    this.lastComputedEdges = computedEdges;

    if (!this.map || !this.layersReady) {
      this.pendingRender = () => this.renderNetwork(nodes, computedEdges, topsisData, selectedZoneId, routeResults, startNodeId, clickedLatLon);
      return;
    }

    // 1. Update Road Edges GeoJSON
    const edgeFeatures = computedEdges.map(e => {
      const u = nodes[e.from];
      const v = nodes[e.to];
      let color = "#10b981"; // Safe Feasible
      let width = 3.5;

      if (!e.feasible) {
        color = "#ef4444"; // Cutoff removed
        width = 4.5;
      } else if (e.He >= 0.6) {
        color = "#f59e0b"; // Moderate Caution
        width = 3.5;
      }

      return {
        type: "Feature",
        properties: { id: e.id, color, width },
        geometry: {
          type: "LineString",
          coordinates: [[u.lon, u.lat], [v.lon, v.lat]]
        }
      };
    });

    const edgeSource = this.map.getSource("road-edges-source");
    if (edgeSource) {
      edgeSource.setData({ type: "FeatureCollection", features: edgeFeatures });
    }

    // 2. Update Optimal Path GeoJSON
    const pathSource = this.map.getSource("optimal-path-source");
    if (pathSource) {
      if (selectedZoneId && routeResults[selectedZoneId]?.feasible) {
        const path = routeResults[selectedZoneId].path;
        const coords = path.map(id => [nodes[id].lon, nodes[id].lat]);
        pathSource.setData({
          type: "FeatureCollection",
          features: [{
            type: "Feature",
            geometry: { type: "LineString", coordinates: coords }
          }]
        });
      } else {
        pathSource.setData({ type: "FeatureCollection", features: [] });
      }
    }

    // 3. Update 3D HTML Markers for Start Point and Candidate Safe Zones
    this.markers.forEach(m => m.remove());
    this.markers = [];

    const baseZ = nodes[startNodeId] ? nodes[startNodeId].z : CONFIG.baseElevationMSL;

    Object.values(nodes).forEach(n => {
      if (n.type === "shelter") {
        const route = routeResults[n.id];
        const isReachable = Boolean(route && route.feasible);
        const topsisItem = topsisData?.results?.find(r => r.zoneId === n.id);
        const rankText = isReachable && topsisItem
          ? `Rank #${topsisItem.rank} (TOPSIS C* = ${topsisItem.closeness.toFixed(4)})`
          : "UNREACHABLE — ถูกกรองออกจากเซต Z_F";
        const isSelected = selectedZoneId === n.id && isReachable;
        const relElev = (n.z - baseZ).toFixed(0);

        const el = document.createElement("div");
        el.className = "marker-3d-shelter";
        el.innerHTML = `<span>${n.id}</span>`;
        if (!isReachable) {
          el.style.background = "#ef4444";
          el.style.opacity = "0.9";
          el.style.boxShadow = "0 4px 12px rgba(239, 68, 68, 0.5)";
        } else if (isSelected) {
          el.style.transform = "scale(1.3)";
          el.style.background = "#0284c7";
          el.style.boxShadow = "0 0 20px #0284c7, 0 4px 12px rgba(0,0,0,0.5)";
        }

        const popup = new maplibregl.Popup({ offset: 25 }).setHTML(`
          <div style="font-family:sans-serif;font-size:12px;padding:4px;">
            <strong style="color:${isReachable ? '#0284c7' : '#dc2626'};font-size:13px;">${n.name}</strong><br>
            ความสูงเทียบจุดเริ่มต้น (${startNodeId}): <strong>${Number(relElev) >= 0 ? '+' : ''}${relElev} m (${n.z} m MSL)</strong><br>
            ระยะห่างพื้นที่อันตราย: <strong>${n.riverDist.toLocaleString()} m</strong><br>
            ความจุรองรับ: <strong>${n.capacity.toLocaleString()} คน</strong><br>
            <span style="color:${isReachable ? '#059669' : '#dc2626'};font-weight:800;">${rankText}</span>
          </div>
        `);

        el.addEventListener("click", ev => {
          if (this.pickStartMode) return;
          ev.stopPropagation();
          if (this.onShelterClick) this.onShelterClick(n.id);
        });

        const marker = new maplibregl.Marker({ element: el })
          .setLngLat([n.lon, n.lat])
          .setPopup(popup)
          .addTo(this.map);

        this.markers.push(marker);
      } else if (n.id === startNodeId) {
        const el = document.createElement("div");
        el.className = "marker-3d-start";
        el.innerHTML = `<span>S</span>`;
        el.title = `จุดเริ่มต้นจำลองปัจจุบัน: ${n.id} (${n.name})`;

        const popup = new maplibregl.Popup({ offset: 25 }).setHTML(`
          <div style="font-family:sans-serif;font-size:12px;padding:4px;">
            <strong style="color:#d97706;">จุดเริ่มต้นจำลอง (Start: ${n.id})</strong><br>
            ${n.name}<br>
            ระดับความสูง: <strong>${n.z} m MSL</strong><br>
            <span style="color:#64748b;font-size:10.5px;">Simulation Demo — ไม่ใช่ GPS นำทางจริง</span>
          </div>
        `);

        const marker = new maplibregl.Marker({ element: el })
          .setLngLat([n.lon, n.lat])
          .setPopup(popup)
          .addTo(this.map);

        this.markers.push(marker);
      } else if (this.pickStartMode) {
        // Show clickable candidate junction dots when Pick Start mode is active
        const el = document.createElement("div");
        el.style.cssText = "width:18px;height:18px;border-radius:50%;background:#ffffff;border:2.5px solid #f59e0b;box-shadow:0 2px 6px rgba(0,0,0,0.3);cursor:pointer;display:grid;place-items:center;font-size:7px;font-weight:800;color:#b45309;";
        el.textContent = n.id === "S" ? "S0" : n.id.replace("N0", "");
        el.title = `คลิกเพื่อตั้ง ${n.id} (${n.name}) เป็นจุดเริ่มต้น`;
        el.addEventListener("click", ev => {
          ev.stopPropagation();
          if (this.onMapPickStart) this.onMapPickStart(n.lat, n.lon, n.id);
        });
        const marker = new maplibregl.Marker({ element: el })
          .setLngLat([n.lon, n.lat])
          .addTo(this.map);
        this.markers.push(marker);
      }
    });

    // Optional small pin showing the exact user-clicked coordinate before snapping to nearest node
    if (clickedLatLon) {
      const pin = document.createElement("div");
      pin.style.cssText = "width:12px;height:12px;border-radius:50%;background:#0f172a;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.4);pointer-events:none;";
      pin.title = "ตำแหน่งที่คลิก (จับคู่ไปยังจุดปมที่ใกล้ที่สุด)";
      this.markers.push(new maplibregl.Marker({ element: pin }).setLngLat([clickedLatLon.lon, clickedLatLon.lat]).addTo(this.map));
    }
  }
};
