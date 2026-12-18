import React, { useState } from 'react'
import { useApp } from '../contexto.jsx'
import { Modal } from '../componentes.jsx'
import { avisarChegada, cancelarChegada, reimprimirEtiquetaChegada } from '../lib/api.js'
import { aguardandoIds, analiseFechada, fmtDataHora, textoEsperada, normalizarId } from '../lib/regras.js'
import { avisar, confirmar } from '../lib/dialogos.js'

// Há quanto tempo (ex.: "25 min", "3 h", "2 dias").
export function tempoDesde(iso) {
  const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000))
  if (min < 1) return 'menos de 1 min'
  if (min < 60) return `${min} min`
  if (min < 1440) return `${Math.floor(min / 60)} h`
  const d = Math.floor(min / 1440)
  return `${d} dia${d > 1 ? 's' : ''}`
}

// Pedido que ainda pode receber equipamentos.
const aReceber = (p) => !analiseFechada(p) && (['Pendente de chegada', 'Recebido parcial'].includes(p.status) || aguardandoIds(p))

// Janela para avisar a chegada (de um pedido ou sem pedido).
function AvisoChegada({ pedido, onClose }) {
  const { user, dados, recarregar } = useApp()
  const falta = pedido && !aguardandoIds(pedido) ? Math.max(0, (pedido.qtd_esperada || 0) - (pedido.qtd_recebida || 0)) : 0
  const [qtd, setQtd] = useState(falta ? String(falta) : '')
  const [cliente, setCliente] = useState('')
  const [obs, setObs] = useState('')
  const [salvando, setSalvando] = useState(false)
  return (
    <Modal titulo={pedido ? `Chegou · ${pedido.numero}` : 'Chegou sem pedido'} onClose={onClose} largura={520}>
      <form className="grid" onSubmit={async (e) => {
        e.preventDefault()
        if (!pedido && !cliente.trim()) return avisar('Informe o cliente ou quem enviou.')
        if (!(Number(qtd) > 0)) return avisar('Informe quantos equipamentos chegaram.')
        setSalvando(true)
        try {
          await avisarChegada(user, { pedido, cliente, qtd, observacao: obs })
          recarregar(); onClose()
          avisar('Pronto! O Laboratório foi avisado de que os equipamentos estão disponíveis para retirada.')
        } catch (er) { avisar(er.message) }
        setSalvando(false)
      }}>
        {pedido
          ? <div className="alerta info" style={{ display: 'block', margin: 0 }}><b>{pedido.cliente}</b> · {pedido.tipo === 'DEV' ? 'Devolução' : 'Assistência'} · esperado {textoEsperada(pedido)}{pedido.qtd_recebida ? ` · já recebido ${pedido.qtd_recebida}` : ''}</div>
          : <label className="campo">Cliente ou quem enviou
              <input type="text" list="clientes-recebimento" value={cliente} onChange={(e) => setCliente(e.target.value)} autoFocus placeholder="Nome do cliente" />
              <datalist id="clientes-recebimento">{dados.clientes.map((c) => <option key={c.id} value={c.nome} />)}</datalist>
            </label>}
        <label className="campo">Quantos equipamentos chegaram?
          <input type="number" min="1" value={qtd} onChange={(e) => setQtd(e.target.value)} autoFocus={!!pedido} style={{ maxWidth: 160 }} />
        </label>
        <label className="campo">Observação (opcional)
          <input type="text" value={obs} onChange={(e) => setObs(e.target.value)} placeholder="Ex.: 2 caixas, caixa avariada, veio pelo motorista" />
        </label>
        <div><button className="btn primario" disabled={salvando}>{salvando ? 'Avisando…' : '📦 Avisar o Laboratório'}</button></div>
      </form>
    </Modal>
  )
}

