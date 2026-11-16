/**
 * Odisha District Map Geovisualization
 * Pure Vector Choropleth with Leaflet.js
 * No external raster tile dependencies (zero API key / watermark issues)
 */

let dashboardMap = null;
let modalMap = null;
let geojsonLayer = null;
let modalGeojsonLayer = null;
let currentMapData = {};
let odishaBounds = null;

function initOdishaMap() {
  const mapElement = document.getElementById('odishaMap');
  if (!mapElement) return;

  if (dashboardMap) {
    dashboardMap.remove();
    dashboardMap = null;
  }

  // Centered on Odisha (Lat: 20.5, Lng: 84.5)
  dashboardMap = L.map('odishaMap', {
    center: [20.5, 84.5],
    zoom: 6.8,
    minZoom: 5,
    maxZoom: 11,
    zoomControl: false, // We add custom positioned zoom control
    attributionControl: false
  });

  // Custom Zoom Control top-right
  L.control.zoom({ position: 'topright' }).addTo(dashboardMap);

  // Add Reset View Custom Control
  addResetViewControl(dashboardMap, false);

  loadMapDataAndRender(dashboardMap, false);
}

function addResetViewControl(mapInstance, isModal) {
  const resetControl = L.control({ position: 'topright' });
  resetControl.onAdd = function () {
    const div = L.DomUtil.create('div', 'leaflet-bar leaflet-control');
    div.innerHTML = `
      <a href="#" title="Reset Map View" style="display:flex; align-items:center; justify-content:center; width:30px; height:30px; background:#ffffff; color:#0b1f3a; text-decoration:none;" id="${isModal ? 'btnModalResetView' : 'btnDashResetView'}">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/>
          <path d="M3 3v5h5"/>
        </svg>
      </a>
    `;
    div.onclick = function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (odishaBounds) {
        mapInstance.fitBounds(odishaBounds, { padding: [15, 15] });
      } else {
        mapInstance.setView([20.5, 84.5], isModal ? 7.5 : 7);
      }
    };
    return div;
  };
  resetControl.addTo(mapInstance);
}

function loadMapDataAndRender(targetMap, isModal = false) {
  if (!isModal) {
    try {
      const cached = localStorage.getItem('pmis_cached_map_data');
      if (cached) {
        currentMapData = JSON.parse(cached);
        renderGeojsonLayer(targetMap, currentMapData, isModal);
        updateMapLegendCounts(currentMapData);
      }
    } catch (e) {}
  }

  fetch('/api/dashboard/map-data')
    .then(res => res.json())
    .then(data => {
      currentMapData = data;
      renderGeojsonLayer(targetMap, data, isModal);
      if (!isModal) {
        updateMapLegendCounts(data);
        try {
          localStorage.setItem('pmis_cached_map_data', JSON.stringify(data));
        } catch (e) {}
      }
    })
    .catch(err => {
      console.error('Error fetching map data:', err);
    });
}

function ensureMapGradients(mapInstance) {
  try {
    const pane = mapInstance.getPanes().overlayPane;
    const svg = pane ? pane.querySelector('svg') : null;
    if (svg && !svg.querySelector('#gradBlueGreen')) {
      const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
      defs.innerHTML = `
        <linearGradient id="gradBlueGreen" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#2563eb" />
          <stop offset="100%" stop-color="#10b981" />
        </linearGradient>
      `;
      svg.insertBefore(defs, svg.firstChild);
    }
  } catch (e) {
    console.warn('Could not inject SVG gradients into map:', e);
  }
}

