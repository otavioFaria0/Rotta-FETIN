const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

let respostaDelete = { data: [{ id: 'bloqueio-1' }], error: null };
const cliente = {
  auth: {},
  from() {
    return {
      delete() {
        return {
          eq() {
            return { select: async () => respostaDelete };
          },
        };
      },
    };
  },
};

global.window = {
  Config: { SUPABASE_URL: 'https://supabase.teste', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_teste' },
  supabase: { createClient: () => cliente },
};

vm.runInThisContext(fs.readFileSync('js/supabase.js', 'utf8'), { filename: 'js/supabase.js' });

(async () => {
  assert.equal(await window.BloqueiosDB.remover('bloqueio-1'), true);

  // O PostgREST pode concluir um DELETE sem erro e sem apagar linhas quando
  // uma política RLS não permite atingir o registro.
  respostaDelete = { data: [], error: null };
  await assert.rejects(
    window.BloqueiosDB.remover('bloqueio-1'),
    /não foi removido/i
  );
  console.log('OK: remoção só é confirmada quando o banco devolve a linha apagada.');
})().catch((erro) => { console.error(erro); process.exitCode = 1; });
