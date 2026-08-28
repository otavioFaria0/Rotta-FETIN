// ============================================================
//  config.js — Truckway
//  Ponto único de configuração da aplicação.
//  Coloque aqui suas chaves de API e parâmetros globais.
// ============================================================

const Config = {

  // Supabase — preencha com os valores de Connect > App framework > JavaScript.
  // A chave publicável pode ser usada no navegador; nunca coloque aqui a
  // service_role ou qualquer chave sb_secret.
  SUPABASE_URL: "https://gwwdtjwbrirxmmeqpglr.supabase.co",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_2e0DiKB_PQkvBZNBfnhq0w_W_rFyQOH",

  // ── Nominatim (Geocoding) ───────────────────────────────
  //  Serviço público de geocoding OpenStreetMap
  //  Sem limite de requisições com respeito ao rate limit
  NOMINATIM_URL: "https://nominatim.openstreetmap.org",

  // ── OpenRouteService ────────────────────────────────────
  //  Conta gratuita em: https://openrouteservice.org
  //  Limite gratuito: 2.000 requisições/dia — suficiente para o MVP
  // A chave de rotas fica somente no servidor (Environment Variable ORS_API_KEY
  // no Vercel). Nunca a inclua neste arquivo público.
  ORS_API_KEY: "",
  ORS_PROXY_URL: "/api/ors",
  ORS_BASE_URL: "https://api.openrouteservice.org",
  ORS_PERFIL: "driving-hgv",  // Heavy Goods Vehicle para restrições de peso/altura

};

window.Config = Config;
