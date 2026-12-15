// Separação física das peças já analisadas: a analista bipa cada peça e o sistema mostra
// se ela vai para a Logística (reutilização) ou para a Manutenção. No fim, gera o Excel.
// A lista fica guardada neste computador até ser limpa (não grava nada no pedido).
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '../contexto.jsx'
import { ENVIOS, envioDaPeca, fmtDataHora, normalizarId, pecaMaisRecente } from '../lib/regras.js'
import { gerarXlsxAbas } from '../lib/xlsx.js'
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

const resultadoDe = (peca) => (!peca ? '—' : peca.status === 'Boa' ? 'Sem anomalia' : peca.status === 'Ruim' ? 'Com anomalia' : peca.status === 'Recebida' ? 'Recebida, sem análise' : peca.status)
const problemaDe = (peca) => (peca?.status === 'Ruim' ? (Array.isArray(peca.defeitos) && peca.defeitos.length ? peca.defeitos.join('; ') : peca.problema || '') : '')

export default function Separacao() {
  const { dados } = useApp()
  const [lista, setLista] = useState(ler)
  const [leitura, setLeitura] = useState('')
  const [ultimo, setUltimo] = useState(null)
  const [filtro, setFiltro] = useState('todas')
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
      const peca = pecaMaisRecente(dados.pecas, serial)
      const pedido = peca?.pedido_id ? dados.pedidos.find((p) => p.id === peca.pedido_id) : null
      const lote = !pedido && peca?.lote_sc_id ? dados.lotesSc.find((l) => l.id === peca.lote_sc_id) : null
      const item = {
        serial, envio: envioDaPeca(peca), modelo: peca?.modelo || '—', pedido: pedido?.numero || lote?.numero || '—',
        cliente: pedido?.cliente || lote?.cliente || '—', resultado: resultadoDe(peca), problema: problemaDe(peca), em: new Date().toISOString(),
      }
      novos = [item, ...novos]; ult = item
    }
    setLista(novos); setUltimo(ult)
    bipe(ult && !ult.repetido && (ult.envio === 'logistica' || ult.envio === 'manutencao'))
    campo.current?.focus()
  }

  const conta = useMemo(() => {
    const c = { logistica: 0, manutencao: 0, outros: 0 }
    for (const x of lista) { if (x.envio === 'logistica' || x.envio === 'manutencao') c[x.envio]++; else c.outros++ }
    return c
  }, [lista])
  const visiveis = lista.filter((x) => filtro === 'todas' || (filtro === 'outros' ? OUTROS.includes(x.envio) : x.envio === filtro))

  const gerarExcel = () => {
    const cab = ['Nº', 'ID', 'MODELO', 'ENVIAR PARA', 'PEDIDO', 'CLIENTE', 'RESULTADO DA ANÁLISE', 'PROBLEMA OBSERVADO', 'BIPADO EM']
    const larguras = [6, 16, 11, 22, 16, 30, 22, 44, 18]
    const ordem = [...lista].reverse() // na ordem em que foram bipadas
    const linhas = (l) => [cab, ...l.map((x, i) => [i + 1, x.serial, x.modelo, ENVIOS[x.envio].nome, x.pedido, x.cliente, x.resultado, x.problema, fmtDataHora(x.em)])]
    const abas = [
      { aba: 'Logística (reutilização)', linhas: linhas(ordem.filter((x) => x.envio === 'logistica')), larguras },
      { aba: 'Manutenção', linhas: linhas(ordem.filter((x) => x.envio === 'manutencao')), larguras },
    ]
    const outros = ordem.filter((x) => OUTROS.includes(x.envio))
    if (outros.length) abas.push({ aba: 'Outros destinos', linhas: linhas(outros), larguras })
    abas.push({ aba: 'Todas', linhas: linhas(ordem), larguras })
    const d = new Date(), z = (n) => String(n).padStart(2, '0')
    baixarArquivo(`Separacao ${z(d.getDate())}-${z(d.getMonth() + 1)}-${d.getFullYear()} ${z(d.getHours())}h${z(d.getMinutes())}.xlsx`, gerarXlsxAbas(abas))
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
