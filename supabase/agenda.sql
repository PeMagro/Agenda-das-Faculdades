-- Agenda das Faculdades: sincronização entre o app do computador e o do iPhone.
-- Rode uma vez no SQL Editor do Supabase (mesmo projeto do Minhas Finanças). Pode rodar de novo sem problema.
--
-- Cada linha é um registro do app (tarefa, nota, matéria...) guardado como JSON, identificado por um uid.
-- Exclusões viram excluido = true para que o outro aparelho também apague.
-- RLS: cada conta só lê e grava os próprios registros e imagens.

create table if not exists public.agenda_registros (
  user_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  tabela         text not null check (tabela in (
                   'faculdade', 'semestre', 'materia', 'atividade', 'lembrete',
                   'projeto', 'rice', 'tarefa_rice', 'colecao', 'nota', 'tarefa_avulsa', 'agente', 'mensagem', 'aniversario')),
  uid            text not null check (uid ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  dados          jsonb not null default '{}'::jsonb check (pg_column_size(dados) < 1048576),
  modificado_em  timestamptz not null,                -- quando o registro mudou no aparelho
  excluido       boolean not null default false,
  atualizado_em  timestamptz not null default now(),  -- quando chegou ao servidor (cursor da sincronização)
  primary key (user_id, tabela, uid)
);

-- v1.4: chats com o Claude e aniversários também sincronizam. Atualiza a lista de tabelas de quem já tinha criado a tabela.
alter table public.agenda_registros drop constraint if exists agenda_registros_tabela_check;
alter table public.agenda_registros add constraint agenda_registros_tabela_check check (tabela in (
  'faculdade', 'semestre', 'materia', 'atividade', 'lembrete',
  'projeto', 'rice', 'tarefa_rice', 'colecao', 'nota', 'tarefa_avulsa', 'agente', 'mensagem', 'aniversario'));

create index if not exists idx_agenda_registros_cursor on public.agenda_registros (user_id, atualizado_em);

-- Última alteração vence: uma gravação mais antiga que a já salva é ignorada.
create or replace function public.agenda_registros_antes_gravar() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.modificado_em < old.modificado_em then
    return old;
  end if;
  -- o dono nunca muda e é sempre quem está logado
  if tg_op = 'INSERT' then
    new.user_id := auth.uid();
  else
    new.user_id := old.user_id;
  end if;
  new.atualizado_em := clock_timestamp();
  return new;
end $$;

drop trigger if exists agenda_registros_antes_gravar on public.agenda_registros;
create trigger agenda_registros_antes_gravar
  before insert or update on public.agenda_registros
  for each row execute function public.agenda_registros_antes_gravar();

alter table public.agenda_registros enable row level security;
drop policy if exists "agenda: dono" on public.agenda_registros;
create policy "agenda: dono" on public.agenda_registros
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

grant select, insert, update, delete on public.agenda_registros to authenticated;

-- Imagens das notas: pasta privada <user_id>/<uid da nota>/<arquivo>.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('agenda-imagens', 'agenda-imagens', false, 15728640, array['image/png', 'image/jpeg', 'image/gif', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "agenda imagens: ler" on storage.objects;
drop policy if exists "agenda imagens: enviar" on storage.objects;
drop policy if exists "agenda imagens: trocar" on storage.objects;
drop policy if exists "agenda imagens: apagar" on storage.objects;
create policy "agenda imagens: ler" on storage.objects for select to authenticated
  using (bucket_id = 'agenda-imagens' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "agenda imagens: enviar" on storage.objects for insert to authenticated
  with check (bucket_id = 'agenda-imagens' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "agenda imagens: trocar" on storage.objects for update to authenticated
  using (bucket_id = 'agenda-imagens' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "agenda imagens: apagar" on storage.objects for delete to authenticated
  using (bucket_id = 'agenda-imagens' and (storage.foldername(name))[1] = auth.uid()::text);
