// Tema único: preserva a chave existente do Mapa e da Rota.
(function () {
  const CHAVE_TEMA = 'truckway_tema_mapa';
  const CHAVE_LEGADA = 'Tema';

  function lerModoEscuro() {
    try {
      const temaMapa = localStorage.getItem(CHAVE_TEMA);
      if (temaMapa === 'noite' || temaMapa === 'dia') return temaMapa === 'noite';
      const temaLegado = localStorage.getItem(CHAVE_LEGADA);
      if (temaLegado === 'Escuro' || temaLegado === 'Claro') return temaLegado === 'Escuro';
    } catch (_) { /* localStorage indisponível */ }
    return false;
  }

  function atualizarBotoes(escuro) {
    document.querySelectorAll('[data-acao-tema]').forEach((botao) => {
      botao.textContent = escuro ? '☀' : '☾';
      botao.setAttribute('aria-pressed', String(escuro));
      botao.setAttribute('aria-label', escuro ? 'Ativar modo claro' : 'Ativar modo escuro');
      botao.title = escuro ? 'Ativar modo claro' : 'Ativar modo escuro';
    });
  }

  function aplicarTema(escuro, notificar = true) {
    const modoEscuro = Boolean(escuro);
    document.documentElement.classList.toggle('dark-mode', modoEscuro);
    document.body?.classList.toggle('dark-mode', modoEscuro);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', modoEscuro ? '#0f172a' : '#0c61eb');
    atualizarBotoes(modoEscuro);
    if (notificar) window.dispatchEvent(new CustomEvent('truckway:tema:changed', { detail: { escuro: modoEscuro } }));
  }

  function definirTema(escuro) {
    const modoEscuro = Boolean(escuro);
    try {
      localStorage.setItem(CHAVE_TEMA, modoEscuro ? 'noite' : 'dia');
      localStorage.setItem(CHAVE_LEGADA, modoEscuro ? 'Escuro' : 'Claro');
    } catch (_) { /* ainda aplica o tema nesta sessão */ }
    aplicarTema(modoEscuro);
  }

  function alternarTema() { definirTema(!lerModoEscuro()); }

  window.TruckwayTema = { modoEscuro: lerModoEscuro, aplicar: aplicarTema, definir: definirTema, alternar: alternarTema };
  window.alternarTema = alternarTema;
  aplicarTema(lerModoEscuro(), false);

  document.addEventListener('DOMContentLoaded', () => {
    atualizarBotoes(lerModoEscuro());
    document.querySelectorAll('[data-acao-tema]').forEach((botao) => botao.addEventListener('click', alternarTema));
  });

  window.addEventListener('storage', (evento) => {
    if (evento.key === CHAVE_TEMA || evento.key === CHAVE_LEGADA) aplicarTema(lerModoEscuro());
  });
})();
