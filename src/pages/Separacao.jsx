// Separação física das peças já analisadas: a analista bipa cada peça e o sistema mostra
// se ela vai para a Logística (reutilização) ou para a Manutenção. No fim, gera o Excel.
// A lista fica guardada neste computador até ser limpa (não grava nada no pedido).
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '../contexto.jsx'
import { ENVIOS, envioDaPeca, fmtDataHora, normalizarId, pecaMaisRecente } from '../lib/regras.js'
import { gerarXlsxAbas } from '../lib/xlsx.js'
import { registrarSeparacao } from '../lib/api.js'
import { baixarArquivo, confirmar } from '../lib/dialogos.js'

const CHAVE = 'sz_separacao'
const ler = () => { try { return JSON.parse(localStorage.getItem(CHAVE) || '[]') } catch { return [] } }
const COR = { ok: ['var(--ok)', 'var(--ok-bg)', 'b-ok'], perigo: ['var(--bad)', 'var(--bad-bg)', 'b-bad'], info: ['var(--info)', 'var(--info-bg)', 'b-info'], warn: ['var(--warn)', 'var(--warn-bg)', 'b-warn'], neutro: ['#64748b', '#f1f5f9', 'b-neutro'] }
const OUTROS = ['devolver', 'descarte', 'analisar', 'desconhecida']

function bipe(ok) {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)()
    const o = ctx.createOscillator(); const g = ctx.createGain()
    o.frequency.value = ok ? 1100 : 300; o.type = ok ? 'sine' : 'square'
    g.gain.value = 0.08; o.connect(g); g.connect(ctx.destination)
    o.start(); o.stop(ctx.currentTime + (ok ? 0.09 : 0.35))
  } catch { /* sem som */ }
}

const resultadoDe = (peca) => (!peca ? '—' : peca.status === 'Boa' ? 'Sem anomalia' : peca.status === 'Ruim' ? (peca.reparo_resultado === 'Salvou' ? 'Com anomalia · reparada no laboratório' : 'Com anomalia') : peca.status === 'Recebida' ? 'Recebida, sem análise' : peca.status)
const problemaDe = (peca) => (peca?.status === 'Ruim' ? (Array.isArray(peca.defeitos) && peca.defeitos.length ? peca.defeitos.join('; ') : peca.problema || '') : '')

