/* Teste das funções reais de persistência e normalização dos bloqueios. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const store = new Map();
global.localStorage = { getItem: (key) => store.get(key) || null, setItem: (key, value) => store.set(key, String(value)) };
global.CustomEvent = class CustomEvent { constructor(type, init = {}) { this.type = type; this.detail = init.detail; } };
global.window = { addEventListener() {}, dispatchEvent() {}, Roteador: { registrarHook() {} } };
const banco = [];
let proximoId = 1;
let falharRemocao = false;
window.BloqueiosDB = {
  async listar() { return banco.map((item) => structuredClone(item)); },
  async adicionar(feature) {
    const salvo = { ...structuredClone(feature), id: `bloqueio-${proximoId++}` };
    banco.push(salvo);
    return structuredClone(salvo);
  },
  async remover(id) {
    if (falharRemocao) throw new Error('falha simulada');
    const indice = banco.findIndex((item) => String(item.id) === String(id));
    if (indice < 0) throw new Error('bloqueio inexistente');
    banco.splice(indice, 1);
    return true;
  },
  assinarAoVivo() { return {}; },
};
global.document = {
  getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
  createElement: () => ({ className: '', textContent: '', style: {}, remove() {} }),
  body: { appendChild() {} },
  head: { appendChild() {} },
};

let source = fs.readFileSync('js/mapas.js', 'utf8');
source = source.replace(/\}\)\(\);\s*$/, `
  window.__mapaTest = {
    normalizar: _normalizarBloqueio,
    detectarTema: _detectarModoNoturno,
    alternarTema: _alternarModoNoturno,
    modoNoturno: () => _modoNoturno,
    desenharRotaExterna: _desenharRotaExterna,
    configurarRota(mapa, camada) { _mapa = mapa; _camadaRotaExterna = camada; },
  };
})();`);
vm.runInThisContext(source, { filename: 'js/mapas.js' });

assert.equal(window.__mapaTest.normalizar({ type: 'LineString', coordinates: [[-45, -22]] }), null);
const linha = window.__mapaTest.normalizar({ type: 'LineString', coordinates: [['-45', '-22'], [-45.001, -22.001]] });
assert.equal(linha.geometry.coordinates.length, 2);

const poligono = window.__mapaTest.normalizar({ type: 'Polygon', coordinates: [[[-45, -22], [-45.001, -22], [-45.001, -22.001]]] });
assert.equal(poligono.geometry.coordinates[0].length, 4);
assert.deepEqual(poligono.geometry.coordinates[0][0], poligono.geometry.coordinates[0][3]);

(async () => {
  await window.TruckwayBloqueiosProntos;

  assert.equal(await window.TruckwayAdicionarBloqueio(linha), true);
  assert.equal(window.TruckwayBloqueiosGeoJSON.features.length, 1);
  assert.equal(window.TruckwayObterBloqueios().length, 1);

  // O mesmo desenho não deve virar dois bloqueios nem dois pedidos de desvio.
  assert.equal(await window.TruckwayAdicionarBloqueio(linha), false);
  assert.equal(window.TruckwayObterBloqueios().length, 1);

  const outraLinha = window.__mapaTest.normalizar({
    type: 'LineString', coordinates: [[-45.01, -22.01], [-45.011, -22.011]],
  });
  assert.equal(await window.TruckwayAdicionarBloqueio(outraLinha), true);
  const [primeiro, segundo] = window.TruckwayObterBloqueios();

  // Remove pelo ID capturado, mesmo que a posição visual da lista mude.
  assert.equal(await window.TruckwayRemoverBloqueio(primeiro.id), true);
  assert.deepEqual(window.TruckwayObterBloqueios().map((item) => item.id), [segundo.id]);

  // Uma falha remota não pode apagar o item apenas na interface.
  falharRemocao = true;
  assert.equal(await window.TruckwayRemoverBloqueio(segundo.id), false);
  assert.deepEqual(window.TruckwayObterBloqueios().map((item) => item.id), [segundo.id]);
  falharRemocao = false;
  console.log('OK: inclusão, deduplicação, remoção por ID e rollback usam o banco central.');

  const rotaAntiga = { type: 'FeatureCollection', features: [{
    type: 'Feature', geometry: { type: 'LineString', coordinates: [[0, 0], [10, 0]] },
  }] };
  const rotaFinal = { type: 'FeatureCollection', features: [{
    type: 'Feature', geometry: { type: 'LineString', coordinates: [[0, 0], [5, -2], [10, 0]] },
  }] };
  const desenhadas = [];
  let ajustesViewport = 0;
  global.L = {
    geoJSON(geojson) {
      return {
        addTo() { desenhadas.push(geojson); return this; },
        getBounds() { return { isValid: () => true }; },
      };
    },
  };
  const estadoRota = { rotaGeoJSON: rotaFinal, rotaOriginalGeoJSON: rotaAntiga, avisoBloqueio: true };
  window.__mapaTest.configurarRota({ fitBounds() { ajustesViewport++; } }, { clearLayers() {} });
  window.__mapaTest.desenharRotaExterna({ detail: { estado: estadoRota, preservarViewport: true } });
  assert.deepEqual(desenhadas, [rotaFinal]);
  assert.equal(ajustesViewport, 0);
  window.__mapaTest.desenharRotaExterna({ detail: { estado: estadoRota, preservarViewport: false } });
  assert.deepEqual(desenhadas, [rotaFinal, rotaFinal]);
  assert.equal(ajustesViewport, 1);
  window.__mapaTest.configurarRota(null, null);
  delete global.L;
  console.log('OK: mapa exibe uma rota e mantém o viewport no recálculo por bloqueio.');

  localStorage.setItem('truckway_tema_mapa', 'noite');
  window.__mapaTest.detectarTema();
  assert.equal(window.__mapaTest.modoNoturno(), true);
  window.__mapaTest.alternarTema();
  assert.equal(localStorage.getItem('truckway_tema_mapa'), 'dia');
  console.log('OK: preferência de tema do mapa é recuperada e persistida.');
})().catch((erro) => { console.error(erro); process.exitCode = 1; });
