import React, { useEffect, useState } from 'react'
import { useApp } from '../contexto.jsx'
import { Badge, DiasParado, Fotos, abrirLaudo } from '../componentes.jsx'
import { concluirDestinacao, voltarParaTratativa } from '../lib/api.js'
import { nomeTratativa, DESTINOS_FINAIS, destinoSugerido, fmtData, fmtDataHora } from '../lib/regras.js'
import { avisar, confirmar, guardar } from '../lib/dialogos.js'

// Última etapa: depois que o Suporte fechou a tratativa com o cliente, o laboratório
// dá o destino físico de cada peça (estoque, devolver ao cliente, descarte ou Suntech) e finaliza o pedido.
export default function Destinacao() {
  const { user, dados, recarregar } = useApp()
  const lim = dados.cfg.dias_alerta_parado
  // Triagem interna (TRI) não passa por aqui: vai para "Destinação da triagem" (caixas EST/REP/DESC).
  const fila = dados.pedidos.filter((p) => p.status === 'Aguardando destinação' && p.origem !== 'Triagem em lotes')
    .sort((a, b) => String(a.tratativa_em).localeCompare(String(b.tratativa_em)))
  const [selId, setSelId] = useState(() => guardar.get('sz_destino_pedido'))
  const sel = fila.find((p) => p.id === selId) || fila[0]
  const pecas = sel ? dados.pecas.filter((x) => x.pedido_id === sel.id && (x.status === 'Boa' || x.status === 'Ruim')).sort((a, b) => a.serial.localeCompare(b.serial)) : []
  const [dest, setDest] = useState({})
  const [salvando, setSalvando] = useState(false)
  useEffect(() => { setDest(Object.fromEntries(pecas.map((x) => [x.id, x.destino_final || destinoSugerido(x)]))) }, [sel?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const faltam = pecas.filter((x) => !dest[x.id]).length
  const finalizados = dados.pedidos.filter((p) => p.status === 'Finalizado')
    .sort((a, b) => String(b.finalizado_em).localeCompare(String(a.finalizado_em))).slice(0, 8)

  const escolher = (id) => { setSelId(id); guardar.set('sz_destino_pedido', id) }
  const todas = (v) => setDest(Object.fromEntries(pecas.map((x) => [x.id, v])))

  return (
    <div className="grid" style={{ gridTemplateColumns: 'minmax(240px, 1fr) minmax(0, 3fr)', alignItems: 'start' }}>
      <div className="card" style={{ padding: 12 }}>
        <h2 style={{ padding: '4px 6px 8px' }}>Aguardando destinação</h2>
        {!fila.length && <div className="vazio">Nenhum pedido aguardando destinação. Os pedidos chegam aqui depois que o Suporte fecha a tratativa com o cliente.</div>}
        {fila.map((p) => (
          <div key={p.id} onClick={() => escolher(p.id)} style={{ padding: '10px 10px', borderRadius: 10, cursor: 'pointer', marginBottom: 4,
            background: sel?.id === p.id ? 'var(--info-bg)' : undefined, border: '1px solid ' + (sel?.id === p.id ? '#b9cff0' : 'transparent') }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}><b className="mono">{p.numero}</b><DiasParado pedido={p} limite={lim} /></div>
            <div style={{ fontSize: 13.5 }}>{p.cliente}</div>
            <div className="muted" style={{ fontSize: 12.5 }}>tratativa em {fmtData(p.tratativa_em)}</div>
          </div>
        ))}
        {finalizados.length > 0 && <>
          <h2 style={{ padding: '14px 6px 6px', fontSize: 15 }}>Finalizados recentemente</h2>
          {finalizados.map((p) => (
            <div key={p.id} style={{ padding: '8px 10px', borderRadius: 10, marginBottom: 4, border: '1px solid var(--line)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><b className="mono">{p.numero}</b>
                {p.laudo_path && <button className="btn peq laranja" onClick={() => abrirLaudo(p.laudo_path, p.numero, p.id)}>📄 Laudo</button>}</div>
              <div style={{ fontSize: 13 }}>{p.cliente}</div>
              <div className="muted" style={{ fontSize: 12 }}>finalizado em {fmtData(p.finalizado_em)}</div>
            </div>
          ))}
        </>}
      </div>

      {sel && (
        <div className="card">
          <div className="linha-titulo">
            <h2><span className="mono">{sel.numero}</span> <small>· {sel.cliente} · análise em {fmtData(sel.concluido_em)}</small></h2>
            <div className="dir" style={{ display: 'flex', gap: 8 }}>
              {sel.laudo_path && <button className="btn laranja" onClick={() => abrirLaudo(sel.laudo_path, sel.numero, sel.id)}>📄 Laudo</button>}
              <button className="btn" onClick={async () => {
                if (await confirmar('Devolver este pedido ao Suporte para rever a tratativa com o cliente?')) { await voltarParaTratativa(user, sel.id); recarregar() }
              }}>Devolver ao Suporte</button>
            </div>
          </div>
          <div className="alerta warn" style={{ marginBottom: 12 }}>
            <div><b>Tratativa do Suporte</b> em {fmtDataHora(sel.tratativa_em)}{sel.tratativa_obs ? <>: {sel.tratativa_obs}</> : '.'} Veja abaixo a decisão para cada equipamento e defina o destino físico.</div>
          </div>
          <div className="linha-titulo" style={{ marginBottom: 8 }}>
            <h2 style={{ fontSize: 16 }}>Destino de cada equipamento <small>· {pecas.length}</small></h2>
            <div className="dir" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <span className="muted" style={{ fontSize: 13 }}>Aplicar a todas:</span>
              <select value="" onChange={(e) => e.target.value && todas(e.target.value)} style={{ width: 230 }}>
                <option value="">Escolha…</option>
                {DESTINOS_FINAIS.map((d) => <option key={d.nome}>{d.nome}</option>)}
              </select>
            </div>
          </div>
          <div className="tabela-rolagem">
            <table>
              <thead><tr><th>ID</th><th>Modelo</th><th>Resultado</th><th>Fotos</th><th>Decisão do Suporte</th><th style={{ width: 240 }}>Destino final</th></tr></thead>
              <tbody>{pecas.map((x) => (
                <tr key={x.id}>
                  <td className="mono">{x.serial}</td><td>{x.modelo}</td>
                  <td><Badge s={x.status}>{x.status === 'Boa' ? 'Sem anomalia' : 'Com defeito'}</Badge>{x.problema && <div style={{ fontSize: 12.5 }}>{x.problema}</div>}</td>
                  <td><Fotos peca={x} /></td>
                  <td>{nomeTratativa(x.tratativa) || <span className="muted">—</span>}</td>
                  <td><select value={dest[x.id] || ''} onChange={(e) => setDest((d) => ({ ...d, [x.id]: e.target.value }))}>
                    <option value="">Escolha…</option>
                    {DESTINOS_FINAIS.map((d) => <option key={d.nome}>{d.nome}</option>)}
                  </select></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          {Object.values(dest).includes('Suntech – manutenção') && <div className="alerta info" style={{ marginTop: 10 }}>As peças com destino Suntech ficam disponíveis na aba Suntech para entrar em um lote de envio.</div>}
          <div style={{ marginTop: 14, display: 'flex', gap: 10, alignItems: 'center' }}>
            <button className="btn ok" disabled={salvando || faltam > 0} onClick={async () => {
              setSalvando(true)
              try { await concluirDestinacao(user, sel.id, { destinos: dest }); guardar.del('sz_destino_pedido'); recarregar() }
              catch (e) { avisar('Não foi possível finalizar: ' + e.message) }
              setSalvando(false)
            }}>{salvando ? 'Finalizando…' : '✓ Dar destino e finalizar o pedido'}</button>
            {faltam > 0 && <span className="muted">Falta definir o destino de {faltam} equipamento(s).</span>}
          </div>
        </div>
      )}
    </div>
  )
}
