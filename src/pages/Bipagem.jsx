import React, { useEffect, useRef, useState } from 'react'
import { useApp } from '../contexto.jsx'
import { Badge } from '../componentes.jsx'
import { biparPeca, cancelarLoteSc, marcarRetirada, confirmarDecisaoSc, removerPecaBipada, concluirLoteSc, concluirRecebimento, definirModelo, definirModeloLote, incluirListaNoLoteSc, incluirNoLoteSc, incluirNoPedidoSemIds, registrarSemConhecimento } from '../lib/api.js'
import { MODELOS, NAO_IDENTIFICADO, aguardandoIds, analiseFechada, fmtData, fmtDataHora, parseIds, semRetorno, separarLeitura, textoEsperada, totaisPorModelo } from '../lib/regras.js'
import { NovoLoteSc } from './LotesSc.jsx'
import { ParaRetirar } from './Recebimento.jsx'
import { avisar, confirmar, guardar } from '../lib/dialogos.js'

function bipe(ok) {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)()
    const o = ctx.createOscillator(); const g = ctx.createGain()
    o.frequency.value = ok ? 1100 : 300; o.type = ok ? 'sine' : 'square'
    g.gain.value = 0.08; o.connect(g); g.connect(ctx.destination)
    o.start(); o.stop(ctx.currentTime + (ok ? 0.09 : 0.35))
  } catch { /* sem som */ }
}

// Aviso quando o ID bipado é uma pendência de devolução de assistência (pedido AS).
function AvisoPendencia({ p }) {
  if (!p) return null
  if (semRetorno(p) && !p.devolvido_em) return (
    <div className="alerta warn" style={{ marginTop: 10, display: 'block', fontSize: 15 }}>
      <div><b>⚠ Este equipamento estava encerrado sem retorno pelo Suporte</b> · {p.retorno}</div>
      <div style={{ fontSize: 13, marginTop: 2 }}>Pedido <span className="mono">{p.pedido_as || '—'}</span> · cliente {p.cliente || '—'}{p.retorno_obs && <> · {p.retorno_obs}</>}. Avise o Suporte que ele chegou.</div>
    </div>
  )
  if (p.retorno && !p.devolvido_em) return (
    <div className="alerta info" style={{ marginTop: 10, display: 'block', fontSize: 15 }}>
      <div><b>ℹ Equipamento de assistência com retorno já registrado</b> · {p.retorno}{p.conta_atual && ` (${p.conta_atual})`}</div>
      <div className="muted" style={{ fontSize: 13, marginTop: 2 }}>Pedido <span className="mono">{p.pedido_as || '—'}</span> · cliente {p.cliente || '—'}. Sem pendência em aberto.</div>
    </div>
  )
  const ja = p.devolvido_em && !p.baixada_agora
  return (
    <div className={'alerta ' + (ja ? 'warn' : 'ok')} style={{ marginTop: 10, display: 'block', fontSize: 15 }}>
      <div><b>{ja ? '↺ Retorno de assistência já registrado anteriormente' : '★ Pendência de retorno de assistência: equipamento recebido'}</b></div>
      <div style={{ marginTop: 4 }}>
        Pedido <b className="mono">{p.pedido_as || '—'}</b> · cliente <b>{p.cliente || '—'}</b>
        {p.data_pedido && <> · pedido de {fmtData(p.data_pedido)}</>}
        {p.comercial && <> · comercial {p.comercial}</>}
      </div>
      <div className="muted" style={{ fontSize: 13, marginTop: 2 }}>
        {ja ? <>Baixa feita em {fmtDataHora(p.devolvido_em)}{p.devolvido_ref && ` (${p.devolvido_ref})`}{p.devolvido_por_nome && ` por ${p.devolvido_por_nome}`}.</>
          : <>Baixa registrada em Pendências de retorno{p.devolvido_ref && ` · ${p.devolvido_ref}`}.</>}
        {p.situacao && <> · No Sitallcom: {p.situacao}{p.conta_atual && ` (${p.conta_atual})`}</>}
      </div>
    </div>
  )
}

function Historico({ itens }) {
  if (!itens?.length) return <p className="muted" style={{ margin: '8px 0 0' }}>Primeira vez que esta peça volta.</p>
  const n = itens.length
  return (
    <div style={{ marginTop: 10 }}>
      <div className={'alerta ' + (n >= 2 ? 'bad' : 'warn')}>
        <b>Peça reincidente:</b>&nbsp;já voltou {n} vez(es) antes.{n >= 2 && ' Avalie o descarte.'}
      </div>
      <table style={{ marginTop: 6, background: 'var(--card)', borderRadius: 8 }}>
        <thead><tr><th>Quando</th><th>Origem</th><th>Cliente</th><th>Resultado</th><th>Problema / destino</th></tr></thead>
        <tbody>{itens.map((h, i) => (
          <tr key={i}><td>{fmtData(h.data)}</td><td className="mono">{h.origem}</td><td>{h.cliente || '—'}</td><td><Badge s={h.status} /></td><td>{h.problema || '—'}</td></tr>
        ))}</tbody>
      </table>
    </div>
  )
}

