-- Execute este arquivo no SQL Editor do Supabase.
-- Ele é seguro para executar novamente: não apaga tabelas nem bloqueios existentes.

create table if not exists public.perfis (
  id uuid primary key references auth.users(id) on delete cascade,
  nome text not null default '',
  usuario text not null unique,
  telefone text not null default '',
  empresa text not null default '',
  cnh text not null default '',
  caminhao text not null default '',
  veiculo_categoria text not null default 'toco_2e',
  bio text not null default '',
  foto text not null default '',
  perfil text not null default 'Motorista',
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create table if not exists public.bloqueios (
  id uuid primary key default gen_random_uuid(),
  geometry jsonb not null,
  properties jsonb not null default '{}'::jsonb,
  criado_por uuid not null references auth.users(id) on delete cascade,
  autor_nome text not null default 'Usuário',
  autor_usuario text not null default 'desconhecido',
  causa text not null default 'outro',
  observacao text not null default '',
  veiculo_categoria text not null default 'nao_informado',
  ativo boolean not null default true,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

alter table public.perfis add column if not exists veiculo_categoria text not null default 'toco_2e';
alter table public.perfis alter column veiculo_categoria set default 'toco_2e';
alter table public.perfis drop constraint if exists perfis_veiculo_categoria_valida;
update public.perfis
set veiculo_categoria = case veiculo_categoria
  when 'mini' then 'caminhao_3_4'
  when 'vuc' then 'caminhao_3_4'
  when 'toco' then 'toco_2e'
  when 'truck' then 'trucado_3e'
  when 'carreta' then 'carreta_5e'
  when 'bitrem' then 'bitrem_7e'
  when 'rodotrem' then 'rodotrem_9e'
  else veiculo_categoria
end
where veiculo_categoria in ('mini', 'vuc', 'toco', 'truck', 'carreta', 'bitrem', 'rodotrem');
update public.perfis
set veiculo_categoria = 'toco_2e'
where veiculo_categoria not in (
  'caminhao_3_4', 'toco_2e', 'trucado_3e',
  'carreta_4e', 'carreta_5e', 'carreta_6e', 'bitrem_7e', 'rodotrem_9e'
);
alter table public.perfis add constraint perfis_veiculo_categoria_valida check (veiculo_categoria in (
  'caminhao_3_4', 'toco_2e', 'trucado_3e',
  'carreta_4e', 'carreta_5e', 'carreta_6e', 'bitrem_7e', 'rodotrem_9e'
));

-- Caso a tabela bloqueios tenha sido criada em uma tentativa anterior, completa
-- as colunas que o aplicativo precisa sem remover os registros existentes.
alter table public.bloqueios add column if not exists geometry jsonb;
alter table public.bloqueios add column if not exists properties jsonb not null default '{}'::jsonb;
alter table public.bloqueios add column if not exists criado_por uuid references auth.users(id) on delete cascade;
alter table public.bloqueios add column if not exists autor_nome text not null default 'Usuário';
alter table public.bloqueios add column if not exists autor_usuario text not null default 'desconhecido';
alter table public.bloqueios add column if not exists causa text not null default 'outro';
alter table public.bloqueios add column if not exists observacao text not null default '';
alter table public.bloqueios add column if not exists veiculo_categoria text not null default 'nao_informado';
alter table public.bloqueios add column if not exists ativo boolean not null default true;
alter table public.bloqueios add column if not exists criado_em timestamptz not null default now();
alter table public.bloqueios add column if not exists atualizado_em timestamptz not null default now();

alter table public.bloqueios drop constraint if exists bloqueios_causa_valida;
alter table public.bloqueios add constraint bloqueios_causa_valida check (causa in (
  'rua_estreita', 'fiacao_baixa', 'curva_fechada', 'ponte_baixa',
  'limite_peso', 'obra', 'alagamento', 'deslizamento', 'acidente',
  'arvore_caida', 'pavimento_intransitavel', 'restricao_caminhoes', 'outro'
));
alter table public.bloqueios drop constraint if exists bloqueios_observacao_tamanho;
alter table public.bloqueios add constraint bloqueios_observacao_tamanho check (char_length(observacao) <= 300);
alter table public.bloqueios drop constraint if exists bloqueios_veiculo_categoria_valida;
update public.bloqueios
set veiculo_categoria = case veiculo_categoria
  when 'mini' then 'caminhao_3_4'
  when 'vuc' then 'caminhao_3_4'
  when 'toco' then 'toco_2e'
  when 'truck' then 'trucado_3e'
  when 'carreta' then 'carreta_5e'
  when 'bitrem' then 'bitrem_7e'
  when 'rodotrem' then 'rodotrem_9e'
  else veiculo_categoria
end
where veiculo_categoria in ('mini', 'vuc', 'toco', 'truck', 'carreta', 'bitrem', 'rodotrem');
update public.bloqueios
set veiculo_categoria = 'nao_informado'
where veiculo_categoria not in (
  'nao_informado', 'caminhao_3_4', 'toco_2e', 'trucado_3e',
  'carreta_4e', 'carreta_5e', 'carreta_6e', 'bitrem_7e', 'rodotrem_9e'
);
alter table public.bloqueios add constraint bloqueios_veiculo_categoria_valida check (veiculo_categoria in (
  'nao_informado', 'caminhao_3_4', 'toco_2e', 'trucado_3e',
  'carreta_4e', 'carreta_5e', 'carreta_6e', 'bitrem_7e', 'rodotrem_9e'
));

-- Preserva os registros antigos e preenche a autoria visível quando o perfil
-- correspondente ainda existe.
update public.bloqueios as b
set autor_nome = coalesce(nullif(p.nome, ''), 'Usuário'),
    autor_usuario = coalesce(nullif(p.usuario, ''), 'desconhecido')
from public.perfis as p
where b.criado_por = p.id
  and (b.autor_usuario = 'desconhecido' or b.autor_nome = 'Usuário');

create table if not exists public.solicitacoes_remocao (
  id uuid primary key default gen_random_uuid(),
  bloqueio_id uuid,
  solicitado_por uuid not null references auth.users(id) on delete cascade,
  solicitante_nome text not null default 'Usuário',
  solicitante_usuario text not null default 'desconhecido',
  bloqueio_causa text not null default 'outro',
  bloqueio_autor_usuario text not null default 'desconhecido',
  motivo text not null,
  status text not null default 'pendente',
  decidido_por uuid references auth.users(id) on delete set null,
  resposta_admin text not null default '',
  criado_em timestamptz not null default now(),
  decidido_em timestamptz,
  constraint solicitacoes_remocao_bloqueio_fk
    foreign key (bloqueio_id) references public.bloqueios(id) on delete set null,
  constraint solicitacoes_remocao_motivo_tamanho check (char_length(trim(motivo)) between 10 and 500),
  constraint solicitacoes_remocao_status_valido check (status in ('pendente', 'aprovada', 'recusada', 'cancelada'))
);

-- Preferência individual: o bloqueio continua ativo e visível globalmente,
-- mas deixa de participar somente das rotas deste usuário.
create table if not exists public.bloqueios_ignorados (
  bloqueio_id uuid not null references public.bloqueios(id) on delete cascade,
  ignorado_por uuid not null references auth.users(id) on delete cascade,
  ignorado_em timestamptz not null default now(),
  primary key (bloqueio_id, ignorado_por)
);
create index if not exists bloqueios_ignorados_usuario_idx
on public.bloqueios_ignorados (ignorado_por, ignorado_em desc);

-- Preferência inversa: força um bloqueio dimensional liberado pela categoria
-- a participar somente das rotas do usuário que optou por mais cautela.
create table if not exists public.bloqueios_ativados (
  bloqueio_id uuid not null references public.bloqueios(id) on delete cascade,
  ativado_por uuid not null references auth.users(id) on delete cascade,
  ativado_em timestamptz not null default now(),
  primary key (bloqueio_id, ativado_por)
);
create index if not exists bloqueios_ativados_usuario_idx
on public.bloqueios_ativados (ativado_por, ativado_em desc);

create unique index if not exists solicitacoes_remocao_pendente_unica_idx
on public.solicitacoes_remocao (bloqueio_id, solicitado_por)
where status = 'pendente';
create index if not exists solicitacoes_remocao_status_criado_idx
on public.solicitacoes_remocao (status, criado_em desc);

create unique index if not exists perfis_usuario_unico_idx on public.perfis (usuario);
create index if not exists bloqueios_ativos_criado_em_idx on public.bloqueios (ativo, criado_em);

create or replace function public.usuario_eh_admin(usuario_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    exists (
      select 1 from public.perfis
      where id = usuario_id
        and lower(trim(perfil)) in ('admin', 'administrador')
    )
    or exists (
      select 1 from auth.users
      where id = usuario_id
        and lower(trim(email)) = 'adminrotta@gmail.com'
    );
$$;

-- Atualiza a preferência individual de forma atômica. Assim um mesmo usuário
-- nunca consegue manter o mesmo bloqueio simultaneamente ignorado e ativado.
create or replace function public.definir_preferencia_bloqueio(
  alvo_bloqueio_id uuid,
  nova_preferencia text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  usuario_atual uuid := auth.uid();
  autor_bloqueio uuid;
begin
  if usuario_atual is null then
    raise exception 'É necessário estar autenticado para alterar esta preferência.';
  end if;
  if nova_preferencia not in ('padrao', 'ignorado', 'ativado') then
    raise exception 'Preferência de bloqueio inválida.';
  end if;

  select criado_por into autor_bloqueio
  from public.bloqueios
  where id = alvo_bloqueio_id and ativo = true;
  if not found then
    raise exception 'Bloqueio ativo não encontrado.';
  end if;
  if nova_preferencia = 'ignorado' and autor_bloqueio = usuario_atual then
    raise exception 'O autor não pode ignorar o próprio bloqueio.';
  end if;

  delete from public.bloqueios_ignorados
  where bloqueio_id = alvo_bloqueio_id and ignorado_por = usuario_atual;
  delete from public.bloqueios_ativados
  where bloqueio_id = alvo_bloqueio_id and ativado_por = usuario_atual;

  if nova_preferencia = 'ignorado' then
    insert into public.bloqueios_ignorados (bloqueio_id, ignorado_por)
    values (alvo_bloqueio_id, usuario_atual);
  elsif nova_preferencia = 'ativado' then
    insert into public.bloqueios_ativados (bloqueio_id, ativado_por)
    values (alvo_bloqueio_id, usuario_atual);
  end if;
end;
$$;

-- Promove a conta administrativa já existente. A senha nunca deve ser
-- armazenada no schema nem no front-end; a identidade é validada pelo Supabase Auth.
update public.perfis as p
set perfil = 'Admin',
    atualizado_em = now()
from auth.users as u
where p.id = u.id
  and lower(trim(u.email)) = 'adminrotta@gmail.com'
  and lower(trim(p.perfil)) not in ('admin', 'administrador');

create or replace function public.preencher_autoria_bloqueio()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  perfil_autor public.perfis%rowtype;
begin
  if auth.uid() is not null then
    new.criado_por := auth.uid();
  end if;
  if new.criado_por is null then
    raise exception 'É necessário estar autenticado para cadastrar um bloqueio.';
  end if;

  select * into perfil_autor from public.perfis where id = new.criado_por;
  new.autor_nome := coalesce(nullif(perfil_autor.nome, ''), 'Usuário');
  new.autor_usuario := coalesce(nullif(perfil_autor.usuario, ''), 'desconhecido');
  new.observacao := trim(coalesce(new.observacao, ''));
  new.ativo := true;
  new.criado_em := now();
  new.atualizado_em := now();
  return new;
end;
$$;

create or replace function public.preencher_solicitacao_remocao()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  perfil_solicitante public.perfis%rowtype;
  bloqueio_alvo public.bloqueios%rowtype;
begin
  if auth.uid() is null then
    raise exception 'É necessário estar autenticado para solicitar uma remoção.';
  end if;
  new.solicitado_por := auth.uid();
  new.motivo := trim(coalesce(new.motivo, ''));

  select * into bloqueio_alvo
  from public.bloqueios
  where id = new.bloqueio_id and ativo = true;
  if not found then
    raise exception 'Este bloqueio não existe mais.';
  end if;
  if bloqueio_alvo.criado_por = auth.uid() or public.usuario_eh_admin(auth.uid()) then
    raise exception 'O autor ou um administrador pode remover o bloqueio diretamente.';
  end if;

  select * into perfil_solicitante from public.perfis where id = auth.uid();
  new.solicitante_nome := coalesce(nullif(perfil_solicitante.nome, ''), 'Usuário');
  new.solicitante_usuario := coalesce(nullif(perfil_solicitante.usuario, ''), 'desconhecido');
  new.bloqueio_causa := bloqueio_alvo.causa;
  new.bloqueio_autor_usuario := bloqueio_alvo.autor_usuario;
  new.status := 'pendente';
  new.decidido_por := null;
  new.resposta_admin := '';
  new.criado_em := now();
  new.decidido_em := null;
  return new;
end;
$$;

create or replace function public.cancelar_solicitacoes_de_bloqueio_removido()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.solicitacoes_remocao
  set status = 'cancelada', decidido_em = now(),
      resposta_admin = case when resposta_admin = '' then 'O bloqueio já foi removido.' else resposta_admin end
  where bloqueio_id = old.id and status = 'pendente';
  return old;
end;
$$;

create or replace function public.decidir_solicitacao_remocao(
  solicitacao_id uuid,
  aprovar boolean,
  resposta text default ''
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  pedido public.solicitacoes_remocao%rowtype;
begin
  if not public.usuario_eh_admin(auth.uid()) then
    raise exception 'Somente um administrador pode decidir pedidos de remoção.';
  end if;

  select * into pedido
  from public.solicitacoes_remocao
  where id = solicitacao_id
  for update;
  if not found or pedido.status <> 'pendente' then
    raise exception 'Este pedido já foi analisado ou não existe.';
  end if;

  update public.solicitacoes_remocao
  set status = case when aprovar then 'aprovada' else 'recusada' end,
      decidido_por = auth.uid(), decidido_em = now(),
      resposta_admin = left(trim(coalesce(resposta, '')), 500)
  where id = solicitacao_id;

  if aprovar and pedido.bloqueio_id is not null then
    delete from public.bloqueios where id = pedido.bloqueio_id;
  end if;
  return true;
end;
$$;

create or replace function public.criar_perfil_de_usuario()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.perfis (id, nome, usuario, perfil)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'nome', ''),
    coalesce(new.raw_user_meta_data ->> 'usuario', split_part(new.email, '@', 1)),
    case
      when lower(trim(new.email)) = 'adminrotta@gmail.com' then 'Admin'
      else 'Motorista'
    end
  );
  return new;
end;
$$;

create or replace function public.atualizar_data_de_registro()
returns trigger
language plpgsql
as $$
begin
  new.atualizado_em = now();
  return new;
end;
$$;

drop trigger if exists ao_criar_usuario_criar_perfil on auth.users;
create trigger ao_criar_usuario_criar_perfil
after insert on auth.users
for each row execute procedure public.criar_perfil_de_usuario();

drop trigger if exists ao_atualizar_perfil on public.perfis;
create trigger ao_atualizar_perfil
before update on public.perfis
for each row execute procedure public.atualizar_data_de_registro();

drop trigger if exists ao_atualizar_bloqueio on public.bloqueios;
create trigger ao_atualizar_bloqueio
before update on public.bloqueios
for each row execute procedure public.atualizar_data_de_registro();

drop trigger if exists ao_criar_bloqueio_preencher_autoria on public.bloqueios;
create trigger ao_criar_bloqueio_preencher_autoria
before insert on public.bloqueios
for each row execute procedure public.preencher_autoria_bloqueio();

drop trigger if exists ao_criar_solicitacao_preencher_dados on public.solicitacoes_remocao;
create trigger ao_criar_solicitacao_preencher_dados
before insert on public.solicitacoes_remocao
for each row execute procedure public.preencher_solicitacao_remocao();

drop trigger if exists ao_remover_bloqueio_cancelar_solicitacoes on public.bloqueios;
create trigger ao_remover_bloqueio_cancelar_solicitacoes
before delete on public.bloqueios
for each row execute procedure public.cancelar_solicitacoes_de_bloqueio_removido();

alter table public.perfis enable row level security;
alter table public.bloqueios enable row level security;
alter table public.solicitacoes_remocao enable row level security;
alter table public.bloqueios_ignorados enable row level security;
alter table public.bloqueios_ativados enable row level security;

grant select on public.perfis to authenticated;
revoke update on public.perfis from authenticated;
grant update (nome, usuario, telefone, empresa, cnh, caminhao, bio, foto, veiculo_categoria) on public.perfis to authenticated;
grant select on public.bloqueios to anon, authenticated;
grant insert, delete on public.bloqueios to authenticated;
grant select, insert on public.solicitacoes_remocao to authenticated;
revoke insert, delete on public.bloqueios_ignorados from authenticated;
revoke insert, delete on public.bloqueios_ativados from authenticated;
grant select on public.bloqueios_ignorados to authenticated;
grant select on public.bloqueios_ativados to authenticated;
revoke all on function public.usuario_eh_admin(uuid) from public;
grant execute on function public.usuario_eh_admin(uuid) to authenticated;
revoke all on function public.decidir_solicitacao_remocao(uuid, boolean, text) from public;
grant execute on function public.decidir_solicitacao_remocao(uuid, boolean, text) to authenticated;
revoke all on function public.definir_preferencia_bloqueio(uuid, text) from public;
grant execute on function public.definir_preferencia_bloqueio(uuid, text) to authenticated;

drop policy if exists "Usuário lê o próprio perfil" on public.perfis;
create policy "Usuário lê o próprio perfil"
on public.perfis for select to authenticated
using ((select auth.uid()) = id);

drop policy if exists "Usuário atualiza o próprio perfil" on public.perfis;
create policy "Usuário atualiza o próprio perfil"
on public.perfis for update to authenticated
using ((select auth.uid()) = id)
with check ((select auth.uid()) = id);

drop policy if exists "Todos leem bloqueios ativos" on public.bloqueios;
create policy "Todos leem bloqueios ativos"
on public.bloqueios for select
using (ativo = true);

drop policy if exists "Usuário autenticado cria bloqueio" on public.bloqueios;
create policy "Usuário autenticado cria bloqueio"
on public.bloqueios for insert to authenticated
with check ((select auth.uid()) = criado_por);

drop policy if exists "Usuário exclui o próprio bloqueio" on public.bloqueios;
drop policy if exists "Autor ou admin exclui bloqueio" on public.bloqueios;
create policy "Autor ou admin exclui bloqueio"
on public.bloqueios for delete to authenticated
using ((select auth.uid()) = criado_por or public.usuario_eh_admin((select auth.uid())));

drop policy if exists "Solicitante ou admin lê pedido" on public.solicitacoes_remocao;
create policy "Solicitante ou admin lê pedido"
on public.solicitacoes_remocao for select to authenticated
using ((select auth.uid()) = solicitado_por or public.usuario_eh_admin((select auth.uid())));

drop policy if exists "Usuário cria pedido de remoção" on public.solicitacoes_remocao;
create policy "Usuário cria pedido de remoção"
on public.solicitacoes_remocao for insert to authenticated
with check ((select auth.uid()) = solicitado_por);

drop policy if exists "Usuário lê os próprios bloqueios ignorados" on public.bloqueios_ignorados;
create policy "Usuário lê os próprios bloqueios ignorados"
on public.bloqueios_ignorados for select to authenticated
using ((select auth.uid()) = ignorado_por);

drop policy if exists "Usuário ignora bloqueio de outra pessoa" on public.bloqueios_ignorados;
create policy "Usuário ignora bloqueio de outra pessoa"
on public.bloqueios_ignorados for insert to authenticated
with check (
  (select auth.uid()) = ignorado_por
  and exists (
    select 1 from public.bloqueios as b
    where b.id = bloqueios_ignorados.bloqueio_id
      and b.ativo = true
      and b.criado_por <> (select auth.uid())
  )
);

drop policy if exists "Usuário reativa bloqueio ignorado" on public.bloqueios_ignorados;
create policy "Usuário reativa bloqueio ignorado"
on public.bloqueios_ignorados for delete to authenticated
using ((select auth.uid()) = ignorado_por);

drop policy if exists "Usuário lê os próprios bloqueios ativados" on public.bloqueios_ativados;
create policy "Usuário lê os próprios bloqueios ativados"
on public.bloqueios_ativados for select to authenticated
using ((select auth.uid()) = ativado_por);

drop policy if exists "Usuário ativa bloqueio para si" on public.bloqueios_ativados;
create policy "Usuário ativa bloqueio para si"
on public.bloqueios_ativados for insert to authenticated
with check (
  (select auth.uid()) = ativado_por
  and exists (
    select 1 from public.bloqueios as b
    where b.id = bloqueios_ativados.bloqueio_id and b.ativo = true
  )
);

drop policy if exists "Usuário libera bloqueio ativado" on public.bloqueios_ativados;
create policy "Usuário libera bloqueio ativado"
on public.bloqueios_ativados for delete to authenticated
using ((select auth.uid()) = ativado_por);

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'bloqueios'
  ) then
    alter publication supabase_realtime add table public.bloqueios;
  end if;
end;
$$;

-- Avaliações públicas de pontos cadastrados no aplicativo. Os exemplos de
-- demonstração continuam no front-end e nunca são gravados nesta tabela.
create table if not exists public.avaliacoes (
  id uuid primary key default gen_random_uuid(),
  ponto_id text not null,
  local_nome text not null,
  tipo text not null,
  rodovia text not null default '',
  nota smallint not null,
  comentario text not null,
  criado_por uuid not null default auth.uid() references auth.users(id) on delete cascade,
  autor_nome text not null default 'Motorista Rotta',
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  constraint avaliacoes_ponto_usuario_unico unique (ponto_id, criado_por),
  constraint avaliacoes_tipo_valido check (tipo in ('posto', 'restaurante', 'pousada', 'balanca')),
  constraint avaliacoes_nota_valida check (nota between 1 and 5),
  constraint avaliacoes_comentario_tamanho check (char_length(trim(comentario)) between 10 and 400)
);

-- Mantém o identificador de usuário da avaliação separado do nome completo,
-- permitindo que a interface o mascare para motoristas e o exiba ao admin.
alter table public.avaliacoes
add column if not exists autor_usuario text not null default 'desconhecido';

create index if not exists avaliacoes_ponto_criado_idx on public.avaliacoes (ponto_id, criado_em desc);

create or replace function public.preencher_autoria_avaliacao()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  perfil_autor public.perfis%rowtype;
begin
  if tg_op = 'INSERT' and auth.uid() is null then
    raise exception 'É necessário estar autenticado para avaliar.';
  end if;
  if auth.uid() is not null then
    new.criado_por := auth.uid();
  end if;
  new.comentario := trim(new.comentario);
  new.atualizado_em := now();
  if auth.uid() is not null then
    select * into perfil_autor from public.perfis where id = auth.uid();
    new.autor_nome := coalesce(nullif(perfil_autor.nome, ''), 'Motorista Rotta');
    new.autor_usuario := coalesce(nullif(perfil_autor.usuario, ''), 'desconhecido');
  end if;
  return new;
end;
$$;

drop trigger if exists ao_salvar_avaliacao_preencher_autoria on public.avaliacoes;
create trigger ao_salvar_avaliacao_preencher_autoria
before insert or update on public.avaliacoes
for each row execute procedure public.preencher_autoria_avaliacao();

-- A execução no SQL Editor não possui auth.uid(). O preenchimento acontece
-- após recriar o gatilho para que avaliações antigas possam ser migradas.
update public.avaliacoes as a
set autor_usuario = coalesce(nullif(p.usuario, ''), 'desconhecido')
from public.perfis as p
where p.id = a.criado_por
  and a.autor_usuario = 'desconhecido';

alter table public.avaliacoes enable row level security;
grant select on public.avaliacoes to anon, authenticated;
grant insert, update, delete on public.avaliacoes to authenticated;

drop policy if exists "Todos leem avaliações" on public.avaliacoes;
create policy "Todos leem avaliações" on public.avaliacoes for select using (true);

drop policy if exists "Motorista cria avaliação" on public.avaliacoes;
create policy "Motorista cria avaliação" on public.avaliacoes for insert to authenticated
with check ((select auth.uid()) = criado_por);

drop policy if exists "Motorista atualiza a própria avaliação" on public.avaliacoes;
create policy "Motorista atualiza a própria avaliação" on public.avaliacoes for update to authenticated
using ((select auth.uid()) = criado_por) with check ((select auth.uid()) = criado_por);

drop policy if exists "Motorista exclui a própria avaliação" on public.avaliacoes;
create policy "Motorista exclui a própria avaliação" on public.avaliacoes for delete to authenticated
using ((select auth.uid()) = criado_por);

-- Confirmações recentes de operação das balanças. Cada motorista mantém uma
-- confirmação por balança e pode atualizá-la quando passar novamente no local.
create table if not exists public.confirmacoes_balanca (
  balanca_id text not null,
  confirmado_por uuid not null default auth.uid() references auth.users(id) on delete cascade,
  operando boolean not null,
  confirmado_em timestamptz not null default now(),
  primary key (balanca_id, confirmado_por),
  constraint confirmacoes_balanca_id_tamanho check (char_length(trim(balanca_id)) between 1 and 80)
);

create index if not exists confirmacoes_balanca_data_idx
on public.confirmacoes_balanca (balanca_id, confirmado_em desc);

alter table public.confirmacoes_balanca enable row level security;
grant select on public.confirmacoes_balanca to anon, authenticated;
grant insert, update on public.confirmacoes_balanca to authenticated;

drop policy if exists "Todos leem confirmações de balança" on public.confirmacoes_balanca;
create policy "Todos leem confirmações de balança"
on public.confirmacoes_balanca for select using (true);

drop policy if exists "Motorista confirma balança" on public.confirmacoes_balanca;
create policy "Motorista confirma balança"
on public.confirmacoes_balanca for insert to authenticated
with check ((select auth.uid()) = confirmado_por);

drop policy if exists "Motorista atualiza confirmação de balança" on public.confirmacoes_balanca;
create policy "Motorista atualiza confirmação de balança"
on public.confirmacoes_balanca for update to authenticated
using ((select auth.uid()) = confirmado_por)
with check ((select auth.uid()) = confirmado_por);

-- Ocorrências enviadas pela aba Pontos de apoio. O motorista só vê os seus
-- relatos; a equipe pode acompanhar a tabela pelo painel do Supabase.
create table if not exists public.ocorrencias_apoio (
  id uuid primary key default gen_random_uuid(),
  criado_por uuid not null default auth.uid() references auth.users(id) on delete cascade,
  tipo text not null,
  local_referencia text not null default '',
  mensagem text not null,
  status text not null default 'recebida',
  criado_em timestamptz not null default now(),
  constraint ocorrencias_apoio_tipo_valido check (tipo in (
    'informacao_incorreta', 'novo_ponto', 'estrutura', 'problema_app'
  )),
  constraint ocorrencias_apoio_local_tamanho check (char_length(local_referencia) <= 120),
  constraint ocorrencias_apoio_mensagem_tamanho check (char_length(trim(mensagem)) between 10 and 600),
  constraint ocorrencias_apoio_status_valido check (status in ('recebida', 'em_analise', 'resolvida'))
);

alter table public.ocorrencias_apoio enable row level security;
grant select, insert on public.ocorrencias_apoio to authenticated;

drop policy if exists "Motorista cria ocorrência de apoio" on public.ocorrencias_apoio;
create policy "Motorista cria ocorrência de apoio"
on public.ocorrencias_apoio for insert to authenticated
with check ((select auth.uid()) = criado_por);

drop policy if exists "Motorista lê as próprias ocorrências" on public.ocorrencias_apoio;
create policy "Motorista lê as próprias ocorrências"
on public.ocorrencias_apoio for select to authenticated
using ((select auth.uid()) = criado_por);

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'bloqueios_ativados'
  ) then
    alter publication supabase_realtime add table public.bloqueios_ativados;
  end if;
end;
$$;

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'bloqueios_ignorados'
  ) then
    alter publication supabase_realtime add table public.bloqueios_ignorados;
  end if;
end;
$$;

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'solicitacoes_remocao'
  ) then
    alter publication supabase_realtime add table public.solicitacoes_remocao;
  end if;
end;
$$;
