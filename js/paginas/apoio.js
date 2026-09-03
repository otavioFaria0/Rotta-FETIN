// Página de pontos de apoio: pesquisa local, acesso ao mapa e ocorrências.
(function () {
  const CHAVE_RASCUNHOS = "truckway_ocorrencias_pendentes";

  function escaparHtml(valor) {
    return String(valor ?? "").replace(/[&<>'"]/g, (caractere) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#039;", '"': "&quot;"
    }[caractere]));
  }

  function abrirPontoNoMapa(ponto) {
    try { sessionStorage.setItem("truckway_mapa_ponto", JSON.stringify(ponto)); } catch (_) { /* storage indisponível */ }
    window.Roteador?.ir("mapa");
  }

  function listarBloqueios() {
    const bloqueios = window.TruckwayBloqueiosGeoJSON?.features || [];
    if (!bloqueios.length) {
      window.TruckwayShowToast?.("Nenhum bloqueio carregado. Abra o mapa para atualizar os dados.");
      return;
    }
    const resumo = bloqueios.slice(0, 4).map((item) =>
      window.TruckwayRotuloCausa?.(item.properties?.causa) || "Bloqueio informado"
    ).join(" • ");
    window.TruckwayShowToast?.(`${bloqueios.length} bloqueio(s): ${resumo}`);
  }

  function salvarRascunho(ocorrencia) {
    try {
      const atuais = JSON.parse(localStorage.getItem(CHAVE_RASCUNHOS) || "[]");
      atuais.push({ ...ocorrencia, criadoEm: new Date().toISOString() });
      localStorage.setItem(CHAVE_RASCUNHOS, JSON.stringify(atuais.slice(-10)));
      return true;
    } catch (_) { return false; }
  }

  async function enviarOcorrencia(ocorrencia) {
    const cliente = window.TruckwaySupabase;
    if (!cliente) return { remoto: false, salvo: salvarRascunho(ocorrencia) };
    const { data: sessao } = await cliente.auth.getUser();
    if (!sessao?.user) return { remoto: false, salvo: salvarRascunho(ocorrencia), login: true };
    const { error } = await cliente.from("ocorrencias_apoio").insert({
      tipo: ocorrencia.tipo,
      local_referencia: ocorrencia.local,
      mensagem: ocorrencia.mensagem
    });
    if (error) throw error;
    return { remoto: true };
  }

  function registrar() {
    if (!window.Roteador) {
      window.addEventListener("load", registrar, { once: true });
      return;
    }

    window.Roteador.registrarHook("apoio", function iniciarApoio() {
      const pontos = typeof Dados !== "undefined" && Array.isArray(Dados.pontosDeApoio) ? Dados.pontosDeApoio : [];
      const resultados = document.getElementById("apoio-resultados");
      const vazio = document.getElementById("apoio-vazio");
      const busca = document.getElementById("busca-apoio-input");
      const tipoFiltro = document.getElementById("apoio-tipo-filtro");
      const rodovia = document.getElementById("apoio-rodovia");
      const ordenacao = document.getElementById("apoio-ordenacao");
      const contagem = document.getElementById("apoio-contagem");

      document.getElementById("apoio-total-pontos").textContent = pontos.length;
      const rodovias = [...new Set(pontos.map((ponto) => ponto.rodovia).filter(Boolean))].sort();
      document.getElementById("apoio-total-rodovias").textContent = rodovias.length;
      const media = pontos.length ? pontos.reduce((total, ponto) => total + Number(ponto.avaliacao || 0), 0) / pontos.length : 0;
      document.getElementById("apoio-media-avaliacao").textContent = media ? `${media.toFixed(1)} / 5` : "—";
      rodovias.forEach((nome) => {
        const opcao = document.createElement("option");
        opcao.value = nome;
        opcao.textContent = nome;
        rodovia.appendChild(opcao);
      });
      try {
        const tipoPendente = sessionStorage.getItem("truckway_apoio_tipo");
        if (["posto", "restaurante", "pousada"].includes(tipoPendente)) tipoFiltro.value = tipoPendente;
        sessionStorage.removeItem("truckway_apoio_tipo");
      } catch (_) { /* storage indisponível */ }

      function renderizar() {
        const termo = busca.value.trim().toLocaleLowerCase("pt-BR");
        let filtrados = pontos.filter((ponto) => {
          const texto = [ponto.nome, ponto.rodovia, ponto.descricao].join(" ").toLocaleLowerCase("pt-BR");
          return (!termo || texto.includes(termo)) &&
            (!tipoFiltro.value || ponto.tipo === tipoFiltro.value) &&
            (!rodovia.value || ponto.rodovia === rodovia.value);
        });
        if (ordenacao.value === "avaliacao") filtrados.sort((a, b) => Number(b.avaliacao || 0) - Number(a.avaliacao || 0));
        if (ordenacao.value === "nome") filtrados.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
        contagem.textContent = `${filtrados.length} ${filtrados.length === 1 ? "resultado" : "resultados"}`;
        resultados.innerHTML = filtrados.map((ponto) => `
          <article class="apoio__ponto">
            <div class="apoio__ponto-topo"><div><span class="apoio__rodovia">${escaparHtml(ponto.rodovia)}</span><span class="apoio__tipo">${ponto.tipo === "pousada" ? "Hospedagem" : escaparHtml(ponto.tipo)}</span><h3>${escaparHtml(ponto.nome)}</h3></div><span class="apoio__nota" aria-label="Avaliação ${Number(ponto.avaliacao).toFixed(1)} de 5">${Number(ponto.avaliacao).toFixed(1)} ★</span></div>
            <p>${escaparHtml(ponto.descricao)}</p>
            <div class="apoio__ponto-acoes"><span>Dados de referência</span><button type="button" class="apoio__link-mapa" data-ponto-id="${escaparHtml(ponto.id)}">Ver no mapa</button></div>
          </article>`).join("");
        vazio.hidden = filtrados.length > 0;
        resultados.querySelectorAll("[data-ponto-id]").forEach((botao) => {
          botao.addEventListener("click", () => abrirPontoNoMapa(pontos.find((ponto) => ponto.id === botao.dataset.pontoId)));
        });
      }

      busca.addEventListener("input", renderizar);
      tipoFiltro.addEventListener("change", renderizar);
      rodovia.addEventListener("change", renderizar);
      ordenacao.addEventListener("change", renderizar);
      renderizar();

      document.querySelector("[data-acao='abrir-mapa']")?.addEventListener("click", () => window.Roteador.ir("mapa"));
      document.querySelector("[data-acao='marcar-bloqueio']")?.addEventListener("click", () => {
        window.TruckwayBloqueioPendente = true;
        window.Roteador.ir("mapa");
      });
      document.querySelector("[data-acao='consultar-bloqueios']")?.addEventListener("click", listarBloqueios);
      document.querySelectorAll(".faq-question").forEach((botao) => botao.addEventListener("click", () => {
        const aberto = botao.getAttribute("aria-expanded") === "true";
        botao.setAttribute("aria-expanded", String(!aberto));
        botao.nextElementSibling.hidden = aberto;
      }));

      const form = document.getElementById("apoio-form");
      const feedback = document.getElementById("apoio-feedback");
      form.addEventListener("submit", async (evento) => {
        evento.preventDefault();
        feedback.classList.remove("contato-feedback--erro");
        const botao = form.querySelector("button[type='submit']");
        const ocorrencia = {
          tipo: document.getElementById("apoio-tipo").value,
          local: document.getElementById("apoio-local").value.trim(),
          mensagem: document.getElementById("apoio-mensagem").value.trim()
        };
        if (!ocorrencia.tipo || !ocorrencia.mensagem) return;
        botao.disabled = true;
        botao.textContent = "Enviando…";
        try {
          const resultado = await enviarOcorrencia(ocorrencia);
          if (resultado.remoto) {
            form.reset();
            feedback.textContent = "Ocorrência enviada. Obrigado por ajudar a manter os pontos atualizados.";
          } else if (resultado.salvo) {
            form.reset();
            feedback.textContent = resultado.login
              ? "Relato salvo neste aparelho. Entre na sua conta para enviá-lo à equipe."
              : "Relato salvo neste aparelho. A conexão com o atendimento será necessária para enviá-lo.";
          } else {
            feedback.classList.add("contato-feedback--erro");
            feedback.textContent = "Não foi possível guardar o relato neste aparelho. Tente novamente.";
          }
        } catch (_) {
          const salvo = salvarRascunho(ocorrencia);
          feedback.classList.add("contato-feedback--erro");
          feedback.textContent = salvo ? "Não foi possível enviar agora. O relato foi salvo neste aparelho." : "Não foi possível registrar o relato. Tente novamente.";
        } finally {
          botao.disabled = false;
          botao.textContent = "Enviar ocorrência";
        }
      });
    });
  }
  registrar();
})();
