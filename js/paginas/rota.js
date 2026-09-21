// ============================================================
//  js/paginas/rota.js — Rotta  (versão melhorada)
//  Melhorias implementadas:
//    • Suporte a múltiplos waypoints (paradas intermediárias)
//    • Instruções de manobra (turn-by-turn) com painel dedicado
//    • Botão "Usar minha localização" como origem
//    • Rerouting automático integrado com mapas.js
//    • Painel de navegação ativa com próxima instrução
//    • Estimativa de combustível por tipo de veículo
// ============================================================

(function () {

  // ── Estado ──────────────────────────────────────────────────────────
  let _mapa             = null;
  let _camadaRota       = null;
  let _camadaPontosApoioRota = null;
  let _camadaPontosApoioDetalhesRota = null;
  let _layerTileRota    = null;
  let _desenhoBloqueioRota = null;
  let _origemCoords     = null;
  let _destinoCoords    = null;

  let _camadaBloqueiosRota = null;
  let _assinaturaBloqueiosRota = null;
  let _canalBloqueiosRota = null;
  let _versaoCalculo = 0; // impede que respostas antigas sobrescrevam uma rota mais nova
  let _editandoRota = false;
  let _versaoFormulario = 0;
  let _orsIndisponivel = false; // evita repetir chamadas recusadas pelo provedor
  let _orsFalhouNesteCalculo = false;
  let _preservarViewportProximoCalculo = false;

  let _waypointsCoords  = [];   // array de paradas intermediárias [{lat,lon,nome}]
  let _instrucoes       = [];   // array de steps retornados pelo ORS
  let _instrucaoAtual   = 0;    // índice da instrução sendo exibida
  let _modoNavegando    = false;
  let _veiculoAtivo = window.RottaVeiculos?.obter?.() || 'toco_2e';
  let _dimAtual = { ...(window.RottaVeiculos?.dados?.(_veiculoAtivo) || { peso: 16, altura: 4.4, largura: 2.6, comprimento: 14.0 }) };

  // Consumo médio em litros/100km por tipo de veículo (referência ANTT)
  const CONSUMO_VEICULO = {
    caminhao_3_4: 18,
    toco_2e:      28,
    trucado_3e:   35,
    carreta_4e:   37,
    carreta_5e:   40,
    carreta_6e:   43,
    bitrem_7e:    46,
    rodotrem_9e:  52,
  };
  // Velocidade operacional média (km/h): considera limites típicos, peso,
  // paradas e desempenho de cada composição. É aplicada ao resumo exibido.
  const VELOCIDADE_MEDIA_VEICULO = {
    caminhao_3_4: 64, toco_2e: 59, trucado_3e: 55, carreta_4e: 53,
    carreta_5e: 51, carreta_6e: 49, bitrem_7e: 47, rodotrem_9e: 44,
  };
  const Config = window.Config || {
    NOMINATIM_URL: 'https://nominatim.openstreetmap.org',
    ORS_BASE_URL: 'https://api.openrouteservice.org',
    ORS_PERFIL: 'driving-hgv',
    ORS_API_KEY: '',
  };
  window.Config = window.Config || Config;

  const TILES_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
  const TILES_ATTRIBUTION = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
  const ZOOM_MIN_BLOQUEIOS = 12;
  const ZOOM_MIN_POSTOS_APOIO = 10;
  const ZOOM_MIN_DETALHES_APOIO = 13;
  const PANE_ROTA = 'rotta-rota';
  const PANE_BLOQUEIOS = 'rotta-bloqueios';

  function _debounce(fn, wait = 300) {
    let t = null;
    const executar = function (...args) { clearTimeout(t); t = setTimeout(() => fn.apply(this, args), wait); };
    executar.cancelar = () => clearTimeout(t);
    return executar;
  }
  const _debouncedRecalcular = _debounce(() => {
    if (!_editandoRota && _origemCoords && _destinoCoords) _onCalcular();
  }, 350);

  // A tela de rota consulta o mesmo repositório em memória usado pelo mapa.
  // O fallback mantém compatibilidade quando este módulo é carregado sozinho.
  function _obterBloqueiosAtuais() {
    if (typeof window.RottaObterBloqueios === 'function') {
      return window.RottaObterBloqueios();
    }
    const emMemoria = window.RottaBloqueiosGeoJSON?.features;
    if (Array.isArray(emMemoria)) return emMemoria;
    return [];
  }

  function _obterBloqueiosParaRota() {
    return _obterBloqueiosAtuais().filter((bloqueio) =>
      window.RottaVeiculos?.afetaCategoria?.(bloqueio, _veiculoAtivo) !== false
    );
  }

  function _configurarPanesDoMapa() {
    if (!_mapa) return;
    const paneRota = _mapa.getPane(PANE_ROTA) || _mapa.createPane(PANE_ROTA);
    const paneBloqueios = _mapa.getPane(PANE_BLOQUEIOS) || _mapa.createPane(PANE_BLOQUEIOS);
    paneRota.style.zIndex = '430';
    paneBloqueios.style.zIndex = '460';
  }

  function _atualizarVisibilidadeBloqueiosRota() {
    if (!_mapa || !_camadaBloqueiosRota) return;
    const deveExibir = _mapa.getZoom() >= ZOOM_MIN_BLOQUEIOS;
    const estaExibindo = _mapa.hasLayer(_camadaBloqueiosRota);
    if (deveExibir && !estaExibindo) _camadaBloqueiosRota.addTo(_mapa);
    if (!deveExibir && estaExibindo) _mapa.removeLayer(_camadaBloqueiosRota);
  }

  function _adicionarPontosApoioRota() {
    if (!_mapa || typeof Dados === 'undefined' || !Array.isArray(Dados.pontosDeApoio)) return;

    _camadaPontosApoioRota = L.layerGroup();
    _camadaPontosApoioDetalhesRota = L.layerGroup();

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
      const camadaDestino = tipo === 'posto' ? _camadaPontosApoioRota : _camadaPontosApoioDetalhesRota;
      L.marker(ponto.coords, { icon: icone, riseOnHover: true }).addTo(camadaDestino).bindPopup(`
        <div class="popup-poi">
          <strong>${ponto.nome}</strong>
          <span class="popup-poi__rodovia">${rotulos[tipo]} · ${ponto.rodovia}</span>
          <p>${ponto.descricao}</p>
          <span class="popup-poi__estrelas">${estrelas} (${ponto.avaliacao})${ponto.totalAvaliacoes ? ` · ${ponto.totalAvaliacoes} avaliações` : ''}</span>
        </div>`);
    });

    _atualizarVisibilidadePontosApoioRota();
  }

  function _atualizarVisibilidadePontosApoioRota() {
    if (!_mapa) return;
    const alternarCamada = (camada, zoomMinimo) => {
      if (!camada) return;
      const deveExibir = _mapa.getZoom() >= zoomMinimo;
      const estaExibindo = _mapa.hasLayer(camada);
      if (deveExibir && !estaExibindo) camada.addTo(_mapa);
      if (!deveExibir && estaExibindo) _mapa.removeLayer(camada);
    };
    alternarCamada(_camadaPontosApoioRota, ZOOM_MIN_POSTOS_APOIO);
    alternarCamada(_camadaPontosApoioDetalhesRota, ZOOM_MIN_DETALHES_APOIO);
  }

  async function _carregarBloqueiosDaNuvem() {
    try {
      if (window.RottaBloqueiosProntos) {
        await window.RottaBloqueiosProntos;
        _desenharBloqueiosRota();
        _atualizarPainelBloqueiosRota();
        return;
      }
      if (!window.BloqueiosDB) throw new Error(window.RottaSupabaseErro || 'Supabase indisponível.');
      const features = await window.BloqueiosDB.listar();
      window.RottaBloqueiosGeoJSON = { type: 'FeatureCollection', features };
      _desenharBloqueiosRota();
      _atualizarPainelBloqueiosRota();
      if (!_canalBloqueiosRota) _canalBloqueiosRota = window.BloqueiosDB.assinarAoVivo(() => { void _carregarBloqueiosDaNuvem(); });
    } catch (erro) { console.warn('[Rota] não foi possível carregar bloqueios:', erro.message || erro); }
  }

  // Reage a alterações nos bloqueios vindos do módulo de mapas
  window.addEventListener('rotta:bloqueios:changed', (e) => {
    try {
      console.log('[Rota] recebeu rotta:bloqueios:changed', e && e.detail && e.detail.geojson?.features?.length);
      // redesenha os bloqueios no mapa de rota
      _desenharBloqueiosRota();
      _atualizarPainelBloqueiosRota();
      _versaoCalculo++;
      const estadoAtual = window.RottaEstado;
      const recebidos = e?.detail?.geojson?.features || _obterBloqueiosAtuais();
      const bloqueiosAtuais = recebidos.filter((bloqueio) =>
        window.RottaVeiculos?.afetaCategoria?.(bloqueio, estadoAtual?.veiculo || _veiculoAtivo) !== false
      );
      // Retira a rota bloqueada da navegação, mas preserva seu traçado no histórico.
      if (estadoAtual?.rotaGeoJSON && _encontrarBloqueiosNaRota(estadoAtual.rotaGeoJSON, bloqueiosAtuais).length) {
        window.RottaEstado = {
          ...estadoAtual,
          rotasAnterioresGeoJSON: _acumularRotasAnteriores(estadoAtual, estadoAtual.rotaGeoJSON),
          rotaGeoJSON: null,
          rotaOriginalGeoJSON: null,
          bloqueiosNaRota: [],
        };
        _desenharRota({ ajustarViewport: false });
        const voltar = document.getElementById('btn-voltar-rota');
        if (voltar) voltar.hidden = true;
        window.dispatchEvent(new CustomEvent('rotta:rota:changed', {
          detail: { estado: window.RottaEstado, preservarViewport: true, motivo: 'bloqueios' },
        }));
        window.RottaShowToast?.('Novo bloqueio na rota — recalculando uma alternativa segura…', 3500);
      }
      // se já houver uma rota calculada, recalcula considerando os bloqueios
      if (_origemCoords && _destinoCoords) {
        _preservarViewportProximoCalculo = true;
        _debouncedRecalcular();
      }
    } catch (err) {
      console.warn('[Rota] erro ao reagir a mudança de bloqueios', err);
    }
  });

  window.addEventListener('rotta:veiculo:changed', (evento) => {
    _aplicarVeiculoAtivo(evento?.detail?.categoria || window.RottaVeiculos?.obter?.() || 'toco_2e');
    _assinaturaBloqueiosRota = null;
    _desenharBloqueiosRota();
    _atualizarPainelBloqueiosRota();
    _versaoCalculo++;
    if (_origemCoords && _destinoCoords) {
      _preservarViewportProximoCalculo = true;
      _debouncedRecalcular();
    }
  });


  // ══════════════════════════════════════════
  //  MAPA
  // ══════════════════════════════════════════

  function _inicializarMapa() {
    const container = document.getElementById('rota-mapa-container');
    if (!container || _mapa) return;

    _mapa = L.map('rota-mapa-container', {
      zoomControl: false,
      attributionControl: true,
    }).setView([-15.78, -47.93], 5);

    _layerTileRota = L.tileLayer(TILES_URL, {
      attribution: TILES_ATTRIBUTION,
      maxZoom: 19,
    }).addTo(_mapa);
    _configurarPanesDoMapa();
    _aplicarTemaRota();

    _camadaRota = L.layerGroup().addTo(_mapa);
    _adicionarPontosApoioRota();
    // camada para desenhar bloqueios salvos
    _camadaBloqueiosRota = L.layerGroup();
    _mapa.on('zoomend', _atualizarVisibilidadeBloqueiosRota);
    _mapa.on('zoomend', _atualizarVisibilidadePontosApoioRota);
    _atualizarVisibilidadeBloqueiosRota();

    if (window.RottaEstado) {
      setTimeout(() => { _mapa.invalidateSize(); _desenharRota(); }, 300);
    } else {
      setTimeout(() => _mapa.invalidateSize(), 300);
    }
  }

  function _desenharBloqueiosRota() {
    if (!_mapa) return;
    if (!_camadaBloqueiosRota) _camadaBloqueiosRota = L.layerGroup();
    _atualizarVisibilidadeBloqueiosRota();
    const bloqueios = _obterBloqueiosAtuais();
    const assinaturaAtual = `${_veiculoAtivo}:${JSON.stringify(bloqueios)}`;
    // Preserva o popup aberto e o formulário quando os dados não mudaram.
    // Atualizações reais continuam chegando pelos eventos e pelo realtime.
    if (_assinaturaBloqueiosRota === assinaturaAtual) {
      _atualizarPainelBloqueiosRota();
      return;
    }
    _assinaturaBloqueiosRota = assinaturaAtual;
    _camadaBloqueiosRota.clearLayers();
    bloqueios.forEach((feat) => {
      try {
        const ehArea = /Polygon/.test(feat.geometry?.type || '');
        const ignorado = Boolean(feat.properties?.ignorado_pelo_usuario);
        const afetaVeiculo = window.RottaVeiculos?.afetaCategoria?.(feat, _veiculoAtivo) !== false;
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
            if (typeof window.RottaCriarPopupBloqueio !== 'function') return;
            layer.bindPopup(() => window.RottaCriarPopupBloqueio(feat, ehArea, {
              onRemover: (id) => _removerBloqueioDaRota(id),
              onIgnorar: (id, valor) => _definirBloqueioIgnoradoNaRota(id, valor),
              onAtivar: (id, valor) => _definirBloqueioAtivadoNaRota(id, valor),
              onFechar: () => _mapa?.closePopup(),
            }), { closeButton: true, maxWidth: 310 });
            layer.on('click', () => layer.openPopup());
          },
        }).addTo(_camadaBloqueiosRota);
      } catch (e) { console.warn('[Rota] erro desenhando bloqueio', e); }
    });
    return;
    bloqueios.forEach((feat) => {
      try {
        if (feat.geometry?.type === 'LineString') {
          const coords = feat.geometry.coordinates.map(c => [c[1], c[0]]);
          L.polyline(coords, { color: '#d33', weight: 6, opacity: 0.9 }).addTo(_camadaBloqueiosRota);
        } else if (feat.geometry?.type === 'Polygon') {
          const coords = feat.geometry.coordinates[0].map(c => [c[1], c[0]]);
          L.polygon(coords, { color: '#d33', fillColor: 'rgba(211,33,33,0.18)', weight:2 }).addTo(_camadaBloqueiosRota);
        }
      } catch (e) { console.warn('[Rota] erro desenhando bloqueio', e); }
    });
  }

  function _destruirMapa() {
    _desenhoBloqueioRota?.cancelar(false);
    if (_mapa) {
      _mapa.remove(); _mapa = null; _camadaRota = null; _camadaPontosApoioRota = null; _camadaPontosApoioDetalhesRota = null; _camadaBloqueiosRota = null; _layerTileRota = null;
      _assinaturaBloqueiosRota = null;
    }
    _pararNavegacao();
  }


  // ══════════════════════════════════════════
  //  DESENHAR ROTA NO MAPA
  // ══════════════════════════════════════════

  // Somente traçados explicitamente descartados por bloqueios entram no histórico.
  function _acumularRotasAnteriores(estado, rotaOriginal = null, rotaAtual = null) {
    const rotas = [];
    const geometrias = new Set();
    const assinatura = (rota) => JSON.stringify(rota?.features?.map((f) => f.geometry));
    const geometriaAtual = rotaAtual ? assinatura(rotaAtual) : null;
    const anteriores = estado?.rotasAnterioresGeoJSON || [];
    for (const rota of [...anteriores, estado?.rotaOriginalGeoJSON, rotaOriginal]) {
      if (!rota?.features?.length) continue;
      const geometria = assinatura(rota);
      if (geometrias.has(geometria)) continue;
      // Uma rota já arquivada continua no histórico mesmo se voltar a ser atual.
      if (geometria === geometriaAtual && !anteriores.includes(rota)) continue;
      geometrias.add(geometria);
      rotas.push(rota);
    }
    return rotas;
  }

   function _desenharRota({ ajustarViewport = true } = {}) {
    const estado = window.RottaEstado;
    if (!_mapa || !_camadaRota) return;

    _camadaRota.clearLayers();
    if (!estado) return;

    (estado.rotasAnterioresGeoJSON || []).forEach((rota) => {
      L.geoJSON(rota, {
        pane: PANE_ROTA,
        interactive: false,
        style: { color: '#16a34a', weight: 5, opacity: 0.7, dashArray: '10 8', lineCap: 'round', lineJoin: 'round' },
      }).addTo(_camadaRota);
    });
    if (!estado.rotaGeoJSON) return;

    // Desenha a rota atual por último para destacá-la nos trechos compartilhados.
    L.geoJSON(estado.rotaGeoJSON, {
      pane: PANE_ROTA,
      interactive: false,
      style: {
        color: '#0c61eb',
        weight: 5,
        opacity: 0.95,
        lineJoin: 'round',
        lineCap: 'round',
      },
    }).addTo(_camadaRota);

    _adicionarPin(estado.origemCoords, 'A', 'pin-rota--a', 'Origem');

    const letras = ['C', 'D', 'E', 'F', 'G'];
    (estado.waypoints || []).forEach((wp, i) => {
      _adicionarPin(wp, letras[i] || String(i + 3), 'pin-rota--wp', `Parada ${i + 1}`);
    });

    _adicionarPin(estado.destinoCoords, 'B', 'pin-rota--b', 'Destino');

    if (ajustarViewport) {
      const bounds = L.geoJSON(estado.rotaGeoJSON).getBounds();
      if (bounds.isValid()) _mapa.fitBounds(bounds, { padding: [60, 60], animate: true });
    }
  }

  function _adicionarPin(coords, letra, classe, titulo) {
  if (!_camadaRota || !coords) return;

  const icone = L.divIcon({
    className: '',
    html: `
      <div class="pin-rota ${classe}" style="transform: translate(0, 0);">
        ${letra}
      </div>
    `,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  });

  L.marker([coords.lat, coords.lon], { icon: icone, riseOnHover: true })
    .addTo(_camadaRota)
    .bindTooltip(titulo, { direction: 'top', offset: [0, -8], opacity: 0.95 });
}

  // ══════════════════════════════════════════
  //  GEOCODING (Nominatim)
  // ══════════════════════════════════════════

  async function _geocodificar(termo) {
    const r = await fetch(
      `${Config.NOMINATIM_URL}/search?format=json&q=${encodeURIComponent(termo)}&limit=1&countrycodes=br`,
      { headers: { 'Accept-Language': 'pt-BR,pt' } }
    );
    if (!r.ok) throw new Error('Geocoder indisponível.');
    const lista = await r.json();
    if (!lista.length) return null;
    return { lat: parseFloat(lista[0].lat), lon: parseFloat(lista[0].lon), nome: lista[0].display_name };
  }

  async function _buscarLocal(campo, inputEl) {
    const versaoFormulario = _versaoFormulario;
    const input = inputEl || document.getElementById(`input-${campo}`);
    const wrap  = input?.closest('.rota-campo__wrap');
    const termo = input?.value.trim();
    if (!termo) return;

    const btnId = campo === 'origem' ? 'btn-origem-busca' : campo === 'destino' ? 'btn-destino-busca' : null;
    if (btnId) _setSpinner(btnId, true);
    wrap?.classList.remove('rota-campo__wrap--ok', 'rota-campo__wrap--erro');

    try {
      const res = await _geocodificar(termo);
      if (versaoFormulario !== _versaoFormulario || !input.isConnected || input.value.trim() !== termo) return;
      if (!res) {
        wrap?.classList.add('rota-campo__wrap--erro');
        if (campo === 'origem')  _origemCoords  = null;
        if (campo === 'destino') _destinoCoords = null;
        return;
      }

      const nome = res.nome.split(',').slice(0, 2).join(',').trim();
      wrap?.classList.add('rota-campo__wrap--ok');

      if (campo === 'origem')  _origemCoords  = res;
      if (campo === 'destino') _destinoCoords = res;

      if (_mapa) _mapa.flyTo([res.lat, res.lon], 12, { animate: true, duration: 0.8 });

      return { res, nome };
    } catch {
      wrap?.classList.add('rota-campo__wrap--erro');
    } finally {
      if (btnId) _setSpinner(btnId, false);
    }
  }

  // ── Usar minha localização como origem ──────────────────────────────

  function _usarMinhaLocalizacao() {
    const versaoFormulario = _versaoFormulario;
    const btn = document.getElementById('btn-minha-localizacao');
    if (btn) { btn.disabled = true; btn.textContent = '…'; }

    if (!navigator.geolocation) {
      alert('Geolocalização não disponível neste dispositivo.');
      return;
    }

    // Tenta pegar a posição já capturada pelo mapas.js primeiro
    const posAtual = window.RottaPosicaoAtual;
    if (posAtual) {
      _aplicarMinhaLocalizacao(posAtual.lat, posAtual.lon, btn);
      try { window.RottaFollowPosition = true; } catch (e) {}
      return;
    }

    navigator.geolocation.getCurrentPosition(
      ({ coords: { latitude, longitude } }) => {
        if (versaoFormulario !== _versaoFormulario) {
          if (btn) { btn.disabled = false; btn.textContent = '📍'; }
          return;
        }
        _aplicarMinhaLocalizacao(latitude, longitude, btn);
        try { window.RottaFollowPosition = true; } catch (e) {}
      },
      () => {
        alert('Não foi possível obter sua localização.');
        if (btn) { btn.disabled = false; btn.textContent = '📍'; }
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 }
    );
  }

  async function _aplicarMinhaLocalizacao(lat, lon, btn) {
    const versaoFormulario = _versaoFormulario;
    // Geocoding reverso para obter nome legível
    try {
      const r = await fetch(
        `${Config.NOMINATIM_URL}/reverse?format=json&lat=${lat}&lon=${lon}&zoom=14`,
        { headers: { 'Accept-Language': 'pt-BR,pt' } }
      );
      const data = await r.json();
      if (versaoFormulario !== _versaoFormulario) return;
      const nome = data.display_name || `${lat.toFixed(5)}, ${lon.toFixed(5)}`;

      _origemCoords = { lat, lon, nome };

      const inputOrigem = document.getElementById('input-origem');
      if (inputOrigem) {
        inputOrigem.value = nome.split(',').slice(0, 2).join(',').trim();
        inputOrigem.closest('.rota-campo__wrap')?.classList.add('rota-campo__wrap--ok');
      }

      if (_mapa) _mapa.flyTo([lat, lon], 13, { animate: true, duration: 0.8 });
    } catch {
      if (versaoFormulario === _versaoFormulario) _origemCoords = { lat, lon, nome: `Minha posição (${lat.toFixed(4)}, ${lon.toFixed(4)})` };
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = '📍'; }
    }
  }


  // ══════════════════════════════════════════
  //  WAYPOINTS (paradas intermediárias)
  // ══════════════════════════════════════════

  let _contadorWaypoints = 0;

  function _adicionarWaypoint(coords = null) {
    // O listener de clique pode passar um Event; somente coordenadas são restauradas.
    if (!coords || !Number.isFinite(coords.lat) || !Number.isFinite(coords.lon)) coords = null;
    const lista = document.getElementById('lista-waypoints');
    if (!lista) return;

    const id = `wp-${++_contadorWaypoints}`;
    const idx = _waypointsCoords.length;
    _waypointsCoords.push(coords);

    const letras = ['C', 'D', 'E', 'F', 'G'];
    const letra  = letras[idx] || String(idx + 3);

    const div = document.createElement('div');
    div.id = id;
    div.className = 'rota-campo';
    div.dataset.idx = idx;
    div.innerHTML = `
      <div class="rota-campo__bolinha rota-campo__bolinha--wp">${letra}</div>
      <div class="rota-campo__wrap">
        <input class="rota-campo__input wp-input" type="search"
          placeholder="Parada ${idx + 1}" autocomplete="off" />
        <button class="rota-campo__btn wp-busca-btn" type="button" aria-label="Buscar parada">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
        </button>
        <button class="rota-campo__btn wp-remover-btn" type="button" aria-label="Remover parada" style="border-left:1px solid var(--cor-borda);">✕</button>
      </div>`;

    lista.appendChild(div);
    if (coords) {
      div.querySelector('.wp-input').value = coords.nome;
      div.querySelector('.rota-campo__wrap').classList.add('rota-campo__wrap--ok');
    }

    // Busca ao clicar
    div.querySelector('.wp-busca-btn').addEventListener('click', async () => {
      const input = div.querySelector('.wp-input');
      const result = await _buscarWaypoint(input);
      if (result && _origemCoords && _destinoCoords) _debouncedRecalcular();
    });

    // Busca ao pressionar Enter
    div.querySelector('.wp-input').addEventListener('keydown', async (e) => {
      if (e.key !== 'Enter') return;
      const input = div.querySelector('.wp-input');
      const result = await _buscarWaypoint(input);
      if (result && _origemCoords && _destinoCoords) _debouncedRecalcular();
    });

    // Remover parada
    div.querySelector('.wp-remover-btn').addEventListener('click', () => {
      _waypointsCoords.splice(Number(div.dataset.idx), 1);
      div.remove();
      // Renumera os restantes
      document.querySelectorAll('#lista-waypoints .rota-campo').forEach((el, i) => {
        el.dataset.idx = i;
        const letras2 = ['C', 'D', 'E', 'F', 'G'];
        el.querySelector('.rota-campo__bolinha').textContent = letras2[i] || String(i + 3);
        el.querySelector('.wp-input').placeholder = `Parada ${i + 1}`;
      });
      if (_origemCoords && _destinoCoords) _debouncedRecalcular();
    });
  }

  async function _buscarWaypoint(inputEl) {
    const termo = inputEl.value.trim();
    if (!termo) return null;

    const wrap = inputEl.closest('.rota-campo__wrap');
    wrap?.classList.remove('rota-campo__wrap--ok', 'rota-campo__wrap--erro');

    try {
      const res = await _geocodificar(termo);
      // Uma busca pendente não pode recriar uma parada removida nem usar seu índice antigo.
      if (!inputEl.isConnected || inputEl.value.trim() !== termo) return null;
      const idx = Number(inputEl.closest('.rota-campo').dataset.idx);
      if (!res) { wrap?.classList.add('rota-campo__wrap--erro'); _waypointsCoords[idx] = null; return null; }
      _waypointsCoords[idx] = res;
      wrap?.classList.add('rota-campo__wrap--ok');
      if (_mapa) _mapa.flyTo([res.lat, res.lon], 12, { animate: true, duration: 0.8 });
      return res;
    } catch {
      wrap?.classList.add('rota-campo__wrap--erro');
      return null;
    }
  }


  // ══════════════════════════════════════════
  //  ROTEAMENTO ORS (HGV) — N pontos
  // ══════════════════════════════════════════

  function _converterRotaOSRM(route) {
    return {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: route.geometry,
          properties: {
            summary: {
              distance: route.distance,
              duration: route.duration,
            },
            segments: (route.legs || []).map((leg) => ({
              steps: (leg.steps || []).map((step) => ({
                instruction: _formatOSRMStep(step),
                distance: step.distance,
                duration: step.duration,
                type: step.maneuver?.type || 0,
              })),
            })),
          },
        },
      ],
    };
  }

  async function _chamarOSRM(pontos, { alternativas = false, retornarAlternativas = false } = {}) {
    const coordinates = pontos.map((p) => `${p.lon},${p.lat}`).join(';');
    const parametros = new URLSearchParams({
      overview: 'full',
      geometries: 'geojson',
      steps: 'true',
      // Pontos artificiais de desvio precisam poder virar na esquina mais
      // próxima; forçar seguir reto aqui era uma das causas dos grandes laços.
      continue_straight: 'false',
    });
    if (alternativas) parametros.set('alternatives', '3');
    const url = `https://router.project-osrm.org/route/v1/driving/${coordinates}?${parametros}`;

    const r = await fetch(url);
    if (!r.ok) throw new Error('Serviço de rotas temporariamente indisponível.');

    const data = await r.json();
    if (!data.routes?.length) throw new Error('Nenhuma rota encontrada.');

    const rotas = data.routes.map(_converterRotaOSRM);
    return retornarAlternativas ? rotas : rotas[0];
  }

  function _formatOSRMStep(step) {
    const maneuver = step.maneuver || {};
    const name = step.name ? ` ${step.name}` : '';
    const modifier = maneuver.modifier ? ` ${maneuver.modifier}` : '';
    return `${maneuver.type || 'Continue'}${modifier}${name}`.trim();
  }

    // ══════════════════════════════════════════
  //  BLOQUEIOS — interseção e conversão para ORS
  // ══════════════════════════════════════════

  // A tolerância precisa cobrir a largura da pista e a imprecisão do toque,
  // mas não pode englobar uma rua paralela da quadra ao lado.
  const RAIO_INTERSECCAO_BLOQUEIO_M = 15;
  const MARGEM_SEGURANCA_BLOQUEIO_M = 25;

  function _calcularDistanciaRota(lat1, lon1, lat2, lon2) {
    const R = 6371000;
    const φ1 = lat1 * Math.PI / 180, φ2 = lat2 * Math.PI / 180;
    const Δφ = (lat2 - lat1) * Math.PI / 180;
    const Δλ = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(Δφ / 2) ** 2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function _distanciaPontoSegmentoRota(latP, lonP, latA, lonA, latB, lonB) {
    const x1 = lonA, y1 = latA;
    const x2 = lonB, y2 = latB;
    const px = lonP, py = latP;

    const dx = x2 - x1;
    const dy = y2 - y1;
    const lenSq = dx * dx + dy * dy;

    if (lenSq === 0) {
      return _calcularDistanciaRota(py, px, y1, x1);
    }

    let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
    t = Math.max(0, Math.min(1, t));

    const projLon = x1 + t * dx;
    const projLat = y1 + t * dy;
    return _calcularDistanciaRota(py, px, projLat, projLon);
  }

  function _segmentosSeCruzam(x1, y1, x2, y2, x3, y3, x4, y4) {
    const d = (x2 - x1) * (y4 - y3) - (y2 - y1) * (x4 - x3);
    if (d === 0) return false;

    const t = ((x3 - x1) * (y4 - y3) - (y3 - y1) * (x4 - x3)) / d;
    const u = ((x3 - x1) * (y2 - y1) - (y3 - y1) * (x2 - x1)) / d;
    return t >= 0 && t <= 1 && u >= 0 && u <= 1;
  }

  async function _adicionarBloqueioDaRota(coordenadas, detalhes = {}) {
    if (!Array.isArray(coordenadas) || coordenadas.length < 2) return false;
    const feature = {
      type: 'Feature', geometry: { type: 'LineString', coordinates: coordenadas },
      properties: {
        via_bloqueada: true,
        causa: detalhes.causa,
        veiculo_categoria: detalhes.veiculo_categoria || _veiculoAtivo,
        observacao: detalhes.observacao || '',
      },
    };
    if (typeof window.RottaAdicionarBloqueio === 'function') return await window.RottaAdicionarBloqueio(feature);
    try {
      if (!window.BloqueiosDB) throw new Error(window.RottaSupabaseErro || 'Supabase indisponível.');
      const bloqueioSalvo = await window.BloqueiosDB.adicionar(feature);
      const bloqueios = [..._obterBloqueiosAtuais(), bloqueioSalvo];
      window.RottaBloqueiosGeoJSON = { type: 'FeatureCollection', features: bloqueios };
      window.dispatchEvent(new CustomEvent('rotta:bloqueios:changed', {
        detail: { geojson: window.RottaBloqueiosGeoJSON, acao: 'adicionar', bloqueioId: bloqueioSalvo.id },
      }));
      return true;
    } catch (erro) {
      console.warn('[Rota] não foi possível salvar o bloqueio', erro);
      return false;
    }
  }

  function _adicionarControlesBloqueioRota() {
    const wrapper = document.querySelector('.rota-wrapper');
    if (!wrapper || document.getElementById('btn-rota-marcar-bloqueio')) return;
    const botao = document.createElement('button');
    botao.id = 'btn-rota-marcar-bloqueio';
    botao.type = 'button';
    botao.className = 'rota-mapa-extra';
    botao.textContent = '⊘ Marcar bloqueio';
    botao.title = 'Marcar trecho bloqueado nesta rota';
    botao.addEventListener('click', _iniciarDesenhoBloqueioRota);
    const gerenciar = document.createElement('button');
    gerenciar.id = 'btn-rota-gerenciar-bloqueios';
    gerenciar.type = 'button';
    gerenciar.className = 'rota-mapa-extra rota-mapa-extra--bloqueios';
    gerenciar.addEventListener('click', () => {
      const painel = document.getElementById('rota-painel-bloqueios');
      if (painel) painel.hidden = !painel.hidden;
    });
    const painel = document.createElement('aside');
    painel.id = 'rota-painel-bloqueios';
    painel.className = 'rota-painel-bloqueios';
    painel.hidden = true;
    wrapper.append(botao, gerenciar, painel);
    _atualizarPainelBloqueiosRota();
  }

  function _atualizarPainelBloqueiosRota() {
    const botao = document.getElementById('btn-rota-gerenciar-bloqueios');
    const painel = document.getElementById('rota-painel-bloqueios');
    const bloqueios = _obterBloqueiosAtuais();
    if (botao) botao.textContent = `Bloqueios (${bloqueios.length})`;
    if (!painel) return;
    painel.replaceChildren();
    const titulo = document.createElement('strong'); titulo.textContent = 'Bloqueios existentes';
    painel.appendChild(titulo);
    if (!bloqueios.length) {
      const vazio = document.createElement('span'); vazio.textContent = 'Nenhum bloqueio marcado.';
      painel.appendChild(vazio); return;
    }
    bloqueios.forEach((bloqueio) => {
      const item = document.createElement('div');
      const nome = document.createElement('span');
      const causa = window.RottaRotuloCausa?.(bloqueio.properties?.causa) || 'Bloqueio';
      const categoria = window.RottaVeiculos?.rotulo?.(bloqueio.properties?.veiculo_categoria) || 'Não informado';
      const estado = bloqueio.properties?.ignorado_pelo_usuario
        ? ' · ignorado por você'
        : (bloqueio.properties?.ativado_pelo_usuario
          ? ' · ativado por você'
          : (window.RottaVeiculos?.afetaNaturalmente?.(bloqueio, _veiculoAtivo) === false ? ' · liberado para seu veículo' : ''));
      nome.textContent = `${causa} · ${categoria} · @${bloqueio.properties?.autor_usuario || 'usuário***'}${estado}`;
      const acoes = document.createElement('span'); acoes.className = 'rota-painel-bloqueios__acoes';
      const ver = document.createElement('button'); ver.type = 'button'; ver.className = 'rota-painel-bloqueios__ver'; ver.textContent = 'Detalhes';
      ver.addEventListener('click', () => _verBloqueioRota(bloqueio.id));
      acoes.append(ver); item.append(nome, acoes); painel.appendChild(item);
    });
  }

  function _verBloqueioRota(id) {
    if (!_mapa) return;
    const bloqueio = _obterBloqueiosAtuais().find((item) => String(item.id) === String(id));
    if (!bloqueio?.geometry) return;
    try {
      const limites = L.geoJSON(bloqueio).getBounds();
      if (limites.isValid()) {
        _mapa.fitBounds(limites, { padding: [70, 70], maxZoom: 16, animate: true });
        if (typeof window.RottaCriarPopupBloqueio === 'function') {
          L.popup({ maxWidth: 310 }).setLatLng(limites.getCenter()).setContent(window.RottaCriarPopupBloqueio(
            bloqueio, /Polygon/.test(bloqueio.geometry?.type || ''),
            {
              onRemover: (bloqueioId) => _removerBloqueioDaRota(bloqueioId),
              onIgnorar: (bloqueioId, valor) => _definirBloqueioIgnoradoNaRota(bloqueioId, valor),
              onAtivar: (bloqueioId, valor) => _definirBloqueioAtivadoNaRota(bloqueioId, valor),
              onFechar: () => _mapa?.closePopup(),
            },
          )).openOn(_mapa);
        }
      }
    } catch (erro) { console.warn('[Rota] não foi possível localizar o bloqueio', erro); }
  }

  async function _removerBloqueioDaRota(id) {
    try {
      const salvos = _obterBloqueiosAtuais();
      const bloqueio = salvos.find((item) => String(item.id) === String(id));
      if (!bloqueio) return false;
      if (typeof window.RottaRemoverBloqueio === 'function') return await window.RottaRemoverBloqueio(bloqueio.id);
      if (!window.BloqueiosDB) throw new Error(window.RottaSupabaseErro || 'Supabase indisponível.');
      await window.BloqueiosDB.remover(bloqueio.id);
      const restantes = salvos.filter((item) => String(item.id) !== String(bloqueio.id));
      window.RottaBloqueiosGeoJSON = { type: 'FeatureCollection', features: restantes };
      window.dispatchEvent(new CustomEvent('rotta:bloqueios:changed', {
        detail: { geojson: window.RottaBloqueiosGeoJSON, acao: 'remover', bloqueioId: bloqueio.id },
      }));
      window.RottaShowToast?.('Bloqueio removido.');
      return true;
    } catch (erro) {
      console.warn('[Rota] não foi possível remover o bloqueio', erro);
      return false;
    }
  }

  async function _definirPreferenciaBloqueioNaRota(id, preferencia) {
    const valor = ['ignorado', 'ativado'].includes(preferencia) ? preferencia : 'padrao';
    try {
      await window.BloqueiosDB.definirPreferencia(id, valor);
      const atualizados = _obterBloqueiosAtuais().map((item) => String(item.id) === String(id)
        ? { ...item, properties: {
          ...item.properties,
          ignorado_pelo_usuario: valor === 'ignorado',
          ativado_pelo_usuario: valor === 'ativado',
        } }
        : item);
      window.RottaBloqueiosGeoJSON = { type: 'FeatureCollection', features: atualizados };
      window.dispatchEvent(new CustomEvent('rotta:bloqueios:changed', {
        detail: { geojson: window.RottaBloqueiosGeoJSON, acao: `preferencia-${valor}`, bloqueioId: id },
      }));
      return true;
    } catch (erro) {
      window.RottaShowToast?.(erro.message || 'Não foi possível atualizar o bloqueio.');
      return false;
    }
  }

  function _definirBloqueioIgnoradoNaRota(id, ignorado) {
    if (typeof window.RottaDefinirBloqueioIgnorado === 'function') {
      return window.RottaDefinirBloqueioIgnorado(id, ignorado);
    }
    return _definirPreferenciaBloqueioNaRota(id, ignorado ? 'ignorado' : 'padrao');
  }

  function _definirBloqueioAtivadoNaRota(id, ativado) {
    if (typeof window.RottaDefinirBloqueioAtivado === 'function') {
      return window.RottaDefinirBloqueioAtivado(id, ativado);
    }
    return _definirPreferenciaBloqueioNaRota(id, ativado ? 'ativado' : 'padrao');
  }

  function _iniciarDesenhoBloqueioRota() {
    if (!_mapa) return;
    _desenhoBloqueioRota?.cancelar(false);
    const wrapper = document.querySelector('.rota-wrapper');
    if (!wrapper) return;
    const pontos = [];
    const previa = L.layerGroup().addTo(_mapa);
    const painel = document.createElement('div');
    painel.className = 'rota-desenho-bloqueio';
    painel.innerHTML = '<strong>Bloqueio</strong><span>Toque na via para marcar o trecho.</span><div><button type="button" data-acao="desfazer">Desfazer</button><button type="button" data-acao="salvar" disabled>Salvar</button><button type="button" data-acao="cancelar">Cancelar</button></div>';
    const camposCausa = window.RottaCriarCamposCausa?.(`rota-bloqueio-${Date.now()}`);
    if (camposCausa) painel.insertBefore(camposCausa.container, painel.querySelector('div'));
    wrapper.appendChild(painel);
    const texto = painel.querySelector('span');
    const desfazer = painel.querySelector('[data-acao="desfazer"]');
    const salvar = painel.querySelector('[data-acao="salvar"]');

    function atualizar() {
      previa.clearLayers();
      pontos.forEach((ponto) => L.circleMarker(ponto, { radius: 4, color: '#b91c1c', fillColor: '#fff', fillOpacity: 1, weight: 2 }).addTo(previa));
      if (pontos.length > 1) L.polyline(pontos, { color: '#dc2626', weight: 4, dashArray: '7 7' }).addTo(previa);
      texto.textContent = pontos.length ? `${pontos.length} ponto${pontos.length > 1 ? 's' : ''} marcado${pontos.length > 1 ? 's' : ''}.` : 'Toque na via para marcar o trecho.';
      desfazer.disabled = !pontos.length;
      salvar.disabled = pontos.length < 2 || !camposCausa?.select.value || !camposCausa?.veiculo.value;
    }
    function aoClicarMapa(e) { pontos.push([e.latlng.lat, e.latlng.lng]); atualizar(); }
    function encerrar() { _mapa?.off('click', aoClicarMapa); previa.remove(); painel.remove(); _desenhoBloqueioRota = null; }
    function cancelar(mostrar = true) { encerrar(); if (mostrar) window.RottaShowToast?.('Marcação de bloqueio cancelada.'); }
    async function concluir() {
      if (pontos.length < 2 || !camposCausa?.select.value || !camposCausa?.veiculo.value) return;
      salvar.disabled = true;
      const salvo = await _adicionarBloqueioDaRota(pontos.map(([lat, lon]) => [lon, lat]), {
        causa: camposCausa.select.value,
        veiculo_categoria: camposCausa.veiculo.value,
        observacao: camposCausa.observacao.value.trim(),
      });
      if (salvo) {
        encerrar();
        window.RottaShowToast?.('Bloqueio salvo. Recalculando rota segura…', 3000);
      } else atualizar();
    }
    _desenhoBloqueioRota = { cancelar };
    desfazer.addEventListener('click', () => { pontos.pop(); atualizar(); });
    camposCausa?.select.addEventListener('change', atualizar);
    camposCausa?.veiculo.addEventListener('change', atualizar);
    salvar.addEventListener('click', concluir);
    painel.querySelector('[data-acao="cancelar"]').addEventListener('click', () => cancelar());
    _mapa.on('click', aoClicarMapa); atualizar();
  }

  function _temaNoturnoRota() {
    if (window.RottaTema?.modoEscuro) return window.RottaTema.modoEscuro();
    try { return localStorage.getItem('rotta_tema_mapa') === 'noite'; } catch (_) { return false; }
  }

  function _aplicarTemaRota() {
    const noturno = _temaNoturnoRota();
    document.querySelector('.rota-wrapper')?.classList.toggle('rota-wrapper--noite', noturno);
    const botao = document.getElementById('btn-rota-tema');
    if (botao) {
      botao.textContent = noturno ? '☀' : '☾';
      botao.title = noturno ? 'Usar tema claro' : 'Usar tema escuro';
    }
    if (!_mapa || !_layerTileRota) return;
    _mapa.removeLayer(_layerTileRota);
    _layerTileRota = L.tileLayer(TILES_URL, {
      attribution: TILES_ATTRIBUTION, maxZoom: 19,
    }).addTo(_mapa);
    _layerTileRota.setZIndex(0);
  }

  function _alternarTemaRota() {
    if (window.RottaTema?.alternar) {
      window.RottaTema.alternar();
      return;
    }
    try { localStorage.setItem('rotta_tema_mapa', _temaNoturnoRota() ? 'dia' : 'noite'); } catch (_) { return; }
    _aplicarTemaRota();
  }

  function _pontoDentroDoAnel(lon, lat, anel) {
    let dentro = false;
    for (let i = 0, j = anel.length - 1; i < anel.length; j = i++) {
      const [xi, yi] = anel[i];
      const [xj, yj] = anel[j];
      const cruza = ((yi > lat) !== (yj > lat)) &&
        (lon < ((xj - xi) * (lat - yi)) / ((yj - yi) || Number.EPSILON) + xi);
      if (cruza) dentro = !dentro;
    }
    return dentro;
  }

  function _segmentoCruzaAnel(lonA, latA, lonB, latB, anel) {
    if (_pontoDentroDoAnel(lonA, latA, anel) || _pontoDentroDoAnel(lonB, latB, anel)) return true;
    for (let i = 0; i < anel.length - 1; i++) {
      const [lonC, latC] = anel[i];
      const [lonD, latD] = anel[i + 1];
      if (_segmentosSeCruzam(lonA, latA, lonB, latB, lonC, latC, lonD, latD)) return true;
    }
    return false;
  }

  function _bloqueioCruzaRota(routeCoords, bloqueioFeature) {
    const geom = bloqueioFeature?.geometry;
    if (!geom) return false;

    let aneis = [];
    let ehArea = false;
    if (geom.type === 'LineString') aneis = [geom.coordinates];
    else if (geom.type === 'MultiLineString') aneis = geom.coordinates;
    else if (geom.type === 'Polygon') { aneis = geom.coordinates; ehArea = true; }
    else if (geom.type === 'MultiPolygon') { aneis = geom.coordinates.flat(); ehArea = true; }
    else return false;

    for (const bloqCoords of aneis) {
      for (let i = 0; i < routeCoords.length - 1; i++) {
        const [lonA, latA] = routeCoords[i];
        const [lonB, latB] = routeCoords[i + 1];

        if (ehArea && _segmentoCruzaAnel(lonA, latA, lonB, latB, bloqCoords)) return true;

        for (let j = 0; j < bloqCoords.length - 1; j++) {
          const [lonC, latC] = bloqCoords[j];
          const [lonD, latD] = bloqCoords[j + 1];

          if (_segmentosSeCruzam(lonA, latA, lonB, latB, lonC, latC, lonD, latD)) {
            return true;
          }

          const dist1 = _distanciaPontoSegmentoRota(latA, lonA, latC, lonC, latD, lonD);
          const dist2 = _distanciaPontoSegmentoRota(latB, lonB, latC, lonC, latD, lonD);
          const dist3 = _distanciaPontoSegmentoRota(latC, lonC, latA, lonA, latB, lonB);
          const dist4 = _distanciaPontoSegmentoRota(latD, lonD, latA, lonA, latB, lonB);

          if (Math.min(dist1, dist2, dist3, dist4) <= RAIO_INTERSECCAO_BLOQUEIO_M) {
            return true;
          }
        }
      }
    }

    return false;
  }

  function _encontrarBloqueiosNaRota(routeGeoJSON, bloqueios) {
    const routeCoords = routeGeoJSON?.features?.[0]?.geometry?.coordinates || [];
    if (!routeCoords.length || !bloqueios?.length) return [];
    return bloqueios.filter((b) => _bloqueioCruzaRota(routeCoords, b));
  }

  function _individualizarRotas(respostas) {
    const rotas = [];
    const adicionar = (resposta) => {
      if (Array.isArray(resposta)) {
        resposta.forEach(adicionar);
        return;
      }
      if (resposta?.type === 'FeatureCollection' && Array.isArray(resposta.features)) {
        resposta.features.forEach((feature) => {
          if (feature?.geometry?.type === 'LineString') {
            rotas.push({ type: 'FeatureCollection', features: [feature] });
          }
        });
      } else if (resposta?.type === 'Feature' && resposta.geometry?.type === 'LineString') {
        rotas.push({ type: 'FeatureCollection', features: [resposta] });
      }
    };
    adicionar(respostas);
    return rotas;
  }

  // Toda resposta é validada primeiro. Entre as alternativas realmente
  // seguras, ganha a menor distância e, em caso de empate, a menor duração.
  function _selecionarMelhorRotaSegura(respostas, bloqueios = []) {
    const geometrias = new Set();
    return _individualizarRotas(respostas)
      .filter((rota) => {
        const geometria = JSON.stringify(rota.features[0]?.geometry?.coordinates || []);
        if (!geometria || geometrias.has(geometria)) return false;
        geometrias.add(geometria);
        return !_encontrarBloqueiosNaRota(rota, bloqueios).length;
      })
      .sort((rotaA, rotaB) => {
        const resumoA = rotaA.features[0]?.properties?.summary || {};
        const resumoB = rotaB.features[0]?.properties?.summary || {};
        return (Number(resumoA.distance) || Infinity) - (Number(resumoB.distance) || Infinity)
          || (Number(resumoA.duration) || Infinity) - (Number(resumoB.duration) || Infinity);
      })[0] || null;
  }

  function _bloqueioParaPoligono(feature, margemMetros = MARGEM_SEGURANCA_BLOQUEIO_M) {
    const geom = feature?.geometry;
    if (!geom) return null;

    if (geom.type === 'Polygon') return feature;
    if (geom.type !== 'LineString') return null;

    const coords = geom.coordinates;
    if (coords.length < 2) return null;

    const esquerda = [];
    const direita = [];

    for (let i = 0; i < coords.length; i++) {
      const [lon, lat] = coords[i];
      const prev = coords[i - 1] || coords[i];
      const next = coords[i + 1] || coords[i];

      const escalaLon = 111320 * Math.max(0.15, Math.cos(lat * Math.PI / 180));
      const escalaLat = 111320;
      const dxMetros = (next[0] - prev[0]) * escalaLon;
      const dyMetros = (next[1] - prev[1]) * escalaLat;
      const len = Math.hypot(dxMetros, dyMetros) || 1;

      // Converte metros em graus no ponto do bloqueio. A versÃ£o anterior
      // usava uma margem fixa em graus, que mudava muito conforme a latitude.
      const nx = -dyMetros / len;
      const ny = dxMetros / len;

      esquerda.push([lon + (nx * margemMetros) / escalaLon, lat + (ny * margemMetros) / escalaLat]);
      direita.push([lon - (nx * margemMetros) / escalaLon, lat - (ny * margemMetros) / escalaLat]);
    }

    const anel = [...esquerda, ...direita.reverse()];
    if (anel.length) anel.push(anel[0]);

    return {
      type: 'Feature',
      properties: feature.properties || {},
      geometry: {
        type: 'Polygon',
        coordinates: [anel],
      },
    };
  }

  // O ORS espera um Polygon ou MultiPolygon diretamente em avoid_polygons;
  // FeatureCollection nesse campo é rejeitado silenciosamente pelo fluxo atual.
  function _bloqueiosParaAvoidPolygons(bloqueios, margemMetros = MARGEM_SEGURANCA_BLOQUEIO_M) {
    const poligonos = [];
    (bloqueios || []).forEach((bloqueio) => {
      const geometryOriginal = bloqueio?.geometry;
      if (geometryOriginal?.type === 'MultiPolygon') {
        poligonos.push(...geometryOriginal.coordinates);
        return;
      }
      if (geometryOriginal?.type === 'MultiLineString') {
        geometryOriginal.coordinates.forEach((coordinates) => {
          const convertido = _bloqueioParaPoligono({ type: 'Feature', properties: bloqueio.properties, geometry: { type: 'LineString', coordinates } }, margemMetros);
          if (convertido?.geometry?.type === 'Polygon') poligonos.push(convertido.geometry.coordinates);
        });
        return;
      }
      const convertido = _bloqueioParaPoligono(bloqueio, margemMetros);
      const geometry = convertido?.geometry;
      if (geometry?.type === 'Polygon') poligonos.push(geometry.coordinates);
      else if (geometry?.type === 'MultiPolygon') poligonos.push(...geometry.coordinates);
    });
    return poligonos.length ? { type: 'MultiPolygon', coordinates: poligonos } : null;
  }

  // Tenta recalcular no ORS usando margens urbanas crescentes.
  async function _tentarORSComMargens(pontosValidos, bloqueiosParaEvitar, bloqueiosParaValidar = bloqueiosParaEvitar) {
    if ((!Config.ORS_PROXY_URL && !Config.ORS_API_KEY) || _orsIndisponivel || _orsFalhouNesteCalculo) return null;
    const margens = [25, 40, 60, 90];

    // Todas as tentativas precisam considerar todos os bloqueios envolvidos.
    // Retirar um deles (como o cÃ³digo anterior fazia) podia devolver uma rota insegura.
    async function tentarCom(margem) {
      const avoid = _bloqueiosParaAvoidPolygons(bloqueiosParaEvitar, margem);
      if (!avoid) return null;
      try {
        const rota = await _chamarORS(pontosValidos, _dimAtual, avoid, false);
        return _selecionarMelhorRotaSegura(rota, bloqueiosParaValidar);
      } catch (e) {
        // Continue apenas com as outras margens configuradas.
      }
      return null;
    }

    for (const m of margens) {
      const r = await tentarCom(m);
      if (r) return r;
    }

    return null;
  }

  // ──────────────────────────────────────────────────
  // Fallback heurístico para OSRM: gera waypoints deslocados
  // para forçar desvio quando ORS não está disponível
  // ──────────────────────────────────────────────────
  function _centroideFeature(feature) {
    const geom = feature.geometry;
    if (!geom) return null;
    let coords = [];
    if (geom.type === 'Polygon') coords = geom.coordinates[0];
    else if (geom.type === 'LineString') coords = geom.coordinates;
    else if (geom.type === 'MultiLineString') coords = geom.coordinates.flat();
    else if (geom.type === 'MultiPolygon') coords = geom.coordinates.flat(2);
    if (!coords.length) return null;
    let sx = 0, sy = 0;
    coords.forEach(c => { sx += c[0]; sy += c[1]; });
    return [sx / coords.length, sy / coords.length]; // [lon, lat]
  }

  function _posicaoMaisProximaNaRota(routeCoords, lon, lat, inicio = 0) {
    let melhor = { idx: Math.max(0, inicio), t: 0, ordem: Math.max(0, inicio), distancia: Infinity };
    const primeiro = Math.min(Math.max(0, inicio), Math.max(0, routeCoords.length - 2));
    for (let i = primeiro; i < routeCoords.length - 1; i++) {
      const [lonA, latA] = routeCoords[i];
      const [lonB, latB] = routeCoords[i + 1];
      const dx = lonB - lonA;
      const dy = latB - latA;
      const tamanho2 = dx * dx + dy * dy;
      const t = tamanho2 ? Math.max(0, Math.min(1, ((lon - lonA) * dx + (lat - latA) * dy) / tamanho2)) : 0;
      const projLon = lonA + t * dx;
      const projLat = latA + t * dy;
      const distancia = _calcularDistanciaRota(lat, lon, projLat, projLon);
      if (distancia < melhor.distancia) melhor = { idx: i, t, ordem: i + t, distancia };
    }
    return melhor;
  }

  function _padroesDeLado(quantidade) {
    if (quantidade <= 0) return [];
    if (quantidade <= 2) {
      return Array.from({ length: 2 ** quantidade }, (_, mascara) =>
        Array.from({ length: quantidade }, (__, indice) => (mascara & (1 << indice) ? 1 : -1))
      );
    }
    return [
      Array(quantidade).fill(-1),
      Array(quantidade).fill(1),
      Array.from({ length: quantidade }, (_, indice) => (indice % 2 ? 1 : -1)),
      Array.from({ length: quantidade }, (_, indice) => (indice % 2 ? -1 : 1)),
    ];
  }

  function _intercalarDesviosComWaypoints(pontosOriginais, desvios, routeCoords) {
    const eventos = desvios.map((desvio) => ({
      ordem: desvio.ordem,
      prioridade: 1,
      pontos: desvio.pontos,
    }));

    let inicioBusca = 0;
    pontosOriginais.slice(1, -1).forEach((ponto) => {
      const posicao = _posicaoMaisProximaNaRota(routeCoords, ponto.lon, ponto.lat, inicioBusca);
      inicioBusca = posicao.idx;
      eventos.push({ ordem: posicao.ordem, prioridade: 0, pontos: [ponto] });
    });

    eventos.sort((a, b) => a.ordem - b.ordem || a.prioridade - b.prioridade);
    return [
      pontosOriginais[0],
      ...eventos.flatMap((evento) => evento.pontos),
      pontosOriginais[pontosOriginais.length - 1],
    ];
  }

  async function _tentarRerouteHeuristico(
    pontosOriginais,
    routeBaseGeoJSON,
    bloqueiosParaDesviar,
    bloqueiosParaValidar = bloqueiosParaDesviar
  ) {
    try {
      const routeCoords = routeBaseGeoJSON?.features?.[0]?.geometry?.coordinates || [];
      if (!routeCoords.length) return null;

      let melhorDireta = null;
      try {
        const alternativasDiretas = await _chamarOSRM(pontosOriginais, {
          alternativas: true,
          retornarAlternativas: true,
        });
        melhorDireta = _selecionarMelhorRotaSegura(alternativasDiretas, bloqueiosParaValidar);
      } catch (erro) {
        console.warn('[Rota] OSRM não forneceu alternativas diretas', erro);
      }

      const bloqueiosAtivos = (bloqueiosParaDesviar || []).filter((bloqueio) =>
        _bloqueioCruzaRota(routeCoords, bloqueio)
      );
      if (!bloqueiosAtivos.length) return melhorDireta;

      // O fallback do OSRM nÃ£o possui `avoid_polygons`. Para cada bloqueio,
      // forÃ§amos dois pontos — antes e depois dele — no mesmo lado da via.
      // Um Ãºnico ponto ao lado do bloqueio ainda permitia que a rota o cruzasse
      // antes de alcanÃ§ar o desvio.
      function pontosDoLado(bloqueio, metros, lado) {
        const centro = _centroideFeature(bloqueio);
        if (!centro) return null;
        const [lon, lat] = centro;
        const posicao = _posicaoMaisProximaNaRota(routeCoords, lon, lat);
        const idx = posicao.idx;
        const [lonA, latA] = routeCoords[Math.max(0, idx - 4)];
        const [lonB, latB] = routeCoords[Math.min(routeCoords.length - 1, idx + 5)];
        const escalaLon = 111320 * Math.max(0.15, Math.cos(lat * Math.PI / 180));
        const escalaLat = 111320;
        const dxMetros = (lonB - lonA) * escalaLon;
        const dyMetros = (latB - latA) * escalaLat;
        const tamanho = Math.hypot(dxMetros, dyMetros) || 1;
        const tx = dxMetros / tamanho;
        const ty = dyMetros / tamanho;
        const nx = -ty;
        const ny = tx;
        const coordenadasBloqueio = bloqueio.geometry?.type === 'LineString'
          ? bloqueio.geometry.coordinates
          : [];
        const metadeDoTrecho = coordenadasBloqueio.reduce((maior, coordenada) =>
          Math.max(maior, _calcularDistanciaRota(lat, lon, coordenada[1], coordenada[0])), 0
        );
        const longitudinal = Math.max(45, Math.min(240, metadeDoTrecho + 35));
        return {
          ordem: posicao.ordem,
          pontos: [
            { lon: lon + (-tx * longitudinal + nx * lado * metros) / escalaLon, lat: lat + (-ty * longitudinal + ny * lado * metros) / escalaLat },
            { lon: lon + ( tx * longitudinal + nx * lado * metros) / escalaLon, lat: lat + ( ty * longitudinal + ny * lado * metros) / escalaLat },
          ],
        };
      }

      const padroes = _padroesDeLado(bloqueiosAtivos.length);
      for (const margem of [40, 65, 100]) {
        const respostasDaMargem = [];
        for (const lados of padroes) {
          const desvios = bloqueiosAtivos
            .map((bloqueio, indice) => pontosDoLado(bloqueio, margem, lados[indice]))
            .filter(Boolean);
          if (!desvios.length) continue;
          const pontosTentativa = _intercalarDesviosComWaypoints(pontosOriginais, desvios, routeCoords);
          try {
            respostasDaMargem.push(await _chamarOSRM(pontosTentativa, {
              alternativas: true,
              retornarAlternativas: true,
            }));
          } catch (err) {
            console.warn('[Rota] tentativa heurística falhou', err);
          }
        }
        const melhorDaMargem = _selecionarMelhorRotaSegura(
          [melhorDireta, respostasDaMargem],
          bloqueiosParaValidar
        );
        if (melhorDaMargem) {
          console.log(`[Rota] melhor desvio seguro encontrado com margem de ${margem} m.`);
          return melhorDaMargem;
        }
      }
    } catch (e) {
      console.warn('[Rota] erro no fallback heurístico', e);
    }
    return null;
  }

  async function _chamarORS(pontos, dim, avoidFeatures = null, permitirFallbackOSRM = true) {
    const usarProxyORS = Boolean(Config.ORS_PROXY_URL);
    if ((!usarProxyORS && !Config.ORS_API_KEY) || _orsIndisponivel || _orsFalhouNesteCalculo) {
      if (!permitirFallbackOSRM) {
        throw new Error('OpenRouteService indisponível para este recálculo.');
      }
      console.warn('[Rotta/Rota] ORS_API_KEY ausente — usando fallback OSRM.');
      return _chamarOSRM(pontos);
    }

    const coordinates = pontos.map((p) => [p.lon, p.lat]);

    try {
      const body = {
        coordinates,
        preference: avoidFeatures ? 'shortest' : 'recommended',
        options: {
          vehicle_type: 'hgv',
          profile_params: {
            restrictions: {
              // ORS recebe toneladas métricas do PBT do veículo selecionado.
              weight: Number(dim.peso),
              height: parseFloat(dim.altura),
              width:  parseFloat(dim.largura),
              length: parseFloat(dim.comprimento),
            },
          },
        },
        instructions: true,
        instructions_format: 'text',
        language: 'pt',
      };
      console.info('[Rotta/Rota] Restrições HGV enviadas', body.options.profile_params.restrictions);

      if (avoidFeatures?.type && Array.isArray(avoidFeatures.coordinates)) {
        body.options.avoid_polygons = avoidFeatures;
        console.log(`[Rotta/Rota] Enviando avoid_polygons ao ORS com ${avoidFeatures.coordinates.length} bloqueio(s).`);
      }

      // A chave como parâmetro é aceita pela ORS e evita o cabeçalho
      // Authorization, que alguns navegadores bloqueiam no preflight CORS.
      const endpoint = Config.ORS_PROXY_URL || `${Config.ORS_BASE_URL}/directions/${Config.ORS_PERFIL}/geojson?api_key=${encodeURIComponent(Config.ORS_API_KEY)}`;
      const r = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json, application/geo+json',
        },
        body: JSON.stringify(body),
      });

      if (!r.ok) {
        if ([401, 403, 404].includes(r.status)) _orsIndisponivel = true;
        const err = await r.json().catch(() => ({}));
        const erroRota = new Error(err?.error?.message || `Erro ${r.status}`);
        erroRota.status = r.status;
        throw erroRota;
      }

      return r.json();
    } catch (error) {
      if (!Number.isFinite(error?.status) || error.status === 429 || error.status >= 500) {
        _orsFalhouNesteCalculo = true;
      }
      if (!permitirFallbackOSRM) {
        throw error;
      }
      console.warn('[Rotta/Rota] ORS falhou, usando fallback OSRM', error);
      return _chamarOSRM(pontos);
    }
  }

  async function _onCalcular() {
    const versaoDesteCalculo = ++_versaoCalculo;
    _orsFalhouNesteCalculo = false;
    _esconderErro();

    if (!_origemCoords || !_destinoCoords) {
      _mostrarErro('Busque e confirme a origem e o destino primeiro.');
      return;
    }

    const preservarViewport = _preservarViewportProximoCalculo;
    _preservarViewportProximoCalculo = false;

    _setBotao('calculando');

    const pontosValidos = [
      _origemCoords,
      ..._waypointsCoords.filter(Boolean),
      _destinoCoords,
    ];

    try {
      if (window.RottaBloqueiosProntos) {
        await window.RottaBloqueiosProntos;
        if (versaoDesteCalculo !== _versaoCalculo) return;
      }
      const bloqueios = _obterBloqueiosParaRota();

      // 1) calcula a rota base normalmente
      const rotaBase = await _chamarORS(pontosValidos, _dimAtual);
      if (versaoDesteCalculo !== _versaoCalculo) return;
      const featureBase = rotaBase.features[0];
      const resumoBase = featureBase.properties.summary;

      // 2) encontra apenas os bloqueios que realmente cruzam a rota
      const bloqueiosNaRota = _encontrarBloqueiosNaRota(rotaBase, bloqueios);

      if (bloqueiosNaRota.length) {
        console.log(`[Rota] detectados ${bloqueiosNaRota.length} bloqueio(s) cruzando a rota.`);
        try { window.RottaShowToast && window.RottaShowToast('Bloqueio detectado na rota — tentando recalcular...', 3000); } catch (e) {}
      }

      let rotaFinal = rotaBase;
      let rotaOriginal = null;
      let avisoBloqueio = false;

      // 3) gera o desvio para os bloqueios atingidos e valida contra todos.
      if (bloqueiosNaRota.length) {
        const avoidPolygons = _bloqueiosParaAvoidPolygons(bloqueios);

        if (avoidPolygons) {
          try {
            rotaOriginal = rotaBase;
            // O ORS recebe todos os polígonos para não desviar sobre outro bloqueio.
            const tentativaORS = await _tentarORSComMargens(pontosValidos, bloqueios, bloqueios);
            if (versaoDesteCalculo !== _versaoCalculo) return;
            if (tentativaORS) {
              rotaFinal = tentativaORS;
              avisoBloqueio = true;
              try { window.RottaShowToast && window.RottaShowToast('Rota desviada com sucesso (ORS).', 2500); } catch (e) {}
            } else {
              // se falhou no ORS, tenta fallback heurístico OSRM
              console.log('[Rota] ORS não retornou rota válida para todos os bloqueios; tentando fallback heurístico (OSRM + waypoints).');
              const tentativaHeur = await _tentarRerouteHeuristico(
                pontosValidos,
                rotaBase,
                bloqueiosNaRota,
                bloqueios
              );
              if (versaoDesteCalculo !== _versaoCalculo) return;
              if (tentativaHeur) {
                rotaFinal = tentativaHeur;
                avisoBloqueio = true;
                rotaOriginal = rotaBase;
                try { window.RottaShowToast && window.RottaShowToast('Rota desviada (fallback heurístico).', 3000); } catch (e) {}
              } else {
                console.warn('[Rotta/Rota] Não foi possível gerar rota desviada para todos os bloqueios; mantendo rota base.');
                try { window.RottaShowToast && window.RottaShowToast('Falha ao desviar rota — mantendo rota original.', 4000); } catch (e) {}
                throw new Error('Não foi possível encontrar uma alternativa segura para todos os bloqueios.');
              }
            }
          } catch (err) {
            console.warn('[Rotta/Rota] Erro durante tentativa de reroute', err);
            try { window.RottaShowToast && window.RottaShowToast('Erro ao calcular desvio — mantendo rota original.', 4000); } catch (e) {}
            throw err;
          }
        } else {
          throw new Error('Há um bloqueio em formato não suportado na rota. Remova-o ou cadastre-o novamente.');
        }
      }

      const feature = rotaFinal.features[0];
      if (versaoDesteCalculo !== _versaoCalculo) return;
      const bloqueiosNaRotaFinal = _encontrarBloqueiosNaRota(rotaFinal, bloqueios);
      if (bloqueiosNaRotaFinal.length) {
        throw new Error('A alternativa calculada ainda cruza um bloqueio e foi descartada por segurança.');
      }
      // Só preserve a rota antiga se ela for comprovadamente a rota descartada.
      // Isso evita exibir uma linha duplicada ou uma referência fora de contexto.
      const rotaAntigaCruzaBloqueio = rotaOriginal && _encontrarBloqueiosNaRota(rotaOriginal, bloqueios).length > 0;
      if (!rotaAntigaCruzaBloqueio) {
        rotaOriginal = null;
        avisoBloqueio = false;
      }
      const resumo = {
        ...feature.properties.summary,
        duration: _estimarDuracaoRealista(feature.properties.summary.distance, feature.properties.summary.duration),
      };

      _instrucoes = [];
      const segmentos = feature.properties.segments || [];
      segmentos.forEach((seg) => {
        (seg.steps || []).forEach((step) => {
          _instrucoes.push({
            instrucao: step.instruction || '',
            distancia: step.distance,
            duracao: step.duration,
            tipo: step.type,
          });
        });
      });
      _instrucaoAtual = 0;

      window.RottaEstado = {
        rotaGeoJSON: rotaFinal,
        rotaOriginalGeoJSON: rotaOriginal,
        rotasAnterioresGeoJSON: _acumularRotasAnteriores(window.RottaEstado, rotaOriginal, rotaFinal),
        resumo,
        instrucoes: _instrucoes,
        origemCoords: _origemCoords,
        destinoCoords: _destinoCoords,
        waypoints: _waypointsCoords.filter(Boolean),
        veiculo: _veiculoAtivo,
        avisoBloqueio,
        bloqueiosNaRota: bloqueiosNaRotaFinal,
      };

      try {
        window.dispatchEvent(new CustomEvent('rotta:rota:changed', {
          detail: {
            estado: window.RottaEstado,
            preservarViewport,
            motivo: preservarViewport ? 'bloqueios' : 'calculo',
          },
        }));
      } catch (e) { /* ignore environments without CustomEvent support */ }

      _desenharRota({ ajustarViewport: !preservarViewport });
      _mostrarResultado(resumo);
      _setBotao('idle');

      window.RottaRecalcularRota = async (novaPosicao) => {
        if (!novaPosicao) return;
        _origemCoords = { lat: novaPosicao.lat, lon: novaPosicao.lon, nome: 'Posição atual' };
        await _onCalcular();
      };
    } catch (e) {
      if (versaoDesteCalculo !== _versaoCalculo) return;
      console.error('[Rota]', e);
      _mostrarErro(e.message);
      _setBotao('idle');
    }
  }


  // ══════════════════════════════════════════
  //  NAVEGAÇÃO TURN-BY-TURN
  // ══════════════════════════════════════════

  function _iniciarNavegacao() {
    if (!_instrucoes.length) {
      alert('Calcule uma rota primeiro.');
      return;
    }

    _modoNavegando = true;
    window.RottaNavegando = true; // mapas.js usa isso para centralizar o mapa
    _instrucaoAtual = 0;

    // Atualiza botão iniciar -> parar
    const btnNav = document.getElementById('btn-iniciar-nav');
    if (btnNav) {
      btnNav.textContent = '⏹ Parar Navegação';
      btnNav.onclick = _pararNavegacao;
    }

    _mostrarPainelNavegacao();
    _atualizarInstrucao();

    // Se o mapa de rota estiver ativo, centraliza na origem
    if (_mapa && _origemCoords) {
      _mapa.setView([_origemCoords.lat, _origemCoords.lon], 16);
    }
  }

  function _pararNavegacao() {
    _modoNavegando = false;
    window.RottaNavegando = false;
    _esconderPainelNavegacao();

    // Desativa acompanhamento de posição ao parar
    try { window.RottaFollowPosition = false; } catch (e) {}

    // Restaura botão iniciar
    const btnNav = document.getElementById('btn-iniciar-nav');
    if (btnNav) {
      btnNav.textContent = '🧭 Iniciar Navegação';
      btnNav.onclick = _iniciarNavegacao;
    }
  }

  function _mostrarPainelNavegacao() {
    let painel = document.getElementById('painel-navegacao');
    if (!painel) {
      painel = document.createElement('div');
      painel.id = 'painel-navegacao';
      painel.style.cssText = `
        position:absolute; top:0; left:0; right:0; z-index:600;
        background:linear-gradient(180deg,rgba(12,97,235,0.95) 0%,rgba(12,97,235,0.9) 100%);
        color:#fff; padding:16px 20px 12px;
        box-shadow:0 4px 20px rgba(0,0,0,0.25);
        display:flex; flex-direction:column; gap:8px;
      `;

      painel.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;">
          <div id="nav-icon" style="font-size:28px; line-height:1;">➡️</div>
          <div style="flex:1;padding:0 12px;">
            <div id="nav-instrucao" style="font-size:15px;font-weight:700;line-height:1.3;">Iniciando navegação…</div>
            <div id="nav-distancia-step" style="font-size:12px;opacity:0.85;margin-top:2px;"></div>
          </div>
          <button id="btn-parar-nav" type="button"
            style="background:rgba(255,255,255,0.2);border:none;color:#fff;
                   padding:6px 12px;border-radius:8px;font-size:12px;font-weight:700;cursor:pointer;">
            Parar
          </button>
        </div>
        <div style="display:flex;gap:16px;font-size:12px;opacity:0.9;">
          <span>🏁 <span id="nav-dist-total">—</span></span>
          <span>⏱ <span id="nav-tempo-total">—</span></span>
          <span id="nav-passo-contador" style="margin-left:auto;opacity:0.7;"></span>
        </div>`;

      document.querySelector('.rota-wrapper')?.appendChild(painel);

      document.getElementById('btn-parar-nav').onclick = _pararNavegacao;
    }

    painel.hidden = false;

    // Preenche totais
    const estado = window.RottaEstado;
    if (estado?.resumo) {
      document.getElementById('nav-dist-total').textContent  = Dados.formatarDistancia(estado.resumo.distance);
      document.getElementById('nav-tempo-total').textContent = Dados.formatarDuracao(estado.resumo.duration);
    }
  }

  function _esconderPainelNavegacao() {
    const painel = document.getElementById('painel-navegacao');
    if (painel) painel.hidden = true;
  }

  function _atualizarInstrucao() {
    if (!_instrucoes.length) return;

    const step = _instrucoes[_instrucaoAtual] || _instrucoes[_instrucoes.length - 1];
    const ICONES_MANOBRA = {
      0: '↗️', 1: '⬆️', 2: '↗️', 3: '↘️', 4: '➡️',
      5: '↙️', 6: '↖️', 7: '⬅️', 10: '🔄', 11: '⛳',
    };

    document.getElementById('nav-instrucao').textContent   = step.instrucao || 'Continue em frente';
    document.getElementById('nav-distancia-step').textContent = step.distancia > 0
      ? `Em ${Dados.formatarDistancia(step.distancia)}`
      : '';
    document.getElementById('nav-icon').textContent = ICONES_MANOBRA[step.tipo] || '➡️';
    document.getElementById('nav-passo-contador').textContent =
      `${_instrucaoAtual + 1} / ${_instrucoes.length}`;
  }

  function _avancarInstrucao() {
    if (_instrucaoAtual < _instrucoes.length - 1) {
      _instrucaoAtual++;
      _atualizarInstrucao();
    }
  }

  function _voltarInstrucao() {
    if (_instrucaoAtual > 0) {
      _instrucaoAtual--;
      _atualizarInstrucao();
    }
  }


  // ══════════════════════════════════════════
  //  PAINEL MINIMIZÁVEL
  // ══════════════════════════════════════════

  let _painelMinimizado = false;
  let _painelExpandido = false;

  function _atualizarEstadoPainel() {
    const painel = document.querySelector('.rota-painel');
    const alca   = document.getElementById('rota-painel-alca');
    const status = document.querySelector('.rota-painel__status');
    const botao = document.getElementById('btn-rota-painel-expandir');
    if (!painel || !alca) return;

    painel.style.removeProperty('height');
    painel.classList.toggle('rota-painel--minimizado', _painelMinimizado);
    painel.classList.toggle('rota-painel--expandido', _painelExpandido);
    if (_painelMinimizado) painel.scrollTop = 0;
    painel.querySelectorAll('.rota-form, .rota-resultado').forEach((el) => { el.inert = _painelMinimizado; });
    alca.setAttribute('aria-label', _painelMinimizado ? 'Expandir painel de rota' : 'Minimizar painel de rota');
    alca.setAttribute('aria-expanded', String(!_painelMinimizado));
    if (status) {
      status.textContent = _painelMinimizado
        ? 'Clique ou arraste para cima para abrir'
        : _painelExpandido ? 'Arraste para baixo para voltar ao tamanho normal'
        : 'Arraste para ampliar ou minimizar';
    }
    if (botao) {
      botao.textContent = _painelExpandido ? '⤡' : '⤢';
      botao.setAttribute('aria-label', _painelExpandido ? 'Voltar ao tamanho normal' : 'Expandir painel para tela completa');
      botao.setAttribute('aria-expanded', String(_painelExpandido));
    }
  }

  function _setPainelMinimizado(ativo) {
    _painelMinimizado = Boolean(ativo);
    _painelExpandido = false;
    _atualizarEstadoPainel();
  }

  function _alternarPainelMinimizado() {
    _setPainelMinimizado(!_painelMinimizado);
  }

  function _setPainelExpandido(ativo) {
    _painelExpandido = Boolean(ativo);
    _painelMinimizado = false;
    _atualizarEstadoPainel();
  }

  function _inicializarPainelMinimizado() {
    const painel = document.querySelector('.rota-painel');
    const alca = document.getElementById('rota-painel-alca');
    const cabecalho = painel?.querySelector('.rota-painel__cabecalho');
    if (!painel || !alca) return;

    let ponteiro = null;
    let arrastou = false;
    let inicioY = 0;
    let alturaInicial = 0;
    let alturaMinima = 94;
    let alturaMaxima = 0;
    const areaArraste = cabecalho || alca;
    areaArraste.addEventListener('click', (evento) => {
      if (evento.target.closest('button') && !alca.contains(evento.target)) return;
      if (arrastou && evento.detail !== 0) {
        evento.preventDefault();
        arrastou = false;
        return;
      }
      _alternarPainelMinimizado();
    });

    areaArraste.addEventListener('pointerdown', (evento) => {
      if (ponteiro !== null || evento.isPrimary === false || evento.button !== 0) return;
      if (evento.target.closest('button') && !alca.contains(evento.target)) return;
      ponteiro = evento.pointerId;
      arrastou = false;
      inicioY = evento.clientY;
      alturaInicial = painel.getBoundingClientRect().height;
      alturaMinima = Math.ceil(areaArraste.getBoundingClientRect().height + 12);
      alturaMaxima = painel.parentElement.clientHeight;
      painel.style.setProperty('--rota-painel-altura-minima', `${alturaMinima}px`);
      areaArraste.setPointerCapture(evento.pointerId);
    });

    areaArraste.addEventListener('pointermove', (evento) => {
      if (evento.pointerId !== ponteiro) return;
      const delta = evento.clientY - inicioY;
      if (!arrastou && Math.abs(delta) < 8) return;
      arrastou = true;
      painel.classList.add('rota-painel--dragging');
      painel.classList.remove('rota-painel--minimizado');
      painel.style.height = `${Math.max(alturaMinima, Math.min(alturaMaxima, alturaInicial - delta))}px`;
    });

    areaArraste.addEventListener('pointerup', (evento) => {
      if (evento.pointerId !== ponteiro) return;
      ponteiro = null;
      const delta = evento.clientY - inicioY;
      painel.classList.remove('rota-painel--dragging');
      if (delta <= -45) {
        if (_painelMinimizado) _setPainelExpandido(false);
        else _setPainelExpandido(true);
      } else if (delta >= 45) {
        if (_painelExpandido) _setPainelExpandido(false);
        else _setPainelMinimizado(true);
      } else _atualizarEstadoPainel();
      if (areaArraste.hasPointerCapture?.(evento.pointerId)) areaArraste.releasePointerCapture(evento.pointerId);
    });

    const cancelarArraste = () => {
      if (ponteiro === null) return;
      ponteiro = null;
      painel.classList.remove('rota-painel--dragging');
      _atualizarEstadoPainel();
    };
    areaArraste.addEventListener('pointercancel', cancelarArraste);
    areaArraste.addEventListener('lostpointercapture', cancelarArraste);

    document.getElementById('btn-rota-painel-expandir')?.addEventListener('click', () => _setPainelExpandido(!_painelExpandido));
    _setPainelExpandido(false);
  }


  // ══════════════════════════════════════════
  //  SELETOR DE VEÍCULO
  // ══════════════════════════════════════════

  function _aplicarVeiculoAtivo(categoria) {
    _veiculoAtivo = window.RottaVeiculos?.normalizar?.(categoria) || categoria || 'toco_2e';
    const dadosVeiculo = window.RottaVeiculos?.dados?.(_veiculoAtivo);
    if (dadosVeiculo) _dimAtual = { ...dadosVeiculo };
    document.querySelectorAll('.veiculo-chip').forEach((chip) => {
      chip.classList.toggle('veiculo-chip--ativo', chip.dataset.veiculo === _veiculoAtivo);
      chip.setAttribute('aria-checked', String(chip.dataset.veiculo === _veiculoAtivo));
    });
    _atualizarResumoVeiculo();
  }

  function _inicializarVeiculos() {
    const botaoExpandir = document.getElementById('btn-veiculos-expandir');
    const opcoes = document.getElementById('veiculo-opcoes');
    botaoExpandir?.addEventListener('click', () => {
      if (!opcoes) return;
      opcoes.hidden = !opcoes.hidden;
      botaoExpandir.setAttribute('aria-expanded', String(!opcoes.hidden));
    });
    _aplicarVeiculoAtivo(window.RottaVeiculos?.obter?.() || _veiculoAtivo);
    document.querySelectorAll('.veiculo-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        const categoria = chip.dataset.veiculo || 'toco_2e';
        if (window.RottaVeiculos) window.RottaVeiculos.definir(categoria);
        else _aplicarVeiculoAtivo(categoria);
        if (opcoes) opcoes.hidden = true;
        botaoExpandir?.setAttribute('aria-expanded', 'false');
      });
    });
    void window.RottaVeiculos?.carregarDaConta?.().then(_aplicarVeiculoAtivo);
  }

  function _atualizarResumoVeiculo() {
    const peso = Number(_dimAtual.peso).toLocaleString('pt-BR');
    const siglaPeso = Number(_dimAtual.eixos) >= 4 ? 'PBTC' : 'PBT';
    const nome = window.RottaVeiculos?.rotulo?.(_veiculoAtivo) || 'Veículo';
    const restricoes = `${nome} · ${siglaPeso} ${peso} t · ${_dimAtual.altura} m alt. · ${_dimAtual.largura} m larg. · ${_dimAtual.comprimento} m comp.`;
    const resumo = document.getElementById('veiculo-restricoes');
    if (resumo) resumo.textContent = restricoes;
    const resultado = document.getElementById('resultado-restricoes');
    if (resultado) resultado.textContent = `✓ Perfil HGV e bloqueios configurados para ${restricoes}`;
  }


  // ══════════════════════════════════════════
  //  TROCAR ORIGEM ↕ DESTINO
  // ══════════════════════════════════════════

  function _inicializarTrocar() {
    document.getElementById('btn-trocar')?.addEventListener('click', () => {
      const iO = document.getElementById('input-origem');
      const iD = document.getElementById('input-destino');
      if (!iO || !iD) return;

      [iO.value, iD.value] = [iD.value, iO.value];
      [_origemCoords, _destinoCoords] = [_destinoCoords, _origemCoords];

      const wO = iO.closest('.rota-campo__wrap');
      const wD = iD.closest('.rota-campo__wrap');
      if (wO && wD) {
        const ok = 'rota-campo__wrap--ok', er = 'rota-campo__wrap--erro';
        const oOk = wO.classList.contains(ok), oEr = wO.classList.contains(er);
        const dOk = wD.classList.contains(ok), dEr = wD.classList.contains(er);
        wO.classList.toggle(ok, dOk); wO.classList.toggle(er, dEr);
        wD.classList.toggle(ok, oOk); wD.classList.toggle(er, oEr);
      }
    });
  }


  // ══════════════════════════════════════════
  //  HELPERS DE INTERFACE
  // ══════════════════════════════════════════

  function _setSpinner(btnId, ativo) {
    const btn = document.getElementById(btnId);
    if (!btn) return;
    btn.disabled  = ativo;
    btn.innerHTML = ativo
      ? `<span class="spinner-btn" style="border-color:rgba(0,0,0,.1);border-top-color:#374151;width:13px;height:13px"></span>`
      : `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>`;
  }

  function _setBotao(estado) {
    const btn = document.getElementById('btn-calcular');
    if (!btn) return;
    btn.disabled  = estado === 'calculando';
    btn.innerHTML = estado === 'calculando'
      ? `<span class="spinner-btn"></span> Calculando…`
      : `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polygon points="3 11 22 2 13 21 11 13 3 11"/></svg> Calcular Rota`;
  }

  function _estimarCombustivel(distanciaM) {
    const consumo = CONSUMO_VEICULO[_veiculoAtivo] || 35;
    const litros  = (distanciaM / 1000 / 100) * consumo;
    return litros.toFixed(0);
  }

  function _estimarDuracaoRealista(distanciaM, duracaoRoteador = 0) {
    const velocidade = VELOCIDADE_MEDIA_VEICULO[_veiculoAtivo] || 55;
    const duracaoOperacional = (distanciaM / 1000 / velocidade) * 3600;
    // A duração HGV retornada pelo serviço é ajustada a partir da referência
    // operacional de 55 km/h: composições mais pesadas levam mais tempo.
    const duracaoAjustada = (Number(duracaoRoteador) || 0) * (55 / velocidade);
    return Math.ceil(Math.max(duracaoOperacional, duracaoAjustada));
  }

  function _mostrarResultado(resumo) {
    const form      = document.getElementById('rota-form');
    const resultado = document.getElementById('rota-resultado');
    if (!form || !resultado) return;
    _editandoRota = false;
    _debouncedRecalcular.cancelar();

    form.hidden      = true;
    resultado.hidden = false;
    document.querySelector('.rota-painel__titulo').textContent = 'Resumo da rota';
    document.querySelector('.rota-painel').scrollTop = 0;

    document.getElementById('resultado-distancia').textContent = Dados.formatarDistancia(resumo.distance);
    document.getElementById('resultado-duracao').textContent   = Dados.formatarDuracao(resumo.duration);
    document.getElementById('resultado-origem-nome').textContent  = _origemCoords?.nome.split(',')[0] ?? '—';
    document.getElementById('resultado-destino-nome').textContent = _destinoCoords?.nome.split(',')[0] ?? '—';

    // Estimativa de combustível
    const litros = _estimarCombustivel(resumo.distance);
    const elComb = document.getElementById('resultado-combustivel');
    if (elComb) {
      const consumo = CONSUMO_VEICULO[_veiculoAtivo] || 35;
      const velocidade = VELOCIDADE_MEDIA_VEICULO[_veiculoAtivo] || 55;
      elComb.textContent = `⛽ Estimativa: ~${litros} L de diesel (${consumo} L/100 km · média ${velocidade} km/h)`;
    }
    _atualizarResumoVeiculo();

    // Waypoints no resultado
    const elWPs = document.getElementById('resultado-waypoints');
    if (elWPs) {
      const validos = _waypointsCoords.filter(Boolean);
      if (validos.length) {
        elWPs.hidden = false;
        elWPs.innerHTML = validos
          .map((wp, i) => {
            const letras = ['C', 'D', 'E', 'F', 'G'];
            return `<span class="rota-resultado__ponto" style="background:#d97706">${letras[i]||i+3}</span>
                    <span class="rota-resultado__cidade">${wp.nome.split(',')[0]}</span>`;
          })
          .join('<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#9ca3af" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>');
      } else {
        elWPs.replaceChildren();
        elWPs.hidden = true;
      }
    }
  }

  function _mostrarErro(msg) {
    const el = document.getElementById('rota-erro');
    if (!el) return;
    if (document.getElementById('rota-form')?.hidden) _voltarParaForm();
    el.hidden = false;
    el.textContent = `⚠️  ${msg}`;
  }

  function _esconderErro() {
    const el = document.getElementById('rota-erro');
    if (el) el.hidden = true;
  }

  function _voltarParaForm() {
    _editandoRota = Boolean(window.RottaEstado?.resumo);
    _versaoCalculo++;
    _debouncedRecalcular.cancelar();
    const voltar = document.getElementById('btn-voltar-rota');
    if (voltar) voltar.hidden = !window.RottaEstado?.rotaGeoJSON;
    document.getElementById('rota-form').hidden     = false;
    document.getElementById('rota-resultado').hidden = true;
    document.querySelector('.rota-painel__titulo').textContent = 'Planejar rota';
    document.querySelector('.rota-painel').scrollTop = 0;
    _setPainelExpandido(false);
    _setBotao('idle');
    _pararNavegacao();
  }


  // ══════════════════════════════════════════
  //  OBSERVER — destrói mapa ao sair da aba
  // ══════════════════════════════════════════

  function _voltarParaRotaAtual() {
    const estado = window.RottaEstado;
    if (!estado?.rotaGeoJSON || !estado.resumo) return;
    _versaoCalculo++;
    _versaoFormulario++;
    _debouncedRecalcular.cancelar();
    _origemCoords = estado.origemCoords;
    _destinoCoords = estado.destinoCoords;
    for (const [campo, coords] of [['origem', _origemCoords], ['destino', _destinoCoords]]) {
      const input = document.getElementById(`input-${campo}`);
      input.value = coords?.nome || '';
      const wrap = input.closest('.rota-campo__wrap');
      wrap?.classList.remove('rota-campo__wrap--erro');
      wrap?.classList.toggle('rota-campo__wrap--ok', Boolean(coords));
    }
    document.getElementById('lista-waypoints').replaceChildren();
    _waypointsCoords = [];
    (estado.waypoints || []).forEach((coords) => _adicionarWaypoint(coords));
    _aplicarVeiculoAtivo(estado.veiculo || _veiculoAtivo);
    _instrucoes = estado.instrucoes || [];
    _esconderErro();
    _setBotao('idle');
    // Não restaura uma geometria que passou a cruzar um bloqueio conhecido.
    if (_encontrarBloqueiosNaRota(estado.rotaGeoJSON, _obterBloqueiosParaRota()).length) {
      _mostrarErro('A rota atual foi afetada por um bloqueio. Calcule uma nova alternativa.');
      return;
    }
    _mostrarResultado(estado.resumo);
    _desenharRota();
  }

  function _observarRemocao() {
    const conteudo = document.getElementById('conteudo');
    if (!conteudo) return;
    const obs = new MutationObserver(() => {
      if (!document.getElementById('rota-mapa-container')) {
        _destruirMapa();
        obs.disconnect();
      }
    });
    obs.observe(conteudo, { childList: true, subtree: false });
  }


  // ══════════════════════════════════════════
  //  HOOK PRINCIPAL
  // ══════════════════════════════════════════

  function _hookRota() {
    _inicializarMapa();
    _adicionarControlesBloqueioRota();
    void _carregarBloqueiosDaNuvem();
    // Desenha o estado atual. Mudanças posteriores chegam por realtime/evento;
    // não recrie as camadas em intervalo, pois isso fecha popups em uso.
    try { _desenharBloqueiosRota(); } catch(e){}
    _inicializarPainelMinimizado();
    _inicializarVeiculos();
    _inicializarTrocar();
    _observarRemocao();

    // Busca origem
    document.getElementById('btn-origem-busca')?.addEventListener('click', async () => {
      const resultado = await _buscarLocal('origem');
      if (resultado && _origemCoords && _destinoCoords) _debouncedRecalcular();
    });
    document.getElementById('input-origem')?.addEventListener('keydown', async (e) => {
      if (e.key !== 'Enter') return;
      const resultado = await _buscarLocal('origem');
      if (resultado && _origemCoords && _destinoCoords) _debouncedRecalcular();
    });

    // Busca destino
    document.getElementById('btn-destino-busca')?.addEventListener('click', async () => {
      const resultado = await _buscarLocal('destino');
      if (resultado && _origemCoords && _destinoCoords) _debouncedRecalcular();
    });
    document.getElementById('input-destino')?.addEventListener('keydown', async (e) => {
      if (e.key !== 'Enter') return;
      const resultado = await _buscarLocal('destino');
      if (resultado && _origemCoords && _destinoCoords) _debouncedRecalcular();
    });

    // Minha localização
    document.getElementById('btn-minha-localizacao')?.addEventListener('click', _usarMinhaLocalizacao);

    // Adicionar parada
    document.getElementById('btn-add-parada')?.addEventListener('click', _adicionarWaypoint);

    // Calcular
    document.getElementById('btn-calcular')?.addEventListener('click', _onCalcular);

    // Nova rota
    document.getElementById('btn-nova-rota')?.addEventListener('click', _voltarParaForm);
    document.getElementById('btn-voltar-rota')?.addEventListener('click', _voltarParaRotaAtual);

    // Iniciar / parar navegação
    const botaoNavegacao = document.getElementById('btn-iniciar-nav');
    if (botaoNavegacao) botaoNavegacao.onclick = _iniciarNavegacao;
    document.getElementById('btn-rota-tema')?.addEventListener('click', _alternarTemaRota);
    document.getElementById('btn-nav-anterior')?.addEventListener('click', _voltarInstrucao);
    document.getElementById('btn-nav-proximo')?.addEventListener('click', _avancarInstrucao);

    // Restaura estado anterior
    const estado = window.RottaEstado;
    const paradas = estado?.waypoints || _waypointsCoords;
    _waypointsCoords = [];
    paradas.forEach((coords) => _adicionarWaypoint(coords));
    if (estado?.resumo) {
      if (estado.origemCoords) {
        _origemCoords = estado.origemCoords;
        const el = document.getElementById('input-origem');
        if (el) el.value = estado.origemCoords.nome.split(',')[0];
        document.getElementById('input-origem')?.closest('.rota-campo__wrap')?.classList.add('rota-campo__wrap--ok');
      }
      if (estado.destinoCoords) {
        _destinoCoords = estado.destinoCoords;
        const el = document.getElementById('input-destino');
        if (el) el.value = estado.destinoCoords.nome.split(',')[0];
        document.getElementById('input-destino')?.closest('.rota-campo__wrap')?.classList.add('rota-campo__wrap--ok');
      }
      _instrucoes = estado.instrucoes || [];
      _mostrarResultado(estado.resumo);
    }
    // limpa interval quando sair da aba (observer fará _destruirMapa que pode limpar camadas)
    // não guardamos referência global adicional; interval será coletado ao recarregar a aba
  }


  // ─── Registro ───────────────────────────────────────────────────────
  window.addEventListener('rotta:tema:changed', () => _aplicarTemaRota());

  if (window.Roteador) {
    window.Roteador.registrarHook('rota', _hookRota);
  } else {
    window.addEventListener('load', () => window.Roteador?.registrarHook('rota', _hookRota));
  }

})();
