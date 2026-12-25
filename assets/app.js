/* ==========================================================================
   ATLAS WEBGIS PORTFÓLIO — MOTOR INTERATIVO (MAPLIBRE GL JS + TURF + CHART)
   Modelo Reutilizável Geo-Peter (Zero-Build / Zero-Token)
   ========================================================================== */

let CONFIG = null;
let DASHBOARD = null;
let map = null;

const loadedGeojson = {};      // Cache de GeoJSONs (core + lazy-load)
const loadingPromises = {};    // Evita fetch duplicado em paralelo
const layerState = {};         // Estado atual { visivel, opacidade, loaded }
const rasterSamplers = {};     // Cache de Canvas 2D para leitura exata RGB (MapBiomas / Declividade)
const charts = {};             // Instâncias Chart.js

let currentBasemap = 'sat';
let terrain3DActive = false;
let raioXMode = false;
let measureMode = null;        // null | 'distance' | 'area'
let measurePoints = [];

let swipeActive = false;
let compareInstance = null;
let beforeMap = null;
let afterMap = null;

const ANCHORS = [
  'anchor-rasters',
  'anchor-polygons',
  'anchor-limits',
  'anchor-lines',
  'anchor-highlights'
];

// --------------------------------------------------------------------------
// 1. UTILITÁRIOS DE FORMATAÇÃO
// --------------------------------------------------------------------------
function fmtNum(v, dec = 2) {
  if (v === null || v === undefined || v === '' || Number.isNaN(Number(v))) return '—';
  return Number(v).toLocaleString('pt-BR', { minimumFractionDigits: dec, maximumFractionDigits: dec });
}

function fmtInt(v) {
  if (v === null || v === undefined || v === '' || Number.isNaN(Number(v))) return '—';
  return Math.round(Number(v)).toLocaleString('pt-BR');
}

function getProp(props, ...keys) {
  if (!props) return null;
  const low = keys.map(k => k.toLowerCase());
  for (const [k, v] of Object.entries(props)) {
    if (low.includes(k.toLowerCase()) && v !== null && v !== undefined && v !== '' && v !== '.') {
      return v;
    }
  }
  return null;
}

function rowHtml(label, val, unit = '') {
  if (val === null || val === undefined || val === '' || val === '—') return '';
  return `<div class="popup-row"><span class="popup-label">${label}:</span><span class="popup-val">${val}${unit ? ' ' + unit : ''}</span></div>`;
}

// --------------------------------------------------------------------------
// 2. BOOTSTRAP DA APLICAÇÃO
// --------------------------------------------------------------------------
async function initApp() {
  const statusEl = document.getElementById('loading-status');
  try {
    statusEl.textContent = 'Carregando configuração e indicadores auditados...';
    const [cfgResp, dashResp] = await Promise.all([
      fetch('data/config.json'),
      fetch('data/dashboard.json')
    ]);
    if (!cfgResp.ok || !dashResp.ok) {
      throw new Error('Falha ao carregar arquivos JSON de dados.');
    }
    CONFIG = await cfgResp.json();
    DASHBOARD = await dashResp.json();

    preencherMetadadosUI();
    initMap();
  } catch (err) {
    console.error(err);
    statusEl.innerHTML = `Erro ao carregar dados. Se abriu via <code>file://</code>, execute <strong>ABRIR_PORTFOLIO_LOCAL.bat</strong> ou <code>python -m http.server 8765</code>.`;
  }
}

function preencherMetadadosUI() {
  const p = CONFIG.projeto;
  const k = DASHBOARD.kpis;

  document.title = `${p.titulo} (${p.uf}) | Atlas WebGIS Portfólio`;
  document.getElementById('proj-titulo').textContent = p.titulo;
  document.getElementById('proj-uf').textContent = p.uf;
  document.getElementById('proj-subtitulo').textContent =
    `${fmtNum(k.area_albers_ha)} ha (Albers) • SIRGAS 2000 UTM ${p.zona_utm} (EPSG:${p.epsg_alvo}) • ${k.qtd_municipios} Municípios`;

  document.getElementById('hero-codigo').textContent = p.codigo;
  document.getElementById('hero-crs').textContent = `SIRGAS 2000 • UTM ${p.zona_utm}`;
  document.getElementById('hero-area-albers').textContent = `${fmtNum(k.area_albers_ha)} ha`;
  document.getElementById('hero-area-sub').textContent =
    `${fmtNum(k.area_albers_km2)} km² equivalentes (Albers) • UTM: ${fmtNum(k.area_utm_ha)} ha`;

  document.getElementById('kpi-veg-pct').textContent = `${fmtNum(k.veg_nativa_pct, 1)}%`;
  document.getElementById('kpi-veg-ha').textContent = `${fmtInt(k.veg_nativa_ha)} ha nativos`;
  document.getElementById('kpi-restr-pct').textContent = `${fmtNum(k.restrita_liq_pct, 1)}%`;
  document.getElementById('kpi-restr-ha').textContent = `${fmtInt(k.restrita_liq_ha)} ha (UnaryUnion)`;
  document.getElementById('kpi-mec-pct').textContent = `${fmtNum(k.mecanizavel_pct, 1)}%`;
  document.getElementById('kpi-cota-amp').textContent = `${fmtNum(k.cota_min_m, 0)}–${fmtNum(k.cota_max_m, 0)} m altitude`;
  document.getElementById('kpi-pop').textContent = fmtInt(k.populacao_2022);
  document.getElementById('kpi-hidro').textContent = `${fmtNum(k.drenagem_km, 0)} km rede BHO6`;

  // Popular seletor de municípios
  const sel = document.getElementById('select-municipio');
  sel.innerHTML = `<option value="">Municípios (${CONFIG.municipios_seletor.length})...</option>`;
  CONFIG.municipios_seletor.forEach(m => {
    const opt = document.createElement('option');
    opt.value = m.codigo_ibge;
    opt.textContent = `${m.municipio} (${fmtNum(m.pct_peso_ugrhi, 1)}%)`;
    sel.appendChild(opt);
  });

  // Modal info
  document.getElementById('modal-titulo').textContent = `${p.titulo} (${p.uf}) — Portfólio Técnico`;
  document.getElementById('modal-autor-info').innerHTML = `
    <span><strong>Autor:</strong> ${p.autor} • ${p.formacao}</span>
    <span><strong>Contato:</strong> <a href="mailto:${p.email}">${p.email}</a></span>
    <span><strong>Case relacionado:</strong> <a href="${p.portfolio_irmao_url}" target="_blank" rel="noopener">WebGIS IQA-MS 2024</a></span>
  `;

  // Inicializar estado das camadas
  for (const [id, cam] of Object.entries(CONFIG.camadas)) {
    layerState[id] = {
      visivel: !!cam.visivel,
      opacidade: cam.opacidade ?? 0.8,
      loaded: false
    };
  }

  renderTours();
  renderLayersPanel();
  renderDiagnosticoData();
  initCharts();
}