// Painel da direita quando o laboratório está recebendo uma caixa sem pedido.
function FocoLote({ lote, pecas, onTrocar }) {
  const { user, recarregar } = useApp()
  const [colagem, setColagem] = useState('')
  const [resumo, setResumo] = useState(null)
  const [ocupado, setOcupado] = useState(false)
  const naoIdent = pecas.filter((p) => p.modelo === NAO_IDENTIFICADO).length
  return (
    <>
      <div className="linha-titulo">
        <h2 className="mono">{lote.numero}</h2><span className="badge b-info">Recebendo sem pedido</span>
        <div className="dir"><button className="btn peq" onClick={onTrocar}>Trocar</button></div>
      </div>
      <div style={{ fontSize: 17, fontWeight: 600 }}>{lote.cliente || 'Cliente não identificado'}</div>
      <div className="muted">
        Chegada {fmtData(lote.data_chegada)}{lote.recebimento_via ? ` · via ${lote.recebimento_via}` : ''}{lote.processo_externo ? ` · processo ${lote.processo_externo}` : ''}
      </div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, margin: '14px 0 6px' }}>
        <span className="contador">{pecas.length}</span><span className="muted" style={{ fontSize: 20 }}>peça(s) bipada(s)</span>
      </div>
      <div className="chips">{totaisPorModelo(pecas).map(([m, n]) => <span key={m} className={'chip' + (m === NAO_IDENTIFICADO ? ' b-warn' : '')}>{m}<b>{n}</b></span>)}</div>
      {naoIdent > 0 && (
        <div className="alerta warn" style={{ marginTop: 8, flexWrap: 'wrap' }}>
          <div>{naoIdent} peça(s) sem prefixo conhecido. Definir modelo de todas:</div>
          <div className="acoes" style={{ flexWrap: 'wrap' }}>{MODELOS.map((m) => (
            <button key={m} className="btn peq" onClick={async () => { await definirModeloLote(user, lote, NAO_IDENTIFICADO, m); recarregar() }}>{m}</button>
          ))}</div>
        </div>
      )}
      <div className="alerta info" style={{ marginTop: 10 }}>
        <div>Todo ID bipado agora entra neste recebimento. Se o ID for de um pedido aberto, ele é recebido no pedido.</div>
      </div>
      <details style={{ marginTop: 10 }}>
        <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Colar lista de IDs (ex.: coluna da planilha do e-mail)</summary>
        <textarea className="mono" style={{ marginTop: 8, minHeight: 90 }} value={colagem} onChange={(e) => setColagem(e.target.value)} placeholder={'Um ID por linha'} />
        <div style={{ marginTop: 6 }}>
          <button className="btn primario peq" disabled={!colagem.trim() || ocupado} onClick={async () => {
            setOcupado(true)
            const { ids } = parseIds(colagem)
            const r = await incluirListaNoLoteSc(user, lote.id, ids)
            setResumo(r); setColagem(''); recarregar(); setOcupado(false)
          }}>{ocupado ? 'Incluindo…' : `Incluir ${parseIds(colagem).ids.length} ID(s)`}</button>
        </div>
        {resumo && (
          <div className="alerta ok" style={{ marginTop: 8 }}><div>
            {resumo.incluidas.length} incluída(s).
            {resumo.jaNoLote.length > 0 && ` ${resumo.jaNoLote.length} já estavam bipadas: ${resumo.jaNoLote.map((x) => resumo.ondeJa?.[x] ? `${x} (${resumo.ondeJa[x].lote} · ${resumo.ondeJa[x].cliente})` : x).join(', ')}.`}
            {resumo.dePedidos.length > 0 && <> {resumo.dePedidos.length} pertencem a pedidos abertos e não foram incluídas: {resumo.dePedidos.map((d) => `${d.serial} (${d.numero}${d.cliente ? ' · ' + d.cliente : ''})`).join(', ')}. Bipe essas normalmente.</>}
          </div></div>
        )}
      </details>
      {pecas.length > 0 && (
        <div className="tabela-rolagem" style={{ maxHeight: 220, marginTop: 10 }}>
          <table><thead><tr><th>Bipadas ({pecas.length})</th><th>Modelo</th><th></th></tr></thead>
            <tbody>{[...pecas].sort((a, b) => String(b.recebido_em).localeCompare(String(a.recebido_em))).map((p) => (
              <tr key={p.id}><td className="mono">{p.serial}</td><td>{p.modelo}</td>
                <td className="num"><button className="btn peq perigo" title="Remover esta bipagem" onClick={async () => {
                  if (!await confirmar(`Remover ${p.serial} deste recebimento?`, { ok: 'Remover', perigo: true })) return
                  try { await removerPecaBipada(user, p); recarregar() } catch (e) { avisar(e.message) }
                }}>✕</button></td></tr>
            ))}</tbody></table>
        </div>
      )}
      <div style={{ marginTop: 12 }}>
        <button className="btn ok" disabled={!pecas.length || ocupado} onClick={async () => {
          if (!await confirmar(`Concluir o recebimento ${lote.numero} com ${pecas.length} peça(s) e avisar o Suporte?`)) return
          await concluirLoteSc(user, lote.id); recarregar(); onTrocar()
        }}>✓ Concluir e avisar o Suporte</button>
        <button className="btn perigo" style={{ marginLeft: 8 }} disabled={ocupado} onClick={async () => {
          if (!await confirmar(`Cancelar o recebimento ${lote.numero}? As ${pecas.length} peça(s) bipadas serão apagadas e você pode começar de novo.`, { ok: 'Cancelar recebimento', cancelar: 'Voltar', perigo: true })) return
          try { await cancelarLoteSc(user, lote.id); recarregar(); onTrocar() } catch (e) { avisar(e.message) }
        }}>Cancelar recebimento</button>
      </div>
    </>
  )
}

