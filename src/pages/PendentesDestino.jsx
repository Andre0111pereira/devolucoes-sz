import React, { useState } from 'react'
import { useApp } from '../contexto.jsx'
import { DetalhePedido, abrirLaudo } from '../componentes.jsx'
import { DetalheLoteSc, resumoTotais } from './LotesSc.jsx'
import { ResolverSC, Tratativa } from './PainelSuporte.jsx'
import { diasEntre, fmtData, fmtDataHora, normalizarId } from '../lib/regras.js'

// Tudo que está esperando o Suporte decidir o destino, numa lista só, do mais antigo para o mais novo.
// Abaixo, o que já foi decidido e está com o Laboratório (só para acompanhar).

function Dias({ desde, limite }) {
  const d = diasEntre(desde) ?? 0
  return <span className={'badge ' + (d > limite ? 'b-bad' : d >= Math.ceil(limite / 2) ? 'b-warn' : 'b-neutro')}>{d === 0 ? 'hoje' : `${d} ${d === 1 ? 'dia' : 'dias'}`}</span>
}

export default function PendentesDestino() {
  const { dados } = useApp()
  const lim = dados.cfg.dias_alerta_parado
  const [filtro, setFiltro] = useState('todos')
  const [busca, setBusca] = useState('')
  const [lote, setLote] = useState(null)
  const [sc, setSc] = useState(null)
  const [tratar, setTratar] = useState(null)
  const [pedido, setPedido] = useState(null)

  const pecasDoLote = (l) => dados.pecas.filter((p) => p.lote_sc_id === l.id)
  const pecasDoPedido = (p) => dados.pecas.filter((x) => x.pedido_id === p.id)

  const itens = [
    ...dados.lotesSc.filter((l) => l.status === 'Aguardando Suporte').map((l) => ({
      id: 'l' + l.id, tipo: 'lote', rotulo: 'Recebimento sem pedido', cor: 'b-bad', numero: l.numero,
      cliente: l.cliente, desde: l.concluido_em || l.criado_em,
      oque: `${pecasDoLote(l).length} peça(s) · ${resumoTotais(pecasDoLote(l))}${l.recebimento_via ? ` · via ${l.recebimento_via}` : ''}`,
      obs: l.observacao, ids: pecasDoLote(l).map((p) => p.serial),
      botao: 'Definir destino', abrir: () => setLote(l),
    })),
    ...dados.semConhecimento.filter((s) => s.status === 'Aberto').map((s) => ({
      id: 's' + s.id, tipo: 'sc', rotulo: 'Peça sem conhecimento', cor: 'b-bad', numero: s.serial,
      cliente: s.cliente, desde: s.bipado_em,
      oque: `1 peça · ${s.modelo} · bipada por ${s.bipado_por_nome}`, ids: [s.serial],
      botao: 'Resolver', abrir: () => setSc(s),
    })),
    ...dados.pedidos.filter((p) => p.status === 'Análise concluída').map((p) => {
      const ps = pecasDoPedido(p)
      const boas = ps.filter((x) => x.status === 'Boa').length
      const ruins = ps.filter((x) => x.status === 'Ruim').length
      return {
        id: 'p' + p.id, tipo: 'tratativa', rotulo: 'Tratativa com o cliente', cor: 'b-warn', numero: p.numero,
        cliente: p.cliente, desde: p.concluido_em,
        oque: `Análise concluída · ${boas} sem anomalia · ${ruins} com defeito`, ids: ps.map((x) => x.serial),
        laudo: p.laudo_path && (() => abrirLaudo(p.laudo_path, p.numero, p.id)),
        botao: 'Registrar tratativa', abrir: () => setTratar(p), ver: () => setPedido(p),
      }
    }),
  ].sort((a, b) => String(a.desde).localeCompare(String(b.desde)))

  const b = normalizarId(busca).toLowerCase()
  const lista = itens.filter((i) => (filtro === 'todos' || i.tipo === filtro) &&
    (!b || i.numero.toLowerCase().includes(b) || (i.cliente || '').toLowerCase().includes(b) || i.ids.some((s) => s.toLowerCase().includes(b))))
  const conta = (t) => itens.filter((i) => i.tipo === t).length
  const atrasados = itens.filter((i) => (diasEntre(i.desde) ?? 0) > lim).length

  // Já decidido pelo Suporte, aguardando o Laboratório fazer
  const comLab = [
    ...dados.pedidos.filter((p) => p.status === 'Aguardando destinação').map((p) => ({
      id: 'p' + p.id, numero: p.numero, cliente: p.cliente, desde: p.tratativa_em,
      oque: `Destino final de ${pecasDoPedido(p).filter((x) => x.status === 'Boa' || x.status === 'Ruim').length} peça(s)`, ver: () => setPedido(p),
    })),
    ...dados.semConhecimento.filter((s) => s.status === 'Aguardando laboratório').map((s) => ({
      id: 's' + s.id, numero: s.serial, cliente: s.cliente, desde: s.resolvido_em, oque: s.destino,
    })),
  ].sort((a, b) => String(a.desde).localeCompare(String(b.desde)))

  const Seg = ({ v, children }) => <button type="button" className={filtro === v ? 'on' : ''} onClick={() => setFiltro(v)}>{children}</button>

  return (
    <>
      <div className="grid g4" style={{ marginBottom: 16 }}>
        <div className="kpi destaque"><div className="rot">Esperando o Suporte</div><div className="val">{itens.length}</div>
          <div className="det">{atrasados ? <b style={{ color: 'var(--bad)' }}>{atrasados} há mais de {lim} dias</b> : 'nenhum atrasado'}</div></div>
        <div className="kpi clicavel" onClick={() => setFiltro('lote')}><div className="rot">Recebimentos sem pedido</div><div className="val">{conta('lote')}</div><div className="det">caixas que chegaram sem aviso</div></div>
        <div className="kpi clicavel" onClick={() => setFiltro('sc')}><div className="rot">Peças sem conhecimento</div><div className="val">{conta('sc')}</div><div className="det">IDs avulsos sem pedido</div></div>
        <div className="kpi clicavel" onClick={() => setFiltro('tratativa')}><div className="rot">Tratativa com o cliente</div><div className="val">{conta('tratativa')}</div><div className="det">laudo pronto, falta decidir</div></div>
      </div>

      <div className="card">
        <div className="linha-titulo" style={{ flexWrap: 'wrap', gap: 10 }}>
          <h2>Pendentes de destinação <small>· do mais antigo para o mais novo</small></h2>
          <div className="dir" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <div className="seg">
              <Seg v="todos">Todos ({itens.length})</Seg>
              <Seg v="lote">Sem pedido ({conta('lote')})</Seg>
              <Seg v="sc">Sem conhecimento ({conta('sc')})</Seg>
              <Seg v="tratativa">Tratativa ({conta('tratativa')})</Seg>
            </div>
            <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar pedido, cliente ou ID…" style={{ width: 240 }} aria-label="Buscar" />
          </div>
        </div>
        {!lista.length ? <div className="vazio">{itens.length ? 'Nada encontrado com esse filtro.' : 'Nada pendente. Tudo que chegar sem destino aparece aqui.'}</div> : (
          <div className="tabela-rolagem">
            <table>
              <thead><tr><th>Parado</th><th>Tipo</th><th>Número / ID</th><th>Cliente</th><th>O que é</th><th>Desde</th><th></th></tr></thead>
              <tbody>{lista.map((i) => (
                <tr key={i.id}>
                  <td><Dias desde={i.desde} limite={lim} /></td>
                  <td><span className={'badge ' + i.cor}>{i.rotulo}</span></td>
                  <td className="mono">{i.ver ? <a href="#" onClick={(e) => { e.preventDefault(); i.ver() }}>{i.numero}</a> : i.numero}</td>
                  <td>{i.cliente || <span className="muted">não identificado</span>}</td>
                  <td>{i.oque}{i.obs && <div className="muted" style={{ fontSize: 12.5 }}>{i.obs}</div>}</td>
                  <td>{fmtData(i.desde)}</td>
                  <td className="num" style={{ whiteSpace: 'nowrap' }}>
                    {i.laudo && <button className="btn peq laranja" style={{ marginRight: 6 }} onClick={i.laudo}>📄 Laudo</button>}
                    <button className="btn peq primario" onClick={i.abrir}>{i.botao}</button>
                  </td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <h2>Já decidido · com o Laboratório <small>· só para acompanhar: o Laboratório dá o destino físico</small></h2>
        {!comLab.length ? <div className="vazio">Nada com o Laboratório agora.</div> : (
          <div className="tabela-rolagem" style={{ maxHeight: 300 }}>
            <table>
              <thead><tr><th>Há</th><th>Número / ID</th><th>Cliente</th><th>O que o Laboratório vai fazer</th><th>Decidido em</th></tr></thead>
              <tbody>{comLab.map((i) => (
                <tr key={i.id}>
                  <td><Dias desde={i.desde} limite={lim} /></td>
                  <td className="mono">{i.ver ? <a href="#" onClick={(e) => { e.preventDefault(); i.ver() }}>{i.numero}</a> : i.numero}</td>
                  <td>{i.cliente || <span className="muted">—</span>}</td>
                  <td>{i.oque}</td>
                  <td>{fmtDataHora(i.desde)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </div>

      {lote && <DetalheLoteSc lote={lote} onClose={() => setLote(null)} />}
      {sc && <ResolverSC reg={sc} onClose={() => setSc(null)} />}
      {tratar && <Tratativa pedido={tratar} onClose={() => setTratar(null)} />}
      {pedido && <DetalhePedido pedido={pedido} onClose={() => setPedido(null)} />}
    </>
  )
}
