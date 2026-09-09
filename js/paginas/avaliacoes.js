(function () {
  const CHAVE_STORAGE = "rotta_avaliacoes";
  const rotulosTipo = { posto: "Posto", restaurante: "Restaurante", pousada: "Pousada", balanca: "Balança" };
  const textosNota = ["", "Muito ruim", "Ruim", "Regular", "Bom", "Excelente"];

  function escaparHtml(valor) {
    return String(valor ?? "").replace(/[&<>'"]/g, (caractere) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#039;", '"': "&quot;"
    }[caractere]));
  }

  function criarId() {
    return window.crypto?.randomUUID?.() || `avaliacao-${Date.now()}-${Math.round(Math.random() * 1000)}`;
  }

  function formatarData(valor) {
    const data = new Date(valor);
    if (Number.isNaN(data.getTime())) return "";
    return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short", year: "numeric" }).format(data);
  }

  function carregarLocais() {
    if (typeof Dados === "undefined") return [];
    const pontos = (Dados.pontosDeApoio || []).map((ponto) => ({ ...ponto }));
    const balancas = (Dados.balancas || []).map((balanca) => ({ ...balanca, tipo: "balanca", avaliacao: 0 }));
    return [...pontos, ...balancas];
  }

  function carregarAvaliacoesLocais() {
    try {
      const dados = JSON.parse(localStorage.getItem(CHAVE_STORAGE) || "[]");
      if (!Array.isArray(dados)) return [];
      return dados.filter((item) => !String(item.id || "").startsWith("exemplo-")).map((item) => ({
        ...item,
        pontoId: item.pontoId || "",
        tipo: String(item.tipo || "outro").toLocaleLowerCase("pt-BR").replace("balança", "balanca").replace("posto", "posto"),
        origem: "local",
        proprio: true,
      }));
    } catch (_) { return []; }
  }

  function salvarAvaliacoesLocais(lista) {
    try {
      localStorage.setItem(CHAVE_STORAGE, JSON.stringify(lista));
      return true;
    } catch (_) { return false; }
  }

  function avaliacoesSimuladas(locais) {
    const porId = new Map(locais.map((local) => [local.id, local]));
    return (Dados.avaliacoesSimuladas || []).map((avaliacao) => {
      const local = porId.get(avaliacao.pontoId) || {};
      return {
        ...avaliacao,
        local: local.nome || "Ponto de apoio",
        tipo: local.tipo || "posto",
        rodovia: local.rodovia || "",
        origem: "simulada",
        proprio: false,
      };
    });
  }

  function abrirNoMapa(local) {
    try { sessionStorage.setItem("rotta_mapa_ponto", JSON.stringify(local)); } catch (_) { /* storage indisponível */ }
    window.Roteador?.ir("mapa");
  }

  async function iniciarAvaliacoes() {
    const form = document.getElementById("avaliacao-form");
    const seletorPonto = document.getElementById("avaliacao-ponto");
    const resumoLocal = document.getElementById("avaliacao-local-resumo");
    const notaInput = document.getElementById("avaliacao-nota");
    const notaTexto = document.getElementById("avaliacao-nota-texto");
    const comentario = document.getElementById("avaliacao-comentario");
    const caracteres = document.getElementById("avaliacao-caracteres");
    const feedback = document.getElementById("avaliacao-feedback");
    const identidade = document.getElementById("avaliacao-identidade");
    const listaEl = document.getElementById("avaliacoes-lista");
    const filtroTipo = document.getElementById("avaliacoes-filtro-tipo");
    const ordem = document.getElementById("avaliacoes-ordem");
    if (!form || !seletorPonto || !listaEl) return;

    const locais = carregarLocais();
    const locaisPorId = new Map(locais.map((local) => [local.id, local]));
    let locaisSalvas = carregarAvaliacoesLocais();
    let remotas = [];
    const simuladas = avaliacoesSimuladas(locais);
    let usuario = null;

    const grupos = [
      ["Postos", "posto"], ["Restaurantes", "restaurante"],
      ["Pousadas e hotéis", "pousada"], ["Balanças", "balanca"],
    ];
    grupos.forEach(([rotulo, tipo]) => {
      const optgroup = document.createElement("optgroup");
      optgroup.label = rotulo;
      locais.filter((local) => local.tipo === tipo).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")).forEach((local) => {
        const opcao = document.createElement("option");
        opcao.value = local.id;
        opcao.textContent = `${local.nome} — ${local.rodovia}`;
        optgroup.appendChild(opcao);
      });
      seletorPonto.appendChild(optgroup);
    });

    function selecionarNota(nota) {
      const valor = Math.max(0, Math.min(5, Number(nota) || 0));
      notaInput.value = String(valor);
      document.querySelectorAll(".avaliacao-nota").forEach((botao) => {
        const ativo = Number(botao.dataset.nota) <= valor;
        botao.classList.toggle("avaliacao-nota--ativa", ativo);
        botao.setAttribute("aria-pressed", String(Number(botao.dataset.nota) === valor));
      });
      notaTexto.textContent = valor ? `${valor} de 5 — ${textosNota[valor]}` : "Toque para dar uma nota";
    }

    function todasAvaliacoes() {
      return [...remotas, ...locaisSalvas, ...simuladas];
    }

    function atualizarResumo() {
      const itens = todasAvaliacoes();
      const media = itens.length ? itens.reduce((soma, item) => soma + Number(item.nota || 0), 0) / itens.length : 0;
      document.getElementById("avaliacoes-total").textContent = itens.length;
      document.getElementById("avaliacoes-media").textContent = media.toFixed(1).replace(".", ",");
    }

    function renderizar() {
      atualizarResumo();
      let itens = todasAvaliacoes().filter((item) => !filtroTipo.value || item.tipo === filtroTipo.value);
      itens = [...itens].sort(ordem.value === "nota"
        ? (a, b) => Number(b.nota) - Number(a.nota)
        : (a, b) => new Date(b.criadoEm) - new Date(a.criadoEm));
      if (!itens.length) {
        listaEl.innerHTML = '<div class="avaliacao-vazio">Nenhuma avaliação encontrada para este filtro.</div>';
        return;
      }
      listaEl.innerHTML = itens.map((item) => {
        const local = locaisPorId.get(item.pontoId);
        const estrelas = "★".repeat(Number(item.nota)) + "☆".repeat(5 - Number(item.nota));
        return `
          <article class="avaliacao-card" data-avaliacao-id="${escaparHtml(item.id)}" data-origem="${escaparHtml(item.origem)}">
            <div class="avaliacao-card__topo"><div class="avaliacao-card__local"><strong>${escaparHtml(item.local)}</strong><span class="avaliacao-card__meta">${rotulosTipo[item.tipo] || "Apoio"}${item.rodovia ? ` · ${escaparHtml(item.rodovia)}` : ""}</span></div><span class="avaliacao-card__nota" aria-label="${item.nota} de 5 estrelas">${estrelas}</span></div>
            <p class="avaliacao-card__comentario">${escaparHtml(item.comentario)}</p>
            <div class="avaliacao-card__rodape"><span class="avaliacao-card__autor"><strong>${escaparHtml(item.origem === "local" ? "@usuário***" : (item.motorista || "@usuário***"))}</strong> · ${formatarData(item.criadoEm)} ${item.origem === "simulada" ? '<span class="avaliacao-card__simulada">Exemplo</span>' : ""}</span><span class="avaliacao-card__acoes">${local ? '<button type="button" data-avaliacao-acao="mapa">Mapa</button>' : ""}${item.proprio ? '<button type="button" class="avaliacao-card__excluir" data-avaliacao-acao="excluir">Excluir</button>' : ""}</span></div>
          </article>`;
      }).join("");
      listaEl.querySelectorAll("[data-avaliacao-acao='mapa']").forEach((botao) => {
        const card = botao.closest("[data-avaliacao-id]");
        const item = itens.find((avaliacao) => String(avaliacao.id) === card.dataset.avaliacaoId);
        botao.addEventListener("click", () => abrirNoMapa(locaisPorId.get(item.pontoId)));
      });
    }

    function mostrarLocal() {
      const local = locaisPorId.get(seletorPonto.value);
      resumoLocal.hidden = !local;
      if (local) resumoLocal.innerHTML = `<strong>${escaparHtml(rotulosTipo[local.tipo] || "Apoio")} · ${escaparHtml(local.rodovia)}</strong>${escaparHtml(local.descricao)}`;
    }

    document.querySelectorAll(".avaliacao-nota").forEach((botao) => botao.addEventListener("click", () => selecionarNota(botao.dataset.nota)));
    comentario.addEventListener("input", () => { caracteres.textContent = comentario.value.length; });
    seletorPonto.addEventListener("change", mostrarLocal);
    filtroTipo.addEventListener("change", renderizar);
    ordem.addEventListener("change", renderizar);

    listaEl.addEventListener("click", async (evento) => {
      const botao = evento.target.closest("[data-avaliacao-acao='excluir']");
      if (!botao) return;
      const card = botao.closest("[data-avaliacao-id]");
      const id = card.dataset.avaliacaoId;
      botao.disabled = true;
      try {
        if (card.dataset.origem === "comunidade" && window.AvaliacoesDB) {
          await window.AvaliacoesDB.remover(id);
          remotas = remotas.filter((item) => String(item.id) !== id);
        } else {
          locaisSalvas = locaisSalvas.filter((item) => String(item.id) !== id);
          salvarAvaliacoesLocais(locaisSalvas);
        }
        renderizar();
      } catch (erro) {
        feedback.classList.add("avaliacao-feedback--erro");
        feedback.textContent = erro.message || "Não foi possível excluir a avaliação.";
        botao.disabled = false;
      }
    });

    form.addEventListener("submit", async (evento) => {
      evento.preventDefault();
      feedback.classList.remove("avaliacao-feedback--erro");
      const local = locaisPorId.get(seletorPonto.value);
      const nova = {
        pontoId: local?.id,
        local: local?.nome,
        tipo: local?.tipo,
        rodovia: local?.rodovia || "",
        nota: Number(notaInput.value),
        comentario: comentario.value.trim(),
      };
      if (!local || !nova.nota || nova.comentario.length < 10) {
        feedback.classList.add("avaliacao-feedback--erro");
        feedback.textContent = "Escolha o local, dê uma nota e escreva pelo menos 10 caracteres.";
        return;
      }
      const enviar = form.querySelector("button[type='submit']");
      enviar.disabled = true;
      enviar.textContent = "Publicando…";
      try {
        if (window.AvaliacoesDB) {
          const salva = await window.AvaliacoesDB.salvar(nova);
          remotas = [salva, ...remotas.filter((item) => !(item.pontoId === salva.pontoId && item.proprio))];
          feedback.textContent = "Avaliação publicada. Você pode atualizá-la avaliando este local novamente.";
        } else {
          const salva = { ...nova, id: criarId(), motorista: usuario?.nome || "Motorista local", criadoEm: new Date().toISOString(), origem: "local", proprio: true };
          locaisSalvas = [salva, ...locaisSalvas.filter((item) => item.pontoId !== salva.pontoId)];
          if (!salvarAvaliacoesLocais(locaisSalvas)) throw new Error("O navegador não permitiu salvar a avaliação.");
          feedback.textContent = "Avaliação salva neste aparelho. Configure o banco para publicá-la à comunidade.";
        }
        comentario.value = "";
        caracteres.textContent = "0";
        selecionarNota(0);
        renderizar();
      } catch (erro) {
        feedback.classList.add("avaliacao-feedback--erro");
        feedback.textContent = erro.code === "AUTH_REQUIRED" ? "Entre na sua conta para publicar uma avaliação para a comunidade." : (erro.message || "Não foi possível publicar agora.");
      } finally {
        enviar.disabled = false;
        enviar.textContent = "Publicar avaliação";
      }
    });

    selecionarNota(0);
    renderizar();
    try {
      const pendente = sessionStorage.getItem("rotta_avaliar_ponto");
      if (pendente && locaisPorId.has(pendente)) { seletorPonto.value = pendente; mostrarLocal(); }
      sessionStorage.removeItem("rotta_avaliar_ponto");
    } catch (_) { /* storage indisponível */ }

    usuario = await window.RottaAuth?.carregarUsuarioAtual?.();
    if (usuario) identidade.textContent = `Você está avaliando como ${usuario.nome}.`;
    else if (window.AvaliacoesDB) identidade.innerHTML = 'Para publicar na comunidade, <a href="paginas/login.html"><strong>entre na sua conta</strong></a>.';
    else identidade.textContent = "Sem conexão com o banco: novas avaliações ficarão somente neste aparelho.";

    if (window.AvaliacoesDB) {
      try {
        remotas = await window.AvaliacoesDB.listar();
        renderizar();
      } catch (_) {
        document.getElementById("avaliacoes-origem").textContent = "Exibindo exemplos e avaliações deste aparelho. Execute o schema para carregar a comunidade.";
      }
    }
  }

  function registrar() {
    if (!window.Roteador) { window.addEventListener("load", registrar, { once: true }); return; }
    window.Roteador.registrarHook("avaliacoes", iniciarAvaliacoes);
  }
  registrar();
})();
