// Consultar caixa (mapeamento): bipe o QR code da etiqueta (TRI, EST, REP, DESC, SC, DEV, AST) e veja
// as peças que ainda estão naquela caixa. Depois, bipando as peças, o sistema confere uma a uma:
// verde = é desta caixa; vermelho = não é (e diz onde ela está). A conferência fica só nesta tela.
import React, { useMemo, useRef, useState } from 'react'
import { useApp } from '../contexto.jsx'
import { mostrarLaudo } from '../componentes.jsx'
import { gerarPdfCaixa } from '../lib/pdfCaixa.js'
import { avisar } from '../lib/dialogos.js'
import { TIPOS_CAIXA } from '../lib/api.js'
import { fmtDataHora, normalizarId } from '../lib/regras.js'
import LocalizarPeca from './LocalizarPeca.jsx'

const RE_NUM = /\b(TRI|EST|REP|DESC|SC|DEV|AST)-\d{4}-\d{4}\b/i
const tom = (f, dur) => { try { const c = new AudioContext(); const o = c.createOscillator(); o.frequency.value = f; o.connect(c.destination); o.start(); o.stop(c.currentTime + dur) } catch { /* sem som */ } }

const situacao = (p) => (p.status === 'Boa' ? 'Sem anomalia' : p.status === 'Ruim' ? 'Com anomalia' : p.status === 'Recebida' ? 'Aguardando verificação' : p.status)

