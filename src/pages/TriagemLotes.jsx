// Triagem em lotes de 30 (só a operação, sem cliente e sem o Suporte): peças internas — que voltaram
// de devolução já tratadas ou que foram acumulando por falha. Bipa; a cada 30 o lote fecha sozinho com
// número e etiqueta (entrada sistêmica); depois a operação inicia a tratativa (análise) e dá a destinação.
import React, { useEffect, useRef, useState } from 'react'
import { useApp } from '../contexto.jsx'
import { BadgeLote } from './LotesSc.jsx'
import { TAM_LOTE_TRIAGEM, VIA_TRIAGEM, biparTriagem, CHIPS_TRIAGEM, concluirLoteSc, definirChipTriagem, excluirCaixaTriagem, iniciarTratativaLote, reimprimirEtiquetaTriagem, removerPecaBipada } from '../lib/api.js'
import { fmtDataHora, parseIds } from '../lib/regras.js'
import { avisar, confirmar } from '../lib/dialogos.js'

const CHAVE = 'sz_triagem_dados'
const CHAVE_FIXO = 'sz_triagem_fixo' // { loteId, modelo }: caixa fixada (tudo o que bipar vai para ela)
const lerFixo = () => { try { return JSON.parse(localStorage.getItem(CHAVE_FIXO)) || null } catch { return null } }
const CHAVE_CX = 'sz_triagem_caixas' // modelo → número da caixa física neste computador
const lerCx = () => { try { return JSON.parse(localStorage.getItem(CHAVE_CX)) || {} } catch { return {} } }
const ler = () => { try { return JSON.parse(localStorage.getItem(CHAVE)) || {} } catch { return {} } }
const tom = (c, f, ini, dur) => { const o = c.createOscillator(); o.frequency.value = f; o.connect(c.destination); o.start(c.currentTime + ini); o.stop(c.currentTime + ini + dur) }
// ok: bipe curto · erro: grave · caixa cheia: três bipes agudos
const bipe = (tipo) => {
  try {
    const c = new AudioContext()
    if (tipo === 'cheia') { tom(c, 1320, 0, 0.12); tom(c, 1320, 0.18, 0.12); tom(c, 1320, 0.36, 0.2) } else if (tipo === 'ok') tom(c, 880, 0, 0.08); else tom(c, 220, 0, 0.3)
  } catch { /* sem som */ }
}

