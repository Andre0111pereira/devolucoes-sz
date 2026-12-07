import React from 'react'
import { useApp } from '../contexto.jsx'
import { etapaLab, fmtDataHora, textoEsperada } from '../lib/regras.js'
import { tempoDesde } from './Recebimento.jsx'

const COLUNAS = [
  { id: 'recebimento', titulo: '📦 No recebimento', dica: 'chegou, aguardando o Laboratório retirar' },
  { id: 'fila', titulo: '⏳ Na fila', dica: 'com o Laboratório, análise ainda não iniciada' },
  { id: 'analise', titulo: '🔬 Em análise', dica: 'análise iniciada' },
]

// Quadro do que está com o Laboratório: quem está em análise, desde quando e quanto falta.
export default function QuadroLab({ onAbrir, compacto }) {
  const { dados } = useApp()
  const chegadas = dados.chegadas || []
  const porEtapa = { recebimento: [], fila: [], analise: [] }
  for (const p of dados.pedidos) {
    const e = etapaLab(p, chegadas)
    if (e) porEtapa[e].push(p)
  }
  const analisadas = (p) => dados.pecas.filter((x) => x.pedido_id === p.id && (x.status === 'Boa' || x.status === 'Ruim')).length
  const desde = (p, e) => {
    if (e === 'recebimento') {
      const c = chegadas.filter((x) => x.pedido_id === p.id && x.status === 'Aguardando retirada').sort((a, b) => String(a.criado_em).localeCompare(String(b.criado_em)))[0]
      return c?.criado_em
    }
    if (e === 'analise') return p.analise_iniciada_em || p.analise_inicio_em
    return p.recebido_em
  }
  const ordenar = (lista, e) => [...lista].sort((a, b) => String(desde(a, e) || '').localeCompare(String(desde(b, e) || '')))

  return (
    <div className="card">
      <h2 style={{ marginBottom: 10 }}>Com o Laboratório <small>· o que está em verificação agora</small></h2>
      <div className="grid g3" style={{ alignItems: 'start' }}>
        {COLUNAS.map((col) => (
          <div key={col.id}>
            <div style={{ fontWeight: 700, marginBottom: 2 }}>{col.titulo} <span className="badge b-info">{porEtapa[col.id].length}</span></div>
            <div className="muted" style={{ fontSize: 12.5, marginBottom: 8 }}>{col.dica}</div>
            {!porEtapa[col.id].length && <div className="vazio" style={{ padding: 10 }}>Nenhum.</div>}
            <div style={{ maxHeight: compacto ? 260 : 380, overflowY: 'auto' }}>
              {ordenar(porEtapa[col.id], col.id).map((p) => {
                const d = desde(p, col.id)
                const n = analisadas(p)
                return (
                  <div key={p.id} onClick={() => onAbrir?.(p)} title={onAbrir ? 'Abrir pedido' : undefined}
                    style={{ padding: '8px 10px', border: '1px solid var(--line)', borderRadius: 10, marginBottom: 6, cursor: onAbrir ? 'pointer' : undefined, background: '#fff' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                      <b className="mono">{p.numero}</b>
                      {d && <span className="muted" style={{ fontSize: 12 }} title={fmtDataHora(d)}>há {tempoDesde(d)}</span>}
                    </div>
                    <div style={{ fontSize: 13.5 }}>{p.cliente}</div>
                    <div className="muted" style={{ fontSize: 12.5 }}>
                      {col.id === 'analise'
                        ? <>{n}/{p.qtd_recebida} analisada(s){p.analise_iniciada_por_nome ? ` · ${p.analise_iniciada_por_nome}` : ''}</>
                        : <>{p.qtd_recebida}/{textoEsperada(p)} recebida(s)</>}
                    </div>
                    {col.id === 'analise' && p.qtd_recebida > 0 && (
                      <div className="progresso" style={{ marginTop: 4, height: 6 }}><div style={{ width: `${(n / p.qtd_recebida) * 100}%` }} /></div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
