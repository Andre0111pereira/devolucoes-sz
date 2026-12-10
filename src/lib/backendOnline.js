// Ambiente de teste online (página do claude.ai): os dados ficam no banco da própria página,
// compartilhado por todos que têm acesso ao link, com atualização em tempo real.
// Fotos, laudos e anexos ficam no armazenamento de arquivos da página.
import { definirBaixador, guardarFixo } from './dialogos.js'

// Coleções mantidas em memória e atualizadas ao vivo. As demais (auditoria, datas de saída,
// numeração) são consultadas quando precisa.
const AO_VIVO = ['pedidos', 'pecas', 'sem_conhecimento', 'lotes_suntech', 'lotes_sc', 'chegadas', 'atendimentos', 'clientes', 'config']

const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2))
const limpo = (obj) => JSON.parse(JSON.stringify(obj)) // remove undefined
const casa = (row, match) => Object.entries(match).every(([k, v]) => (Array.isArray(v) ? v.includes(row[k]) : row[k] === v))
const espera = (ms) => new Promise((r) => setTimeout(r, ms))

const TIPOS_ARQUIVO = ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'video/mp4', 'video/webm', 'video/quicktime', 'application/pdf', 'text/csv', 'text/plain', 'application/json', 'text/markdown']

export function backendOnline() {
  let db = null, assets = null, userCap = null
  let meuId = null
  const cache = {}
  const ouvintes = new Set()
  let avisoTimer = null
  const avisarTodos = () => { clearTimeout(avisoTimer); avisoTimer = setTimeout(() => ouvintes.forEach((cb) => cb()), 120) }

  const usuarios = [
    { id: 'u-suporte', nome: 'Suporte', perfil: 'suporte' },
    { id: 'u-lab', nome: 'Laboratório', perfil: 'laboratorio' },
    { id: 'u-gestao', nome: 'Gestão', perfil: 'gestao' },
    { id: 'u-recebimento', nome: 'Recebimento', perfil: 'recebimento' },
  ]
  const authOuv = new Set()

  let iniciando = null
  const init = () => (iniciando ||= (async () => {
    const claude = window.claude
    if (!claude?.use) throw new Error('Abra este sistema pelo link do claude.ai para usar o ambiente de teste online.')
    db = await claude.use('db')
    if (!db) throw new Error('Não foi possível acessar os dados. Entre no claude.ai com sua conta da empresa e abra o link de novo.')
    ;[assets, userCap] = await Promise.all([claude.use('assets'), claude.use('user')])
    meuId = (await userCap?.id?.()) || uid()
    const downloads = await claude.use('downloads')
    if (downloads) definirBaixador(async (nome, blob) => { await downloads.save({ filename: nome, data: blob }) })

    // Assina as coleções principais; espera a primeira resposta de cada (até 10 s).
    await Promise.all(AO_VIVO.map((t) => new Promise((pronto) => {
      cache[t] = []
      const limite = setTimeout(pronto, 10000)
      db.collection(t).onSnapshot((snap) => {
        cache[t] = snap.docs.map((d) => ({ ...d.data(), id: d.id }))
        if (!snap.metadata.fromCache) { clearTimeout(limite); pronto() }
        avisarTodos()
      }, (e) => { console.warn('Falha ao acompanhar', t, e); clearTimeout(limite); pronto() })
    })))
  })())

  const doc = (t, id) => db.collection(t).doc(id)

  async function listar(table, match = {}) {
    if (AO_VIVO.includes(table)) return (cache[table] || []).filter((r) => casa(r, match)).map((r) => ({ ...r }))
    // Consulta sob demanda (filtros de igualdade; listas em blocos de 30)
    const entradas = Object.entries(match)
    const lista = entradas.find(([, v]) => Array.isArray(v))
    const blocos = lista ? Array.from({ length: Math.ceil(lista[1].length / 30) || 1 }, (_, i) => lista[1].slice(i * 30, i * 30 + 30)) : [null]
    const out = []
    for (const bloco of blocos) {
      if (lista && !bloco.length) continue
      let q = db.collection(table)
      for (const [k, v] of entradas) q = Array.isArray(v) ? q.where(k, 'in', bloco) : q.where(k, '==', v)
      const snap = await q.get()
      out.push(...snap.docs.map((d) => ({ ...d.data(), id: d.id })))
    }
    return out
  }

  // Atualiza a cópia em memória na hora (a confirmação do banco chega logo depois).
  const local = (table, id, dados, apagar) => {
    if (!AO_VIVO.includes(table)) return
    const arr = cache[table] || (cache[table] = [])
    const i = arr.findIndex((r) => r.id === id)
    if (apagar) { if (i >= 0) arr.splice(i, 1); return }
    if (i >= 0) arr[i] = { ...arr[i], ...dados, id }
    else arr.push({ ...dados, id })
  }

  async function emParalelo(itens, fn, n = 6) {
    const fila = [...itens]
    await Promise.all(Array.from({ length: Math.min(n, fila.length) }, async () => { while (fila.length) await fn(fila.shift()) }))
  }

  return {
    modo: 'online',
    init,
    compartilhado: true,
    usuariosDemo: usuarios,
    async getUser() {
      const id = guardarFixo.get('sz_online_perfil')
      return usuarios.find((u) => u.id === id) || null
    },
    async loginDemo(id) { guardarFixo.set('sz_online_perfil', id); authOuv.forEach((cb) => cb()) },
    async logout() { guardarFixo.del('sz_online_perfil'); authOuv.forEach((cb) => cb()) },
    onAuth(cb) { authOuv.add(cb); return () => authOuv.delete(cb) },

    list: listar,
    async recentes(table, coluna, limite) {
      const snap = await db.collection(table).orderBy(coluna, 'desc').limit(Math.min(limite, 1000)).get()
      return snap.docs.map((d) => ({ ...d.data(), id: d.id }))
    },
    async insert(table, rows) {
      const linhas = (Array.isArray(rows) ? rows : [rows]).map((r) => limpo({ criado_em: new Date().toISOString(), ...r, id: r.id || uid() }))
      if (table === 'auditoria') linhas.forEach((r) => (r.em = r.em || new Date().toISOString()))
      await emParalelo(linhas, async (r) => { const { id, ...dados } = r; local(table, id, dados); await doc(table, id).set(dados) })
      avisarTodos()
      return linhas.map((r) => ({ ...r }))
    },
    async update(table, id, patch) {
      const p = limpo(patch)
      local(table, id, p)
      // campos que viram null precisam ir explicitamente
      for (const [k, v] of Object.entries(patch)) if (v === null || v === undefined) p[k] = null
      await doc(table, id).update(p)
      avisarTodos()
      if (AO_VIVO.includes(table)) return { ...(cache[table].find((r) => r.id === id) || {}) }
      const s = await doc(table, id).get()
      return s.exists ? { ...s.data(), id } : null
    },
    async updateMany(table, ids, patch) {
      await emParalelo(ids, async (id) => { const p = limpo(patch); for (const [k, v] of Object.entries(patch)) if (v == null) p[k] = null; local(table, id, p); await doc(table, id).update(p) })
      avisarTodos()
    },
    async remove(table, id) { local(table, id, null, true); await doc(table, id).delete(); avisarTodos() },
    async upsert(table, rows, chave) {
      for (const r of Array.isArray(rows) ? rows : [rows]) {
        const [existente] = await listar(table, { [chave]: r[chave] })
        if (existente) await this.update(table, existente.id, r)
        else await this.insert(table, r)
      }
    },
    // Numeração sem repetir mesmo com duas pessoas abrindo pedidos ao mesmo tempo (trava curta no contador).
    async proximoNumero(tipo) {
      const ano = new Date().getFullYear()
      const ref = doc('numeracao', `${tipo}-${ano}`)
      for (let tentativa = 0; tentativa < 40; tentativa++) {
        const lease = await ref.acquire({ holder: meuId + '-' + tentativa, ttlMs: 4000 })
        if (lease.acquired) {
          const atual = await ref.get()
          const seq = ((atual.exists && atual.data().ultimo) || 0) + 1
          await ref.set({ ultimo: seq })
          return { ano, seq, numero: `${tipo}-${ano}-${String(seq).padStart(4, '0')}` }
        }
        await espera(250 + Math.random() * 250)
      }
      throw new Error('Não foi possível gerar o número agora. Tente de novo.')
    },
    async upload(path, blob, contentType) {
      if (!assets) throw new Error('Seu acesso a este link não permite enviar arquivos. Peça acesso de Colaborador/Editor.')
      const tipo = contentType || blob.type
      if (!TIPOS_ARQUIVO.includes(tipo)) throw new Error('No ambiente de teste só dá para anexar imagens, PDF ou texto/CSV.')
      const r = await assets.upload(blob, { type: tipo })
      return 'asset:' + r.id
    },
    async url(path) {
      if (!path) return null
      if (path.startsWith('asset:')) return '/_blob/' + path.slice(6)
      return null
    },
    async notify(assunto, mensagem) { console.info('[teste online] aviso ao Suporte:', assunto, '\n', mensagem) },
    async enviarEmail({ para, assunto }) { console.info('[teste online] e-mail (não enviado):', assunto, '→', para); return { ok: true, demo: true } },
    subscribe(cb) { ouvintes.add(cb); return () => ouvintes.delete(cb) },
  }
}