export default function Recebimento() {
  const { user, dados, recarregar } = useApp()
  const [busca, setBusca] = useState('')
  const [aviso, setAviso] = useState(null) // { pedido } ou { pedido: null } para "sem pedido"

  const chegadas = dados.chegadas || []
  const abertas = chegadas.filter((c) => c.status === 'Aguardando retirada')
  const retiradas = chegadas.filter((c) => c.status === 'Retirado')
    .sort((a, b) => String(b.retirado_em).localeCompare(String(a.retirado_em))).slice(0, 10)
  const avisoDo = (p) => abertas.find((c) => c.pedido_id === p.id)

  const b = normalizarId(busca).toLowerCase()
  const lista = dados.pedidos.filter(aReceber)
    .filter((p) => !b || p.numero.toLowerCase().includes(b) || p.cliente.toLowerCase().includes(b) ||
      dados.pecas.some((x) => x.pedido_id === p.id && x.serial.toLowerCase().includes(b)))
    .sort((a, b2) => String(a.criado_em).localeCompare(String(b2.criado_em)))

  return (
    <div className="grid g2" style={{ gridTemplateColumns: 'minmax(0,3fr) minmax(0,2fr)', alignItems: 'start' }}>
      <div className="card">
        <div className="linha-titulo">
          <h2>Equipamentos chegaram? <small>· avise o Laboratório para retirar</small></h2>
          <div className="dir"><button className="btn" onClick={() => setAviso({ pedido: null })}>Chegou sem pedido</button></div>
        </div>
        <div className="alerta info" style={{ display: 'block', marginTop: 0 }}>
          Para dar entrada nas peças, use a aba <b>Bipagem e recebimento</b> e bipe todos os IDs: o Laboratório é avisado sozinho.
          Use esta tela só quando <b>não der para bipar</b> (ex.: caixa fechada): procure o pedido e clique em <b>Chegou</b>.
        </div>
        <input type="text" placeholder="Buscar pedido, cliente ou ID…" value={busca} onChange={(e) => setBusca(e.target.value)} style={{ width: '100%', marginBottom: 10 }} autoFocus />
        <div className="tabela-rolagem" style={{ maxHeight: '65vh' }}>
          <table>
            <thead><tr><th>Pedido</th><th>Cliente</th><th>Tipo</th><th className="num">Esperado</th><th className="num">Recebido</th><th></th></tr></thead>
            <tbody>
              {lista.map((p) => {
                const av = avisoDo(p)
                return (
                  <tr key={p.id}>
                    <td className="mono" style={{ whiteSpace: 'nowrap' }}>{p.numero}</td><td>{p.cliente}</td>
                    <td>{p.tipo === 'DEV' ? 'Devolução' : 'Assistência'}</td>
                    <td className="num">{textoEsperada(p)}</td><td className="num">{p.qtd_recebida}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{av
                      ? <span className="badge b-info" title={`Avisado em ${fmtDataHora(av.criado_em)}`}>📦 avisado há {tempoDesde(av.criado_em)}</span>
                      : <button className="btn primario peq" onClick={() => setAviso({ pedido: p })}>Chegou</button>}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {!lista.length && <div className="vazio">{b ? 'Nenhum pedido encontrado. Se não houver pedido, use "Chegou sem pedido".' : 'Nenhum pedido aguardando chegada.'}</div>}
        </div>
      </div>

      <div>
        <div className="card">
          <h2 style={{ marginBottom: 10 }}>Aguardando retirada <small>· pelo Laboratório</small></h2>
          {!abertas.length ? <div className="vazio">Nada aguardando retirada.</div> : abertas.map((c) => (
            <div key={c.id} className="alerta info" style={{ background: 'var(--card)' }}>
              <div>
                <b className="mono">{c.pedido_numero || 'Sem pedido'}</b> · {c.cliente || 'cliente não identificado'} · <b>{c.qtd || '?'} equipamento(s)</b>
                {c.via === 'bipagem' && <span className="badge b-ok" style={{ marginLeft: 6 }}>IDs bipados</span>}
                {c.observacao && <div style={{ fontSize: 13 }}>{c.observacao}</div>}
                <div className="muted" style={{ fontSize: 13 }}>{c.via === 'bipagem' ? 'Bipagem começou' : 'Avisado'} há {tempoDesde(c.criado_em)} ({fmtDataHora(c.criado_em)}) por {c.criado_por_nome}</div>
              </div>
              <div className="acoes"><BotaoReimprimir c={c} />
                <button className="btn peq" onClick={async () => {
                if (await confirmar('Cancelar este aviso? Use só se foi avisado por engano.')) { await cancelarChegada(user, c); recarregar() }
              }}>Cancelar aviso</button></div>
            </div>
          ))}
        </div>
        <div className="card">
          <h2 style={{ marginBottom: 10 }}>Retirados recentemente</h2>
          {!retiradas.length ? <div className="vazio">Nenhuma retirada ainda.</div> : (
            <table>
              <thead><tr><th>Pedido</th><th>Cliente</th><th className="num">Qtd</th><th>Retirado</th><th></th></tr></thead>
              <tbody>{retiradas.map((c) => (
                <tr key={c.id}><td className="mono">{c.pedido_numero || '—'}</td><td>{c.cliente || '—'}</td><td className="num">{c.qtd || '?'}</td>
                  <td title={c.retirado_ref}>{fmtDataHora(c.retirado_em)}</td><td><BotaoReimprimir c={c} curto /></td></tr>
              ))}</tbody>
            </table>
          )}
        </div>
      </div>
      {aviso && <AvisoChegada pedido={aviso.pedido} onClose={() => setAviso(null)} />}
    </div>
  )
}

// Quadro da Bipagem: o que o recebimento avisou que chegou e ainda não foi retirado.
// Reimprime a etiqueta da Zebra deste recebimento (sai na mesma impressora em alguns segundos).
function BotaoReimprimir({ c, curto }) {
  const { user } = useApp()
  const [estado, setEstado] = useState('')
  const pedir = async () => {
    setEstado('…')
    try { await reimprimirEtiquetaChegada(user, c); setEstado('✓ enviada') } catch (er) { setEstado(''); avisar('Não foi possível pedir a reimpressão: ' + er.message) }
    setTimeout(() => setEstado(''), 6000)
  }
  return <button className="btn peq" disabled={!!estado} onClick={pedir} title="Imprime de novo a etiqueta deste recebimento na Zebra">
    {estado ? (estado === '…' ? '⏳' : estado) : (curto ? '🖨 Reimprimir' : '🖨 Reimprimir etiqueta')}</button>
}

export function ParaRetirar({ chegadas, onBipar, onRetirei }) {
  if (!chegadas.length) return null
  return (
    <div className="card" style={{ borderLeft: '4px solid var(--accent)' }}>
      <h2 style={{ marginBottom: 10 }}>📦 No recebimento <small>· disponível para retirada ({chegadas.length})</small></h2>
      {chegadas.map((c) => (
        <div key={c.id} className="alerta info" style={{ background: 'var(--card)' }}>
          <div>
            <b className="mono">{c.pedido_numero || 'Sem pedido'}</b> · {c.cliente || 'cliente não identificado'} · <b>{c.qtd || '?'} equipamento(s)</b>
            {c.via === 'bipagem' && <span className="badge b-ok" style={{ marginLeft: 6 }}>IDs já bipados no recebimento</span>}
            {c.observacao && <div style={{ fontSize: 13 }}>{c.observacao}</div>}
            <div className="muted" style={{ fontSize: 13 }}>
              Chegou há {tempoDesde(c.criado_em)} · {c.via === 'bipagem'
                ? 'as peças já deram entrada: retire e clique em Retirei (sai sozinho ao começar a análise)'
                : c.pedido_id ? 'o aviso sai sozinho ao bipar a primeira peça' : 'sem pedido: ao retirar, clique em Retirei'}
            </div>
          </div>
          <div className="acoes">
            {c.pedido_id && c.via !== 'bipagem' && <button className="btn primario peq" onClick={() => onBipar(c)}>Bipar este pedido</button>}
            <button className="btn peq" onClick={() => onRetirei(c)}>Retirei</button>
          </div>
        </div>
      ))}
    </div>
  )
}