// --------------------------------------------------------------------------
// 3. INICIALIZAÇÃO DO MAPA & BASEMAPS SEM RELOAD
// --------------------------------------------------------------------------
function buildInitialStyle() {
  return {
    version: 8,
    sources: {
      'src-sat': {
        type: 'raster',
        tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
        tileSize: 256,
        attribution: 'Esri World Imagery | MapBiomas | Copernicus | IBGE | ANA | DAEE'
      },
      'src-dark': {
        type: 'raster',
        tiles: ['https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}'],
        tileSize: 256,
        maxzoom: 16,
        attribution: 'Esri Dark Gray Canvas | MapBiomas | Copernicus | IBGE | ANA'
      },
      'src-light': {
        type: 'raster',
        tiles: ['https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}'],
        tileSize: 256,
        maxzoom: 16,
        attribution: 'Esri Light Gray Canvas | MapBiomas | Copernicus | IBGE | ANA'
      },
      'src-osm': {
        type: 'raster',
        tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
        tileSize: 256,
        attribution: 'OpenStreetMap Contributors'
      },
      'empty-anchor-src': { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      'mun-highlight-src': { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      'raiox-marker-src': { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      'measure-src': { type: 'geojson', data: { type: 'FeatureCollection', features: [] } }
    },
    layers: [
      { id: 'basemap-sat', type: 'raster', source: 'src-sat', layout: { visibility: 'visible' } },
      { id: 'basemap-dark', type: 'raster', source: 'src-dark', layout: { visibility: 'none' } },
      { id: 'basemap-light', type: 'raster', source: 'src-light', layout: { visibility: 'none' } },
      { id: 'basemap-osm', type: 'raster', source: 'src-osm', layout: { visibility: 'none' } },

      // Camadas-âncora invisíveis para preservar Z-order independente da ordem de ativação
      { id: 'anchor-rasters', type: 'line', source: 'empty-anchor-src' },
      { id: 'anchor-polygons', type: 'line', source: 'empty-anchor-src' },
      { id: 'anchor-limits', type: 'line', source: 'empty-anchor-src' },
      { id: 'anchor-lines', type: 'line', source: 'empty-anchor-src' },
      { id: 'anchor-highlights', type: 'line', source: 'empty-anchor-src' },

      // Destaque municipal
      {
        id: 'mun-highlight-fill',
        type: 'fill',
        source: 'mun-highlight-src',
        paint: { 'fill-color': '#fbbf24', 'fill-opacity': 0.16 }
      },
      {
        id: 'mun-highlight-line',
        type: 'line',
        source: 'mun-highlight-src',
        paint: { 'line-color': '#fbbf24', 'line-width': 3.2 }
      },

      // Medição Turf.js
      {
        id: 'measure-fill',
        type: 'fill',
        source: 'measure-src',
        paint: { 'fill-color': '#f59e0b', 'fill-opacity': 0.25 }
      },
      {
        id: 'measure-line',
        type: 'line',
        source: 'measure-src',
        paint: { 'line-color': '#fbbf24', 'line-width': 2.5, 'line-dasharray': [2, 2] }
      },
      {
        id: 'measure-pts',
        type: 'circle',
        source: 'measure-src',
        paint: { 'circle-radius': 5, 'circle-color': '#ef4444', 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5 }
      },

      // Marcador Raio-X
      {
        id: 'raiox-point-ring',
        type: 'circle',
        source: 'raiox-marker-src',
        paint: { 'circle-radius': 11, 'circle-color': 'rgba(14, 165, 233, 0.25)', 'circle-stroke-color': '#38bdf8', 'circle-stroke-width': 2 }
      },
      {
        id: 'raiox-point-core',
        type: 'circle',
        source: 'raiox-marker-src',
        paint: { 'circle-radius': 4.5, 'circle-color': '#fff', 'circle-stroke-color': '#0284c7', 'circle-stroke-width': 2 }
      }
    ]
  };
}

function initMap() {
  const b = CONFIG.bbox;
  const cx = (b[0] + b[2]) / 2;
  const cy = (b[1] + b[3]) / 2;

  map = new maplibregl.Map({
    container: 'map',
    style: buildInitialStyle(),
    center: [cx, cy],
    zoom: 8.4,
    pitch: 15,
    preserveDrawingBuffer: true
  });

  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
  map.addControl(new maplibregl.ScaleControl({ maxWidth: 150, unit: 'metric' }), 'bottom-left');

  map.on('load', async () => {
    document.getElementById('loading-status').textContent = 'Carregando camadas temáticas principais...';
    await carregarCamadasIniciais();
    fitBaciaBounds(0);
    document.getElementById('loading-overlay').classList.add('hidden');
  });

  map.on('click', handleMapClick);
  map.on('mousemove', handleMapHover);
}

function fitBaciaBounds(duration = 1000) {
  if (!map || !CONFIG?.bbox) return;
  map.fitBounds(CONFIG.bbox, { padding: { top: 25, bottom: 35, left: 420, right: 35 }, duration });
}

// --------------------------------------------------------------------------
// 4. CARREGAMENTO SOB DEMANDA (CORE + LAZY-LOAD) E Z-ORDER
// --------------------------------------------------------------------------
async function fetchGeojsonData(id) {
  if (loadedGeojson[id]) return loadedGeojson[id];
  if (loadingPromises[id]) return loadingPromises[id];
  const cam = CONFIG.camadas[id];
  if (!cam || cam.tipo === 'raster') return null;

  loadingPromises[id] = fetch(cam.url)
    .then(r => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    })
    .then(data => {
      loadedGeojson[id] = data;
      return data;
    });
  return loadingPromises[id];
}

function getAnchorForLayer(cam) {
  if (cam.tipo === 'raster') return 'anchor-rasters';
  if (cam.id === 'limite') return 'anchor-limits';
  if (cam.tipo === 'line' || cam.tipo === 'line-outline') return 'anchor-lines';
  return 'anchor-polygons';
}

function addLayerToMapInstance(targetMap, id, cam, visivel, opacidade, useAnchors = true) {
  const vis = visivel ? 'visible' : 'none';
  const before = useAnchors ? getAnchorForLayer(cam) : undefined;

  if (cam.tipo === 'raster') {
    if (!targetMap.getSource(id)) {
      targetMap.addSource(id, {
        type: 'image',
        url: cam.url,
        coordinates: cam.coordinates
      });
    }
    if (!targetMap.getLayer(id + '-raster')) {
      targetMap.addLayer({
        id: id + '-raster',
        type: 'raster',
        source: id,
        layout: { visibility: vis },
        paint: {
          'raster-opacity': opacidade,
          'raster-resampling': cam.resampling || 'nearest'
        }
      }, before);
    }
    return;
  }

  const gj = loadedGeojson[id];
  if (!gj) return;

  if (!targetMap.getSource(id)) {
    targetMap.addSource(id, { type: 'geojson', data: gj });
  }

  if (cam.tipo === 'line-outline') {
    if (!targetMap.getLayer(id + '-line')) {
      targetMap.addLayer({
        id: id + '-line',
        type: 'line',
        source: id,
        layout: { visibility: vis, 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': ['coalesce', ['get', 'cor_stroke'], '#f8fafc'],
          'line-width': 2.6,
          'line-opacity': opacidade
        }
      }, before);
    }
  } else if (cam.tipo === 'line') {
    if (!targetMap.getLayer(id + '-line')) {
      const widthExpr = id === 'hidrografia'
        ? [
            'interpolate', ['linear'], ['zoom'],
            7, ['match', ['coalesce', ['get', 'ordem_strahler'], 3], 9, 2.4, 6, 1.8, 5, 1.2, 4, 0.9, 0.6],
            12, ['match', ['coalesce', ['get', 'ordem_strahler'], 3], 9, 4.5, 6, 3.2, 5, 2.2, 4, 1.6, 1.0]
          ]
        : ['interpolate', ['linear'], ['zoom'], 7, 1.0, 12, 2.4];

      targetMap.addLayer({
        id: id + '-line',
        type: 'line',
        source: id,
        layout: { visibility: vis, 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': ['coalesce', ['get', 'cor_stroke'], '#0284c7'],
          'line-width': widthExpr,
          'line-opacity': opacidade
        }
      }, before);
    }
  } else {
    if (!targetMap.getLayer(id + '-fill')) {
      targetMap.addLayer({
        id: id + '-fill',
        type: 'fill',
        source: id,
        layout: { visibility: vis },
        paint: {
          'fill-color': ['coalesce', ['get', 'cor_fill'], '#10b981'],
          'fill-opacity': opacidade
        }
      }, before);
    }
    if (!targetMap.getLayer(id + '-line')) {
      targetMap.addLayer({
        id: id + '-line',
        type: 'line',
        source: id,
        layout: { visibility: vis },
        paint: {
          'line-color': ['coalesce', ['get', 'cor_stroke'], '#1e293b'],
          'line-width': id === 'municipios' ? 0.9 : 0.7,
          'line-opacity': Math.min(0.9, opacidade + 0.2)
        }
      }, before);
    }
  }
}

async function ensureLayerOnMap(id) {
  const cam = CONFIG.camadas[id];
  if (!cam) return;
  const st = layerState[id];
  const badge = document.getElementById(`badge-${id}`);

  if (!st.loaded) {
    if (badge) {
      badge.textContent = 'Carregando...';
      badge.className = 'layer-badge loading';
    }
    if (cam.tipo !== 'raster') {
      await fetchGeojsonData(id);
    }
    addLayerToMapInstance(map, id, cam, st.visivel, st.opacidade, true);
    st.loaded = true;
    if (badge) {
      badge.textContent = cam.tipo === 'raster' ? 'Raster' : `${fmtInt(cam.count)} feições`;
      badge.className = 'layer-badge ready';
    }
  }
}

async function carregarCamadasIniciais() {
  // Ordem determinística para rasters + vetores core (lazy === false)
  const ordemIds = [
    'hipsometria', 'declividade', 'mapbiomas',
    'municipios', 'reservatorios', 'restricoes', 'limite', 'hidrografia'
  ].filter(id => CONFIG.camadas[id]);

  // Pré-busca em paralelo apenas dos GeoJSONs core (lazy: false)
  await Promise.all(
    ordemIds
      .filter(id => CONFIG.camadas[id].tipo !== 'raster')
      .map(id => fetchGeojsonData(id))
  );

  for (const id of ordemIds) {
    await ensureLayerOnMap(id);
  }
}

function setLayerVisibility(id, visible) {
  const cam = CONFIG.camadas[id];
  if (!cam) return;
  layerState[id].visivel = visible;
  const chk = document.getElementById(`chk-${id}`);
  if (chk) chk.checked = visible;

  const visStr = visible ? 'visible' : 'none';
  if (visible && !layerState[id].loaded) {
    ensureLayerOnMap(id).then(() => {
      applyVisibilityOnTarget(map, id, visStr);
      if (swipeActive && afterMap) syncSwipeRightMap();
    });
  } else {
    applyVisibilityOnTarget(map, id, visStr);
    if (swipeActive && afterMap) syncSwipeRightMap();
  }
}

function applyVisibilityOnTarget(targetMap, id, visStr) {
  ['-fill', '-line', '-raster'].forEach(suf => {
    if (targetMap.getLayer(id + suf)) {
      targetMap.setLayoutProperty(id + suf, 'visibility', visStr);
    }
  });
}

function setLayerOpacity(id, val) {
  layerState[id].opacidade = val;
  const lbl = document.getElementById(`opval-${id}`);
  if (lbl) lbl.textContent = `${Math.round(val * 100)}%`;

  if (map.getLayer(id + '-fill')) map.setPaintProperty(id + '-fill', 'fill-opacity', val);
  if (map.getLayer(id + '-line')) map.setPaintProperty(id + '-line', 'line-opacity', val);
  if (map.getLayer(id + '-raster')) map.setPaintProperty(id + '-raster', 'raster-opacity', val);
  if (swipeActive && afterMap) syncSwipeRightMap();
}

// --------------------------------------------------------------------------
// 5. PAINEL DE CAMADAS & LEGENDA
// --------------------------------------------------------------------------
function renderLayersPanel() {
  const container = document.getElementById('layers-container');
  container.innerHTML = '';

  CONFIG.grupos.forEach(grp => {
    const grpEl = document.createElement('div');
    grpEl.className = 'layer-group';
    grpEl.innerHTML = `<div class="layer-group-header">${grp.titulo}</div>`;

    grp.camadas.forEach(id => {
      const cam = CONFIG.camadas[id];
      const st = layerState[id];
      const badgeTxt = cam.lazy ? 'Sob demanda' : (cam.tipo === 'raster' ? 'Raster PNG' : `${fmtInt(cam.count)} feições`);

      const item = document.createElement('div');
      item.className = 'layer-item';
      item.innerHTML = `
        <div class="layer-row">
          <label class="layer-label">
            <input type="checkbox" id="chk-${id}" ${st.visivel ? 'checked' : ''} />
            <span>${cam.titulo}</span>
          </label>
          <span class="layer-badge" id="badge-${id}">${badgeTxt}</span>
        </div>
        <div class="opacity-row">
          <input type="range" id="rng-${id}" min="0" max="1" step="0.05" value="${st.opacidade}" />
          <span class="opacity-val" id="opval-${id}">${Math.round(st.opacidade * 100)}%</span>
        </div>
        <div class="legend-box" id="leg-${id}"></div>
      `;

      item.querySelector(`#chk-${id}`).addEventListener('change', e => setLayerVisibility(id, e.target.checked));
      item.querySelector(`#rng-${id}`).addEventListener('input', e => setLayerOpacity(id, parseFloat(e.target.value)));

      const legBox = item.querySelector(`#leg-${id}`);
      if (cam.legendas && cam.legendas.length > 0) {
        cam.legendas.forEach(l => {
          legBox.innerHTML += `
            <div class="legend-row">
              <span class="swatch" style="background:${l.cor}"></span>
              <span>${l.rotulo}</span>
            </div>
          `;
        });
      }

      grpEl.appendChild(item);
    });

    container.appendChild(grpEl);
  });

  document.getElementById('btn-reset-layers').addEventListener('click', () => {
    for (const [id, cam] of Object.entries(CONFIG.camadas)) {
      setLayerVisibility(id, !!cam.visivel);
    }
  });
}

// --------------------------------------------------------------------------
// 6. TOURS GUIADOS (STORYTELLING 3D) & SELETOR DE MUNICÍPIOS
// --------------------------------------------------------------------------
function renderTours() {
  const list = document.getElementById('tours-list');
  const nar = document.getElementById('tour-narrativa');
  list.innerHTML = '';

  (CONFIG.tours || []).forEach(t => {
    const btn = document.createElement('button');
    btn.className = 'tour-btn';
    btn.dataset.tourId = t.id;
    btn.innerHTML = `
      <div class="tour-title">
        <span>${t.titulo}</span>
        <span style="color:#38bdf8;font-size:12px;">→</span>
      </div>
      <div class="tour-sub">${t.subtitulo}</div>
    `;
    btn.addEventListener('click', () => ativarTour(t, btn, nar));
    list.appendChild(btn);
  });
}

async function ativarTour(tour, btnEl, narEl) {
  document.querySelectorAll('.tour-btn').forEach(b => b.classList.remove('active'));
  btnEl.classList.add('active');
  narEl.textContent = tour.narrativa;
  narEl.classList.remove('hidden');

  if (tour.camadas_sugeridas) {
    const keep = new Set(tour.camadas_sugeridas);
    for (const id of Object.keys(CONFIG.camadas)) {
      if (keep.has(id)) {
        await ensureLayerOnMap(id);
        setLayerVisibility(id, true);
      } else if (id !== 'limite') {
        setLayerVisibility(id, false);
      }
    }
  }

  setTerrain3D(!!tour.terrain3d, false);

  if (tour.modo === 'bbox' && tour.bbox) {
    map.fitBounds(tour.bbox, { padding: { top: 25, bottom: 35, left: 420, right: 35 }, pitch: tour.pitch || 15, bearing: tour.bearing || 0, duration: 1600 });
  } else if (tour.center) {
    map.flyTo({
      center: tour.center,
      zoom: tour.zoom || 10.5,
      pitch: tour.pitch || 50,
      bearing: tour.bearing || 0,
      duration: 2200,
      essential: true
    });
  }
}

async function focarMunicipio(codIbge) {
  const card = document.getElementById('mun-focus-card');
  if (!codIbge) {
    limparFocoMunicipio();
    return;
  }
  const m = CONFIG.municipios_seletor.find(x => x.codigo_ibge === codIbge);
  if (!m) return;

  await fetchGeojsonData('municipios');
  const fc = loadedGeojson['municipios'];
  const feat = fc?.features?.find(f => String(f.properties.codigo_ibge) === String(codIbge));
  if (feat && map.getSource('mun-highlight-src')) {
    map.getSource('mun-highlight-src').setData({ type: 'FeatureCollection', features: [feat] });
  }

  map.fitBounds(m.bbox, { padding: { top: 35, bottom: 35, left: 420, right: 50 }, duration: 1400 });

  document.getElementById('mun-focus-classe').textContent = m.classe_insercao;
  document.getElementById('mun-focus-nome').textContent = `${m.municipio} (IBGE ${m.codigo_ibge})`;
  document.getElementById('mun-focus-stats').innerHTML = `
    <div class="mun-stat-item"><span>Área na UGRHI</span><strong>${fmtNum(m.area_bacia_ha)} ha</strong></div>
    <div class="mun-stat-item"><span>Peso na Bacia</span><strong>${fmtNum(m.pct_peso_ugrhi, 2)}%</strong></div>
    <div class="mun-stat-item"><span>% do Município</span><strong>${fmtNum(m.pct_mun_bacia, 2)}%</strong></div>
    <div class="mun-stat-item"><span>Fuso Sede</span><strong>UTM ${m.fuso_sede}</strong></div>
  `;
  card.classList.remove('hidden');
}

function limparFocoMunicipio() {
  document.getElementById('select-municipio').value = '';
  document.getElementById('mun-focus-card').classList.add('hidden');
  if (map?.getSource('mun-highlight-src')) {
    map.getSource('mun-highlight-src').setData({ type: 'FeatureCollection', features: [] });
  }
}

// --------------------------------------------------------------------------
// 7. GRÁFICOS CHART.JS & PAINEL DIAGNÓSTICO
// --------------------------------------------------------------------------
function initCharts() {
  if (typeof Chart === 'undefined') return;
  Chart.defaults.color = '#94a3b8';
  Chart.defaults.font.family = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';

  // 7.1 MapBiomas 2025 (Top 6 + Outros)
  const mb = DASHBOARD.mapbiomas || [];
  const topMb = mb.slice(0, 6);
  const outrosMbPct = mb.slice(6).reduce((acc, x) => acc + x.pct, 0);
  if (outrosMbPct > 0) {
    topMb.push({ classe: 'Demais Classes', pct: Number(outrosMbPct.toFixed(2)), cor: '#64748b' });
  }

  const elMb = document.getElementById('chartMapBiomas');
  if (elMb) {
    charts.mb = new Chart(elMb, {
      type: 'doughnut',
      data: {
        labels: topMb.map(x => x.classe),
        datasets: [{ data: topMb.map(x => x.pct), backgroundColor: topMb.map(x => x.cor), borderColor: '#0f172a', borderWidth: 2 }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '62%',
        plugins: {
          legend: { position: 'right', labels: { boxWidth: 10, font: { size: 10 } } },
          tooltip: { callbacks: { label: ctx => ` ${ctx.label}: ${fmtNum(ctx.raw, 2)}%` } }
        }
      }
    });
  }

  // Lista detalhada MapBiomas
  const mbList = document.getElementById('mapbiomas-mini-list');
  if (mbList) {
    mbList.innerHTML = mb.slice(0, 10).map(item => `
      <div class="mini-row">
        <div class="mini-row-left"><span class="swatch" style="background:${item.cor}"></span><span>${item.classe}</span></div>
        <strong>${fmtNum(item.pct, 2)}%</strong>
      </div>
    `).join('');
  }

  // 7.2 Balanço Restrições
  const res = DASHBOARD.restricoes;
  const elRes = document.getElementById('chartRestricoes');
  if (elRes && res) {
    charts.res = new Chart(elRes, {
      type: 'doughnut',
      data: {
        labels: ['Área Restrita Líquida (UnaryUnion)', 'Área Livre Mapeada'],
        datasets: [{ data: [res.pct_liquido, res.pct_livre], backgroundColor: ['#f59e0b', '#10b981'], borderColor: '#0f172a', borderWidth: 2 }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '65%',
        plugins: {
          legend: { position: 'bottom', labels: { boxWidth: 10, font: { size: 10.5 } } },
          tooltip: { callbacks: { label: ctx => ` ${ctx.label}: ${fmtNum(ctx.raw, 2)}%` } }
        }
      }
    });
  }

  // 7.3 Declividade Embrapa
  const dec = DASHBOARD.declividade || [];
  const elDec = document.getElementById('chartDeclividade');
  if (elDec) {
    charts.dec = new Chart(elDec, {
      type: 'bar',
      data: {
        labels: dec.map(d => d.classe),
        datasets: [{ label: '% da Bacia', data: dec.map(d => d.pct), backgroundColor: dec.map(d => d.cor), borderRadius: 4 }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        indexAxis: 'y',
        plugins: { legend: { display: false } },
        scales: {
          x: { grid: { color: '#1e293b' }, ticks: { font: { size: 10 } } },
          y: { grid: { display: false }, ticks: { font: { size: 10 }, color: '#e2e8f0' } }
        }
      }
    });
  }

  // 7.4 Aquíferos (omite 'Sem dado' para manter rótulos limpos)
  const aq = (DASHBOARD.aquiferos || []).filter(a => !String(a.nome).toLowerCase().includes('sem dado'));
  const elAq = document.getElementById('chartAquiferos');
  if (elAq) {
    charts.aq = new Chart(elAq, {
      type: 'bar',
      data: {
        labels: aq.map(a => `${a.nome} (${a.sigla})`),
        datasets: [{ label: '% da Bacia', data: aq.map(a => a.pct), backgroundColor: aq.map(a => a.cor), borderRadius: 4 }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { grid: { display: false }, ticks: { font: { size: 10.5 }, color: '#e2e8f0', maxRotation: 0 } },
          y: { grid: { color: '#1e293b' }, ticks: { font: { size: 10 } } }
        }
      }
    });
  }

  // 7.5 Solos
  const solos = (DASHBOARD.solos || []).slice(0, 7);
  const elSolos = document.getElementById('chartSolos');
  if (elSolos) {
    charts.solos = new Chart(elSolos, {
      type: 'bar',
      data: {
        labels: solos.map(s => s.classe),
        datasets: [{ label: '% da Bacia', data: solos.map(s => s.pct), backgroundColor: solos.map(s => s.cor), borderRadius: 4 }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        indexAxis: 'y',
        plugins: { legend: { display: false } },
        scales: {
          x: { grid: { color: '#1e293b' }, ticks: { font: { size: 10 } } },
          y: { grid: { display: false }, ticks: { font: { size: 10 }, color: '#e2e8f0' } }
        }
      }
    });
  }
}

function renderDiagnosticoData() {
  // ZAA bars
  const zaaDiv = document.getElementById('zaa-bars');
  if (zaaDiv) {
    zaaDiv.innerHTML = (DASHBOARD.zaa || []).map(z => `
      <div class="zaa-item">
        <div class="zaa-top"><span>ZAA: ${z.classe}</span><strong>${fmtNum(z.pct, 2)}%</strong></div>
        <div class="zaa-track"><div class="zaa-fill" style="width:${z.pct}%; background:${z.cor}"></div></div>
      </div>
    `).join('');
  }

  // Geologia list
  const geoDiv = document.getElementById('geologia-list');
  if (geoDiv) {
    geoDiv.innerHTML = (DASHBOARD.geologia || []).slice(0, 8).map(g => `
      <div class="mini-row">
        <div class="mini-row-left"><span class="swatch" style="background:${g.cor}"></span><span>${g.unidade} (${g.sigla})</span></div>
        <strong>${fmtNum(g.pct, 1)}%</strong>
      </div>
    `).join('');
  }

  // Morfometria (formatação numérica PT-BR)
  const morfoDiv = document.getElementById('morfometria-grid');
  if (morfoDiv) {
    const filtroKeys = ['Perímetro', 'Comprimento Axial', 'Gravelius', 'Circularidade', 'Horton', 'Densidade', 'Ordem Máxima', 'Tempo de Concentração'];
    const itens = (DASHBOARD.morfometria || []).filter(m => filtroKeys.some(k => m.indicador.includes(k)));
    morfoDiv.innerHTML = itens.map(m => {
      const valFmt = /^\d+(\.\d+)?$/.test(String(m.valor).trim()) ? String(m.valor).replace('.', ',') : m.valor;
      return `
      <div class="morfo-item" title="${m.diagnostico}">
        <span>${m.indicador.replace(/\(.*?\)/g, '').trim()}</span>
        <strong>${valFmt} ${m.unidade !== '-' ? m.unidade : ''}</strong>
      </div>`;
    }).join('');
  }

  // Áreas protegidas
  const restrDiv = document.getElementById('restricoes-lista');
  const restrLbl = document.getElementById('restr-count-lbl');
  if (restrDiv) {
    const itens = (DASHBOARD.restricoes?.itens || []).filter(i => i.area_ha >= 50).slice(0, 20);
    if (restrLbl) restrLbl.textContent = `${DASHBOARD.restricoes?.itens?.length || 0} polígonos`;
    restrDiv.innerHTML = itens.map(i => `
      <div class="restr-card">
        <div>
          <span class="restr-cat">${i.categoria}</span>
          <strong>${i.nome}</strong>
        </div>
        <div style="text-align:right; flex-shrink:0;">
          <strong>${fmtNum(i.pct, 2)}%</strong>
          <div style="font-size:10px; color:#94a3b8">${fmtInt(i.area_ha)} ha</div>
        </div>
      </div>
    `).join('');
  }
}

// --------------------------------------------------------------------------
// 8. CLIQUE NO MAPA: MEDIÇÃO | RAIO-X PONTUAL | POPUP INTELIGENTE
// --------------------------------------------------------------------------
function handleMapHover(e) {
  if (measureMode || raioXMode) {
    map.getCanvas().style.cursor = 'crosshair';
    return;
  }
  const clickLayers = getActiveClickableLayerIds();
  if (clickLayers.length === 0) {
    map.getCanvas().style.cursor = '';
    return;
  }
  const feats = map.queryRenderedFeatures(e.point, { layers: clickLayers });
  map.getCanvas().style.cursor = feats.length > 0 ? 'pointer' : '';
}

function getActiveClickableLayerIds() {
  // Prioridade de cima para baixo
  const ordem = [
    'restricoes-fill', 'reservatorios-fill', 'hidrografia-line', 'rodovias-line',
    'municipios-fill', 'aquiferos-fill', 'geologia-fill', 'geomorfologia-fill',
    'solos-fill', 'zaa-fill'
  ];
  return ordem.filter(lid => map.getLayer(lid) && map.getLayoutProperty(lid, 'visibility') === 'visible');
}

async function handleMapClick(e) {
  if (measureMode) {
    registrarPontoMedicao(e.lngLat);
    return;
  }
  if (raioXMode) {
    await executarRaioXPontual(e.lngLat);
    return;
  }

  const clickLayers = getActiveClickableLayerIds();
  if (clickLayers.length === 0) return;

  const feats = map.queryRenderedFeatures(e.point, { layers: clickLayers });
  if (feats.length > 0) {
    abrirPopupFeicao(e, feats[0], map);
  }
}

function abrirPopupFeicao(e, feat, targetMap) {
  const layerId = feat.layer.id.replace(/-(fill|line)$/, '');
  const p = feat.properties || {};
  let badge = CONFIG.camadas[layerId]?.titulo || layerId;
  let title = '';
  let subtitle = '';
  let rows = '';

  if (layerId === 'municipios') {
    badge = 'GOVERNANÇA MUNICIPAL';
    title = getProp(p, 'municipio') || 'Município';
    subtitle = getProp(p, 'classe_insercao') || '';
    rows += rowHtml('Código IBGE', getProp(p, 'codigo_ibge'));
    rows += rowHtml('Fuso Sede', `UTM ${getProp(p, 'fuso_sede')}`);
    rows += rowHtml('Área na Bacia', fmtNum(getProp(p, 'area_bacia_ha')), 'ha');
    rows += rowHtml('% do Município na Bacia', fmtNum(getProp(p, 'pct_mun_bacia')), '%');
    rows += rowHtml('Peso na UGRHI', fmtNum(getProp(p, 'pct_peso_ugrhi')), '%');
  } else if (layerId === 'reservatorios') {
    badge = 'RESERVATÓRIO / MASSA D\'ÁGUA';
    title = getProp(p, 'nome_reservatorio') || 'Espelho d\'Água';
    subtitle = getProp(p, 'fonte') || 'IDESP / ANA';
    rows += rowHtml('Área Cartografada', fmtNum(getProp(p, 'area_ha')), 'ha');
    rows += rowHtml('% da Bacia', fmtNum(getProp(p, 'pct_mun'), 3), '%');
  } else if (layerId === 'hidrografia') {
    badge = 'REDE HIDROGRÁFICA (BHO6 ANA)';
    title = getProp(p, 'nome_rio') || 'Curso d\'Água';
    subtitle = `Ordem de Strahler ${getProp(p, 'ordem_strahler') || '-'} • ${getProp(p, 'regime') || 'Permanente'}`;
    rows += rowHtml('Domínio', getProp(p, 'dominio'));
    rows += rowHtml('Extensão do Trecho', fmtNum(getProp(p, 'extensao_km')), 'km');
    rows += rowHtml('Ottobacia', getProp(p, 'codigo_ottobacia'));
  } else if (layerId === 'restricoes') {
    badge = 'ÁREA PROTEGIDA / RESTRIÇÃO';
    title = getProp(p, 'nome_area') || 'Área Protegida';
    subtitle = getProp(p, 'categoria') || '';
    rows += rowHtml('Subtipo', getProp(p, 'subtipo_snuc'));
    rows += rowHtml('Área Incidente', fmtNum(getProp(p, 'area_ha')), 'ha');
    rows += rowHtml('% da Bacia', fmtNum(getProp(p, 'pct_mun'), 3), '%');
  } else if (layerId === 'aquiferos') {
    badge = 'SISTEMA AQUÍFERO (IG / DAEE)';
    title = `Aquífero ${getProp(p, 'DNOMEAQUFR') || ''}`;
    subtitle = `Sigla: ${getProp(p, 'DSIGLAAQUF') || '-'}`;
    rows += rowHtml('Rocha Principal', getProp(p, 'DROCHAPRIN'));
    rows += rowHtml('Vazão Média', getProp(p, 'NINTRVVAZA'), 'm³/h');
    rows += rowHtml('Comportamento', getProp(p, 'DTIPOCARCT'));
    rows += rowHtml('Área na Bacia', fmtNum(getProp(p, 'area_ha')), 'ha');
  } else if (layerId === 'geologia') {
    badge = 'GEOLOGIA (SGB / CPRM)';
    title = `${getProp(p, 'HIERARQUIA') || ''} ${getProp(p, 'NOME_UNIDA') || ''}`.trim();
    subtitle = `Sigla: ${getProp(p, 'SIGLA_UNID') || '-'} • ${getProp(p, 'PERIODO_MA') || ''}`;
    rows += rowHtml('Litotipo Principal', getProp(p, 'LITOTIPO1'));
    rows += rowHtml('Litotipo Secundário', getProp(p, 'LITOTIPO2'));
    rows += rowHtml('Classe de Rocha', getProp(p, 'CLASSE_ROC'));
    rows += rowHtml('Sistema Deposicional', getProp(p, 'SISTSEDIME'));
    rows += rowHtml('Área Mapeada', fmtNum(getProp(p, 'area_ha')), 'ha');
  } else if (layerId === 'solos') {
    badge = 'PEDOLOGIA (ROSSI 2017 / SiBCS)';
    title = `${getProp(p, 'Ordem') || 'Solo'} (${getProp(p, 'Unid_mapea') || '-'})`;
    subtitle = getProp(p, 'Subordem') || '';
    rows += rowHtml('Textura', getProp(p, 'Textura_1'));
    rows += rowHtml('Trofismo', getProp(p, 'Trofismo'));
    rows += rowHtml('Profundidade', getProp(p, 'Profundida'));
    rows += rowHtml('Relevo', getProp(p, 'Relevo'));
    rows += rowHtml('Área Mapeada', fmtNum(getProp(p, 'area_ha')), 'ha');
  } else if (layerId === 'geomorfologia') {
    badge = 'GEOMORFOLOGIA (IBGE)';
    title = getProp(p, 'nm_unidade') || 'Unidade Geomorfológica';
    subtitle = getProp(p, 'nm_regiao') || '';
    rows += rowHtml('Domínio', getProp(p, 'nm_dominio'));
    rows += rowHtml('Modelado', getProp(p, 'categoria'));
    rows += rowHtml('Símbolo', getProp(p, 'letra_simb'));
    rows += rowHtml('Área Mapeada', fmtNum(getProp(p, 'area_ha')), 'ha');
  } else if (layerId === 'zaa') {
    badge = 'ZONEAMENTO AGROAMBIENTAL (SEMIL-SP)';
    title = getProp(p, 'classe_zaa') || 'Classe ZAA';
    rows += rowHtml('Área na Bacia', fmtNum(getProp(p, 'area_ha')), 'ha');
    rows += rowHtml('% da Bacia', fmtNum(getProp(p, 'pct_mun')), '%');
  } else if (layerId === 'rodovias') {
    badge = 'MALHA RODOVIÁRIA';
    title = getProp(p, 'codtrechor') || getProp(p, 'nome') || 'Rodovia / Estrada';
    subtitle = `Jurisdição: ${getProp(p, 'jurisdicao') || '-'}`;
    rows += rowHtml('Extensão do Trecho', fmtNum(getProp(p, 'extensao_km')), 'km');
  }

  new maplibregl.Popup({ maxWidth: '330px' })
    .setLngLat(e.lngLat)
    .setHTML(`<div class="popup-badge">${badge}</div><div class="popup-title">${title}</div>${subtitle ? `<div class="popup-subtitle">${subtitle}</div>` : ''}${rows}`)
    .addTo(targetMap);
}

// --------------------------------------------------------------------------
// 9. RAIO-X TERRITORIAL PONTUAL (TURF.JS + CANVAS PIXEL SAMPLING)
// --------------------------------------------------------------------------
async function getRasterSampler(id) {
  if (rasterSamplers[id]) return rasterSamplers[id];
  const cam = CONFIG.camadas[id];
  if (!cam || cam.tipo !== 'raster') return null;

  rasterSamplers[id] = new Promise(resolve => {
    const img = new Image();
    img.onload = () => {
      try {
        const cvs = document.createElement('canvas');
        cvs.width = img.naturalWidth;
        cvs.height = img.naturalHeight;
        const ctx = cvs.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0);
        resolve({ cvs, ctx, w: cvs.width, h: cvs.height, cam });
      } catch (e) {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = cam.url;
  });
  return rasterSamplers[id];
}

async function sampleRasterAtLngLat(id, lng, lat) {
  const s = await getRasterSampler(id);
  if (!s || !s.cam.bounds3857) return null;
  const [xmin, ymin, xmax, ymax] = s.cam.bounds3857;
  const xMerc = lng * 20037508.342789244 / 180.0;
  const latRad = Math.max(-85, Math.min(85, lat)) * Math.PI / 180.0;
  const yMerc = Math.log(Math.tan(Math.PI / 4 + latRad / 2)) * 6378137.0;

  if (xMerc < xmin || xMerc > xmax || yMerc < ymin || yMerc > ymax) return null;
  const px = Math.min(s.w - 1, Math.max(0, Math.floor(((xMerc - xmin) / (xmax - xmin)) * s.w)));
  const py = Math.min(s.h - 1, Math.max(0, Math.floor(((ymax - yMerc) / (ymax - ymin)) * s.h)));

  try {
    const d = s.ctx.getImageData(px, py, 1, 1).data;
    if (d[3] === 0) return null;
    const key = `${d[0]},${d[1]},${d[2]}`;
    return s.cam.lookup?.[key] || null;
  } catch (e) {
    return null;
  }
}

function findFeatureContaining(layerId, pt) {
  const fc = loadedGeojson[layerId];
  if (!fc || !fc.features) return [];
  const hits = [];
  for (const f of fc.features) {
    try {
      if (turf.booleanPointInPolygon(pt, f)) hits.push(f.properties);
    } catch (e) {}
  }
  return hits;
}

async function preloadRaioXDatasets() {
  const ids = ['limite', 'municipios', 'aquiferos', 'geologia', 'geomorfologia', 'solos', 'zaa', 'restricoes'];
  await Promise.all(ids.filter(id => CONFIG.camadas[id]).map(id => fetchGeojsonData(id)));
  await Promise.all(['mapbiomas', 'declividade'].filter(id => CONFIG.camadas[id]).map(id => getRasterSampler(id)));
}

async function executarRaioXPontual(lngLat) {
  const out = document.getElementById('raiox-output');
  ativarAba('tab-tools');
  out.innerHTML = `<div class="raiox-placeholder">Consultando camadas vetoriais e matrizes raster...</div>`;

  if (map.getSource('raiox-marker-src')) {
    map.getSource('raiox-marker-src').setData({
      type: 'FeatureCollection',
      features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [lngLat.lng, lngLat.lat] } }]
    });
  }

  await preloadRaioXDatasets();
  const pt = turf.point([lngLat.lng, lngLat.lat]);
  const dentro = findFeatureContaining('limite', pt).length > 0;

  if (!dentro) {
    out.innerHTML = `
      <div class="raiox-coords"><span>Lat ${lngLat.lat.toFixed(5)}, Lng ${lngLat.lng.toFixed(5)}</span><span style="color:#f87171">Fora da Bacia</span></div>
      <div class="raiox-placeholder">O ponto clicado está fora do divisor oficial da ${CONFIG.projeto.titulo}.</div>
    `;
    return;
  }

  const munHit = findFeatureContaining('municipios', pt)[0];
  const aqHit = findFeatureContaining('aquiferos', pt)[0];
  const geoHit = findFeatureContaining('geologia', pt)[0];
  const geomorfHit = findFeatureContaining('geomorfologia', pt)[0];
  const soloHit = findFeatureContaining('solos', pt)[0];
  const zaaHit = findFeatureContaining('zaa', pt)[0];
  const restrHits = findFeatureContaining('restricoes', pt);
  const mbPixel = await sampleRasterAtLngLat('mapbiomas', lngLat.lng, lngLat.lat);
  const decPixel = await sampleRasterAtLngLat('declividade', lngLat.lng, lngLat.lat);

  const restrHtml = restrHits.length > 0
    ? restrHits.map(r => `<span style="color:#fbbf24">• ${r.nome_area} (${r.categoria})</span>`).join('<br>')
    : '<span style="color:#34d399">Nenhuma UC, Reserva ou sítio mapeado neste ponto</span>';

  out.innerHTML = `
    <div class="raiox-coords">
      <span>Lat ${lngLat.lat.toFixed(5)} | Lng ${lngLat.lng.toFixed(5)}</span>
      <span style="color:#34d399">Dentro da UGRHI</span>
    </div>
    <div class="raiox-row"><span class="raiox-lbl">Município (IBGE)</span><span class="raiox-val">${munHit ? `${munHit.municipio} (${fmtNum(munHit.pct_mun_bacia, 1)}% na bacia)` : '—'}</span></div>
    <div class="raiox-row"><span class="raiox-lbl">Uso do Solo (MapBiomas 2025)</span><span class="raiox-val">${mbPixel ? `${mbPixel.classe} (${mbPixel.macro})` : '—'}</span></div>
    <div class="raiox-row"><span class="raiox-lbl">Declividade (Embrapa 30m)</span><span class="raiox-val">${decPixel ? decPixel.classe : '—'}</span></div>
    <div class="raiox-row"><span class="raiox-lbl">Zoneamento Agroambiental (ZAA)</span><span class="raiox-val">${zaaHit ? zaaHit.classe_zaa : '—'}</span></div>
    <div class="raiox-row"><span class="raiox-lbl">Sistema Aquífero (IG/DAEE)</span><span class="raiox-val">${aqHit ? `${aqHit.DNOMEAQUFR} (${aqHit.DSIGLAAQUF}) • ${aqHit.NINTRVVAZA} m³/h` : '—'}</span></div>
    <div class="raiox-row"><span class="raiox-lbl">Geologia (CPRM)</span><span class="raiox-val">${geoHit ? `${geoHit.NOME_UNIDA} (${geoHit.SIGLA_UNID}) — ${geoHit.LITOTIPO1 || ''}` : '—'}</span></div>
    <div class="raiox-row"><span class="raiox-lbl">Pedologia (Rossi 2017)</span><span class="raiox-val">${soloHit ? `${soloHit.Ordem} (${soloHit.Unid_mapea}) — ${soloHit.Textura_1 || ''}` : '—'}</span></div>
    <div class="raiox-row"><span class="raiox-lbl">Geomorfologia (IBGE)</span><span class="raiox-val">${geomorfHit ? `${geomorfHit.nm_unidade}` : '—'}</span></div>
    <div class="raiox-row"><span class="raiox-lbl">Restrições &amp; Áreas Protegidas</span><span class="raiox-val">${restrHtml}</span></div>
  `;
}

// --------------------------------------------------------------------------
// 10. TERRENO 3D REAL, MEDIÇÃO TURF.JS & MODO COMPARADOR (SWIPE)
// --------------------------------------------------------------------------
function setTerrain3D(ligar, animar = true) {
  terrain3DActive = ligar;
  const btn = document.getElementById('btn-toggle-3d');
  if (ligar) {
    if (!map.getSource('terrain-dem')) {
      map.addSource('terrain-dem', {
        type: 'raster-dem',
        tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
        encoding: 'terrarium',
        tileSize: 256,
        maxzoom: 15
      });
    }
    map.setTerrain({ source: 'terrain-dem', exaggeration: 2.2 });
    if (animar) map.easeTo({ pitch: 58, bearing: -22, duration: 1300 });
    btn.classList.add('active');
  } else {
    map.setTerrain(null);
    if (animar) map.easeTo({ pitch: 15, bearing: 0, duration: 1000 });
    btn.classList.remove('active');
  }
}

function registrarPontoMedicao(lngLat) {
  measurePoints.push([lngLat.lng, lngLat.lat]);
  const src = map.getSource('measure-src');
  const toast = document.getElementById('measure-result');

  if (measureMode === 'distance') {
    if (measurePoints.length === 1) {
      src.setData(turf.point(measurePoints[0]));
      toast.textContent = '1º ponto marcado. Continue clicando para medir distância.';
    } else {
      const line = turf.lineString(measurePoints);
      const km = turf.length(line, { units: 'kilometers' });
      toast.textContent = km >= 1 ? `Distância: ${fmtNum(km, 2)} km` : `Distância: ${fmtInt(km * 1000)} m`;
      src.setData(line);
    }
  } else if (measureMode === 'area') {
    if (measurePoints.length < 3) {
      src.setData(measurePoints.length === 1 ? turf.point(measurePoints[0]) : turf.lineString(measurePoints));
      toast.textContent = `Marque ao menos 3 pontos (${measurePoints.length}/3)...`;
    } else {
      const poly = turf.polygon([[...measurePoints, measurePoints[0]]]);
      const ha = turf.area(poly) / 10000.0;
      toast.textContent = `Área medida: ${fmtNum(ha, 2)} ha (${fmtNum(ha / 100, 3)} km²)`;
      src.setData(poly);
    }
  }
}

function limparMedicoes() {
  measureMode = null;
  measurePoints = [];
  document.getElementById('measure-toast').classList.add('hidden');
  document.getElementById('btn-measure-distance').classList.remove('active');
  document.getElementById('btn-measure-area').classList.remove('active');
  if (map?.getSource('measure-src')) {
    map.getSource('measure-src').setData({ type: 'FeatureCollection', features: [] });
  }
}

async function syncSwipeRightMap() {
  if (!afterMap) return;
  const preset = document.getElementById('swipe-preset').value;

  const alvoVisivel = {};
  for (const id of Object.keys(CONFIG.camadas)) {
    if (preset === 'current') {
      alvoVisivel[id] = layerState[id].visivel;
    } else {
      alvoVisivel[id] = (id === 'limite' || id === preset || (preset === 'restricoes' && id === 'hidrografia'));
    }
  }

  for (const [id, cam] of Object.entries(CONFIG.camadas)) {
    if (alvoVisivel[id] && cam.tipo !== 'raster' && !loadedGeojson[id]) {
      await fetchGeojsonData(id);
    }
    if (cam.tipo === 'raster' || loadedGeojson[id]) {
      addLayerToMapInstance(afterMap, id, cam, alvoVisivel[id], layerState[id].opacidade, true);
      applyVisibilityOnTarget(afterMap, id, alvoVisivel[id] ? 'visible' : 'none');
    }
  }

  if (terrain3DActive) {
    if (!afterMap.getSource('terrain-dem')) {
      afterMap.addSource('terrain-dem', {
        type: 'raster-dem',
        tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
        encoding: 'terrarium',
        tileSize: 256,
        maxzoom: 15
      });
    }
    afterMap.setTerrain({ source: 'terrain-dem', exaggeration: 2.2 });
    if (beforeMap && !beforeMap.getSource('terrain-dem')) {
      beforeMap.addSource('terrain-dem', {
        type: 'raster-dem',
        tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
        encoding: 'terrarium',
        tileSize: 256,
        maxzoom: 15
      });
      beforeMap.setTerrain({ source: 'terrain-dem', exaggeration: 2.2 });
    }
  } else {
    if (afterMap.getTerrain()) afterMap.setTerrain(null);
    if (beforeMap?.getTerrain()) beforeMap.setTerrain(null);
  }
}

function toggleSwipeMode() {
  swipeActive = !swipeActive;
  const btn = document.getElementById('btn-toggle-swipe');
  const compEl = document.getElementById('comparison-container');
  const banner = document.getElementById('swipe-banner');
  const mainEl = document.getElementById('map');

  if (swipeActive) {
    btn.classList.add('active');
    compEl.classList.remove('hidden');
    banner.classList.remove('hidden');
    mainEl.classList.add('hidden');

    const view = { center: map.getCenter(), zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing() };

    if (!beforeMap) {
      beforeMap = new maplibregl.Map({ container: 'before-map', style: buildInitialStyle(), ...view });
      afterMap = new maplibregl.Map({ container: 'after-map', style: buildInitialStyle(), ...view });
      afterMap.on('load', () => syncSwipeRightMap());
      requestAnimationFrame(() => {
        beforeMap.resize();
        afterMap.resize();
        compareInstance = new maplibregl.Compare(beforeMap, afterMap, '#comparison-container', {});
      });
    } else {
      beforeMap.jumpTo(view);
      afterMap.jumpTo(view);
      requestAnimationFrame(() => {
        beforeMap.resize();
        afterMap.resize();
        syncSwipeRightMap();
      });
    }
  } else {
    btn.classList.remove('active');
    compEl.classList.add('hidden');
    banner.classList.add('hidden');
    mainEl.classList.remove('hidden');
    requestAnimationFrame(() => {
      map.resize();
      if (afterMap) {
        map.jumpTo({ center: afterMap.getCenter(), zoom: afterMap.getZoom(), pitch: afterMap.getPitch(), bearing: afterMap.getBearing() });
      }
      map.triggerRepaint();
    });
  }
}

// --------------------------------------------------------------------------
// 11. NAVEGAÇÃO DE ABAS E EVENTOS DA INTERFACE
// --------------------------------------------------------------------------
function ativarAba(tabId) {
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tabId));
  document.querySelectorAll('.tab-content').forEach(c => c.classList.toggle('active', c.id === tabId));
  setTimeout(() => {
    Object.values(charts).forEach(ch => {
      ch?.resize?.();
      ch?.update?.();
    });
  }, 60);
}

function bindUIEvents() {
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => ativarAba(btn.dataset.tab));
  });

  document.getElementById('btn-toggle-sidebar').addEventListener('click', () => {
    const sb = document.getElementById('sidebar');
    sb.classList.toggle('collapsed');
    document.body.classList.toggle('sidebar-collapsed', sb.classList.contains('collapsed'));
    setTimeout(() => map?.resize(), 300);
  });

  document.getElementById('select-municipio').addEventListener('change', e => focarMunicipio(e.target.value));
  document.getElementById('btn-clear-mun').addEventListener('click', limparFocoMunicipio);
  document.getElementById('btn-fit-bounds').addEventListener('click', () => {
    limparFocoMunicipio();
    fitBaciaBounds(1100);
  });

  document.getElementById('btn-toggle-3d').addEventListener('click', () => setTerrain3D(!terrain3DActive, true));
  document.getElementById('btn-toggle-swipe').addEventListener('click', toggleSwipeMode);
  document.getElementById('btn-close-swipe').addEventListener('click', toggleSwipeMode);
  document.getElementById('swipe-preset').addEventListener('change', () => syncSwipeRightMap());

  const toggleRaioX = () => {
    if (measureMode) limparMedicoes();
    raioXMode = !raioXMode;
    document.getElementById('btn-raiox-mode').classList.toggle('active', raioXMode);
    document.getElementById('btn-raiox-panel').classList.toggle('active', raioXMode);
    document.getElementById('btn-raiox-panel').textContent = raioXMode
      ? 'Raio-X ATIVO (Clique no mapa)'
      : 'Ativar Raio-X';
  };
  document.getElementById('btn-raiox-mode').addEventListener('click', () => {
    toggleRaioX();
    if (raioXMode) ativarAba('tab-tools');
  });
  document.getElementById('btn-raiox-panel').addEventListener('click', toggleRaioX);
  document.getElementById('btn-raiox-preload').addEventListener('click', async e => {
    e.currentTarget.textContent = 'Carregando...';
    await preloadRaioXDatasets();
    e.currentTarget.textContent = 'Bases Prontas!';
  });

  document.getElementById('btn-measure-distance').addEventListener('click', () => {
    if (raioXMode) toggleRaioX();
    limparMedicoes();
    measureMode = 'distance';
    document.getElementById('btn-measure-distance').classList.add('active');
    document.getElementById('measure-toast').classList.remove('hidden');
    document.getElementById('measure-result').textContent = 'Clique no mapa para medir distância...';
  });

  document.getElementById('btn-measure-area').addEventListener('click', () => {
    if (raioXMode) toggleRaioX();
    limparMedicoes();
    measureMode = 'area';
    document.getElementById('btn-measure-area').classList.add('active');
    document.getElementById('measure-toast').classList.remove('hidden');
    document.getElementById('measure-result').textContent = 'Clique no mapa para delimitar área...';
  });

  document.getElementById('btn-clear-measure').addEventListener('click', limparMedicoes);

  // Basemap Switcher (sem reload!)
  document.querySelectorAll('.basemap-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const styleKey = btn.dataset.style;
      if (styleKey === currentBasemap || !map) return;
      currentBasemap = styleKey;
      document.querySelectorAll('.basemap-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      ['sat', 'dark', 'light', 'osm'].forEach(k => {
        map.setLayoutProperty(`basemap-${k}`, 'visibility', k === styleKey ? 'visible' : 'none');
      });
    });
  });

  // Captura PNG
  document.getElementById('btn-screenshot').addEventListener('click', () => {
    const url = map.getCanvas().toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `WebGIS_${CONFIG.projeto.codigo}_${new Date().toISOString().slice(0, 10)}.png`;
    a.click();
  });

  // Modal Sobre
  const modal = document.getElementById('about-modal');
  document.getElementById('btn-about').addEventListener('click', () => modal.classList.remove('hidden'));
  document.getElementById('btn-close-modal').addEventListener('click', () => modal.classList.add('hidden'));
  modal.addEventListener('click', e => { if (e.target === modal) modal.classList.add('hidden'); });
}

window.addEventListener('DOMContentLoaded', () => {
  bindUIEvents();
  initApp();
});
