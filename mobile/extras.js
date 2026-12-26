// Busca, notas e médias das matérias, avisos (push) e calendário do iPhone.
// Carregado depois de app.js (usa abrirSheet, fecharSheet, toast, itensAgenda, abrirDetalhe, etc.).

const semAcento = (t) => String(t ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

// ---------- Busca ----------
function abrirBusca() {
  abrirSheet(`
    <div class="sheet-topo"><button data-fechar>Fechar</button><b>Buscar</b><span></span></div>
    <input class="seletor-texto" id="campoBusca" type="search" placeholder="Tarefas, provas, notas, matérias…" maxlength="100" autocomplete="off" enterkeyhint="search">
    <div id="resultadosBusca"><p class="sub" style="margin:4px 2px">Digite pelo menos 2 letras.</p></div>`, { cheia: true });
  const campo = $('#campoBusca');
  campo.addEventListener('input', () => desenharBusca(campo.value));
  setTimeout(() => campo.focus(), 300);
}

function desenharBusca(termo) {
  const alvo = $('#resultadosBusca');
  if (!alvo) return;
  const t = semAcento(termo.trim());
  if (t.length < 2) { alvo.innerHTML = '<p class="sub" style="margin:4px 2px">Digite pelo menos 2 letras.</p>'; return; }
  const bate = (...campos) => campos.some((c) => semAcento(c).includes(t));
  const itens = itensAgenda().filter((i) => bate(i.titulo, i.onde, i.reg.descricao))
    .sort((a, b) => a.concluida - b.concluida || Math.abs(deIso(a.data) - Date.now()) - Math.abs(deIso(b.data) - Date.now()))
    .slice(0, 40);
  const notas = Dados.lista('nota').filter((n) => bate(n.titulo, n.conteudo)).slice(0, 15);
  const materias = Dados.lista('materia').filter((m) => bate(m.nome, m.professor)).slice(0, 10);
  if (!itens.length && !notas.length && !materias.length) { alvo.innerHTML = '<div class="vazio">Nada encontrado.</div>'; return; }
  const linha = (chave, tipo, titulo, sub, riscado = false) => `
    <button class="resultado" data-resultado="${chave}">
      <small>${esc(tipo)}</small><span class="${riscado ? 'riscado' : ''}">${esc(titulo)}</span><em>${esc(sub ?? '')}</em>
    </button>`;
  alvo.innerHTML = `<div class="lista-sheet resultados">
    ${materias.map((m) => linha(`materia:${m.uid}`, 'Matéria', m.nome, m.professor)).join('')}
    ${itens.map((i) => linha(`${i.origem}:${i.uid}`, i.tipo.replace('🔔 ', ''), i.titulo, [i.onde, dataCurta(i.data)].filter(Boolean).join(' · '), i.concluida)).join('')}
    ${notas.map((n) => linha(`nota:${n.uid}`, 'Nota', n.titulo, '')).join('')}
  </div>`;
}

function abrirResultado(origem, uid) {
  fecharSheet();
  setTimeout(() => {
    if (origem === 'nota') { irPara('notas'); return Notas.abrir(uid); }
    if (origem === 'materia') return abrirMateria(uid);
    return abrirDetalhe(origem, uid);
  }, 280);
}

// ---------- Notas e médias ----------
function avaliacoesDa(materiaUid) {
  return Dados.filhos('atividade', 'materia_id', materiaUid).filter((a) => a.tipo === 'prova' || a.tipo === 'trabalho')
    .sort((a, b) => a.data.localeCompare(b.data));
}
function mediaDa(m) { return calcularMedia(avaliacoesDa(m.uid), m.media_minima); }
function seloMedia(md) {
  if (md.media == null) return '<small>sem notas</small>';
  const classe = md.situacao === 'abaixo' || (md.situacao === 'em_andamento' && md.precisa > 10) ? 'ruim' : md.media >= md.minima ? 'bom' : 'atencao';
  return `<span class="selo-media ${classe}">${numBR(md.media)}</span>`;
}
function textoAula(m) {
  const dias = m.aula_dias ? String(m.aula_dias).split(',').map((d) => DIAS_AULA[Number(d)]).filter(Boolean) : [];
  const diasTxt = dias.length > 1 ? `${dias.slice(0, -1).join(', ')} e ${dias.at(-1)}` : dias[0] ?? '';
  const horas = m.aula_inicio ? `${m.aula_inicio}${m.aula_fim ? `–${m.aula_fim}` : ''}` : '';
  return [diasTxt, horas].filter(Boolean).join(' · ');
}

function abrirMedias() {
  const grupos = Dados.lista('semestre').filter((s) => s.status === 'cursando').map((s) => {
    const f = Dados.obter('faculdade', s.faculdade_id);
    const ms = Dados.filhos('materia', 'semestre_id', s.uid).filter((m) => m.status !== 'concluido')
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
    return { f, s, ms };
  }).filter((g) => g.ms.length);
  abrirSheet(`
    <div class="sheet-topo"><button data-fechar>Fechar</button><b>Notas e médias</b><span></span></div>
    ${grupos.length ? grupos.map(({ f, s, ms }) => `
      <div class="rotulo"><i class="ponto" style="--p:${esc(f?.cor ?? '#9a9da8')}"></i> ${esc(f?.nome ?? '')} · Semestre ${esc(s.numero)}</div>
      <div class="lista-sheet">${ms.map((m) => {
        const md = mediaDa(m);
        return `<button data-medias="${m.uid}"><span>${esc(m.nome)}<em class="sub-linha">${md.total ? `${md.comNota}/${md.total} nota(s)${md.situacao === 'em_andamento' ? ` · precisa de ${numBR(md.precisa)}` : ''}` : 'sem provas cadastradas'}</em></span>${seloMedia(md)}</button>`;
      }).join('')}</div>`).join('')
      : '<div class="vazio">Nenhum semestre marcado como "Cursando".<br>Marque em Mais › Faculdades e matérias.</div>'}`, { cheia: true });
}

const SITUACOES = {
  sem_avaliacoes: 'Nenhuma prova ou trabalho cadastrado ainda.',
  aprovado: 'Todas as notas lançadas: média acima da mínima. 🎉',
  abaixo: 'Todas as notas lançadas: média abaixo da mínima.',
  garantido: 'Já garantiu a média mínima. 🎉',
};

function abrirMateria(uid) {
  const m = Dados.obter('materia', uid);
  if (!m) return;
  const s = Dados.obter('semestre', m.semestre_id);
  const f = s && Dados.obter('faculdade', s.faculdade_id);
  const avs = avaliacoesDa(uid);
  const md = calcularMedia(avs, m.media_minima);
  const dica = md.situacao === 'em_andamento'
    ? `Precisa de <b>${numBR(md.precisa)}</b> de média nas ${md.total - md.comNota} avaliação(ões) que faltam para chegar a ${numBR(md.minima)}.`
    : SITUACOES[md.situacao];
  const rolagem = sheet.querySelector('.materia-sheet') ? sheet.scrollTop : 0;
  abrirSheet(`
    <div class="materia-sheet">
      <div class="sheet-topo"><button data-fechar>Fechar</button><b></b><button data-editar-materia="${uid}">Editar</button></div>
      <h2 style="margin:0 0 2px;font-size:21px">${esc(m.nome)}</h2>
      <p class="sub" style="margin:0 0 12px">${esc([f?.nome, s ? `Semestre ${s.numero}` : '', m.professor ? `Prof. ${m.professor}` : '', textoAula(m)].filter(Boolean).join(' · '))}</p>
      <div class="media-cartoes">
        <div><small>Média atual</small><b>${numBR(md.media)}</b></div>
        <div><small>Para passar</small><b>${numBR(md.minima)}</b></div>
        <div><small>Notas</small><b>${md.comNota}/${md.total}</b></div>
      </div>
      ${dica ? `<p class="sub" style="margin:0 2px 14px">${dica}</p>` : ''}
      ${avs.length ? `
        <div class="rotulo">Provas e trabalhos</div>
        <div class="lista-sheet avaliacoes">${avs.map((a) => `
          <div class="avaliacao c-${a.tipo}">
            <span><b>${esc(a.titulo)}</b><em class="sub-linha">${esc(TIPOS[a.tipo])} · ${esc(dataCurta(a.data))}</em></span>
            <label><small>Nota</small><input inputmode="decimal" data-nota-de="${a.uid}" value="${a.nota_obtida != null ? esc(numBR(a.nota_obtida)) : ''}" placeholder="–" maxlength="6"></label>
            <label><small>Peso</small><input inputmode="decimal" data-peso-de="${a.uid}" value="${a.peso != null ? esc(numBR(a.peso)) : ''}" placeholder="1" maxlength="6"></label>
          </div>`).join('')}
        </div>
        <p class="nota-rodape" style="margin-top:-6px">Sem peso, a avaliação vale 1. Para mudar a média mínima ou o horário das aulas, toque em Editar.</p>` : ''}
    </div>`, { cheia: true });
  if (rolagem) sheet.scrollTop = rolagem;
}

document.addEventListener('change', (e) => {
  const campo = e.target.closest?.('[data-nota-de], [data-peso-de]');
  if (!campo) return;
  const uid = campo.dataset.notaDe ?? campo.dataset.pesoDe;
  const ehNota = 'notaDe' in campo.dataset;
  const valor = lerNumero(campo.value, { max: 100 });
  if (valor === undefined || (!ehNota && valor === 0)) {
    toast(ehNota ? 'Nota inválida (ex.: 7,5).' : 'Peso inválido.', { erro: true });
    return;
  }
  Dados.salvar('atividade', uid, { [ehNota ? 'nota_obtida' : 'peso']: valor });
  // Redesenha a média sem perder o campo para onde a pessoa foi (ex.: da nota para o peso).
  const foco = document.activeElement;
  const seletorFoco = foco?.dataset?.notaDe ? `[data-nota-de="${foco.dataset.notaDe}"]` : foco?.dataset?.pesoDe ? `[data-peso-de="${foco.dataset.pesoDe}"]` : null;
  abrirMateria(Dados.obter('atividade', uid).materia_id);
  if (seletorFoco) sheet.querySelector(seletorFoco)?.focus();
});

// ---------- Avisos (Web Push) ----------
const suportaPush = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const ehIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const instalado = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

function chaveAplicacao() {
  const b = window.CONFIG.VAPID_PUBLIC.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b + '='.repeat((4 - (b.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
async function inscricaoAtual() {
  if (!suportaPush()) return null;
  const reg = await navigator.serviceWorker.ready;
  return reg.pushManager.getSubscription();
}

async function abrirAvisos() {
  if (!suportaPush() || !window.CONFIG.VAPID_PUBLIC) {
    const msg = ehIOS() && !instalado()
      ? 'No iPhone, os avisos só funcionam com o app instalado: no Safari, toque em <b>Compartilhar → Adicionar à Tela de Início</b> e abra a Agenda pelo ícone. Depois volte aqui.'
      : 'Este navegador não aceita avisos. No iPhone, use o app instalado na Tela de Início (iOS 16.4 ou mais novo).';
    return abrirSheet(`<div class="sheet-topo"><button data-fechar>Fechar</button><b>Avisos</b><span></span></div><p class="sub" style="line-height:1.5">${msg}</p>`);
  }
  abrirSheet('<div class="sheet-topo"><button data-fechar>Fechar</button><b>Avisos</b><span></span></div><div class="vazio">Carregando…</div>');
  let cfg; let sub;
  try {
    [cfg, sub] = await Promise.all([Dados.configAvisos(), inscricaoAtual()]);
  } catch (erro) {
    return abrirSheet(`<div class="sheet-topo"><button data-fechar>Fechar</button><b>Avisos</b><span></span></div><p class="sub" style="line-height:1.5;color:var(--perigo)">${esc(erro.message)}</p>`);
  }
  const negado = Notification.permission === 'denied';
  const opcoes = [[0, 'Na hora'], [5, '5 min antes'], [10, '10 min antes'], [15, '15 min antes'], [30, '30 min antes'], [60, '1 hora antes'], [120, '2 horas antes']];
  abrirSheet(`
    <form id="formAvisos">
      <div class="sheet-topo"><button type="button" data-fechar>Fechar</button><b>Avisos</b><button type="submit" style="font-weight:700">Salvar</button></div>
      <div class="lista-sheet">
        <div class="item-ajuste"><span>Avisos neste iPhone</span>${sub ? '<span class="verde">✓ Ligados</span>' : '<small>Desligados</small>'}</div>
      </div>
      ${negado ? '<p class="sub" style="margin:0 2px 14px;color:var(--perigo)">As notificações foram bloqueadas. Libere em Ajustes do iPhone → Notificações → Agenda.</p>' : ''}
      <button type="button" class="botao ${sub ? 'secundario' : ''}" data-ligar-avisos="${sub ? '0' : '1'}" ${negado ? 'disabled' : ''}>${sub ? 'Desligar neste iPhone' : 'Ligar avisos neste iPhone'}</button>
      <div class="rotulo" style="margin-top:18px">Tarefas, provas e lembretes com hora</div>
      <select class="seletor" name="antecedencia">${opcoes.map(([v, r]) => `<option value="${v}" ${v === cfg.antecedencia ? 'selected' : ''}>${r}</option>`).join('')}</select>
      <div class="rotulo">Resumo do dia</div>
      <div class="linha-campos">
        <select class="seletor" name="resumo" style="margin-bottom:14px"><option value="1" ${cfg.resumo ? 'selected' : ''}>Mandar resumo</option><option value="0" ${cfg.resumo ? '' : 'selected'}>Não mandar</option></select>
        <input type="time" name="resumoHora" value="${esc(cfg.resumo_hora)}" aria-label="Hora do resumo">
      </div>
      <p class="nota-rodape" style="margin-top:-6px">O resumo traz o que vence hoje, as provas e trabalhos de amanhã e as atrasadas. Os avisos do computador são configurados lá, em ⚙️ Ajustes.</p>
      <div class="rotulo">Também chegam sozinhos</div>
      <ul class="lista-regras">
        <li>📌 Tarefas sem horário: na véspera às 20h e no dia às 8h</li>
        <li>📚 Provas e trabalhos: 3 dias antes, às 8h</li>
        <li>🎂 Aniversários: no dia, às 8h</li>
        <li>⏰ Aviso próprio: escolha em "Avisar no iPhone", ao criar ou editar uma tarefa ou lembrete</li>
      </ul>
      ${sub ? '<button type="button" class="botao secundario" data-aviso-teste>Mostrar um aviso de teste</button>' : ''}
    </form>`);
}

async function ligarAvisos(ligar, botao) {
  botao.disabled = true;
  try {
    if (ligar) {
      // A permissão precisa ser pedida logo no toque (regra do iPhone).
      const permissao = await Notification.requestPermission();
      if (permissao !== 'granted') throw new Error('Sem permissão para mostrar notificações.');
      const reg = await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: chaveAplicacao() });
      await Dados.salvarInscricaoPush(sub, `${ehIOS() ? 'iPhone' : 'Navegador'} · ${new Date().toLocaleDateString('pt-BR')}`);
      toast('Avisos ligados neste iPhone.');
    } else {
      const sub = await inscricaoAtual();
      if (sub) {
        await Dados.removerInscricaoPush(sub.endpoint).catch(() => {});
        await sub.unsubscribe();
      }
      toast('Avisos desligados neste iPhone.');
    }
  } catch (erro) {
    toast(erro.message, { erro: true });
  }
  abrirAvisos();
}

async function salvarAvisos(form) {
  try {
    await Dados.salvarConfigAvisos({
      ligado: true,
      antecedencia: Number(form.antecedencia.value),
      resumo: form.resumo.value === '1',
      resumo_hora: form.resumoHora.value || '07:00',
    });
    toast('Avisos salvos.');
    fecharSheet();
  } catch (erro) {
    toast(erro.message, { erro: true });
  }
}

async function avisoTeste() {
  const reg = await navigator.serviceWorker.ready;
  await reg.showNotification('⏰ Aviso de teste', { body: 'É assim que a Agenda avisa das tarefas com hora marcada.', tag: 'teste', icon: 'icons/icon-192.png', data: { url: './#tarefas' } });
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-ligar-avisos]');
  if (b) ligarAvisos(b.dataset.ligarAvisos === '1', b);
});
document.addEventListener('submit', (e) => {
  if (e.target.id === 'formAvisos') { e.preventDefault(); salvarAvisos(e.target); }
});

// ---------- Calendário do iPhone (assinatura webcal) ----------
async function abrirCalendario({ novo = false } = {}) {
  if (novo && !confirm('Gerar um link novo? O antigo para de funcionar e o calendário precisa ser assinado de novo.')) return;
  let token;
  try {
    token = await Dados.tokenCalendario({ novo });
  } catch (erro) {
    return toast(erro.message, { erro: true });
  }
  const https = `${location.origin}/ics/${token}.ics`;
  const webcal = https.replace(/^https:/, 'webcal:');
  abrirSheet(`
    <div class="sheet-topo"><button data-fechar>Fechar</button><b>Calendário do iPhone</b><span></span></div>
    <p class="sub" style="line-height:1.5;margin:0 2px 14px">Suas <b>provas, trabalhos e lembretes</b> aparecem no app Calendário do iPhone e se atualizam sozinhos (o iPhone confere de tempos em tempos). Tarefas do dia a dia ficam só na Agenda.</p>
    <a class="botao" href="${esc(webcal)}">📅 Assinar no Calendário</a>
    <button class="botao secundario" data-copiar-cal="${esc(https)}">Copiar link</button>
    <p class="nota-rodape" style="margin-top:12px">Se o botão não abrir o Calendário: Ajustes do iPhone → Calendário → Contas → Adicionar Conta → Outra → Adicionar Calendário Assinado, e cole o link. O link é secreto: quem tiver o link vê suas provas e lembretes.</p>
    <button class="botao perigo" data-calendario-novo>Trocar o link (invalida o antigo)</button>`);
}

async function copiar(texto) {
  try {
    await navigator.clipboard.writeText(texto);
    toast('Link copiado.');
  } catch {
    prompt('Copie o link:', texto);
  }
}
