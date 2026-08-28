/* Teste das funções reais de persistência e normalização dos bloqueios. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const store = new Map();
global.localStorage = { getItem: (key) => store.get(key) || null, setItem: (key, value) => store.set(key, String(value)) };
global.CustomEvent = class CustomEvent { constructor(type, init = {}) { this.type = type; this.detail = init.detail; } };
global.window = { addEventListener() {}, dispatchEvent() {}, Roteador: { registrarHook() {} } };
window.BloqueiosDB = {
  async listar() { return []; },
  async adicionar(feature) { return { ...feature, id: 'bloqueio-teste' }; },
  async remover() {},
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
  window.__mapaTest = { normalizar: _normalizarBloqueio, detectarTema: _detectarModoNoturno, alternarTema: _alternarModoNoturno, modoNoturno: () => _modoNoturno };
})();`);
vm.runInThisContext(source, { filename: 'js/mapas.js' });

assert.equal(window.__mapaTest.normalizar({ type: 'LineString', coordinates: [[-45, -22]] }), null);
const linha = window.__mapaTest.normalizar({ type: 'LineString', coordinates: [['-45', '-22'], [-45.001, -22.001]] });
assert.equal(linha.geometry.coordinates.length, 2);

const poligono = window.__mapaTest.normalizar({ type: 'Polygon', coordinates: [[[-45, -22], [-45.001, -22], [-45.001, -22.001]]] });
assert.equal(poligono.geometry.coordinates[0].length, 4);
assert.deepEqual(poligono.geometry.coordinates[0][0], poligono.geometry.coordinates[0][3]);

Promise.resolve(window.TruckwayAdicionarBloqueio(linha)).then((salvo) => {
assert.equal(salvo, true);
assert.equal(window.TruckwayBloqueiosGeoJSON.features.length, 1);
console.log('OK: bloqueios válidos são normalizados e enviados ao banco; inválidos são recusados.');

localStorage.setItem('truckway_tema_mapa', 'noite');
window.__mapaTest.detectarTema();
assert.equal(window.__mapaTest.modoNoturno(), true);
window.__mapaTest.alternarTema();
assert.equal(localStorage.getItem('truckway_tema_mapa'), 'dia');
console.log('OK: preferência de tema do mapa é recuperada e persistida.');
}).catch((erro) => { console.error(erro); process.exitCode = 1; });
