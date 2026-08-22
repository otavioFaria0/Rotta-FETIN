/* Teste sem dependências: executa as funções reais de geometria de rota. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const listeners = new Map();
global.CustomEvent = class CustomEvent { constructor(type, init = {}) { this.type = type; this.detail = init.detail; } };
const storage = new Map();
global.localStorage = { getItem: (key) => storage.get(key) || null, setItem: (key, value) => storage.set(key, String(value)) };
global.window = {
  Config: { ORS_API_KEY: '', ORS_BASE_URL: '', ORS_PERFIL: 'driving-hgv' },
  addEventListener(type, fn) { listeners.set(type, [...(listeners.get(type) || []), fn]); },
  dispatchEvent(event) { (listeners.get(event.type) || []).forEach((fn) => fn(event)); },
  Roteador: { registrarHook() {} },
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
    estimarDuracao: _estimarDuracaoRealista,
    definirVeiculo(tipo) { _veiculoAtivo = tipo; },
    calcular: _onCalcular,
    definirPontos(origem, destino) { _origemCoords = origem; _destinoCoords = destino; }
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

delete window.TruckwayBloqueiosGeoJSON;
localStorage.setItem('truckway_bloqueios', JSON.stringify([linhaCruzada]));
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

if (process.env.ROTA_INTEGRATION === '1') {
  (async () => {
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
  })().catch((erro) => { console.error(erro); process.exitCode = 1; });
}
