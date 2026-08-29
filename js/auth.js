// Autenticação e perfil usando Supabase Auth + tabela public.perfis.
(function () {
  let usuarioAtual = null;

  function erroConfiguracao() { return window.TruckwaySupabaseErro || "Não foi possível iniciar a conexão com o Supabase."; }
  function mensagemErro(erro, padrao) { return erro?.message || padrao; }

  function obterIniciais(nome) {
    const partes = String(nome || "Motorista").trim().split(/\s+/).filter(Boolean);
    if (!partes.length) return "TW";
    if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase();
    return `${partes[0][0]}${partes[partes.length - 1][0]}`.toUpperCase();
  }

  const CATEGORIAS_VEICULO = new Set([
    "caminhao_3_4", "toco_2e", "trucado_3e", "carreta_4e",
    "carreta_5e", "carreta_6e", "bitrem_7e", "rodotrem_9e",
  ]);
  const CATEGORIAS_ANTIGAS = {
    mini: "caminhao_3_4", vuc: "caminhao_3_4", toco: "toco_2e", truck: "trucado_3e",
    carreta: "carreta_5e", bitrem: "bitrem_7e", rodotrem: "rodotrem_9e",
  };

  function normalizarCategoriaVeiculo(categoria) {
    const valor = String(categoria || "").trim().toLowerCase();
    const normalizada = CATEGORIAS_ANTIGAS[valor] || valor;
    return CATEGORIAS_VEICULO.has(normalizada) ? normalizada : "toco_2e";
  }

  function converterPerfil(user, perfil) {
    if (!user) return null;
    return {
      id: user.id,
      nome: perfil?.nome || user.user_metadata?.nome || "Motorista",
      usuario: perfil?.usuario || user.user_metadata?.usuario || user.email?.split("@")[0] || "",
      email: user.email || "", telefone: perfil?.telefone || "", empresa: perfil?.empresa || "",
      cnh: perfil?.cnh || "", caminhao: perfil?.caminhao || "", bio: perfil?.bio || "", foto: perfil?.foto || "",
      veiculoCategoria: normalizarCategoriaVeiculo(perfil?.veiculo_categoria),
      perfil: perfil?.perfil || "Motorista", criadoEm: perfil?.criado_em || user.created_at,
      atualizadoEm: perfil?.atualizado_em || user.updated_at,
    };
  }

  async function carregarUsuarioAtual() {
    if (!window.TruckwaySupabase) return null;
    const { data: dadosUsuario, error: erroUsuario } = await window.TruckwaySupabase.auth.getUser();
    if (erroUsuario || !dadosUsuario.user) { usuarioAtual = null; return null; }
    const { data: perfil, error: erroPerfil } = await window.TruckwaySupabase.from("perfis").select("*").eq("id", dadosUsuario.user.id).single();
    if (erroPerfil) console.warn("Não foi possível carregar o perfil:", erroPerfil.message);
    usuarioAtual = converterPerfil(dadosUsuario.user, perfil);
    return usuarioAtual;
  }

  async function entrar(email, senha) {
    if (!window.TruckwaySupabase) return { ok: false, mensagem: erroConfiguracao() };
    const { error } = await window.TruckwaySupabase.auth.signInWithPassword({ email: String(email || "").trim(), password: String(senha || "") });
    if (error) return { ok: false, mensagem: mensagemErro(error, "E-mail ou senha incorretos.") };
    return { ok: true, usuario: await carregarUsuarioAtual() };
  }

  async function cadastrar(dados) {
    if (!window.TruckwaySupabase) return { ok: false, mensagem: erroConfiguracao() };
    const nome = String(dados.nome || "").trim();
    const usuario = String(dados.usuario || "").trim();
    const email = String(dados.email || "").trim();
    const senha = String(dados.senha || "");
    if (!nome || !usuario || !email || !senha) return { ok: false, mensagem: "Preencha todos os campos obrigatórios." };
    if (senha.length < 6) return { ok: false, mensagem: "A senha precisa ter pelo menos 6 caracteres." };
    const { data, error } = await window.TruckwaySupabase.auth.signUp({ email, password: senha, options: { data: { nome, usuario } } });
    if (error) return { ok: false, mensagem: mensagemErro(error, "Não foi possível criar a conta.") };
    if (!data.session) return { ok: true, precisaConfirmarEmail: true };
    return { ok: true, usuario: await carregarUsuarioAtual() };
  }

  async function atualizarUsuario(id, dados) {
    if (!window.TruckwaySupabase) return { ok: false, mensagem: erroConfiguracao() };
    const user = await carregarUsuarioAtual();
    if (!user || user.id !== id) return { ok: false, mensagem: "Sua sessão expirou. Entre novamente." };
    const veiculoCategoria = normalizarCategoriaVeiculo(dados.veiculoCategoria);
    const camposPerfil = {
      nome: String(dados.nome || "").trim(), usuario: String(dados.usuario || "").trim(),
      telefone: String(dados.telefone || "").trim(), empresa: String(dados.empresa || "").trim(),
      cnh: String(dados.cnh || "").trim(), caminhao: String(dados.caminhao || "").trim(),
      veiculo_categoria: veiculoCategoria,
      bio: String(dados.bio || "").trim(), foto: String(dados.foto || ""),
    };
    if (!camposPerfil.nome || !camposPerfil.usuario) return { ok: false, mensagem: "Nome e usuário são obrigatórios." };
    const { error: erroPerfil } = await window.TruckwaySupabase.from("perfis").update(camposPerfil).eq("id", user.id);
    if (erroPerfil) return { ok: false, mensagem: mensagemErro(erroPerfil, "Não foi possível atualizar o perfil.") };

    const alteracoesAuth = { data: { nome: camposPerfil.nome, usuario: camposPerfil.usuario } };
    const novoEmail = String(dados.email || "").trim();
    const novaSenha = String(dados.senha || "");
    if (novaSenha && novaSenha.length < 6) return { ok: false, mensagem: "A nova senha precisa ter pelo menos 6 caracteres." };
    if (novoEmail && novoEmail !== user.email) alteracoesAuth.email = novoEmail;
    if (novaSenha) {
      alteracoesAuth.password = novaSenha;
    }
    const { error: erroAuth } = await window.TruckwaySupabase.auth.updateUser(alteracoesAuth);
    if (erroAuth) return { ok: false, mensagem: mensagemErro(erroAuth, "Perfil salvo, mas não foi possível atualizar os dados de acesso.") };
    return { ok: true, usuario: await carregarUsuarioAtual() };
  }

  async function sair() {
    usuarioAtual = null;
    if (window.TruckwaySupabase) await window.TruckwaySupabase.auth.signOut();
  }

  async function exigirLogin() {
    const usuario = await carregarUsuarioAtual();
    if (!usuario) { window.location.href = "login.html"; return null; }
    return usuario;
  }

  async function sincronizarCabecalho() {
    const usuario = await carregarUsuarioAtual();
    const avatar = document.querySelector(".botao-perfil__avatar");
    const nome = document.querySelector(".botao-perfil__texto strong");
    const status = document.querySelector(".botao-perfil__texto small");
    const linkPerfil = document.getElementById("linkPerfil");
    const linkLogin = document.getElementById("linkLogin");
    const logoutBtn = document.getElementById("logoutBtn");
    if (!avatar || !nome || !status) return;
    if (!usuario) {
      avatar.replaceChildren(); avatar.textContent = "TW"; nome.textContent = "Visitante"; status.textContent = "Entrar";
      if (linkPerfil) linkPerfil.style.display = "none";
      if (linkLogin) linkLogin.style.display = "";
      if (logoutBtn) logoutBtn.style.display = "none";
      return;
    }
    avatar.replaceChildren();
    if (usuario.foto) {
      const imagem = document.createElement("img");
      imagem.src = usuario.foto;
      imagem.alt = "";
      imagem.addEventListener("error", () => { avatar.replaceChildren(); avatar.textContent = obterIniciais(usuario.nome); }, { once: true });
      avatar.appendChild(imagem);
    } else {
      avatar.textContent = obterIniciais(usuario.nome);
    }
    nome.textContent = usuario.nome; status.textContent = usuario.perfil;
    if (linkPerfil) linkPerfil.style.display = "";
    if (linkLogin) linkLogin.style.display = "none";
    if (logoutBtn) logoutBtn.style.display = "";
  }

  window.TruckwayAuth = { entrar, cadastrar, sair, obterUsuarioAtual: () => usuarioAtual, carregarUsuarioAtual, atualizarUsuario, obterIniciais, exigirLogin, sincronizarCabecalho };
  document.addEventListener("DOMContentLoaded", () => { void sincronizarCabecalho(); });
})();
