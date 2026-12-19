# Rotta

O Rotta é uma aplicação web para planejar viagens de caminhão. O projeto foi desenvolvido para a FETIN 2026 e reúne planejamento de rotas, mapa, pontos de apoio e avaliações em uma interface pensada para uso no celular.

**[Abrir o Rotta](https://rotta-fetin.vercel.app/)**

## Estrutura do projeto

```text
Rotta-FETIN/
├── index.html          # Estrutura comum da interface e ponto de entrada
├── paginas/            # HTML das telas
├── css/                # Estilos globais e por tela
├── js/
│   ├── roteador.js     # Navegação e carregamento das telas
│   ├── paginas/        # Lógica específica de cada tela
│   ├── mapas.js        # Lógica do mapa
│   ├── veiculos.js     # Perfis e dimensões dos veículos
│   ├── auth.js         # Autenticação
│   └── supabase.js     # Integração do front-end com o Supabase
├── api/
│   └── ors.js          # Função Vercel para consultar a OpenRouteService
├── supabase/
│   └── schema.sql      # Esquema do banco de dados
├── conteudos/          # Ícones e logotipos
└── manifest.json       # Metadados do aplicativo web
```

A árvore destaca os arquivos centrais; o repositório também contém os demais módulos e recursos da interface.

### Como as partes se conectam

1. **Interface:** o [`index.html`](index.html) mantém a estrutura comum. O [roteador](js/roteador.js) carrega os fragmentos HTML de [`paginas/`](paginas/) e aciona a lógica da tela. A interface usa HTML, CSS e JavaScript, com Leaflet para o mapa.
2. **Planejamento de rotas:** [`js/paginas/rota.js`](js/paginas/rota.js) usa o perfil do veículo no cálculo. A função [`api/ors.js`](api/ors.js) encaminha as consultas de rotas para veículos pesados à OpenRouteService; a chave usada pela função fica no servidor.
3. **Dados e contas:** o front-end se integra ao Supabase. O [esquema SQL](supabase/schema.sql) define as tabelas de perfis, bloqueios, avaliações, ocorrências em pontos de apoio e confirmações de balanças.

### Por onde começar no código

- **Navegação entre telas:** [`index.html`](index.html) → [`js/roteador.js`](js/roteador.js) → [`paginas/`](paginas/).
- **Cálculo de rota:** [`paginas/rota.html`](paginas/rota.html) → [`js/paginas/rota.js`](js/paginas/rota.js) → [`api/ors.js`](api/ors.js).
- **Configuração das integrações:** [`js/config.example.js`](js/config.example.js) e [`supabase/schema.sql`](supabase/schema.sql).
