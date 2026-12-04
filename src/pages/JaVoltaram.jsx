import React, { useEffect, useMemo, useState } from 'react'
import { useApp } from '../contexto.jsx'
import { desfazerBaixaPendencia, listarPendencias } from '../lib/api.js'
import { baixarCsv, fmtData, fmtDataHora } from '../lib/regras.js'
import { confirmar } from '../lib/dialogos.js'

// IDs de assistência (pedidos AS) que já voltaram do cliente:
//  - Na conta Santos e Zanon: estão em conta interna (laboratório, devoluções, almoxarifado, Suntech, descarte, estoque…)
//  - Reutilizado em outro cliente: voltaram, foram recondicionados e reenviados a outro cliente
//  - Bipado no sistema: chegaram e foram bipados aqui (baixa automática da pendência)
const BIPADO = 'Bipado no sistema'
const categoria = (p) => p.retorno || (p.devolvido_em ? BIPADO : null)
const COR = { 'Na conta Santos e Zanon': 'b-info', 'Reutilizado em outro cliente': 'b-ok', [BIPADO]: 'b-ok' }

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
    const b = busca.trim().toLowerCase()
    return (lista || [])
      .filter((p) => !cat || categoria(p) === cat)
      .filter((p) => !conta || p.conta_atual === conta)
      .filter((p) => !cliente || p.cliente === cliente)
      .filter((p) => !b || `${p.serial} ${p.pedido_as} ${p.cliente} ${p.conta_atual} ${p.comercial}`.toLowerCase().includes(b))
      .sort((a, b2) => String(categoria(a)).localeCompare(String(categoria(b2))) || String(a.conta_atual).localeCompare(String(b2.conta_atual)))
  }, [lista, busca, cat, conta, cliente])

  if (lista === null) return <div className="vazio">Carregando…</div>

  const n = (c) => lista.filter((p) => categoria(p) === c).length
  const naSZ = lista.filter((p) => categoria(p) === 'Na conta Santos e Zanon')
  const reut = lista.filter((p) => categoria(p) === 'Reutilizado em outro cliente')
  const ondeSZ = contar(naSZ, (p) => p.conta_atual)
  const paraQuem = contar(reut, (p) => p.conta_atual)
  const deQuem = contar(lista, (p) => p.cliente)
  const hoje = new Date().toISOString().slice(0, 10)
  const filtrar = (c) => { setCat(c); setConta('') }

  const linhaCsv = (p) => ({
    ID: p.serial, 'Pedido AS': p.pedido_as || '', 'Cliente do pedido': p.cliente || '', 'Data do pedido': fmtData(p.data_pedido),
    'Como voltou': categoria(p), 'Onde está (conta no Sitallcom)': p.conta_atual || '', 'Situação no Sitallcom': p.situacao || '',
    Comercial: p.comercial || '', 'Bipado em': p.devolvido_em ? fmtDataHora(p.devolvido_em) : '', 'Bipado no': p.devolvido_ref || '',
  })

  return (
    <>
      {erro && <div className="alerta bad" style={{ marginBottom: 16 }}>Não foi possível ler a lista: {erro}</div>}

      <div className="grid g4" style={{ marginBottom: 16 }}>
        <div className="kpi destaque clicavel" onClick={() => filtrar('')}><div className="rot">Já voltaram (total)</div><div className="val">{lista.length}</div><div className="det">IDs de pedidos AS que já retornaram</div></div>
        <div className="kpi clicavel" onClick={() => filtrar('Na conta Santos e Zanon')}><div className="rot">Na conta Santos e Zanon</div><div className="val">{naSZ.length}</div><div className="det">laboratório, devoluções, almoxarifado, Suntech, descarte, estoque</div></div>
        <div className="kpi clicavel" onClick={() => filtrar('Reutilizado em outro cliente')}><div className="rot">Reutilizados em outro cliente</div><div className="val">{reut.length}</div><div className="det">voltaram, foram recondicionados e reenviados</div></div>
        <div className="kpi clicavel" onClick={() => filtrar(BIPADO)}><div className="rot">Bipados no sistema</div><div className="val">{n(BIPADO)}</div><div className="det">pendências baixadas ao bipar</div></div>
      </div>

      <div className="grid g2" style={{ marginBottom: 16 }}>
        <div className="card"><h2 style={{ marginBottom: 12 }}>Onde estão na Santos e Zanon</h2><Barras itens={ondeSZ} ativo={conta} onClick={(c) => { setCat(c ? 'Na conta Santos e Zanon' : ''); setConta(c) }} /></div>
        <div className="card"><h2 style={{ marginBottom: 12 }}>Reutilizados: para qual cliente foram</h2><Barras itens={paraQuem} ativo={conta} onClick={(c) => { setCat(c ? 'Reutilizado em outro cliente' : ''); setConta(c) }} /></div>
      </div>

      <div className="card">
        <div className="linha-titulo">
          <h2 style={{ margin: 0 }}>Assistências que já voltaram <small>· {deQuem.length} cliente(s) de origem</small></h2>
          <div className="dir">
            <button className="btn primario" disabled={!filtrada.length} onClick={() => baixarCsv(`assistencias_ja_voltaram_${hoje}.csv`, filtrada.map(linhaCsv))}>⬇ Baixar lista ({filtrada.length})</button>
            <button className="btn" disabled={!lista.length} onClick={() => baixarCsv(`ja_voltaram_resumo_${hoje}.csv`, [
              ...[['Na conta Santos e Zanon', naSZ.length], ['Reutilizado em outro cliente', reut.length], [BIPADO, n(BIPADO)]].map(([c, v]) => ({ Grupo: 'Como voltou', Item: c, IDs: v })),
              ...ondeSZ.map(([c, v]) => ({ Grupo: 'Onde está na Santos e Zanon', Item: c, IDs: v })),
              ...paraQuem.map(([c, v]) => ({ Grupo: 'Reutilizado em', Item: c, IDs: v })),
              ...deQuem.map(([c, v]) => ({ Grupo: 'Cliente de origem (pedido AS)', Item: c, IDs: v })),
            ])}>⬇ Resumo dos quadros</button>
          </div>
        </div>
        <div className="form-linha">
          <label className="campo">Buscar<input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="ID, pedido, cliente, conta ou comercial" /></label>
          <label className="campo">Como voltou
            <select value={cat} onChange={(e) => { setCat(e.target.value); setConta('') }}><option value="">Todos</option><option>Na conta Santos e Zanon</option><option>Reutilizado em outro cliente</option><option>{BIPADO}</option></select>
          </label>
          <label className="campo">Cliente do pedido
            <select value={cliente} onChange={(e) => setCliente(e.target.value)}><option value="">Todos</option>{clientes.map((c) => <option key={c}>{c}</option>)}</select>
          </label>
          {conta && <div className="campo"><span>Conta</span><button className="btn peq" onClick={() => setConta('')}>{conta} ✕</button></div>}
        </div>
        <div style={{ overflowX: 'auto', marginTop: 12 }}>
          {!filtrada.length ? <div className="vazio">{lista.length ? 'Nenhum ID com esses filtros.' : 'Nenhum ID importado ainda.'}</div> : (
            <table>
              <thead><tr><th>ID</th><th>Pedido AS</th><th>Cliente do pedido</th><th>Data do pedido</th><th>Como voltou</th><th>Onde está</th><th>Comercial</th>{gestao && <th />}</tr></thead>
              <tbody>{filtrada.slice(0, 1000).map((p) => (
                <tr key={p.id}>
                  <td className="mono">{p.serial}</td>
                  <td className="mono">{p.pedido_as || '—'}</td>
                  <td>{p.cliente || '—'}</td>
                  <td>{fmtData(p.data_pedido)}</td>
                  <td><span className={'badge ' + (COR[categoria(p)] || 'b-neutro')}>{categoria(p)}</span>{p.devolvido_em && <div className="muted" style={{ fontSize: 12 }}>{fmtDataHora(p.devolvido_em)}{p.devolvido_ref && ` · ${p.devolvido_ref}`}</div>}</td>
                  <td title={p.situacao || ''}>{p.conta_atual || (p.devolvido_ref ? 'Bipado no laboratório' : '—')}</td>
                  <td>{p.comercial || '—'}</td>
                  {gestao && <td><button className="btn peq" title="Volta este ID para a aba Pendências de assistência" onClick={async () => {
                    if (await confirmar(`Voltar ${p.serial} para "Faltando voltar"? Ele sai desta aba e volta para Pendências de assistência.`)) { await desfazerBaixaPendencia(user, p); carregar() }
                  }}>Voltar p/ pendência</button></td>}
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
