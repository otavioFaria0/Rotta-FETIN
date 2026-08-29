const assert = require('node:assert/strict');
const fs = require('node:fs');

const schema = fs.readFileSync('supabase/schema.sql', 'utf8');
const supabase = fs.readFileSync('js/supabase.js', 'utf8');
const mapas = fs.readFileSync('js/mapas.js', 'utf8');
const rota = fs.readFileSync('js/paginas/rota.js', 'utf8');
const notificacoes = fs.readFileSync('js/notificacoes.js', 'utf8');
const veiculos = fs.readFileSync('js/veiculos.js', 'utf8');
const index = fs.readFileSync('index.html', 'utf8');
const perfil = fs.readFileSync('paginas/perfil.html', 'utf8');
const perfilJs = fs.readFileSync('js/perfil.js', 'utf8');

const causas = [
  'rua_estreita', 'fiacao_baixa', 'curva_fechada', 'ponte_baixa', 'limite_peso',
  'obra', 'alagamento', 'deslizamento', 'acidente', 'arvore_caida',
  'pavimento_intransitavel', 'restricao_caminhoes', 'outro',
];

causas.forEach((causa) => {
  assert.match(schema, new RegExp(`'${causa}'`), `causa ${causa} ausente do schema`);
  assert.match(supabase, new RegExp(`${causa}:`), `causa ${causa} ausente do cliente`);
});

assert.match(schema, /autor_usuario text not null/);
assert.match(schema, /criado_em timestamptz not null default now\(\)/);
assert.match(schema, /create table if not exists public\.solicitacoes_remocao/);
assert.match(schema, /create or replace function public\.decidir_solicitacao_remocao/);
assert.match(schema, /Autor ou admin exclui bloqueio/);
assert.match(schema, /admintruckway@gmail\.com/);
assert.match(schema, /from auth\.users/);
assert.match(supabase, /rpc\("usuario_eh_admin"/);
assert.match(mapas, /disableClickPropagation\(popup\)/);
assert.match(mapas, /_assinaturaBloqueiosDesenhados === assinaturaAtual/);
assert.match(rota, /_assinaturaBloqueiosRota === assinaturaAtual/);
assert.doesNotMatch(rota, /setInterval\(\(\) => \{ try \{ _desenharBloqueiosRota/);
assert.match(schema, /revoke update on public\.perfis from authenticated/);
assert.match(schema, /grant update \(nome, usuario, telefone, empresa, cnh, caminhao, bio, foto, veiculo_categoria\)/);
assert.match(schema, /create table if not exists public\.bloqueios_ignorados/);
assert.match(schema, /create table if not exists public\.bloqueios_ativados/);
assert.match(schema, /create or replace function public\.definir_preferencia_bloqueio/);
assert.match(schema, /Usuário ignora bloqueio de outra pessoa/);
assert.match(schema, /veiculo_categoria text not null default 'nao_informado'/);
assert.match(supabase, /definirIgnorado/);
assert.match(supabase, /definirAtivado/);
assert.match(mapas, /Ignorar para minhas rotas/);
assert.match(mapas, /Ativar para minhas rotas/);
assert.match(mapas, /ZOOM_MIN_BLOQUEIOS = 12/);
assert.match(mapas, /PANE_BLOQUEIOS/);
assert.match(rota, /ZOOM_MIN_BLOQUEIOS = 12/);
assert.match(rota, /pane: PANE_ROTA/);
assert.match(rota, /_obterBloqueiosParaRota/);
assert.match(veiculos, /afetaCategoria/);
assert.match(veiculos, /carreta_4e/);
assert.match(veiculos, /bitrem_7e/);
assert.match(schema, /when 'carreta' then 'carreta_5e'/);
assert.match(perfil, /id="veiculoCategoria"/);
assert.match(perfil, /Rodotrem — 9 eixos/);
assert.match(perfilJs, /veiculoCategoria: campos\.veiculoCategoria\.value/);

assert.match(mapas, /Solicitar remoção/);
assert.match(mapas, /TruckwayCriarPopupBloqueio/);
assert.match(rota, /TruckwayCriarPopupBloqueio/);
assert.match(notificacoes, /Aprovar remoção/);
assert.match(notificacoes, /RAIO_BLOQUEIO_PROXIMO_METROS = 50000/);
assert.match(notificacoes, /Ver no mapa/);
assert.match(notificacoes, /notificacao-item__fechar/);
assert.match(notificacoes, /CHAVE_DESCARTADAS/);
assert.match(notificacoes, /bloqueio\.criado_por === contextoAtual\.usuario\.id/);
assert.match(notificacoes, /notificacoes-bloqueios-proximos/);
assert.match(mapas, /TruckwayMostrarBloqueioNoMapa/);
assert.match(index, /js\/notificacoes\.js/);
assert.doesNotMatch(index, /Exemplo: um bloqueio/);

console.log('OK: causas, autoria, permissões, pedidos e notificações estão conectados.');
