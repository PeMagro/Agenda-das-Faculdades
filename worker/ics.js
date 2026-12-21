// Monta o arquivo .ics (RFC 5545) a partir das linhas de agenda_ics().
// Horário de Brasília fixo (UTC-3, sem horário de verão desde 2019).

const enc = new TextEncoder();
const ROTULOS = { prova: 'Prova', trabalho: 'Trabalho', lembrete: 'Lembrete' };

function escapar(texto) {
  return String(texto ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

// Quebra linhas com mais de 75 bytes (sem cortar caracteres UTF-8 ao meio).
function dobrar(linha) {
  if (enc.encode(linha).length <= 75) return linha;
  const partes = [];
  let atual = '';
  let bytes = 0;
  for (const ch of linha) {
    const n = enc.encode(ch).length;
    const limite = partes.length ? 74 : 75; // as continuações começam com um espaço
    if (bytes + n > limite) {
      partes.push(atual);
      atual = '';
      bytes = 0;
    }
    atual += ch;
    bytes += n;
  }
  partes.push(atual);
  return partes.join('\r\n ');
}

const soDigitos = (data) => data.replace(/-/g, '');

function diaSeguinte(data) {
  const d = new Date(`${data}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

function carimboUtc(iso) {
  const d = iso ? new Date(iso) : new Date();
  return (Number.isNaN(d.getTime()) ? new Date() : d).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

export function gerarIcs(eventos) {
  const linhas = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Agenda das Faculdades//PT-BR',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Agenda das Faculdades',
    'X-WR-CALDESC:Provas\\, trabalhos e lembretes',
    'X-WR-TIMEZONE:America/Sao_Paulo',
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
    'X-PUBLISHED-TTL:PT1H',
    'BEGIN:VTIMEZONE',
    'TZID:America/Sao_Paulo',
    'BEGIN:STANDARD',
    'DTSTART:19700101T000000',
    'TZOFFSETFROM:-0300',
    'TZOFFSETTO:-0300',
    'TZNAME:-03',
    'END:STANDARD',
    'END:VTIMEZONE',
  ];
  for (const e of eventos) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(e.data ?? '')) continue;
    const rotulo = ROTULOS[e.tipo] ?? 'Tarefa';
    const titulo = `${e.concluida ? '✓ ' : ''}${rotulo}: ${e.titulo ?? ''}`;
    const descricao = [e.onde ? `${e.tipo === 'lembrete' ? 'Faculdade' : 'Matéria'}: ${e.onde}` : '', e.descricao ?? ''].filter(Boolean).join('\n\n');
    linhas.push('BEGIN:VEVENT', `UID:${e.tabela}-${e.uid}@agenda-faculdades`, `DTSTAMP:${carimboUtc(e.modificado_em)}`, `LAST-MODIFIED:${carimboUtc(e.modificado_em)}`);
    if (/^([01]\d|2[0-3]):[0-5]\d$/.test(e.hora ?? '')) {
      linhas.push(`DTSTART;TZID=America/Sao_Paulo:${soDigitos(e.data)}T${e.hora.replace(':', '')}00`, 'DURATION:PT1H');
    } else {
      linhas.push(`DTSTART;VALUE=DATE:${soDigitos(e.data)}`, `DTEND;VALUE=DATE:${soDigitos(diaSeguinte(e.data))}`, 'TRANSP:TRANSPARENT');
    }
    linhas.push(`SUMMARY:${escapar(titulo)}`);
    if (descricao) linhas.push(`DESCRIPTION:${escapar(descricao)}`);
    if (e.tipo === 'prova' || e.tipo === 'trabalho') linhas.push(`CATEGORIES:${rotulo}`);
    linhas.push('END:VEVENT');
  }
  linhas.push('END:VCALENDAR');
  return `${linhas.map(dobrar).join('\r\n')}\r\n`;
}
