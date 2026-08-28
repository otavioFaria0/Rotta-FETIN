/* Teste sem dependências: executa as funções reais de geometria de rota. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const listeners = new Map();
global.CustomEvent = class CustomEvent { constructor(type, init = {}) { this.type = type; this.detail = init.detail; } };
const storage = new Map();
global.localStorage = { getItem: (key) => storage.get(key) || null, setItem: (key, value) => storage.set(key, String(value)) };
global.window = {
  Config: {
    ORS_API_KEY: '',
    ORS_PROXY_URL: '/api/ors',
    ORS_BASE_URL: 'https://api.openrouteservice.org',
    ORS_PERFIL: 'driving-hgv',
  },
  addEventListener(type, fn) { listeners.set(type, [...(listeners.get(type) || []), fn]); },
  dispatchEvent(event) { (listeners.get(event.type) || []).forEach((fn) => fn(event)); },
  Roteador: { registrarHook() {} },
  BloqueiosDB: {
    async listar() { return []; },
    async adicionar(feature) { return { ...feature, id: 'bloqueio-teste' }; },
    async remover() {},
    assinarAoVivo() { return {}; },
  },
};
global.document = { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] };

let source = fs.readFileSync('js/paginas/rota.js', 'utf8');
source = source.replace(/\}\)\(\);\s*$/, `
  window.__rotaTest = {
    bloqueioCruzaRota: _bloqueioCruzaRota,
    encontrarBloqueios: _encontrarBloqueiosNaRota,
    obterBloqueios: _obterBloqueiosAtuais,
    paraPoligono: _bloqueioParaPoligono,
    paraAvoidPolygons: _bloqueiosParaAvoidPolygons,
    osrm: _chamarOSRM,
    reroute: _tentarRerouteHeuristico,
    selecionarMelhorRotaSegura: _selecionarMelhorRotaSegura,
    estimarDuracao: _estimarDuracaoRealista,
    definirVeiculo(tipo) { _veiculoAtivo = tipo; },
    calcular: _onCalcular,
    definirPontos(origem, destino) { _origemCoords = origem; _destinoCoords = destino; },
    desenharRota: _desenharRota,
    configurarMapa(mapa, camadaRota) { _mapa = mapa; _camadaRota = camadaRota; },
  };
})();`);
vm.runInThisContext(source, { filename: 'js/paginas/rota.js' });

const rota = { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: {
  type: 'LineString', coordinates: [[-43.20, -22.90], [-43.19, -22.90]]
}}] };
const linhaCruzada = { type: 'Feature', geometry: {
  type: 'LineString', coordinates: [[-43.195, -22.905], [-43.195, -22.895]]
}};
const areaEnglobandoRota = { type: 'Feature', geometry: {
  type: 'Polygon', coordinates: [[[-43.198, -22.903], [-43.192, -22.903], [-43.192, -22.897], [-43.198, -22.897], [-43.198, -22.903]]]
}};
const areaFora = { type: 'Feature', geometry: {
  type: 'Polygon', coordinates: [[[-43.188, -22.903], [-43.182, -22.903], [-43.182, -22.897], [-43.188, -22.897], [-43.188, -22.903]]]
}};

assert.equal(window.__rotaTest.bloqueioCruzaRota(rota.features[0].geometry.coordinates, linhaCruzada), true);
assert.equal(window.__rotaTest.bloqueioCruzaRota(rota.features[0].geometry.coordinates, areaEnglobandoRota), true);
assert.equal(window.__rotaTest.bloqueioCruzaRota(rota.features[0].geometry.coordinates, areaFora), false);
assert.equal(window.__rotaTest.encontrarBloqueios(rota, [linhaCruzada, areaFora]).length, 1);

const metrosParaGrausLatitude = (metros) => metros / 111320;
const ruaParalela50m = { type: 'Feature', geometry: {
  type: 'LineString', coordinates: [
    [-43.20, -22.90 + metrosParaGrausLatitude(50)],
    [-43.19, -22.90 + metrosParaGrausLatitude(50)],
  ],
} };
const ruaParalela8m = { type: 'Feature', geometry: {
  type: 'LineString', coordinates: [
    [-43.20, -22.90 + metrosParaGrausLatitude(8)],
    [-43.19, -22.90 + metrosParaGrausLatitude(8)],
  ],
} };
assert.equal(window.__rotaTest.bloqueioCruzaRota(rota.features[0].geometry.coordinates, ruaParalela50m), false);
assert.equal(window.__rotaTest.bloqueioCruzaRota(rota.features[0].geometry.coordinates, ruaParalela8m), true);
console.log('OK: raio de bloqueio ignora rua paralela a 50 m e cobre imprecisão de 8 m.');

// Regressão do caso mostrado em Cachoeira de Minas: o bloqueio está na Rua
// Vereador Francisco Celet e a via paralela acima deve continuar utilizável.
const bloqueioFranciscoCelet = { type: 'Feature', geometry: {
  type: 'LineString', coordinates: [
    [-45.7817566, -22.3559799],
    [-45.7822826, -22.3560695],
  ],
} };
const trechoParaleloCoronelPortugal = [
  [-45.7818432, -22.3555052],
  [-45.7822549, -22.3555940],
];
assert.equal(
  window.__rotaTest.bloqueioCruzaRota(trechoParaleloCoronelPortugal, bloqueioFranciscoCelet),
  false
);
console.log('OK: a rua paralela do caso de Cachoeira de Minas não é tratada como bloqueada.');

window.TruckwayBloqueiosGeoJSON = { type: 'FeatureCollection', features: [linhaCruzada] };
assert.equal(window.__rotaTest.obterBloqueios().length, 1);

const areaDeSeguranca = window.__rotaTest.paraPoligono(linhaCruzada, 100);
assert.equal(areaDeSeguranca.geometry.type, 'Polygon');
assert.ok(areaDeSeguranca.geometry.coordinates[0].length >= 5);
const avoidPolygons = window.__rotaTest.paraAvoidPolygons([linhaCruzada], 100);
assert.equal(avoidPolygons.type, 'MultiPolygon');
assert.ok(avoidPolygons.coordinates[0][0].length >= 5);
console.log('OK: detecção de linhas, áreas e buffer de segurança.');

// A duração exibida deve considerar o veículo, mesmo quando a API fornece a
// mesma duração-base para perfis HGV.
window.__rotaTest.definirVeiculo('toco');
const duracaoToco = window.__rotaTest.estimarDuracao(110000, 7200);
window.__rotaTest.definirVeiculo('rodotrem');
const duracaoRodotrem = window.__rotaTest.estimarDuracao(110000, 7200);
assert.ok(duracaoRodotrem > duracaoToco);
console.log('OK: estimativa de duração varia conforme a composição do veículo.');

function criarRotaTeste(coordinates, distance, duration = distance) {
  return { type: 'FeatureCollection', features: [{
    type: 'Feature',
    geometry: { type: 'LineString', coordinates },
    properties: { summary: { distance, duration }, segments: [] },
  }] };
}

function criarRespostaOSRM(coordinates, distance, duration = distance) {
  return {
    geometry: { type: 'LineString', coordinates },
    distance,
    duration,
    legs: [{ steps: [] }],
  };
}

async function testarRegressoesDeterministicas() {
  const bloqueioCentral = { type: 'Feature', geometry: {
    type: 'LineString', coordinates: [[0.005, -0.001], [0.005, 0.001]],
  } };
  const rotaCurtaBloqueada = criarRotaTeste([[0, 0], [0.01, 0]], 100, 80);
  const rotaSeguraLonga = criarRotaTeste([[0, 0], [0.004, 0.003], [0.008, 0.003], [0.01, 0]], 300, 240);
  const rotaSeguraCurta = criarRotaTeste([[0, 0], [0.004, -0.002], [0.008, -0.002], [0.01, 0]], 200, 180);

  const melhor = window.__rotaTest.selecionarMelhorRotaSegura(
    [rotaSeguraLonga, rotaCurtaBloqueada, rotaSeguraCurta],
    [bloqueioCentral]
  );
  assert.equal(melhor.features[0].properties.summary.distance, 200);
  assert.deepEqual(melhor.features[0].geometry.coordinates, rotaSeguraCurta.features[0].geometry.coordinates);
  console.log('OK: seletor descarta a rota curta bloqueada e escolhe a menor alternativa segura.');

  const fetchOriginal = global.fetch;
  const urls = [];
  try {
    global.fetch = async (url) => {
      urls.push(String(url));
      return {
        ok: true,
        async json() {
          return { routes: [criarRespostaOSRM([[0, 0], [0.01, 0]], 100, 80)] };
        },
      };
    };
    const alternativas = await window.__rotaTest.osrm(
      [{ lon: 0, lat: 0 }, { lon: 0.01, lat: 0 }],
      { alternativas: true, retornarAlternativas: true }
    );
    assert.equal(alternativas.length, 1);
    const urlOSRM = new URL(urls[0]);
    assert.equal(urlOSRM.searchParams.get('continue_straight'), 'false');
    assert.equal(urlOSRM.searchParams.get('alternatives'), '3');
    console.log('OK: OSRM solicita alternativas sem forçar continuação em linha reta.');

    urls.length = 0;
    const bloqueioForaDaBase = { type: 'Feature', geometry: {
      type: 'LineString', coordinates: [[0.007, 0.0015], [0.007, 0.0025]],
    } };
    const desvioAindaInseguro = criarRespostaOSRM(
      [[0, 0], [0.004, 0.002], [0.008, 0.002], [0.01, 0]],
      140,
      120
    );
    const desvioSeguro = criarRespostaOSRM(
      [[0, 0], [0.004, -0.002], [0.008, -0.002], [0.01, 0]],
      160,
      140
    );
    const respostas = [
      criarRespostaOSRM([[0, 0], [0.01, 0]], 100, 80),
      desvioAindaInseguro,
      desvioSeguro,
    ];
    global.fetch = async (url) => {
      urls.push(String(url));
      const resposta = respostas[Math.min(urls.length - 1, respostas.length - 1)];
      return { ok: true, async json() { return { routes: [resposta] }; } };
    };

    const fallback = await window.__rotaTest.reroute(
      [{ lon: 0, lat: 0 }, { lon: 0.01, lat: 0 }],
      rotaCurtaBloqueada,
      [bloqueioCentral, bloqueioForaDaBase],
      [bloqueioCentral, bloqueioForaDaBase]
    );
    assert.ok(fallback, 'deve encontrar a alternativa segura disponível');
    assert.deepEqual(fallback.features[0].geometry.coordinates, desvioSeguro.geometry.coordinates);
    assert.equal(urls.length, 3, 'a alternativa que cruza outro bloqueio deve ser rejeitada');
    const quantidadesDePontos = urls.slice(1).map((url) =>
      new URL(url).pathname.split('/').at(-1).split(';').length
    );
    assert.deepEqual(quantidadesDePontos, [4, 4], 'somente o bloqueio ativo deve gerar waypoints artificiais');
    assert.equal(
      window.__rotaTest.encontrarBloqueios(fallback, [bloqueioCentral, bloqueioForaDaBase]).length,
      0
    );
    console.log('OK: fallback cria desvio só para bloqueio ativo e valida a rota contra todos.');

    const rotaSeguraORS = criarRotaTeste(desvioSeguro.geometry.coordinates, 160, 140);
    const corposORS = [];
    window.TruckwayBloqueiosGeoJSON = {
      type: 'FeatureCollection',
      features: [bloqueioCentral, bloqueioForaDaBase],
    };
    global.fetch = async (url, opcoes = {}) => {
      assert.equal(String(url), '/api/ors');
      const body = JSON.parse(opcoes.body || '{}');
      corposORS.push(body);
      return {
        ok: true,
        async json() { return body.options?.avoid_polygons ? rotaSeguraORS : rotaCurtaBloqueada; },
      };
    };

    window.__rotaTest.definirPontos({ lon: 0, lat: 0 }, { lon: 0.01, lat: 0 });
    await window.__rotaTest.calcular();
    assert.equal(corposORS.length, 2);
    assert.equal(corposORS[0].preference, 'recommended');
    assert.equal(corposORS[1].preference, 'shortest');
    assert.equal(corposORS[1].options.avoid_polygons.coordinates.length, 2);
    assert.equal(
      window.__rotaTest.encontrarBloqueios(
        window.TruckwayEstado.rotaGeoJSON,
        [bloqueioCentral, bloqueioForaDaBase]
      ).length,
      0
    );
    console.log('OK: ORS recebe todos os bloqueios e publica somente uma rota final segura.');
  } finally {
    global.fetch = fetchOriginal;
  }

  const lOriginal = global.L;
  const rotasVisiveis = [];
  let ajustesViewport = 0;
  try {
    global.L = {
      geoJSON(geojson) {
        return {
          addTo() { rotasVisiveis.push(geojson); return this; },
          getBounds() { return { isValid: () => true }; },
        };
      },
    };
    window.__rotaTest.definirPontos(null, null);
    window.__rotaTest.configurarMapa({ fitBounds() { ajustesViewport++; } }, { clearLayers() {} });
    window.TruckwayEstado = {
      rotaGeoJSON: rotaSeguraCurta,
      rotaOriginalGeoJSON: rotaCurtaBloqueada,
      avisoBloqueio: true,
    };
    window.__rotaTest.desenharRota({ ajustarViewport: false });
    assert.deepEqual(rotasVisiveis, [rotaSeguraCurta]);
    assert.equal(ajustesViewport, 0);
    window.__rotaTest.desenharRota();
    assert.deepEqual(rotasVisiveis, [rotaSeguraCurta, rotaSeguraCurta]);
    assert.equal(ajustesViewport, 1);
    console.log('OK: renderiza apenas a rota final e preserva o viewport no recálculo automático.');
  } finally {
    window.__rotaTest.configurarMapa(null, null);
    if (lOriginal === undefined) delete global.L;
    else global.L = lOriginal;
  }
}

async function executar() {
  await testarRegressoesDeterministicas();

  if (process.env.ROTA_INTEGRATION === '1') {
    const pontos = [{ lon: -43.1820, lat: -22.9707 }, { lon: -43.1729, lat: -22.9068 }];
    const base = await window.__rotaTest.osrm(pontos);
    const coords = base.features[0].geometry.coordinates;
    const meio = Math.floor(coords.length / 2);
    const [lonA, latA] = coords[meio - 1];
    const [lonB, latB] = coords[meio];
    const dx = lonB - lonA, dy = latB - latA, tamanho = Math.hypot(dx, dy) || 1;
    const nx = -dy / tamanho, ny = dx / tamanho;
    const bloqueio = { type: 'Feature', geometry: { type: 'LineString', coordinates: [
      [lonB - nx * 0.002, latB - ny * 0.002], [lonB + nx * 0.002, latB + ny * 0.002]
    ] } };
    assert.equal(window.__rotaTest.encontrarBloqueios(base, [bloqueio]).length, 1);
    const alternativa = await window.__rotaTest.reroute(pontos, base, [bloqueio]);
    // A resposta deve ser um desvio validado, ou ser recusada; nunca uma rota insegura.
    if (alternativa) assert.equal(window.__rotaTest.encontrarBloqueios(alternativa, [bloqueio]).length, 0);
    console.log(`OK: integração OSRM — ${alternativa ? 'desvio seguro obtido' : 'desvio inseguro recusado'}.`);

    // Confirma o comportamento em tempo real: a rota antiga some e a nova
    // rota, depois do evento, volta validada contra o bloqueio recém-criado.
    window.TruckwayBloqueiosGeoJSON = { type: 'FeatureCollection', features: [] };
    window.__rotaTest.definirPontos(pontos[0], pontos[1]);
    await window.__rotaTest.calcular();
    window.TruckwayBloqueiosGeoJSON = { type: 'FeatureCollection', features: [bloqueio] };
    window.dispatchEvent(new CustomEvent('truckway:bloqueios:changed', { detail: { geojson: window.TruckwayBloqueiosGeoJSON } }));
    await new Promise((resolve) => setTimeout(resolve, 7000));
    assert.ok(window.TruckwayEstado?.rotaGeoJSON, 'o evento deve recalcular a rota');
    assert.equal(window.__rotaTest.encontrarBloqueios(window.TruckwayEstado.rotaGeoJSON, [bloqueio]).length, 0);
    assert.ok(window.TruckwayEstado.rotaOriginalGeoJSON, 'a rota antiga bloqueada deve ficar disponível como referência');
    assert.equal(window.__rotaTest.encontrarBloqueios(window.TruckwayEstado.rotaOriginalGeoJSON, [bloqueio]).length, 1);
    console.log('OK: recálculo automático após adicionar bloqueio.');
  }
}

executar().catch((erro) => { console.error(erro); process.exitCode = 1; });
