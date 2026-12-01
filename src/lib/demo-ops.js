// Operações do modo demonstração. O mesmo código roda no navegador e no servidor de teste,
// para que cada alteração seja aplicada uma a uma (e uma aba não apague o que a outra fez).

export function aplicarOperacao(db, op, resultadoServidor) {
  switch (op.tipo) {
    case 'insert':
      db[op.tabela] = [...(db[op.tabela] || []), ...op.linhas]
      return op.linhas
    case 'update': {
      const t = db[op.tabela] || []
      const i = t.findIndex((r) => r.id === op.id)
      if (i < 0) return null
      t[i] = { ...t[i], ...op.patch }
      return t[i]
    }
    case 'updateMany': {
      const ids = new Set(op.ids)
      db[op.tabela] = (db[op.tabela] || []).map((r) => (ids.has(r.id) ? { ...r, ...op.patch } : r))
      return null
    }
    case 'upsert': {
      const t = db[op.tabela] || []
      for (const r of op.linhas) {
        const i = t.findIndex((x) => x[op.chave] === r[op.chave])
        if (i >= 0) t[i] = { ...t[i], ...r, id: t[i].id }
        else t.push(r)
      }
      db[op.tabela] = t
      return null
    }
    case 'numero': {
      db.numeracao = db.numeracao || {}
      const k = op.tipoPedido + op.ano
      db.numeracao[k] = resultadoServidor ?? (db.numeracao[k] || 0) + 1
      return db.numeracao[k]
    }
    case 'delete':
      db[op.tabela] = (db[op.tabela] || []).filter((r) => r.id !== op.id)
      return null
    case 'arquivo':
      db.arquivos = { ...(db.arquivos || {}), [op.path]: op.dados }
      return op.path
    default:
      throw new Error('Operação desconhecida: ' + op.tipo)
  }
}
