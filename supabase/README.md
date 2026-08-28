# Configuração do Supabase

1. Crie um projeto gratuito em https://supabase.com/dashboard.
2. Em **Authentication > Providers**, deixe o provedor **Email** habilitado. Para testes mais simples, em **Authentication > Settings**, desative temporariamente a confirmação de e-mail; em produção, mantenha-a ativa.
3. Abra **SQL Editor**, crie uma consulta, cole todo o conteúdo de `schema.sql` e execute uma vez.
4. Em **Connect > App framework > JavaScript**, copie a Project URL e a chave `sb_publishable_...`.
5. Em `js/config.js`, preencha `SUPABASE_URL` e `SUPABASE_PUBLISHABLE_KEY`. Nunca use uma chave `sb_secret` ou `service_role` neste arquivo.
6. Publique o site em um servidor HTTP/HTTPS (GitHub Pages, Netlify ou Vercel). A confirmação de e-mail e a geolocalização não funcionam corretamente abrindo o HTML diretamente como arquivo.
7. Cadastre um usuário, entre e crie um bloqueio. Abra o site em outro navegador para confirmar a sincronização em tempo real.

O plano Free atual oferece banco PostgreSQL de 500 MB, Realtime e até 50 mil usuários ativos mensais. Projetos gratuitos são pausados após uma semana sem atividade: https://supabase.com/pricing
