const { contextBridge, ipcRenderer } = require('electron');

async function invocar(canal, ...args) {
  const resposta = await ipcRenderer.invoke(canal, ...args);
  if (!resposta.ok) throw new Error(resposta.erro);
  return resposta.dados;
}

contextBridge.exposeInMainWorld('api', {
  banco: (metodo, args) => invocar('banco', metodo, args),
  desfazerExclusao: (token) => invocar('banco:desfazer', token),
  info: () => ipcRenderer.invoke('app:info'),
  abrirPastaBanco: () => ipcRenderer.invoke('app:abrirPastaBanco'),
  claudeStatus: () => ipcRenderer.invoke('claude:status'),
  claudeEnviar: (args) => invocar('claude:enviar', args),
  claudePlanoEstudos: (args) => invocar('claude:planoEstudos', args),
  claudeResumirNota: (args) => invocar('claude:resumirNota', args),
  salvarImagemNota: (args) => invocar('notas:salvarImagem', args),
  copiarImagem: (dadosPng) => invocar('imagem:copiar', dadosPng),
  preferencias: {
    obter: () => ipcRenderer.invoke('prefs:obter'),
    salvar: (novas) => invocar('prefs:salvar', novas),
    testarAviso: () => ipcRenderer.invoke('avisos:testar'),
  },
  backup: {
    info: () => ipcRenderer.invoke('backup:info'),
    exportar: () => invocar('backup:exportar'),
    restaurar: (args) => invocar('backup:restaurar', args),
    abrirPasta: () => ipcRenderer.invoke('backup:abrirPasta'),
  },
  // Pedidos do processo principal: abrir um item (clique numa notificação) e atalhos da bandeja.
  aoAbrirItem: (fn) => ipcRenderer.on('app:abrirItem', (_e, item) => fn(item)),
  aoAtalho: (fn) => ipcRenderer.on('app:atalho', (_e, nome) => fn(nome)),
  nuvem: {
    status: () => invocar('nuvem:status'),
    entrar: (args) => invocar('nuvem:entrar', args),
    sair: () => invocar('nuvem:sair'),
    sincronizar: () => invocar('nuvem:sincronizar'),
    abrirLink: () => ipcRenderer.invoke('nuvem:abrirLink'),
    calendario: (args) => invocar('nuvem:calendario', args),
    aoMudarDados: (fn) => ipcRenderer.on('nuvem:dados', () => fn()),
    aoMudarStatus: (fn) => ipcRenderer.on('nuvem:status', (_e, s) => fn(s)),
  },
});