function updateMapLegendCounts(statsData) {
  if (!statsData) return;
  let fullyCompletedCount = 0;
  let partialCompletedCount = 0;
  let inProgressCount = 0;
  let delayedCount = 0;
  let noProjectsCount = 0;

  Object.values(statsData).forEach(item => {
    if (!item || !item.total_projects || item.total_projects === 0) {
      noProjectsCount++;
    } else if (item.completed === item.total_projects) {
      fullyCompletedCount++;
    } else if (item.completed > 0) {
      partialCompletedCount++;
    } else if (item.in_progress > 0) {
      inProgressCount++;
    } else {
      delayedCount++;
    }
  });

  const elComp = document.getElementById('mapLegendCompletedCount');
  if (elComp) elComp.innerText = `(${fullyCompletedCount} District${fullyCompletedCount === 1 ? '' : 's'})`;

  const elPartial = document.getElementById('mapLegendPartialCount');
  if (elPartial) elPartial.innerText = `(${partialCompletedCount} District${partialCompletedCount === 1 ? '' : 's'})`;

  const elInProg = document.getElementById('mapLegendInProgressCount');
  if (elInProg) elInProg.innerText = `(${inProgressCount} District${inProgressCount === 1 ? '' : 's'})`;

  const elDelay = document.getElementById('mapLegendDelayedCount');
  if (elDelay) elDelay.innerText = `(${delayedCount} District${delayedCount === 1 ? '' : 's'})`;

  const elNoProj = document.getElementById('mapLegendNoProjectsCount');
  if (elNoProj) elNoProj.innerText = `(${noProjectsCount} District${noProjectsCount === 1 ? '' : 's'})`;
}

function renderGeojsonLayer(mapInstance, statsData, isModal) {
  if (!window.ODISHA_GEOJSON) {
    console.warn('Odisha GeoJSON not found on window object');
    return;
  }

  // Remove existing layer if any
  if (!isModal && geojsonLayer) {
    mapInstance.removeLayer(geojsonLayer);
  } else if (isModal && modalGeojsonLayer) {
    mapInstance.removeLayer(modalGeojsonLayer);
  }

  const layer = L.geoJSON(window.ODISHA_GEOJSON, {
    style: function (feature) {
      const distName = feature.properties.district;
      const stats = statsData[distName] || { color: '#cbd5e1' };
      let fill = stats.color || '#cbd5e1';
      if (fill === 'gradient-blue-green' || stats.status_type === 'PARTIAL_COMPLETED') {
        fill = 'url(#gradBlueGreen)';
      }
      return {
        fillColor: fill,
        weight: 1.5,
        opacity: 1,
        color: '#ffffff',
        dashArray: '',
        fillOpacity: 0.92
      };
    },
    onEachFeature: function (feature, layerItem) {
      const distName = feature.properties.district;
      const stats = statsData[distName] || {
        total_projects: 0,
        completed: 0,
        in_progress: 0,
        delayed: 0,
        status_text: 'No Projects'
      };

      const isGradient = stats.color === 'gradient-blue-green' || stats.status_type === 'PARTIAL_COMPLETED';
      const badgeBg = isGradient ? 'linear-gradient(135deg, #2563eb, #10b981)' : (stats.color || '#94a3b8');

      // Rich Tooltip with SVG icons
      const tooltipContent = `
        <div class="map-custom-tooltip">
          <div class="tooltip-header">
            <strong>${distName} District</strong>
            <span class="tooltip-badge" style="background:${badgeBg}; color:#ffffff;">${stats.status_text}</span>
          </div>
          <div class="tooltip-body">
            <div class="tooltip-row">
              <span>Total Projects:</span>
              <strong style="color:#ffffff;">${stats.total_projects}</strong>
            </div>
            <div class="tooltip-row" style="color: #6ee7b7;">
              <span>Completed:</span>
              <strong>${stats.completed}</strong>
            </div>
            <div class="tooltip-row" style="color: #93c5fd;">
              <span>In-Progress:</span>
              <strong>${stats.in_progress}</strong>
            </div>
            <div class="tooltip-row" style="color: #fca5a5;">
              <span>Delayed / Not Started:</span>
              <strong>${stats.delayed}</strong>
            </div>
          </div>
          <div class="tooltip-footer">
            Click district to filter dashboard
          </div>
        </div>
      `;

      layerItem.bindTooltip(tooltipContent, {
        className: 'odisha-map-tooltip',
        sticky: true,
        direction: 'auto',
        opacity: 1
      });

      // Hover and Click events
      layerItem.on({
        mouseover: function (e) {
          const l = e.target;
          l.setStyle({
            weight: 3,
            color: '#0b1f3a',
            fillOpacity: 1
          });
          if (!L.Browser.ie && !L.Browser.opera && !L.Browser.edge) {
            l.bringToFront();
          }
          updateMapInfoPill(distName, stats);
        },
        mouseout: function (e) {
          layer.resetStyle(e.target);
          resetMapInfoPill();
        },
        click: function (e) {
          onDistrictSelectedFromMap(distName);
          if (isModal) {
            closeModal('expandedMapModal');
          }
        }
      });
    }
  }).addTo(mapInstance);

  ensureMapGradients(mapInstance);

  odishaBounds = layer.getBounds();

  if (!isModal) {
    geojsonLayer = layer;
    dashboardMap.fitBounds(odishaBounds, { padding: [6, 6] });
  } else {
    modalGeojsonLayer = layer;
    modalMap.fitBounds(odishaBounds, { padding: [16, 16] });
  }
}

