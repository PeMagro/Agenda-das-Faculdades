-- Agenda das Faculdades: avisos no iPhone (Web Push) e calendário assinável (webcal/ICS).
-- Rode uma vez no SQL Editor do Supabase, depois de agenda.sql. Pode rodar de novo sem problema.
--
-- Como funciona:
--  * O app do iPhone guarda a inscrição de push em agenda_push e as preferências em agenda_avisos_config.
--  * Um Cloudflare Worker roda a cada minuto e chama agenda_avisos_devidos(segredo), que devolve o que
--    precisa ser avisado agora (já marcando como enviado, para não repetir). O Worker criptografa e envia.
--  * O link do calendário (/ics/<token>.ics) chama agenda_ics(token), que devolve provas, trabalhos e lembretes.
--
-- O segredo do Worker NÃO fica neste arquivo (o repositório é público). Depois de rodar este arquivo,
-- rode também a linha "insert into public.agenda_segredo ..." que foi passada à parte.

-- ---------- Inscrições de push (um registro por aparelho) ----------

create table if not exists public.agenda_push (
  endpoint    text primary key check (endpoint ~ '^https://' and length(endpoint) < 1024),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  p256dh      text not null check (length(p256dh) between 80 and 100),
  auth        text not null check (length(auth) between 16 and 30),
  aparelho    text check (length(aparelho) < 200),
  criado_em   timestamptz not null default now()
);
create index if not exists idx_agenda_push_user on public.agenda_push (user_id);

alter table public.agenda_push enable row level security;
drop policy if exists "agenda push: dono" on public.agenda_push;
create policy "agenda push: dono" on public.agenda_push
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());
grant select, insert, update, delete on public.agenda_push to authenticated;

-- ---------- Preferências dos avisos do celular ----------

create table if not exists public.agenda_avisos_config (
  user_id       uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  ligado        boolean not null default true,
  antecedencia  integer not null default 30 check (antecedencia in (0, 5, 10, 15, 30, 60, 120)),
  resumo        boolean not null default true,
  resumo_hora   text not null default '07:00' check (resumo_hora ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  atualizado_em timestamptz not null default now()
);

alter table public.agenda_avisos_config enable row level security;
drop policy if exists "agenda avisos config: dono" on public.agenda_avisos_config;
create policy "agenda avisos config: dono" on public.agenda_avisos_config
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());
grant select, insert, update, delete on public.agenda_avisos_config to authenticated;

-- ---------- Link secreto do calendário ----------

create table if not exists public.agenda_calendario (
  user_id    uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  token      text not null unique default (replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')),
  criado_em  timestamptz not null default now()
);

alter table public.agenda_calendario enable row level security;
drop policy if exists "agenda calendario: dono" on public.agenda_calendario;
create policy "agenda calendario: dono" on public.agenda_calendario
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());
grant select, insert, delete on public.agenda_calendario to authenticated;

-- ---------- Controle interno (sem acesso pelos apps) ----------

create table if not exists public.agenda_avisos_enviados (
  user_id  uuid not null references auth.users (id) on delete cascade,
  chave    text not null,
  em       timestamptz not null default now(),
  primary key (user_id, chave)
);
alter table public.agenda_avisos_enviados enable row level security;  -- sem policies: só as funções abaixo mexem

create table if not exists public.agenda_segredo (
  id    integer primary key default 1 check (id = 1),
  hash  text not null check (hash ~ '^[0-9a-f]{64}$')               -- sha256 (hex) do segredo do Worker
);
alter table public.agenda_segredo enable row level security;          -- sem policies

revoke all on public.agenda_avisos_enviados, public.agenda_segredo from anon, authenticated;

