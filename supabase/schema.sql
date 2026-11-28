-- =====================================================================
-- Faunáticos · esquema do banco (Supabase / PostgreSQL)
-- Gerado a partir do banco em produção, sem dados de usuários.
-- Rode no SQL Editor de um projeto Supabase novo.
-- Depois troque SEU-PROJETO (função definir_minha_foto) pelo ref do seu projeto.
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------
-- 1. TABELAS
-- ---------------------------------------------------------------------

-- Quem pode entrar e com qual papel (adm | adestrador | aluno)
create table public.liberados (
  email                 text primary key check (email = lower(email)),
  nome                  text not null default '',
  papel                 text not null default 'aluno' check (papel in ('adm', 'adestrador', 'aluno')),
  ativo                 boolean not null default true,
  criado_em             timestamptz not null default now(),
  trocar_senha          boolean not null default true,
  boas_vindas_vista     boolean not null default false,
  foto_url              text not null default '',
  apelido               text not null default '',
  cadastrado_por        text not null default '',
  aceite_privacidade_em timestamptz
);

create table public.trilhas (
  id        uuid primary key default gen_random_uuid(),
  titulo    text not null default '',
  descricao text not null default '',
  ordem     integer not null default 0,
  criado_em timestamptz not null default now()
);

create table public.aulas (
  id          uuid primary key default gen_random_uuid(),
  titulo      text not null,
  descricao   text not null default '',
  youtube_url text not null default '',
  ordem       integer not null default 0,
  criado_em   timestamptz not null default now(),
  trilha_id   uuid references public.trilhas(id) on delete set null
);

create table public.aulas_assistidas (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  aula_id uuid not null references public.aulas(id) on delete cascade,
  primary key (user_id, aula_id)
);

create table public.exercicios (
  id         uuid primary key default gen_random_uuid(),
  comando    text not null default 'Comando limitador',
  titulo     text not null,
  instrucoes text not null default '',
  minutos    integer not null default 15 check (minutos > 0),
  ordem      integer not null default 0,
  criado_em  timestamptz not null default now(),
  video_url  text not null default '',
  trilha_id  uuid references public.trilhas(id) on delete set null
);

-- Um aluno pode ter vários cães: a evolução é por cão
create table public.caes (
  id         uuid primary key default gen_random_uuid(),
  dono       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  dono_email text not null default lower(coalesce(auth.jwt() ->> 'email', '')),
  nome       text not null,
  criado_em  timestamptz not null default now(),
  foto_url   text not null default ''
);

-- Fases concluídas (gamificação)
create table public.progresso (
  cao_id        uuid not null references public.caes(id) on delete cascade,
  exercicio_id  uuid not null references public.exercicios(id) on delete cascade,
  concluido     boolean not null default false,
  atualizado_em timestamptz not null default now(),
  primary key (cao_id, exercicio_id)
);

-- Treinos registrados pelo cronômetro
create table public.treinos (
  id           uuid primary key default gen_random_uuid(),
  cao_id       uuid not null references public.caes(id) on delete cascade,
  exercicio_id uuid not null references public.exercicios(id) on delete cascade,
  segundos     integer not null check (segundos > 0),
  nota         text not null default '',
  data         timestamptz not null default now()
);

create table public.eventos (
  id                uuid primary key default gen_random_uuid(),
  titulo            text not null,
  descricao         text not null default '',
  inicio            timestamptz not null,
  local             text not null default '',
  link              text not null default '',
  ativo             boolean not null default true,
  criado_em         timestamptz not null default now(),
  formato           text not null default 'presencial' check (formato in ('online', 'presencial')),
  duracao_min       integer not null default 60 check (duracao_min between 5 and 1440),
  google_id         text not null default '',
  meet_auto         boolean not null default false,
  convites_enviados boolean not null default false
);

