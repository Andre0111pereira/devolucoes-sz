import React, { useState } from 'react'
import { useApp } from '../contexto.jsx'
import { Badge } from '../componentes.jsx'
import { criarLote, enviarLote, fecharLote, retornoPecaSuntech } from '../lib/api.js'
import { fmtData, totaisPorModelo } from '../lib/regras.js'

export default function Suntech() {
  const { user, dados, recarregar } = useApp()
  const [marc, setMarc] = useState(new Set())
  const numPedido = (id) => dados.pedidos.find((p) => p.id === id)?.numero || '—'

  const disponiveis = dados.pecas.filter((p) => p.deposito === 'SUNT-MANUT' && p.status === 'Ruim' && !p.lote_id)
  const lotes = [...dados.lotes].sort((a, b) => String(b.criado_em).localeCompare(String(a.criado_em)))
  const todasLote = dados.pecas.filter((p) => p.lote_id)
  const alternar = (id) => setMarc((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })
  const ids = disponiveis.filter((p) => marc.has(p.id)).map((p) => p.id)

  return (
    <>
      <div className="grid g4" style={{ marginBottom: 16 }}>
        <div className="kpi destaque"><div className="rot">Aguardando lote</div><div className="val">{disponiveis.length}</div><div className="det">peças com destino SUNT-MANUT</div></div>
        <div className="kpi"><div className="rot">Na Suntech</div><div className="val">{todasLote.filter((p) => !p.suntech_resultado && lotes.find((l) => l.id === p.lote_id)?.status === 'Enviado').length}</div><div className="det">enviadas, sem retorno</div></div>
        <div className="kpi"><div className="rot">Consertadas</div><div className="val" style={{ color: 'var(--ok)' }}>{todasLote.filter((p) => p.suntech_resultado === 'Consertada').length}</div></div>
        <div className="kpi"><div className="rot">Sem conserto / descarte</div><div className="val" style={{ color: 'var(--bad)' }}>{todasLote.filter((p) => p.suntech_resultado === 'Sem conserto/descarte').length}</div></div>
      </div>

      <div className="card">
        <div className="linha-titulo">
          <h2>Peças para enviar à Suntech <small>· {disponiveis.length}</small></h2>
          <div className="dir">
            <button className="btn" onClick={() => setMarc(new Set(ids.length === disponiveis.length ? [] : disponiveis.map((p) => p.id)))}>Selecionar todas</button>
            <button className="btn primario" disabled={!ids.length} onClick={async () => { await criarLote(user, ids); setMarc(new Set()); recarregar() }}>Criar lote com {ids.length}</button>
          </div>
        </div>
        {!disponiveis.length ? <div className="vazio">Nenhuma peça aguardando lote.</div> : (
          <table>
            <thead><tr><th></th><th>ID</th><th>Modelo</th><th>Pedido</th><th>Problema</th><th>Analisada em</th></tr></thead>
            <tbody>{disponiveis.map((p) => (
              <tr key={p.id} className="clicavel" onClick={() => alternar(p.id)}>
                <td><input type="checkbox" checked={marc.has(p.id)} readOnly /></td>
                <td className="mono">{p.serial}</td><td>{p.modelo}</td><td className="mono">{numPedido(p.pedido_id)}</td><td>{p.problema}</td><td>{fmtData(p.analisado_em)}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>

      {lotes.map((l) => {
        const ps = dados.pecas.filter((p) => p.lote_id === l.id)
        const pend = ps.filter((p) => !p.suntech_resultado).length
        return (
          <div className="card" key={l.id}>
            <div className="linha-titulo">
              <h2 className="mono">{l.numero}</h2><Badge s={l.status} />
              <span className="muted">criado {fmtData(l.criado_em)}{l.enviado_em && ` · enviado ${fmtData(l.enviado_em)}`}{l.retornado_em && ` · retornou ${fmtData(l.retornado_em)}`}</span>
              <div className="dir">
                {totaisPorModelo(ps).map(([m, n]) => <span key={m} className="chip">{m}<b>{n}</b></span>)}
                {l.status === 'Montando' && <button className="btn laranja" onClick={async () => { await enviarLote(user, l); recarregar() }}>Marcar como enviado</button>}
                {l.status === 'Enviado' && <button className="btn ok" disabled={pend > 0} title={pend ? 'Informe o resultado de todas as peças' : ''}
                  onClick={async () => { await fecharLote(user, l); recarregar() }}>Registrar retorno do lote</button>}
              </div>
            </div>
            <table>
              <thead><tr><th>ID</th><th>Modelo</th><th>Pedido</th><th>Problema</th><th>Resultado Suntech</th></tr></thead>
              <tbody>{ps.map((p) => (
                <tr key={p.id}>
                  <td className="mono">{p.serial}</td><td>{p.modelo}</td><td className="mono">{numPedido(p.pedido_id)}</td><td>{p.problema}</td>
                  <td>{l.status === 'Enviado' ? (
                    <select value={p.suntech_resultado || ''} style={{ maxWidth: 220 }} onChange={async (e) => { await retornoPecaSuntech(user, p, e.target.value || null); recarregar() }}>
                      <option value="">Aguardando…</option><option>Consertada</option><option>Sem conserto/descarte</option>
                    </select>
                  ) : p.suntech_resultado ? <Badge s={p.suntech_resultado} /> : <span className="muted">—</span>}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )
      })}
    </>
  )
}