create or replace function public.agenda_segredo_ok(p_segredo text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(length(p_segredo) >= 32, false)
     and exists (select 1 from agenda_segredo where hash = encode(sha256(convert_to(p_segredo, 'UTF8')), 'hex'));
$$;
revoke execute on function public.agenda_segredo_ok(text) from public, anon, authenticated;

-- ---------- Itens pendentes de um usuário (tarefas, provas, trabalhos, projetos e lembretes) ----------

create or replace function public.agenda_itens_pendentes(p_user uuid, p_de date, p_ate date)
returns table (tabela text, uid text, titulo text, tipo text, onde text, data date, hora text)
language sql stable security definer set search_path = public as $$
  select r.tabela, r.uid, r.dados->>'titulo',
         case r.tabela when 'atividade' then coalesce(r.dados->>'tipo', 'tarefa')
                       when 'tarefa_rice' then 'projeto'
                       when 'lembrete' then 'lembrete' else 'avulsa' end,
         case r.tabela when 'atividade' then m.dados->>'nome'
                       when 'tarefa_rice' then ri.dados->>'nome'
                       when 'lembrete' then f.dados->>'nome'
                       else n.dados->>'titulo' end,
         (r.dados->>'data')::date,
         nullif(r.dados->>'hora', '')
  from agenda_registros r
  left join agenda_registros m  on r.tabela = 'atividade'     and m.user_id = r.user_id  and m.tabela = 'materia'   and m.uid = r.dados->>'materia_id'
  left join agenda_registros ri on r.tabela = 'tarefa_rice'   and ri.user_id = r.user_id and ri.tabela = 'rice'     and ri.uid = r.dados->>'rice_id'
  left join agenda_registros f  on r.tabela = 'lembrete'      and f.user_id = r.user_id  and f.tabela = 'faculdade' and f.uid = r.dados->>'faculdade_id'
  left join agenda_registros n  on r.tabela = 'tarefa_avulsa' and n.user_id = r.user_id  and n.tabela = 'nota'      and n.uid = r.dados->>'nota_id'
  where r.user_id = p_user
    and r.tabela in ('atividade', 'tarefa_rice', 'tarefa_avulsa', 'lembrete')
    and not r.excluido
    and coalesce(r.dados->>'status', 'pendente') = 'pendente'
    and r.dados->>'data' ~ '^\d{4}-\d{2}-\d{2}$'
    and (r.dados->>'data')::date between p_de and p_ate;
$$;
revoke execute on function public.agenda_itens_pendentes(uuid, date, date) from public, anon, authenticated;

-- ---------- Avisos que devem sair agora (chamada pelo Worker a cada minuto) ----------
-- Devolve uma linha por aparelho e aviso. Cada aviso é marcado como enviado aqui mesmo (no máximo uma vez).

create or replace function public.agenda_avisos_devidos(p_segredo text)
returns table (endpoint text, p256dh text, auth text, titulo text, corpo text, url text, etiqueta text)
language plpgsql volatile security definer set search_path = public as $$
declare
  u        record;
  i        record;
  agora    timestamp := now() at time zone 'America/Sao_Paulo';
  hoje     date := (now() at time zone 'America/Sao_Paulo')::date;
  amanha   date := hoje + 1;
  inicio   timestamp;
  falta    text;
  rotulo   text;
  n_hoje   integer;
  n_atras  integer;
  lista    text;
  provas   text;
  partes   text[];
  avisos   jsonb := '[]'::jsonb;
  a        jsonb;
begin
  if not agenda_segredo_ok(p_segredo) then
    raise exception 'não autorizado' using errcode = '42501';
  end if;

  delete from agenda_avisos_enviados where em < now() - interval '10 days';

  for u in
    select distinct p.user_id,
           coalesce(c.ligado, true) as ligado, coalesce(c.antecedencia, 30) as antecedencia,
           coalesce(c.resumo, true) as resumo, coalesce(c.resumo_hora, '07:00') as resumo_hora
    from agenda_push p left join agenda_avisos_config c on c.user_id = p.user_id
  loop
    continue when not u.ligado;
    avisos := '[]'::jsonb;

    -- 1) Itens com hora: X minutos antes (até 20 min de atraso).
    for i in
      select * from agenda_itens_pendentes(u.user_id, hoje, amanha) x
      where x.hora ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    loop
      inicio := (i.data + i.hora::time) - make_interval(mins => u.antecedencia);
      continue when agora < inicio or agora > inicio + interval '20 minutes';
      insert into agenda_avisos_enviados (user_id, chave)
        values (u.user_id, format('i:%s:%s:%sT%s:%s', i.tabela, i.uid, i.data, i.hora, u.antecedencia))
        on conflict do nothing;
      continue when not found;
      falta := case when u.antecedencia = 0 then 'agora'
                    when u.antecedencia >= 60 then format('em %s h', u.antecedencia / 60)
                    else format('em %s min', u.antecedencia) end;
      rotulo := case i.tipo when 'prova' then 'Prova' when 'trabalho' then 'Trabalho' when 'projeto' then 'Projeto'
                            when 'lembrete' then 'Lembrete' else 'Tarefa' end;
      avisos := avisos || jsonb_build_object(
        'titulo', format('%s %s', case when i.tabela = 'lembrete' then '🔔' else '⏰' end, i.titulo),
        'corpo', format('%s%s — %s (%s)', rotulo, coalesce(' · ' || i.onde, ''), falta, i.hora),
        'url', '/#tarefas', 'etiqueta', 'i-' || i.uid);
    end loop;

    -- 2) Resumo do dia (a partir do horário escolhido, até 4 h depois, uma vez por dia).
    if u.resumo and agora >= hoje + u.resumo_hora::time and agora <= hoje + u.resumo_hora::time + interval '4 hours' then
      insert into agenda_avisos_enviados (user_id, chave) values (u.user_id, 'r:' || hoje) on conflict do nothing;
      if found then
        select count(*), string_agg(x.titulo, ', ' order by x.hora nulls last, x.titulo) filter (where rn <= 3)
          into n_hoje, lista
          from (select y.*, row_number() over (order by y.hora nulls last, y.titulo) rn
                  from agenda_itens_pendentes(u.user_id, hoje, hoje) y) x;
        select string_agg(case x.tipo when 'prova' then 'Prova ' else 'Trabalho ' end || x.titulo, ', ')
          into provas
          from agenda_itens_pendentes(u.user_id, amanha, amanha) x where x.tipo in ('prova', 'trabalho');
        select count(*) into n_atras from agenda_itens_pendentes(u.user_id, date '2000-01-01', hoje - 1);
        if n_hoje > 0 or provas is not null or n_atras > 0 then
          partes := array[]::text[];
          if n_hoje > 0 then partes := partes || ('Hoje: ' || lista || case when n_hoje > 3 then format(' e mais %s', n_hoje - 3) else '' end); end if;
          if provas is not null then partes := partes || ('Amanhã: ' || provas); end if;
          if n_atras > 0 then partes := partes || format('%s atrasada(s)', n_atras); end if;
          avisos := avisos || jsonb_build_object(
            'titulo', format('☀️ Seu dia: %s item(ns) para hoje', n_hoje),
            'corpo', array_to_string(partes, ' · '),
            'url', '/#tarefas', 'etiqueta', 'resumo');
        end if;
      end if;
    end if;

    for a in select * from jsonb_array_elements(avisos) loop
      return query
        select p.endpoint, p.p256dh, p.auth, a->>'titulo', a->>'corpo', a->>'url', a->>'etiqueta'
        from agenda_push p where p.user_id = u.user_id;
    end loop;
  end loop;