// Guia rápido do recebimento (3 passos). Dá para esconder; a escolha fica guardada neste computador.
function GuiaRecebimento() {
  const ler = () => { try { return localStorage.getItem('sz_guia_bipagem') !== 'oculto' } catch { return true } }
  const [aberto, setAberto] = useState(ler)
  const mudar = (v) => { setAberto(v); try { localStorage.setItem('sz_guia_bipagem', v ? 'aberto' : 'oculto') } catch { /* sem armazenamento */ } }
  if (!aberto) return <button type="button" className="btn peq" style={{ marginBottom: 10 }} onClick={() => mudar(true)}>❔ Como receber</button>
  return (
    <div className="guia-receber">
      <div className="guia-topo"><b>Como receber</b><button type="button" className="btn peq" onClick={() => mudar(false)}>Esconder</button></div>
      <ol>
        <li><span className="n">1</span><div><b>Bipe cada peça da caixa</b>, uma por vez.<br /><span className="cor ok">✓ Verde</span> = entrou no pedido. Pode seguir.</div></li>
        <li><span className="n">2</span><div><span className="cor perg">? Pergunta</span> = clique no pedido certo.<br /><span className="cor bad">✕ Vermelho</span> = separe a peça (o Suporte é avisado).</div></li>
        <li><span className="n">3</span><div><b>Acabou a caixa? Pronto.</b> O Laboratório já foi avisado.<br />Se aparecer o botão <span className="cor ok">✓ Concluir recebimento</span>, clique nele.<br /><span className="muted">Caixa sem pedido nenhum: use <b>＋ Receber sem pedido</b>, ao lado.</span></div></li>
      </ol>
    </div>
  )
}