export default function ConsultaCaixa({ irPara }) {
  const { dados, user } = useApp()
  const [gerando, setGerando] = useState(false)
  const [numero, setNumero] = useState('')
  const [conferidas, setConferidas] = useState(new Set())
  const [aviso, setAviso] = useState(null)
  const [procurar, setProcurar] = useState(null) // ID digitado aqui sem caixa aberta: vai para o Localizar peça
  const [leitura, setLeitura] = useState('')
  const campo = useRef(null)
  const buffer = useRef('')
  const timer = useRef(null)
  const caixas = dados.caixas || []
  const lotesTodos = [...(dados.lotesTriagem || []), ...dados.lotesSc]

  // Acha a caixa pelo número e monta a lista de peças (ainda nela e as que já saíram).
  const caixa = useMemo(() => {
    if (!numero) return null
    const n = numero.toUpperCase()
    const cx = caixas.find((c) => c.numero.toUpperCase() === n)
    if (cx) {
      const ainda = dados.pecas.filter((p) => p.caixa_id === cx.id)
      const sairam = dados.pecas.filter((p) => p.caixa_reparo_id === cx.id && p.caixa_id !== cx.id)
      return { numero: cx.numero, titulo: `Caixa ${TIPOS_CAIXA[cx.tipo].nome.toUpperCase()}`, modelo: cx.modelo, chip: cx.chip, situacao: cx.status, quando: cx.fechado_em || cx.criado_em, ainda, sairam }
    }
    const lote = lotesTodos.find((l) => String(l.numero).toUpperCase() === n)
    if (lote) {
      const todas = dados.pecas.filter((p) => p.lote_sc_id === lote.id)
      const tri = lote.recebimento_via === 'Triagem em lotes'
      const ped = lote.pedido_id && dados.pedidos.find((p) => p.id === lote.pedido_id)
      const ainda = tri ? todas.filter((p) => !p.caixa_id) : todas
      const sairam = tri ? todas.filter((p) => p.caixa_id) : []
      const mods = [...new Set(todas.map((p) => p.modelo).filter(Boolean))]
      return { numero: lote.numero, titulo: tri ? 'Caixa da TRIAGEM' : 'Recebimento sem pedido', modelo: mods.join(' / '), chip: lote.chip, situacao: ped ? `${lote.status} · ${ped.status}` : lote.status,
        quando: lote.concluido_em || lote.criado_em, cliente: tri ? null : lote.cliente, ainda, sairam }
    }
    const ped = dados.pedidos.find((p) => String(p.numero).toUpperCase() === n)
    if (ped) {
      const todas = dados.pecas.filter((p) => p.pedido_id === ped.id && p.status !== 'Esperada')
      const mods = [...new Set(todas.map((p) => p.modelo).filter(Boolean))]
      return { numero: ped.numero, titulo: ped.tipo === 'AST' ? 'Assistência' : 'Devolução', modelo: mods.join(' / '), situacao: ped.status, quando: ped.recebido_em || ped.criado_em, cliente: ped.cliente, ainda: todas, sairam: [] }
    }
    return { naoAchou: true, numero }
  }, [numero, dados]) // eslint-disable-line react-hooks/exhaustive-deps

  // Onde está uma peça agora (para o aviso de "não é desta caixa").
  const ondeEsta = (serial) => {
    const ps = dados.pecas.filter((p) => p.serial === serial)
    if (!ps.length) return 'ID não encontrado no sistema'
    const p = ps.find((x) => x.caixa_id) || ps.find((x) => x.lote_sc_id) || ps[0]
    const cx = p.caixa_id && caixas.find((c) => c.id === p.caixa_id)
    if (cx) return `está na caixa ${cx.numero} (${TIPOS_CAIXA[cx.tipo].nome})`
    const l = p.lote_sc_id && lotesTodos.find((x) => x.id === p.lote_sc_id)
    if (l) return `está no lote ${l.numero}`
    const ped = p.pedido_id && dados.pedidos.find((x) => x.id === p.pedido_id)
    return ped ? `está no pedido ${ped.numero}` : 'sem caixa'
  }

  // Veio do "Localizar peça": abre a caixa e deixa o cursor pronto para bipar.
  const abrirCaixa = (n) => { setNumero(n); setConferidas(new Set()); setAviso(null); campo.current?.focus(); campo.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }

  const processar = (texto) => {
    const t = texto.trim()
    if (!t) return
    const m = t.match(RE_NUM)
    if (m) { setNumero(m[0].toUpperCase()); setConferidas(new Set()); setAviso(null); tom(880, 0.08); return }
    const serial = normalizarId(t.split(/\s+/)[0])
    if (!caixa || caixa.naoAchou) { setAviso(null); setProcurar({ id: serial }); tom(880, 0.08); return } // sem caixa aberta: localiza a peça
    if (caixa.ainda.some((p) => p.serial === serial)) {
      setConferidas((s) => new Set(s).add(serial)); setAviso({ ok: true, txt: `${serial} é desta caixa ✓` }); tom(880, 0.08)
    } else if (caixa.sairam.some((p) => p.serial === serial)) {
      setAviso({ ok: false, txt: `${serial} já saiu desta caixa: ${ondeEsta(serial)}. Tire da caixa.` }); tom(220, 0.3)
    } else { setAviso({ ok: false, txt: `${serial} NÃO é desta caixa: ${ondeEsta(serial)}.` }); tom(220, 0.3) }
  }

  // O QR das etiquetas de recebimento tem várias linhas: o leitor manda "Enter" no meio.
  // Junta tudo o que chega em sequência rápida e processa uma vez só.
  const aoTeclar = (e) => {
    if (e.key !== 'Enter') return
    e.preventDefault()
    buffer.current += (buffer.current ? '\n' : '') + leitura
    setLeitura('')
    clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      const b = buffer.current; buffer.current = ''
      // linhas só de texto (tipo, cliente…) sem número de caixa nem ID: ignora em silêncio
      if (!RE_NUM.test(b) && !/\d{6,}/.test(b)) {
        if ((!caixa || caixa.naoAchou) && /^\d{4,5}$/.test(b.trim())) setProcurar({ id: b.trim() }) // final do ID
        return
      }
      processar(RE_NUM.test(b) ? b : (b.match(/\S*\d{6,}\S*/) || [b])[0])
    }, 300)
  }


  const gerarPdf = async () => {
    setGerando(true)
    try {
      const blob = await gerarPdfCaixa(caixa, {
        pedidoDe: (p) => dados.pedidos.find((x) => x.id === p.pedido_id)?.numero,
        situacaoDe: (p) => (p.reparo_resultado ? `${p.reparo_resultado} (reparo)` : situacao(p)),
        usuario: user?.nome, fmtDataHora,
      })
      mostrarLaudo(blob, `Caixa ${caixa.numero}`, null, `Caixa ${caixa.numero}`)
    } catch (er) { avisar('Não foi possível gerar o PDF: ' + er.message) }
    setGerando(false)
    campo.current?.focus()
  }

  return (
    <div>
      <LocalizarPeca onCaixa={abrirCaixa} reNumero={RE_NUM} irPara={irPara} procurar={procurar} />
      <div className="card">
        <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 8 }}>📦 Consultar caixa</div>
        <div className="alerta info" style={{ display: 'block', marginTop: 0 }}>
          Bipe o <b>QR code da etiqueta</b> da caixa para ver as peças que ainda estão nela. Depois bipe as peças para conferir:
          verde é desta caixa, vermelho não é (e o sistema diz onde ela está).
        </div>
        <input ref={campo} className="bip-input" autoFocus value={leitura} onChange={(e) => setLeitura(e.target.value)} onKeyDown={aoTeclar}
          placeholder={caixa && !caixa.naoAchou ? 'Bipe as peças para conferir, ou outro QR code…' : 'Bipe o QR code da caixa, ou o ID de uma peça…'} style={{ width: '100%' }} />
        {aviso && <div className="separacao-resultado" style={{ borderColor: aviso.ok ? 'var(--ok)' : 'var(--bad)', background: aviso.ok ? 'var(--ok-bg)' : 'var(--bad-bg)', padding: '10px 16px' }}>
          <div style={{ fontSize: 22, fontWeight: 800, color: aviso.ok ? 'var(--ok)' : 'var(--bad)' }}>{aviso.txt}</div></div>}
      </div>

      {caixa?.naoAchou && <div className="card"><div className="vazio">Caixa <b className="mono">{caixa.numero}</b> não encontrada no sistema.</div></div>}

      {caixa && !caixa.naoAchou && (
        <div className="card">
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
            <h2 style={{ margin: 0 }}>{caixa.titulo}</h2>
            <span className="mono" style={{ fontSize: 22, fontWeight: 800 }}>{caixa.numero}</span>
            {caixa.modelo && <span className="chip"><b>{caixa.modelo}</b>{caixa.chip ? ` · ${caixa.chip}` : ''}</span>}
            {caixa.cliente && <span className="chip">{caixa.cliente}</span>}
            <span className="chip">{caixa.situacao}</span>
            {caixa.quando && <span className="muted" style={{ fontSize: 13 }}>{fmtDataHora(caixa.quando)}</span>}
            <button className="btn primario" style={{ marginLeft: 'auto' }} disabled={gerando} onClick={gerarPdf}
              title="PDF com o número, o QR code e todos os IDs da caixa, para imprimir">{gerando ? '⏳ Gerando…' : '🖨 Gerar PDF'}</button>
          </div>
          <div style={{ display: 'flex', gap: 20, margin: '12px 0', flexWrap: 'wrap' }}>
            <div><div className="muted" style={{ fontSize: 13 }}>Ainda na caixa</div><div style={{ fontSize: 34, fontWeight: 800 }}>{caixa.ainda.length}</div></div>
            {caixa.sairam.length > 0 && <div><div className="muted" style={{ fontSize: 13 }}>Já saíram</div><div style={{ fontSize: 34, fontWeight: 800, color: 'var(--muted)' }}>{caixa.sairam.length}</div></div>}
          </div>
          <div className="tabela-rolagem" style={{ maxHeight: '55vh' }}>
            <table>
              <thead><tr><th>#</th><th>ID</th><th>Modelo</th><th>Situação</th><th>Pedido</th></tr></thead>
              <tbody>
                {caixa.ainda.slice().sort((a, b) => a.serial.localeCompare(b.serial)).map((p, i) => {
                  const ped = dados.pedidos.find((x) => x.id === p.pedido_id)
                  const ok = conferidas.has(p.serial)
                  return (
                    <tr key={p.id} style={ok ? { background: 'var(--ok-bg)' } : undefined}>
                      <td>{i + 1}</td><td className="mono" style={{ fontWeight: 700 }}>{p.serial}</td><td>{p.modelo || '—'}</td>
                      <td>{p.reparo_resultado ? `${p.reparo_resultado} (reparo)` : situacao(p)}</td><td className="mono">{ped?.numero || '—'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {!caixa.ainda.length && <div className="vazio">Nenhuma peça nesta caixa agora.</div>}
          </div>
          {caixa.sairam.length > 0 && (
            <details style={{ marginTop: 10 }}>
              <summary>Peças que já saíram desta caixa ({caixa.sairam.length})</summary>
              <table><tbody>{caixa.sairam.map((p) => <tr key={p.id}><td className="mono">{p.serial}</td><td>{ondeEsta(p.serial)}</td></tr>)}</tbody></table>
            </details>
          )}
        </div>
      )}
    </div>
  )
}
