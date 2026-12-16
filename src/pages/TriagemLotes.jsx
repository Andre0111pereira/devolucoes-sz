// Triagem em lotes de 30 (só a operação, sem cliente e sem o Suporte): peças internas — que voltaram
// de devolução já tratadas ou que foram acumulando por falha. Bipa; a cada 30 o lote fecha sozinho com
// número e etiqueta (entrada sistêmica); depois a operação inicia a tratativa (análise) e dá a destinação.
import React, { useEffect, useRef, useState } from 'react'
import { useApp } from '../contexto.jsx'
import { mostrarLaudo } from '../componentes.jsx'
import { BadgeLote } from './LotesSc.jsx'
import { TAM_LOTE_TRIAGEM, VIA_TRIAGEM, biparTriagem, concluirLoteSc, etiquetaLote, iniciarTratativaLote, removerPecaBipada } from '../lib/api.js'
import { fmtDataHora, parseIds, totaisPorModelo } from '../lib/regras.js'
import { avisar, confirmar } from '../lib/dialogos.js'

const CHAVE = 'sz_triagem_dados'
const ler = () => { try { return JSON.parse(localStorage.getItem(CHAVE)) || {} } catch { return {} } }
const bipe = (ok) => { try { const c = new AudioContext(), o = c.createOscillator(); o.frequency.value = ok ? 880 : 220; o.connect(c.destination); o.start(); o.stop(c.currentTime + (ok ? 0.08 : 0.3)) } catch { /* sem som */ } }

