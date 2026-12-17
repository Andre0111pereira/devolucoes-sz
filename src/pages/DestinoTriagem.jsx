// Destinação da triagem interna em caixas de 30 (por modelo + chip), com etiqueta na Zebra.
// 1) Separar verificadas: peça boa → caixa ESTOQUE (EST) · com anomalia → caixa REPARO (REP).
// 2) Reparo do laboratório: peça da caixa REP → salvou: caixa ESTOQUE · não salvou: caixa DESCARTE (DESC).
// Sem cliente, sem Suporte e sem foto: é peça nossa. O pedido TRI finaliza sozinho quando todas as peças têm caixa.
import React, { useMemo, useRef, useState } from 'react'
import { useApp } from '../contexto.jsx'
import { Modal } from '../componentes.jsx'
import { TAM_CAIXA, TIPOS_CAIXA, fecharCaixaAgora, registrarReparo, reimprimirEtiquetaCaixa, separarTriagemEmCaixas } from '../lib/api.js'
import { fmtDataHora, parseIds } from '../lib/regras.js'
import { avisar, confirmar } from '../lib/dialogos.js'

const VIA = 'Triagem em lotes'
const COR = { ok: ['var(--ok)', 'var(--ok-bg)'], warn: ['var(--warn)', 'var(--warn-bg)'], perigo: ['var(--bad)', 'var(--bad-bg)'] }
const tom = (c, f, ini, dur) => { const o = c.createOscillator(); o.frequency.value = f; o.connect(c.destination); o.start(c.currentTime + ini); o.stop(c.currentTime + ini + dur) }
const bipe = (tipo) => {
  try {
    const c = new AudioContext()
    if (tipo === 'cheia') { tom(c, 1320, 0, 0.12); tom(c, 1320, 0.18, 0.12); tom(c, 1320, 0.36, 0.2) } else if (tipo === 'ok') tom(c, 880, 0, 0.08); else tom(c, 220, 0, 0.3)
  } catch { /* sem som */ }
}
const MODOS = {
  separar: { titulo: '📦 Separar verificadas', dica: 'Bipe as peças que o técnico já verificou: boa vai para a caixa ESTOQUE, com anomalia vai para a caixa REPARO.' },
  salvou: { titulo: '✅ Reparo: salvou', dica: 'Bipe as peças da caixa REPARO que o laboratório conseguiu salvar: vão para a caixa ESTOQUE.' },
  naoSalvou: { titulo: '✕ Reparo: não salvou', dica: 'Bipe as peças da caixa REPARO que não deu para salvar: vão para a caixa DESCARTE.' },
}