export default function TriagemLotes() {
  const { user, dados, recarregar } = useApp()
  const [info, setInfo] = useState(ler) // { observacao } — vale para os próximos lotes
  const [leitura, setLeitura] = useState('')
  const [ultimo, setUltimo] = useState(null) // resultado da última leitura
  const [verPecas, setVerPecas] = useState(null)
  const [ocupado, setOcupado] = useState(false)
  const [mapaCx, setMapaCx] = useState(lerCx)
  const [fixo, setFixoEstado] = useState(lerFixo)
  const fixoRef = useRef(fixo)
  const setFixo = (f) => { fixoRef.current = f; setFixoEstado(f); try { if (f) localStorage.setItem(CHAVE_FIXO, JSON.stringify(f)); else localStorage.removeItem(CHAVE_FIXO) } catch { /* sem armazenamento */ } }
  const campo = useRef(null)
  useEffect(() => { try { localStorage.setItem(CHAVE, JSON.stringify(info)) } catch { /* sem armazenamento */ } }, [info])
  useEffect(() => { try { localStorage.setItem(CHAVE_CX, JSON.stringify(mapaCx)) } catch { /* sem armazenamento */ } }, [mapaCx])
  useEffect(() => { campo.current?.focus() }, [])

  const lotes = (dados.lotesTriagem || []).filter((l) => l.recebimento_via === VIA_TRIAGEM && l.status !== 'Cancelado').sort((a, b) => String(b.criado_em).localeCompare(String(a.criado_em)))
  const pecasDe = (id) => dados.pecas.filter((p) => p.lote_sc_id === id)
  const modeloDoLote = (l) => pecasDe(l.id)[0]?.modelo || Object.keys(l.totais || {})[0] || '—'
  // Caixas abertas (uma por modelo), numeradas: o mesmo modelo continua na mesma caixa física.
  // (da mais antiga para a mais nova: a primeira caixa aberta é a Caixa 1)
  const abertos = lotes.filter((l) => l.status === 'Recebendo').sort((a, b) => String(a.criado_em).localeCompare(String(b.criado_em)))
    .map((l) => ({ lote: l, modelo: modeloDoLote(l), pecas: pecasDe(l.id) }))
  const numeroCaixa = (modelo, mapa = mapaCx) => {
    const usados = new Set(abertos.filter((c) => c.modelo !== modelo).map((c) => mapa[c.modelo]).filter(Boolean))
    if (mapa[modelo] && !usados.has(mapa[modelo])) return mapa[modelo]
    let n = 1
    while (usados.has(n)) n++
    return n
  }
  useEffect(() => {
    const novo = { ...mapaCx }
    let mudou = false
    for (const c of abertos) { const n = numeroCaixa(c.modelo, novo); if (novo[c.modelo] !== n) { novo[c.modelo] = n; mudou = true } }
    if (mudou) setMapaCx(novo)
  }, [abertos.map((c) => c.modelo + c.lote.id).join()])
  const caixas = abertos.map((c) => ({ ...c, n: numeroCaixa(c.modelo) })).sort((a, b) => a.n - b.n)

  // As etiquetas saem sozinhas na Zebra quando o lote fecha; aqui é só para reimprimir.
  const reimprimir = async (lote) => {
    try { await reimprimirEtiquetaTriagem(user, lote); recarregar(); avisar(`Etiquetas do lote ${lote.numero} enviadas de novo para a Zebra.`) }
    catch (e) { avisar('Não foi possível pedir a reimpressão: ' + e.message) }
    campo.current?.focus()
  }

  // O campo nunca trava: cada leitura entra numa fila e é gravada em ordem, enquanto se continua bipando.
  const fila = useRef([])
  const gravando = useRef(false)
  const [naFila, setNaFila] = useState(0)
  const processar = async () => {
    if (gravando.current) return
    gravando.current = true
    while (fila.current.length) {
      const ids = fila.current.splice(0, fila.current.length)
      setNaFila(0)
      try {
        const fx = fixoRef.current
        const r = await biparTriagem(user, { observacao: info.observacao, fixarLoteId: fx?.loteId, modeloFixo: fx?.modelo }, ids)
        if (fx && r.lote) setFixo({ loteId: r.lote.id, modelo: r.modelo || fx.modelo })
        const d = r.destinos[r.destinos.length - 1]
        const fechouAgora = d && r.fechados.find((l) => l.id === d.loteId)
        setUltimo({ ...r, d, fechouAgora })
        bipe(r.fechados.length ? 'cheia' : r.incluidas.length && !r.jaNoLote.length && !r.dePedidos.length ? 'ok' : 'erro')
        recarregar()
      } catch (er) { bipe('erro'); if (fixoRef.current && /caixa fixada/.test(er.message)) setFixo(null); setUltimo({ incluidas: [], jaNoLote: [], dePedidos: [], fechados: [], destinos: [], erro: er.message }) }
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
    fila.current.push(...ids); setNaFila(fila.current.length)
    processar()
  }
  // volta o cursor para o campo depois de qualquer ação na tela
  useEffect(() => { if (!ocupado) campo.current?.focus() }, [ocupado])

  const excluir = async (lote, rotulo) => {
    const n = pecasDe(lote.id).length
    if (!(await confirmar(`Excluir ${rotulo} (lote ${lote.numero})? As ${n} peça(s) bipadas nela saem do sistema e podem ser bipadas de novo. Se a etiqueta já foi colada, descarte-a.`, { perigo: true, ok: 'Excluir caixa' }))) return
    setOcupado(true)
    try { const q = await excluirCaixaTriagem(user, lote); if (ultimo?.d?.loteId === lote.id) setUltimo(null); if (fixoRef.current?.loteId === lote.id) setFixo(null); recarregar(); avisar(`Caixa excluída: lote ${lote.numero} (${q} peça(s) apagadas). Pode bipar de novo.`) }
    catch (er) { avisar(er.message) }
    setOcupado(false)
  }

  // "ID → já está no TRI-2026-0010 (Caixa 2)" para conferência
  const ondeEsta = (serial) => {
    const o = ultimo?.ondeJa?.[serial]
    if (!o) return serial
    const cx = caixas.find((c) => c.lote.id === o.loteId)
    const fechado = !cx && lotes.find((l) => l.id === o.loteId)
    return `${serial} → no lote ${o.lote}${cx ? ` (Caixa ${cx.n})` : fechado ? ' (caixa já fechada)' : ''} · cliente ${o.cliente || 'não identificado'}`
  }

  const alternarFixo = (cx) => {
    setFixo(fixo?.loteId === cx.lote.id ? null : { loteId: cx.lote.id, modelo: cx.modelo !== '—' ? cx.modelo : null })
    campo.current?.focus()
  }
  const caixaFixa = fixo && caixas.find((c) => c.lote.id === fixo.loteId)

  const mudarChip = async (lote, chip) => {
    try {
      await definirChipTriagem(user, lote, lote.chip === chip ? null : chip); recarregar()
      if (lote.status === 'Lote fechado') avisar(`Lote ${lote.numero}: ${lote.chip === chip ? 'chip removido' : chip}. A etiqueta foi reimpressa na Zebra.`)
    } catch (er) { avisar(er.message) }
    campo.current?.focus()
  }
  const BotoesChip = ({ lote }) => (
    <div style={{ display: 'flex', gap: 4, alignItems: 'center', flexWrap: 'wrap' }}>
      {CHIPS_TRIAGEM.map((c) => (
        <button key={c} type="button" className={'btn peq' + (lote.chip === c ? ' primario' : '')} onClick={() => mudarChip(lote, c)}
          title={lote.chip === c ? 'Clique de novo para tirar' : 'Sai na etiqueta da caixa'}>{lote.chip === c ? '✓ ' : ''}{c}</button>
      ))}
    </div>
  )

  const fecharAgora = async (cx) => {
    if (!(await confirmar(`Fechar a caixa ${cx.n} (${cx.modelo}) com ${cx.pecas.length} peça(s)? Lote ${cx.lote.numero}.`))) return
    setOcupado(true)
    try { await concluirLoteSc(user, cx.lote.id); recarregar(); avisar(`Caixa ${cx.n} fechada (lote ${cx.lote.numero}). As etiquetas saem na Zebra.`) } catch (er) { avisar(er.message) }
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
        Peças internas (voltaram de devolução já tratadas ou acumularam por falha) — sem cliente e sem o Suporte. Bipe as peças misturadas:
        o sistema <b>separa por modelo</b> e diz em qual <b>caixa</b> colocar. Quando uma caixa chega a <b>{TAM_LOTE_TRIAGEM} peças</b>, ela fecha sozinha,
        ganha o número do lote e as <b>etiquetas saem sozinhas na Zebra</b> (caixa + IDs). Depois clique em <b>▶ Iniciar tratativa</b>: o lote vai para a Análise e baixa e, na validação final, direto para a destinação.
      </p>

      <div className="card">
        <form onSubmit={bipar} style={{ display: 'flex', gap: 8 }}>
          <input ref={campo} className="bip-input" style={{ flex: 1 }} value={leitura} onChange={(e) => setLeitura(e.target.value)}
            placeholder="Bipe o ID da peça (ou cole vários)" aria-label="Bipe o ID da peça" autoComplete="off" />
          <button className="btn primario">OK</button>
        </form>
        {naFila > 0 && <div className="muted" style={{ fontSize: 12.5, marginTop: 4 }}>⏳ gravando {naFila}…</div>}
        {fixo && (
          <div className="alerta warn" style={{ marginTop: 10, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span>📌 <b>Caixa fixada{caixaFixa ? ` ${caixaFixa.n}` : ''}: {fixo.modelo || '—'}</b> — tudo o que bipar vai para ela, mesmo com ID de outro modelo{caixaFixa ? '' : ' (a caixa encheu: a próxima abre no próximo ID bipado)'}.</span>
            <button type="button" className="btn peq" onClick={() => { setFixo(null); campo.current?.focus() }}>Desativar</button>
          </div>
        )}

        {ultimo && (ultimo.d ? (() => {
          const n = numeroCaixa(ultimo.d.modelo)
          const cheia = !!ultimo.fechouAgora
          const cor = cheia ? 'var(--warn)' : 'var(--navy)', fundo = cheia ? 'var(--warn-bg)' : 'var(--info-bg)'
          return (
            <div className="separacao-resultado" style={{ borderColor: cor, background: fundo }}>
              <div className="separacao-destino" style={{ color: cor }}>{cheia ? `CAIXA ${n} CHEIA!` : `→ CAIXA ${n}`}</div>
              <div style={{ fontSize: 18, marginTop: 2 }}><b>{ultimo.d.modelo}</b> · {ultimo.d.qtd}/{TAM_LOTE_TRIAGEM} · lote <span className="mono">{ultimo.d.lote}</span> · ID <b className="mono">{ultimo.d.serial}</b></div>
              {cheia && <div style={{ marginTop: 8, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <span>🏷 As etiquetas (caixa + IDs) estão saindo na Zebra: feche a caixa {n} e cole. A próxima {ultimo.d.modelo} já vai para uma caixa nova.</span>
                <button type="button" className="btn peq" onClick={() => reimprimir(ultimo.fechouAgora)}>🖨 Reimprimir</button>
              </div>}
              {ultimo.incluidas.length > 1 && <div className="muted" style={{ fontSize: 13, marginTop: 6 }}>{ultimo.incluidas.length} peças incluídas nesta leitura.</div>}
              {(ultimo.jaNoLote.length > 0 || ultimo.dePedidos.length > 0) && <div style={{ fontSize: 13.5, marginTop: 6, color: 'var(--bad)' }}>
                {ultimo.jaNoLote.length > 0 && <>Já bipada(s): <span className="mono">{ultimo.jaNoLote.map(ondeEsta).join(', ')}</span>. </>}
                {ultimo.dePedidos.length > 0 && <>Em pedido aberto: {ultimo.dePedidos.map((x) => `${x.serial} (${x.numero}${x.cliente ? ' · ' + x.cliente : ''})`).join(', ')}.</>}
              </div>}
            </div>
          )
        })() : (
          <div className="separacao-resultado" style={{ borderColor: 'var(--bad)', background: 'var(--bad-bg)' }}>
            <div className="separacao-destino" style={{ color: 'var(--bad)', fontSize: 30 }}>{ultimo.erro ? 'ERRO AO GRAVAR' : '✕ NÃO ENTROU'}</div>
            <div style={{ fontSize: 15, marginTop: 4 }}>
              {ultimo.erro && <>{ultimo.erro}. </>}
              {ultimo.jaNoLote.length > 0 && <>Já bipada: <b className="mono">{ultimo.jaNoLote.map(ondeEsta).join(', ')}</b>. </>}
              {ultimo.dePedidos.length > 0 && <>Está em pedido aberto: {ultimo.dePedidos.map((x) => `${x.serial} (${x.numero}${x.cliente ? ' · ' + x.cliente : ''})`).join(', ')}. Separe à parte.</>}
            </div>
          </div>
        ))}

      </div>

      <div className="card">
        <div className="linha-titulo" style={{ flexWrap: 'wrap', gap: 8 }}>
          <h3 style={{ margin: 0 }}>Caixas abertas <small className="muted">· uma por modelo</small></h3>
          <label style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
            <span style={{ whiteSpace: 'nowrap' }}>Local de onde saem (opcional)</span>
            <input type="text" value={info.observacao || ''} onChange={(e) => setInfo({ ...info, observacao: e.target.value })} placeholder="Ex.: caixa grande A" style={{ minWidth: 180 }} />
          </label>
        </div>
        {!caixas.length ? <div className="vazio">Nenhuma caixa aberta: bipe uma peça e o sistema abre a caixa do modelo dela.</div> : (
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 10 }}>
            {caixas.map((cx) => (
              <div key={cx.lote.id} style={{ border: '2px solid ' + (fixo?.loteId === cx.lote.id ? 'var(--warn)' : ultimo?.d?.loteId === cx.lote.id ? 'var(--navy)' : 'var(--line)'), background: fixo?.loteId === cx.lote.id ? 'var(--warn-bg)' : undefined, borderRadius: 12, padding: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                  <b style={{ fontSize: 22 }}>Caixa {cx.n}</b><span className="mono muted" style={{ fontSize: 12 }}>{cx.lote.numero}</span>
                </div>
                <div style={{ fontSize: 16, fontWeight: 700 }}>{cx.modelo}{cx.lote.chip ? <span className="badge b-navy" style={{ marginLeft: 6 }}>{cx.lote.chip}</span> : ''}</div>
                <div style={{ margin: '4px 0' }}><BotoesChip lote={cx.lote} />{!cx.lote.chip && <div className="muted" style={{ fontSize: 11.5, marginTop: 2 }}>Marque o chip antes de fechar: sai na etiqueta.</div>}</div>
                <div style={{ fontSize: 30, fontWeight: 800, color: 'var(--navy-txt)', lineHeight: 1.1 }}>{cx.pecas.length}<span style={{ fontSize: 16 }}> / {TAM_LOTE_TRIAGEM}</span></div>
                <div className="barra-sep" style={{ margin: '6px 0' }}><div style={{ width: `${Math.round((cx.pecas.length / TAM_LOTE_TRIAGEM) * 100)}%`, background: 'var(--navy)' }} /></div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button className={'btn peq' + (fixo?.loteId === cx.lote.id ? ' laranja' : '')} disabled={!cx.pecas.length} onClick={() => alternarFixo(cx)}
                    title="Liga/desliga: tudo o que bipar vai para esta caixa, mesmo com ID de outro modelo">{fixo?.loteId === cx.lote.id ? '📌 Fixada (desativar)' : '📌 Fixar caixa'}</button>
                  <button className="btn peq" disabled={ocupado || !cx.pecas.length} onClick={() => fecharAgora(cx)} title="Para a sobra: fecha com menos de 30">Fechar agora</button>
                  <button className="btn peq" onClick={() => setVerPecas(verPecas === cx.lote.id ? null : cx.lote.id)}>{verPecas === cx.lote.id ? 'Esconder' : 'Ver peças'}</button>
                  <button className="btn peq perigo" disabled={ocupado} onClick={() => excluir(cx.lote, `a caixa ${cx.n} (${cx.modelo})`)} title="Apaga a caixa e as peças bipadas nela">🗑 Excluir caixa</button>
                </div>
                {verPecas === cx.lote.id && (
                  <div style={{ maxHeight: 200, overflow: 'auto', marginTop: 6 }}>
                    {[...cx.pecas].sort((a, b) => String(b.recebido_em).localeCompare(String(a.recebido_em))).map((p) => (
                      <div key={p.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, padding: '2px 0' }}>
                        <span className="mono">{p.serial}</span>
                        <button className="btn peq" title="Tirar da caixa (bipada por engano)" onClick={async () => { await removerPecaBipada(user, p); recarregar(); campo.current?.focus() }}>✕</button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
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
              <thead><tr><th>Lote</th><th>Situação</th><th>Modelo</th><th>Peças</th><th>Local</th><th>Fechado em</th><th>Pedido (tratativa)</th><th></th></tr></thead>
              <tbody>{lotes.map((l) => (
                <tr key={l.id}>
                  <td className="mono"><b>{l.numero}</b></td>
                  <td><BadgeLote s={l.status} /></td>
                  <td>{modeloDoLote(l)}{l.status === 'Lote fechado' ? <div style={{ marginTop: 3 }}><BotoesChip lote={l} /></div> : l.chip ? <div className="muted" style={{ fontSize: 12 }}>{l.chip}</div> : null}</td>
                  <td>{l.qtd ?? pecasDe(l.id).length}</td>
                  <td>{l.observacao || '—'}</td>
                  <td className="muted">{l.concluido_em ? fmtDataHora(l.concluido_em) : '—'}</td>
                  <td className="mono">{l.pedido_numero ? <>{l.pedido_numero} <span className="muted" style={{ fontFamily: 'inherit', fontSize: 12 }}>· {dados.pedidos.find((p) => p.id === l.pedido_id)?.status || ''}</span></> : '—'}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    {l.status === 'Lote fechado' && <button className="btn peq primario" disabled={ocupado} onClick={() => iniciar([l])}>▶ Iniciar tratativa</button>}{' '}
                    {l.status === 'Lote fechado' && <><button className="btn peq perigo" disabled={ocupado} onClick={() => excluir(l, `a caixa ${modeloDoLote(l)}`)} title="Apaga o lote e as peças bipadas nele">🗑 Excluir</button>{' '}</>}
                    {l.status !== 'Recebendo' && <button className="btn peq laranja" disabled={!pecasDe(l.id).length} onClick={() => reimprimir(l)} title={l.etiqueta_pedida_em ? `Última vez pedida: ${fmtDataHora(l.etiqueta_pedida_em)}` : ''}>🖨 Reimprimir na Zebra</button>}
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
