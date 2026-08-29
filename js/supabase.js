// Integração centralizada com Supabase.
// As credenciais ficam em js/config.js, que não é versionado neste projeto.
(function () {
  const config = window.Config || {};
  const url = String(config.SUPABASE_URL || "").trim();
  const key = String(config.SUPABASE_PUBLISHABLE_KEY || "").trim();

  if (!window.supabase?.createClient || !url || !key) {
    window.TruckwaySupabase = null;
    window.TruckwaySupabaseErro = "Supabase não configurado. Preencha SUPABASE_URL e SUPABASE_PUBLISHABLE_KEY em js/config.js.";
    return;
  }

  window.TruckwaySupabase = window.supabase.createClient(url, key, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });
  window.TruckwaySupabaseErro = null;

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
  window.TruckwayCausasBloqueio = CAUSAS_BLOQUEIO;

  function normalizarPerfilAdmin(perfil) {
    return ["admin", "administrador"].includes(String(perfil || "").trim().toLowerCase());
  }

  async function verificarAdminNoBanco(usuario) {
    const adminPeloPerfil = normalizarPerfilAdmin(usuario?.perfil);
    if (!usuario?.id) return adminPeloPerfil;

    const { data, error } = await window.TruckwaySupabase
      .rpc("usuario_eh_admin", { usuario_id: usuario.id });
    // Mantém compatibilidade enquanto a nova versão do schema ainda não foi
    // executada, sem retirar o acesso de perfis que já eram administradores.
    return error ? adminPeloPerfil : data === true;
  }

  function mensagemErroBanco(error, padrao) {
    if (error?.code === "23505") return "Você já possui um pedido pendente para este bloqueio.";
    if (/solicitacoes_remocao|column .*(causa|autor_|observacao)|schema cache/i.test(error?.message || "")) {
      return "O banco ainda não recebeu a atualização de bloqueios. Execute supabase/schema.sql no SQL Editor.";
    }
    return error?.message || padrao;
  }

  function transformarEmFeature(registro) {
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
        autor_nome: registro.autor_nome || "Usuário",
        autor_usuario: registro.autor_usuario || "desconhecido",
        criado_em: registro.criado_em || null,
        atualizado_em: registro.atualizado_em || null,
      },
    };
  }

  async function obterContextoUsuario() {
    const usuario = await window.TruckwayAuth?.carregarUsuarioAtual?.();
    if (usuario) {
      const admin = await verificarAdminNoBanco(usuario);
      return { usuario, autenticado: true, admin };
    }

    const { data, error } = await window.TruckwaySupabase.auth.getUser();
    if (error || !data.user) return { usuario: null, autenticado: false, admin: false };
    const { data: perfil } = await window.TruckwaySupabase
      .from("perfis").select("id, nome, usuario, perfil").eq("id", data.user.id).maybeSingle();
    const usuarioBasico = perfil || { id: data.user.id, nome: "Usuário", usuario: data.user.email?.split("@")[0] || "" };
    const admin = await verificarAdminNoBanco(usuarioBasico);
    return { usuario: usuarioBasico, autenticado: true, admin };
  }

  window.BloqueiosDB = {
    async listar() {
      let { data, error } = await window.TruckwaySupabase
        .from("bloqueios")
        .select("id, geometry, properties, criado_por, autor_nome, autor_usuario, causa, observacao, criado_em, atualizado_em")
        .eq("ativo", true)
        .order("criado_em", { ascending: true });
      // Mantém os bloqueios antigos visíveis entre a publicação do front-end e
      // a execução da migração. Escritas novas não usam fallback: exigem o
      // schema completo para nunca perder causa ou autoria.
      if (error?.code === "42703" || /column .* does not exist/i.test(error?.message || "")) {
        const legado = await window.TruckwaySupabase
          .from("bloqueios")
          .select("id, geometry, properties, criado_por, criado_em, atualizado_em")
          .eq("ativo", true)
          .order("criado_em", { ascending: true });
        data = legado.data; error = legado.error;
      }
      if (error) throw error;
      return (data || []).map(transformarEmFeature);
    },

    async adicionar(feature) {
      const { data: sessao, error: erroSessao } = await window.TruckwaySupabase.auth.getUser();
      if (erroSessao) throw erroSessao;
      if (!sessao.user) throw new Error("Faça login para cadastrar um bloqueio.");

      const causa = String(feature?.properties?.causa || "").trim();
      const observacao = String(feature?.properties?.observacao || "").trim();
      if (!CAUSAS_BLOQUEIO[causa]) throw new Error("Selecione uma causa válida para o bloqueio.");
      if (observacao.length > 300) throw new Error("A observação pode ter no máximo 300 caracteres.");

      const { data, error } = await window.TruckwaySupabase
        .from("bloqueios")
        .insert({
          geometry: feature.geometry,
          properties: feature.properties || {},
          criado_por: sessao.user.id,
          causa,
          observacao,
        })
        .select("id, geometry, properties, criado_por, autor_nome, autor_usuario, causa, observacao, criado_em, atualizado_em")
        .single();
      if (error) throw new Error(mensagemErroBanco(error, "Não foi possível cadastrar o bloqueio."));
      return transformarEmFeature(data);
    },

    async remover(id) {
      const { data, error } = await window.TruckwaySupabase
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

    assinarAoVivo(aoMudar) {
      return window.TruckwaySupabase
        .channel("bloqueios-publicos")
        .on("postgres_changes", { event: "*", schema: "public", table: "bloqueios" }, aoMudar)
        .subscribe();
    },
  };

  window.SolicitacoesRemocaoDB = {
    obterContextoUsuario,

    async podeRemover(bloqueio) {
      const contexto = await obterContextoUsuario();
      const autorId = bloqueio?.properties?.criado_por;
      return {
        ...contexto,
        podeRemover: Boolean(contexto.autenticado && (contexto.admin || (autorId && contexto.usuario?.id === autorId))),
      };
    },

    async solicitar(bloqueioId, motivo) {
      const contexto = await obterContextoUsuario();
      if (!contexto.autenticado) throw new Error("Faça login para solicitar a remoção.");
      const texto = String(motivo || "").trim();
      if (texto.length < 10) throw new Error("Explique o motivo usando pelo menos 10 caracteres.");
      if (texto.length > 500) throw new Error("O motivo pode ter no máximo 500 caracteres.");

      const { data, error } = await window.TruckwaySupabase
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
      const { data, error } = await window.TruckwaySupabase
        .from("solicitacoes_remocao")
        .select("id, bloqueio_id, solicitante_nome, solicitante_usuario, bloqueio_causa, bloqueio_autor_usuario, motivo, criado_em")
        .eq("status", "pendente")
        .order("criado_em", { ascending: true });
      if (error) throw new Error(mensagemErroBanco(error, "Não foi possível carregar os pedidos de remoção."));
      return data || [];
    },

    async decidir(id, aprovar, resposta = "") {
      const { data, error } = await window.TruckwaySupabase.rpc("decidir_solicitacao_remocao", {
        solicitacao_id: id,
        aprovar: Boolean(aprovar),
        resposta: String(resposta || "").trim(),
      });
      if (error) throw new Error(mensagemErroBanco(error, "Não foi possível analisar o pedido."));
      return data === true;
    },

    assinarAoVivo(aoMudar) {
      return window.TruckwaySupabase
        .channel("solicitacoes-remocao-admin")
        .on("postgres_changes", { event: "*", schema: "public", table: "solicitacoes_remocao" }, aoMudar)
        .subscribe();
    },
  };
})();
