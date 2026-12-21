# Agenda das Faculdades

Aplicativo de desktop (Windows) para organizar tarefas, trabalhos, provas e lembretes de uma ou mais faculdades, com calendário. Funciona **offline**, com os dados salvos localmente em SQLite. Tem tema Claro/Noite/Sistema e um chat opcional com o Claude (via Claude Code), com suporte a imagens.

Também tem um **app para o iPhone** (web app instalável) que sincroniza com o computador pela nuvem.

## O que o app faz

- **Faculdades → semestres → matérias → tarefas, trabalhos e provas**, com calendário, tela de Tarefas (hoje, atrasadas e próximos dias) e lembretes com hora.
- **Prioridade** (P1, P2, P3 ou sem prioridade) e **tarefas que se repetem** (todo dia, dias úteis, toda semana, a cada 2 semanas, todo mês): ao concluir, a próxima é criada sozinha.
- **Notas e médias**: nota e peso de cada prova/trabalho, média ponderada da matéria e quanto falta para passar. Dias e horário de aula e média mínima são opcionais em cada matéria.
- **Painel do semestre**: aulas de hoje, progresso e média de cada matéria, próximas provas e a carga das próximas semanas.
- **Projetos** (para o trabalho): Projeto → RICEs → tarefas com data de entrega.
- **Notas** em coleções, com imagens, tópicos e tarefas ligadas à nota.
- **Busca geral** (`Ctrl + K`) e atalhos de teclado (`N` nova tarefa, `L` novo lembrete, `1` a `7` trocam de tela).
- **Excluir com "Desfazer"**: nada de "tem certeza?" para tarefas e lembretes; dá para voltar atrás por alguns segundos.
- **Avisos do Windows**: tarefas, provas e lembretes com hora avisam antes (5 min a 2 h) e há um resumo do dia. O app pode ficar perto do relógio ao fechar e abrir junto com o Windows (⚙️ Ajustes).
- **Backup automático diário** (guarda os 14 últimos), além de salvar e restaurar uma cópia quando quiser (⚙️ Ajustes).
- **Claude** (opcional): chats, **plano de estudos** para uma prova (vira tarefas com um clique) e **resumo de uma nota**.

> A versão só com as faculdades (sem Projetos) está na branch [`only-facul-version`](../../tree/only-facul-version), com o instalador 1.0.0 na release v1.0.0.

## Qual arquivo é o instalador?

**`Instalador Agenda das Faculdades 1.3.0.exe`**, na aba **Releases** do repositório. Baixe, execute e siga o instalador.

Ele **não fica no código do repositório** (a pasta `dist/` é ignorada pelo `.gitignore`, e o GitHub não aceita arquivos acima de 100 MB).

<img width="1884" height="986" alt="image" src="https://github.com/user-attachments/assets/450b06b8-b740-46b1-8add-984960653cbf" />

> Na primeira execução o Windows pode mostrar "O Windows protegeu seu computador", porque o instalador não tem assinatura digital paga. Clique em **Mais informações → Executar assim mesmo**.