end $$;
revoke execute on function public.agenda_avisos_devidos(text) from public, authenticated;
grant execute on function public.agenda_avisos_devidos(text) to anon;

-- Inscrição que o serviço de push recusou (aparelho desinstalou o app ou trocou a chave): o Worker apaga.
create or replace function public.agenda_push_remover(p_segredo text, p_endpoint text) returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  if not agenda_segredo_ok(p_segredo) then
    raise exception 'não autorizado' using errcode = '42501';
  end if;
  delete from agenda_push where endpoint = p_endpoint;
end $$;
revoke execute on function public.agenda_push_remover(text, text) from public, authenticated;
grant execute on function public.agenda_push_remover(text, text) to anon;

-- ---------- Calendário (ICS): provas, trabalhos e lembretes do link secreto ----------

create or replace function public.agenda_ics(p_token text)
returns table (uid text, tabela text, tipo text, titulo text, descricao text, onde text, data date, hora text, concluida boolean, modificado_em timestamptz)
language sql stable security definer set search_path = public as $$
  with dono as (
    select c.user_id from agenda_calendario c
    where p_token ~ '^[0-9a-f]{64}$' and c.token = p_token
  )
  select r.uid, r.tabela,
         case when r.tabela = 'lembrete' then 'lembrete' else r.dados->>'tipo' end,
         r.dados->>'titulo', nullif(r.dados->>'descricao', ''),
         case when r.tabela = 'lembrete' then f.dados->>'nome' else m.dados->>'nome' end,
         (r.dados->>'data')::date, nullif(r.dados->>'hora', ''),
         coalesce(r.dados->>'status', 'pendente') = 'concluida',
         r.modificado_em
  from dono d
  join agenda_registros r on r.user_id = d.user_id
  left join agenda_registros m on r.tabela = 'atividade' and m.user_id = r.user_id and m.tabela = 'materia'   and m.uid = r.dados->>'materia_id'
  left join agenda_registros f on r.tabela = 'lembrete'  and f.user_id = r.user_id and f.tabela = 'faculdade' and f.uid = r.dados->>'faculdade_id'
  where not r.excluido
    and ((r.tabela = 'atividade' and r.dados->>'tipo' in ('prova', 'trabalho')) or r.tabela = 'lembrete')
    and r.dados->>'data' ~ '^\d{4}-\d{2}-\d{2}$'
    and (r.dados->>'data')::date >= (now() at time zone 'America/Sao_Paulo')::date - 120
  order by 7, 8 nulls first
  limit 2000;
$$;
revoke execute on function public.agenda_ics(text) from public, authenticated;
grant execute on function public.agenda_ics(text) to anon;
