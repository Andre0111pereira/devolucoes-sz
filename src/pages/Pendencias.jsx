import React, { useEffect, useMemo, useState } from 'react'
import { useApp } from '../contexto.jsx'
import { Badge } from '../componentes.jsx'
import { desfazerBaixaPendencia, importarPendencias, listarPendencias } from '../lib/api.js'
import { baixarCsv, diasEntre, fmtData, fmtDataHora } from '../lib/regras.js'
import { confirmar } from '../lib/dialogos.js'

// Lê o CSV da lista de pendências (gerado do cruzamento planilha de Pedidos × Sitallcom).
// Colunas pelo cabeçalho: ID; Pedido AS; Cliente; Data do pedido; Situação; Conta atual; Comercial.
// Sem cabeçalho, usa essa ordem. Separador ; , ou tab.
const semAcento = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
function dataIso(v) {
  const t = String(v || '').trim()
  if (/^\d{4}-\d{2}-\d{2}/.test(t)) return t.slice(0, 10)
  const m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/)
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null
}
export function lerPendencias(texto) {
  const linhas = texto.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim())
  if (!linhas.length) return { ok: [], erros: [] }
  const sep = linhas[0].includes(';') ? ';' : linhas[0].includes('\t') ? '\t' : ','
  const partes = (l) => l.split(sep).map((x) => x.trim().replace(/^"|"$/g, ''))
  const cab = partes(linhas[0]).map(semAcento)
  const temCab = cab.some((c) => /^(id|serial)$/.test(c))
  const col = (re, padrao) => { const i = cab.findIndex((c) => re.test(c)); return temCab ? i : padrao }
  const C = { serial: col(/^(id|serial)$/, 0), pedido: col(/pedido/, 1), cliente: col(/cliente/, 2), data: col(/data/, 3),
    situacao: col(/situa/, 4), conta: col(/conta/, 5), comercial: col(/comercial/, 6), retorno: col(/retorno/, 7) }
  const ok = [], erros = [], vistos = new Map()
  for (const l of temCab ? linhas.slice(1) : linhas) {
    const p = partes(l)
    const serial = String(p[C.serial] || '').replace(/\D/g, '')
    if (serial.length < 7) { erros.push(l); continue }
    const v = (k) => (C[k] >= 0 ? p[C[k]] || null : null)
    const reg = { serial, pedido_as: v('pedido'), cliente: v('cliente'), data_pedido: dataIso(v('data')), situacao: v('situacao'), conta_atual: v('conta'), comercial: v('comercial'), retorno: v('retorno') }
    // o mesmo ID em mais de um pedido: junta os pedidos numa linha só
    if (vistos.has(serial)) { const a = vistos.get(serial); if (reg.pedido_as && !String(a.pedido_as).includes(reg.pedido_as)) a.pedido_as += ' / ' + reg.pedido_as; continue }
    vistos.set(serial, reg); ok.push(reg)
  }
  return { ok, erros }
}

const statusDe = (p) => (p.devolvido_em ? 'Devolvida' : 'Faltando voltar')