-- Tabelas de configuração com uma única linha (id = 1)
create table public.boas_vindas (
  id            integer primary key default 1 check (id = 1),
  titulo        text not null default '',
  mensagem      text not null default '',
  ebook_titulo  text not null default '',
  ebook_url     text not null default '',
  ativo         boolean not null default true,
  atualizado_em timestamptz not null default now()
);

create table public.suporte (
  id            integer primary key default 1 check (id = 1),
  whatsapp      text not null default '',
  horario       text not null default '',
  atualizado_em timestamptz not null default now()
);

create table public.integracao_agenda (
  id            integer primary key default 1 check (id = 1),
  url           text not null default '',
  segredo       text not null default '',
  conta         text not null default '',
  atualizado_em timestamptz not null default now()
);

create table public.pagamento_config (
  id              integer primary key default 1 check (id = 1),
  infinite_handle text not null default '',
  ativo           boolean not null default false,
  atualizado_em   timestamptz not null default now()
);

-- Vendas (módulo preparado para a próxima fase)
create table public.planos (
  id             uuid primary key default gen_random_uuid(),
  nome           text not null,
  descricao      text not null default '',
  preco_centavos integer not null check (preco_centavos >= 100),
  periodo        text not null default 'mensal' check (periodo in ('mensal', 'anual', 'unico')),
  ativo          boolean not null default true,
  ordem          integer not null default 0,
  criado_em      timestamptz not null default now()
);

create table public.pedidos (
  id              uuid primary key default gen_random_uuid(),
  token           text not null default encode(extensions.gen_random_bytes(16), 'hex'),
  plano_id        uuid references public.planos(id) on delete set null,
  plano_nome      text not null default '',
  periodo         text not null default '',
  valor_centavos  integer not null,
  nome            text not null default '',
  email           text not null,
  whatsapp        text not null default '',
  status          text not null default 'pendente' check (status in ('pendente', 'pago', 'cancelado')),
  checkout_url    text not null default '',
  invoice_slug    text not null default '',
  transaction_nsu text not null default '',
  capture_method  text not null default '',
  receipt_url     text not null default '',
  pago_em         timestamptz,
  acesso_criado   boolean not null default false,
  criado_em       timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 2. FUNÇÕES DE PAPEL (usadas pelas políticas RLS)
-- ---------------------------------------------------------------------

create or replace function public.papel_atual() returns text
language sql stable security definer set search_path to 'public' as $$
  select l.papel from public.liberados l
  where l.email = lower(coalesce(auth.jwt() ->> 'email', '')) and l.ativo
  limit 1
$$;

create or replace function public.e_ativo() returns boolean
language sql stable as $$ select public.papel_atual() is not null $$;

create or replace function public.e_staff() returns boolean
language sql stable as $$ select coalesce(public.papel_atual() in ('adm', 'adestrador'), false) $$;

create or replace function public.e_adm() returns boolean
language sql stable as $$ select coalesce(public.papel_atual() = 'adm', false) $$;

create or replace function public.dono_do_cao(c uuid) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from public.caes where id = c and dono = auth.uid())
$$;

-- ---------------------------------------------------------------------
-- 3. GESTÃO DE ACESSO (login criado pela equipe, senha aleatória)
-- ---------------------------------------------------------------------

create or replace function public._senha_aleatoria() returns text
language plpgsql set search_path to 'public', 'extensions' as $$
declare
  alfabeto text := 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
  b bytea := extensions.gen_random_bytes(10);
  s text := '';
  i int;
begin
  for i in 0..9 loop
    s := s || substr(alfabeto, (get_byte(b, i) % length(alfabeto)) + 1, 1);
  end loop;
  return s;
end $$;

create or replace function public._criar_usuario(p_email text, p_senha text, p_nome text) returns uuid
language plpgsql security definer set search_path to 'public', 'extensions', 'auth' as $$
declare uid uuid := gen_random_uuid();
begin
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, email_change, email_change_token_new, recovery_token)
  values ('00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated', p_email,
    extensions.crypt(p_senha, extensions.gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}'::jsonb, jsonb_build_object('nome', p_nome), now(), now(),
    '', '', '', '');
  insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), uid, uid::text,
    jsonb_build_object('sub', uid::text, 'email', p_email, 'email_verified', true), 'email', now(), now(), now());
  return uid;
