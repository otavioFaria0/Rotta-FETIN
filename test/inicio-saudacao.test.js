const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const saudacao = { textContent: "" };
const periodo = { textContent: "" };
const eventosDocumento = new Map();
const eventosJanela = new Map();

global.Dados = {
  pontosDeApoio: [],
  balancas: [],
  calcularDistanciaKm() { return 0; },
  formatarDistanciaKm() { return "0 km"; },
};
global.navigator = {};

global.document = {
  visibilityState: "visible",
  getElementById(id) {
    if (id === "inicio-saudacao") return saudacao;
    if (id === "inicio-periodo") return periodo;
    return null;
  },
  querySelector() { return null; },
  querySelectorAll() { return []; },
  addEventListener(tipo, callback) { eventosDocumento.set(tipo, callback); },
  removeEventListener(tipo) { eventosDocumento.delete(tipo); },
};

global.window = {
  RottaAuth: {
    obterUsuarioAtual() { return null; },
    async carregarUsuarioAtual() { return { nome: "  Ana Maria da Silva  " }; },
  },
  addEventListener(tipo, callback) { eventosJanela.set(tipo, callback); },
  removeEventListener(tipo) { eventosJanela.delete(tipo); },
  setTimeout() { return 1; },
  clearTimeout() {},
  setInterval() { return 2; },
  clearInterval() {},
};

vm.runInThisContext(fs.readFileSync("js/paginas/inicio.js", "utf8"), {
  filename: "js/paginas/inicio.js",
});

(async () => {
  iniciarInicio();
  await new Promise((resolve) => setImmediate(resolve));
  assert.match(saudacao.textContent, /^(Bom dia|Boa tarde|Boa noite), Ana$/);
  assert.match(periodo.textContent, /\d{2}:\d{2}/);

  window.RottaAuth = {
    obterUsuarioAtual() { return null; },
    async carregarUsuarioAtual() { return { nome: "Carlos Souza" }; },
  };
  eventosDocumento.get("visibilitychange")();
  await new Promise((resolve) => setImmediate(resolve));
  assert.match(saudacao.textContent, /^(Bom dia|Boa tarde|Boa noite), Carlos$/);

  window.RottaAuth = {
    obterUsuarioAtual() { return null; },
    async carregarUsuarioAtual() { return null; },
  };
  iniciarInicio();
  await new Promise((resolve) => setImmediate(resolve));
  assert.match(saudacao.textContent, /^(Bom dia|Boa tarde|Boa noite), Motorista$/);
  window.RottaInicio.parar();

  assert.equal(_obterPrimeiroNomeDoPerfil("João Pedro Souza"), "João");
  assert.equal(_obterPrimeiroNomeDoPerfil("   "), "Motorista");
  console.log("OK: a saudação usa o primeiro nome salvo no perfil.");
})().catch((erro) => {
  console.error(erro);
  process.exitCode = 1;
});