export default function Pendencias() {
  const { user } = useApp()
  const [lista, setLista] = useState(null)
  const [erro, setErro] = useState('')
  const [busca, setBusca] = useState('')
  const [filtroStatus, setFiltroStatus] = useState('Faltando voltar')
  const [cliente, setCliente] = useState('')
  const [txt, setTxt] = useState('')
  const [substituir, setSubstituir] = useState(true)
  const [resImp, setResImp] = useState(null)
  const gestao = user.perfil === 'gestao'

  const carregar = async () => {
    const r = await listarPendencias()
    // Os que já voltaram antes do sistema ficam na aba "Já voltaram".
    if (r?.erro) { setErro(r.erro); setLista([]) } else { setErro(''); setLista(r.filter((p) => !p.retorno)) }
  }
  useEffect(() => { carregar(); const t = setInterval(carregar, 30000); return () => clearInterval(t) }, [])

  const clientes = useMemo(() => [...new Set((lista || []).map((p) => p.cliente).filter(Boolean))].sort(), [lista])
  const filtrada = useMemo(() => {
    const b = busca.trim().toLowerCase()
    return (lista || [])
      .filter((p) => !filtroStatus || statusDe(p) === filtroStatus)
      .filter((p) => !cliente || p.cliente === cliente)
      .filter((p) => !b || `${p.serial} ${p.pedido_as} ${p.cliente} ${p.comercial}`.toLowerCase().includes(b))
      .sort((a, b2) => String(a.cliente).localeCompare(String(b2.cliente)) || String(a.data_pedido).localeCompare(String(b2.data_pedido)))
  }, [lista, busca, filtroStatus, cliente])

  if (lista === null) return <div className="vazio">Carregando…</div>

  const faltando = lista.filter((p) => !p.devolvido_em)
  const devolvidas = lista.filter((p) => p.devolvido_em)
  const mais90 = faltando.filter((p) => p.data_pedido && diasEntre(p.data_pedido) > 90).length
  const porCliente = Object.entries(faltando.reduce((m, p) => ((m[p.cliente || '—'] = (m[p.cliente || '—'] || 0) + 1), m), {})).sort((a, b) => b[1] - a[1])

  const linhaCsv = (p) => ({
    ID: p.serial, 'Pedido AS': p.pedido_as || '', Cliente: p.cliente || '', 'Data do pedido': fmtData(p.data_pedido),
    'Dias desde o pedido': p.data_pedido ? diasEntre(p.data_pedido) : '', 'Situação no Sitallcom': p.situacao || '', 'Conta atual': p.conta_atual || '',
    Comercial: p.comercial || '', Status: statusDe(p), 'Devolvida em': p.devolvido_em ? fmtDataHora(p.devolvido_em) : '',
    'Bipada em': p.devolvido_ref || '', 'Bipada por': p.devolvido_por_nome || '',
  })
  const hoje = new Date().toISOString().slice(0, 10)

  return (
    <>
      {erro && (
        <div className="alerta bad" style={{ marginBottom: 16 }}>
          A lista de pendências ainda não existe no banco. A Gestão precisa rodar o arquivo <span className="mono">supabase/pendencias_assistencia.sql</span> no SQL Editor do Supabase. ({erro})
        </div>
      )}

      <div className="grid g4" style={{ marginBottom: 16 }}>
        <div className="kpi destaque clicavel" onClick={() => setFiltroStatus('Faltando voltar')}><div className="rot">Faltando voltar</div><div className="val">{faltando.length}</div><div className="det">{mais90} com pedido há mais de 90 dias</div></div>
        <div className="kpi clicavel" onClick={() => setFiltroStatus('Devolvida')}><div className="rot">Já voltaram (bipadas aqui)</div><div className="val">{devolvidas.length}</div><div className="det">baixa automática ao bipar</div></div>
        <div className="kpi clicavel" onClick={() => setFiltroStatus('')}><div className="rot">Total da lista</div><div className="val">{lista.length}</div><div className="det">{new Set(lista.map((p) => p.pedido_as)).size} pedido(s) AS · {clientes.length} cliente(s)</div></div>
        <div className="kpi"><div className="rot">Cliente com mais pendências</div><div className="val" style={{ fontSize: 20 }}>{porCliente[0]?.[0] || '—'}</div><div className="det">{porCliente[0] ? `${porCliente[0][1]} ID(s) faltando` : ''}</div></div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="linha-titulo">
          <h2 style={{ margin: 0 }}>Pendências de devolução das assistências <small>· IDs trocados em pedido AS que ainda não voltaram do cliente</small></h2>
          <div className="dir">
            <button className="btn primario" disabled={!filtrada.length} onClick={() => baixarCsv(`pendencias_assistencia_${hoje}.csv`, filtrada.map(linhaCsv))}>⬇ Baixar lista ({filtrada.length})</button>
            <button className="btn" disabled={!faltando.length} onClick={() => baixarCsv(`pendencias_por_cliente_${hoje}.csv`, porCliente.map(([c, n]) => ({ Cliente: c, 'IDs faltando voltar': n })))}>⬇ Resumo por cliente</button>
          </div>
        </div>
        <div className="form-linha">
          <label className="campo">Buscar<input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="ID, pedido, cliente ou comercial" /></label>
          <label className="campo">Status
            <select value={filtroStatus} onChange={(e) => setFiltroStatus(e.target.value)}><option value="">Todas</option><option>Faltando voltar</option><option>Devolvida</option></select>
          </label>
          <label className="campo">Cliente
            <select value={cliente} onChange={(e) => setCliente(e.target.value)}><option value="">Todos</option>{clientes.map((c) => <option key={c}>{c}</option>)}</select>
          </label>
        </div>
        <div style={{ overflowX: 'auto', marginTop: 12 }}>
          {!filtrada.length ? <div className="vazio">{lista.length ? 'Nenhuma pendência com esses filtros.' : 'Nenhuma pendência importada ainda.'}</div> : (
            <table>
              <thead><tr><th>ID</th><th>Pedido AS</th><th>Cliente</th><th>Data do pedido</th><th>Dias</th><th>No Sitallcom</th><th>Comercial</th><th>Status</th>{gestao && <th />}</tr></thead>
              <tbody>{filtrada.slice(0, 1000).map((p) => (
                <tr key={p.id}>
                  <td className="mono">{p.serial}</td>
                  <td className="mono">{p.pedido_as || '—'}</td>
                  <td>{p.cliente || '—'}</td>
                  <td>{fmtData(p.data_pedido)}</td>
                  <td>{p.data_pedido ? diasEntre(p.data_pedido) : '—'}</td>
                  <td title={p.conta_atual || ''}>{p.situacao || '—'}</td>
                  <td>{p.comercial || '—'}</td>
                  <td>{p.devolvido_em
                    ? <><Badge s="Boa">Devolvida</Badge> <span className="muted" style={{ fontSize: 12 }}>{fmtDataHora(p.devolvido_em)}{p.devolvido_ref && ` · ${p.devolvido_ref}`}</span></>
                    : <Badge s="Ruim">Faltando voltar</Badge>}</td>
                  {gestao && <td>{p.devolvido_em && <button className="btn peq" title="Volta a pendência para Faltando voltar" onClick={async () => {
                    if (await confirmar(`Desfazer a baixa de ${p.serial}? Ela volta para "Faltando voltar".`)) { await desfazerBaixaPendencia(user, p); carregar() }
                  }}>Desfazer</button>}</td>}
                </tr>
              ))}</tbody>
            </table>
          )}
          {filtrada.length > 1000 && <div className="muted" style={{ marginTop: 8 }}>Mostrando 1.000 de {filtrada.length}. Use a busca ou baixe a lista completa.</div>}
        </div>
      </div>

      {gestao && (
        <div className="card">
          <h2>Importar lista de pendências <small>· Gestão</small></h2>
          <p className="muted">Abra o CSV gerado do cruzamento (planilha de Pedidos × Sitallcom) ou cole as linhas no formato <span className="mono">ID;Pedido AS;Cliente;Data do pedido;Situação;Conta atual;Comercial;Retorno</span>. A coluna Retorno é opcional: preenchida (ex.: Na conta Santos e Zanon), o ID vai para a aba Já voltaram. As baixas já feitas são mantidas.</p>
          <textarea className="mono" value={txt} onChange={(e) => setTxt(e.target.value)} placeholder={'ID;Pedido AS;Cliente;Data do pedido;Situação;Conta atual;Comercial\n2010036894;2291-06112025-AS1;CLIENTE X;06/11/2025;Ativo na conta do cliente;CLIENTE X;FULANO'} />
          <div className="chips" style={{ marginTop: 10, alignItems: 'center' }}>
            <label className="btn">Abrir arquivo CSV…<input type="file" accept=".csv,.txt" hidden onChange={async (e) => { const f = e.target.files[0]; if (f) setTxt(await f.text()); e.target.value = '' }} /></label>
            <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}><input type="checkbox" checked={substituir} onChange={(e) => setSubstituir(e.target.checked)} /> Substituir a lista (remove pendências em aberto que não estão no arquivo; não mexe nas que já voltaram)</label>
            <button className="btn primario" disabled={!txt.trim()} onClick={async () => {
              const r = lerPendencias(txt)
              if (!r.ok.length) return setResImp(r)
              if (!(await confirmar(`Importar ${r.ok.length} pendência(s)${substituir ? ' substituindo a lista atual' : ''}?`))) return
              try { await importarPendencias(user, r.ok, substituir); setResImp(r); setTxt(''); carregar() } catch (er) { setResImp({ ...r, falha: er.message }) }
            }}>Importar</button>
            {resImp && <span className={resImp.erros.length || resImp.falha ? 'badge b-warn' : 'badge b-ok'}>{resImp.falha ? 'Falhou' : `${resImp.ok.length} importada(s)`}{resImp.erros.length ? ` · ${resImp.erros.length} linha(s) ignorada(s)` : ''}</span>}
          </div>
          {resImp?.falha && <div className="alerta bad" style={{ marginTop: 10 }}>{resImp.falha}</div>}
          {resImp?.erros.length > 0 && <div className="alerta warn" style={{ marginTop: 10 }}>Linhas não reconhecidas: {resImp.erros.slice(0, 5).join(' | ')}{resImp.erros.length > 5 && '…'}</div>}
        </div>
      )}
    </>
  )
}