end $$;

-- Equipe cadastra o aluno e recebe a senha gerada (mostrada uma única vez)
create or replace function public.criar_acesso(p_email text, p_nome text, p_papel text default 'aluno') returns text
language plpgsql security definer set search_path to 'public', 'extensions', 'auth' as $$
declare e text := lower(trim(p_email)); pw text; pap text := coalesce(nullif(p_papel, ''), 'aluno');
  quem text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  if not public.e_staff() then raise exception 'SEM_PERMISSAO'; end if;
  if pap <> 'aluno' and not public.e_adm() then raise exception 'SEM_PERMISSAO'; end if;
  if e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'EMAIL_INVALIDO'; end if;
  if exists (select 1 from auth.users where lower(email) = e) then raise exception 'JA_TEM_LOGIN'; end if;
  insert into public.liberados (email, nome, papel, ativo, trocar_senha, cadastrado_por, criado_em)
    values (e, coalesce(p_nome, ''), pap, true, true, quem, now())
    on conflict (email) do update set nome = excluded.nome, papel = excluded.papel, ativo = true, trocar_senha = true,
      cadastrado_por = excluded.cadastrado_por, criado_em = now();
  pw := public._senha_aleatoria();
  perform public._criar_usuario(e, pw, coalesce(p_nome, ''));
  return pw;
end $$;

create or replace function public.nova_senha(p_email text) returns text
language plpgsql security definer set search_path to 'public', 'extensions', 'auth' as $$
declare e text := lower(trim(p_email)); pw text; pap text;
begin
  select papel into pap from public.liberados where email = e;
  if pap is null then raise exception 'NAO_ENCONTRADO'; end if;
  if not (public.e_adm() or (public.e_staff() and pap = 'aluno')) then raise exception 'SEM_PERMISSAO'; end if;
  pw := public._senha_aleatoria();
  if exists (select 1 from auth.users where lower(email) = e) then
    update auth.users set encrypted_password = extensions.crypt(pw, extensions.gen_salt('bf')),
      email_confirmed_at = coalesce(email_confirmed_at, now()), updated_at = now() where lower(email) = e;
  else
    perform public._criar_usuario(e, pw, (select nome from public.liberados where email = e));
  end if;
  update public.liberados set trocar_senha = true where email = e;
  return pw;
end $$;

create or replace function public.remover_acesso(p_email text) returns void
language plpgsql security definer set search_path to 'public', 'auth' as $$
declare e text := lower(trim(p_email)); pap text;
begin
  select papel into pap from public.liberados where email = e;
  if pap is null then return; end if;
  if not (public.e_adm() or (public.e_staff() and pap = 'aluno')) then raise exception 'SEM_PERMISSAO'; end if;
  if e = lower(coalesce(auth.jwt() ->> 'email', '')) then raise exception 'SEM_PERMISSAO'; end if;
  delete from public.liberados where email = e;
  delete from auth.users where lower(email) = e;
end $$;

create or replace function public.alterar_meu_email(p_novo text) returns void
language plpgsql security definer set search_path to 'public', 'auth' as $$
declare antigo text := lower(coalesce(auth.jwt() ->> 'email', '')); novo text := lower(trim(p_novo)); uid uuid := auth.uid();
begin
  if uid is null or not public.e_ativo() then raise exception 'SEM_PERMISSAO'; end if;
  if novo !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'EMAIL_INVALIDO'; end if;
  if novo = antigo then return; end if;
  if exists (select 1 from auth.users where lower(email) = novo) or exists (select 1 from public.liberados where email = novo) then
    raise exception 'EMAIL_EM_USO';
  end if;
  update auth.users set email = novo, email_change = '', email_change_token_new = '', updated_at = now() where id = uid;
  update auth.identities set identity_data = identity_data || jsonb_build_object('email', novo), updated_at = now()
    where user_id = uid and provider = 'email';
  update public.liberados set email = novo where email = antigo;
  update public.liberados set cadastrado_por = novo where cadastrado_por = antigo;
  update public.caes set dono_email = novo where dono = uid;
