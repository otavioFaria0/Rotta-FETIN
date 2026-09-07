
function _obterPrimeiroNomeDoPerfil(nome) {
  return String(nome || "").trim().split(/\s+/).filter(Boolean)[0] || "Motorista";
}

function iniciarInicio() {
  if (typeof Dados === "undefined") return;
  window.RottaInicio?.parar?.();

  const POSICAO_PADRAO = { lat: -22.2568, lon: -45.7036 };
  const CHAVE_CONFIRMACOES_BALANCA = "rotta_confirmacoes_balanca";
  const rotulosTipo = { posto: "Posto", restaurante: "Restaurante", pousada: "Hospedagem" };
  let posicao = window.RottaPosicaoAtual || POSICAO_PADRAO;
  const confirmacoesBalanca = new Map();
  let atualizarCarrosseis = () => {};

  function escaparHtml(valor) {
    return String(valor ?? "").replace(/[&<>'"]/g, (caractere) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#039;", '"': "&quot;"
    }[caractere]));
  }

  function ordenarPorDistancia(itens) {
    return itens.map((item) => ({
      ...item,
      distanciaKm: Dados.calcularDistanciaKm(posicao, item.coords),
    })).sort((a, b) => (a.distanciaKm ?? Infinity) - (b.distanciaKm ?? Infinity));
  }

  function abrirMapa(ponto) {
    try { sessionStorage.setItem("rotta_mapa_ponto", JSON.stringify(ponto)); } catch (_) { /* storage indisponível */ }
    window.Roteador?.ir("mapa");
  }

  function abrirAvaliacao(ponto) {
    try { sessionStorage.setItem("rotta_avaliar_ponto", ponto.id); } catch (_) { /* storage indisponível */ }
    window.Roteador?.ir("avaliacoes");
  }

  function inicializarCarrosseis() {
    const atualizadores = [];
    document.querySelectorAll(".inicio__carrossel").forEach((carrossel) => {
      const lista = carrossel.querySelector(".inicio__postos");
      const anterior = carrossel.querySelector("[data-carrossel-direcao='-1']");
      const proxima = carrossel.querySelector("[data-carrossel-direcao='1']");
      if (!lista || !anterior || !proxima) return;

      const atualizar = () => {
        const maximo = Math.max(0, lista.scrollWidth - lista.clientWidth);
        anterior.hidden = maximo < 2 || lista.scrollLeft <= 2;
        proxima.hidden = maximo < 2 || lista.scrollLeft >= maximo - 2;
      };
      const rolar = (direcao) => lista.scrollBy({
        left: direcao * Math.max(260, lista.clientWidth * .82),
        behavior: "smooth",
      });
      anterior.addEventListener("click", () => rolar(-1));
      proxima.addEventListener("click", () => rolar(1));
      lista.addEventListener("scroll", atualizar, { passive: true });
      atualizadores.push(atualizar);
    });
    atualizarCarrosseis = () => requestAnimationFrame(() => atualizadores.forEach((atualizar) => atualizar()));
  }

  function carregarConfirmacoesLocais() {
    try {
      const salvas = JSON.parse(localStorage.getItem(CHAVE_CONFIRMACOES_BALANCA) || "{}");
      const limite = Date.now() - 7 * 24 * 60 * 60 * 1000;
      Object.entries(salvas).forEach(([id, confirmacao]) => {
        const dataConfirmacao = new Date(confirmacao?.confirmadoEm || 0).getTime();
        if (typeof confirmacao?.operando === "boolean" && dataConfirmacao >= limite) confirmacoesBalanca.set(id, confirmacao);
      });
    } catch (_) { /* armazenamento local indisponível */ }
  }

  function salvarConfirmacoesLocais() {
    try { localStorage.setItem(CHAVE_CONFIRMACOES_BALANCA, JSON.stringify(Object.fromEntries(confirmacoesBalanca))); } catch (_) { /* ignore */ }
  }

  async function carregarConfirmacoesRemotas() {
    if (!window.ConfirmacoesBalancaDB) return;
    try {
      const registros = await window.ConfirmacoesBalancaDB.listarRecentes();
      const maisRecentes = new Map();
      registros.forEach((registro) => {
        if (!maisRecentes.has(registro.balancaId)) maisRecentes.set(registro.balancaId, registro);
      });
      maisRecentes.forEach((registro, id) => confirmacoesBalanca.set(id, registro));
      salvarConfirmacoesLocais();
      renderizarListas();
    } catch (_) { /* mantém o catálogo e o cache local disponíveis */ }
  }

  function estadoBalanca(balanca) {
    const confirmacao = confirmacoesBalanca.get(balanca.id);
    return typeof confirmacao?.operando === "boolean" ? confirmacao.operando : balanca.operando;
  }

  function abrirConfirmacaoBalanca(balanca) {
    document.querySelector(".balanca-confirmacao")?.remove();
    const sobreposicao = document.createElement("div");
    sobreposicao.className = "balanca-confirmacao";
    sobreposicao.innerHTML = `
      <section class="balanca-confirmacao__painel" role="dialog" aria-modal="true" aria-labelledby="confirmacao-balanca-titulo">
        <div class="balanca-confirmacao__cabecalho">
          <div><h2 id="confirmacao-balanca-titulo">Confirmar operação</h2><p><strong>${escaparHtml(balanca.nome)}</strong><br>${escaparHtml(balanca.rodovia)}</p></div>
          <button class="balanca-confirmacao__fechar" type="button" aria-label="Fechar">×</button>
        </div>
        <p>Escolha o que você encontrou agora. Sua confirmação ajuda outros motoristas e pode ser atualizada depois.</p>
        <div class="balanca-confirmacao__opcoes">
          <button type="button" data-confirmacao-operando="true">Está operando</button>
          <button type="button" data-confirmacao-operando="false">Não está operando</button>
        </div>
        <p class="balanca-confirmacao__feedback" aria-live="polite"></p>
      </section>`;
    document.body.appendChild(sobreposicao);

    const fechar = () => sobreposicao.remove();
    sobreposicao.querySelector(".balanca-confirmacao__fechar")?.addEventListener("click", fechar);
    sobreposicao.addEventListener("click", (evento) => { if (evento.target === sobreposicao) fechar(); });
    sobreposicao.addEventListener("keydown", (evento) => { if (evento.key === "Escape") fechar(); });
    sobreposicao.querySelector(".balanca-confirmacao__fechar")?.focus();

    sobreposicao.querySelectorAll("[data-confirmacao-operando]").forEach((botao) => botao.addEventListener("click", async () => {
      const feedback = sobreposicao.querySelector(".balanca-confirmacao__feedback");
      const operando = botao.dataset.confirmacaoOperando === "true";
      sobreposicao.querySelectorAll("button").forEach((item) => { item.disabled = true; });
      if (feedback) feedback.textContent = "Registrando confirmação…";
      try {
        const registro = window.ConfirmacoesBalancaDB
          ? await window.ConfirmacoesBalancaDB.salvar(balanca.id, operando)
          : { balancaId: balanca.id, operando, confirmadoEm: new Date().toISOString(), local: true };
        confirmacoesBalanca.set(balanca.id, registro);
        salvarConfirmacoesLocais();
        renderizarListas();
        fechar();
        window.RottaShowToast?.(window.ConfirmacoesBalancaDB ? "Status compartilhado com a comunidade." : "Status confirmado neste aparelho.");
      } catch (erro) {
        sobreposicao.querySelectorAll("button").forEach((item) => { item.disabled = false; });
        if (feedback) {
          if (erro?.code === "AUTH_REQUIRED") feedback.innerHTML = 'Para compartilhar a confirmação, <a href="paginas/login.html">entre na sua conta</a>.';
          else feedback.textContent = erro?.message || "Não foi possível registrar a confirmação.";
        }
      }
    }));
  }

  function cardPonto(ponto) {
    const estrelas = "★".repeat(Math.round(ponto.avaliacao)) + "☆".repeat(5 - Math.round(ponto.avaliacao));
    const quantidade = ponto.totalAvaliacoes ? ` · ${ponto.totalAvaliacoes}` : "";
    return `
      <article class="posto-card" data-inicio-ponto="${escaparHtml(ponto.id)}">
        <div class="posto-card__topo">
          <div class="posto-card__titulo"><span class="posto-card__tipo posto-card__tipo--${escaparHtml(ponto.tipo)}">${rotulosTipo[ponto.tipo] || "Apoio"}</span><strong class="posto-card__nome">${escaparHtml(ponto.nome)}</strong></div>
          <span class="posto-card__distancia">${Dados.formatarDistanciaKm(ponto.distanciaKm)}</span>
        </div>
        <p class="posto-card__desc">${escaparHtml(ponto.descricao)}</p>
        <div class="posto-card__rodape">
          <span class="posto-card__estrelas" aria-label="Avaliação ${ponto.avaliacao} de 5">${estrelas} <b>${ponto.avaliacao}${quantidade}</b></span>
          <span class="posto-card__rodovia">${escaparHtml(ponto.rodovia)}</span>
        </div>
        <div class="posto-card__acoes"><button type="button" data-card-acao="mapa">Ver no mapa</button><button type="button" data-card-acao="avaliar">Avaliar</button></div>
      </article>`;
  }

  function preencherLista(id, itens, limite) {
    const container = document.getElementById(id);
    if (!container) return;
    const exibidos = ordenarPorDistancia(itens).slice(0, limite);
    container.innerHTML = exibidos.map(cardPonto).join("");
    container.querySelectorAll("[data-inicio-ponto]").forEach((card) => {
      const ponto = Dados.pontosDeApoio.find((item) => item.id === card.dataset.inicioPonto);
      card.querySelector("[data-card-acao='mapa']")?.addEventListener("click", () => abrirMapa(ponto));
      card.querySelector("[data-card-acao='avaliar']")?.addEventListener("click", () => abrirAvaliacao(ponto));
    });
    atualizarCarrosseis();
  }

  function renderizarListas() {
    preencherLista("inicio-proximos", Dados.pontosDeApoio, 5);
    preencherLista("inicio-restaurantes", Dados.pontosDeApoio.filter((ponto) => ponto.tipo === "restaurante" && ponto.avaliacao >= 4.3), 4);
    preencherLista("inicio-pousadas", Dados.pontosDeApoio.filter((ponto) => ponto.tipo === "pousada"), 5);

    const containerBalancas = document.getElementById("inicio-balancas");
    if (containerBalancas) {
      containerBalancas.innerHTML = ordenarPorDistancia(Dados.balancas).slice(0, 6).map((balanca) => {
        const estado = estadoBalanca(balanca);
        const confirmacao = confirmacoesBalanca.get(balanca.id);
        const status = estado === true ? "Em operação" : estado === false ? "Não operando" : "A confirmar";
        const classe = estado === true ? "ativa" : estado === false ? "inativa" : "variavel";
        const tituloStatus = confirmacao ? "Status informado recentemente pela comunidade" : "Status do catálogo";
        return `
          <article class="balanca-item" data-balanca-id="${escaparHtml(balanca.id)}">
            <span class="balanca-item__icone" aria-hidden="true">⚖</span>
            <span class="balanca-item__info"><strong>${escaparHtml(balanca.nome)}</strong><small>${escaparHtml(balanca.rodovia)} · ${Dados.formatarDistanciaKm(balanca.distanciaKm)} · ${escaparHtml(balanca.descricao)}</small></span>
            <span class="balanca-item__status balanca-item__status--${classe}" title="${tituloStatus}">${status}</span>
            <span class="balanca-item__acoes"><button type="button" data-balanca-mapa>Mapa</button><button type="button" class="balanca-item__confirmar" data-balanca-confirmar>${estado === null ? "Confirmar status" : "Atualizar"}</button></span>
          </article>`;
      }).join("");
      containerBalancas.querySelectorAll("[data-balanca-id]").forEach((item) => {
        const balanca = Dados.balancas.find((registro) => registro.id === item.dataset.balancaId);
        item.querySelector("[data-balanca-mapa]")?.addEventListener("click", () => abrirMapa(balanca));
        item.querySelector("[data-balanca-confirmar]")?.addEventListener("click", () => abrirConfirmacaoBalanca(balanca));
      });
    }
  }

  const el = document.getElementById("inicio-saudacao");
  let contexto = document.getElementById("inicio-periodo");
  if (!contexto) {
    const subtitulo = document.querySelector(".inicio__subtitulo");
    if (subtitulo) {
      contexto = document.createElement("p");
      contexto.id = "inicio-periodo";
      contexto.className = "inicio__hero-status";
      subtitulo.insertAdjacentElement("afterend", contexto);
    }
  }
  let nomeSaudacao = _obterPrimeiroNomeDoPerfil(window.RottaAuth?.obterUsuarioAtual?.()?.nome);
  let temporizadorHorario = null;
  let intervaloHorario = null;
  let ativo = true;

  function inicioAindaAberto() {
    return ativo && document.getElementById("inicio-saudacao") === el;
  }

  function atualizarDataEHora() {
    if (!inicioAindaAberto()) return;
    const agora = new Date();
    const horaAtual = agora.getHours();
    const periodoAtual = horaAtual < 12 ? "Bom dia" : horaAtual < 18 ? "Boa tarde" : "Boa noite";
    el.textContent = `${periodoAtual}, ${nomeSaudacao}`;

    if (contexto) {
      const data = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long" }).format(agora);
      const horario = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" }).format(agora);
      const mensagem = horaAtual < 18 ? "Planeje a próxima parada com tranquilidade." : "Priorize uma parada segura para descansar.";
      contexto.textContent = `${data} · ${horario} — ${mensagem}`;
    }
  }

  async function atualizarPerfil({ forcarCarregamento = false } = {}) {
    try {
      const auth = window.RottaAuth;
      let usuario = forcarCarregamento ? null : auth?.obterUsuarioAtual?.() || null;
      if (!usuario && typeof auth?.carregarUsuarioAtual === "function") usuario = await auth.carregarUsuarioAtual();
      if (!inicioAindaAberto()) return;
      nomeSaudacao = _obterPrimeiroNomeDoPerfil(usuario?.nome);
      atualizarDataEHora();
    } catch (erro) {
      console.warn("Não foi possível atualizar a saudação:", erro);
    }
  }

  function atualizarAoRetornar() {
    if (document.visibilityState && document.visibilityState !== "visible") return;
    atualizarDataEHora();
    void atualizarPerfil({ forcarCarregamento: true });
  }

  function pararAtualizacao() {
    ativo = false;
    if (temporizadorHorario !== null) window.clearTimeout(temporizadorHorario);
    if (intervaloHorario !== null) window.clearInterval(intervaloHorario);
    document.removeEventListener("visibilitychange", atualizarAoRetornar);
    window.removeEventListener("focus", atualizarAoRetornar);
  }

  function agendarAtualizacaoHorario() {
    const atrasoAteProximoMinuto = 60000 - (Date.now() % 60000) + 25;
    temporizadorHorario = window.setTimeout(() => {
      atualizarDataEHora();
      intervaloHorario = window.setInterval(atualizarDataEHora, 60000);
    }, atrasoAteProximoMinuto);
  }

  window.RottaInicio = { parar: pararAtualizacao };
  atualizarDataEHora();
  void atualizarPerfil({ forcarCarregamento: true });
  document.addEventListener("visibilitychange", atualizarAoRetornar);
  window.addEventListener("focus", atualizarAoRetornar);
  agendarAtualizacaoHorario();

  document.querySelectorAll("[data-inicio-abrir]").forEach((botao) => botao.addEventListener("click", () => window.Roteador?.ir(botao.dataset.inicioAbrir)));
  document.querySelectorAll("[data-inicio-tipo]").forEach((botao) => botao.addEventListener("click", () => {
    try { sessionStorage.setItem("rotta_apoio_tipo", botao.dataset.inicioTipo); } catch (_) { /* storage indisponível */ }
    window.Roteador?.ir("apoio");
  }));

  inicializarCarrosseis();
  carregarConfirmacoesLocais();
  renderizarListas();
  void carregarConfirmacoesRemotas();
  const statusLocalizacao = document.getElementById("inicio-localizacao-status");
  if (!navigator.geolocation) {
    if (statusLocalizacao) statusLocalizacao.textContent = "Distâncias a partir de Santa Rita do Sapucaí";
    return;
  }
  navigator.geolocation.getCurrentPosition(({ coords }) => {
    posicao = { lat: coords.latitude, lon: coords.longitude };
    if (statusLocalizacao) statusLocalizacao.textContent = "Ordenado pela sua localização atual";
    renderizarListas();
  }, () => {
    if (statusLocalizacao) statusLocalizacao.textContent = "Distâncias a partir de Santa Rita do Sapucaí";
  }, { enableHighAccuracy: false, timeout: 5000, maximumAge: 60000 });
}
