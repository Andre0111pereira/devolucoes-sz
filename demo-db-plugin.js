// Só para o modo demonstração rodando com "npm run dev":
// guarda os dados de teste num arquivo (.demo-db.json) para que todos os navegadores
// deste computador vejam os mesmos dados (Suporte numa aba, Laboratório em outra, TV...).
// Cada alteração chega como uma operação (inserir, atualizar...) e é aplicada sobre o arquivo,
// então duas abas gravando ao mesmo tempo não apagam o trabalho uma da outra.
// Em produção quem faz isso é o Supabase; este plugin não entra no build.
import fs from 'node:fs'
import path from 'node:path'
import { aplicarOperacao } from './src/lib/demo-ops.js'

export default function demoDbPlugin() {
  // No modo "campo" (teste com a equipe pela rede) os dados ficam em dados-campo.json, separados da demonstração.
  let arquivo = null, versao = 0, db = null
  const salvar = () => { fs.writeFileSync(arquivo, JSON.stringify(db)); versao = Date.now() }
  const json = (res, obj, status = 200) => { res.statusCode = status; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(obj)) }
  const lerCorpo = (req) => new Promise((ok, erro) => {
    const partes = []
    req.on('data', (c) => partes.push(c))
    req.on('end', () => { try { ok(JSON.parse(Buffer.concat(partes).toString('utf8'))) } catch (e) { erro(e) } })
  })

  return {
    name: 'sz-demo-db',
    apply: 'serve',
    configureServer(server) {
      arquivo = path.resolve(server.config.mode === 'campo' ? 'dados-campo.json' : '.demo-db.json')
      versao = fs.existsSync(arquivo) ? Date.now() : 0
      db = fs.existsSync(arquivo) ? JSON.parse(fs.readFileSync(arquivo, 'utf8')) : null
      server.middlewares.use('/__demo-db', async (req, res) => {
        try {
          if (req.method === 'GET') {
            if (req.url.includes('so=versao')) return json(res, { versao })
            return json(res, { versao, db })
          }
          // Uma alteração por vez.
          if (req.method === 'POST' && req.url.startsWith('/op')) {
            if (!db) return json(res, { erro: 'Sem dados de teste no servidor' }, 409)
            const op = await lerCorpo(req)
            const anterior = versao
            let resultado = null
            if (op.tipo === 'reset') db = op.db
            else resultado = aplicarOperacao(db, op)
            salvar()
            return json(res, { versao, anterior, resultado })
          }
          // Carga inicial (servidor vazio): aceita só se ainda não houver dados.
          if (req.method === 'PUT') {
            const novo = await lerCorpo(req)
            if (req.headers['x-semente'] !== '1') return json(res, { erro: 'Página desatualizada: recarregue (F5).' }, 409)
            if (db && (db.pedidos?.length || 0) >= (novo.pedidos?.length || 0)) return json(res, { versao, mantido: true })
            db = novo
            salvar()
            return json(res, { versao })
          }
          res.statusCode = 405
          res.end()
        } catch (e) {
          json(res, { erro: e.message }, 400)
        }
      })
    },
  }
}