Se preferir gerar o instalador você mesmo, veja [Recriando os arquivos ignorados](#recriando-os-arquivos-ignorados).

## App do iPhone, avisos e calendário

O app do celular fica em `mobile/` e é publicado no Cloudflare (`npm run deploy:celular`). No computador, o botão **📱 Conectar ao celular** liga a sincronização e mostra o link.

- Abra o link no Safari, entre com a mesma conta e toque em **Compartilhar → Adicionar à Tela de Início**.
- **Avisos no iPhone**: no app instalado, **Mais → Avisos no iPhone → Ligar** (precisa do iOS 16.4 ou mais novo e do app aberto pela Tela de Início).
- **Calendário do iPhone**: **Mais → Calendário do iPhone → Assinar**. Provas, trabalhos e lembretes aparecem no app Calendário e se atualizam sozinhos.

Do lado do servidor:

| Peça | O que faz |
| --- | --- |
| `supabase/agenda.sql` | Tabela de sincronização, regras de acesso (RLS) e imagens das notas |
| `supabase/agenda-avisos.sql` | Inscrições de push, preferências dos avisos, link secreto do calendário e as funções chamadas pelo Worker |
| `worker/` | Cloudflare Worker: serve o app, gera o calendário (`/ics/<token>.ics`) e, a cada minuto, envia os avisos por Web Push (VAPID + aes128gcm, só com WebCrypto) |
| `wrangler.jsonc` | Configuração do Worker (variáveis públicas e o cron) |

Os segredos do Worker **não** ficam no repositório: `VAPID_PRIVATE` e `AVISOS_SEGREDO` são gravados com `npx wrangler secret put`, e o Supabase guarda só o hash SHA-256 do segredo (tabela `agenda_segredo`).

## Chat com o Claude (opcional)

O chat usa o **Claude Code** instalado no computador e a conta Claude de quem fez o login nele (consome o plano Pro/Max dessa pessoa). Sem ele, o resto do app funciona normalmente. O passo a passo de instalação está dentro do app: aba **Chats com o Claude → botão "Como configurar"**.

## Arquivos importantes

| Arquivo / pasta | Para que serve |
| --- | --- |
| `package.json` | Dados do projeto, scripts (`npm start`, `npm run instalador`, `npm run deploy:celular`) e configuração do instalador (bloco `build`) |
| `src/main.js` | Processo principal do Electron: janela, banco, avisos, ícone perto do relógio, backup e chamadas ao Claude Code |
| `src/preload.js` | Ponte segura entre a janela e o processo principal |
| `src/db.js` | Banco de dados SQLite (tabelas, validações, consultas, repetição de tarefas e médias) |
| `src/nuvem.js` | Sincronização com a nuvem (Supabase) |
| `src/renderer/app.js` | Interface principal: calendário, tarefas, faculdades, lembretes e chats |
| `src/renderer/painel.js` | Painel do semestre |
| `src/renderer/ferramentas.js` | Busca (`Ctrl + K`), atalhos, ⚙️ Ajustes e plano de estudos |
| `src/renderer/notas.js` | Tela de Notas |
| `src/renderer/nuvem-ui.js` | Janela de sincronização com o celular |
| `src/renderer/style.css` | Visual, incluindo o tema escuro |
| `mobile/` | App do iPhone (HTML/CSS/JS puro) |
| `worker/` | Cloudflare Worker (calendário e avisos) |
| `supabase/` | SQL para rodar no Supabase |
| `Iniciar Agenda.vbs` | Abre o app em modo de desenvolvimento sem janela de terminal |

## Rodando pelo código

Precisa do [Node.js](https://nodejs.org) (versão LTS).

```bash
npm install
npm start
```

Os dados ficam em `%APPDATA%\agenda-faculdades\agenda.db`, **fora** da pasta do projeto. Os backups automáticos ficam em `%APPDATA%\agenda-faculdades\backups`.

> Rodando pela pasta do projeto, o app cria um atalho no Menu Iniciar ("Agenda das Faculdades (projeto)"): o Windows só mostra notificações de apps que têm um atalho lá.

## Recriando os arquivos ignorados

O `.gitignore` deixa de fora três coisas. Nenhuma delas é necessária no repositório, e todas se recriam:

| Ignorado | O que é | Como recriar |
| --- | --- | --- |
| `node_modules/` | Dependências (Electron e electron-builder) | Na pasta do projeto, rode `npm install` |
| `dist/` | Instalador, app empacotado e o app do celular montado | `npm run instalador` gera `dist\Instalador Agenda das Faculdades 1.3.0.exe` (a 1ª vez baixa o Electron e o NSIS, leva alguns minutos). `npm run build:celular` monta `dist\mobile` |
| `*.log` | Arquivos de log | Não precisa recriar; são gerados sozinhos |

O banco de dados (`agenda.db`) e as imagens **nunca** estão no projeto: são criados no `%APPDATA%` na primeira vez que o app abre, já com Unicid (4 semestres) e Univesp (8 semestres) cadastradas.

## Tecnologias

Electron 45, `node:sqlite` (SQLite embutido no Node, sem módulos nativos para compilar), HTML/CSS/JavaScript puro, electron-builder (instalador NSIS), Supabase (sincronização) e Cloudflare Workers (app do celular, calendário e avisos).
