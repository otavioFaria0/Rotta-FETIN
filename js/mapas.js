// ============================================================
//  mapas.js — Rotta  (versão melhorada)
//  Melhorias implementadas:
//    • watchPosition() para rastreamento em tempo real
//    • Ícone do caminhão rotaciona com base no heading
//    • Rerouting automático se desviar mais de 80m da rota
//    • Modo noturno automático (após 18h) ou manual
//    • Alerta de POIs próximos durante navegação ativa
// ============================================================

(function () {

  // ─────────────────────────────────────────
  //  Estado interno
  // ─────────────────────────────────────────
  let _mapa          = null;
  let _camadaPOI     = null;
  let _camadaPOIDetalhes = null;
  let _pontoMapaPendente = null;
  let _camadaBloqueios = null; // camada para vias bloqueadas
  let _camadaRotaExterna = null; // camada para desenhar rota vinda da aba Rota
  let _bloqueios = [];        // array de features GeoJSON (LineString/Polygon)
  let _mapaPreview   = null;
  let _drawBloqueioPendente = false;
  let _mapaProntoPromise = null;
  let _mapaProntoResolve = null;
  let _mapaPronto = false;
  let _watchId       = null;          // ID do watchPosition
  let _markerUsuario = null;          // marker do caminhão (atualizado em tempo real)
  let _posicaoAtual  = null;          // { lat, lon } mais recente
  let _modoNoturno   = false;
  let _alertadosPOI  = new Set();     // IDs de POIs já alertados nesta sessão
  let _layerTile     = null;          // referência à camada de tiles
  let _desenhoBloqueio = null;
  let _canalBloqueios = null;
  let _canalPreferenciasBloqueios = null;
  let _assinaturaBloqueiosDesenhados = null;
  let _versaoBloqueios = 0;
  let _sequenciaSincronizacaoBloqueios = 0;
  let _filaMutacoesBloqueios = Promise.resolve();

  const COORDS_PADRAO = [-22.2568, -45.7036]; // Inatel

  const CHAVE_TEMA_MAPA = 'rotta_tema_mapa';

  // O mesmo basemap é usado nos dois temas. No modo noturno, apenas o painel
  // de tiles recebe um filtro CSS; marcadores, rotas e controles preservam as
  // cores originais. Isso evita depender dos tiles raster antigos da CARTO,
  // que passaram a exigir uma chave de API.
  const TILES_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
  const TILES_ATTRIBUTION = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
  const ZOOM_MIN_BLOQUEIOS = 12;
  const ZOOM_MIN_POSTOS_BALANCAS = 10;
  const ZOOM_MIN_RESTAURANTES_HOSPEDAGENS = 13;
  const PANE_ROTA = 'rotta-rota';
  const PANE_BLOQUEIOS = 'rotta-bloqueios';
  const CAUSAS_BLOQUEIO = window.RottaCausasBloqueio || Object.freeze({
    rua_estreita: 'Rua estreita', fiacao_baixa: 'Fiação baixa', curva_fechada: 'Curva fechada',
    ponte_baixa: 'Ponte ou viaduto baixo', limite_peso: 'Limite de peso', obra: 'Obra na via',
    alagamento: 'Alagamento', deslizamento: 'Deslizamento', acidente: 'Acidente',
    arvore_caida: 'Árvore caída', pavimento_intransitavel: 'Pavimento intransitável',
    restricao_caminhoes: 'Restrição para caminhões', outro: 'Outro impedimento',
  });

  function _rotuloCausa(causa) { return CAUSAS_BLOQUEIO[causa] || CAUSAS_BLOQUEIO.outro; }

  function _formatarDataHora(valor) {
    if (!valor) return 'Data não informada';
    const data = new Date(valor);
    if (Number.isNaN(data.getTime())) return 'Data não informada';
    return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(data);
  }

  function _configurarPanesDoMapa() {
    if (!_mapa) return;
    const paneRota = _mapa.getPane(PANE_ROTA) || _mapa.createPane(PANE_ROTA);
    const paneBloqueios = _mapa.getPane(PANE_BLOQUEIOS) || _mapa.createPane(PANE_BLOQUEIOS);
    paneRota.style.zIndex = '430';
    paneBloqueios.style.zIndex = '460';
  }

  function _atualizarVisibilidadeBloqueios() {
    if (!_mapa || !_camadaBloqueios) return;
    const deveExibir = _mapa.getZoom() >= ZOOM_MIN_BLOQUEIOS;
    const estaExibindo = _mapa.hasLayer(_camadaBloqueios);
    if (deveExibir && !estaExibindo) _camadaBloqueios.addTo(_mapa);
    if (!deveExibir && estaExibindo) _mapa.removeLayer(_camadaBloqueios);
  }

  function _criarCamposCausa(prefixo = 'bloqueio') {
    const container = document.createElement('div');
    container.className = 'bloqueio-campos';
    const labelCausa = document.createElement('label');
    labelCausa.setAttribute('for', `${prefixo}-causa`);
    labelCausa.textContent = 'Causa do bloqueio';
    const select = document.createElement('select');
    select.id = `${prefixo}-causa`; select.required = true;
    const placeholder = document.createElement('option');
    placeholder.value = ''; placeholder.textContent = 'Selecione uma causa'; placeholder.disabled = true; placeholder.selected = true;
    select.appendChild(placeholder);
    Object.entries(CAUSAS_BLOQUEIO).forEach(([valor, rotulo]) => {
      const option = document.createElement('option'); option.value = valor; option.textContent = rotulo; select.appendChild(option);
    });
    const labelVeiculo = document.createElement('label');
    labelVeiculo.setAttribute('for', `${prefixo}-veiculo`);
    labelVeiculo.textContent = 'Veículo que encontrou o impedimento';
    const veiculo = document.createElement('select');
    veiculo.id = `${prefixo}-veiculo`; veiculo.required = true;
    const catalogoVeiculos = window.RottaVeiculos?.catalogo || {};
    Object.entries(catalogoVeiculos).forEach(([categoria, dados]) => {
      const option = document.createElement('option');
      option.value = categoria;
      option.textContent = `${dados.rotulo} — ${dados.resumo}`;
      veiculo.appendChild(option);
    });
    veiculo.value = window.RottaVeiculos?.obter?.() || 'toco_2e';
    labelVeiculo.appendChild(veiculo);
    const labelObservacao = document.createElement('label');
    labelObservacao.setAttribute('for', `${prefixo}-observacao`);
    labelObservacao.textContent = 'Observação (opcional)';
    const observacao = document.createElement('textarea');
    observacao.id = `${prefixo}-observacao`; observacao.maxLength = 300; observacao.rows = 2;
    observacao.placeholder = 'Ex.: acesso impossível para carreta longa';
    labelCausa.appendChild(select); labelObservacao.appendChild(observacao);
    container.append(labelCausa, labelVeiculo, labelObservacao);
    return { container, select, veiculo, observacao };
  }

  // ══════════════════════════════════════════
  //  CICLO DE VIDA DO MAPA
  // ══════════════════════════════════════════

  function _destruirMapa() {
    _pararRastreamento();
    if (_mapa) {
      _mapa.remove();
      _mapa          = null;
      _camadaPOI     = null;
      _camadaPOIDetalhes = null;
      _camadaBloqueios = null;
      _assinaturaBloqueiosDesenhados = null;
      _camadaRotaExterna = null;
      _markerUsuario = null;
      _layerTile     = null;
    }
  }

  function _destruirMapaPreview() {
    if (_mapaPreview) {
      _mapaPreview.remove();
      _mapaPreview = null;
    }
  }

  // ── Preview (tela inicial) ──────────────────

  function _criarMapaPreview(coords) {
    const preview = document.getElementById('inicio-mapa-preview');
    if (!preview) return;
    _destruirMapaPreview();

    _mapaPreview = L.map('inicio-mapa-preview', {
      zoomControl: false, attributionControl: true,
      dragging: false, scrollWheelZoom: false,
      doubleClickZoom: false, boxZoom: false,
      touchZoom: false, keyboard: false, tap: false,
    }).setView(coords, 12);

    L.tileLayer(TILES_URL, { attribution: TILES_ATTRIBUTION, maxZoom: 19 }).addTo(_mapaPreview);
    L.circle(coords, { radius: 300, color: '#0c61eb', fillColor: 'rgba(12,97,235,0.18)', weight: 2 }).addTo(_mapaPreview);
    setTimeout(() => { if (_mapaPreview) _mapaPreview.invalidateSize(); }, 200);
  }

  // ── Mapa principal ──────────────────────────

  function _criarMapa(coords, precisao = null) {
    const container = document.getElementById('mapa-container');
    if (!container) return;
    _destruirMapa();

    _mapa = L.map('mapa-container', {
      zoomControl: false,
      attributionControl: true,
    }).setView(coords, 15);

    L.control.zoom({ position: 'bottomright' }).addTo(_mapa);

    _layerTile = L.tileLayer(TILES_URL, {
      attribution: TILES_ATTRIBUTION,
      maxZoom: 19,
    }).addTo(_mapa);
    _configurarPanesDoMapa();

    document.querySelector('.mapa-wrapper')?.classList.toggle('mapa-wrapper--noite', _modoNoturno);

    // Cria marker do usuário
    _markerUsuario = L.marker(coords, { icon: _criarIconeUsuario(null) })
      .addTo(_mapa)
      .bindPopup(_textoPopup(precisao));

    setTimeout(() => { if (_mapa) _mapa.invalidateSize(); }, 200);

    _adicionarPOIs();
    _mapa.on('zoomend', _atualizarVisibilidadePOIs);
    _mapa.on('zoomend', _atualizarVisibilidadeBloqueios);
    _atualizarVisibilidadePOIs();
    _consumirPontoMapaPendente();
    // A carga central começa quando o módulo é aberto. Ao recriar o mapa,
    // apenas desenhe o estado já sincronizado, sem duplicar a consulta/realtime.
    void Promise.resolve(window.RottaBloqueiosProntos).then(() => {
      _desenharBloqueios();
      _desenharRotaExterna({ detail: { estado: window.RottaEstado, preservarViewport: true } });
    });
    _adicionarBotaoModoNoturno();
    _adicionarBotaoCentralizar();
    if (_mapaProntoResolve) {
      _mapaPronto = true;
      window.RottaMapaProntoStatus = true;
      _mapaProntoResolve();
      _mapaProntoResolve = null;
    }
    if (_drawBloqueioPendente) {
      _drawBloqueioPendente = false;
      window.RottaBloqueioPendente = false;
      _exibirToast('Mapa pronto — iniciando modo de desenho.');
      _startDrawBloqueio();
    }
  }

  function _publicarBloqueios() {
    window.RottaBloqueiosGeoJSON = {
      type: 'FeatureCollection',
      features: [..._bloqueios],
    };
  }

  // O Supabase é a persistência; esta função confirma de uma só vez o estado
  // local apenas depois de uma leitura ou mutação remota bem-sucedida.
  function _salvarBloqueios(proximosBloqueios) {
    _bloqueios = _normalizarColecaoBloqueios(proximosBloqueios);
    _versaoBloqueios++;
    _publicarBloqueios();
    return [..._bloqueios];
  }

  function _coordenadaValida(coordenada) {
    return Array.isArray(coordenada) && coordenada.length >= 2 &&
      Number.isFinite(Number(coordenada[0])) && Number.isFinite(Number(coordenada[1]));
  }

  function _normalizarLinha(coordenadas) {
    if (!Array.isArray(coordenadas)) return null;
    const pontos = coordenadas.filter(_coordenadaValida).map(([lon, lat]) => [Number(lon), Number(lat)]);
    return pontos.length >= 2 ? pontos : null;
  }

  function _normalizarAnel(coordenadas) {
    const pontos = _normalizarLinha(coordenadas);
    if (!pontos || pontos.length < 3) return null;
    const primeiro = pontos[0], ultimo = pontos[pontos.length - 1];
    if (primeiro[0] !== ultimo[0] || primeiro[1] !== ultimo[1]) pontos.push([...primeiro]);
    return pontos.length >= 4 ? pontos : null;
  }

  // Salva apenas GeoJSON válido, fechando polígonos automaticamente. Assim não
  // há bloqueios invisíveis ou impossíveis de enviar ao roteador.
  function _normalizarBloqueio(feature) {
    if (!feature) return null;
    const entrada = feature.type === 'Feature' ? feature : { type: 'Feature', geometry: feature };
    const geometry = entrada.geometry;
    if (!geometry?.type) return null;
    let coordinates = null;
    if (geometry.type === 'LineString') {
      coordinates = _normalizarLinha(geometry.coordinates);
      if (!coordinates) return null;
    }
    else if (geometry.type === 'MultiLineString') {
      coordinates = (geometry.coordinates || []).map(_normalizarLinha).filter(Boolean);
      if (!coordinates.length) return null;
    } else if (geometry.type === 'Polygon') {
      coordinates = (geometry.coordinates || []).map(_normalizarAnel).filter(Boolean);
      if (!coordinates.length) return null;
    } else if (geometry.type === 'MultiPolygon') {
      coordinates = (geometry.coordinates || []).map((poligono) => poligono.map(_normalizarAnel).filter(Boolean)).filter((poligono) => poligono.length);
      if (!coordinates.length) return null;
    } else return null;

    return {
      type: 'Feature',
      id: entrada.id !== undefined && entrada.id !== null
        ? String(entrada.id)
        : `bloqueio-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      properties: { ...(entrada.properties || {}), via_bloqueada: true },
      geometry: { type: geometry.type, coordinates },
    };
  }

  function _normalizarColecaoBloqueios(dados) {
    if (!Array.isArray(dados)) return [];
    const ids = new Set();
    const geometrias = new Set();
    const normalizados = [];

    dados.forEach((entrada) => {
      const bloqueio = _normalizarBloqueio(entrada);
      if (!bloqueio) return;
      const id = String(bloqueio.id);
      const geometria = JSON.stringify(bloqueio.geometry);
      if (ids.has(id) || geometrias.has(geometria)) return;
      ids.add(id);
      geometrias.add(geometria);
      normalizados.push(bloqueio);
    });
    return normalizados;
  }

  // Revalida a cópia privada contra a fonte central antes de cada mutação.
  // A checagem de versão impede uma resposta antiga de sobrescrever um commit
  // local mais novo quando o realtime e uma ação do usuário acontecem juntos.
  async function _sincronizarBloqueiosDoBanco() {
    if (!window.BloqueiosDB) {
      throw new Error(window.RottaSupabaseErro || 'Supabase indisponível.');
    }
    const versaoNoInicio = _versaoBloqueios;
    const sequencia = ++_sequenciaSincronizacaoBloqueios;
    const dados = await window.BloqueiosDB.listar();
    if (sequencia !== _sequenciaSincronizacaoBloqueios || versaoNoInicio !== _versaoBloqueios) {
      return [..._bloqueios];
    }
    return _salvarBloqueios(dados);
  }

  function _enfileirarMutacaoBloqueios(mutacao) {
    const executar = () => Promise.resolve().then(mutacao);
    const resultado = _filaMutacoesBloqueios.then(executar, executar);
    _filaMutacoesBloqueios = resultado.then(() => undefined, () => undefined);
    return resultado;
  }

  function _resetMapaProntoPromise() {
    _mapaPronto = false;
    _mapaProntoPromise = new Promise((resolve) => { _mapaProntoResolve = resolve; });
    window.RottaMapaPronto = _mapaProntoPromise;
    window.RottaMapaProntoStatus = false;
  }

  function _aguardarMapaPronto() {
    if (!_mapaProntoPromise) _resetMapaProntoPromise();
    return _mapaProntoPromise;
  }

  async function _carregarBloqueios({ preservarViewport = false } = {}) {
    try {
      await _sincronizarBloqueiosDoBanco();
    } catch (e) {
      console.warn('Não foi possível carregar bloqueios:', e.message || e);
      _publicarBloqueios();
    }
    _desenharBloqueios();
    _emitBloqueiosChanged({ acao: 'sincronizar' });
    // desenhar rota vinda da aba Rota (se existir)
    _desenharRotaExterna({ detail: { estado: window.RottaEstado, preservarViewport } });
    if (!_canalBloqueios && window.BloqueiosDB) {
      try {
        _canalBloqueios = window.BloqueiosDB.assinarAoVivo(() => {
          void _carregarBloqueios({ preservarViewport: true });
        });
      } catch (erro) {
        console.warn('Não foi possível acompanhar bloqueios em tempo real:', erro.message || erro);
      }
    }
    if (!_canalPreferenciasBloqueios && window.BloqueiosDB?.assinarPreferencias) {
      try {
        _canalPreferenciasBloqueios = window.BloqueiosDB.assinarPreferencias(() => {
          void _carregarBloqueios({ preservarViewport: true });
        });
      } catch (erro) {
        console.warn('Não foi possível acompanhar preferências de bloqueio:', erro.message || erro);
      }
    }
  }

  function _desenharBloqueios() {
    if (!_mapa) return;
    if (!_camadaBloqueios) _camadaBloqueios = L.layerGroup();
    _atualizarVisibilidadeBloqueios();
    const assinaturaAtual = `${window.RottaVeiculos?.obter?.() || 'toco_2e'}:${JSON.stringify(_bloqueios)}`;
    // Não recrie camadas idênticas: além do trabalho desnecessário, isso fecha
    // popups e destrói qualquer texto que a pessoa esteja digitando.
    if (_assinaturaBloqueiosDesenhados === assinaturaAtual) {
      _atualizarPainelBloqueios();
      return;
    }
    _assinaturaBloqueiosDesenhados = assinaturaAtual;
    _camadaBloqueios.clearLayers();

    // L.geoJSON renderiza todos os tipos suportados (LineString, MultiLineString,
    // Polygon e MultiPolygon) de maneira consistente. O desenho manual anterior
    // ignorava geometrias válidas e deixava itens aparentarem desaparecer.
    _bloqueios.forEach((feat) => {
      try {
        const ehArea = /Polygon/.test(feat.geometry?.type || '');
        const ignorado = Boolean(feat.properties?.ignorado_pelo_usuario);
        const afetaVeiculo = window.RottaVeiculos?.afetaCategoria?.(feat) !== false;
        const cor = ignorado ? '#64748b' : (afetaVeiculo ? '#dc2626' : '#d97706');
        L.geoJSON(feat, {
          pane: PANE_BLOQUEIOS,
          style: {
            color: cor, weight: ehArea ? 3 : 7, opacity: ignorado || !afetaVeiculo ? 0.68 : 0.95,
            fillColor: cor, fillOpacity: ehArea ? (ignorado || !afetaVeiculo ? 0.12 : 0.24) : 0,
            dashArray: ignorado || !afetaVeiculo ? '8 7' : null,
            lineCap: 'round', lineJoin: 'round',
          },
          onEachFeature: (_, layer) => {
            // O Leaflet pode recriar o DOM do popup. Um elemento novo a cada
            // abertura mantém o listener de remoção confiável.
            layer.bindPopup(() => _criarPopupBloqueio(feat, ehArea, {
              onRemover: (id) => _removerBloqueio(id),
              onIgnorar: (id, valor) => _definirBloqueioIgnorado(id, valor),
              onAtivar: (id, valor) => _definirBloqueioAtivado(id, valor),
              onFechar: () => _mapa?.closePopup(),
            }), { closeButton: true, maxWidth: 310 });
            layer.on('click', () => layer.openPopup());
          },
        }).addTo(_camadaBloqueios);
      } catch (e) { console.warn('Erro desenhando bloqueio', e); }
    });
    _atualizarPainelBloqueios();
  }

  function _criarPopupBloqueio(bloqueio, ehArea, opcoes = {}) {
    const popup = document.createElement('div');
    popup.className = 'popup-bloqueio';
    // Controles dentro do popup não podem disparar o clique do mapa ao trocar
    // o botão pelo formulário ou ao focar o campo de texto.
    if (typeof L !== 'undefined' && L.DomEvent) {
      L.DomEvent.disableClickPropagation(popup);
      L.DomEvent.disableScrollPropagation(popup);
    }
    const titulo = document.createElement('strong');
    titulo.textContent = ehArea ? 'Área bloqueada' : 'Via bloqueada';
    const propriedades = bloqueio?.properties || {};
    const veiculoAtual = window.RottaVeiculos?.obter?.() || 'toco_2e';
    const ignorado = Boolean(propriedades.ignorado_pelo_usuario);
    const ativado = Boolean(propriedades.ativado_pelo_usuario);
    const afetaNaturalmente = window.RottaVeiculos?.afetaNaturalmente?.(bloqueio, veiculoAtual) !== false;
    const afetaVeiculo = window.RottaVeiculos?.afetaCategoria?.(bloqueio, veiculoAtual) !== false;
    const statusPessoal = ignorado
      ? 'Ignorado por você — não altera suas rotas'
      : (ativado
        ? 'Ativado por você — suas rotas desviam deste local'
        : (afetaVeiculo
        ? `Ativo para ${window.RottaVeiculos?.rotulo?.(veiculoAtual) || veiculoAtual}`
        : `${window.RottaVeiculos?.rotulo?.(veiculoAtual) || veiculoAtual} está liberado para passar`));
    const detalhes = document.createElement('dl'); detalhes.className = 'popup-bloqueio__detalhes';
    [
      ['Causa', _rotuloCausa(propriedades.causa)],
      ['Veículo', window.RottaVeiculos?.rotulo?.(propriedades.veiculo_categoria) || 'Não informado'],
      ['Para você', statusPessoal],
      ['Adicionado por', propriedades.autor_exibicao || `@${propriedades.autor_usuario || 'usuário***'}`],
      ['Data e hora', _formatarDataHora(propriedades.criado_em)],
    ].forEach(([termo, valor]) => {
      const linha = document.createElement('div'); const dt = document.createElement('dt'); const dd = document.createElement('dd');
      dt.textContent = termo; dd.textContent = valor; linha.append(dt, dd); detalhes.appendChild(linha);
    });
    popup.append(titulo, detalhes);
    if (propriedades.observacao) {
      const observacao = document.createElement('p'); observacao.className = 'popup-bloqueio__observacao';
      observacao.textContent = propriedades.observacao; popup.appendChild(observacao);
    }

    const acoes = document.createElement('div'); acoes.className = 'popup-bloqueio__acoes';
    const carregando = document.createElement('span'); carregando.textContent = 'Verificando permissões…'; acoes.appendChild(carregando);
    popup.appendChild(acoes);

    void (async () => {
      try {
        const acesso = await window.SolicitacoesRemocaoDB?.podeRemover(bloqueio);
        acoes.replaceChildren();
        if (!acesso?.autenticado) {
          const entrar = document.createElement('button'); entrar.type = 'button'; entrar.className = 'popup-bloqueio__solicitar';
          entrar.textContent = 'Entrar para personalizar ou pedir remoção';
          entrar.addEventListener('click', () => { window.location.href = 'paginas/login.html'; });
          acoes.appendChild(entrar); return;
        }
        const botoesPadrao = [];
        const mostrarBotoesPadrao = () => acoes.replaceChildren(...botoesPadrao);

        if (acesso.podeRemover) {
          const remover = document.createElement('button'); remover.type = 'button'; remover.className = 'popup-bloqueio__remover';
          remover.textContent = acesso.admin && acesso.usuario?.id !== propriedades.criado_por ? 'Remover como Admin' : 'Remover bloqueio';
          remover.addEventListener('click', async (evento) => {
            evento.preventDefault(); evento.stopPropagation(); remover.disabled = true;
            const removido = await (opcoes.onRemover || _removerBloqueio)(bloqueio.id);
            if (removido) opcoes.onFechar?.(); else remover.disabled = false;
          });
          botoesPadrao.push(remover);
        }

        if (acesso.ignorado) {
          const restaurar = document.createElement('button');
          restaurar.type = 'button'; restaurar.className = 'popup-bloqueio__reativar';
          restaurar.textContent = 'Restaurar regra da categoria';
          restaurar.addEventListener('click', async (evento) => {
            evento.preventDefault(); evento.stopPropagation(); restaurar.disabled = true;
            const atualizado = await (opcoes.onIgnorar || _definirBloqueioIgnorado)(bloqueio.id, false);
            if (atualizado) opcoes.onFechar?.(); else restaurar.disabled = false;
          });
          botoesPadrao.push(restaurar);
        } else if (acesso.ativado || !afetaNaturalmente) {
          const ativar = document.createElement('button');
          ativar.type = 'button';
          ativar.className = acesso.ativado ? 'popup-bloqueio__liberar' : 'popup-bloqueio__ativar';
          ativar.textContent = acesso.ativado ? 'Voltar a liberar para meu veículo' : 'Ativar para minhas rotas';
          ativar.addEventListener('click', async (evento) => {
            evento.preventDefault(); evento.stopPropagation(); ativar.disabled = true;
            const atualizado = await (opcoes.onAtivar || _definirBloqueioAtivado)(bloqueio.id, !acesso.ativado);
            if (atualizado) opcoes.onFechar?.(); else ativar.disabled = false;
          });
          botoesPadrao.push(ativar);
        } else if (!acesso.ehAutor) {
          const ignorar = document.createElement('button');
          ignorar.type = 'button'; ignorar.className = 'popup-bloqueio__ignorar';
          ignorar.textContent = 'Ignorar para minhas rotas';
          ignorar.addEventListener('click', async (evento) => {
            evento.preventDefault(); evento.stopPropagation(); ignorar.disabled = true;
            const atualizado = await (opcoes.onIgnorar || _definirBloqueioIgnorado)(bloqueio.id, true);
            if (atualizado) opcoes.onFechar?.(); else ignorar.disabled = false;
          });
          botoesPadrao.push(ignorar);
        }

        if (!acesso.podeRemover) {
          const solicitar = document.createElement('button'); solicitar.type = 'button'; solicitar.className = 'popup-bloqueio__solicitar';
          solicitar.textContent = 'Solicitar remoção';
          solicitar.addEventListener('click', (evento) => {
          evento.preventDefault(); evento.stopPropagation();
          const formulario = document.createElement('form'); formulario.className = 'popup-bloqueio__form-remocao';
          const label = document.createElement('label'); label.textContent = 'Por que este bloqueio deve ser removido?';
          const motivo = document.createElement('textarea'); motivo.required = true; motivo.minLength = 10; motivo.maxLength = 500; motivo.rows = 3;
          motivo.placeholder = 'Explique o que mudou no local…'; label.appendChild(motivo);
          const feedback = document.createElement('span'); feedback.className = 'popup-bloqueio__feedback'; feedback.setAttribute('aria-live', 'polite');
          const botoes = document.createElement('div');
          const enviar = document.createElement('button'); enviar.type = 'submit'; enviar.textContent = 'Enviar pedido';
          const cancelar = document.createElement('button'); cancelar.type = 'button'; cancelar.textContent = 'Cancelar';
          cancelar.addEventListener('click', (eventoCancelar) => {
            eventoCancelar.preventDefault(); eventoCancelar.stopPropagation();
            mostrarBotoesPadrao();
          });
          botoes.append(enviar, cancelar); formulario.append(label, feedback, botoes); acoes.replaceChildren(formulario); motivo.focus();
          formulario.addEventListener('submit', async (evento) => {
            evento.preventDefault(); evento.stopPropagation(); enviar.disabled = true; cancelar.disabled = true; feedback.textContent = 'Enviando…';
            try {
              await window.SolicitacoesRemocaoDB.solicitar(bloqueio.id, motivo.value);
              const sucesso = document.createElement('span'); sucesso.className = 'popup-bloqueio__sucesso';
              sucesso.textContent = 'Pedido enviado ao administrador.'; acoes.replaceChildren(sucesso);
              window.dispatchEvent(new CustomEvent('rotta:solicitacao-remocao', { detail: { bloqueioId: bloqueio.id } }));
            } catch (erro) {
              feedback.textContent = erro.message || 'Não foi possível enviar o pedido.'; enviar.disabled = false; cancelar.disabled = false;
            }
          });
          });
          botoesPadrao.push(solicitar);
        }
        mostrarBotoesPadrao();
      } catch (erro) {
        carregando.textContent = erro.message || 'Não foi possível verificar as permissões.';
      }
    })();
    return popup;
  }

  // Adiciona um bloqueio (feature GeoJSON) e redesenha
  function _adicionarBloqueio(feature) {
    return _enfileirarMutacaoBloqueios(async () => {
      const bloqueio = _normalizarBloqueio(feature);
      let bloqueioConfirmado = null;
      if (!bloqueio) {
        _exibirToast('Bloqueio inválido: marque ao menos dois pontos na via ou uma área fechada.');
        return false;
      }
      try {
        await _sincronizarBloqueiosDoBanco();
        const candidatos = _normalizarColecaoBloqueios([..._bloqueios, bloqueio]);
        if (candidatos.length === _bloqueios.length) {
          _exibirToast('Este bloqueio já está marcado.');
          return false;
        }

        const bloqueioSalvo = _normalizarBloqueio(await window.BloqueiosDB.adicionar(bloqueio));
        if (!bloqueioSalvo) throw new Error('O banco retornou um bloqueio inválido.');
        _salvarBloqueios([..._bloqueios, bloqueioSalvo]);
        bloqueioConfirmado = bloqueioSalvo;
      } catch (erro) {
        console.warn('Não foi possível adicionar bloqueio:', erro);
        _exibirToast(erro.message || 'Não foi possível salvar o bloqueio.');
        return false;
      }
      _desenharBloqueios();
      _exibirToast('Bloqueio adicionado.');
      try { _emitBloqueiosChanged({ acao: 'adicionar', bloqueioId: bloqueioConfirmado.id }); } catch (e) {}
      return true;
    });
  }

  function _removerBloqueio(idOuIndice) {
    return _enfileirarMutacaoBloqueios(async () => {
      try {
        await _sincronizarBloqueiosDoBanco();
      } catch (erro) {
        console.warn('Não foi possível sincronizar bloqueios antes da remoção:', erro);
        _exibirToast(erro.message || 'Não foi possível atualizar os bloqueios.');
        return false;
      }

      const indice = typeof idOuIndice === 'number'
        ? idOuIndice
        : _bloqueios.findIndex((bloqueio) => String(bloqueio.id) === String(idOuIndice));
      if (indice < 0 || indice >= _bloqueios.length) return false;
      const removido = _bloqueios[indice];

      try {
        await window.BloqueiosDB.remover(removido.id);
        _salvarBloqueios(_bloqueios.filter((bloqueio) => String(bloqueio.id) !== String(removido.id)));
      } catch (erro) {
        console.warn('Não foi possível remover bloqueio:', erro);
        _exibirToast(erro.message || 'Você não pode remover este bloqueio.');
        return false;
      }
      _desenharBloqueios();
      _exibirToast('Bloqueio removido.');
      try { _emitBloqueiosChanged({ acao: 'remover', bloqueioId: removido.id }); } catch (e) {}
      return true;
    });
  }

  async function _definirPreferenciaBloqueio(id, preferencia) {
    const bloqueio = _bloqueios.find((item) => String(item.id) === String(id));
    if (!bloqueio || !window.BloqueiosDB?.definirPreferencia) return false;
    const valor = ['ignorado', 'ativado'].includes(preferencia) ? preferencia : 'padrao';
    try {
      await window.BloqueiosDB.definirPreferencia(bloqueio.id, valor);
      _salvarBloqueios(_bloqueios.map((item) => String(item.id) === String(bloqueio.id)
        ? { ...item, properties: {
          ...item.properties,
          ignorado_pelo_usuario: valor === 'ignorado',
          ativado_pelo_usuario: valor === 'ativado',
        } }
        : item));
      _desenharBloqueios();
      _emitBloqueiosChanged({ acao: `preferencia-${valor}`, bloqueioId: bloqueio.id });
      const mensagens = {
        ignorado: 'Bloqueio ignorado somente nas suas rotas.',
        ativado: 'Bloqueio ativado somente nas suas rotas.',
        padrao: 'Regra da categoria restaurada para este bloqueio.',
      };
      _exibirToast(mensagens[valor]);
      return true;
    } catch (erro) {
      console.warn('Não foi possível alterar a preferência do bloqueio:', erro);
      _exibirToast(erro.message || 'Não foi possível atualizar o bloqueio.');
      return false;
    }
  }

  function _definirBloqueioIgnorado(id, ignorado) {
    return _definirPreferenciaBloqueio(id, ignorado ? 'ignorado' : 'padrao');
  }

  function _definirBloqueioAtivado(id, ativado) {
    return _definirPreferenciaBloqueio(id, ativado ? 'ativado' : 'padrao');
  }

  // Inicia uma sessão única de desenho, com prévia e desfazer de pontos.
  function _startDrawBloqueio() {
    if (!_mapa) {
      _drawBloqueioPendente = true;
      window.RottaBloqueioPendente = true;
      _exibirToast('Aguarde o mapa carregar para iniciar o desenho...');
      return;
    }

    _desenhoBloqueio?.cancelar(false);
    const wrapper = document.querySelector('.mapa-wrapper') || document.body;
    const pontos = [];
    const camadaPrevia = L.layerGroup().addTo(_mapa);
    const painel = document.createElement('section');
    painel.className = 'mapa-desenho';
    painel.innerHTML = '<strong>Marcar trecho bloqueado</strong><span>Clique sobre a via para adicionar pontos.</span><div class="mapa-desenho__acoes"><button type="button" data-acao="desfazer">Desfazer</button><button type="button" data-acao="salvar" disabled>Salvar</button><button type="button" data-acao="cancelar">Cancelar</button></div>';
    const camposCausa = _criarCamposCausa(`mapa-bloqueio-${Date.now()}`);
    painel.insertBefore(camposCausa.container, painel.querySelector('.mapa-desenho__acoes'));
    wrapper.appendChild(painel);
    const descricao = painel.querySelector('span');
    const desfazer = painel.querySelector('[data-acao="desfazer"]');
    const salvar = painel.querySelector('[data-acao="salvar"]');
    const cancelar = painel.querySelector('[data-acao="cancelar"]');

    function atualizarPrevia() {
      camadaPrevia.clearLayers();
      pontos.forEach((ponto, indice) => L.circleMarker(ponto, { radius: 5, color: '#b91c1c', fillColor: '#fff', fillOpacity: 1, weight: 3 }).bindTooltip(String(indice + 1), { permanent: true, direction: 'top', className: 'mapa-desenho__numero' }).addTo(camadaPrevia));
      if (pontos.length > 1) L.polyline(pontos, { color: '#dc2626', weight: 5, dashArray: '8 8', lineCap: 'round' }).addTo(camadaPrevia);
      descricao.textContent = pontos.length ? `${pontos.length} ponto${pontos.length === 1 ? '' : 's'} marcado${pontos.length === 1 ? '' : 's'} — siga o eixo da via.` : 'Clique sobre a via para adicionar pontos.';
      salvar.disabled = pontos.length < 2 || !camposCausa.select.value || !camposCausa.veiculo.value;
      desfazer.disabled = !pontos.length;
    }
    function onMapClick(e) { pontos.push([e.latlng.lat, e.latlng.lng]); atualizarPrevia(); }
    function encerrar() {
      _mapa?.off('click', onMapClick);
      camadaPrevia.remove(); painel.remove();
      _desenhoBloqueio = null;
    }
    function cancelarDesenho(mostrarMensagem = true) {
      encerrar();
      if (mostrarMensagem) _exibirToast('Desenho cancelado.');
    }
    async function concluir() {
      if (pontos.length < 2 || !camposCausa.select.value || !camposCausa.veiculo.value) return;
      const coords = pontos.map(([lat, lon]) => [lon, lat]);
      salvar.disabled = true;
      const salvo = await _adicionarBloqueio({
        type: 'Feature', geometry: { type: 'LineString', coordinates: coords },
        properties: {
          via_bloqueada: true,
          causa: camposCausa.select.value,
          veiculo_categoria: camposCausa.veiculo.value,
          observacao: camposCausa.observacao.value.trim(),
        },
      });
      if (salvo) encerrar(); else atualizarPrevia();
    }
    _desenhoBloqueio = { cancelar: cancelarDesenho };
    desfazer.addEventListener('click', () => { pontos.pop(); atualizarPrevia(); });
    camposCausa.select.addEventListener('change', atualizarPrevia);
    camposCausa.veiculo.addEventListener('change', atualizarPrevia);
    salvar.addEventListener('click', concluir);
    cancelar.addEventListener('click', () => cancelarDesenho());
    _mapa.on('click', onMapClick);
    atualizarPrevia();
    _exibirToast('Modo de desenho ativo: marque o trecho da via bloqueada.');
  }

  // Expor funções globais para outros módulos
  function _emitBloqueiosChanged(detalhes = {}) {
    try {
      _publicarBloqueios();
    } catch (e) { window.RottaBloqueiosGeoJSON = { type: 'FeatureCollection', features: [] }; }
    try {
      console.log('[Mapa] emitindo rotta:bloqueios:changed', (window.RottaBloqueiosGeoJSON.features || []).length);
      window.dispatchEvent(new CustomEvent('rotta:bloqueios:changed', {
        detail: { geojson: window.RottaBloqueiosGeoJSON, ...detalhes },
      }));
    } catch (e) { /* ambientes antigos podem não suportar CustomEvent bem */ }
  }

  window.RottaAdicionarBloqueio = (feature) => _adicionarBloqueio(feature);

  window.RottaRemoverBloqueio = (idOuIndice) => _removerBloqueio(idOuIndice);
  window.RottaDefinirBloqueioIgnorado = (id, ignorado) => _definirBloqueioIgnorado(id, ignorado);
  window.RottaDefinirBloqueioAtivado = (id, ativado) => _definirBloqueioAtivado(id, ativado);
  window.RottaObterBloqueios = () => [..._bloqueios];
  window.RottaStartDrawBloqueio = () => _startDrawBloqueio();
  window.RottaCriarPopupBloqueio = (bloqueio, ehArea, opcoes) => _criarPopupBloqueio(bloqueio, ehArea, opcoes);
  window.RottaCriarCamposCausa = (prefixo) => _criarCamposCausa(prefixo);
  window.RottaRotuloCausa = _rotuloCausa;
  window.RottaMostrarBloqueioNoMapa = _mostrarBloqueioNoMapa;
  window.addEventListener('rotta:veiculo:changed', () => {
    _assinaturaBloqueiosDesenhados = null;
    _desenharBloqueios();
    _atualizarPainelBloqueios();
  });
  void window.RottaVeiculos?.carregarDaConta?.();
  _publicarBloqueios();
  window.RottaBloqueiosProntos = _carregarBloqueios({ preservarViewport: true });
  _resetMapaProntoPromise();

  // ══════════════════════════════════════════
  //  ÍCONE DO CAMINHÃO (rotaciona com heading)
  // ══════════════════════════════════════════

  function _criarIconeUsuario(heading) {
    const rotacao = (heading !== null && heading !== undefined) ? heading : 0;
    const temHeading = heading !== null && heading !== undefined;

    return L.divIcon({
      className: '',
      html: `
        <div class="pin-usuario" style="transform: rotate(${rotacao}deg)">
          <div class="pin-usuario__pulso"></div>
          ${temHeading
            ? `<div class="pin-usuario__caminhao">🚛</div>`
            : `<div class="pin-usuario__ponto"></div>`
          }
        </div>`,
      iconSize:   [40, 40],
      iconAnchor: [20, 20],
    });
  }

  function _textoPopup(precisao) {
    return precisao !== null
      ? `<b>Você está aqui</b><br><small>Precisão: ~${Math.round(precisao)} m</small>`
      : `<b>Rotta</b><br><small>Inatel — Santa Rita do Sapucaí</small>`;
  }

  // ══════════════════════════════════════════
  //  GEOLOCALIZAÇÃO EM TEMPO REAL
  // ══════════════════════════════════════════

  function _inicializarComGeolocalizacao() {
    if (!document.getElementById('mapa-container')) return;

    if (!navigator.geolocation) {
      _criarMapa(COORDS_PADRAO);
      return;
    }

    _mostrarCarregando(true);

    // Primeiro fix rápido para montar o mapa imediatamente
    navigator.geolocation.getCurrentPosition(
      ({ coords: { latitude, longitude, accuracy } }) => {
        _mostrarCarregando(false);
        _posicaoAtual = { lat: latitude, lon: longitude };
        _criarMapa([latitude, longitude], accuracy);

        // Depois ativa o rastreamento contínuo
        _iniciarRastreamento();
      },
      () => {
        _mostrarCarregando(false);
        _criarMapa(COORDS_PADRAO);
        _iniciarRastreamento(); // tenta mesmo assim
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 }
    );
  }

  function _iniciarRastreamento() {
    if (_watchId !== null) return; // já está rodando

    _watchId = navigator.geolocation.watchPosition(
      ({ coords: { latitude, longitude, accuracy, heading, speed } }) => {
        _posicaoAtual = { lat: latitude, lon: longitude };
        _atualizarPosicaoUsuario(latitude, longitude, accuracy, heading, speed);
        _verificarPOIsProximos(latitude, longitude);
        _verificarDesvioDeRota(latitude, longitude);
      },
      (err) => {
        console.warn('[Rotta] Erro de geolocalização:', err.message);
      },
      {
        enableHighAccuracy: true,
        maximumAge: 0,       // sempre posição fresca
        timeout: 10000,
      }
    );
  }

  function _pararRastreamento() {
    if (_watchId !== null) {
      navigator.geolocation.clearWatch(_watchId);
      _watchId = null;
    }
  }

  function _atualizarPosicaoUsuario(lat, lon, precisao, heading, speed) {
    if (!_mapa) return;

    const novasCoords = [lat, lon];

    if (_markerUsuario) {
      // Atualiza posição sem recriar o marker (mais suave)
      _markerUsuario.setLatLng(novasCoords);
      _markerUsuario.setIcon(_criarIconeUsuario(heading));

      // Atualiza popup se aberto
      if (_markerUsuario.isPopupOpen()) {
        const velKmh = speed ? Math.round(speed * 3.6) : 0;
        _markerUsuario.setPopupContent(
          `<b>Você está aqui</b><br>
           <small>Precisão: ~${Math.round(precisao)} m</small><br>
           ${velKmh > 0 ? `<small>Velocidade: ${velKmh} km/h</small>` : ''}`
        );
      }
    } else {
      _markerUsuario = L.marker(novasCoords, { icon: _criarIconeUsuario(heading) })
        .addTo(_mapa)
        .bindPopup(_textoPopup(precisao));
    }

    // Se estiver em modo navegação, centraliza o mapa no caminhão
    if (window.RottaNavegando) {
      _mapa.setView(novasCoords, _mapa.getZoom(), { animate: true, duration: 0.5 });
    }

    // Se o usuário optou por acompanhar a posição e há callback de recalcular, chama quando mover o suficiente
    try {
      if (window.RottaFollowPosition && typeof window.RottaRecalcularRota === 'function') {
        const last = window._rottaLastFollowPos || null;
        const moved = last ? _calcularDistancia(lat, lon, last.lat, last.lon) : Infinity;
        if (moved === Infinity || moved > 30) { // >30m
          window._rottaLastFollowPos = { lat, lon, ts: Date.now() };
          try { window.RottaRecalcularRota({ lat, lon }); } catch (e) { console.warn('[Rotta] Recalcular falhou', e); }
        }
      }
    } catch (e) { /* silencioso */ }
  }

  // ══════════════════════════════════════════
  //  VERIFICAÇÃO DE POIs PRÓXIMOS
  // ══════════════════════════════════════════

  function _verificarPOIsProximos(lat, lon) {
    if (typeof Dados === 'undefined') return;

    const RAIO_ALERTA_M = 5000; // 5 km

    [...Dados.pontosDeApoio, ...Dados.balancas].forEach((poi) => {
      if (_alertadosPOI.has(poi.id)) return;

      const dist = _calcularDistancia(lat, lon, poi.coords[0], poi.coords[1]);
      if (dist <= RAIO_ALERTA_M) {
        _alertadosPOI.add(poi.id);
        const emoji = poi.tipo === 'posto' ? '⛽' : '⚖️';
        const distKm = (dist / 1000).toFixed(1);
        _exibirToast(`${emoji} ${poi.nome} — a ${distKm} km`);
      }
    });
  }

  // ══════════════════════════════════════════
  //  REROUTING — detecta desvio da rota ativa
  // ══════════════════════════════════════════

  function _verificarDesvioDeRota(lat, lon) {
    const estado = window.RottaEstado;
    if (!estado?.rotaGeoJSON) return; // não há rota calculada

    const DESVIO_MAX_M = 80;
    const distMinima = _distanciaParaGeoJSON(lat, lon, estado.rotaGeoJSON);

    if (distMinima > DESVIO_MAX_M) {
      // Evita recalcular múltiplas vezes em sequência
      if (window._rottaRecalculando) return;
      window._rottaRecalculando = true;

      _exibirToast('🔄 Fora da rota — recalculando…');

      setTimeout(() => {
        window._rottaRecalculando = false;
      }, 15000); // aguarda 15s antes de poder recalcular novamente

      // Dispara o recálculo de rota se o módulo rota.js estiver ativo
      if (typeof window.RottaRecalcularRota === 'function') {
        window.RottaRecalcularRota({ lat, lon });
      }
    }
  }

  // Distância em metros do ponto até a polyline do GeoJSON
  function _distanciaParaGeoJSON(lat, lon, geojson) {
    let minDist = Infinity;
    const coords = geojson?.features?.[0]?.geometry?.coordinates || [];

    for (let i = 0; i < coords.length - 1; i++) {
      const [ax, ay] = coords[i];
      const [bx, by] = coords[i + 1];
      const d = _distanciaPontoSegmento(lat, lon, ay, ax, by, bx);
      if (d < minDist) minDist = d;
    }

    return minDist;
  }

  // Distância aproximada em metros de um ponto a um segmento de reta
  function _distanciaPontoSegmento(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    if (lenSq === 0) return _calcularDistancia(px, py, ax, ay);
    let t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
    t = Math.max(0, Math.min(1, t));
    return _calcularDistancia(px, py, ax + t * dx, ay + t * dy);
  }

  // Haversine (metros)
  function _calcularDistancia(lat1, lon1, lat2, lon2) {
    const R = 6371000;
    const φ1 = lat1 * Math.PI / 180, φ2 = lat2 * Math.PI / 180;
    const Δφ = (lat2 - lat1) * Math.PI / 180;
    const Δλ = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(Δφ/2)**2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ/2)**2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
  }

  // ══════════════════════════════════════════
  //  MODO NOTURNO
  // ══════════════════════════════════════════

  function _detectarModoNoturno() {
    if (window.RottaTema?.modoEscuro) {
      _modoNoturno = window.RottaTema.modoEscuro();
      return;
    }
    const temaSalvo = localStorage.getItem(CHAVE_TEMA_MAPA);
    if (temaSalvo === 'noite' || temaSalvo === 'dia') {
      _modoNoturno = temaSalvo === 'noite';
      return;
    }
    const preferDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
    const hora = new Date().getHours();
    _modoNoturno =  hora >= 18 || hora < 6 || preferDark;
  }

  function _aplicarTemaNoMapa(escuro) {
    _modoNoturno = Boolean(escuro);
    try { localStorage.setItem(CHAVE_TEMA_MAPA, _modoNoturno ? 'noite' : 'dia'); } catch (e) { /* storage indisponível */ }

    if (_mapa && _layerTile) {
      _mapa.removeLayer(_layerTile);
      _layerTile = L.tileLayer(TILES_URL, {
        attribution: TILES_ATTRIBUTION,
        maxZoom: 19,
      }).addTo(_mapa);
      // Garante que o tile fique abaixo dos marcadores
      _layerTile.setZIndex(0);
    }

    document.querySelector('.mapa-wrapper')?.classList.toggle('mapa-wrapper--noite', _modoNoturno);

    const btn = document.getElementById('btn-modo-noturno');
    if (btn) {
      btn.textContent = _modoNoturno ? '☀️' : '🌙';
    }
  }

  function _alternarModoNoturno() {
    if (window.RottaTema?.alternar) {
      window.RottaTema.alternar();
      return;
    }
    _aplicarTemaNoMapa(!_modoNoturno);
  }
  function _adicionarBotaoModoNoturno() {
    if (!_mapa) return;

    document.getElementById('btn-modo-noturno')?.remove();

    const btn = document.createElement('button');
    btn.id = 'btn-modo-noturno';
    btn.className = 'mapa-controle mapa-controle--modo';
    btn.type = 'button';
    btn.title = 'Alternar modo noturno';
    btn.textContent = _modoNoturno ? '☀️' : '🌙';
    btn.style.position = 'absolute';
    btn.style.bottom = '100px';
    btn.style.right = '10px';
    btn.addEventListener('click', _alternarModoNoturno);
    document.querySelector('.mapa-wrapper')?.appendChild(btn);
  }

  function _adicionarGerenciadorBloqueios() {
    const wrapper = document.querySelector('.mapa-wrapper');
    if (!wrapper) return;
    document.getElementById('btn-gerenciar-bloqueios')?.remove();
    document.getElementById('painel-bloqueios')?.remove();
    const botao = document.createElement('button');
    botao.id = 'btn-gerenciar-bloqueios'; botao.type = 'button';
    botao.className = 'mapa-controle mapa-controle--bloqueios';
    const painel = document.createElement('aside');
    painel.id = 'painel-bloqueios'; painel.className = 'painel-bloqueios'; painel.hidden = true;
    botao.addEventListener('click', () => { painel.hidden = !painel.hidden; });
    wrapper.append(botao, painel);
    _atualizarPainelBloqueios();
  }

  function _atualizarPainelBloqueios() {
    const botao = document.getElementById('btn-gerenciar-bloqueios');
    const painel = document.getElementById('painel-bloqueios');
    if (botao) botao.textContent = `Bloqueios (${_bloqueios.length})`;
    if (!painel) return;
    painel.replaceChildren();
    const cabecalho = document.createElement('div'); cabecalho.className = 'painel-bloqueios__cabecalho';
    const titulo = document.createElement('strong'); titulo.textContent = 'Bloqueios no mapa';
    const fechar = document.createElement('button'); fechar.type = 'button'; fechar.textContent = '×'; fechar.title = 'Fechar';
    fechar.addEventListener('click', () => { painel.hidden = true; });
    cabecalho.append(titulo, fechar); painel.appendChild(cabecalho);
    if (!_bloqueios.length) {
      const vazio = document.createElement('p'); vazio.className = 'painel-bloqueios__vazio';
      vazio.textContent = 'Nenhum bloqueio marcado. Use “Marcar bloqueio na rota” para adicionar um trecho.';
      painel.appendChild(vazio); return;
    }
    _bloqueios.forEach((bloqueio, indice) => {
      const item = document.createElement('div'); item.className = 'painel-bloqueios__item';
      const texto = document.createElement('span');
      const categoria = window.RottaVeiculos?.rotulo?.(bloqueio.properties?.veiculo_categoria) || 'Não informado';
      const estado = bloqueio.properties?.ignorado_pelo_usuario
        ? ' · ignorado por você'
        : (bloqueio.properties?.ativado_pelo_usuario
          ? ' · ativado por você'
          : (window.RottaVeiculos?.afetaNaturalmente?.(bloqueio) === false ? ' · liberado para seu veículo' : ''));
      texto.textContent = `${_rotuloCausa(bloqueio.properties?.causa)} · ${categoria} · @${bloqueio.properties?.autor_usuario || 'usuário***'}${estado}`;
      const acoes = document.createElement('span'); acoes.className = 'painel-bloqueios__acoes';
      const ver = document.createElement('button');
      ver.type = 'button'; ver.className = 'painel-bloqueios__ver'; ver.textContent = 'Ver';
      ver.addEventListener('click', () => _verBloqueioNoMapa(bloqueio.id));
      acoes.append(ver); item.append(texto, acoes); painel.appendChild(item);
    });
  }

  function _verBloqueioNoMapa(id) {
    const bloqueio = _bloqueios.find((item) => String(item.id) === String(id));
    if (!_mapa || !bloqueio?.geometry) return;
    try {
      const limites = L.geoJSON(bloqueio).getBounds();
      if (limites.isValid()) {
        _mapa.fitBounds(limites, { padding: [65, 65], maxZoom: 16, animate: true });
        L.popup({ maxWidth: 310 }).setLatLng(limites.getCenter()).setContent(_criarPopupBloqueio(
          bloqueio, /Polygon/.test(bloqueio.geometry?.type || ''),
          {
            onRemover: (bloqueioId) => _removerBloqueio(bloqueioId),
            onIgnorar: (bloqueioId, valor) => _definirBloqueioIgnorado(bloqueioId, valor),
            onAtivar: (bloqueioId, valor) => _definirBloqueioAtivado(bloqueioId, valor),
            onFechar: () => _mapa?.closePopup(),
          },
        )).openOn(_mapa);
      }
    } catch (erro) { console.warn('Não foi possível localizar o bloqueio', erro); }
  }

  async function _mostrarBloqueioNoMapa(id) {
    if (!id) return false;
    window.RottaBloqueioAlvoPendente = String(id);
    if (!document.getElementById('mapa-container')) await window.Roteador?.ir('mapa');
    await Promise.resolve(window.RottaMapaPronto);
    await Promise.resolve(window.RottaBloqueiosProntos);
    if (!_bloqueios.some((bloqueio) => String(bloqueio.id) === String(id))) return false;
    _verBloqueioNoMapa(id);
    window.RottaBloqueioAlvoPendente = null;
    return true;
  }

  function _adicionarBotaoCentralizar() {
    if (!_mapa) return;

    const wrapper = document.querySelector('.mapa-wrapper');
    if (!wrapper) return;

    document.getElementById('btn-centralizar')?.remove();

    const btn = document.createElement('button');
    btn.id = 'btn-centralizar';
    btn.className = 'mapa-controle mapa-controle--centralizar';
    btn.type = 'button';
    btn.title = 'Centralizar na minha posição';
    btn.textContent = '📍';
    btn.style.position = 'absolute';
    btn.style.bottom = '156px';
    btn.style.right = '10px';
    btn.addEventListener('click', () => {
      if (!_mapa) return;

      const alvo = _posicaoAtual
        ? [_posicaoAtual.lat, _posicaoAtual.lon]
        : (_markerUsuario ? _markerUsuario.getLatLng() : null);

      if (alvo) {
        _mapa.flyTo(alvo, 15, { animate: true, duration: 0.8 });
        return;
      }

      _exibirToast('Aguardando posição do GPS. Por favor, permita a localização.');
    });

    wrapper.appendChild(btn);
  }

  // ══════════════════════════════════════════
  //  TOAST DE NOTIFICAÇÃO
  // ══════════════════════════════════════════

  function _exibirToast(mensagem, duracaoMs = 4000) {
    const wrapper = document.querySelector('.mapa-wrapper') || document.body;
    const toast = document.createElement('div');
    toast.style.cssText = `
      position:absolute; top:80px; left:50%; transform:translateX(-50%);
      z-index:2000; background:#1f2937; color:#fff; padding:10px 18px;
      border-radius:20px; font-size:13px; font-weight:600;
      box-shadow:0 4px 14px rgba(0,0,0,0.3); white-space:nowrap;
      animation:slideDown 0.3s ease;
    `;
    toast.textContent = mensagem;

    // Injetar keyframe se ainda não existe
    if (!document.getElementById('rotta-toast-style')) {
      const style = document.createElement('style');
      style.id = 'rotta-toast-style';
      style.textContent = `@keyframes slideDown{from{opacity:0;transform:translateX(-50%) translateY(-10px)}to{opacity:1;transform:translateX(-50%) translateY(0)}}`;
      document.head.appendChild(style);
    }

    wrapper.appendChild(toast);
    setTimeout(() => toast.remove(), duracaoMs);
  }
  // Expor helper de toast para outros módulos
  window.RottaShowToast = (mensagem, duracaoMs = 4000) => _exibirToast(mensagem, duracaoMs);

  // ══════════════════════════════════════════
  //  BUSCA NO MAPA
  // ══════════════════════════════════════════

  function _inicializarBusca() {
    const input = document.getElementById('busca-mapa-input');
    const botao = document.getElementById('busca-mapa-botao');
    if (!input || !botao) return;

    // Pode ser chamado antes de a geolocalização terminar de criar o mapa.
    // Nesse caso o destino fica pendente e é consumido por _criarMapa().
    _consumirPontoMapaPendente();

    // Retoma busca vinda da aba Apoio (via sessionStorage)
    try {
      const busca = sessionStorage.getItem('rotta_busca');
      if (busca) { input.value = busca; sessionStorage.removeItem('rotta_busca'); _executarBusca(input.value); }
    } catch (e) { /* ignore */ }

    function executarBusca() { _executarBusca(input.value.trim()); }

    botao.addEventListener('click', executarBusca);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') executarBusca(); });
  }

  function _consumirPontoMapaPendente() {
    try {
      if (!_pontoMapaPendente) {
        const pontoSalvo = sessionStorage.getItem('rotta_mapa_ponto');
        if (pontoSalvo) _pontoMapaPendente = JSON.parse(pontoSalvo);
      }

      const ponto = _pontoMapaPendente;
      if (!ponto || !_mapa) return;

      if (!Array.isArray(ponto.coords) || ponto.coords.length !== 2) {
        sessionStorage.removeItem('rotta_mapa_ponto');
        _pontoMapaPendente = null;
        return;
      }

      const input = document.getElementById('busca-mapa-input');
      if (input) input.value = ponto.nome || '';
      _mapa.flyTo(ponto.coords, 17, { animate: true, duration: 0.8 });
      L.popup()
        .setLatLng(ponto.coords)
        .setContent(`<div class="popup-poi"><strong>${ponto.nome || 'Ponto de apoio'}</strong><span class="popup-poi__rodovia">${ponto.rodovia || ''}</span><p>${ponto.descricao || ''}</p></div>`)
        .openOn(_mapa);
      sessionStorage.removeItem('rotta_mapa_ponto');
      _pontoMapaPendente = null;
    } catch (e) {
      try { sessionStorage.removeItem('rotta_mapa_ponto'); } catch (_) { /* ignore */ }
      _pontoMapaPendente = null;
    }
  }

  async function _executarBusca(termo) {
    if (!termo || !_mapa) return;

    try {
      const r = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(termo)}&limit=1&countrycodes=br`,
        { headers: { 'Accept-Language': 'pt-BR,pt' } }
      );
      const lista = await r.json();
      if (!lista.length) { _exibirToast('Nenhum local encontrado.'); return; }

      const { lat, lon, display_name } = lista[0];
      _mapa.flyTo([+lat, +lon], 14, { animate: true, duration: 1 });
      L.popup().setLatLng([+lat, +lon]).setContent(`<b>${display_name}</b>`).openOn(_mapa);
    } catch {
      _exibirToast('Erro ao buscar. Verifique sua conexão.');
    }
  }

  // ══════════════════════════════════════════
  //  MARCADORES DE POI
  // ══════════════════════════════════════════

  function _adicionarPOIs() {
    if (!_mapa || typeof Dados === 'undefined') return;

    if (_camadaPOI) {
      _camadaPOI.clearLayers();
    } else {
      _camadaPOI = L.layerGroup();
    }
    if (_camadaPOIDetalhes) {
      _camadaPOIDetalhes.clearLayers();
    } else {
      _camadaPOIDetalhes = L.layerGroup();
    }

    Dados.pontosDeApoio.forEach((ponto) => {
      const tipo = ponto.tipo === 'restaurante' ? 'restaurante' : ponto.tipo === 'pousada' ? 'pousada' : 'posto';
      const icones = { posto: '⛽', restaurante: '🍽', pousada: '🛏' };
      const rotulos = { posto: 'Posto de combustível', restaurante: 'Restaurante', pousada: 'Pousada ou hotel' };
      const icone = L.divIcon({
        className: '',
        html: `<div class="pin-poi pin-poi--${tipo}" title="${ponto.nome}" aria-label="${rotulos[tipo]}"><span aria-hidden="true">${icones[tipo]}</span></div>`,
        iconSize: [26, 26], iconAnchor: [13, 13],
      });
      const estrelas = '★'.repeat(Math.round(ponto.avaliacao)) + '☆'.repeat(5 - Math.round(ponto.avaliacao));
      const camadaDestino = tipo === 'posto' ? _camadaPOI : _camadaPOIDetalhes;
      L.marker(ponto.coords, { icon: icone }).addTo(camadaDestino).bindPopup(`
        <div class="popup-poi">
          <strong>${ponto.nome}</strong>
          <span class="popup-poi__rodovia">${rotulos[tipo]} · ${ponto.rodovia}</span>
          <p>${ponto.descricao}</p>
          <span class="popup-poi__estrelas">${estrelas} (${ponto.avaliacao})${ponto.totalAvaliacoes ? ` · ${ponto.totalAvaliacoes} avaliações` : ''}</span>
        </div>`);
    });

    Dados.balancas.forEach((balanca) => {
      const icone = L.divIcon({
        className: '',
        html: `<div class="pin-poi pin-poi--balanca ${balanca.operando === false ? 'pin-poi--inativo' : ''}" title="${balanca.nome}" aria-label="Balança rodoviária"><span aria-hidden="true">⚖</span></div>`,
        iconSize: [26, 26], iconAnchor: [13, 13],
      });
      L.marker(balanca.coords, { icon: icone }).addTo(_camadaPOI).bindPopup(`
        <div class="popup-poi">
          <strong>${balanca.nome}</strong>
          <span class="popup-poi__rodovia">${balanca.rodovia}</span>
          <p>${balanca.descricao}</p>
          <span class="popup-poi__status ${balanca.operando === true ? 'popup-poi__status--ok' : 'popup-poi__status--off'}">
            ${balanca.operando === true ? '● Em operação' : balanca.operando === false ? '○ Inativa' : '◌ Operação não confirmada'}
          </span>
        </div>`);
    });
  }

  // Postos e balanças são referências de viagem e aparecem já na visão
  // regional. Alimentação e hospedagem entram quando o motorista se aproxima.
  function _atualizarVisibilidadePOIs() {
    if (!_mapa) return;
    const zoom = _mapa.getZoom();
    const alternarCamada = (camada, zoomMinimo) => {
      if (!camada) return;
      const deveExibir = zoom >= zoomMinimo;
      const estaExibindo = _mapa.hasLayer(camada);
      if (deveExibir && !estaExibindo) camada.addTo(_mapa);
      if (!deveExibir && estaExibindo) _mapa.removeLayer(camada);
    };
    alternarCamada(_camadaPOI, ZOOM_MIN_POSTOS_BALANCAS);
    alternarCamada(_camadaPOIDetalhes, ZOOM_MIN_RESTAURANTES_HOSPEDAGENS);
  }

  function _criarMarcadorRota(tipo, coords) {
    const origem = tipo === 'origem';
    const rotulo = origem ? 'Saída' : 'Chegada';
    const icone = L.divIcon({
      className: '',
      html: `<div class="marcador-rota marcador-rota--${tipo}" aria-label="${rotulo}"><span>${origem ? 'S' : 'C'}</span></div>`,
      iconSize: [44, 56], iconAnchor: [22, 52], popupAnchor: [0, -48],
    });
    return L.marker(coords, { icon: icone, keyboard: true, riseOnHover: true })
      .bindTooltip(rotulo, { direction: 'top', offset: [0, -45], className: 'marcador-rota__tooltip' });
  }

  // Desenha a rota calculada na aba Rota, se houver
  function _desenharRotaExterna(evt) {
    try {
      console.log('[Mapa] _desenharRotaExterna chamado', !!evt, evt && evt.detail);
      const estado = (evt && evt.detail && evt.detail.estado) ? evt.detail.estado : window.RottaEstado;
      const preservarViewport = evt?.detail?.preservarViewport === true;
      if (!estado) {
        if (_camadaRotaExterna) _camadaRotaExterna.clearLayers();
        return;
      }
      if (!_mapa) return;
      if (!_camadaRotaExterna) _camadaRotaExterna = L.layerGroup().addTo(_mapa);
      _camadaRotaExterna.clearLayers();

      try {
        (estado.rotasAnterioresGeoJSON || []).forEach((rota) => {
          L.geoJSON(rota, {
            pane: PANE_ROTA,
            interactive: false,
            style: { color: '#16a34a', weight: 5, opacity: 0.7, dashArray: '10 8', lineCap: 'round', lineJoin: 'round' },
          }).addTo(_camadaRotaExterna);
        });
        if (!estado.rotaGeoJSON) return;
        // A rota atual fica acima do histórico nos trechos compartilhados.
        const camadaDaRota = L.geoJSON(estado.rotaGeoJSON, {
          pane: PANE_ROTA,
          interactive: false,
          style: { color: '#0c61eb', weight: 6, opacity: 0.98, lineCap: 'round', lineJoin: 'round' },
        }).addTo(_camadaRotaExterna);
        if (estado.origemCoords) _criarMarcadorRota('origem', [estado.origemCoords.lat, estado.origemCoords.lon]).addTo(_camadaRotaExterna);
        if (estado.destinoCoords) _criarMarcadorRota('destino', [estado.destinoCoords.lat, estado.destinoCoords.lon]).addTo(_camadaRotaExterna);

        const limites = camadaDaRota.getBounds();
        if (!preservarViewport && limites.isValid()) {
          _mapa.fitBounds(limites, { padding: [55, 55], animate: true });
        }
      } catch (e) { console.warn('[Mapa] erro desenhando rota externa', e); }
    } catch (e) { console.warn('[Mapa] erro em _desenharRotaExterna', e); }
  }

  // Adiciona botão ao mapa para iniciar desenho de bloqueio diretamente
  function _adicionarBotaoMarcarBloqueio() {
    if (!document.getElementById('mapa-container') || !document.querySelector('.mapa-wrapper')) return;
    // evita duplicação
    if (document.getElementById('btn-marcar-bloqueio-rota')) return;

    const btn = document.createElement('button');
    btn.id = 'btn-marcar-bloqueio-rota';
    btn.className = 'mapa-controle';
    btn.type = 'button';
    btn.style.position = 'absolute';
    btn.style.top = '100px';
    btn.style.right = '10px';
    btn.style.zIndex = 1200;
    btn.textContent = 'Marcar bloqueio na rota';
    btn.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      window.RottaBloqueioPendente = true;
      try {
        window.RottaStartDrawBloqueio();
      } catch (e) { /* ignore */ }
      // mantém a visualização atual para permitir marcação rápida
    });

    document.querySelector('.mapa-wrapper')?.appendChild(btn);
  }

  // ══════════════════════════════════════════
  //  CARREGANDO
  // ══════════════════════════════════════════

  function _mostrarCarregando(visivel) {
    const el = document.getElementById('mapa-carregando');
    if (el) el.hidden = !visivel;
  }

  // ══════════════════════════════════════════
  //  OBSERVER — limpa ao sair da aba
  // ══════════════════════════════════════════

  function _observarRemocao() {
    const conteudo = document.getElementById('conteudo');
    if (!conteudo) return;

    const observer = new MutationObserver(() => {
      if (!document.getElementById('mapa-container')) {
        _destruirMapa();
      }
      if (!document.getElementById('inicio-mapa-preview')) {
        _destruirMapaPreview();
      }
      if (!document.getElementById('mapa-container') && !document.getElementById('inicio-mapa-preview')) {
        observer.disconnect();
      }
    });

    observer.observe(conteudo, { childList: true, subtree: false });
  }

  // ══════════════════════════════════════════
  //  HOOKS PRINCIPAIS
  // ══════════════════════════════════════════

  function _hookMapa() {
    _alertadosPOI.clear();
    _detectarModoNoturno();
    _resetMapaProntoPromise();
    _inicializarComGeolocalizacao();
    _inicializarBusca();
    _adicionarBotaoMarcarBloqueio();
    _adicionarGerenciadorBloqueios();
    // reage a rota calculada na aba Rota
    window.addEventListener('rotta:rota:changed', _desenharRotaExterna);
    _observarRemocao();
  }

  function _hookInicio() {
    _detectarModoNoturno();

    if (!document.getElementById('inicio-mapa-preview')) return;

    if (!navigator.geolocation) {
      _criarMapaPreview(COORDS_PADRAO);
    } else {
      navigator.geolocation.getCurrentPosition(
        ({ coords: { latitude, longitude } }) => _criarMapaPreview([latitude, longitude]),
        () => _criarMapaPreview(COORDS_PADRAO),
        { enableHighAccuracy: false, timeout: 5000, maximumAge: 60000 }
      );
    }

    const preview = document.getElementById('inicio-mapa-preview');
    if (preview) {
      function navegarMapa() { window.Roteador?.ir('mapa'); }
      preview.addEventListener('click', navegarMapa);
      preview.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); navegarMapa(); }
      });
    }

    if (typeof iniciarInicio === 'function') iniciarInicio();
    _observarRemocao();
  }

  // ══════════════════════════════════════════
  //  REGISTRO
  // ══════════════════════════════════════════

  function _registrar() {
    window.addEventListener('rotta:tema:changed', (evento) => {
      const centroPreview = _mapaPreview?.getCenter();
      _aplicarTemaNoMapa(evento.detail?.escuro);
      if (centroPreview) _criarMapaPreview([centroPreview.lat, centroPreview.lng]);
    });
    if (window.Roteador) {
      window.Roteador.registrarHook('mapa', _hookMapa);
      window.Roteador.registrarHook('inicio', _hookInicio);
    } else {
      window.addEventListener('load', () => {
        window.Roteador?.registrarHook('mapa', _hookMapa);
        window.Roteador?.registrarHook('inicio', _hookInicio);
      });
    }
  }

  _registrar();

  if (typeof window !== 'undefined') {
    window.inicializarMapa = _hookMapa;
    // Expõe a posição atual para outros módulos
    Object.defineProperty(window, 'RottaPosicaoAtual', {
      get: () => _posicaoAtual,
    });
  }

})();
