// ============================================================
// CONFIG
// ============================================================
// Block files are per borough: data/<DATASET>_<Scenario>_<Borough>.min.geojson
// Colors in each file are ranked within that borough only.
const DATASET = 'Jobs';
const ROUTES_FILE = 'data/routes_subway_SIR_Path_LIRR_MNR.min.geojson';
const STATIONS_FILE = 'data/rail_transit_stations.geojson';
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

function boroughFile(scenario, borough) {
  return `data/${DATASET}_${scenario}_${borough}.min.geojson`;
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
    [beforeMap, afterMap].forEach((map) => {
      ['routes-line', 'stations-point'].forEach((id) => {
        if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', vis);
      });
    });
  });
}

function addRoutes(map, geojson) {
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

function addStations(map) {
  map.addSource('stations', { type: 'geojson', data: STATIONS_FILE });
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

// ============================================================
// Map init — two synced maps for the swipe comparison
// ============================================================
const START_CENTER = [-73.95, 40.70];
const START_ZOOM = 10;

const beforeMap = new mapboxgl.Map({
  container: 'before',
  style: 'mapbox://styles/mapbox/light-v11',
  center: START_CENTER,
  zoom: START_ZOOM
});

const afterMap = new mapboxgl.Map({
  container: 'after',
  style: 'mapbox://styles/mapbox/light-v11',
  center: START_CENTER,
  zoom: START_ZOOM
});

const compare = new mapboxgl.Compare(beforeMap, afterMap, '#comparison-container', {
  orientation: 'vertical'
});

// ------------------------------------------------------------
// Title fade: as the divider is dragged toward one side, that side's
// title fades out, leaving only the title of the map taking up most of
// the screen. Both are fully visible while the divider is near the middle.
// ------------------------------------------------------------
const labelLeft = document.querySelector('.side-label-left');
const labelRight = document.querySelector('.side-label-right');
const compareContainer = document.getElementById('comparison-container');
const FADE_START = 0.10;  // divider this fraction from an edge -> title fully hidden
const FADE_END = 0.40;    // divider this fraction from an edge -> title fully visible

function smoothstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function updateLabelFade() {
  const swiper = compare._swiper || document.querySelector('[class^="compare-swiper"]');
  if (!swiper) return;
  const box = compareContainer.getBoundingClientRect();
  const s = swiper.getBoundingClientRect();
  const frac = ((s.left + s.width / 2) - box.left) / box.width; // 0 = far left, 1 = far right
  labelLeft.style.opacity = smoothstep(FADE_START, FADE_END, frac);
  labelRight.style.opacity = smoothstep(FADE_START, FADE_END, 1 - frac);
}

(function watchDivider() {
  // the compare plugin moves its control container (not the handle itself) via inline transform
  const mover = compare._controlContainer || document.querySelector('.mapboxgl-compare');
  if (mover) {
    new MutationObserver(updateLabelFade).observe(mover, { attributes: true, attributeFilter: ['style'] });
  }
  compare.on('slideend', updateLabelFade);
  window.addEventListener('resize', updateLabelFade);
  updateLabelFade();
})();

const loadingEl = document.getElementById('mapLoading');
let popupBefore = null;
let popupAfter = null;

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

function addChoropleth(map, geojson, sourceId) {
  map.addSource(sourceId, { type: 'geojson', data: geojson });
  // insert below the transit layers if they're already on the map
  const beforeId = map.getLayer('routes-line') ? 'routes-line' : undefined;
  map.addLayer({
    id: `${sourceId}-fill`,
    type: 'fill',
    source: sourceId,
    paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.8 }
  }, beforeId);
  map.addLayer({
    id: `${sourceId}-outline`,
    type: 'line',
    source: sourceId,
    paint: { 'line-color': '#ffffff', 'line-width': 0.1, 'line-opacity': 0.5 }
  }, beforeId);

  map.on('click', `${sourceId}-fill`, (e) => {
    const html = blockPopupHTML(e.features[0].properties);

    if (sourceId === 'blocks-before') {
      if (popupBefore) popupBefore.remove();
      popupBefore = new mapboxgl.Popup().setLngLat(e.lngLat).setHTML(html).addTo(map);
    } else {
      if (popupAfter) popupAfter.remove();
      popupAfter = new mapboxgl.Popup().setLngLat(e.lngLat).setHTML(html).addTo(map);
    }
  });

  map.on('mouseenter', `${sourceId}-fill`, () => { map.getCanvas().style.cursor = 'pointer'; });
  map.on('mouseleave', `${sourceId}-fill`, () => { map.getCanvas().style.cursor = ''; });
}

// ------------------------------------------------------------
// Borough switching: load (once) and show a borough's two files
// ------------------------------------------------------------
const boroughCache = {};   // borough -> { full, limited, bounds }
let requestedBorough = null;

async function getBoroughData(borough) {
  if (!boroughCache[borough]) {
    const [full, limited] = await Promise.all([
      loadData(boroughFile('Full_Service', borough)),
      loadData(boroughFile('Limited_Fare', borough))
    ]);
    boroughCache[borough] = { full, limited, bounds: getBounds(full) };
  }
  return boroughCache[borough];
}

function fitBorough(bounds) {
  // the compare plugin keeps the two maps in sync, so moving one moves both
  beforeMap.fitBounds(bounds, { padding: 40, duration: 800 });
}

async function showBorough(borough) {
  requestedBorough = borough;
  loadingEl.textContent = 'Loading data…';
  loadingEl.classList.add('visible');
  try {
    const data = await getBoroughData(borough);
    if (borough !== requestedBorough) return; // user picked another borough meanwhile

    if (popupBefore) popupBefore.remove();
    if (popupAfter) popupAfter.remove();

    if (beforeMap.getSource('blocks-before')) {
      beforeMap.getSource('blocks-before').setData(data.full);
      afterMap.getSource('blocks-after').setData(data.limited);
    } else {
      addChoropleth(beforeMap, data.full, 'blocks-before');
      addChoropleth(afterMap, data.limited, 'blocks-after');
    }
    fitBorough(data.bounds);
    loadingEl.classList.remove('visible');
  } catch (err) {
    console.error(err);
    loadingEl.textContent = 'Could not load data — check the console for details.';
  }
}

async function init() {
  try {
    const routesData = await loadData(ROUTES_FILE);
    // routes first so station dots draw on top of the lines
    addRoutes(beforeMap, routesData);
    addRoutes(afterMap, routesData);
    addStations(beforeMap);
    addStations(afterMap);
    renderLegend(COLOR_SCHEME_KEY);
  } catch (err) {
    console.error(err);
    loadingEl.textContent = 'Could not load data — check the console for details.';
    loadingEl.classList.add('visible');
    return;
  }
  showBorough(DEFAULT_BOROUGH);
}

let mapsLoaded = 0;
function tryInit() {
  mapsLoaded += 1;
  if (mapsLoaded === 2) init();
}
beforeMap.on('load', tryInit);
afterMap.on('load', tryInit);