function updateMapInfoPill(distName, stats) {
  const infoPill = document.getElementById('mapActiveDistrictPill');
  if (infoPill) {
    infoPill.innerHTML = `<strong>${distName}</strong>: ${stats.total_projects} Projects (${stats.status_text})`;
    infoPill.style.display = 'inline-flex';
  }
}

function resetMapInfoPill() {
  const infoPill = document.getElementById('mapActiveDistrictPill');
  if (infoPill) {
    infoPill.innerHTML = `Hover or click any district to inspect`;
  }
}

function onDistrictSelectedFromMap(districtName) {
  const districtFilter = document.getElementById('filterDistrict');
  if (districtFilter) {
    districtFilter.value = districtName;
    if (typeof onDistrictFilterChange === 'function') {
      onDistrictFilterChange();
    }
    if (typeof applyDashboardFilters === 'function') {
      applyDashboardFilters();
    }
  }
  showToast(`Filtered projects by district: ${districtName}`, 'success');
}

function openExpandedMapModal() {
  const modal = document.getElementById('expandedMapModal');
  if (!modal) return;
  modal.classList.add('active');

  setTimeout(() => {
    if (!modalMap) {
      modalMap = L.map('expandedMapContainer', {
        center: [20.5, 84.5],
        zoom: 7.5,
        minZoom: 6,
        maxZoom: 11,
        zoomControl: false,
        attributionControl: false
      });

      L.control.zoom({ position: 'topright' }).addTo(modalMap);
      addResetViewControl(modalMap, true);
    }
    modalMap.invalidateSize();
    loadMapDataAndRender(modalMap, true);
  }, 150);
}

function refreshMapData() {
  if (dashboardMap) {
    loadMapDataAndRender(dashboardMap, false);
  }
}

/**
 * Auto-zooms map in to selected district boundary with highlight,
 * or resets view to full Odisha state bounds if ALL/reset.
 */
function zoomToDistrict(districtName) {
  if (!dashboardMap || !geojsonLayer) return;
  if (!districtName || districtName === 'ALL' || districtName.trim() === '') {
    resetMapZoom();
    return;
  }

  const cleanTarget = districtName.trim().toLowerCase();
  let matchedLayer = null;

  geojsonLayer.eachLayer(function(l) {
    if (l.feature && l.feature.properties && l.feature.properties.district) {
      const dName = l.feature.properties.district.toLowerCase();
      if (dName === cleanTarget || dName.includes(cleanTarget) || cleanTarget.includes(dName)) {
        matchedLayer = l;
      }
    }
  });

  if (matchedLayer) {
    geojsonLayer.eachLayer(function(l) {
      if (l !== matchedLayer) {
        geojsonLayer.resetStyle(l);
      }
    });

    dashboardMap.fitBounds(matchedLayer.getBounds(), {
      padding: [30, 30],
      maxZoom: 9.5
    });

    matchedLayer.setStyle({
      weight: 3.5,
      color: '#0052cc',
      fillOpacity: 1
    });

    if (!L.Browser.ie && !L.Browser.opera && !L.Browser.edge) {
      matchedLayer.bringToFront();
    }

    const distName = matchedLayer.feature.properties.district;
    const stats = currentMapData[distName] || { total_projects: 0, status_text: '' };
    updateMapInfoPill(distName, stats);
  } else {
    resetMapZoom();
  }
}

function resetMapZoom() {
  if (!dashboardMap) return;
  if (geojsonLayer) {
    geojsonLayer.eachLayer(function(l) {
      geojsonLayer.resetStyle(l);
    });
  }
  if (odishaBounds) {
    dashboardMap.fitBounds(odishaBounds, { padding: [6, 6] });
  } else {
    dashboardMap.setView([20.5, 84.5], 6.8);
  }
  resetMapInfoPill();
}
