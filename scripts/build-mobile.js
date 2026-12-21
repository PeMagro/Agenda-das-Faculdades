// Monta o app do celular em dist/mobile (é essa pasta que vai para o Cloudflare).
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const raiz = path.join(__dirname, '..');
const saida = path.join(raiz, 'dist', 'mobile');
fs.rmSync(saida, { recursive: true, force: true });
fs.mkdirSync(saida, { recursive: true });

fs.cpSync(path.join(raiz, 'mobile'), saida, { recursive: true });
fs.mkdirSync(path.join(saida, 'vendor'), { recursive: true });
fs.copyFileSync(require.resolve('@supabase/supabase-js/dist/umd/supabase.js'), path.join(saida, 'vendor', 'supabase.js'));

// config.js gerado a partir de src/nuvem-config.json (mesma fonte usada pelo app do computador).
// A "publishable key" é pública; a segurança vem das regras RLS do banco.
const cfg = JSON.parse(fs.readFileSync(path.join(raiz, 'src', 'nuvem-config.json'), 'utf8'));
fs.writeFileSync(path.join(saida, 'config.js'), [
  '// Gerado por scripts/build-mobile.js a partir de src/nuvem-config.json — não edite aqui.',
  `window.CONFIG = { SUPABASE_URL: ${JSON.stringify(cfg.url)}, SUPABASE_ANON_KEY: ${JSON.stringify(cfg.publishableKey)}, VAPID_PUBLIC: ${JSON.stringify(cfg.vapidPublic ?? '')} };`,
  '',
].join(os.EOL));

const sw = path.join(saida, 'sw.js');
fs.writeFileSync(sw, fs.readFileSync(sw, 'utf8').replace('__VERSAO__', `ag-${Date.now()}`));
console.log(`App do celular montado em ${path.relative(raiz, saida)}`);
