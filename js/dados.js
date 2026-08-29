// ============================================================
//  dados.js — Truckway
//  Dados simulados do MVP: postos de apoio e balanças.
//  Em produção, estes dados viriam de uma API ou banco de dados.
//  Também exporta funções utilitárias usadas em todo o projeto.
// ============================================================

const Dados = {
  // ── Pontos de apoio ──────────────────────────────────────
  //  Postos de combustível e estrutura para caminhoneiros
  //  ao longo das principais rodovias de MG/SP.
  pontosDeApoio: [
    {
      id: "pa-001",
      nome: "Posto Modelo — BR-381 km 47",
      tipo: "posto",
      coords: [-23.104, -46.549], // Mairiporã/SP
      rodovia: "BR-381",
      descricao: "Pátio p/ caminhões, restaurante 24h, banheiro, ducha",
      avaliacao: 4.3,
    },
    {
      id: "pa-002",
      nome: "TruckStop Extrema — BR-381 km 231",
      tipo: "posto",
      coords: [-22.856, -46.318], // Extrema/MG
      rodovia: "BR-381",
      descricao: "GNV, estacionamento coberto, mecânica pesada, restaurante",
      avaliacao: 4.6,
    },
    {
      id: "pa-003",
      nome: "Posto Cruzeiro do Sul — BR-459 km 12",
      tipo: "posto",
      coords: [-22.267, -45.715], // Santa Rita do Sapucaí/MG
      rodovia: "BR-459",
      descricao: "Diesel S10, estacionamento, lanchonete",
      avaliacao: 4.0,
    },
    {
      id: "pa-004",
      nome: "Posto Horizonte — BR-459 km 38",
      tipo: "posto",
      coords: [-22.433, -45.451], // Itajubá/MG
      rodovia: "BR-459",
      descricao: "Pátio amplo, borracharia, restaurante, ducha",
      avaliacao: 4.1,
    },
    {
      id: "pa-005",
      nome: "Posto Fernão Dias — BR-381 km 112",
      tipo: "posto",
      coords: [-23.117, -46.556], // Atibaia/SP
      rodovia: "BR-381",
      descricao:
        "Estrutura completa: mecânica, restaurante, farmácia, caixa 24h",
      avaliacao: 4.5,
    },
    {
      id: "pa-006",
      nome: "Posto Triângulo — SP-330 km 88",
      tipo: "posto",
      coords: [-22.72, -47.012], // Campinas/SP
      rodovia: "SP-330",
      descricao: "Grande pátio, lavagem de caminhões, restaurante",
      avaliacao: 3.9,
    },
    {
      id: "pa-007",
      nome: "Ponto de combustível — Vargem/SP",
      tipo: "posto",
      coords: [-22.888, -46.416],
      rodovia: "BR-381",
      descricao: "Parada de abastecimento no corredor Fernão Dias",
      avaliacao: 4.0,
    },
    {
      id: "pa-008",
      nome: "Ponto de combustível — Camanducaia/MG",
      tipo: "posto",
      coords: [-22.752, -46.149],
      rodovia: "BR-381",
      descricao: "Abastecimento e apoio próximo ao acesso da cidade",
      avaliacao: 4.1,
    },
    {
      id: "pa-009",
      nome: "Ponto de combustível — Cambuí/MG",
      tipo: "posto",
      coords: [-22.612, -46.057],
      rodovia: "BR-381",
      descricao: "Parada para caminhoneiros no trecho Sul de Minas",
      avaliacao: 4.2,
    },
    {
      id: "pa-010",
      nome: "Ponto de combustível — Estiva/MG",
      tipo: "posto",
      coords: [-22.464, -46.019],
      rodovia: "BR-381",
      descricao: "Abastecimento no eixo entre Cambuí e Pouso Alegre",
      avaliacao: 3.9,
    },
    {
      id: "pa-011",
      nome: "Ponto de combustível — Pouso Alegre/MG",
      tipo: "posto",
      coords: [-22.230, -45.935],
      rodovia: "BR-381",
      descricao: "Parada urbana com acesso pela Fernão Dias",
      avaliacao: 4.3,
    },
    {
      id: "pa-012",
      nome: "Ponto de combustível — São Gonçalo do Sapucaí/MG",
      tipo: "posto",
      coords: [-21.893, -45.595],
      rodovia: "BR-381",
      descricao: "Abastecimento e descanso no trecho para Três Corações",
      avaliacao: 4.0,
    },
    {
      id: "pa-013",
      nome: "Ponto de combustível — Itapeva/MG",
      tipo: "posto",
      coords: [-22.765, -46.224],
      rodovia: "BR-459",
      descricao: "Apoio de abastecimento no acesso regional",
      avaliacao: 3.8,
    },
    {
      id: "pa-014",
      nome: "Ponto de combustível — Pouso Alegre/MG",
      tipo: "posto",
      coords: [-22.215, -45.930],
      rodovia: "BR-459",
      descricao: "Parada de combustível no início da BR-459",
      avaliacao: 4.2,
    },
    {
      id: "pa-015",
      nome: "Ponto de combustível — Piranguinho/MG",
      tipo: "posto",
      coords: [-22.405, -45.529],
      rodovia: "BR-459",
      descricao: "Apoio para abastecimento entre Santa Rita e Itajubá",
      avaliacao: 4.0,
    },
    {
      id: "pa-016",
      nome: "Ponto de combustível — Atibaia/SP",
      tipo: "posto",
      coords: [-23.150, -46.557],
      rodovia: "BR-381",
      descricao: "Parada no trecho paulista da Fernão Dias",
      avaliacao: 4.1,
    },
    {
      id: "pa-017",
      nome: "Auto Posto Rio Cervo",
      tipo: "posto",
      coords: [-22.11698, -45.91757],
      rodovia: "MG-179",
      descricao: "Combustível e apoio no km 28, bairro Cervo, em Espírito Santo do Dourado",
      avaliacao: 4.4,
      totalAvaliacoes: 38,
    },
    {
      id: "pa-018",
      nome: "Auto Posto Bonanza",
      tipo: "posto",
      coords: [-22.2362, -45.9075],
      rodovia: "BR-459",
      descricao: "Abastecimento e conveniência no km 101, acesso de Pouso Alegre",
      avaliacao: 4.2,
      totalAvaliacoes: 64,
    },
    {
      id: "pa-019",
      nome: "Posto Fernandão",
      tipo: "posto",
      coords: [-22.2484, -45.9658],
      rodovia: "BR-381",
      descricao: "Parada rodoviária com alimentação e hospedagem no corredor Fernão Dias",
      avaliacao: 4.3,
      totalAvaliacoes: 91,
    },
    {
      id: "pa-020",
      nome: "Auto Posto Zezão",
      tipo: "posto",
      coords: [-22.2572, -45.7121],
      rodovia: "BR-459",
      descricao: "Abastecimento urbano próximo à BR-459 em Santa Rita do Sapucaí",
      avaliacao: 4.3,
      totalAvaliacoes: 47,
    },
    {
      id: "pa-021",
      nome: "Auto Posto Brasil Petro",
      tipo: "posto",
      coords: [-22.2494, -45.7008],
      rodovia: "BR-459",
      descricao: "Combustível e serviços rápidos no centro de Santa Rita do Sapucaí",
      avaliacao: 4.1,
      totalAvaliacoes: 29,
    },
    {
      id: "rest-001",
      nome: "Casa do Pi — Bistrô",
      tipo: "restaurante",
      coords: [-22.252285, -45.703247],
      rodovia: "BR-459",
      descricao: "Cozinha brasileira e massas na Praça Santa Rita; opção para jantar no centro",
      avaliacao: 4.8,
      totalAvaliacoes: 155,
    },
    {
      id: "rest-002",
      nome: "La Fornalha Pizzaria e Restaurante",
      tipo: "restaurante",
      coords: [-22.252, -45.7044],
      rodovia: "BR-459",
      descricao: "Pizzas e pratos brasileiros na Avenida Sinhá Moreira, em Santa Rita",
      avaliacao: 4.3,
      totalAvaliacoes: 91,
    },
    {
      id: "rest-003",
      nome: "Bar e Restaurante do Bá",
      tipo: "restaurante",
      coords: [-22.2509, -45.7049],
      rodovia: "BR-459",
      descricao: "Comida mineira, refeições e atendimento no centro de Santa Rita",
      avaliacao: 4.7,
      totalAvaliacoes: 83,
    },
    {
      id: "rest-004",
      nome: "Bonanza Grill",
      tipo: "restaurante",
      coords: [-22.236, -45.907],
      rodovia: "BR-459",
      descricao: "Restaurante rodoviário no km 99, com acesso fácil para veículos maiores",
      avaliacao: 4.4,
      totalAvaliacoes: 72,
    },
    {
      id: "rest-005",
      nome: "Restaurante Barraca Amarela",
      tipo: "restaurante",
      coords: [-22.4075, -45.5167],
      rodovia: "BR-459",
      descricao: "Refeições às margens da BR-459, no acesso de Itajubá",
      avaliacao: 4.5,
      totalAvaliacoes: 58,
    },
    {
      id: "rest-006",
      nome: "Brasa Restaurante",
      tipo: "restaurante",
      coords: [-22.331248, -45.528345],
      rodovia: "MG-347",
      descricao: "Comida regional e parada tranquila em São José do Alegre",
      avaliacao: 4.6,
      totalAvaliacoes: 44,
    },
    {
      id: "rest-007",
      nome: "Restaurante Sabor Mineiro",
      tipo: "restaurante",
      coords: [-22.2378, -45.9021],
      rodovia: "BR-459",
      descricao: "Comida caseira no km 95,3, sentido Pouso Alegre",
      avaliacao: 4.4,
      totalAvaliacoes: 36,
    },
    {
      id: "pous-001",
      nome: "Pousada do Barão",
      tipo: "pousada",
      coords: [-22.2517, -45.7029],
      rodovia: "BR-459",
      descricao: "Hospedagem no centro de Santa Rita, com café da manhã, Wi-Fi e estacionamento",
      avaliacao: 4.8,
      totalAvaliacoes: 43,
    },
    {
      id: "pous-002",
      nome: "Hotel Real Palace",
      tipo: "pousada",
      coords: [-22.2515, -45.7018],
      rodovia: "BR-459",
      descricao: "Hospedagem central com café da manhã e Wi-Fi em Santa Rita do Sapucaí",
      avaliacao: 4.5,
      totalAvaliacoes: 68,
    },
    {
      id: "pous-003",
      nome: "Zii Hotel Pouso Alegre",
      tipo: "pousada",
      coords: [-22.236614, -45.885545],
      rodovia: "BR-459",
      descricao: "Hotel no km 107, ao lado do SerraSul Shopping, com acesso pela rodovia",
      avaliacao: 4.4,
      totalAvaliacoes: 112,
    },
    {
      id: "pous-004",
      nome: "Class Hotel Pouso Alegre",
      tipo: "pousada",
      coords: [-22.2358, -45.8952],
      rodovia: "BR-459",
      descricao: "Hospedagem no km 104,8, bairro Ipiranga, próxima ao entroncamento rodoviário",
      avaliacao: 4.3,
      totalAvaliacoes: 96,
    },
    {
      id: "pous-005",
      nome: "Brasa Pousada",
      tipo: "pousada",
      coords: [-22.331248, -45.528345],
      rodovia: "MG-347",
      descricao: "Pousada e restaurante em São José do Alegre, próxima à ligação com a BR-459",
      avaliacao: 4.6,
      totalAvaliacoes: 51,
    },
    {
      id: "pous-006",
      nome: "Pousada Rancho do Marçal",
      tipo: "pousada",
      coords: [-22.2704, -45.6852],
      rodovia: "BR-459",
      descricao: "Hospedagem rural na Estrada do Balaio, em Santa Rita do Sapucaí",
      avaliacao: 4.7,
      totalAvaliacoes: 32,
    },
    {
      id: "pous-007",
      nome: "Marques Plaza Hotel",
      tipo: "pousada",
      coords: [-22.2394, -45.9215],
      rodovia: "BR-459",
      descricao: "Hotel próximo à via gastronômica e à BR-459 em Pouso Alegre",
      avaliacao: 4.5,
      totalAvaliacoes: 84,
    },
  ],

  // ── Balanças (postos de pesagem) ─────────────────────────
  balancas: [
    {
      id: "bal-001",
      nome: "Balança DNIT — BR-381 Norte km 238",
      coords: [-22.898, -46.259], // Extrema/MG
      rodovia: "BR-381",
      descricao: "Pesagem federal, sentido Belo Horizonte",
      operando: true,
    },
    {
      id: "bal-002",
      nome: "Balança DNIT — BR-381 Sul km 230",
      coords: [-22.862, -46.3], // Extrema/MG
      rodovia: "BR-381",
      descricao: "Pesagem federal, sentido São Paulo",
      operando: true,
    },
    {
      id: "bal-003",
      nome: "Posto de Pesagem DER — SP-330 km 91",
      coords: [-22.748, -47.038], // Campinas/SP
      rodovia: "SP-330",
      descricao: "Pesagem estadual, ambos os sentidos",
      operando: false,
    },
    {
      id: "bal-004",
      nome: "Balança PRF — BR-459 km 28",
      coords: [-22.362, -45.564], // Itajubá/MG
      rodovia: "BR-459",
      descricao: "Operação variável — fiscalização itinerante",
      operando: true,
    },
    {
      id: "bal-005",
      nome: "Balança do Rio Cervo — MG-179",
      coords: [-22.1212, -45.9189],
      rodovia: "MG-179",
      descricao: "Posto de pesagem entre Pouso Alegre e Silvianópolis, próximo ao Rio Cervo",
      operando: null,
    },
    {
      id: "bal-006",
      nome: "Balança rodoviária — BR-459 km 93,6",
      coords: [-22.2355, -45.9196],
      rodovia: "BR-459",
      descricao: "Pesagem no acesso oeste de Pouso Alegre",
      operando: true,
    },
    {
      id: "bal-007",
      nome: "Balança — trevo BR-381 / BR-459",
      coords: [-22.2418, -45.9579],
      rodovia: "BR-381",
      descricao: "Posto de pesagem próximo ao entroncamento de Pouso Alegre",
      operando: true,
    },
    {
      id: "bal-008",
      nome: "Fiscalização de peso — MG-179 Silvianópolis",
      coords: [-22.0348, -45.8352],
      rodovia: "MG-179",
      descricao: "Ponto de fiscalização sem operação permanente no corredor regional",
      operando: false,
    },
    {
      id: "bal-009",
      nome: "Posto de pesagem — BR-459 Pouso Alegre",
      coords: [-22.2289, -45.8685],
      rodovia: "BR-459",
      descricao: "Fiscalização no trecho entre Pouso Alegre e Santa Rita do Sapucaí",
      operando: true,
    },
  ],

  avaliacoesSimuladas: [
    { id: "sim-001", pontoId: "pa-017", nota: 5, comentario: "Pátio simples, mas o atendimento foi rápido e o acesso pela MG-179 é tranquilo.", motorista: "Carlos M.", criadoEm: "2026-08-18T14:20:00-03:00" },
    { id: "sim-002", pontoId: "pa-019", nota: 4, comentario: "Boa parada para abastecer e comer. Encontrei vaga para o caminhão no começo da noite.", motorista: "Rogério Santos", criadoEm: "2026-08-16T19:05:00-03:00" },
    { id: "sim-003", pontoId: "rest-001", nota: 5, comentario: "Comida muito boa e atendimento cuidadoso. Melhor para quem já vai entrar na cidade.", motorista: "Marina F.", criadoEm: "2026-08-22T21:10:00-03:00" },
    { id: "sim-004", pontoId: "rest-003", nota: 5, comentario: "Almoço mineiro bem servido e sem demora. Vale a parada.", motorista: "João Vitor", criadoEm: "2026-08-20T12:40:00-03:00" },
    { id: "sim-005", pontoId: "rest-005", nota: 4, comentario: "Acesso fácil pela BR-459 e refeição caprichada. Movimento maior no horário do almoço.", motorista: "Paulo N.", criadoEm: "2026-08-14T13:15:00-03:00" },
    { id: "sim-006", pontoId: "pous-001", nota: 5, comentario: "Lugar silencioso, café da manhã bom e estacionamento ajudou bastante.", motorista: "Ana Luiza", criadoEm: "2026-08-19T09:30:00-03:00" },
    { id: "sim-007", pontoId: "pous-003", nota: 4, comentario: "Quarto confortável e localização prática para voltar à BR-459 cedo.", motorista: "Márcio Oliveira", criadoEm: "2026-08-12T08:05:00-03:00" },
    { id: "sim-008", pontoId: "pous-005", nota: 5, comentario: "Parada sossegada para descansar e jantar no mesmo lugar.", motorista: "Gilberto R.", criadoEm: "2026-08-10T18:50:00-03:00" },
  ],

  // ── Funções utilitárias ──────────────────────────────────

  /**
   * Converte metros para exibição legível.
   * Ex.: 485320 → "485 km"  |  920 → "920 m"
   */
  formatarDistancia(metros) {
    if (metros >= 1000) {
      const km = metros / 1000;
      // Para rotas longas, não precisamos de decimais; para médias, 1 casa
      if (km >= 100) return `${km.toFixed(0)} km`;
      return `${km.toFixed(1)} km`;
    }
    return `${Math.round(metros)} m`;
  },

  /**
   * Converte segundos para exibição legível.
   * Ex.: 22800 → "6h 20min"  |  3600 → "1h"  |  540 → "9 min"
   */
  formatarDuracao(segundos) {
    const h = Math.floor(segundos / 3600);
    const m = Math.floor((segundos % 3600) / 60);
    const s = Math.floor(segundos % 60);
    if (h > 0) {
      return m === 0 ? `${h}h` : `${h}h ${m}min`;
    }
    if (m > 0) {
      return s === 0 ? `${m} min` : `${m} min ${s}s`;
    }
    return `${s} s`;
  },

  calcularDistanciaKm(origem, destino) {
    const lat1 = Number(Array.isArray(origem) ? origem[0] : origem?.lat);
    const lon1 = Number(Array.isArray(origem) ? origem[1] : origem?.lon);
    const lat2 = Number(Array.isArray(destino) ? destino[0] : destino?.lat);
    const lon2 = Number(Array.isArray(destino) ? destino[1] : destino?.lon);
    if (![lat1, lon1, lat2, lon2].every(Number.isFinite)) return null;
    const rad = (graus) => graus * Math.PI / 180;
    const dLat = rad(lat2 - lat1);
    const dLon = rad(lon2 - lon1);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
    return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  },

  formatarDistanciaKm(km) {
    if (!Number.isFinite(km)) return "Distância indisponível";
    if (km < 1) return `${Math.max(50, Math.round(km * 1000 / 50) * 50)} m`;
    return km < 10 ? `${km.toFixed(1)} km` : `${Math.round(km)} km`;
  },
};
