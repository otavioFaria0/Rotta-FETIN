const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const caminhoConfig = path.join(__dirname, '..', 'js', 'config.js');
const contexto = vm.createContext({ window: {} });
vm.runInContext(fs.readFileSync(caminhoConfig, 'utf8'), contexto, { filename: 'js/config.js' });

assert.ok(contexto.window.Config, 'config.js deve publicar a configuração em window.Config');
assert.equal(contexto.window.Config.ORS_PROXY_URL, '/api/ors');
assert.equal(contexto.window.Config.ORS_API_KEY, '', 'a chave privada do ORS não pode ficar no navegador');
assert.equal(contexto.window.Config.ORS_PERFIL, 'driving-hgv');

console.log('OK: ORS usa o proxy e não publica a chave privada no navegador.');
