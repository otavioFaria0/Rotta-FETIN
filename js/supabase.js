// Integração centralizada com Supabase.
// As credenciais ficam em js/config.js, que não é versionado neste projeto.
(function () {
  const config = window.Config || {};
  const url = String(config.SUPABASE_URL || "").trim();
  const key = String(config.SUPABASE_PUBLISHABLE_KEY || "").trim();

  if (!window.supabase?.createClient || !url || !key) {
    window.RottaSupabase = null;
    window.RottaSupabaseErro = "Supabase não configurado. Preencha SUPABASE_URL e SUPABASE_PUBLISHABLE_KEY em js/config.js.";
    return;
  }

  window.RottaSupabase = window.supabase.createClient(url, key, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });
  window.RottaSupabaseErro = null;

  const CAUSAS_BLOQUEIO = Object.freeze({
    rua_estreita: "Rua estreita",
    fiacao_baixa: "Fiação baixa",
    curva_fechada: "Curva fechada",
    ponte_baixa: "Ponte ou viaduto baixo",
    limite_peso: "Limite de peso",
    obra: "Obra na via",
    alagamento: "Alagamento",
    deslizamento: "Deslizamento",
    acidente: "Acidente",
    arvore_caida: "Árvore caída",
    pavimento_intransitavel: "Pavimento intransitável",
    restricao_caminhoes: "Restrição para caminhões",
    outro: "Outro impedimento",
  });
  window.RottaCausasBloqueio = CAUSAS_BLOQUEIO;
  const CATEGORIAS_VEICULO = new Set([
    "caminhao_3_4", "toco_2e", "trucado_3e", "carreta_4e",
    "carreta_5e", "carreta_6e", "bitrem_7e", "rodotrem_9e",
  ]);

  function normalizarPerfilAdmin(perfil) {
    return ["admin", "administrador"].includes(String(perfil || "").trim().toLowerCase());
  }

  function mascararNomeDeUsuario(usuario) {
    const nome = String(usuario || "").trim().replace(/^@+/, "");
    if (!nome || nome === "desconhecido") return "usuário***";
    // Exibe apenas o início para que a autoria seja reconhecível sem expor a
    // conta inteira para outros motoristas.
    return `${nome.slice(0, Math.min(3, nome.length))}***`;
  }

  function formatarAutor(nome, usuario, admin) {
    if (admin) {
      return `${nome || "Usuário"} (@${usuario || "desconhecido"})`;
    }
    return `@${mascararNomeDeUsuario(usuario)}`;
  }

  async function verificarAdminNoBanco(usuario) {
    const adminPeloPerfil = normalizarPerfilAdmin(usuario?.perfil);
    if (!usuario?.id) return adminPeloPerfil;

    const { data, error } = await window.RottaSupabase
      .rpc("usuario_eh_admin", { usuario_id: usuario.id });
    // Mantém compatibilidade enquanto a nova versão do schema ainda não foi
    // executada, sem retirar o acesso de perfis que já eram administradores.
    return error ? adminPeloPerfil : data === true;
  }

  function mensagemErroBanco(error, padrao) {
    if (error?.code === "23505") return "Você já possui um pedido pendente para este bloqueio.";
    if (/avaliacoes|confirmacoes_balanca|ocorrencias_apoio|relation .* does not exist/i.test(error?.message || "")) {
      return "O banco ainda não recebeu as tabelas de avaliações, balanças e apoio. Execute supabase/schema.sql no SQL Editor.";
    }
    if (/solicitacoes_remocao|bloqueios_ignorados|bloqueios_ativados|definir_preferencia_bloqueio|column .*(causa|autor_|observacao|veiculo_categoria)|veiculo_categoria_valida|schema cache/i.test(error?.message || "")) {
      return "O banco ainda não recebeu a atualização de bloqueios. Execute supabase/schema.sql no SQL Editor.";
    }
    return error?.message || padrao;
  }

  function transformarEmFeature(registro, admin = false) {
    return {
      type: "Feature",
      id: registro.id,
      geometry: registro.geometry,
      properties: {
        ...(registro.properties || {}),
        via_bloqueada: true,
        causa: registro.causa || "outro",
        observacao: registro.observacao || "",
        criado_por: registro.criado_por || null,
        autor_nome: admin ? (registro.autor_nome || "Usuário") : "",
        autor_usuario: admin
          ? (registro.autor_usuario || "desconhecido")
          : mascararNomeDeUsuario(registro.autor_usuario),
        autor_exibicao: formatarAutor(registro.autor_nome, registro.autor_usuario, admin),
        veiculo_categoria: registro.veiculo_categoria || "nao_informado",
        ignorado_pelo_usuario: Boolean(registro.ignorado_pelo_usuario),
        ativado_pelo_usuario: Boolean(registro.ativado_pelo_usuario),
        criado_em: registro.criado_em || null,
        atualizado_em: registro.atualizado_em || null,
      },
    };
  }

  async function obterContextoUsuario() {
    const usuario = await window.RottaAuth?.carregarUsuarioAtual?.();
    if (usuario) {
      const admin = await verificarAdminNoBanco(usuario);
      return { usuario, autenticado: true, admin };
    }

    const { data, error } = await window.RottaSupabase.auth.getUser();
    if (error || !data.user) return { usuario: null, autenticado: false, admin: false };
    const { data: perfil } = await window.RottaSupabase
      .from("perfis").select("id, nome, usuario, perfil").eq("id", data.user.id).maybeSingle();
    const usuarioBasico = perfil || { id: data.user.id, nome: "Usuário", usuario: data.user.email?.split("@")[0] || "" };
    const admin = await verificarAdminNoBanco(usuarioBasico);
    return { usuario: usuarioBasico, autenticado: true, admin };
  }

  window.BloqueiosDB = {
    async listar() {
      const contexto = await obterContextoUsuario();
      let { data, error } = await window.RottaSupabase
        .from("bloqueios")
        .select("id, geometry, properties, criado_por, autor_nome, autor_usuario, causa, observacao, veiculo_categoria, criado_em, atualizado_em")
        .eq("ativo", true)
        .order("criado_em", { ascending: true });
      // Compatibilidade com a versão que já possuía autoria e causa, mas ainda
      // não registrava a categoria do veículo.
      if (error && /veiculo_categoria/i.test(error.message || "")) {
        const anterior = await window.RottaSupabase
          .from("bloqueios")
          .select("id, geometry, properties, criado_por, autor_nome, autor_usuario, causa, observacao, criado_em, atualizado_em")
          .eq("ativo", true)
          .order("criado_em", { ascending: true });
        data = anterior.data; error = anterior.error;
      }
      // Mantém os bloqueios antigos visíveis entre a publicação do front-end e
      // a execução da migração. Escritas novas não usam fallback: exigem o
      // schema completo para nunca perder causa ou autoria.
      if (error?.code === "42703" || /column .* does not exist/i.test(error?.message || "")) {
        const legado = await window.RottaSupabase
          .from("bloqueios")
          .select("id, geometry, properties, criado_por, criado_em, atualizado_em")
          .eq("ativo", true)
          .order("criado_em", { ascending: true });
        data = legado.data; error = legado.error;
      }
      if (error) throw error;
      let ignorados = new Set();
      let ativados = new Set();
      const { data: sessao } = await window.RottaSupabase.auth.getUser();
      if (sessao.user) {
        const [respostaIgnorados, respostaAtivados] = await Promise.all([
          window.RottaSupabase.from("bloqueios_ignorados").select("bloqueio_id").eq("ignorado_por", sessao.user.id),
          window.RottaSupabase.from("bloqueios_ativados").select("bloqueio_id").eq("ativado_por", sessao.user.id),
        ]);
        if (!respostaIgnorados.error) {
          ignorados = new Set((respostaIgnorados.data || []).map((item) => String(item.bloqueio_id)));
        }
        if (!respostaAtivados.error) {
          ativados = new Set((respostaAtivados.data || []).map((item) => String(item.bloqueio_id)));
        }
      }
      return (data || []).map((registro) => transformarEmFeature({
        ...registro,
        ignorado_pelo_usuario: ignorados.has(String(registro.id)),
        ativado_pelo_usuario: ativados.has(String(registro.id)),
      }, contexto.admin));
    },

    async adicionar(feature) {
      const { data: sessao, error: erroSessao } = await window.RottaSupabase.auth.getUser();
      if (erroSessao) throw erroSessao;
      if (!sessao.user) throw new Error("Faça login para cadastrar um bloqueio.");

      const causa = String(feature?.properties?.causa || "").trim();
      const observacao = String(feature?.properties?.observacao || "").trim();
      const veiculoCategoria = String(feature?.properties?.veiculo_categoria || "").trim().toLowerCase();
      if (!CAUSAS_BLOQUEIO[causa]) throw new Error("Selecione uma causa válida para o bloqueio.");
      if (!CATEGORIAS_VEICULO.has(veiculoCategoria)) throw new Error("Selecione a categoria do veículo que encontrou o bloqueio.");
      if (observacao.length > 300) throw new Error("A observação pode ter no máximo 300 caracteres.");

      const { data, error } = await window.RottaSupabase
        .from("bloqueios")
        .insert({
          geometry: feature.geometry,
          properties: feature.properties || {},
          criado_por: sessao.user.id,
          causa,
          observacao,
          veiculo_categoria: veiculoCategoria,
        })
        .select("id, geometry, properties, criado_por, autor_nome, autor_usuario, causa, observacao, veiculo_categoria, criado_em, atualizado_em")
        .single();
      if (error) throw new Error(mensagemErroBanco(error, "Não foi possível cadastrar o bloqueio."));
      const contexto = await obterContextoUsuario();
      return transformarEmFeature(data, contexto.admin);
    },

    async remover(id) {
      const { data, error } = await window.RottaSupabase
        .from("bloqueios")
        .delete()
        .eq("id", id)
        .select("id");
      if (error) throw error;
      if (!Array.isArray(data) || !data.length) {
        throw new Error("O bloqueio não foi removido. Verifique sua permissão ou atualize a lista.");
      }
      return true;
    },

    async definirPreferencia(id, preferencia) {
      const { data: sessao, error: erroSessao } = await window.RottaSupabase.auth.getUser();
      if (erroSessao) throw erroSessao;
      if (!sessao.user) throw new Error("Faça login para alterar este bloqueio nas suas rotas.");
      const valor = String(preferencia || "padrao").trim().toLowerCase();
      if (!["padrao", "ignorado", "ativado"].includes(valor)) throw new Error("Preferência de bloqueio inválida.");
      const { error } = await window.RottaSupabase.rpc("definir_preferencia_bloqueio", {
        alvo_bloqueio_id: id,
        nova_preferencia: valor,
      });
      if (error) throw new Error(mensagemErroBanco(error, "Não foi possível atualizar o bloqueio."));
      return true;
    },

    async definirIgnorado(id, ignorado) {
      return this.definirPreferencia(id, ignorado ? "ignorado" : "padrao");
    },

    async definirAtivado(id, ativado) {
      return this.definirPreferencia(id, ativado ? "ativado" : "padrao");
    },

    assinarAoVivo(aoMudar, nomeCanal = "bloqueios-publicos") {
      return window.RottaSupabase
        .channel(nomeCanal)
        .on("postgres_changes", { event: "*", schema: "public", table: "bloqueios" }, (evento) => aoMudar(evento))
        .subscribe();
    },

    assinarPreferencias(aoMudar) {
      return window.RottaSupabase
        .channel("preferencias-bloqueios-usuario")
        .on("postgres_changes", { event: "*", schema: "public", table: "bloqueios_ignorados" }, aoMudar)
        .on("postgres_changes", { event: "*", schema: "public", table: "bloqueios_ativados" }, aoMudar)
        .subscribe();
    },
  };

  window.SolicitacoesRemocaoDB = {
    obterContextoUsuario,

    async podeRemover(bloqueio) {
      const contexto = await obterContextoUsuario();
      const autorId = bloqueio?.properties?.criado_por;
      const ehAutor = Boolean(contexto.autenticado && autorId && contexto.usuario?.id === autorId);
      return {
        ...contexto,
        ehAutor,
        ignorado: Boolean(bloqueio?.properties?.ignorado_pelo_usuario),
        ativado: Boolean(bloqueio?.properties?.ativado_pelo_usuario),
        podeRemover: Boolean(contexto.autenticado && (contexto.admin || ehAutor)),
      };
    },

    async solicitar(bloqueioId, motivo) {
      const contexto = await obterContextoUsuario();
      if (!contexto.autenticado) throw new Error("Faça login para solicitar a remoção.");
      const texto = String(motivo || "").trim();
      if (texto.length < 10) throw new Error("Explique o motivo usando pelo menos 10 caracteres.");
      if (texto.length > 500) throw new Error("O motivo pode ter no máximo 500 caracteres.");

      const { data, error } = await window.RottaSupabase
        .from("solicitacoes_remocao")
        .insert({ bloqueio_id: bloqueioId, solicitado_por: contexto.usuario.id, motivo: texto })
        .select("id, status, criado_em")
        .single();
      if (error) throw new Error(mensagemErroBanco(error, "Não foi possível enviar o pedido de remoção."));
      return data;
    },

    async listarPendentes() {
      const contexto = await obterContextoUsuario();
      if (!contexto.admin) return [];
      const { data, error } = await window.RottaSupabase
        .from("solicitacoes_remocao")
        .select("id, bloqueio_id, solicitante_nome, solicitante_usuario, bloqueio_causa, bloqueio_autor_usuario, motivo, criado_em")
        .eq("status", "pendente")
        .order("criado_em", { ascending: true });
      if (error) throw new Error(mensagemErroBanco(error, "Não foi possível carregar os pedidos de remoção."));
      return data || [];
    },

    async decidir(id, aprovar, resposta = "") {
      const { data, error } = await window.RottaSupabase.rpc("decidir_solicitacao_remocao", {
        solicitacao_id: id,
        aprovar: Boolean(aprovar),
        resposta: String(resposta || "").trim(),
      });
      if (error) throw new Error(mensagemErroBanco(error, "Não foi possível analisar o pedido."));
      return data === true;
    },

    assinarAoVivo(aoMudar) {
      return window.RottaSupabase
        .channel("solicitacoes-remocao-admin")
        .on("postgres_changes", { event: "*", schema: "public", table: "solicitacoes_remocao" }, aoMudar)
        .subscribe();
    },
  };

  window.ConfirmacoesBalancaDB = {
    async listarRecentes() {
      const limite = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
      const { data, error } = await window.RottaSupabase
        .from("confirmacoes_balanca")
        .select("balanca_id, operando, confirmado_em")
        .gte("confirmado_em", limite)
        .order("confirmado_em", { ascending: false });
      if (error) throw new Error(mensagemErroBanco(error, "Não foi possível carregar as confirmações das balanças."));
      return (data || []).map((item) => ({
        balancaId: item.balanca_id,
        operando: item.operando === true,
        confirmadoEm: item.confirmado_em,
      }));
    },

    async salvar(balancaId, operando) {
      const { data: sessao, error: erroSessao } = await window.RottaSupabase.auth.getUser();
      if (erroSessao) throw erroSessao;
      if (!sessao?.user) {
        const erro = new Error("Entre na sua conta para confirmar o status da balança.");
        erro.code = "AUTH_REQUIRED";
        throw erro;
      }
      const { data, error } = await window.RottaSupabase
        .from("confirmacoes_balanca")
        .upsert({
          balanca_id: String(balancaId),
          operando: Boolean(operando),
          confirmado_por: sessao.user.id,
          confirmado_em: new Date().toISOString(),
        }, { onConflict: "balanca_id,confirmado_por" })
        .select("balanca_id, operando, confirmado_em")
        .single();
      if (error) throw new Error(mensagemErroBanco(error, "Não foi possível confirmar o status da balança."));
      return { balancaId: data.balanca_id, operando: data.operando === true, confirmadoEm: data.confirmado_em };
    },
  };

  window.AvaliacoesDB = {
    async listar() {
      const { data: sessao } = await window.RottaSupabase.auth.getUser();
      const contexto = await obterContextoUsuario();
      const { data, error } = await window.RottaSupabase
        .from("avaliacoes")
        .select("id, ponto_id, local_nome, tipo, rodovia, nota, comentario, criado_por, autor_nome, autor_usuario, criado_em, atualizado_em")
        .order("atualizado_em", { ascending: false });
      if (error) throw new Error(mensagemErroBanco(error, "Não foi possível carregar as avaliações."));
      return (data || []).map((item) => ({
        id: item.id,
        pontoId: item.ponto_id,
        local: item.local_nome,
        tipo: item.tipo,
        rodovia: item.rodovia,
        nota: Number(item.nota),
        comentario: item.comentario,
        motorista: formatarAutor(item.autor_nome, item.autor_usuario, contexto.admin),
        criadoEm: item.atualizado_em || item.criado_em,
        proprio: sessao?.user?.id === item.criado_por,
        origem: "comunidade",
      }));
    },

    async salvar(avaliacao) {
      const { data: sessao, error: erroSessao } = await window.RottaSupabase.auth.getUser();
      if (erroSessao) throw erroSessao;
      if (!sessao?.user) {
        const erro = new Error("Entre na sua conta para publicar uma avaliação.");
        erro.code = "AUTH_REQUIRED";
        throw erro;
      }
      const { data, error } = await window.RottaSupabase
        .from("avaliacoes")
        .upsert({
          ponto_id: avaliacao.pontoId,
          local_nome: avaliacao.local,
          tipo: avaliacao.tipo,
          rodovia: avaliacao.rodovia || "",
          nota: Number(avaliacao.nota),
          comentario: String(avaliacao.comentario || "").trim(),
          criado_por: sessao.user.id,
        }, { onConflict: "ponto_id,criado_por" })
        .select("id, ponto_id, local_nome, tipo, rodovia, nota, comentario, criado_por, autor_nome, autor_usuario, criado_em, atualizado_em")
        .single();
      if (error) throw new Error(mensagemErroBanco(error, "Não foi possível publicar a avaliação."));
      return {
        id: data.id, pontoId: data.ponto_id, local: data.local_nome, tipo: data.tipo,
        rodovia: data.rodovia, nota: Number(data.nota), comentario: data.comentario,
        motorista: formatarAutor(data.autor_nome, data.autor_usuario, (await obterContextoUsuario()).admin), criadoEm: data.atualizado_em || data.criado_em,
        proprio: true, origem: "comunidade",
      };
    },

    async remover(id) {
      const { data, error } = await window.RottaSupabase.from("avaliacoes").delete().eq("id", id).select("id");
      if (error) throw new Error(mensagemErroBanco(error, "Não foi possível excluir a avaliação."));
      if (!data?.length) throw new Error("A avaliação não foi excluída. Verifique sua conta.");
      return true;
    },
  };
})();
