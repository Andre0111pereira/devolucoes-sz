// Triagem em lotes de 30: bipa as peças das caixas; a cada 30 o lote fecha sozinho com número
// e etiqueta e vai para o Suporte iniciar a tratativa. Qualquer pessoa da operação usa.
import React, { useEffect, useRef, useState } from 'react'
import { useApp } from '../contexto.jsx'
import { mostrarLaudo } from '../componentes.jsx'
import { BadgeLote } from './LotesSc.jsx'
import { TAM_LOTE_TRIAGEM, VIA_TRIAGEM, biparTriagem, concluirLoteSc, etiquetaLote, removerPecaBipada } from '../lib/api.js'
import { fmtDataHora, parseIds, totaisPorModelo } from '../lib/regras.js'
import { avisar, confirmar } from '../lib/dialogos.js'

const CHAVE = 'sz_triagem_dados'
const ler = () => { try { return JSON.parse(localStorage.getItem(CHAVE)) || {} } catch { return {} } }
const bipe = (ok) => { try { const c = new AudioContext(), o = c.createOscillator(); o.frequency.value = ok ? 880 : 220; o.connect(c.destination); o.start(); o.stop(c.currentTime + (ok ? 0.08 : 0.3)) } catch { /* sem som */ } }

export default function TriagemLotes() {
  const { user, dados, recarregar } = useApp()
  const [info, setInfo] = useState(ler) // { cliente, observacao } — vale para os próximos lotes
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

  const bipar = async (e) => {
    e.preventDefault()
    const { ids } = parseIds(leitura)
    setLeitura('')
    if (!ids.length) return
    setOcupado(true)
    try {
      const r = await biparTriagem(user, { loteId: aberto?.id, cliente: info.cliente, observacao: info.observacao }, ids)
      setRet(r); bipe(r.incluidas.length > 0 && !r.jaNoLote.length && !r.dePedidos.length)
      recarregar()
      if (r.fechados.length) abrirEtiqueta(r.fechados[r.fechados.length - 1])
    } catch (er) { avisar('Erro ao bipar: ' + er.message); bipe(false) }
    setOcupado(false)
    campo.current?.focus()
  }

  const fecharAgora = async () => {
    if (!aberto || !doLote.length) return
    if (!(await confirmar(`Fechar o lote ${aberto.numero} com ${doLote.length} peça(s)? (use para a sobra da última caixa)`))) return
    setOcupado(true)
    try { const l = await concluirLoteSc(user, aberto.id); recarregar(); abrirEtiqueta(l) } catch (er) { avisar(er.message) }
    setOcupado(false)
  }

  return (
    <div>
      <h2>Triagem em lotes</h2>
      <p className="muted" style={{ marginTop: -4 }}>
        Bipe as peças das caixas. A cada <b>{TAM_LOTE_TRIAGEM} peças</b> o lote fecha sozinho, ganha um <b>número</b> e a <b>etiqueta</b> para colar no saco/caixa,
        e vai para o Suporte <b>iniciar a tratativa</b> (gerar o pedido). Depois segue o fluxo normal: análise no laboratório e destinação.
      </p>

      <div className="card">
        <div className="form-linha">
          <label className="campo">Cliente (se souber)
            <input type="text" list="cli-triagem" value={info.cliente || ''} onChange={(e) => setInfo({ ...info, cliente: e.target.value })} placeholder="Deixe vazio se não souber" />
            <datalist id="cli-triagem">{dados.clientes.map((c) => <option key={c.id} value={c.nome} />)}</datalist>
          </label>
          <label className="campo">Caixa / observação
            <input type="text" value={info.observacao || ''} onChange={(e) => setInfo({ ...info, observacao: e.target.value })} placeholder="Ex.: Caixa 1 de 3 · iscas" />
          </label>
        </div>
        <div className="muted" style={{ fontSize: 12.5, margin: '-4px 0 10px' }}>Valem para os próximos lotes abertos{aberto ? ` (o lote ${aberto.numero} já está aberto)` : ''}.</div>

        <form onSubmit={bipar} style={{ display: 'flex', gap: 8 }}>
          <input ref={campo} className="bip-input" style={{ flex: 1 }} value={leitura} onChange={(e) => setLeitura(e.target.value)} disabled={ocupado}
            placeholder="Bipe o ID da peça (ou cole vários)" aria-label="Bipe o ID da peça" autoComplete="off" />
          <button className="btn primario" disabled={ocupado}>OK</button>
        </form>

        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', marginTop: 14 }}>
          <div>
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
            {ret.fechados.length > 0 && <div style={{ marginTop: 4 }}>🏷 <b>Lote{ret.fechados.length > 1 ? 's' : ''} fechado{ret.fechados.length > 1 ? 's' : ''}: {ret.fechados.map((l) => l.numero).join(', ')}</b> — imprima a etiqueta e cole no saco/caixa.</div>}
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
        <h3 style={{ marginTop: 0 }}>Lotes de triagem</h3>
        {!lotes.length ? <div className="vazio">Nenhum lote ainda.</div> : (
          <div className="tabela-rolagem">
            <table>
              <thead><tr><th>Lote</th><th>Situação</th><th>Peças</th><th>Cliente</th><th>Caixa / obs.</th><th>Fechado em</th><th>Pedido (tratativa)</th><th></th></tr></thead>
              <tbody>{lotes.map((l) => (
                <tr key={l.id}>
                  <td className="mono"><b>{l.numero}</b></td>
                  <td><BadgeLote s={l.status} />{l.status === 'Aguardando Suporte' && <div className="muted" style={{ fontSize: 12 }}>Suporte inicia a tratativa</div>}</td>
                  <td>{l.qtd ?? pecasDe(l.id).length}</td>
                  <td>{l.cliente || <span className="muted">a identificar</span>}</td>
                  <td>{l.observacao || '—'}</td>
                  <td className="muted">{l.concluido_em ? fmtDataHora(l.concluido_em) : '—'}</td>
                  <td className="mono">{l.pedido_numero || (l.destino ? <span className="muted">{l.destino}</span> : '—')}</td>
                  <td><button className="btn peq laranja" disabled={!pecasDe(l.id).length} onClick={() => abrirEtiqueta(l)}>🏷 Etiqueta</button></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