export default function Separacao() {
  const { dados, user } = useApp()
  const [lista, setLista] = useState(ler)
  const [leitura, setLeitura] = useState('')
  const [ultimo, setUltimo] = useState(null)
  const [filtro, setFiltro] = useState('todas')
  const [conferir, setConferir] = useState('') // id do pedido em conferência
  const [fechando, setFechando] = useState(false)
  const campo = useRef(null)
  useEffect(() => { try { localStorage.setItem(CHAVE, JSON.stringify(lista)) } catch { /* sem armazenamento */ } }, [lista])
  useEffect(() => { campo.current?.focus() }, [])

  const bipar = (e) => {
    e.preventDefault()
    const ids = String(leitura).split(/[\s,;]+/).map((s) => normalizarId(s)).filter(Boolean)
    setLeitura('')
    if (!ids.length) return
    let novos = [...lista], ult = null
    for (const serial of ids) {
      const ja = novos.find((x) => x.serial === serial)
      if (ja) { ult = { ...ja, repetido: true }; continue }
      // ID que passou por mais de um pedido: vale o pedido em conferência, se a peça for dele
      const daConferencia = conferir ? dados.pecas.find((p) => p.pedido_id === conferir && p.serial === serial && p.status !== 'Esperada') : null
      const peca = daConferencia || pecaMaisRecente(dados.pecas, serial)
      const pedido = peca?.pedido_id ? dados.pedidos.find((p) => p.id === peca.pedido_id) : null
      const lote = !pedido && peca?.lote_sc_id ? dados.lotesSc.find((l) => l.id === peca.lote_sc_id) : null
      const item = {
        serial, envio: envioDaPeca(peca), modelo: peca?.modelo || '—', pedido: pedido?.numero || lote?.numero || '—', pedidoId: pedido?.id || null,
        cliente: pedido?.cliente || lote?.cliente || '—', resultado: resultadoDe(peca), problema: problemaDe(peca), em: new Date().toISOString(),
      }
      novos = [item, ...novos]; ult = item
    }
    setLista(novos); setUltimo(ult)
    if (ult?.pedidoId) setConferir(ult.pedidoId)
    bipe(ult && !ult.repetido && (ult.envio === 'logistica' || ult.envio === 'manutencao'))
    campo.current?.focus()
  }

  const conta = useMemo(() => {
    const c = { logistica: 0, manutencao: 0, outros: 0 }
    for (const x of lista) { if (x.envio === 'logistica' || x.envio === 'manutencao') c[x.envio]++; else c.outros++ }
    return c
  }, [lista])
  const visiveis = lista.filter((x) => filtro === 'todas' || (filtro === 'outros' ? OUTROS.includes(x.envio) : x.envio === filtro))

  // ---- Conferência por pedido: todas as peças recebidas do pedido precisam ser bipadas ----
  const pedidoDoItem = (x) => x.pedidoId || dados.pedidos.find((p) => p.numero === x.pedido)?.id || null
  const conferencia = (pedidoId) => {
    const pedido = dados.pedidos.find((p) => p.id === pedidoId)
    if (!pedido) return null
    const pecas = dados.pecas.filter((p) => p.pedido_id === pedidoId && p.status !== 'Esperada').sort((a, b) => a.serial.localeCompare(b.serial))
    const bipadas = new Set(lista.map((x) => x.serial))
    const faltam = pecas.filter((p) => !bipadas.has(p.serial))
    return { pedido, total: pecas.length, separadas: pecas.length - faltam.length, faltam }
  }
  const pedidosNaLista = [...new Set(lista.map(pedidoDoItem).filter(Boolean))]
  const conf = conferir ? conferencia(conferir) : null
  const completo = conf && conf.total > 0 && conf.faltam.length === 0

  const nomeArquivo = (prefixo) => { const d = new Date(), z = (n) => String(n).padStart(2, '0'); return `${prefixo} ${z(d.getDate())}-${z(d.getMonth() + 1)}-${d.getFullYear()} ${z(d.getHours())}h${z(d.getMinutes())}.xlsx` }

  // Fecha a separação do pedido: só com todas as peças bipadas. Gera o Excel do pedido,
  // registra na auditoria e tira as peças dele da lista.
  const fecharPedido = async () => {
    if (!completo) return
    const doPedido = new Set(dados.pecas.filter((p) => p.pedido_id === conf.pedido.id && p.status !== 'Esperada').map((p) => p.serial))
    const itens = lista.filter((x) => doPedido.has(x.serial))
    const resumo = { logistica: itens.filter((x) => x.envio === 'logistica').length, manutencao: itens.filter((x) => x.envio === 'manutencao').length }
    resumo.outros = itens.length - resumo.logistica - resumo.manutencao
    if (!(await confirmar(`Fechar a separação do ${conf.pedido.numero}? ${resumo.logistica} para a Logística, ${resumo.manutencao} para a Manutenção${resumo.outros ? `, ${resumo.outros} outro(s)` : ''}. O Excel do pedido será baixado.`))) return
    setFechando(true)
    try {
      baixarArquivo(nomeArquivo(`Separacao ${conf.pedido.numero}`), planilha(itens))
      await registrarSeparacao(user, conf.pedido.id, resumo)
      setLista(lista.filter((x) => !doPedido.has(x.serial)))
      setUltimo(null); setConferir('')
    } finally { setFechando(false) }
  }

  const planilha = (itensBase) => {
    const cab = ['Nº', 'ID', 'MODELO', 'ENVIAR PARA', 'PEDIDO', 'CLIENTE', 'RESULTADO DA ANÁLISE', 'PROBLEMA OBSERVADO', 'BIPADO EM']
    const larguras = [6, 16, 11, 22, 16, 30, 22, 44, 18]
    const ordem = [...itensBase].reverse() // na ordem em que foram bipadas
    const linhas = (l) => [cab, ...l.map((x, i) => [i + 1, x.serial, x.modelo, ENVIOS[x.envio].nome, x.pedido, x.cliente, x.resultado, x.problema, fmtDataHora(x.em)])]
    const abas = [
      { aba: 'Logística (reutilização)', linhas: linhas(ordem.filter((x) => x.envio === 'logistica')), larguras },
      { aba: 'Manutenção', linhas: linhas(ordem.filter((x) => x.envio === 'manutencao')), larguras },
    ]
    const outros = ordem.filter((x) => OUTROS.includes(x.envio))
    if (outros.length) abas.push({ aba: 'Outros destinos', linhas: linhas(outros), larguras })
    abas.push({ aba: 'Todas', linhas: linhas(ordem), larguras })
    return gerarXlsxAbas(abas)
  }
  const gerarExcel = async () => {
    const incompletos = pedidosNaLista.map(conferencia).filter((c) => c && c.faltam.length)
    if (incompletos.length && !(await confirmar(`Ainda faltam peças: ${incompletos.map((c) => `${c.pedido.numero} (faltam ${c.faltam.length})`).join(', ')}. Gerar o Excel mesmo assim?`))) return
    baixarArquivo(nomeArquivo('Separacao'), planilha(lista))
  }

  const info = ultimo ? ENVIOS[ultimo.envio] : null
  const [cor, fundo] = info ? COR[info.cor] : []
  return (
    <div>
      <h2>Separação para envio</h2>
      <p className="muted" style={{ marginTop: -4 }}>
        Bipe cada peça já analisada: o sistema mostra se ela vai para a <b>Logística</b> (reutilização) ou para a <b>Manutenção</b>.
        No fim, clique em <b>Gerar Excel</b> para ter as listas separadas. A lista fica guardada neste computador até você limpar.
      </p>
      <div className="card">
        <form onSubmit={bipar} style={{ display: 'flex', gap: 8 }}>
          <input ref={campo} className="bip-input" style={{ flex: 1 }} value={leitura} onChange={(e) => setLeitura(e.target.value)} placeholder="Bipe o ID da peça" aria-label="Bipe o ID da peça" autoComplete="off" />
          <button className="btn primario">OK</button>
        </form>
        {ultimo && (
          <div className="separacao-resultado" style={{ borderColor: cor, background: fundo }}>
            <div className="separacao-destino" style={{ color: cor }}>
              {ultimo.repetido ? '↺ Já bipada · ' : '→ '}{info.nome.toUpperCase()}
            </div>
            <div style={{ fontSize: 15, marginTop: 2 }}>{info.detalhe}</div>
            <div style={{ marginTop: 10, fontSize: 15 }}>
              <b className="mono">{ultimo.serial}</b> · {ultimo.modelo} · {ultimo.pedido} · {ultimo.cliente}
              {ultimo.problema && <div style={{ marginTop: 4 }}>Problema: <b>{ultimo.problema}</b></div>}
            </div>
          </div>
        )}
      </div>

      <div className="card">
        <div className="linha-titulo" style={{ flexWrap: 'wrap', gap: 8 }}>
          <h3 style={{ margin: 0 }}>Conferência do pedido</h3>
          <select value={conferir} onChange={(e) => setConferir(e.target.value)} style={{ maxWidth: 360 }}>
            <option value="">Escolha o pedido (ou bipe uma peça dele)</option>
            {pedidosNaLista.map((id) => { const c = conferencia(id); return c && <option key={id} value={id}>{c.pedido.numero} · {c.pedido.cliente} · {c.separadas}/{c.total}</option> })}
            {dados.pedidos.filter((p) => !pedidosNaLista.includes(p.id) && ['Análise concluída', 'Aguardando destinação', 'Finalizado'].includes(p.status))
              .sort((a, b) => String(b.concluido_em || '').localeCompare(String(a.concluido_em || ''))).slice(0, 60)
              .map((p) => <option key={p.id} value={p.id}>{p.numero} · {p.cliente}</option>)}
          </select>
        </div>
        {!conf ? <div className="muted">Bipe uma peça ou escolha o pedido para ver quantas já foram separadas e quais faltam.</div> : (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', margin: '6px 0 8px' }}>
              <div style={{ fontSize: 22, fontWeight: 800, color: completo ? 'var(--ok)' : 'var(--warn)' }}>{conf.separadas} de {conf.total} separadas</div>
              <span className="muted">{conf.pedido.numero} · {conf.pedido.cliente}</span>
              <button className="btn ok" style={{ marginLeft: 'auto' }} disabled={!completo || fechando}
                title={completo ? 'Gera o Excel do pedido e registra a separação' : `Só fecha com todas bipadas: faltam ${conf.faltam.length}`}
                onClick={fecharPedido}>{fechando ? 'Fechando…' : completo ? '✓ Fechar separação do pedido' : `🔒 Faltam ${conf.faltam.length} para fechar`}</button>
            </div>
            <div className="barra-sep"><div style={{ width: `${conf.total ? Math.round((conf.separadas / conf.total) * 100) : 0}%`, background: completo ? 'var(--ok)' : 'var(--warn)' }} /></div>
            {conf.faltam.length > 0 ? (
              <div className="tabela-rolagem" style={{ marginTop: 10 }}>
                <table>
                  <thead><tr><th>Falta bipar</th><th>Modelo</th><th>Vai para</th><th>Resultado</th></tr></thead>
                  <tbody>{conf.faltam.map((p) => { const e = envioDaPeca(p); return (
                    <tr key={p.id}><td className="mono"><b>{p.serial}</b></td><td>{p.modelo}</td>
                      <td><span className={'badge ' + COR[ENVIOS[e].cor][2]}>{ENVIOS[e].nome}</span></td><td>{resultadoDe(p)}</td></tr>
                  ) })}</tbody>
                </table>
              </div>
            ) : <div className="alerta ok" style={{ marginTop: 10 }}><div>Todas as peças deste pedido foram bipadas. Pode fechar a separação.</div></div>}
          </>
        )}
      </div>

      <div className="card">
        <div className="linha-titulo" style={{ flexWrap: 'wrap', gap: 8 }}>
          <div className="seg">
            {[['todas', `Todas (${lista.length})`], ['logistica', `Logística (${conta.logistica})`], ['manutencao', `Manutenção (${conta.manutencao})`], ['outros', `Outros (${conta.outros})`]].map(([k, t]) => (
              <button key={k} className={filtro === k ? 'on' : ''} onClick={() => setFiltro(k)}>{t}</button>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 8, marginLeft: 'auto' }}>
            <button className="btn laranja" disabled={!lista.length} onClick={gerarExcel}>📥 Gerar Excel</button>
            <button className="btn" disabled={!lista.length} onClick={async () => { if (await confirmar(`Limpar a lista com ${lista.length} peça(s)? Gere o Excel antes, se ainda não gerou.`)) { setLista([]); setUltimo(null) } }}>Limpar lista</button>
          </div>
        </div>
        {!lista.length ? <div className="vazio">Nenhuma peça bipada ainda.</div> : (
          <div className="tabela-rolagem">
            <table>
              <thead><tr><th>#</th><th>ID</th><th>Modelo</th><th>Enviar para</th><th>Pedido</th><th>Cliente</th><th>Resultado</th><th>Bipado em</th><th></th></tr></thead>
              <tbody>
                {visiveis.map((x) => (
                  <tr key={x.serial}>
                    <td className="muted">{lista.length - lista.indexOf(x)}</td>
                    <td className="mono"><b>{x.serial}</b></td>
                    <td>{x.modelo}</td>
                    <td><span className={'badge ' + COR[ENVIOS[x.envio].cor][2]}>{ENVIOS[x.envio].nome}</span></td>
                    <td className="mono">{x.pedido}</td>
                    <td>{x.cliente}</td>
                    <td>{x.resultado}{x.problema && <div className="muted" style={{ fontSize: 12 }}>{x.problema}</div>}</td>
                    <td className="muted">{fmtDataHora(x.em)}</td>
                    <td><button className="btn peq" title="Tirar da lista" onClick={() => setLista(lista.filter((y) => y.serial !== x.serial))}>✕</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
