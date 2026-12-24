// Liga o servidor do Cicatriz Online, no PC ou na reserva (RESERVA=1). Só um dos dois cuida do mundo por vez.
import { writeFile, readFile, mkdir, stat, readdir, rename, unlink } from 'node:fs/promises';
import path from 'node:path'; import crypto from 'node:crypto'; import zlib from 'node:zlib'; import http from 'node:http'; import net from 'node:net';
import { fork, execFile } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const EU = fileURLToPath(import.meta.url), AQUI = path.dirname(EU), SITE = process.env.SITE_TESTE || 'https://filhaoruiz.github.io/cicatriz-online/';
const chave = (process.env.CHAVE || await readFile(path.join(AQUI, 'server', 'chave.txt'), 'utf8').catch(() => '')).trim();

if (process.argv[2] === 'jogo') {
  // baixa o pacote mais novo e abre com a chave. Pacote alterado por outra pessoa não abre, e nada dele é executado
  try {
    const get = async u => { const r = await fetch(SITE + u, { signal: AbortSignal.timeout(20000), cache: 'no-store' }); if (!r.ok) throw new Error(u + ' ' + r.status); return r; }, v = await (await get('versao.json?' + Date.now())).json();
    if (!/^v\d+$/.test(v.dir)) throw new Error('lista estranha'); if (!v.pacote) throw new Error('o site ainda não tem pacote novo');
    const b = Buffer.from(await (await get(`${v.dir}/servidor.bin`)).arrayBuffer()), K = Buffer.from(crypto.hkdfSync('sha256', chave, 'cicatriz', 'pacote do servidor', 32)), d = crypto.createDecipheriv('aes-256-gcm', K, b.subarray(0, 12)); d.setAAD(Buffer.from(v.dir)); d.setAuthTag(b.subarray(12, 28));
    let P; try { P = JSON.parse(zlib.gunzipSync(Buffer.concat([d.update(b.subarray(28)), d.final()]))); } catch { throw new Error('o pacote do site não foi feito pelo dono do jogo'); }
    const L = Object.entries(P.files); if (P.dir !== v.dir || !L.every(([f]) => /^(server\/server|public\/shared\/[a-z0-9_]+)\.js$/i.test(f))) throw new Error('pacote estranho');
    await mkdir(path.join(AQUI, 'public', 'shared'), { recursive: true }); await mkdir(path.join(AQUI, 'server'), { recursive: true }); for (const [f, t] of L) await writeFile(path.join(AQUI, f), t); process.env.ATUALIZA = v.dir; console.log('Jogo atualizado: ' + v.dir);
  } catch (e) { console.log('Não atualizei agora (' + e.message + '). Usando a versão que já está aqui.'); }
  let u = process.cpuUsage(), t = Date.now(); const bate = () => { const c = process.cpuUsage(u), a = Date.now(); if (process.connected) process.send({ mb: Math.round(process.memoryUsage().rss / 1048576), cpu: Math.round((c.user + c.system) / 10 / Math.max(1, a - t)), v: process.env.ATUALIZA || '' }); u = process.cpuUsage(); t = a; }; setInterval(bate, 5000);
  process.on('disconnect', () => process.emit('SIGTERM')); // o vigia sumiu: guarda tudo e sai
  await import('./server/server.js');
} else {
  const RES = !!process.env.RESERVA, QUEM = RES ? 'reserva' : 'pc', NUVEM = process.env.NUVEM || 'https://jjhyfkrfuaaomiidkkvo.supabase.co/rest/v1/rpc/', KEY = 'sb_publishable_OclI8ceMMaikWXozrfvWrg_KVTHreDM', DADOS = path.join(AQUI, 'data'), COPIAS = path.join(AQUI, 'copias');
  const PORTA = Number(process.env.PORT) || 3000, JOGO = RES ? PORTA + 1 : PORTA, PONTE = PORTA + 2, MINHA = RES ? (process.env.URL_PUBLICA || process.env.RENDER_EXTERNAL_URL || '') : '';
  const espera = ms => new Promise(r => setTimeout(r, ms)), diz = t => console.log(new Date().toTimeString().slice(0, 8) + ' ' + t);
  let filho = null, vez = 0, saindo = 0, online = 0, saude = {}, visto = 0, erros = [], enviado = '', perdeu = 0, tentando = 0;
  const rpc = async (n, a, ms = 15000) => { const r = await fetch(NUVEM + n, { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(a), signal: AbortSignal.timeout(ms) }), j = await r.json().catch(() => null); if (!r.ok) throw new Error(j && j.message || 'nuvem fora do ar'); return j; };
  const livre = p => new Promise(r => { const s = net.createServer(); s.once('error', () => r(false)); s.listen(p, () => s.close(() => r(true))); });
  const erro = t => { t = String(t).replace(/[a-f0-9]{48}/g, '…').slice(0, 500); if (erros.length < 50) erros.push(t); writeFile(path.join(DADOS, 'erros.log'), new Date().toISOString() + ' ' + t + '\n', { flag: 'a' }).catch(() => { }); };

  const mata = f => { if (process.platform === 'win32') execFile('taskkill', ['/pid', String(f.pid), '/T', '/F'], { windowsHide: true }, () => { }); else f.kill('SIGKILL'); }; // no Windows leva junto o túnel que ele abriu

  // o mundo: casas, visitantes e fendas. Vai para a nuvem sempre que muda
  const le = async () => { const o = {}; for (const f of ['casas.json', 'jogadores.json', 'mundo.json']) try { const t = await readFile(path.join(DADOS, f), 'utf8'); JSON.parse(t); o[f] = t; } catch { /* ainda não existe */ } return o; };
  const grava = async o => { await mkdir(DADOS, { recursive: true }); for (const f of ['casas.json', 'jogadores.json', 'mundo.json']) if (typeof o[f] === 'string') { JSON.parse(o[f]); const p = path.join(DADOS, f); await writeFile(p + '.novo', o[f]); await rename(p + '.novo', p); } };
  const sha = t => crypto.createHash('sha256').update(t).digest('hex');
  async function sobe(fim = false) { if (!vez) return; const d = await le(), h = sha(JSON.stringify(d)), novo = Object.keys(d).length && h !== enviado; if (!novo && !fim) return; await rpc('mundo_guarda', { p_chave: chave, p_vez: vez, p_dados: novo ? d : null, p_fim: fim }, 25000); if (novo) enviado = h; if (fim) vez = 0; }
  const perde = () => { if (perdeu || !filho) return; perdeu = 1; vez = 0; diz('O outro servidor assumiu. Parando sem salvar por cima.'); mata(filho); };

  // ponte local: o jogo fala com a nuvem por aqui, e cada gravação leva o número da vez
  const V = { servidor_sinal: 'servidor_sinal_v', servidor_guardar: 'servidor_guardar_v' };
  http.createServer((q, r) => { let c = '', n = q.url.slice(1); q.on('data', d => { c += d; if (c.length > 60000) q.destroy(); }); q.on('end', async () => { try { const a = JSON.parse(c || '{}'); if (V[n]) { if (!vez) { r.writeHead(400); return r.end('{"message":"sem a vez"}'); } a.p_vez = vez; if (n === 'servidor_sinal') { online = a.p_n | 0; } n = V[n]; }
    if (!/^[a-z_0-9]+$/.test(n)) { r.writeHead(404); return r.end(); } const f = await fetch(NUVEM + n, { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(a), signal: AbortSignal.timeout(8500) }), t = await f.text(); r.writeHead(f.status, { 'Content-Type': 'application/json' }); r.end(t); if (/perdeu a vez/.test(t)) perde(); } catch { r.writeHead(502); r.end('{"message":"nuvem fora do ar"}'); } }); }).listen(PONTE, '127.0.0.1');

  async function pega() {
    for (let i = 0; ; i++) {
      let r; try { r = await rpc('servidor_vez', { p_chave: chave, p_quem: QUEM, p_url: MINHA || null, p_forca: !RES && i > 40 }); } catch (e) { diz('Sem falar com a nuvem: ' + e.message); if (saindo) return false; await espera(5000); continue; }
      if (r.ok) { vez = r.vez; perdeu = 0; enviado = ''; if (r.dados && (RES || r.de === 'reserva')) { const velho = await le(); if (Object.keys(velho).length) { await mkdir(COPIAS, { recursive: true }); await writeFile(path.join(COPIAS, 'antes-da-troca.json'), JSON.stringify(velho)); } await grava(r.dados); enviado = sha(JSON.stringify(await le())); diz('Mundo recebido do outro servidor.'); } else await sobe().catch(e => diz('Ainda não enviei o mundo: ' + e.message)); return true; }
      if (RES || saindo) return false; if (!i) diz('A reserva está cuidando do mundo. Esperando ela salvar e passar para cá…'); await espera(3000);
    }
  }
  const roda = () => new Promise(fim => {
    visto = Date.now(); saude = {}; online = 0;
    const f = filho = fork(EU, ['jogo'], { cwd: AQUI, stdio: ['ignore', 'pipe', 'pipe', 'ipc'], execArgv: RES ? ['--max-old-space-size=300'] : [], env: { ...process.env, PORT: String(JOGO), NUVEM: `http://127.0.0.1:${PONTE}/`, ...(RES ? { CHAVE: chave, URL_PUBLICA: MINHA, VAGAS: process.env.VAGAS || '12', MUNDOS: '1' } : {}) } });
    const ve = d => { for (const l of String(d).split('\n')) if (l.trim()) { console.log(l); if (/erro|não guardei|não remontei|exception/i.test(l)) erro(l); } }; f.stdout.on('data', ve); f.stderr.on('data', ve);
    f.on('message', m => { visto = Date.now(); saude = m; });
    const cao = setInterval(() => { if (Date.now() - visto > 90000) { erro('Servidor travado por 90 s: religando'); mata(f); } }, 5000);
    f.on('exit', (c, s) => { clearInterval(cao); filho = null; if (c && c !== 5 || s === 'SIGKILL' && !perdeu) erro(`Servidor parou (${c ?? s})`); fim(perdeu ? 'perdeu' : c); });
  });
  let batendo = 0, sair = 0;
  setInterval(async () => { if (!vez || batendo) return; batendo = 1; const e = erros.splice(0, 20); try { const r = await rpc('servidor_bate', { p_chave: chave, p_vez: vez, p_saude: { ...saude, online, ligado: Math.round(process.uptime()) }, p_erros: e }); await sobe(); if (r.sair && filho && !sair) { sair = 1; diz('O PC voltou. Salvando e passando o mundo para ele.'); filho.kill('SIGTERM'); } } catch (x) { erros.unshift(...e); if (/perdeu a vez/.test(x.message)) perde(); } batendo = 0; }, 8000);

  // cópia diária no PC, trancada com a chave do servidor. Guarda 30 dias
  if (!RES) { const copia = async () => { try { const f = path.join(COPIAS, new Date().toISOString().slice(0, 10) + '.copia'); if (await stat(f).catch(() => 0)) return; const t = zlib.gzipSync(JSON.stringify(await rpc('servidor_backup', { p_chave: chave }, 60000))), iv = crypto.randomBytes(12), K = Buffer.from(crypto.hkdfSync('sha256', chave, 'cicatriz', 'copia diaria', 32)), c = crypto.createCipheriv('aes-256-gcm', K, iv), d = Buffer.concat([c.update(t), c.final()]); await mkdir(COPIAS, { recursive: true }); await writeFile(f, Buffer.concat([iv, c.getAuthTag(), d])); for (const x of (await readdir(COPIAS)).filter(x => /^\d{4}-\d\d-\d\d\.copia$/.test(x)).sort().slice(0, -30)) await unlink(path.join(COPIAS, x)); diz('Cópia de segurança do dia guardada.'); } catch (e) { diz('Não fiz a cópia do dia: ' + e.message); } }; setTimeout(copia, Number(process.env.COPIA_MS) || 60000); setInterval(copia, 3600000); }

  async function principal() {
    if (tentando) return; tentando = 1;
    try { while (!saindo) { if (!vez && !await pega()) return RES ? 0 : 1; const c = await roda(); if (c === 'perdeu') { if (RES) return 0; await espera(3000); continue; }
      if (saindo || sair || c === 0) { for (let i = 0; i < 3 && vez; i++) try { await sobe(true); } catch (e) { if (/perdeu/.test(e.message)) vez = 0; else await espera(1000); } sair = 0; return 0; }
      await sobe().catch(() => { }); if (c !== 5) await espera(4000); } } finally { tentando = 0; }
  }
  for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) try { process.on(s, async () => { if (saindo) return; saindo = 1; if (filho) { if (process.platform !== 'win32') filho.kill('SIGTERM'); setTimeout(() => process.exit(0), 25000).unref(); } else process.exit(0); }); } catch { /* sinal não existe neste sistema */ }
  process.on('unhandledRejection', e => diz('Erro ignorado: ' + (e && e.message)));

  if (!chave) { diz('Falta a chave do servidor.'); process.exit(1); }
  if (RES) {
    // porta pública: qualquer visita acorda a reserva; o jogo passa direto para o servidor de dentro
    const s = http.createServer((q, r) => { if (!tentando && !saindo) principal(); r.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); r.end(JSON.stringify({ reserva: filho ? 'no ar' : 'de prontidao', aparelho: q.headers['cf-connecting-ip'] ? 'cf' : q.headers['true-client-ip'] ? 'tc' : 'nao' })); });
    s.on('upgrade', (q, a, h) => { if (!filho) return a.destroy(); const b = net.connect(JOGO, '127.0.0.1', () => { const ip = String(q.headers['cf-connecting-ip'] || q.headers['true-client-ip'] || a.remoteAddress || '?').slice(0, 45); let t = `GET ${q.url} HTTP/1.1\r\n`; for (let i = 0; i < q.rawHeaders.length; i += 2) if (!/^(cf-connecting-ip)$/i.test(q.rawHeaders[i])) t += `${q.rawHeaders[i]}: ${q.rawHeaders[i + 1]}\r\n`; b.write(t + `cf-connecting-ip: ${ip}\r\n\r\n`); if (h.length) b.write(h); a.pipe(b); b.pipe(a); }); const f = () => { a.destroy(); b.destroy(); }; a.on('error', f); b.on('error', f); a.on('close', f); b.on('close', f); });
    s.listen(PORTA, () => { diz('Reserva de prontidão.'); principal(); });
    setInterval(() => { if (!filho && !tentando && !saindo) principal(); }, 20000);
  } else {
    if (!await livre(PORTA)) { diz('O servidor já está aberto em outra janela.'); process.exit(1); }
    process.exit(await principal() || 0);
  }
  if (RES) setInterval(() => { if (saindo && !filho && !tentando) process.exit(0); }, 500);
}
