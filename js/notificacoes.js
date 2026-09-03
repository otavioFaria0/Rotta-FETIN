// Notificações de bloqueios próximos e pedidos de remoção no sino do cabeçalho.
(function () {
  const RAIO_BLOQUEIO_PROXIMO_METROS = 50000;
  const CHAVE_PROXIMAS = 'truckway_notificacoes_bloqueios_proximos';
  const CHAVE_DESCARTADAS = 'truckway_notificacoes_descartadas';
  let canalPedidos = null, canalBloqueios = null, carregando = false, contextoAtual = null, posicaoAtual = null;
  let notificacoesProximas = carregarProximas();

  function carregarProximas() { try { return JSON.parse(localStorage.getItem(CHAVE_PROXIMAS) || '[]'); } catch (_) { return []; } }
  function salvarProximas() { try { localStorage.setItem(CHAVE_PROXIMAS, JSON.stringify(notificacoesProximas.slice(-30))); } catch (_) {} }
  function carregarDescartadas() { try { return JSON.parse(localStorage.getItem(CHAVE_DESCARTADAS) || '[]'); } catch (_) { return []; } }
  function chaveNotificacao(tipo, id) { return `${contextoAtual?.usuario?.id || 'anon'}:${tipo}:${id}`; }
  function notificacaoDescartada(tipo, id) { return carregarDescartadas().includes(chaveNotificacao(tipo, id)); }
  function descartarNotificacao(tipo, id) {
    const chave = chaveNotificacao(tipo, id);
    const descartadas = carregarDescartadas();
    if (!descartadas.includes(chave)) {
      descartadas.push(chave);
      try { localStorage.setItem(CHAVE_DESCARTADAS, JSON.stringify(descartadas.slice(-100))); } catch (_) {}
    }
    void carregar();
  }
  function formatarData(valor) { const data = new Date(valor); return Number.isNaN(data.getTime()) ? 'Data não informada' : new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(data); }
  function elementos() { return { lista: document.getElementById('listaNotificacoes'), contador: document.getElementById('contadorNotificacoes'), rodape: document.getElementById('rodapeNotificacoes'), botao: document.getElementById('botaoNotificacoes') }; }
  function definirContador(total) {
    const { contador, botao } = elementos();
    if (contador) contador.textContent = total ? `${total} nova${total === 1 ? '' : 's'}` : 'Nenhuma nova';
    botao?.classList.toggle('botao-icone--tem-alerta', total > 0);
    botao?.setAttribute('aria-label', total ? `Notificações: ${total} nova${total === 1 ? '' : 's'}` : 'Notificações');
  }
  function botaoVerBloqueio(id) {
    const botao = document.createElement('button'); botao.type = 'button'; botao.className = 'notificacao-item__ver'; botao.textContent = 'Ver no mapa';
    botao.addEventListener('click', async () => {
      botao.disabled = true;
      const exibido = await window.TruckwayMostrarBloqueioNoMapa?.(id);
      botao.disabled = false;
      if (!exibido) window.alert('Esse bloqueio não está mais disponível no mapa.');
    });
    return botao;
  }
  function botaoFechar(tipo, id) {
    const botao = document.createElement('button');
    botao.type = 'button'; botao.className = 'notificacao-item__fechar';
    botao.setAttribute('aria-label', 'Fechar esta notificação'); botao.title = 'Fechar'; botao.textContent = '×';
    botao.addEventListener('click', () => descartarNotificacao(tipo, id));
    return botao;
  }
  function criarNotificacaoProxima(aviso) {
    const artigo = document.createElement('article'); artigo.className = 'notificacao-item notificacao-item--nova';
    const icone = document.createElement('span'); icone.className = 'notificacao-item__icone'; icone.textContent = '⚠️';
    const corpo = document.createElement('div'); corpo.className = 'notificacao-item__corpo';
    const titulo = document.createElement('strong'); titulo.textContent = 'Bloqueio próximo da sua localização';
    const resumo = document.createElement('p'); resumo.textContent = `${aviso.causa} a ${aviso.distanciaKm.toFixed(1)} km de você.`;
    const data = document.createElement('time'); data.dateTime = aviso.criadoEm; data.textContent = formatarData(aviso.criadoEm);
    const acoes = document.createElement('div'); acoes.className = 'notificacao-item__acoes'; acoes.appendChild(botaoVerBloqueio(aviso.bloqueioId));
    corpo.append(titulo, resumo, data, acoes); artigo.append(icone, corpo, botaoFechar('bloqueio', aviso.bloqueioId)); return artigo;
  }
  function criarPedido(pedido) {
    const artigo = document.createElement('article'); artigo.className = 'notificacao-item notificacao-item--nova';
    const icone = document.createElement('span'); icone.className = 'notificacao-item__icone'; icone.textContent = '🛣️';
    const corpo = document.createElement('div'); corpo.className = 'notificacao-item__corpo';
    const titulo = document.createElement('strong'); titulo.textContent = `Pedido de @${pedido.solicitante_usuario || 'desconhecido'}`;
    const resumo = document.createElement('p'); const causa = window.TruckwayCausasBloqueio?.[pedido.bloqueio_causa] || 'Outro impedimento'; resumo.textContent = `${causa}, cadastrado por @${pedido.bloqueio_autor_usuario || 'desconhecido'}.`;
    const motivo = document.createElement('blockquote'); motivo.textContent = pedido.motivo;
    const data = document.createElement('time'); data.dateTime = pedido.criado_em || ''; data.textContent = formatarData(pedido.criado_em);
    const feedback = document.createElement('span'); feedback.className = 'notificacao-item__feedback'; feedback.setAttribute('aria-live', 'polite');
    const acoes = document.createElement('div'); acoes.className = 'notificacao-item__acoes';
    const ver = botaoVerBloqueio(pedido.bloqueio_id);
    const aprovar = document.createElement('button'); aprovar.type = 'button'; aprovar.className = 'notificacao-item__aprovar'; aprovar.textContent = 'Aprovar remoção';
    const recusar = document.createElement('button'); recusar.type = 'button'; recusar.className = 'notificacao-item__recusar'; recusar.textContent = 'Manter bloqueio';
    async function decidir(decisao) {
      if (!window.confirm(decisao ? 'Aprovar este pedido e remover o bloqueio do mapa?' : 'Recusar o pedido e manter o bloqueio?')) return;
      aprovar.disabled = true; recusar.disabled = true; feedback.textContent = 'Salvando decisão…';
      try { await window.SolicitacoesRemocaoDB.decidir(pedido.id, decisao, decisao ? 'Remoção aprovada pelo administrador.' : 'Bloqueio mantido pelo administrador.'); await carregar(); }
      catch (erro) { feedback.textContent = erro.message || 'Não foi possível salvar a decisão.'; aprovar.disabled = false; recusar.disabled = false; }
    }
    aprovar.addEventListener('click', () => { void decidir(true); }); recusar.addEventListener('click', () => { void decidir(false); });
    acoes.append(ver, aprovar, recusar); corpo.append(titulo, resumo, motivo, data, feedback, acoes); artigo.append(icone, corpo, botaoFechar('pedido', pedido.id)); return artigo;
  }
  function centroDaGeometria(geometry) {
    const pontos = [];
    (function percorrer(valor) { if (!Array.isArray(valor)) return; if (valor.length >= 2 && Number.isFinite(Number(valor[0])) && Number.isFinite(Number(valor[1]))) { pontos.push([Number(valor[0]), Number(valor[1])]); return; } valor.forEach(percorrer); })(geometry?.coordinates);
    if (!pontos.length) return null;
    return pontos.reduce((soma, ponto) => [soma[0] + ponto[0] / pontos.length, soma[1] + ponto[1] / pontos.length], [0, 0]);
  }
  function distanciaMetros(origem, destino) {
    const rad = (graus) => graus * Math.PI / 180, dLat = rad(destino.lat - origem.lat), dLon = rad(destino.lon - origem.lon);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(origem.lat)) * Math.cos(rad(destino.lat)) * Math.sin(dLon / 2) ** 2;
    return 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }
  function processarBloqueioProximo(evento) {
    if (evento?.eventType !== 'INSERT' || !contextoAtual?.autenticado || !posicaoAtual) return;
    const bloqueio = evento.new, centro = centroDaGeometria(bloqueio?.geometry);
    if (!bloqueio?.id || !centro || bloqueio.criado_por === contextoAtual.usuario.id) return;
    const distancia = distanciaMetros(posicaoAtual, { lon: centro[0], lat: centro[1] });
    if (distancia > RAIO_BLOQUEIO_PROXIMO_METROS || notificacoesProximas.some((item) => item.bloqueioId === bloqueio.id && item.usuarioId === contextoAtual.usuario.id)) return;
    const aviso = { bloqueioId: bloqueio.id, usuarioId: contextoAtual.usuario.id, causa: window.TruckwayCausasBloqueio?.[bloqueio.causa] || 'Novo bloqueio', distanciaKm: distancia / 1000, criadoEm: bloqueio.criado_em || new Date().toISOString() };
    notificacoesProximas.push(aviso); salvarProximas(); void carregar();
    if (document.visibilityState === 'hidden' && window.Notification?.permission === 'granted') new Notification('Truckway: bloqueio próximo', { body: `${aviso.causa} a ${aviso.distanciaKm.toFixed(1)} km de você.` });
  }
  function iniciarLocalizacao() {
    if (!navigator.geolocation || posicaoAtual) return;
    navigator.geolocation.watchPosition(({ coords }) => { posicaoAtual = { lat: coords.latitude, lon: coords.longitude }; }, () => {}, { enableHighAccuracy: true, maximumAge: 30000, timeout: 10000 });
  }
  async function carregar() {
    if (carregando) return;
    const { lista, rodape } = elementos(); if (!lista || !window.SolicitacoesRemocaoDB) return;
    carregando = true;
    try {
      contextoAtual = await window.SolicitacoesRemocaoDB.obterContextoUsuario();
      if (!contextoAtual.autenticado) { lista.replaceChildren(Object.assign(document.createElement('p'), { className: 'notificacoes-vazio', textContent: 'Entre na sua conta para visualizar notificações.' })); definirContador(0); if (rodape) rodape.textContent = 'Os alertas de bloqueios próximos exigem login e localização.'; return; }
      iniciarLocalizacao(); if (!canalBloqueios) canalBloqueios = window.BloqueiosDB?.assinarAoVivo(processarBloqueioProximo, 'notificacoes-bloqueios-proximos');
      const pedidos = contextoAtual.admin ? await window.SolicitacoesRemocaoDB.listarPendentes() : [];
      if (contextoAtual.admin && !canalPedidos) canalPedidos = window.SolicitacoesRemocaoDB.assinarAoVivo(() => { void carregar(); });
      const proximas = notificacoesProximas.filter((item) => item.usuarioId === contextoAtual.usuario.id && !notificacaoDescartada('bloqueio', item.bloqueioId)).reverse();
      const pedidosVisiveis = pedidos.filter((pedido) => !notificacaoDescartada('pedido', pedido.id));
      const itens = [...proximas.map(criarNotificacaoProxima), ...pedidosVisiveis.map(criarPedido)]; lista.replaceChildren(...itens);
      if (!itens.length) lista.replaceChildren(Object.assign(document.createElement('p'), { className: 'notificacoes-vazio', textContent: 'Nenhuma notificação pendente para sua conta.' }));
      definirContador(itens.length); if (rodape) rodape.textContent = contextoAtual.admin ? 'Pedidos de remoção e bloqueios próximos aparecem aqui.' : 'Você será avisado sobre novos bloqueios em um raio de 50 km.';
    } catch (erro) { lista.replaceChildren(Object.assign(document.createElement('p'), { className: 'notificacoes-vazio', textContent: erro.message || 'Não foi possível carregar as notificações.' })); definirContador(0); }
    finally { carregando = false; }
  }
  window.TruckwayNotificacoes = { carregar };
  document.addEventListener('DOMContentLoaded', () => { void carregar(); });
  window.addEventListener('truckway:solicitacao-remocao', () => { void carregar(); });
})();