export default function TriagemLotes() {
  const { user, dados, recarregar } = useApp()
  const [info, setInfo] = useState(ler) // { observacao } — vale para os próximos lotes
  const [leitura, setLeitura] = useState('')
  const [ret, setRet] = useState(null)
  const [ocupado, setOcupado] = useState(false)
  const campo = useRef(null)
  useEffect(() => { try { localStorage.setItem(CHAVE, JSON.stringify(info)) } catch { /* sem armazenamento */ } }, [info])
  useEffect(() => { campo.current?.focus() }, [])

  const lotes = dados.lotesSc.filter((l) => l.recebimento_via === VIA_TRIAGEM).sort((a, b) => String(b.criado_em).localeCompare(String(a.criado_em)))
  const aberto = lotes.find((l) => l.status === 'Recebendo')
  const pecasDe = (id) => dados.pecas.filter((p) => p.lote_sc_id === id)
  const doLote = aberto ? pecasDe(aberto.id).sort((a, b) => String(b.recebido_em).localeCompare(String(a.recebido_em))) : []
  const pct = Math.round((doLote.length / TAM_LOTE_TRIAGEM) * 100)

  const abrirEtiqueta = async (lote) => {
    try { mostrarLaudo(await etiquetaLote(lote.id), lote.numero, null, `Etiqueta ${lote.numero}`) } catch (e) { avisar('Não foi possível gerar a etiqueta: ' + e.message) }
  }

  // O campo nunca trava: cada leitura entra numa fila e é gravada em ordem, enquanto se continua bipando.
  const fila = useRef([])
  const gravando = useRef(false)
  const loteAtual = useRef(undefined) // lote em uso durante a fila (antes de a tela recarregar)
  const [naFila, setNaFila] = useState(0)
  const processar = async () => {
    if (gravando.current) return
    gravando.current = true
    while (fila.current.length) {
      const ids = fila.current.splice(0, fila.current.length)
      setNaFila(0)
      try {
        const loteId = loteAtual.current !== undefined ? loteAtual.current : aberto?.id
        const r = await biparTriagem(user, { loteId, observacao: info.observacao }, ids)
        loteAtual.current = r.lote?.id || null
        setRet((ant) => (r.fechados.length || !ant?.fechados?.length ? r : { ...r, fechados: ant.fechados }))
        bipe(r.incluidas.length > 0 && !r.jaNoLote.length && !r.dePedidos.length)
      } catch (er) { bipe(false); setRet({ incluidas: [], jaNoLote: [], dePedidos: [], fechados: [], erro: er.message }) }
    }
    gravando.current = false
    loteAtual.current = undefined
    recarregar()
    campo.current?.focus()
  }
  const bipar = (e) => {
    e.preventDefault()
    const { ids } = parseIds(leitura)
    setLeitura('')
    campo.current?.focus()
    if (!ids.length) return
    fila.current.push(...ids); setNaFila(fila.current.length)
    processar()
  }
  // volta o cursor para o campo depois de qualquer ação na tela
  useEffect(() => { if (!ocupado) campo.current?.focus() }, [ocupado])

  const fecharAgora = async () => {
    if (!aberto || !doLote.length) return
    if (!(await confirmar(`Fechar o lote ${aberto.numero} com ${doLote.length} peça(s)? (use para a sobra da última caixa)`))) return
    setOcupado(true)
    try { const l = await concluirLoteSc(user, aberto.id); recarregar(); abrirEtiqueta(l) } catch (er) { avisar(er.message) }
    setOcupado(false)
  }

  const iniciar = async (lotesSel) => {
    if (!(await confirmar(lotesSel.length === 1
      ? `Iniciar a tratativa do lote ${lotesSel[0].numero}? Ele vira um pedido e vai para a Análise e baixa.`
      : `Iniciar a tratativa de ${lotesSel.length} lotes fechados? Cada um vira um pedido e vai para a Análise e baixa.`))) return
    setOcupado(true)
    try { const feitos = []; for (const l of lotesSel) feitos.push((await iniciarTratativaLote(user, l.id)).numero); recarregar(); avisar(`Tratativa iniciada: ${feitos.join(', ')}. Os pedidos estão na Análise e baixa.`) }
    catch (er) { avisar('Erro ao iniciar a tratativa: ' + er.message); recarregar() }
    setOcupado(false)
  }
  const fechados = lotes.filter((l) => l.status === 'Lote fechado')

  return (
    <div>
      <h2>Triagem em lotes</h2>
      <p className="muted" style={{ marginTop: -4 }}>
        Peças internas (voltaram de devolução já tratadas ou acumularam por falha) — sem cliente e sem o Suporte. Bipe as peças das caixas:
        a cada <b>{TAM_LOTE_TRIAGEM} peças</b> o lote fecha sozinho (entrada sistêmica), ganha um <b>número</b> e a <b>etiqueta</b> para colar no saco/caixa.
        Depois clique em <b>▶ Iniciar tratativa</b>: o lote vai para a Análise e baixa e, na validação final, direto para a destinação.
      </p>

      <div className="card">
        <div className="form-linha">
          <label className="campo">Caixa / observação (opcional)
            <input type="text" value={info.observacao || ''} onChange={(e) => setInfo({ ...info, observacao: e.target.value })} placeholder="Ex.: Caixa 1 de 3 · iscas" />
          </label>
        </div>
        <div className="muted" style={{ fontSize: 12.5, margin: '-4px 0 10px' }}>Vale para os próximos lotes abertos{aberto ? ` (o lote ${aberto.numero} já está aberto)` : ''}.</div>

        <form onSubmit={bipar} style={{ display: 'flex', gap: 8 }}>
          <input ref={campo} className="bip-input" style={{ flex: 1 }} value={leitura} onChange={(e) => setLeitura(e.target.value)}
            placeholder="Bipe o ID da peça (ou cole vários)" aria-label="Bipe o ID da peça" autoComplete="off" />
          <button className="btn primario">OK</button>
        </form>

        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', marginTop: 14 }}>
          <div>
            {naFila > 0 && <div className="muted" style={{ fontSize: 12.5 }}>⏳ gravando {naFila}…</div>}
            <div className="muted" style={{ fontSize: 13 }}>{aberto ? <>Lote aberto <b className="mono">{aberto.numero}</b></> : 'Nenhum lote aberto: o próximo ID bipado abre um novo.'}</div>
            <div style={{ fontSize: 40, fontWeight: 800, lineHeight: 1.1, color: doLote.length >= TAM_LOTE_TRIAGEM ? 'var(--ok)' : 'var(--navy)' }}>{doLote.length} <span style={{ fontSize: 22 }}>/ {TAM_LOTE_TRIAGEM}</span></div>
          </div>
          <div style={{ flex: 1, minWidth: 200 }}>
            <div className="barra-sep"><div style={{ width: `${pct}%`, background: 'var(--navy)' }} /></div>
            <div className="muted" style={{ fontSize: 12.5, marginTop: 4 }}>{aberto ? `Faltam ${TAM_LOTE_TRIAGEM - doLote.length} para fechar · ${totaisPorModelo(doLote).map(([m, n]) => `${m} ${n}`).join(' · ') || '—'}` : ''}</div>
          </div>
          <button className="btn" disabled={!aberto || !doLote.length || ocupado} onClick={fecharAgora} title="Para a sobra da última caixa">Fechar lote agora ({doLote.length})</button>
        </div>

        {ret && (
          <div className={'alerta ' + (ret.jaNoLote.length || ret.dePedidos.length ? 'warn' : 'ok')} style={{ marginTop: 12, display: 'block' }}>
            {ret.incluidas.length > 0 && <>✓ {ret.incluidas.length} peça(s) incluída(s){ret.incluidas.length === 1 && <> (<span className="mono">{ret.incluidas[0]}</span>)</>}. </>}
            {ret.jaNoLote.length > 0 && <>Já bipada(s) em outro lote: <span className="mono">{ret.jaNoLote.join(', ')}</span>. </>}
            {ret.dePedidos.length > 0 && <>Já está(ão) em pedido aberto: {ret.dePedidos.map((d) => `${d.serial} (${d.numero})`).join(', ')}. </>}
            {ret.erro && <>Erro ao gravar: {ret.erro}. </>}
            {ret.fechados.length > 0 && <div style={{ marginTop: 6, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              🏷 <b>Lote{ret.fechados.length > 1 ? 's' : ''} fechado{ret.fechados.length > 1 ? 's' : ''}: {ret.fechados.map((l) => l.numero).join(', ')}</b>
              {ret.fechados.map((l) => <button key={l.id} type="button" className="btn peq laranja" onClick={() => abrirEtiqueta(l)}>🖨 Etiqueta {l.numero}</button>)}
              <span className="muted" style={{ fontSize: 12.5 }}>Pode continuar bipando: as próximas já vão para o lote seguinte.</span>
            </div>}
          </div>
        )}

        {doLote.length > 0 && (
          <div className="tabela-rolagem" style={{ marginTop: 12, maxHeight: 260 }}>
            <table>
              <thead><tr><th>#</th><th>ID</th><th>Modelo</th><th>Bipado em</th><th></th></tr></thead>
              <tbody>{doLote.map((p, i) => (
                <tr key={p.id}>
                  <td className="muted">{doLote.length - i}</td><td className="mono"><b>{p.serial}</b></td><td>{p.modelo}</td><td className="muted">{fmtDataHora(p.recebido_em)}</td>
                  <td><button className="btn peq" title="Tirar do lote (bipada por engano)" onClick={async () => { await removerPecaBipada(user, p); recarregar() }}>✕</button></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <div className="linha-titulo">
          <h3 style={{ margin: 0 }}>Lotes de triagem</h3>
          {fechados.length > 1 && <button className="btn primario" style={{ marginLeft: 'auto' }} disabled={ocupado} onClick={() => iniciar(fechados)}>▶ Iniciar tratativa de todos os fechados ({fechados.length})</button>}
        </div>
        {!lotes.length ? <div className="vazio">Nenhum lote ainda.</div> : (
          <div className="tabela-rolagem">
            <table>
              <thead><tr><th>Lote</th><th>Situação</th><th>Peças</th><th>Caixa / obs.</th><th>Fechado em</th><th>Pedido (tratativa)</th><th></th></tr></thead>
              <tbody>{lotes.map((l) => (
                <tr key={l.id}>
                  <td className="mono"><b>{l.numero}</b></td>
                  <td><BadgeLote s={l.status} /></td>
                  <td>{l.qtd ?? pecasDe(l.id).length}</td>
                  <td>{l.observacao || '—'}</td>
                  <td className="muted">{l.concluido_em ? fmtDataHora(l.concluido_em) : '—'}</td>
                  <td className="mono">{l.pedido_numero ? <>{l.pedido_numero} <span className="muted" style={{ fontFamily: 'inherit', fontSize: 12 }}>· {dados.pedidos.find((p) => p.id === l.pedido_id)?.status || ''}</span></> : '—'}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    {l.status === 'Lote fechado' && <button className="btn peq primario" disabled={ocupado} onClick={() => iniciar([l])}>▶ Iniciar tratativa</button>}{' '}
                    <button className="btn peq laranja" disabled={!pecasDe(l.id).length} onClick={() => abrirEtiqueta(l)}>🏷 Etiqueta</button>
                  </td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
