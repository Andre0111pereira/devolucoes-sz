// Localizar peça: digite ou bipe o ID (inteiro ou só o final) e veja onde ela está agora,
// em que pedido entrou, o resultado da análise e, se nunca chegou, a pendência de retorno do cliente.
import React, { useEffect, useMemo, useState } from 'react'
import { useApp } from '../contexto.jsx'
import { DetalhePedido, abrirLaudo, mostrarLaudo } from '../componentes.jsx'
import { TIPOS_CAIXA, comunicacoes, laudoIndividual, pendenciaDoSerial } from '../lib/api.js'
import { avisar, guardar } from '../lib/dialogos.js'
import { analiseFechada, etapaLab, fmtData, fmtDataHora, naAnaliseTecnica, normalizarId } from '../lib/regras.js'

const MIN = 4 // a partir de quantos caracteres procura
const MAX = 20 // máximo de peças diferentes na lista
const resultado = (p) => (p.reparo_resultado === 'Salvou' ? 'Reparada no laboratório' : p.reparo_resultado ? `${p.reparo_resultado} (reparo)`
  : p.status === 'Boa' ? 'Sem anomalia' : p.status === 'Ruim' ? 'Com anomalia' : p.status === 'Recebida' ? 'Ainda não analisada' : 'Ainda não chegou')

// Onde a peça está, pelo último registro do sistema. { txt, cor, caixa? } — caixa = número que dá para abrir.
export function localDaPeca(p, dados) {
  const cx = p.caixa_id && (dados.caixas || []).find((c) => c.id === p.caixa_id)
  if (cx) return { txt: `Na caixa ${cx.numero} · ${TIPOS_CAIXA[cx.tipo]?.nome || cx.tipo}`, cor: 'ok', caixa: cx.numero }
  const ped = p.pedido_id && dados.pedidos.find((x) => x.id === p.pedido_id)
  const tri = p.lote_sc_id && (dados.lotesTriagem || []).find((l) => l.id === p.lote_sc_id)
  const base = tri ? { caixa: tri.numero } : {}
  const ondeTri = tri ? ` · caixa ${tri.numero}` : ''
  if (p.status === 'Esperada') return { txt: 'Ainda não chegou', cor: 'warn' }
  if (ped) {
    if (naAnaliseTecnica(p)) return { ...base, txt: `Com o técnico, na análise técnica${ondeTri}`, cor: 'info' }
    if (ped.status === 'Finalizado') return { ...base, txt: p.destino_final ? `Finalizada · destino: ${p.destino_final}` : 'Finalizada', cor: 'ok' }
    if (ped.status === 'Aguardando destinação') return { ...base, txt: p.destino_final ? `Destino definido: ${p.destino_final}${ondeTri}` : `No Laboratório, aguardando a destinação final${ondeTri}`, cor: 'info' }
    if (ped.status === 'Análise concluída') return { ...base, txt: `Analisada, em tratativa com o Suporte${ondeTri}`, cor: 'info' }
    if (p.status === 'Boa' || p.status === 'Ruim') return { ...base, txt: `No Laboratório, já analisada (falta o laudo do pedido)${ondeTri}`, cor: 'info' }
    if (etapaLab(ped, dados.chegadas || []) === 'recebimento') return { ...base, txt: 'No recebimento, falta o Laboratório retirar', cor: 'warn' }
    return { ...base, txt: `No Laboratório, aguardando a verificação${ondeTri}`, cor: 'info' }
  }
  if (tri) return { caixa: tri.numero, txt: `Na caixa da triagem ${tri.numero}${tri.status === 'Cancelado' ? ' (cancelada)' : tri.status === 'Recebendo' ? ' · caixa ainda aberta' : tri.status === 'Lote fechado' ? ' · caixa fechada, na fila da tratativa' : ''}`, cor: 'info' }
  const lote = p.lote_sc_id && dados.lotesSc.find((l) => l.id === p.lote_sc_id)
  if (lote) return { caixa: lote.numero, txt: `No recebimento sem pedido ${lote.numero} · ${lote.status}`, cor: 'warn' }
  return { txt: 'Sem pedido e sem caixa no sistema', cor: 'warn' }
}

const recente = (p) => String(p.recebido_em || p.criado_em || '')

