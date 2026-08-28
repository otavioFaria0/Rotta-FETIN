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

  function transformarEmFeature(registro) {
    return {
      type: "Feature",
      id: registro.id,
      geometry: registro.geometry,
      properties: { ...(registro.properties || {}), via_bloqueada: true },
    };
  }

  window.BloqueiosDB = {
    async listar() {
      const { data, error } = await window.TruckwaySupabase
        .from("bloqueios")
        .select("id, geometry, properties, criado_em")
        .eq("ativo", true)
        .order("criado_em", { ascending: true });
      if (error) throw error;
      return (data || []).map(transformarEmFeature);
    },

    async adicionar(feature) {
      const { data: sessao, error: erroSessao } = await window.TruckwaySupabase.auth.getUser();
      if (erroSessao) throw erroSessao;
      if (!sessao.user) throw new Error("Faça login para cadastrar um bloqueio.");

      const { data, error } = await window.TruckwaySupabase
        .from("bloqueios")
        .insert({
          geometry: feature.geometry,
          properties: feature.properties || {},
          criado_por: sessao.user.id,
        })
        .select("id, geometry, properties")
        .single();
      if (error) throw error;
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
})();
