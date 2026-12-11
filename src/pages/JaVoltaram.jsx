import React, { useEffect, useMemo, useState } from 'react'
import { useApp } from '../contexto.jsx'
import { desfazerBaixaPendencia, listarPendencias } from '../lib/api.js'
import { baixarCsv, fmtData, fmtDataHora, semRetorno, normalizarId } from '../lib/regras.js'
import { confirmar } from '../lib/dialogos.js'

// IDs de assistência (pedidos AS) que já voltaram do cliente:
//  - Em posse da Santos & Zanon: estão em conta interna (laboratório, devoluções, almoxarifado, Suntech, descarte, estoque…)
//  - Realocado para outro cliente: recondicionados e reenviados a outro cliente
//  - Recebido via bipagem: chegaram e foram bipados aqui (baixa automática da pendência)
const BIPADO = 'Recebido via bipagem'
const SZ = 'Em posse da Santos & Zanon'
const REALOC = 'Realocado para outro cliente'
// Encerradas sem retorno (cancelamento / pago) não voltaram: ficam em Pendências de retorno.
const categoria = (p) => (semRetorno(p) && !p.devolvido_em ? null : p.retorno || (p.devolvido_em ? BIPADO : null))
const COR = { [SZ]: 'b-info', [REALOC]: 'b-ok', [BIPADO]: 'b-ok' }

function Barras({ itens, onClick, ativo }) {
  if (!itens.length) return <div className="vazio">Nenhum.</div>
  const max = Math.max(...itens.map((i) => i[1]))
  return (
    <div className="barras">
      {itens.slice(0, 12).map(([nome, v]) => (
        <div key={nome} className="barra" style={{ cursor: 'pointer', fontWeight: ativo === nome ? 700 : undefined }} onClick={() => onClick(ativo === nome ? '' : nome)} title="Filtrar a lista">
          <span className="nome" title={nome}>{nome}</span>
          <div className="trilho"><div className="preench" style={{ width: `${(v / max) * 100}%` }} /></div>
          <span className="num" style={{ textAlign: 'right' }}>{v}</span>
        </div>
      ))}
    </div>
  )
}

const contar = (arr, f) => {
  const m = {}
  for (const x of arr) { const k = f(x); if (k) m[k] = (m[k] || 0) + 1 }
  return Object.entries(m).sort((a, b) => b[1] - a[1])
}