export default function LocalizarPeca({ onCaixa, reNumero, irPara, procurar }) {
  const { dados } = useApp()
  const [gerando, setGerando] = useState(null) // id da peça com o laudo sendo montado
  const [texto, setTexto] = useState('')
  useEffect(() => { if (procurar?.id) setTexto(procurar.id) }, [procurar]) // ID que veio do campo da caixa
  const [pedido, setPedido] = useState(null)
  const [extra, setExtra] = useState(null) // { id, pend, com } — só para ID completo
  const id = normalizarId(texto).replace(/\s/g, '')

  // Peças (agrupadas por ID: a mesma pode ter voltado mais de uma vez) + peças sem conhecimento
  const { grupos, total } = useMemo(() => {
    if (id.length < MIN) return { grupos: [], total: 0 }
    const g = new Map()
    const por = (serial) => { if (!g.has(serial)) g.set(serial, { serial, pecas: [], semPedido: [] }); return g.get(serial) }
    for (const p of dados.pecas) if (String(p.serial).toUpperCase().includes(id)) por(p.serial).pecas.push(p)
    for (const s of dados.semConhecimento) if (String(s.serial).toUpperCase().includes(id)) por(s.serial).semPedido.push(s)
    const l = [...g.values()].sort((a, b) => (b.serial === id) - (a.serial === id) || a.serial.localeCompare(b.serial))
    for (const x of l) x.pecas.sort((a, b) => (a.status === 'Esperada') - (b.status === 'Esperada') || recente(b).localeCompare(recente(a)))
    return { grupos: l.slice(0, MAX), total: l.length }
  }, [id, dados])

  // ID completo: procura também na lista de pendências de retorno e na base de comunicação
  const completo = grupos.length === 1 ? grupos[0].serial : !grupos.length && id.length >= 7 ? id : null
  useEffect(() => {
    if (!completo) { setExtra(null); return }
    let vivo = true
    const t = setTimeout(async () => {
      const [pend, com] = await Promise.all([pendenciaDoSerial(completo), comunicacoes([completo])])
      if (vivo) setExtra({ id: completo, pend, com: com[completo] || null })
    }, 250)
    return () => { vivo = false; clearTimeout(t) }
  }, [completo])
  const ex = extra && extra.id === completo ? extra : null

  // Laudo só desta peça (versão do cliente), montado na hora com os dados e as fotos atuais
  const laudoDaPeca = async (p) => {
    setGerando(p.id)
    try { const r = await laudoIndividual(p.id); mostrarLaudo(r.blob, r.nome.replace(/^Laudo /, '').replace(/\.pdf$/, '')) }
    catch (e) { avisar('Não foi possível gerar o laudo da peça: ' + e.message) }
    setGerando(null)
  }
  const abrirAnalise = (ped) => { guardar.set('sz_analise_pedido', ped.id); irPara?.('analise') }

  const aoTeclar = (e) => {
    if (e.key !== 'Enter') return
    e.preventDefault()
    const m = texto.match(reNumero)
    if (m) { setTexto(''); onCaixa(m[0].toUpperCase()); return } // bipou uma caixa aqui: abre a caixa
    e.target.select() // a próxima leitura substitui esta
  }

  // Peça sem pedido ainda não tem análise nem laudo: diz o próximo passo
  const faltaParaLaudo = (p) => {
    const tri = !p.pedido_id && p.lote_sc_id && (dados.lotesTriagem || []).find((l) => l.id === p.lote_sc_id)
    if (tri?.status === 'Recebendo') return 'Para ter laudo: feche a caixa e clique em Iniciar tratativa (Triagem em lotes), depois analise a peça.'
    if (tri?.status === 'Lote fechado') return 'Para ter laudo: clique em Iniciar tratativa (Triagem em lotes), depois analise a peça.'
    return !p.pedido_id && !tri ? 'Para ter laudo: o Suporte precisa definir o pedido, depois a peça é analisada.' : null
  }

  return (
    <div className="card localizar-peca">
      <label className="campo" style={{ fontSize: 15 }}><b>🔎 Localizar peça</b>
        <input className="bip-input" value={texto} onChange={(e) => setTexto(e.target.value)} onKeyDown={aoTeclar} onFocus={(e) => e.target.select()}
          placeholder="Digite ou bipe o ID da peça…" aria-label="Localizar peça pelo ID" />
      </label>
      {!id && <div className="muted" style={{ fontSize: 13, marginTop: 6 }}>Pode ser o ID inteiro ou só o final (mínimo {MIN} números). Procura em todos os pedidos e caixas.</div>}
      {id && id.length < MIN && <div className="muted" style={{ marginTop: 8 }}>Digite pelo menos {MIN} números.</div>}
      {total > MAX && <div className="alerta warn" style={{ marginTop: 10 }}><div>{total} peças têm “{id}” no ID. Mostrando {MAX}: digite mais números.</div></div>}

      {grupos.map(({ serial, pecas, semPedido }) => {
        const [p, ...antes] = pecas
        const local = p && localDaPeca(p, dados)
        const ped = p && p.pedido_id && dados.pedidos.find((x) => x.id === p.pedido_id)
        const analisada = p && (p.status === 'Boa' || p.status === 'Ruim')
        const abertos = semPedido.filter((s) => s.status !== 'Resolvido')
        return (
          <div key={serial} className="quadro-detalhe" style={{ '--cor': local ? `var(--${local.cor})` : 'var(--warn)', marginTop: 10, marginBottom: 0 }}>
            <div className="quadro-detalhe-topo">
              <div>
                <div><b className="mono" style={{ fontSize: 19 }}>{serial}</b> <span className="muted">· {p?.modelo || semPedido[0]?.modelo || 'modelo não informado'}</span></div>
                <div style={{ fontSize: 18, fontWeight: 700, margin: '2px 0 4px' }}>📍 {local ? local.txt : 'Bipada sem pedido, com o Suporte'}</div>
                {ped && <div style={{ fontSize: 14 }}>Pedido <b className="mono">{ped.numero}</b>{ped.cliente ? <> · {ped.cliente}</> : ''}</div>}
                {p && p.status !== 'Esperada' && <div className="muted" style={{ fontSize: 13 }}>
                  {resultado(p)}{p.problema && p.status === 'Ruim' ? ` · ${p.problema}` : ''}
                  {p.recebido_em ? ` · recebida em ${fmtDataHora(p.recebido_em)}` : ''}{p.analisado_em ? ` · analisada em ${fmtData(p.analisado_em)}` : ''}</div>}
                {p && faltaParaLaudo(p) && <div style={{ fontSize: 13, color: 'var(--warn)', fontWeight: 600 }}>{faltaParaLaudo(p)}</div>}
                {ped && p.status === 'Recebida' && <div style={{ fontSize: 13, color: 'var(--warn)', fontWeight: 600 }}>O laudo desta peça fica disponível depois da análise.</div>}
                {ped && analisada && !analiseFechada(ped) && <div style={{ fontSize: 13, color: 'var(--warn)', fontWeight: 600 }}>O pedido ainda não teve a validação final: o laudo da peça sai sem essa assinatura.</div>}
                {abertos.map((s) => <div key={s.id} style={{ fontSize: 13, color: 'var(--warn)', fontWeight: 600 }}>Bipada sem pedido em {fmtDataHora(s.bipado_em)} · {s.status}</div>)}
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {ped && analisada && <button className="btn laranja" disabled={gerando === p.id} onClick={() => laudoDaPeca(p)}>{gerando === p.id ? '⏳ Gerando…' : '📄 Laudo desta peça'}</button>}
                {ped && p.status === 'Recebida' && !analiseFechada(ped) && <button className="btn primario" onClick={() => abrirAnalise(ped)}>Abrir na Análise →</button>}
                {local?.caixa && <button className="btn" onClick={() => onCaixa(local.caixa)}>📦 Ver a caixa</button>}
                {ped && <button className="btn" onClick={() => setPedido(ped)}>Ver o pedido</button>}
                {ped?.laudo_path && <button className="btn" onClick={() => abrirLaudo(ped.laudo_path, ped.numero, ped.id)}>Laudo do pedido todo</button>}
              </div>
            </div>
            {antes.length > 0 && (
              <details style={{ marginTop: 8 }}>
                <summary>Outros registros deste ID ({antes.length})</summary>
                <table><tbody>{antes.map((x) => {
                  const q = dados.pedidos.find((y) => y.id === x.pedido_id)
                  return <tr key={x.id}><td className="mono">{q?.numero || '—'}</td><td>{q?.cliente || '—'}</td><td>{localDaPeca(x, dados).txt}</td><td>{fmtData(x.recebido_em || x.criado_em)}</td></tr>
                })}</tbody></table>
              </details>
            )}
          </div>
        )
      })}

      {id.length >= MIN && !grupos.length && (
        <div className="alerta warn" style={{ marginTop: 10 }}><div>
          <b>{id} não está em nenhum pedido ou caixa do sistema.</b>{' '}
          {!completo ? 'Confira o número ou digite o ID completo.' : !ex ? 'Procurando nas pendências de retorno…' : !ex.pend ? 'Também não está na lista de pendências de retorno. Confira o número.' : ''}
        </div></div>
      )}
      {ex?.pend && (
        <div className={'alerta ' + (ex.pend.devolvido_em || ex.pend.retorno ? 'info' : 'warn')} style={{ marginTop: 10 }}><div>
          <b>Pendências de retorno:</b> {ex.pend.devolvido_em ? `voltou em ${fmtData(ex.pend.devolvido_em)}${ex.pend.devolvido_ref ? ` (${ex.pend.devolvido_ref})` : ''}`
            : ex.pend.retorno ? ex.pend.retorno : 'o cliente ainda não devolveu'}
          {ex.pend.cliente ? ` · ${ex.pend.cliente}` : ''}{ex.pend.pedido_as ? ` · assistência ${ex.pend.pedido_as}` : ''}
        </div></div>
      )}
      {ex?.com && <div className="muted" style={{ fontSize: 13, marginTop: 8 }}>📡 Última comunicação do equipamento: {fmtDataHora(ex.com)}</div>}
      {pedido && <DetalhePedido pedido={pedido} onClose={() => setPedido(null)} />}
    </div>
  )
}