end $$;

create or replace function public.meu_acesso() returns json
language sql stable security definer set search_path to 'public' as $$
  select json_build_object('papel', l.papel, 'trocar_senha', l.trocar_senha, 'nome', l.nome, 'boas_vindas_vista', l.boas_vindas_vista, 'foto_url', l.foto_url, 'apelido', l.apelido)
  from public.liberados l
  where l.email = lower(coalesce(auth.jwt() ->> 'email', '')) and l.ativo
  limit 1
$$;

create or replace function public.senha_trocada() returns void
language sql security definer set search_path to 'public' as $$
  update public.liberados set trocar_senha = false where email = lower(coalesce(auth.jwt() ->> 'email', ''))
$$;

create or replace function public.definir_apelido(p_apelido text) returns void
language plpgsql security definer set search_path to 'public' as $$
declare a text := left(btrim(coalesce(p_apelido, '')), 40);
begin
  if auth.uid() is null or not public.e_ativo() then raise exception 'SEM_PERMISSAO'; end if;
  update public.liberados set apelido = a where email = lower(coalesce(auth.jwt() ->> 'email', ''));
end $$;

-- Só aceita foto que esteja na pasta da própria pessoa no bucket "avatares"
create or replace function public.definir_minha_foto(p_url text) returns void
language plpgsql security definer set search_path to 'public' as $$
declare u text := coalesce(p_url, '');
begin
  if auth.uid() is null or not public.e_ativo() then raise exception 'SEM_PERMISSAO'; end if;
  if u <> '' and u not like 'https://SEU-PROJETO.supabase.co/storage/v1/object/public/avatares/' || auth.uid()::text || '/%' then
    raise exception 'SEM_PERMISSAO';
  end if;
  update public.liberados set foto_url = u where email = lower(coalesce(auth.jwt() ->> 'email', ''));
end $$;

create or replace function public.aceitar_privacidade() returns void
language sql security definer set search_path to 'public' as $$
  update liberados
  set aceite_privacidade_em = date_trunc('second', now())
  where lower(email) = lower(auth.jwt() ->> 'email')
    and aceite_privacidade_em is null;
$$;

create or replace function public.boas_vindas_ok() returns void
language sql security definer set search_path to 'public' as $$
  update public.liberados set boas_vindas_vista = true where email = lower(coalesce(auth.jwt() ->> 'email', ''))
$$;

create or replace function public.resetar_boas_vindas() returns void
language plpgsql security definer set search_path to 'public' as $$
begin
  if not public.e_staff() then raise exception 'SEM_PERMISSAO'; end if;
  update public.liberados set boas_vindas_vista = false where true;
end $$;

create or replace function public.ultimos_acessos() returns table(email text, ultimo_acesso timestamptz)
language sql stable security definer set search_path to 'public', 'auth' as $$
  select l.email::text, u.last_sign_in_at
  from public.liberados l
  join auth.users u on lower(u.email) = lower(l.email)
  where public.e_staff() and (public.e_adm() or l.papel = 'aluno');
$$;

create or replace function public.emails_alunos_ativos() returns setof text
language sql stable security definer set search_path to 'public' as $$
  select lower(email) from public.liberados where e_staff() and ativo and papel = 'aluno' order by email
$$;

create or replace function public.existe_login(p_email text) returns boolean
language sql stable security definer set search_path to 'public', 'auth' as $$
  select exists (select 1 from auth.users where lower(email) = lower(btrim(coalesce(p_email, ''))))
$$;