export default function DestinoTriagem() {
  const { user, dados, recarregar } = useApp()
  const [modo, setModo] = useState('separar')
  const modoRef = useRef(modo)
  const [leitura, setLeitura] = useState('')
  const [ultimo, setUltimo] = useState(null)
  const [verCaixa, setVerCaixa] = useState(null)
  const campo = useRef(null)
  const caixas = dados.caixas || []

  const pecasDaCaixa = (cx) => dados.pecas.filter((p) => p.caixa_id === cx.id || (cx.tipo === 'REP' && p.caixa_reparo_id === cx.id))
  const abertas = caixas.filter((c) => c.status === 'Aberta').sort((a, b) => a.tipo.localeCompare(b.tipo) || String(a.modelo).localeCompare(String(b.modelo)))
  const fechadas = caixas.filter((c) => c.status === 'Fechada').sort((a, b) => String(b.fechado_em).localeCompare(String(a.fechado_em)))
  // Pedidos TRI esperando destinação, com quantas peças ainda faltam pôr em caixa
  const pendentes = useMemo(() => dados.pedidos.filter((p) => p.origem === VIA && p.status === 'Aguardando destinação').map((p) => {
    const ps = dados.pecas.filter((x) => x.pedido_id === p.id && (x.status === 'Boa' || x.status === 'Ruim'))
    return { p, total: ps.length, faltam: ps.filter((x) => !x.caixa_id).length, boas: ps.filter((x) => x.status === 'Boa' && !x.caixa_id).length }
  }), [dados])
  const naAnalise = dados.pedidos.filter((p) => p.origem === VIA && ['Recebido parcial', 'Recebido', 'Em análise'].includes(p.status))
  // Caixas REP com peças ainda esperando o laboratório
  const reparoPendente = caixas.filter((c) => c.tipo === 'REP').map((c) => ({ c, falta: dados.pecas.filter((p) => p.caixa_id === c.id).length }))
    .filter((x) => x.falta > 0)

  const trocarModo = (m) => { modoRef.current = m; setModo(m); setUltimo(null); campo.current?.focus() }

  // O campo nunca trava: cada leitura entra numa fila e é gravada em ordem.
  const fila = useRef([])
  const gravando = useRef(false)
  const [naFila, setNaFila] = useState(0)
  const processar = async () => {
    if (gravando.current) return
    gravando.current = true
    while (fila.current.length) {
      const lote = fila.current.splice(0, fila.current.length)
      setNaFila(0)
      // agrupa por modo, na ordem em que foram bipadas
      for (const m of [...new Set(lote.map((x) => x.m))]) {
        const ids = lote.filter((x) => x.m === m).flatMap((x) => x.ids)
        try {
          const r = m === 'separar' ? await separarTriagemEmCaixas(user, ids) : await registrarReparo(user, ids, m === 'salvou')
          setUltimo({ ...r, d: r.destinos[r.destinos.length - 1], m })
          bipe(r.fechadas.length ? 'cheia' : r.destinos.length && !r.erros.length ? 'ok' : 'erro')
        } catch (er) { bipe('erro'); setUltimo({ destinos: [], erros: [], fechadas: [], erro: er.message, m }) }
      }
      recarregar()
    }
    gravando.current = false
    campo.current?.focus()
  }
  const bipar = (e) => {
    e.preventDefault()
    const { ids } = parseIds(leitura)
    setLeitura('')
    campo.current?.focus()
    if (!ids.length) return
    fila.current.push({ ids, m: modoRef.current })
    setNaFila(fila.current.reduce((n, x) => n + x.ids.length, 0))
    processar()
  }

  const fecharAgora = async (cx) => {
    if (!(await confirmar(`Fechar a caixa ${cx.numero} com ${cx.qtd} peça(s)? A etiqueta sai na Zebra.`))) return
    try { await fecharCaixaAgora(user, cx); recarregar() } catch (er) { avisar(er.message) }
    campo.current?.focus()
  }
  const reimprimir = async (cx) => {
    try { await reimprimirEtiquetaCaixa(user, cx); recarregar(); avisar(`Etiquetas da caixa ${cx.numero} enviadas de novo para a Zebra.`) }
    catch (er) { avisar('Não foi possível pedir a reimpressão: ' + er.message) }
    campo.current?.focus()
  }

  const Resultado = () => {
    if (!ultimo) return null
    const { d } = ultimo
    if (!d) return (
      <div className="separacao-resultado" style={{ borderColor: 'var(--bad)', background: 'var(--bad-bg)' }}>
        <div className="separacao-destino" style={{ color: 'var(--bad)', fontSize: 30 }}>{ultimo.erro ? 'ERRO AO GRAVAR' : '✕ NÃO ENTROU'}</div>
        <div style={{ fontSize: 15, marginTop: 4 }}>
          {ultimo.erro && <>{ultimo.erro}. </>}
          {ultimo.erros.map((x) => <div key={x.serial}><b className="mono">{x.serial}</b>: {x.motivo}</div>)}
        </div>
      </div>
    )
    const t = TIPOS_CAIXA[d.tipo]
    const [cor, fundo] = COR[t.cor]
    return (
      <div className="separacao-resultado" style={{ borderColor: cor, background: fundo }}>
        <div className="separacao-destino" style={{ color: cor }}>{d.fechou ? `CAIXA ${t.nome.toUpperCase()} CHEIA!` : `→ CAIXA ${t.nome.toUpperCase()}`}</div>
        <div style={{ fontSize: 18, marginTop: 2 }}>
          <b>{d.modelo || 'modelo n/i'}</b>{d.chip ? ` · ${d.chip}` : ''} · {d.qtd}/{TAM_CAIXA} · caixa <span className="mono">{d.caixa}</span> · ID <b className="mono">{d.serial}</b>
          {d.deCaixa && <span className="muted"> · saiu da {d.deCaixa}</span>}
        </div>
        {d.fechou && <div style={{ marginTop: 6 }}>🏷 As etiquetas (caixa + IDs) estão saindo na Zebra: feche a caixa e cole. A próxima já vai para uma caixa nova.</div>}
        {ultimo.destinos.length > 1 && <div className="muted" style={{ fontSize: 13, marginTop: 6 }}>{ultimo.destinos.length} peças nesta leitura.</div>}
        {ultimo.finalizados?.length > 0 && <div style={{ marginTop: 6 }}>✅ Destinação concluída e pedido finalizado: <b className="mono">{ultimo.finalizados.join(', ')}</b></div>}
        {ultimo.erros.length > 0 && <div style={{ fontSize: 13.5, marginTop: 6, color: 'var(--bad)' }}>
          {ultimo.erros.map((x) => <div key={x.serial}>Não entrou: <b className="mono">{x.serial}</b> — {x.motivo}</div>)}
        </div>}
      </div>
    )
  }

  const CartaoCaixa = ({ cx }) => {
    const t = TIPOS_CAIXA[cx.tipo]
    const [cor] = COR[t.cor]
    const marcada = ultimo?.d?.caixaId === cx.id
    return (
      <div style={{ border: '2px solid ' + (marcada ? 'var(--navy)' : 'var(--line)'), borderLeft: `8px solid ${cor}`, borderRadius: 12, padding: 12 }}>
        <div style={{ fontWeight: 800, fontSize: 18, color: cor }}>{t.nome.toUpperCase()}</div>
        <div className="mono" style={{ fontSize: 13 }}>{cx.numero}</div>
        <div style={{ fontSize: 16, marginTop: 4 }}><b>{cx.modelo || 'modelo n/i'}</b>{cx.chip ? ` · ${cx.chip}` : ''}</div>
        <div style={{ fontSize: 26, fontWeight: 800 }}>{cx.qtd}<small className="muted" style={{ fontSize: 14 }}>/{TAM_CAIXA}</small></div>
        {cx.tipo === 'REP' && <div className="muted" style={{ fontSize: 12.5 }}>{dados.pecas.filter((p) => p.caixa_id === cx.id).length} esperando o laboratório</div>}
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
          <button className="btn peq" onClick={() => setVerCaixa(cx)}>Ver IDs</button>
          <button className="btn peq" disabled={!cx.qtd} onClick={() => fecharAgora(cx)} title="Para a sobra: fecha com menos de 30">Fechar agora</button>
        </div>
      </div>
    )
  }

  return (
    <div>
      <div className="card">
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
          {Object.entries(MODOS).map(([k, m]) => (
            <button key={k} type="button" className={'btn' + (modo === k ? ' primario' : '')} onClick={() => trocarModo(k)}>{m.titulo}</button>
          ))}
        </div>
        <div className="alerta info" style={{ display: 'block', marginTop: 0 }}>{MODOS[modo].dica} A cada {TAM_CAIXA} a caixa fecha e as etiquetas saem na Zebra.</div>
        <form onSubmit={bipar}>
          <input ref={campo} className="bip-input" autoFocus value={leitura} onChange={(e) => setLeitura(e.target.value)}
            placeholder={modo === 'separar' ? 'Bipe a peça verificada…' : 'Bipe a peça da caixa REPARO…'} style={{ width: '100%' }} />
        </form>
        {naFila > 0 && <div className="muted" style={{ fontSize: 12.5, marginTop: 4 }}>⏳ gravando {naFila}…</div>}
        <Resultado />
      </div>

      <div className="card">
        <h2 style={{ marginBottom: 10 }}>Caixas abertas <small>· {abertas.length}</small></h2>
        {!abertas.length ? <div className="vazio">Nenhuma caixa aberta. A primeira peça bipada abre a caixa.</div> : (
          <div className="grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: 10 }}>
            {abertas.map((cx) => <CartaoCaixa key={cx.id} cx={cx} />)}
          </div>
        )}
      </div>

      <div className="grid2" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 14 }}>
        <div className="card">
          <h2 style={{ marginBottom: 10 }}>Triagens esperando separação</h2>
          {!pendentes.length ? <div className="vazio">Nenhuma triagem verificada esperando caixa.</div> : (
            <table><thead><tr><th>Pedido</th><th className="num">Faltam</th><th className="num">Boas</th><th className="num">Anomalia</th></tr></thead>
              <tbody>{pendentes.map(({ p, total, faltam, boas }) => (
                <tr key={p.id}><td className="mono">{p.numero}</td><td className="num"><b>{faltam}</b>/{total}</td><td className="num">{boas}</td><td className="num">{faltam - boas}</td></tr>
              ))}</tbody></table>
          )}
          {naAnalise.length > 0 && <div className="muted" style={{ fontSize: 13, marginTop: 8 }}>
            Ainda na verificação do técnico (Análise e baixa): {naAnalise.map((p) => p.numero).join(', ')}.</div>}
        </div>
        <div className="card">
          <h2 style={{ marginBottom: 10 }}>Esperando o laboratório <small>· caixas de reparo</small></h2>
          {!reparoPendente.length ? <div className="vazio">Nenhuma peça esperando reparo.</div> : (
            <table><thead><tr><th>Caixa</th><th>Modelo</th><th className="num">Faltam</th><th>Situação</th></tr></thead>
              <tbody>{reparoPendente.map(({ c, falta }) => (
                <tr key={c.id} className="clicavel" onClick={() => setVerCaixa(c)}><td className="mono">{c.numero}</td><td>{c.modelo || '—'}{c.chip ? ` · ${c.chip}` : ''}</td>
                  <td className="num"><b>{falta}</b>/{c.qtd}</td><td>{c.status === 'Aberta' ? 'aberta' : 'fechada'}</td></tr>
              ))}</tbody></table>
          )}
        </div>
      </div>

      <div className="card">
        <h2 style={{ marginBottom: 10 }}>Caixas fechadas</h2>
        {!fechadas.length ? <div className="vazio">Nenhuma caixa fechada ainda.</div> : (
          <div className="tabela-rolagem" style={{ maxHeight: 360 }}>
            <table><thead><tr><th>Caixa</th><th>Tipo</th><th>Modelo</th><th className="num">Peças</th><th>Fechada em</th><th></th></tr></thead>
              <tbody>{fechadas.map((cx) => (
                <tr key={cx.id}><td className="mono">{cx.numero}</td><td>{TIPOS_CAIXA[cx.tipo].nome}</td><td>{cx.modelo || '—'}{cx.chip ? ` · ${cx.chip}` : ''}</td>
                  <td className="num">{cx.qtd}</td><td>{fmtDataHora(cx.fechado_em)}</td>
                  <td style={{ whiteSpace: 'nowrap' }}><button className="btn peq" onClick={() => setVerCaixa(cx)}>Ver IDs</button>{' '}
                    <button className="btn peq" onClick={() => reimprimir(cx)}>🖨 Reimprimir</button></td></tr>
              ))}</tbody></table>
          </div>
        )}
      </div>

      {verCaixa && (
        <Modal titulo={`${verCaixa.numero} · ${TIPOS_CAIXA[verCaixa.tipo].nome} · ${verCaixa.modelo || '—'}${verCaixa.chip ? ' · ' + verCaixa.chip : ''}`} onClose={() => setVerCaixa(null)} largura={560}>
          <div className="tabela-rolagem" style={{ maxHeight: '60vh' }}>
            <table><thead><tr><th>#</th><th>ID</th><th>Pedido</th><th>Situação</th></tr></thead>
              <tbody>{pecasDaCaixa(verCaixa).map((p, i) => {
                const ped = dados.pedidos.find((x) => x.id === p.pedido_id)
                const saiu = p.caixa_id !== verCaixa.id
                const para = saiu && caixas.find((c) => c.id === p.caixa_id)
                return <tr key={p.id}><td>{i + 1}</td><td className="mono">{p.serial}</td><td className="mono">{ped?.numero || '—'}</td>
                  <td>{saiu ? `${p.reparo_resultado} → ${para?.numero || '?'}` : p.reparo_resultado ? `${p.reparo_resultado} (reparo)` : p.status === 'Ruim' ? 'Com anomalia' : 'Sem anomalia'}</td></tr>
              })}</tbody></table>
          </div>
        </Modal>
      )}
    </div>
  )
}
