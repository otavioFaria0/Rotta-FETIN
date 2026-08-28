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
  ativo boolean not null default true,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

-- Caso a tabela bloqueios tenha sido criada em uma tentativa anterior, completa
-- as colunas que o aplicativo precisa sem remover os registros existentes.
alter table public.bloqueios add column if not exists geometry jsonb;
alter table public.bloqueios add column if not exists properties jsonb not null default '{}'::jsonb;
alter table public.bloqueios add column if not exists criado_por uuid references auth.users(id) on delete cascade;
alter table public.bloqueios add column if not exists ativo boolean not null default true;
alter table public.bloqueios add column if not exists criado_em timestamptz not null default now();
alter table public.bloqueios add column if not exists atualizado_em timestamptz not null default now();

create unique index if not exists perfis_usuario_unico_idx on public.perfis (usuario);
create index if not exists bloqueios_ativos_criado_em_idx on public.bloqueios (ativo, criado_em);

create or replace function public.criar_perfil_de_usuario()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.perfis (id, nome, usuario)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'nome', ''),
    coalesce(new.raw_user_meta_data ->> 'usuario', split_part(new.email, '@', 1))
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

alter table public.perfis enable row level security;
alter table public.bloqueios enable row level security;

grant select, update on public.perfis to authenticated;
grant select on public.bloqueios to anon, authenticated;
grant insert, delete on public.bloqueios to authenticated;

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
create policy "Usuário exclui o próprio bloqueio"
on public.bloqueios for delete to authenticated
using ((select auth.uid()) = criado_por);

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