export default function JaVoltaram() {
  const { user } = useApp()
  const [lista, setLista] = useState(null)
  const [erro, setErro] = useState('')
  const [busca, setBusca] = useState('')
  const [cat, setCat] = useState('')
  const [conta, setConta] = useState('')
  const [cliente, setCliente] = useState('')
  const gestao = user.perfil === 'gestao'

  const carregar = async () => {
    const r = await listarPendencias()
    if (r?.erro) { setErro(r.erro); setLista([]) } else { setErro(''); setLista(r.filter(categoria)) }
  }
  useEffect(() => { carregar(); const t = setInterval(carregar, 30000); return () => clearInterval(t) }, [])

  const clientes = useMemo(() => [...new Set((lista || []).map((p) => p.cliente).filter(Boolean))].sort(), [lista])
  const filtrada = useMemo(() => {
    const b = normalizarId(busca).toLowerCase()
    return (lista || [])
      .filter((p) => !cat || categoria(p) === cat)
      .filter((p) => !conta || p.conta_atual === conta)
      .filter((p) => !cliente || p.cliente === cliente)
      .filter((p) => !b || `${p.serial} ${p.pedido_as} ${p.cliente} ${p.conta_atual} ${p.comercial}`.toLowerCase().includes(b))
      .sort((a, b2) => String(categoria(a)).localeCompare(String(categoria(b2))) || String(a.conta_atual).localeCompare(String(b2.conta_atual)))
  }, [lista, busca, cat, conta, cliente])

  if (lista === null) return <div className="vazio">Carregando…</div>

  const n = (c) => lista.filter((p) => categoria(p) === c).length
  const naSZ = lista.filter((p) => categoria(p) === SZ)
  const reut = lista.filter((p) => categoria(p) === REALOC)
  const ondeSZ = contar(naSZ, (p) => p.conta_atual)
  const paraQuem = contar(reut, (p) => p.conta_atual)
  const deQuem = contar(lista, (p) => p.cliente)
  const hoje = new Date().toISOString().slice(0, 10)
  const filtrar = (c) => { setCat(c); setConta('') }

  const linhaCsv = (p) => ({
    ID: p.serial, 'Pedido AS': p.pedido_as || '', 'Cliente do pedido': p.cliente || '', 'Data do pedido': fmtData(p.data_pedido),
    'Tipo de retorno': categoria(p), 'Localização atual (conta Sitallcom)': p.conta_atual || '', 'Situação no Sitallcom': p.situacao || '',
    Comercial: p.comercial || '', 'Recebido em': p.devolvido_em ? fmtDataHora(p.devolvido_em) : '', 'Recebimento': p.devolvido_ref || '',
  })

  return (
    <>
      {erro && <div className="alerta bad" style={{ marginBottom: 16 }}>Não foi possível ler a lista: {erro}</div>}

      <div className="grid g4" style={{ marginBottom: 16 }}>
        <div className="kpi destaque clicavel" onClick={() => filtrar('')}><div className="rot">Total de retornos</div><div className="val">{lista.length}</div><div className="det">equipamentos de assistência retornados</div></div>
        <div className="kpi clicavel" onClick={() => filtrar(SZ)}><div className="rot">{SZ}</div><div className="val">{naSZ.length}</div><div className="det">laboratório, devoluções, almoxarifado, Suntech, descarte, estoque</div></div>
        <div className="kpi clicavel" onClick={() => filtrar(REALOC)}><div className="rot">Realocados para outros clientes</div><div className="val">{reut.length}</div><div className="det">recondicionados e reenviados</div></div>
        <div className="kpi clicavel" onClick={() => filtrar(BIPADO)}><div className="rot">Recebidos via bipagem</div><div className="val">{n(BIPADO)}</div><div className="det">baixa automática no recebimento</div></div>
      </div>

      <div className="grid g2" style={{ marginBottom: 16 }}>
        <div className="card"><h2 style={{ marginBottom: 12 }}>Localização interna · Santos & Zanon</h2><Barras itens={ondeSZ} ativo={conta} onClick={(c) => { setCat(c ? SZ : ''); setConta(c) }} /></div>
        <div className="card"><h2 style={{ marginBottom: 12 }}>Realocação por cliente de destino</h2><Barras itens={paraQuem} ativo={conta} onClick={(c) => { setCat(c ? REALOC : ''); setConta(c) }} /></div>
      </div>

      <div className="card">
        <div className="linha-titulo">
          <h2 style={{ margin: 0 }}>Retornos concluídos <small>· {deQuem.length} cliente(s) de origem</small></h2>
          <div className="dir">
            <button className="btn primario" disabled={!filtrada.length} onClick={() => baixarCsv(`retornos_concluidos_${hoje}.csv`, filtrada.map(linhaCsv))}>⬇ Exportar lista ({filtrada.length})</button>
            <button className="btn" disabled={!lista.length} onClick={() => baixarCsv(`retornos_concluidos_resumo_${hoje}.csv`, [
              ...[[SZ, naSZ.length], [REALOC, reut.length], [BIPADO, n(BIPADO)]].map(([c, v]) => ({ Grupo: 'Tipo de retorno', Item: c, IDs: v })),
              ...ondeSZ.map(([c, v]) => ({ Grupo: 'Localização interna', Item: c, IDs: v })),
              ...paraQuem.map(([c, v]) => ({ Grupo: 'Realocado para', Item: c, IDs: v })),
              ...deQuem.map(([c, v]) => ({ Grupo: 'Cliente de origem (pedido AS)', Item: c, IDs: v })),
            ])}>⬇ Exportar resumo</button>
          </div>
        </div>
        <div className="form-linha">
          <label className="campo">Buscar<input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="ID, pedido, cliente, conta ou comercial" /></label>
          <label className="campo">Tipo de retorno
            <select value={cat} onChange={(e) => { setCat(e.target.value); setConta('') }}><option value="">Todos</option><option>{SZ}</option><option>{REALOC}</option><option>{BIPADO}</option></select>
          </label>
          <label className="campo">Cliente do pedido
            <select value={cliente} onChange={(e) => setCliente(e.target.value)}><option value="">Todos</option>{clientes.map((c) => <option key={c}>{c}</option>)}</select>
          </label>
          {conta && <div className="campo"><span>Conta</span><button className="btn peq" onClick={() => setConta('')}>{conta} ✕</button></div>}
        </div>
        <div style={{ overflowX: 'auto', marginTop: 12 }}>
          {!filtrada.length ? <div className="vazio">{lista.length ? 'Nenhum ID com esses filtros.' : 'Nenhum retorno registrado ainda.'}</div> : (
            <table>
              <thead><tr><th>ID</th><th>Pedido AS</th><th>Cliente do pedido</th><th>Data do pedido</th><th>Tipo de retorno</th><th>Localização atual</th><th>Comercial</th>{gestao && <th />}</tr></thead>
              <tbody>{filtrada.slice(0, 1000).map((p) => (
                <tr key={p.id}>
                  <td className="mono">{p.serial}</td>
                  <td className="mono">{p.pedido_as || '—'}</td>
                  <td>{p.cliente || '—'}</td>
                  <td>{fmtData(p.data_pedido)}</td>
                  <td><span className={'badge ' + (COR[categoria(p)] || 'b-neutro')}>{categoria(p)}</span>{p.devolvido_em && <div className="muted" style={{ fontSize: 12 }}>{fmtDataHora(p.devolvido_em)}{p.devolvido_ref && ` · ${p.devolvido_ref}`}</div>}</td>
                  <td title={p.situacao || ''}>{p.conta_atual || (p.devolvido_ref ? 'Laboratório (recebimento)' : '—')}</td>
                  <td>{p.comercial || '—'}</td>
                  {gestao && <td><button className="btn peq" title="Retorna este ID para a aba Pendências de retorno" onClick={async () => {
                    if (await confirmar(`Reabrir a pendência de ${p.serial}? Ele sai de Retornos concluídos e volta para Pendências de retorno.`)) { await desfazerBaixaPendencia(user, p); carregar() }
                  }}>Reabrir pendência</button></td>}
                </tr>
              ))}</tbody>
            </table>
          )}
          {filtrada.length > 1000 && <div className="muted" style={{ marginTop: 8 }}>Mostrando 1.000 de {filtrada.length}. Use os filtros ou baixe a lista completa.</div>}
        </div>
      </div>
    </>
  )
}
