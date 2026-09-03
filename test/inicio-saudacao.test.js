const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const saudacao = { textContent: "" };
const periodo = { textContent: "" };

global.document = {
  getElementById(id) {
    if (id === "inicio-saudacao") return saudacao;
    if (id === "inicio-periodo") return periodo;
    return null;
  },
  querySelector() { return null; },
};

global.window = {
  TruckwayAuth: {
    obterUsuarioAtual() { return null; },
    async carregarUsuarioAtual() { return { nome: "  Ana Maria da Silva  " }; },
  },
};

vm.runInThisContext(fs.readFileSync("js/paginas/inicio.js", "utf8"), {
  filename: "js/paginas/inicio.js",
});

(async () => {
  iniciarInicio();
  await new Promise((resolve) => setImmediate(resolve));
  assert.match(saudacao.textContent, /^(Bom dia|Boa tarde|Boa noite), Ana$/);

  window.TruckwayAuth = {
    obterUsuarioAtual() { return null; },
    async carregarUsuarioAtual() { return null; },
  };
  iniciarInicio();
  await new Promise((resolve) => setImmediate(resolve));
  assert.match(saudacao.textContent, /^(Bom dia|Boa tarde|Boa noite), Motorista$/);

  assert.equal(_obterPrimeiroNomeDoPerfil("João Pedro Souza"), "João");
  assert.equal(_obterPrimeiroNomeDoPerfil("   "), "Motorista");
  console.log("OK: a saudação usa o primeiro nome salvo no perfil.");
})().catch((erro) => {
  console.error(erro);
  process.exitCode = 1;
});
