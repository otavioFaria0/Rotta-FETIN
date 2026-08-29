const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');

function carregarCatalogo() {
  const armazenamento = new Map();
  const eventos = [];
  const window = {
    localStorage: {
      getItem: (chave) => armazenamento.get(chave) || null,
      setItem: (chave, valor) => armazenamento.set(chave, String(valor)),
    },
    dispatchEvent: (evento) => eventos.push(evento),
  };
  const contexto = {
    window,
    localStorage: window.localStorage,
    console,
    CustomEvent: class CustomEvent {
      constructor(type, options) { this.type = type; this.detail = options?.detail; }
    },
  };
  vm.runInNewContext(fs.readFileSync('js/veiculos.js', 'utf8'), contexto);
  return { api: window.TruckwayVeiculos, eventos };
}

test('bloqueio dimensional de bitrem não desvia carreta nem caminhão menor', () => {
  const { api } = carregarCatalogo();
  const bloqueioBitrem = { properties: { veiculo_categoria: 'bitrem_7e', causa: 'curva_fechada' } };
  assert.equal(api.afetaCategoria(bloqueioBitrem, 'caminhao_3_4'), false);
  assert.equal(api.afetaCategoria(bloqueioBitrem, 'carreta_6e'), false);
  assert.equal(api.afetaCategoria(bloqueioBitrem, 'bitrem_7e'), true);
  assert.equal(api.afetaCategoria(bloqueioBitrem, 'rodotrem_9e'), true);
});

test('bloqueios antigos continuam seguros e bloqueios ignorados não desviam', () => {
  const { api } = carregarCatalogo();
  assert.equal(api.afetaCategoria({ properties: {} }, 'caminhao_3_4'), true);
  assert.equal(api.afetaCategoria({ properties: { veiculo_categoria: 'caminhao_3_4', ignorado_pelo_usuario: true } }, 'rodotrem_9e'), false);
});

test('ativação individual força apenas o bloqueio liberado escolhido', () => {
  const { api } = carregarCatalogo();
  const liberado = { properties: { veiculo_categoria: 'bitrem_7e', causa: 'curva_fechada' } };
  assert.equal(api.afetaNaturalmente(liberado, 'carreta_5e'), false);
  assert.equal(api.afetaCategoria(liberado, 'carreta_5e'), false);
  assert.equal(api.afetaCategoria({
    properties: { ...liberado.properties, ativado_pelo_usuario: true },
  }, 'carreta_5e'), true);
  assert.equal(api.afetaCategoria({
    properties: { ...liberado.properties, ativado_pelo_usuario: true, ignorado_pelo_usuario: true },
  }, 'carreta_5e'), false);
});

test('riscos que fecham a via afetam todas as categorias', () => {
  const { api } = carregarCatalogo();
  const acidenteReportadoPorBitrem = { properties: { veiculo_categoria: 'bitrem_7e', causa: 'acidente' } };
  assert.equal(api.afetaCategoria(acidenteReportadoPorBitrem, 'caminhao_3_4'), true);
});

test('restrições usam a dimensão relevante do veículo', () => {
  const { api } = carregarCatalogo();
  const limiteReportadoPorCarreta = { properties: { veiculo_categoria: 'carreta_5e', causa: 'limite_peso' } };
  assert.equal(api.afetaCategoria(limiteReportadoPorCarreta, 'trucado_3e'), false);
  assert.equal(api.afetaCategoria(limiteReportadoPorCarreta, 'carreta_5e'), true);
  assert.equal(api.afetaCategoria(limiteReportadoPorCarreta, 'bitrem_7e'), true);
});

test('seleção do veículo é compartilhada por evento', () => {
  const { api, eventos } = carregarCatalogo();
  api.definir('trucado_3e', { persistirConta: false });
  assert.equal(api.obter(), 'trucado_3e');
  assert.equal(eventos.at(-1).type, 'truckway:veiculo:changed');
  assert.equal(eventos.at(-1).detail.categoria, 'trucado_3e');
});

test('valores antigos são convertidos sem perder perfis ou bloqueios', () => {
  const { api } = carregarCatalogo();
  assert.equal(api.normalizar('truck'), 'trucado_3e');
  assert.equal(api.normalizar('carreta'), 'carreta_5e');
  assert.equal(api.categoriaDoBloqueio({ properties: { veiculo_categoria: 'bitrem' } }), 'bitrem_7e');
});

test('catálogo usa categorias brasileiras organizadas por eixos', () => {
  const { api } = carregarCatalogo();
  assert.deepEqual(Object.keys(api.catalogo), [
    'caminhao_3_4', 'toco_2e', 'trucado_3e', 'carreta_4e',
    'carreta_5e', 'carreta_6e', 'bitrem_7e', 'rodotrem_9e',
  ]);
  assert.equal(api.rotulo('truck'), 'Trucado');
  assert.equal(api.dados('rodotrem_9e').eixos, 9);
});