-- Funções internas: só o servidor (service_role) chama
revoke all on function public._criar_usuario(text, text, text) from public, anon, authenticated;
revoke all on function public._senha_aleatoria() from public, anon, authenticated;
revoke all on function public.existe_login(text) from public, anon, authenticated;
revoke all on function public.emails_alunos_ativos() from public, anon;
grant execute on function public.emails_alunos_ativos() to authenticated;

-- ---------------------------------------------------------------------
-- 4. TRIGGERS DE PROTEÇÃO
-- ---------------------------------------------------------------------

-- Ninguém cria conta sozinho: só e-mails liberados pela equipe
create or replace function public.bloquear_nao_liberados() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  if not exists (select 1 from public.liberados where email = lower(new.email) and ativo) then
    raise exception 'ACESSO_NAO_LIBERADO';
  end if;
  return new;
end $$;

create trigger bloquear_nao_liberados
  before insert on auth.users
  for each row execute function public.bloquear_nao_liberados();

-- Aluno não consegue mudar o próprio papel, ativar-se ou trocar e-mail direto na tabela
create or replace function public._proteger_liberados() returns trigger
language plpgsql set search_path to 'public' as $$
declare eu text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  if current_user not in ('authenticated', 'anon') then return new; end if;
  if public.e_adm() then return new; end if;
  if tg_op = 'INSERT' then
    if public.e_staff() and new.papel = 'aluno' then return new; end if;
    raise exception 'SEM_PERMISSAO';
  end if;
  if public.e_staff() and old.papel = 'aluno' and new.papel = 'aluno' then return new; end if;
  if old.email <> eu then raise exception 'SEM_PERMISSAO'; end if;
  if new.papel is distinct from old.papel
     or new.ativo is distinct from old.ativo
     or new.email is distinct from old.email then
    raise exception 'SEM_PERMISSAO';
  end if;
  return new;
end $$;

create trigger proteger_liberados
  before insert or update on public.liberados
  for each row execute function public._proteger_liberados();

-- ---------------------------------------------------------------------
-- 5. ROW LEVEL SECURITY
-- ---------------------------------------------------------------------

alter table public.liberados         enable row level security;
alter table public.trilhas           enable row level security;
alter table public.aulas             enable row level security;
alter table public.aulas_assistidas  enable row level security;
alter table public.exercicios        enable row level security;
alter table public.caes              enable row level security;
alter table public.progresso         enable row level security;
alter table public.treinos           enable row level security;
alter table public.eventos           enable row level security;
alter table public.boas_vindas       enable row level security;
alter table public.suporte           enable row level security;
alter table public.integracao_agenda enable row level security;
alter table public.pagamento_config  enable row level security;
alter table public.planos            enable row level security;
alter table public.pedidos           enable row level security;

-- liberados
create policy liberados_ver    on public.liberados for select to authenticated using (e_staff() or email = lower(coalesce(auth.jwt() ->> 'email', '')));
create policy liberados_criar  on public.liberados for insert to authenticated with check (e_adm() or (e_staff() and papel = 'aluno'));
create policy liberados_editar on public.liberados for update to authenticated using (e_adm() or (e_staff() and papel = 'aluno')) with check (e_adm() or (e_staff() and papel = 'aluno'));
create policy liberados_apagar on public.liberados for delete to authenticated using (e_adm() or (e_staff() and papel = 'aluno'));

-- conteúdo: aluno ativo lê, equipe edita
create policy trilhas_ver        on public.trilhas     for select to authenticated using (e_ativo() or e_staff());
create policy trilhas_gerir      on public.trilhas     for all    to authenticated using (e_staff()) with check (e_staff());
create policy aulas_ver          on public.aulas       for select to authenticated using (e_ativo());
create policy aulas_gerir        on public.aulas       for all    to authenticated using (e_staff()) with check (e_staff());
create policy exercicios_ver     on public.exercicios  for select to authenticated using (e_ativo());
create policy exercicios_gerir   on public.exercicios  for all    to authenticated using (e_staff()) with check (e_staff());
create policy eventos_ver        on public.eventos     for select to authenticated using (e_ativo() and (ativo or e_staff()));
create policy eventos_gerir      on public.eventos     for all    to authenticated using (e_staff()) with check (e_staff());
create policy boas_vindas_ver    on public.boas_vindas for select to authenticated using (e_ativo());
create policy boas_vindas_gerir  on public.boas_vindas for all    to authenticated using (e_staff()) with check (e_staff());
create policy suporte_ver        on public.suporte     for select to authenticated using (e_ativo());
create policy suporte_gerir      on public.suporte     for all    to authenticated using (e_staff()) with check (e_staff());

