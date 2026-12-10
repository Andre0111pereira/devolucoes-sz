// Camada de acesso a dados. Dois modos com a mesma interface:
//  - Supabase (produção): quando VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY estão definidas.
//  - Demonstração: dados salvos no navegador (localStorage), para testar sem configurar nada.
import { createClient } from '@supabase/supabase-js'
import { seedDemo } from './seed.js'
import { aplicarOperacao } from './demo-ops.js'
import { backendOnline } from './backendOnline.js'
import { avisar, guardar } from './dialogos.js'

const URL_SB = import.meta.env.VITE_SUPABASE_URL
const KEY_SB = import.meta.env.VITE_SUPABASE_ANON_KEY

// ======================= SUPABASE =======================
// Link do e-mail de convite (ou de recuperação de senha): a pessoa entra logada pelo link,
// mas ainda não tem senha. Guardamos isso antes do Supabase ler e limpar o endereço.
const CHAVE_DEFINIR_SENHA = 'sz-definir-senha'
function lerLinkDoEmail() {
  let erro = ''
  try {
    const h = new URLSearchParams(location.hash.replace(/^#\/?/, ''))
    if (['invite', 'recovery'].includes(h.get('type')) && h.get('access_token')) sessionStorage.setItem(CHAVE_DEFINIR_SENHA, '1')
    if (h.get('error_description')) {
      erro = h.get('error_code') === 'otp_expired'
        ? 'O link do e-mail expirou ou já foi usado. Peça à Gestão para enviar um novo convite.'
        : h.get('error_description').replace(/\+/g, ' ')
      history.replaceState(null, '', location.pathname + location.search)
    }
  } catch { /* navegador sem sessionStorage: segue sem o aviso */ }
  return erro
}

function supabaseBackend() {
  const erroLink = lerLinkDoEmail()
  const sb = createClient(URL_SB, KEY_SB)
  const chk = ({ data, error }) => { if (error) throw new Error(error.message); return data }
  let perfilCache = null

  return {
    modo: 'supabase',
    async getUser() {
      const { data } = await sb.auth.getSession()
      const u = data.session?.user
      if (!u) return null
      // o Supabase já leu o token do link do e-mail: tira do endereço para não atrapalhar a navegação entre abas
      if (/access_token=/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search)
      if (perfilCache?.id === u.id) return perfilCache
      const p = chk(await sb.from('profiles').select('*').eq('id', u.id).maybeSingle())
      // Na tela e no registro aparece o perfil (Suporte, Laboratório, Gestão), não o nome da pessoa.
      // Quem fez cada ação continua identificado pelo id do usuário na auditoria do banco.
      const perfil = p?.perfil || 'suporte'
      perfilCache = { id: u.id, email: u.email, nome: { suporte: 'Suporte', laboratorio: 'Laboratório', gestao: 'Gestão', recebimento: 'Recebimento' }[perfil], perfil }
      return perfilCache
    },
    async login(email, senha) {
      chk(await sb.auth.signInWithPassword({ email, password: senha }))
      perfilCache = null
      return this.getUser()
    },
    async logout() { perfilCache = null; await sb.auth.signOut() },
    async trocarSenha(nova) {
      chk(await sb.auth.updateUser({ password: nova }))
      try { sessionStorage.removeItem(CHAVE_DEFINIR_SENHA) } catch { /* ignora */ }
    },
    // true quando a pessoa entrou pelo link do convite e ainda precisa criar a senha
    precisaDefinirSenha() {
      try { return sessionStorage.getItem(CHAVE_DEFINIR_SENHA) === '1' } catch { return false }
    },
    erroLink,
    onAuth(cb) {
      const { data } = sb.auth.onAuthStateChange((evento) => { if (evento === 'TOKEN_REFRESHED') return; perfilCache = null; cb() })
      return () => data.subscription.unsubscribe()
    },
    async list(table, match = {}) {
      // Listas grandes de valores (ex.: 240 IDs colados) vão em blocos de 150; páginas de 1000 linhas.
      const lista = Object.entries(match).find(([, v]) => Array.isArray(v))
      if (lista && lista[1].length > 150) {
        const out = []
        for (let i = 0; i < lista[1].length; i += 150) out.push(...await this.list(table, { ...match, [lista[0]]: lista[1].slice(i, i + 150) }))
        return out
      }
      if (lista && !lista[1].length) return []
      const out = []
      for (let de = 0; ; de += 1000) {
        let q = sb.from(table).select('*').range(de, de + 999)
        for (const [k, v] of Object.entries(match)) q = Array.isArray(v) ? q.in(k, v) : q.eq(k, v)
        const rows = chk(await q)
        out.push(...rows)
        if (rows.length < 1000) break
      }
      return out
    },
    async recentes(table, coluna, limite) {
      return chk(await sb.from(table).select('*').order(coluna, { ascending: false }).limit(limite))
    },
    async insert(table, rows) {
      const arr = Array.isArray(rows) ? rows : [rows]
      const out = []
      for (let i = 0; i < arr.length; i += 500) out.push(...chk(await sb.from(table).insert(arr.slice(i, i + 500)).select()))
      return out
    },
    async update(table, id, patch) {
      return chk(await sb.from(table).update(patch).eq('id', id).select().single())
    },
    async updateMany(table, ids, patch) {
      for (let i = 0; i < ids.length; i += 200) chk(await sb.from(table).update(patch).in('id', ids.slice(i, i + 200)))
    },
    async remove(table, id) { chk(await sb.from(table).delete().eq('id', id)) },
    async upsert(table, rows, onConflict) {
      const arr = Array.isArray(rows) ? rows : [rows]
      for (let i = 0; i < arr.length; i += 500) chk(await sb.from(table).upsert(arr.slice(i, i + 500), { onConflict }))
    },
    async proximoNumero(tipo) {
      return chk(await sb.rpc('proximo_numero', { p_tipo: tipo }))
    },
    async upload(path, blob, contentType) {
      chk(await sb.storage.from('arquivos').upload(path, blob, { contentType, upsert: true }))
      return path
    },
    async url(path) {
      if (!path) return null
      const d = chk(await sb.storage.from('arquivos').createSignedUrl(path, 3600))
      return d.signedUrl
    },
    async notify(assunto, mensagem, para) {
      try { await sb.functions.invoke('notify', { body: { assunto, mensagem, para: para || undefined } }) }
      catch (e) { console.warn('E-mail não enviado:', e.message) }
    },
    // E-mail completo (HTML + anexos). Devolve { ok, motivo }.
    async enviarEmail({ para, assunto, html, texto, anexos = [] }) {
      const { data, error } = await sb.functions.invoke('notify', { body: { para, assunto, mensagem: texto, html, anexos } })
      if (error) return { ok: false, motivo: /not found|404/i.test(String(error.message || error)) ? 'a função de e-mail não está publicada no Supabase' : (error.message || String(error)) }
      return data?.ok ? { ok: true } : { ok: false, motivo: data?.motivo || `o provedor de e-mail recusou (${data?.status || 'sem resposta'})` }
    },
    subscribe(cb) {
      const ch = sb.channel('mudancas')
      for (const t of ['pedidos', 'pecas', 'sem_conhecimento', 'lotes_suntech', 'lotes_sc', 'chegadas', 'atendimentos', 'atendimento_interacoes'])
        ch.on('postgres_changes', { event: '*', schema: 'public', table: t }, () => cb(t))
      ch.subscribe()
      return () => sb.removeChannel(ch)
    },
  }
}

// ======================= DEMONSTRAÇÃO =======================
// Base vazia para o teste em campo (só os parâmetros padrão).
const ZERADO = !!import.meta.env.VITE_ZERADO
function baseVazia() {
  return { pedidos: [], pecas: [], sem_conhecimento: [], lotes_suntech: [], lotes_sc: [], chegadas: [], atendimentos: [], atendimento_interacoes: [], clientes: [], saidas: [], auditoria: [],
    config: [
      { id: 'cfg-1', chave: 'dias_alerta_parado', valor: '7' },
      { id: 'cfg-2', chave: 'garantia_padrao_dias', valor: '90' },
      { id: 'cfg-3', chave: 'email_suporte', valor: '' },
    ], numeracao: {}, arquivos: {} }
}
const semente = () => (ZERADO ? baseVazia() : seedDemo())

function demoBackend() {
  const CHAVE = ZERADO ? 'sz_campo_v1' : 'sz_dev_demo_v1'
  const ouvintes = new Set()
  const avisarTodos = () => ouvintes.forEach((cb) => cb())
  const URL_SERVIDOR = new URL('__demo-db', document.baseURI).href

  // Com "npm run dev" os dados ficam no servidor de teste (arquivo .demo-db.json), compartilhados
  // entre todos os navegadores do computador. Sem servidor (ex.: site estático), ficam neste navegador.
  let cache = null
  let noServidor = false
  let versao = 0
  let fila = Promise.resolve()
  let pendentes = 0

  const lerLocal = () => { try { return JSON.parse(localStorage.getItem(CHAVE)) } catch { return null } }
  const salvarLocal = () => {
    try { localStorage.setItem(CHAVE, JSON.stringify(cache)) }
    catch { avisar('Armazenamento do navegador cheio (modo demonstração). Use fotos menores ou reinicie os dados.') }
  }
  const buscarDoServidor = async () => {
    const j = await (await fetch(URL_SERVIDOR)).json()
    if (j.db) { cache = j.db; versao = j.versao }
    return j
  }

  // Executa uma alteração. No servidor, cada operação é aplicada sozinha (sem sobrescrever o resto).
  const executar = (op, avisar = true) => {
    pendentes++
    const tarefa = fila.then(async () => {
      if (noServidor) {
        const r = await fetch(URL_SERVIDOR + '/op', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(op) })
        const j = await r.json()
        if (!r.ok) throw new Error(j.erro || 'Falha ao salvar no servidor de teste')
        if (op.tipo === 'reset') { cache = op.db; versao = j.versao; return null }
        if (j.anterior !== versao) await buscarDoServidor() // outra aba alterou algo antes: pega tudo atualizado
        else { aplicarOperacao(ler(), op, j.resultado); versao = j.versao }
        return j.resultado
      }
      const res = op.tipo === 'reset' ? ((cache = op.db), null) : aplicarOperacao(ler(), op)
      salvarLocal()
      return res
    })
    fila = tarefa.catch(() => {}).finally(() => { pendentes-- })
    return tarefa.then((res) => { if (avisar) avisarTodos(); return res })
  }

  let iniciando = null
  const init = () => (iniciando ||= (async () => {
    try {
      const r = await fetch(URL_SERVIDOR + '?so=versao')
      if (r.ok && (r.headers.get('content-type') || '').includes('json')) {
        noServidor = true
        const j = await buscarDoServidor()
        if (!j.db) {
          // Servidor vazio: envia a cópia deste navegador (ou os exemplos) como ponto de partida.
          cache = ZERADO ? semente() : lerLocal() || semente()
          const resp = await (await fetch(URL_SERVIDOR, { method: 'PUT', headers: { 'content-type': 'application/json', 'x-semente': '1' }, body: JSON.stringify(cache) })).json()
          if (resp.mantido) await buscarDoServidor()
          else versao = resp.versao
        }
        // Acompanha as mudanças feitas em outros navegadores/abas.
        setInterval(async () => {
          if (pendentes) return
          try {
            const { versao: v } = await (await fetch(URL_SERVIDOR + '?so=versao')).json()
            if (v && v !== versao && !pendentes) { await buscarDoServidor(); avisarTodos() }
          } catch { /* servidor fora do ar */ }
        }, 1500)
        return
      }
    } catch { /* sem servidor */ }
    cache = lerLocal() || semente()
    // Sem servidor: sincroniza só as abas deste navegador.
    window.addEventListener('storage', (e) => { if (e.key === CHAVE) { cache = lerLocal() || cache; avisarTodos() } })
  })())

  const ler = () => cache || (cache = lerLocal() || semente())

  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()))
  const casa = (row, match) =>
    Object.entries(match).every(([k, v]) => (Array.isArray(v) ? v.includes(row[k]) : row[k] === v))
  const usuarios = [
    { id: 'u-suporte', nome: 'Suporte', perfil: 'suporte', email: 'suporte@exemplo' },
    { id: 'u-lab', nome: 'Laboratório', perfil: 'laboratorio', email: 'laboratorio@exemplo' },
    { id: 'u-gestao', nome: 'Gestão', perfil: 'gestao', email: 'gestao@exemplo' },
    { id: 'u-recebimento', nome: 'Recebimento', perfil: 'recebimento', email: 'recebimento@exemplo' },
  ]
  const authOuv = new Set()

  return {
    modo: 'demo',
    init,
    get compartilhado() { return noServidor },
    zerado: ZERADO,
    usuariosDemo: usuarios,
    async getUser() {
      const id = guardar.get('sz_demo_user')
      return usuarios.find((u) => u.id === id) || null
    },
    async loginDemo(id) { guardar.set('sz_demo_user', id); authOuv.forEach((cb) => cb()) },
    async logout() { guardar.del('sz_demo_user'); authOuv.forEach((cb) => cb()) },
    onAuth(cb) { authOuv.add(cb); return () => authOuv.delete(cb) },
    async list(table, match = {}) {
      await fila
      return (ler()[table] || []).filter((r) => casa(r, match)).map((r) => ({ ...r }))
    },
    async recentes(table, coluna, limite) {
      await fila
      return [...(ler()[table] || [])].sort((a, b) => String(b[coluna]).localeCompare(String(a[coluna]))).slice(0, limite)
    },
    async insert(table, rows) {
      const linhas = (Array.isArray(rows) ? rows : [rows]).map((r) => ({ id: uid(), criado_em: new Date().toISOString(), ...r }))
      if (table === 'auditoria') linhas.forEach((r) => (r.em = r.em || new Date().toISOString()))
      await executar({ tipo: 'insert', tabela: table, linhas })
      return linhas.map((r) => ({ ...r }))
    },
    async update(table, id, patch) {
      const r = await executar({ tipo: 'update', tabela: table, id, patch })
      return r ? { ...r } : r
    },
    async updateMany(table, ids, patch) { await executar({ tipo: 'updateMany', tabela: table, ids, patch }) },
    async remove(table, id) { await executar({ tipo: 'delete', tabela: table, id }) },
    async upsert(table, rows, onConflict) {
      const linhas = (Array.isArray(rows) ? rows : [rows]).map((r) => ({ id: uid(), ...r }))
      await executar({ tipo: 'upsert', tabela: table, linhas, chave: onConflict })
    },
    async proximoNumero(tipo) {
      const ano = new Date().getFullYear()
      const seq = await executar({ tipo: 'numero', tipoPedido: tipo, ano }, false)
      return { ano, seq, numero: `${tipo}-${ano}-${String(seq).padStart(4, '0')}` }
    },
    async upload(path, blob) {
      const dados = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(blob) })
      await executar({ tipo: 'arquivo', path, dados }, false)
      return path
    },
    async url(path) { await fila; return path ? ler().arquivos?.[path] || null : null },
    async notify(assunto, mensagem, para) { console.info('[demo] e-mail ao Suporte' + (para ? ` (${para})` : '') + ':', assunto, '\n', mensagem) },
    // Na demonstração nada sai de verdade: o e-mail fica guardado para conferir na tela.
    async enviarEmail({ para, assunto, html, anexos = [] }) {
      console.info('[demo] e-mail (não enviado de verdade):', assunto, '→', para, anexos.map((a) => a.nome))
      return { ok: true, demo: true }
    },
    subscribe(cb) { ouvintes.add(cb); return () => ouvintes.delete(cb) },
    async resetarDemo() { localStorage.removeItem(CHAVE); await executar({ tipo: 'reset', db: semente() }) },
  }
}

// VITE_MODO=online gera a versão de teste publicada no claude.ai (dados compartilhados online).
export const backend = import.meta.env.VITE_MODO === 'online' ? backendOnline()
  : URL_SB && KEY_SB ? supabaseBackend() : demoBackend()
