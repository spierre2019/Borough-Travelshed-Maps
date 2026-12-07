// ============================================================
// CONFIG
// ============================================================
// Block files are per borough: data/<DATASET>_Full_Service_<Borough>.min.geojson
// Colors in each file are ranked within that borough only.
const DATASET = 'Jobs';
const STATIONS_FILE = 'data/rail_transit_stations.geojson';
const ROUTES_FILE = 'data/routes_subway_SIR_Path_LIRR_MNR.min.geojson';
const TRANSIT_COLOR = '#000000'; // black -- routes and stations share it
const COLOR_SCHEME_KEY = 'jobs';

// value = the borough part of the file name, label = what the dropdown shows
const BOROUGHS = [
  { value: 'Bronx', label: 'Bronx' },
  { value: 'Brooklyn', label: 'Brooklyn' },
  { value: 'Manhattan', label: 'Manhattan' },
  { value: 'Queens', label: 'Queens' },
  { value: 'Staten_Island', label: 'Staten Island' }
];
const DEFAULT_BOROUGH = 'Manhattan';

function boroughFile(borough) {
  return `data/${DATASET}_Full_Service_${borough}.min.geojson`;
}

// Popup text for a block
function blockPopupHTML(p) {
  const fmt = (n) => Number(n).toLocaleString(undefined, { maximumFractionDigits: 0 });
  return `<div class="popup-title">Block ${p.blockid20}</div>
          <div class="popup-row">Jobs reachable in 60min: ${fmt(p.jobs_60)}</div>
          <div class="popup-row">Job Score with Decay Factor: ${fmt(p.job_score)}</div>
          <div class="popup-row">Percentile: ${p.category}</div>`;
}

// 20-step colormaps, low -> high. Each block's fill color is stored in the
// data's `color` field; these are only used to draw the legend gradient.
const COLOR_SCHEMES = {
  land: [
    '#fde725', '#dde318', '#bade28', '#95d840', '#75d054',
    '#56c667', '#3dbc74', '#29af7f', '#20a386', '#1f968b',
    '#238a8d', '#287d8e', '#2d718e', '#33638d', '#39558c',
    '#404688', '#453781', '#482576', '#481467', '#440154'
  ],
  jobs: [
    '#f0f921', '#f7e225', '#fccd25', '#feb72d', '#fca338',
    '#f79044', '#f07f4f', '#e76e5b', '#dd5e66', '#d14e72',
    '#c5407e', '#b6308b', '#a72197', '#9511a1', '#8305a7',
    '#6e00a8', '#5901a5', '#43039e', '#2c0594', '#0d0887'
  ]
};

function renderLegend(schemeKey) {
  const colors = COLOR_SCHEMES[schemeKey];
  const options = BOROUGHS.map((b) =>
    `<option value="${b.value}"${b.value === DEFAULT_BOROUGH ? ' selected' : ''}>${b.label}</option>`
  ).join('');
  const legendEl = document.getElementById('legend');
  legendEl.innerHTML = `
    <label class="borough-select">
      <span>Borough</span>
      <select id="boroughSelect">${options}</select>
    </label>
    <div class="ramp-horizontal" style="background: linear-gradient(to right, ${colors.join(', ')});"></div>
    <div class="ramp-horizontal-labels">
      <span>Lower Access</span>
      <span>Higher Access</span>
    </div>
    <div class="ramp-note">Colors compare blocks within the selected borough.</div>
    <label class="station-toggle">
      <input type="checkbox" id="stationToggle">
      <span>Show Rail &amp; Subway Stations and Routes</span>
    </label>
  `;

  document.getElementById('boroughSelect').addEventListener('change', (e) => {
    showBorough(e.target.value);
  });

  document.getElementById('stationToggle').addEventListener('change', (e) => {
    const vis = e.target.checked ? 'visible' : 'none';
    ['routes-line', 'stations-point'].forEach((id) => {
      if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', vis);
    });
  });
}

// ============================================================
// Map init
// ============================================================
const map = new mapboxgl.Map({
  container: 'map',
  style: 'mapbox://styles/mapbox/light-v11',
  center: [-73.95, 40.70],
  zoom: 10
});

map.addControl(new mapboxgl.NavigationControl({ showCompass: false }), 'top-left');

const loadingEl = document.getElementById('mapLoading');
let currentPopup = null;