-- dados do aluno: cada um só mexe no que é seu; a equipe só lê
create policy assistidas_proprias on public.aulas_assistidas for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid() and e_ativo());
create policy caes_ver    on public.caes for select to authenticated using ((dono = auth.uid() and e_ativo()) or e_staff());
create policy caes_criar  on public.caes for insert to authenticated with check (dono = auth.uid() and e_ativo());
create policy caes_editar on public.caes for update to authenticated using (dono = auth.uid() and e_ativo()) with check (dono = auth.uid());
create policy caes_apagar on public.caes for delete to authenticated using (dono = auth.uid() and e_ativo());
create policy progresso_ver   on public.progresso for select to authenticated using (dono_do_cao(cao_id) or e_staff());
create policy progresso_gerir on public.progresso for all    to authenticated using (dono_do_cao(cao_id) and e_ativo()) with check (dono_do_cao(cao_id) and e_ativo());
create policy treinos_ver     on public.treinos   for select to authenticated using (dono_do_cao(cao_id) or e_staff());
create policy treinos_gerir   on public.treinos   for all    to authenticated using (dono_do_cao(cao_id) and e_ativo()) with check (dono_do_cao(cao_id) and e_ativo());

-- configurações sensíveis: só a equipe
create policy integracao_agenda_staff on public.integracao_agenda for all to authenticated using (e_staff()) with check (e_staff());
create policy pagcfg_staff            on public.pagamento_config  for all to authenticated using (e_staff()) with check (e_staff());

-- vendas: planos ativos são públicos; pedidos só a equipe vê (o checkout roda na Edge Function)
create policy planos_ver_publico  on public.planos  for select to anon, authenticated using (ativo or e_staff());
create policy planos_gerir        on public.planos  for all    to authenticated using (e_staff()) with check (e_staff());
create policy pedidos_staff_ver    on public.pedidos for select to authenticated using (e_staff());
create policy pedidos_staff_editar on public.pedidos for update to authenticated using (e_staff()) with check (e_staff());
create policy pedidos_staff_apagar on public.pedidos for delete to authenticated using (e_staff());

-- ---------------------------------------------------------------------
-- 6. STORAGE: fotos de perfil e dos cães
-- ---------------------------------------------------------------------

insert into storage.buckets (id, name, public) values ('avatares', 'avatares', true)
on conflict (id) do nothing;

create policy avatares_ver_proprio on storage.objects for select to authenticated
  using (bucket_id = 'avatares' and (storage.foldername(name))[1] = auth.uid()::text);
create policy avatares_enviar on storage.objects for insert to authenticated
  with check (bucket_id = 'avatares' and (storage.foldername(name))[1] = auth.uid()::text and public.e_ativo());
create policy avatares_trocar on storage.objects for update to authenticated
  using (bucket_id = 'avatares' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'avatares' and (storage.foldername(name))[1] = auth.uid()::text);
create policy avatares_apagar on storage.objects for delete to authenticated
  using (bucket_id = 'avatares' and (storage.foldername(name))[1] = auth.uid()::text);

-- ---------------------------------------------------------------------
-- 7. PRIMEIRO ACESSO (rode uma vez, com o seu e-mail)
-- ---------------------------------------------------------------------
-- insert into public.liberados (email, nome, papel) values ('voce@exemplo.com', 'Seu nome', 'adm');
-- select public._criar_usuario('voce@exemplo.com', 'uma-senha-forte', 'Seu nome');
