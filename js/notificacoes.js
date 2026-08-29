// Pedidos de remoção de bloqueios exibidos no sino do cabeçalho.
(function () {
  let canal = null;
  let carregando = false;

  function formatarData(valor) {
    const data = new Date(valor);
    if (Number.isNaN(data.getTime())) return 'Data não informada';
    return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(data);
  }

  function elementos() {
    return {
      menu: document.getElementById('menuNotificacoes'),
      lista: document.getElementById('listaNotificacoes'),
      contador: document.getElementById('contadorNotificacoes'),
      rodape: document.getElementById('rodapeNotificacoes'),
      botao: document.getElementById('botaoNotificacoes'),
    };
  }

  function definirContador(total) {
    const { contador, botao } = elementos();
    if (contador) contador.textContent = total ? `${total} pendente${total === 1 ? '' : 's'}` : 'Nenhuma nova';
    botao?.classList.toggle('botao-icone--tem-alerta', total > 0);
    botao?.setAttribute('aria-label', total ? `Notificações: ${total} pedido${total === 1 ? '' : 's'} pendente${total === 1 ? '' : 's'}` : 'Notificações');
  }

  function mostrarMensagem(texto) {
    const { lista } = elementos();
    if (!lista) return;
    lista.replaceChildren();
    const mensagem = document.createElement('p'); mensagem.className = 'notificacoes-vazio'; mensagem.textContent = texto;
    lista.appendChild(mensagem); definirContador(0);
  }

  function criarPedido(pedido) {
    const artigo = document.createElement('article'); artigo.className = 'notificacao-item notificacao-item--nova';
    const icone = document.createElement('span'); icone.className = 'notificacao-item__icone'; icone.setAttribute('aria-hidden', 'true'); icone.textContent = '🛣️';
    const corpo = document.createElement('div'); corpo.className = 'notificacao-item__corpo';
    const titulo = document.createElement('strong'); titulo.textContent = `Pedido de @${pedido.solicitante_usuario || 'desconhecido'}`;
    const resumo = document.createElement('p');
    const causa = window.TruckwayCausasBloqueio?.[pedido.bloqueio_causa] || 'Outro impedimento';
    resumo.textContent = `${causa}, cadastrado por @${pedido.bloqueio_autor_usuario || 'desconhecido'}.`;
    const motivo = document.createElement('blockquote'); motivo.textContent = pedido.motivo;
    const data = document.createElement('time'); data.dateTime = pedido.criado_em || ''; data.textContent = formatarData(pedido.criado_em);
    const feedback = document.createElement('span'); feedback.className = 'notificacao-item__feedback'; feedback.setAttribute('aria-live', 'polite');
    const acoes = document.createElement('div'); acoes.className = 'notificacao-item__acoes';
    const aprovar = document.createElement('button'); aprovar.type = 'button'; aprovar.className = 'notificacao-item__aprovar'; aprovar.textContent = 'Aprovar remoção';
    const recusar = document.createElement('button'); recusar.type = 'button'; recusar.className = 'notificacao-item__recusar'; recusar.textContent = 'Manter bloqueio';

    async function decidir(decisao) {
      const pergunta = decisao
        ? 'Aprovar este pedido e remover o bloqueio do mapa?'
        : 'Recusar o pedido e manter o bloqueio?';
      if (!window.confirm(pergunta)) return;
      aprovar.disabled = true; recusar.disabled = true; feedback.textContent = 'Salvando decisão…';
      try {
        await window.SolicitacoesRemocaoDB.decidir(pedido.id, decisao, decisao ? 'Remoção aprovada pelo administrador.' : 'Bloqueio mantido pelo administrador.');
        await carregar();
      } catch (erro) {
        feedback.textContent = erro.message || 'Não foi possível salvar a decisão.';
        aprovar.disabled = false; recusar.disabled = false;
      }
    }

    aprovar.addEventListener('click', () => { void decidir(true); });
    recusar.addEventListener('click', () => { void decidir(false); });
    acoes.append(aprovar, recusar); corpo.append(titulo, resumo, motivo, data, feedback, acoes); artigo.append(icone, corpo);
    return artigo;
  }

  async function carregar() {
    if (carregando) return;
    const { lista, rodape } = elementos();
    if (!lista || !window.SolicitacoesRemocaoDB) return;
    carregando = true;
    try {
      const contexto = await window.SolicitacoesRemocaoDB.obterContextoUsuario();
      if (!contexto.autenticado) {
        mostrarMensagem('Entre na sua conta para visualizar notificações.');
        if (rodape) rodape.textContent = 'Os pedidos de remoção são encaminhados aos administradores.';
        return;
      }
      if (!contexto.admin) {
        mostrarMensagem('Nenhuma notificação pendente para sua conta.');
        if (rodape) rodape.textContent = 'Pedidos de remoção enviados são analisados pela administração.';
        return;
      }

      const pedidos = await window.SolicitacoesRemocaoDB.listarPendentes();
      lista.replaceChildren(...pedidos.map(criarPedido));
      if (!pedidos.length) mostrarMensagem('Nenhum pedido de remoção pendente.');
      else definirContador(pedidos.length);
      if (rodape) rodape.textContent = 'A aprovação remove o bloqueio imediatamente para todos os usuários.';

      if (!canal) canal = window.SolicitacoesRemocaoDB.assinarAoVivo(() => { void carregar(); });
    } catch (erro) {
      mostrarMensagem(erro.message || 'Não foi possível carregar as notificações.');
    } finally {
      carregando = false;
    }
  }

  window.TruckwayNotificacoes = { carregar };
  document.addEventListener('DOMContentLoaded', () => { void carregar(); });
  window.addEventListener('truckway:solicitacao-remocao', () => { void carregar(); });
})();