async function loadData(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to load ${url}: ${res.status}`);
  return res.json();
}

// Bounding box [[west, south], [east, north]] of a FeatureCollection
function getBounds(geojson) {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  const visit = (c) => {
    if (typeof c[0] === 'number') {
      if (c[0] < w) w = c[0];
      if (c[0] > e) e = c[0];
      if (c[1] < s) s = c[1];
      if (c[1] > n) n = c[1];
    } else {
      c.forEach(visit);
    }
  };
  geojson.features.forEach((f) => { if (f.geometry) visit(f.geometry.coordinates); });
  return [[w, s], [e, n]];
}

function addRoutes(geojson) {
  map.addSource('routes', { type: 'geojson', data: geojson });
  map.addLayer({
    id: 'routes-line',
    type: 'line',
    source: 'routes',
    layout: { visibility: 'none', 'line-join': 'round', 'line-cap': 'round' }, // toggle starts off
    paint: {
      'line-color': TRANSIT_COLOR,
      'line-opacity': 0.6,
      'line-width': ['interpolate', ['linear'], ['zoom'], 9, 0.8, 14, 2.2]
    }
  });
}

function addStations(geojson) {
  map.addSource('stations', { type: 'geojson', data: geojson });
  map.addLayer({
    id: 'stations-point',
    type: 'circle',
    source: 'stations',
    layout: { visibility: 'none' }, // toggle starts off
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 1.2, 14, 3.2],
      'circle-color': TRANSIT_COLOR,
      'circle-stroke-color': '#ffffff',
      'circle-stroke-width': 1,
      'circle-opacity': 0.6,
      'circle-stroke-opacity': 0.6
    }
  });

  map.on('click', 'stations-point', (e) => {
    const p = e.features[0].properties;
    const type = p.layer === 'Subway' ? 'Subway' : 'MNR / LIRR';
    new mapboxgl.Popup()
      .setLngLat(e.lngLat)
      .setHTML(`<div class="popup-title">${type} Station</div>`)
      .addTo(map);
  });

  map.on('mouseenter', 'stations-point', () => { map.getCanvas().style.cursor = 'pointer'; });
  map.on('mouseleave', 'stations-point', () => { map.getCanvas().style.cursor = ''; });
}

function addBlocks(geojson) {
  map.addSource('blocks', { type: 'geojson', data: geojson });
  // keep blocks underneath the routes and stations
  map.addLayer({
    id: 'blocks-fill',
    type: 'fill',
    source: 'blocks',
    paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.8 }
  }, 'routes-line');
  map.addLayer({
    id: 'blocks-outline',
    type: 'line',
    source: 'blocks',
    paint: { 'line-color': '#ffffff', 'line-width': 0.1, 'line-opacity': 0.5 }
  }, 'routes-line');

  map.on('click', 'blocks-fill', (e) => {
    if (currentPopup) currentPopup.remove();
    currentPopup = new mapboxgl.Popup()
      .setLngLat(e.lngLat)
      .setHTML(blockPopupHTML(e.features[0].properties))
      .addTo(map);
  });

  map.on('mouseenter', 'blocks-fill', () => { map.getCanvas().style.cursor = 'pointer'; });
  map.on('mouseleave', 'blocks-fill', () => { map.getCanvas().style.cursor = ''; });
}

// ------------------------------------------------------------
// Borough switching: load (once) and show a borough's file
// ------------------------------------------------------------
const boroughCache = {};   // borough -> { data, bounds }
let requestedBorough = null;

async function getBoroughData(borough) {
  if (!boroughCache[borough]) {
    const data = await loadData(boroughFile(borough));
    boroughCache[borough] = { data, bounds: getBounds(data) };
  }
  return boroughCache[borough];
}

async function showBorough(borough) {
  requestedBorough = borough;
  loadingEl.textContent = 'Loading data…';
  loadingEl.classList.add('visible');
  try {
    const { data, bounds } = await getBoroughData(borough);
    if (borough !== requestedBorough) return; // user picked another borough meanwhile

    if (currentPopup) currentPopup.remove();
    if (map.getSource('blocks')) {
      map.getSource('blocks').setData(data);
    } else {
      addBlocks(data);
    }
    map.fitBounds(bounds, { padding: 40, duration: 800 });
    loadingEl.classList.remove('visible');
  } catch (err) {
    console.error(err);
    loadingEl.textContent = 'Could not load data — check the console for details.';
  }
}

async function init() {
  try {
    const [stationsData, routesData] = await Promise.all([
      loadData(STATIONS_FILE),
      loadData(ROUTES_FILE)
    ]);
    addRoutes(routesData);   // added before stations so station dots draw on top of the lines
    addStations(stationsData);
    renderLegend(COLOR_SCHEME_KEY);
  } catch (err) {
    console.error(err);
    loadingEl.textContent = 'Could not load data — check the console for details.';
    loadingEl.classList.add('visible');
    return;
  }
  showBorough(DEFAULT_BOROUGH);
}

map.on('load', init);