export default function Bipagem({ irPara }) {
  const { user, dados, recarregar } = useApp()
  const [valor, setValor] = useState('')
  const [res, setRes] = useState(null)
  const [focoId, setFocoId] = useState(null)
  const [focoLoteId, setFocoLoteId] = useState(null)
  const [novoLote, setNovoLote] = useState(false)
  const [log, setLog] = useState([])
  const [ocupado, setOcupado] = useState(false)
  const [pendentes, setPendentes] = useState(0)
  const fila = useRef([])
  const processando = useRef(false)
  const focoRef = useRef({ pedido: null, lote: null })
  const inp = useRef()

  useEffect(() => { inp.current?.focus() }, [res])

  const foco = dados.pedidos.find((p) => p.id === focoId)
  const pecasFoco = foco ? dados.pecas.filter((p) => p.pedido_id === foco.id) : []
  const faltam = pecasFoco.filter((p) => p.status === 'Esperada')
  const semIds = foco && aguardandoIds(foco)
  // Pedidos abertos cujos IDs o laboratório vai identificar ao abrir a caixa
  const aguardando = dados.pedidos.filter((p) => aguardandoIds(p) && !analiseFechada(p))
  const focoLote = dados.lotesSc.find((l) => l.id === focoLoteId && l.status === 'Recebendo')
  const pecasLote = focoLote ? dados.pecas.filter((p) => p.lote_sc_id === focoLote.id && !p.pedido_id) : []
  const lotesRecebendo = dados.lotesSc.filter((l) => l.status === 'Recebendo' && l.recebimento_via !== 'Triagem em lotes') // os de triagem ficam na tela própria
  // Instruções do Suporte para peças sem conhecimento:
  //  - devolver/outro: ficam até o laboratório clicar em Feito;
  //  - enviadas a um pedido: ficam até a peça ser analisada (sai sozinha).
  const pecaAguardandoAnalise = (s) => s.pedido_id && dados.pecas.some((p) => p.pedido_id === s.pedido_id && p.serial === s.serial && p.status === 'Recebida')
  const decisoes = dados.semConhecimento.filter((s) => s.status === 'Aguardando laboratório' || (s.status === 'Resolvido' && pecaAguardandoAnalise(s)))
    .sort((a, b) => String(a.resolvido_em).localeCompare(String(b.resolvido_em)))
  // Foco atual também numa referência, para as leituras em fila usarem o pedido/recebimento certo.
  focoRef.current = { pedido: focoId, lote: focoLote ? focoLoteId : null }
  const focar = (r) => {
    if (r.tipo === 'ok' || r.tipo === 'conferida') { setFocoId(r.pedido.id); setFocoLoteId(null); focoRef.current = { pedido: r.pedido.id, lote: null } }
    if (r.tipo === 'lote_ok') { setFocoLoteId(r.lote.id); setFocoId(null); focoRef.current = { pedido: null, lote: r.lote.id } }
  }

  const registrarLog = (r) => setLog((l) => [{ em: new Date(), serial: r.serial, tipo: r.tipo, pedido: r.pedido?.numero || r.lote?.numero, pend: r.pendencia?.pedido_as }, ...l].slice(0, 50))
  const acao = async (fn) => {
    setOcupado(true)
    try { const r = await fn(); if (r) { if (!r.pendencia && res?.pendencia && res.serial === r.serial) r.pendencia = res.pendencia; setRes(r); focar(r); registrarLog(r); bipe(r.tipo === 'ok' || r.tipo === 'lote_ok') } recarregar() }
    catch (er) { setRes({ tipo: 'erro', serial: res?.serial, msg: er.message }); bipe(false) }
    setOcupado(false)
  }

  // Cada "Enter" do leitor entra numa fila: nenhuma leitura é perdida, mesmo bipando rápido.
  const processar = async () => {
    if (processando.current) return
    processando.current = true; setOcupado(true)
    while (fila.current.length) {
      const item = fila.current.shift()
      setPendentes(fila.current.length)
      if (item.suspeito) {
        const r = { tipo: 'erro', serial: item.serial, msg: 'Parece que mais de um ID foi lido junto. Nada foi gravado: bipe de novo, uma peça por vez.' }
        setRes(r); registrarLog(r); bipe(false); continue
      }
      try {
        const r = await biparPeca(user, item.serial, focoRef.current.pedido, focoRef.current.lote)
        if (r && item.lido) r.lido = item.lido
        setRes(r)
        bipe(r.tipo === 'ok' || r.tipo === 'conferida' || r.tipo === 'lote_ok' || r.tipo === 'escolher_pedido')
        focar(r)
        registrarLog(r)
      } catch (er) { const r = { tipo: 'erro', serial: item.serial, msg: er.message }; setRes(r); registrarLog(r); bipe(false) }
    }
    processando.current = false; setOcupado(false); setPendentes(0)
    recarregar()
  }
  const enviar = (e) => {
    e.preventDefault()
    const leituras = separarLeitura(valor)
    setValor('')
    if (!leituras.length) return
    fila.current.push(...leituras)
    setPendentes(fila.current.length)
    processar()
  }

  // Avisos do recebimento: equipamentos que chegaram e estão disponíveis para retirada
  const paraRetirar = (dados.chegadas || []).filter((c) => c.status === 'Aguardando retirada')
  // O Recebimento só dá entrada nas peças: não vê as tarefas do Laboratório (retirada, instruções, análise).
  const ehRecebimento = user.perfil === 'recebimento'

  return (
    <div className="grid g2" style={{ gridTemplateColumns: 'minmax(0,3fr) minmax(0,2fr)', alignItems: 'start' }}>
      <div>
        {!ehRecebimento && <ParaRetirar chegadas={paraRetirar}
          onBipar={(c) => { setFocoId(c.pedido_id); setFocoLoteId(null); focoRef.current = { pedido: c.pedido_id, lote: null }; setRes(null); inp.current?.focus() }}
          onRetirei={async (c) => { if (await confirmar(`Confirmar que os equipamentos de ${c.pedido_numero || c.cliente || 'sem pedido'} foram retirados no recebimento?`)) { await marcarRetirada(user, c); recarregar() } }} />}
        {decisoes.length > 0 && !ehRecebimento && (
          <div className="card" style={{ borderLeft: '4px solid var(--warn, #f0a020)' }}>
            <h2 style={{ marginBottom: 10 }}>Instruções do Suporte <small>· peças sem conhecimento</small></h2>
            {decisoes.map((d) => (
              <div key={d.id} className="alerta warn" style={{ background: 'var(--card)' }}>
                <div><b className="mono">{d.serial}</b> ({d.modelo}){d.cliente && <> · {d.cliente}</>} ·{' '}
                  {d.pedido_id ? <b>Analisar no pedido <span className="mono">{d.pedido_numero}</span></b> : <b>{d.destino}</b>}
                  <div className="muted" style={{ fontSize: 13 }}>
                    {d.pedido_id ? 'Pegue a peça separada como sem conhecimento e faça a análise. Este aviso sai sozinho quando a peça for analisada. ' : ''}
                    Definido por {d.resolvido_por_nome} em {fmtDataHora(d.resolvido_em)} · bipada em {fmtData(d.bipado_em)}</div></div>
                <div className="acoes">{d.pedido_id
                  ? <button className="btn primario peq" onClick={() => { guardar.set('sz_analise_pedido', d.pedido_id); irPara('analise') }}>Ir para a análise →</button>
                  : <button className="btn primario peq" onClick={async () => {
                    if (await confirmar(`Confirmar que ${d.serial} foi tratada: "${d.destino}"?`)) { await confirmarDecisaoSc(user, d); recarregar() }
                  }}>Feito</button>}</div>
              </div>
            ))}
          </div>
        )}
        <div className="card">
          <h2 style={{ marginBottom: 10 }}>Bipagem e recebimento</h2>
          <GuiaRecebimento />
          {pendentes > 0 && <div className="muted" style={{ marginBottom: 6 }}>Gravando… {pendentes} leitura(s) na fila</div>}
          <form onSubmit={enviar}>
            <input ref={inp} type="text" className="bip-input" value={valor} onChange={(e) => setValor(e.target.value)}
              placeholder="Bipe o ID da peça…" autoFocus onBlur={() => setTimeout(() => !document.querySelector('.fundo-modal') && document.activeElement === document.body && inp.current?.focus(), 100)} />
          </form>

          {res?.pendencia && <AvisoPendencia p={res.pendencia} />}

          {res?.tipo === 'ok' && (
            <div className="resultado ok">
              <div className="linha-titulo" style={{ marginBottom: 4 }}>
                <h3>✓ <span className="mono">{res.serial}</span> {res.adicionada ? 'incluída no pedido' : 'recebida'}</h3>
                <div className="dir">
                  {res.garantia && <Badge s={res.garantia.status}>Garantia: {res.garantia.status}{res.garantia.dias != null && ` (${res.garantia.dias} de ${res.garantia.limite} dias)`}</Badge>}
                </div>
              </div>
              {res.lido && <div className="muted" style={{ fontSize: 13 }}>Etiqueta lida: <span className="mono">{res.lido}</span> → ID <b className="mono">{res.serial}</b></div>}
              <div className="muted">Modelo {res.peca.modelo} · pedido {res.pedido.numero}{res.garantia?.data_saida && ` · saída em ${fmtData(res.garantia.data_saida)}`}</div>
              {res.assistencia && (
                <div className="alerta info" style={{ marginTop: 8, display: 'block' }}>
                  <b>Retorno de assistência:</b> {res.pedidoNovo ? 'aberto o pedido' : 'incluída no pedido'} <b className="mono">{res.pedido.numero}</b> ({res.pedido.cliente}).
                  {' '}A peça já está em <b>Análise e baixa</b>. Ao terminar a caixa, clique em Concluir recebimento.
                </div>
              )}
              {res.peca.modelo === NAO_IDENTIFICADO && (
                <div className="alerta warn" style={{ marginTop: 8, flexWrap: 'wrap' }}>
                  <div>ID sem prefixo conhecido. Qual é o modelo?</div>
                  <div className="acoes" style={{ flexWrap: 'wrap' }}>{MODELOS.map((m) => (
                    <button key={m} className="btn peq" onClick={async () => { await definirModelo(user, res.peca, m); setRes({ ...res, peca: { ...res.peca, modelo: m } }); recarregar() }}>{m}</button>
                  ))}</div>
                </div>
              )}
              {res.peca.problema_reportado && <div style={{ marginTop: 4 }}><b>Cliente reportou:</b> {res.peca.problema_reportado}</div>}
              <Historico itens={res.historico} />
            </div>
          )}
          {res?.tipo === 'lote_ok' && (
            <div className="resultado ok">
              <div className="linha-titulo" style={{ marginBottom: 4 }}>
                <h3>✓ <span className="mono">{res.serial}</span> incluída no recebimento sem pedido</h3>
                <div className="dir">{res.garantia && <Badge s={res.garantia.status}>Garantia: {res.garantia.status}</Badge>}</div>
              </div>
              {res.lido && <div className="muted" style={{ fontSize: 13 }}>Etiqueta lida: <span className="mono">{res.lido}</span> → ID <b className="mono">{res.serial}</b></div>}
              <div className="muted">Modelo {res.peca.modelo} · {res.lote.numero}{res.lote.cliente ? ` · ${res.lote.cliente}` : ''}</div>
              {res.peca.modelo === NAO_IDENTIFICADO && (
                <div className="alerta warn" style={{ marginTop: 8, flexWrap: 'wrap' }}>
                  <div>ID sem prefixo conhecido. Qual é o modelo?</div>
                  <div className="acoes" style={{ flexWrap: 'wrap' }}>{MODELOS.map((m) => (
                    <button key={m} className="btn peq" onClick={async () => { await definirModelo(user, res.peca, m); setRes({ ...res, peca: { ...res.peca, modelo: m } }); recarregar() }}>{m}</button>
                  ))}</div>
                </div>
              )}
              <Historico itens={res.historico} />
            </div>
          )}
          {res?.tipo === 'conferida' && (
            <div className="resultado ok">
              <h3>✓ <span className="mono">{res.serial}</span> conferida · pronta para análise</h3>
              <div className="muted">Modelo {res.peca.modelo} · pedido {res.pedido.numero} · {res.pedido.cliente}</div>
              <div style={{ marginTop: 4 }}>A entrada já foi feita pelo Recebimento em {fmtDataHora(res.peca.recebido_em)}.</div>
              {res.peca.problema_reportado && <div style={{ marginTop: 4 }}><b>Cliente reportou:</b> {res.peca.problema_reportado}</div>}
              <div style={{ marginTop: 10 }}><button className="btn primario" onClick={() => { guardar.set('sz_analise_pedido', res.pedido.id); irPara('analise') }}>Ir para a análise →</button></div>
              <Historico itens={res.historico} />
            </div>
          )}
          {res?.tipo === 'repetida' && (
            <div className="resultado repetida">
              <h3>⚠ <span className="mono">{res.serial}</span> já foi bipada</h3>
              <div>Pedido {res.pedido.numero} · {res.pedido.cliente} · recebida em {fmtDataHora(res.peca.recebido_em)} por {res.peca.recebido_por_nome}</div>
              <Historico itens={res.historico} />
            </div>
          )}
          {res?.tipo === 'sem_conhecimento' && (
            <div className="resultado sem">
              <h3>✕ <span className="mono">{res.serial}</span> sem pedido (sem conhecimento)</h3>
              {res.registro?.status === 'Aguardando laboratório'
                ? <div>O Suporte já decidiu: <b>{res.registro.destino}</b>. Faça isso e confirme em Instruções do Suporte, no topo desta tela.</div>
                : <div>{res.novo ? 'Registro criado e Suporte avisado (painel e e-mail).' : 'Esta peça já tem um registro sem conhecimento aberto; o Suporte já foi avisado.'} Separe a peça.</div>}
              <Historico itens={res.historico?.filter((h) => h.origem !== 'Sem conhecimento')} />
            </div>
          )}
          {res?.tipo === 'escolher_pedido' && (
            <div className="resultado repetida">
              <h3>? <span className="mono">{res.serial}</span> não está em nenhum pedido com IDs informados</h3>
              <div style={{ marginBottom: 10 }}>Há pedido(s) aguardando identificação de IDs ou recebimento(s) sem pedido em andamento. Esta peça é de qual?</div>
              {res.pedidosSemIds.map((p) => (
                <div key={p.id} className="alerta info" style={{ background: 'var(--card)' }}>
                  <div><b className="mono">{p.numero}</b> · <b>{p.cliente}</b> · aberto em {fmtData(p.criado_em)}
                    {p.qtd_estimada ? ` · estimado ~${p.qtd_estimada}` : ''} · {p.qtd_recebida} já bipada(s)
                    {p.problema_reportado && <div className="muted" style={{ fontSize: 13 }}>Cliente reportou: {p.problema_reportado}</div>}</div>
                  <div className="acoes"><button className="btn primario peq" disabled={ocupado} onClick={() => acao(() => incluirNoPedidoSemIds(user, res.serial, p.id))}>É deste pedido</button></div>
                </div>
              ))}
              {res.lotes?.map((l) => (
                <div key={l.id} className="alerta info" style={{ background: 'var(--card)' }}>
                  <div><b className="mono">{l.numero}</b> · recebimento sem pedido · <b>{l.cliente || 'cliente não identificado'}</b> · chegada {fmtData(l.data_chegada)}</div>
                  <div className="acoes"><button className="btn primario peq" disabled={ocupado} onClick={() => acao(() => incluirNoLoteSc(user, res.serial, l.id))}>Incluir neste recebimento</button></div>
                </div>
              ))}
              <div style={{ marginTop: 10, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button className="btn peq" onClick={() => setNovoLote(true)}>＋ Abrir novo recebimento sem pedido</button>
                <button className="btn perigo peq" disabled={ocupado} onClick={() => acao(() => registrarSemConhecimento(user, res.serial))}>Não é de nenhum: registrar sem conhecimento</button>
              </div>
              <Historico itens={res.historico} />
            </div>
          )}
          {res?.tipo === 'erro' && <div className="resultado sem"><h3>Erro ao bipar {res.serial}</h3><div>{res.msg}</div></div>}
        </div>

        <div className="card">
          <h2>Últimas bipagens <small>· nesta sessão</small></h2>
          {!log.length ? <div className="vazio">Nenhuma peça bipada ainda.</div> : (
            <table><tbody>{log.map((l, i) => (
              <tr key={i}><td>{l.em.toLocaleTimeString('pt-BR')}</td><td className="mono">{l.serial}</td><td>{l.pedido || '—'}{l.pend && <> <span className="badge b-ok" title={'Pendência de assistência ' + l.pend}>Assist. {l.pend}</span></>}</td>
                <td>{l.tipo === 'ok' ? <Badge s="Boa">Recebida</Badge> : l.tipo === 'conferida' ? <Badge s="Boa">Conferida</Badge> :l.tipo === 'repetida' ? <Badge s="Enviado">Repetida</Badge> : l.tipo === 'escolher_pedido' ? <Badge s="Enviado">Escolher pedido</Badge> : l.tipo === 'lote_ok' ? <Badge s="Recebida">Sem pedido (lote)</Badge> : l.tipo === 'erro' ? <Badge s="Ruim">Não gravada</Badge> : <Badge s="Ruim">Sem conhecimento</Badge>}</td></tr>
            ))}</tbody></table>
          )}
        </div>
      </div>

      <div className="card">
        {focoLote ? (
          <FocoLote lote={focoLote} pecas={pecasLote} onTrocar={() => { setFocoLoteId(null); setRes(null) }} />
        ) : !foco ? (
          <>
            <div className="vazio" style={{ paddingBottom: 10 }}>Bipe a primeira peça para identificar o pedido.</div>
            <div style={{ marginBottom: 12 }}>
              <button className="btn" style={{ width: '100%', justifyContent: 'center' }} onClick={() => setNovoLote(true)}>＋ Receber sem pedido (caixa que chegou sem aviso)</button>
            </div>
            {lotesRecebendo.length > 0 && (
              <>
                <h3 style={{ fontSize: 16, margin: '6px 0 8px' }}>Recebimentos sem pedido em andamento</h3>
                {lotesRecebendo.map((l) => (
                  <div key={l.id} className="alerta info">
                    <div><b className="mono">{l.numero}</b> · <b>{l.cliente || 'Cliente não identificado'}</b><br />
                      <span style={{ fontSize: 13 }}>Chegada {fmtData(l.data_chegada)} · {dados.pecas.filter((p) => p.lote_sc_id === l.id && !p.pedido_id).length} bipada(s)</span></div>
                    <div className="acoes"><button className="btn primario peq" onClick={() => { setFocoLoteId(l.id); setFocoId(null); setRes(null) }}>Continuar</button></div>
                  </div>
                ))}
              </>
            )}
            {aguardando.length > 0 && (
              <>
                <h3 style={{ fontSize: 16, margin: '6px 0 8px' }}>Pedidos sem IDs aguardando chegada</h3>
                <p className="muted" style={{ marginTop: 0, fontSize: 13.5 }}>O cliente não informou os IDs. Ao abrir a caixa, escolha o pedido e bipe todas as peças: elas entram nele.</p>
                {aguardando.map((p) => (
                  <div key={p.id} className="alerta info">
                    <div><b className="mono">{p.numero}</b> · <b>{p.cliente}</b><br />
                      <span style={{ fontSize: 13 }}>Aberto em {fmtData(p.criado_em)} · {p.qtd_estimada ? `estimado ~${p.qtd_estimada}` : 'quantidade não informada'} · {p.qtd_recebida} bipada(s)</span></div>
                    <div className="acoes"><button className="btn primario peq" onClick={() => { setFocoId(p.id); setRes(null) }}>Receber</button></div>
                  </div>
                ))}
              </>
            )}
          </>
        ) : (
          <>
            <div className="linha-titulo">
              <h2 className="mono">{foco.numero}</h2><Badge s={foco.status} />
              <div className="dir"><button className="btn peq" onClick={() => { setFocoId(null); setRes(null) }}>Trocar pedido</button></div>
            </div>
            <div style={{ fontSize: 17, fontWeight: 600 }}>{foco.cliente}</div>
            <div className="muted">Aberto em {fmtDataHora(foco.criado_em)} por {foco.criado_por_nome}</div>
            <div className="chips" style={{ marginTop: 8 }}>
              {foco.envio_forma && <span className="badge b-info">{foco.envio_forma}</span>}
            </div>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, margin: '16px 0 8px' }}>
              <span className="contador">{foco.qtd_recebida}</span>
              <span className="muted" style={{ fontSize: 22 }}>{semIds ? `bipada(s)${foco.qtd_estimada ? ` · estimado ~${foco.qtd_estimada}` : ''}` : `/ ${textoEsperada(foco)} recebidas`}</span>
            </div>
            {!semIds && <div className="progresso"><div style={{ width: `${(foco.qtd_recebida / Math.max(1, foco.qtd_esperada)) * 100}%` }} /></div>}
            {semIds ? (
              <>
                <div className="alerta warn" style={{ marginTop: 8 }}>
                  <div><b>IDs identificados na chegada.</b> Todo ID bipado agora entra neste pedido. Quando terminar a caixa, clique em <b>Concluir recebimento</b>.</div>
                </div>
                {pecasFoco.length > 0 && (
                  <div className="tabela-rolagem" style={{ maxHeight: 260, marginTop: 8 }}>
                    <table><thead><tr><th>Bipadas neste pedido</th><th>Modelo</th><th></th></tr></thead>
                      <tbody>{[...pecasFoco].sort((a, b) => String(b.recebido_em).localeCompare(String(a.recebido_em))).map((p) => (
                        <tr key={p.id}><td className="mono">{p.serial}</td><td>{p.modelo === NAO_IDENTIFICADO ? <span className="badge b-warn">definir modelo</span> : p.modelo}</td>
                          <td className="num">{p.status === 'Recebida' && <button className="btn peq perigo" title="Remover esta bipagem" onClick={async () => {
                            if (!await confirmar(`Remover ${p.serial} deste pedido?`, { ok: 'Remover', perigo: true })) return
                            try { await removerPecaBipada(user, p); recarregar() } catch (e) { avisar(e.message) }
                          }}>✕</button>}</td></tr>
                      ))}</tbody></table>
                  </div>
                )}
                <div style={{ marginTop: 10 }}>
                  <button className="btn ok" disabled={!foco.qtd_recebida || ocupado} onClick={async () => {
                    const est = foco.qtd_estimada
                    const msg = est && est !== foco.qtd_recebida
                      ? `O cliente estimou ${est} peça(s) e foram bipadas ${foco.qtd_recebida}. Concluir o recebimento assim mesmo?`
                      : `Concluir o recebimento com ${foco.qtd_recebida} peça(s)?`
                    if (await confirmar(msg)) { await concluirRecebimento(user, foco.id); recarregar() }
                  }}>✓ Concluir recebimento</button>
                </div>
              </>
            ) : faltam.length > 0 ? (
              <>
                <p className="muted">Faltam {faltam.length}. Se o restante não chegou, o pedido fica como <b>Recebido parcial</b> e a análise já pode começar.</p>
                <div className="tabela-rolagem" style={{ maxHeight: 300 }}>
                  <table><thead><tr><th>Ainda não chegaram</th><th>Modelo</th></tr></thead>
                    <tbody>{faltam.map((p) => <tr key={p.id}><td className="mono">{p.serial}</td><td>{p.modelo}</td></tr>)}</tbody></table>
                </div>
              </>
            ) : <div className="alerta ok" style={{ marginTop: 12 }}>Todas as peças do pedido chegaram.</div>}
            {!ehRecebimento && <div style={{ marginTop: 14 }}><button className="btn primario" onClick={() => { guardar.set('sz_analise_pedido', foco.id); irPara('analise') }}>Ir para a análise →</button></div>}
          </>
        )}
      </div>
      {novoLote && <NovoLoteSc onClose={() => setNovoLote(false)} onCriado={(l) => { setNovoLote(false); setFocoLoteId(l.id); setFocoId(null); setRes(null) }} />}
    </div>
  )
}
