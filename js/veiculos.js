// Catálogo e preferência de veículo compartilhados entre Mapa e Rota.
(function () {
  const CHAVE_LOCAL = 'truckway_veiculo_ativo';
  const CATALOGO = Object.freeze({
    caminhao_3_4: Object.freeze({ rotulo: 'Caminhão leve (3/4)', resumo: '2 eixos · PBT ref. 8 t', ordem: 1, eixos: 2, peso: 8, altura: 3.6, largura: 2.3, comprimento: 8.0 }),
    toco_2e: Object.freeze({ rotulo: 'Toco', resumo: '2 eixos · PBT 16 t', ordem: 2, eixos: 2, peso: 16, altura: 4.4, largura: 2.6, comprimento: 14.0 }),
    trucado_3e: Object.freeze({ rotulo: 'Trucado', resumo: '3 eixos · PBT 23 t', ordem: 3, eixos: 3, peso: 23, altura: 4.4, largura: 2.6, comprimento: 14.0 }),
    carreta_4e: Object.freeze({ rotulo: 'Carreta 4 eixos', resumo: '2S2 · PBTC ref. 36 t', ordem: 4, eixos: 4, peso: 36, altura: 4.4, largura: 2.6, comprimento: 18.6 }),
    carreta_5e: Object.freeze({ rotulo: 'Carreta 5 eixos', resumo: '2S3 · PBTC 41,5 t', ordem: 5, eixos: 5, peso: 41.5, altura: 4.4, largura: 2.6, comprimento: 18.6 }),
    carreta_6e: Object.freeze({ rotulo: 'Carreta 6 eixos', resumo: '3S3 · PBTC 48,5 t', ordem: 6, eixos: 6, peso: 48.5, altura: 4.4, largura: 2.6, comprimento: 18.6 }),
    bitrem_7e: Object.freeze({ rotulo: 'Bitrem 7 eixos', resumo: 'PBTC 57 t · até 19,8 m', ordem: 7, eixos: 7, peso: 57, altura: 4.4, largura: 2.6, comprimento: 19.8 }),
    rodotrem_9e: Object.freeze({ rotulo: 'Rodotrem 9 eixos', resumo: 'PBTC ref. 74 t · usa AET', ordem: 8, eixos: 9, peso: 74, altura: 4.4, largura: 2.6, comprimento: 30.0 }),
  });

  // Mantém sessões, perfis e bloqueios gravados antes da classificação brasileira.
  const ALIASES_ANTIGOS = Object.freeze({
    mini: 'caminhao_3_4', vuc: 'caminhao_3_4', toco: 'toco_2e', truck: 'trucado_3e',
    carreta: 'carreta_5e', bitrem: 'bitrem_7e', rodotrem: 'rodotrem_9e',
  });

  function normalizar(categoria, padrao = 'toco_2e') {
    const valor = String(categoria || '').trim().toLowerCase();
    const convertido = ALIASES_ANTIGOS[valor] || valor;
    return CATALOGO[convertido] ? convertido : padrao;
  }

  function lerLocal() {
    try { return normalizar(localStorage.getItem(CHAVE_LOCAL)); } catch (_) { return 'toco_2e'; }
  }

  let categoriaAtual = lerLocal();
  let carregamentoConta = null;

  function obter() { return categoriaAtual; }
  function dados(categoria = categoriaAtual) { return CATALOGO[normalizar(categoria)]; }
  function rotulo(categoria) {
    if (categoria === 'nao_informado' || !categoria) return 'Não informado';
    return CATALOGO[normalizar(categoria, '')]?.rotulo || 'Não informado';
  }

  async function salvarNaConta(categoria) {
    if (!window.TruckwaySupabase) return;
    const { data, error: erroAuth } = await window.TruckwaySupabase.auth.getUser();
    if (erroAuth || !data.user) return;
    const { error } = await window.TruckwaySupabase
      .from('perfis')
      .update({ veiculo_categoria: categoria })
      .eq('id', data.user.id);
    if (error) console.warn('[Truckway/Veículo] Não foi possível salvar a preferência na conta:', error.message);
  }

  function definir(categoria, { persistirConta = true, notificar = true } = {}) {
    const normalizada = normalizar(categoria);
    const mudou = normalizada !== categoriaAtual;
    categoriaAtual = normalizada;
    try { localStorage.setItem(CHAVE_LOCAL, categoriaAtual); } catch (_) { /* armazenamento indisponível */ }
    if (persistirConta) void salvarNaConta(categoriaAtual);
    if (mudou && notificar) {
      window.dispatchEvent(new CustomEvent('truckway:veiculo:changed', { detail: { categoria: categoriaAtual, dados: dados() } }));
    }
    return categoriaAtual;
  }

  async function carregarDaConta() {
    if (carregamentoConta) return carregamentoConta;
    carregamentoConta = (async () => {
      const usuario = await window.TruckwayAuth?.carregarUsuarioAtual?.();
      if (usuario?.veiculoCategoria) {
        definir(normalizar(usuario.veiculoCategoria), { persistirConta: false });
      }
      return categoriaAtual;
    })().finally(() => { carregamentoConta = null; });
    return carregamentoConta;
  }

  function categoriaDoBloqueio(bloqueio) {
    const categoria = String(bloqueio?.properties?.veiculo_categoria || 'nao_informado').trim().toLowerCase();
    if (categoria === 'nao_informado') return categoria;
    return normalizar(categoria, 'nao_informado');
  }

  function afetaNaturalmente(bloqueio, categoria = categoriaAtual) {
    const categoriaBloqueio = categoriaDoBloqueio(bloqueio);
    if (categoriaBloqueio === 'nao_informado') return true;
    const causa = String(bloqueio?.properties?.causa || 'outro').trim().toLowerCase();
    const metricaPorCausa = {
      rua_estreita: 'largura',
      fiacao_baixa: 'altura',
      curva_fechada: 'comprimento',
      ponte_baixa: 'altura',
      limite_peso: 'peso',
      restricao_caminhoes: 'ordem',
    };
    const metrica = metricaPorCausa[causa];
    // Obra, acidente, alagamento e demais riscos físicos fecham a via para
    // todos. Somente impedimentos dimensionais usam a categoria como limiar.
    if (!metrica) return true;
    const veiculoAtual = dados(categoria);
    const veiculoDoBloqueio = CATALOGO[categoriaBloqueio];
    if (veiculoAtual.ordem < veiculoDoBloqueio.ordem) return false;
    return Number(veiculoAtual[metrica]) >= Number(veiculoDoBloqueio[metrica]);
  }

  function afetaCategoria(bloqueio, categoria = categoriaAtual) {
    if (bloqueio?.properties?.ignorado_pelo_usuario) return false;
    if (bloqueio?.properties?.ativado_pelo_usuario) return true;
    return afetaNaturalmente(bloqueio, categoria);
  }

  window.TruckwayVeiculos = Object.freeze({
    catalogo: CATALOGO,
    normalizar,
    obter,
    dados,
    rotulo,
    definir,
    carregarDaConta,
    categoriaDoBloqueio,
    afetaNaturalmente,
    afetaCategoria,
  });
})();
