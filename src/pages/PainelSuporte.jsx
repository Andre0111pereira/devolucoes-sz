import React, { useState } from 'react'
import { useApp } from '../contexto.jsx'
import { Badge, DetalhePedido, DiasParado, Modal, abrirLaudo, mostrarLaudo } from '../componentes.jsx'
import { gerarLaudo, resolverSemConhecimento } from '../lib/api.js'
import { BadgeLote, DetalheLoteSc, resumoTotais } from './LotesSc.jsx'
import { STATUS, aguardandoIds, diasParado, fmtData, fmtDataHora, textoEsperada, textoNf } from '../lib/regras.js'

function ResolverSC({ reg, onClose }) {
  const { user, dados, recarregar } = useApp()
  const [cliente, setCliente] = useState('')
  const [destino, setDestino] = useState('')
  return (
    <Modal titulo={`Peça sem conhecimento · ${reg.serial}`} onClose={onClose} largura={560}>
      <p className="muted">Bipada em {fmtDataHora(reg.bipado_em)} por {reg.bipado_por_nome} · modelo {reg.modelo}</p>
      <div className="grid">
        <label className="campo">Cliente identificado
          <input type="text" list="cli-sc" value={cliente} onChange={(e) => setCliente(e.target.value)} autoFocus />
          <datalist id="cli-sc">{dados.clientes.map((c) => <option key={c.id} value={c.nome} />)}</datalist>
        </label>
        <label className="campo">Destino definido
          <input type="text" value={destino} onChange={(e) => setDestino(e.target.value)} placeholder="Ex.: incluir em novo pedido de devolução, devolver ao cliente…" />
        </label>
        <div><button className="btn primario" disabled={!cliente || !destino} onClick={async () => {
          await resolverSemConhecimento(user, reg.id, { cliente, destino }); recarregar(); onClose()
        }}>Marcar como resolvido</button></div>
      </div>
    </Modal>
  )
}

export default function PainelSuporte({ irPara }) {
  const { dados, user, recarregar } = useApp()
  const [aberto, setAberto] = useState(null)
  const [sc, setSc] = useState(null)
  const [loteAberto, setLoteAberto] = useState(null)
  const [filtro, setFiltro] = useState('abertos')
  const [busca, setBusca] = useState('')
  const lim = dados.cfg.dias_alerta_parado

  const lotesAguardando = dados.lotesSc.filter((l) => l.status === 'Aguardando Suporte')
  const pecasDoLote = (l) => dados.pecas.filter((p) => p.lote_sc_id === l.id)
  const scAbertos = dados.semConhecimento.filter((s) => s.status === 'Aberto').sort((a, b) => b.bipado_em.localeCompare(a.bipado_em))
  const parados = dados.pedidos.filter((p) => p.status === 'Pendente de chegada' && diasParado(p) > lim)
  const concluidos = dados.pedidos.filter((p) => p.status === 'Análise concluída').sort((a, b) => String(b.concluido_em).localeCompare(String(a.concluido_em)))
  const abertos = dados.pedidos.filter((p) => p.status !== 'Análise concluída')

  const b = busca.trim().toLowerCase()
  const lista = dados.pedidos.filter((p) =>
    (filtro === 'todos' || (filtro === 'abertos' ? p.status !== 'Análise concluída' : p.status === filtro)) &&
    (!b || p.numero.toLowerCase().includes(b) || p.cliente.toLowerCase().includes(b) ||
      dados.pecas.some((x) => x.pedido_id === p.id && x.serial.toLowerCase().includes(b))))

  return (
    <>
      <div className="grid g4" style={{ marginBottom: 16 }}>
        <div className="kpi destaque"><div className="rot">Pedidos em aberto</div><div className="val">{abertos.length}</div>
          <div className="det">{abertos.reduce((s, p) => s + p.qtd_esperada - p.qtd_recebida, 0)} peças ainda não chegaram</div></div>
        <div className="kpi"><div className="rot">Aguardando chegada</div><div className="val">{dados.pedidos.filter((p) => p.status === 'Pendente de chegada').length}</div>
          <div className="det">{parados.length} parado(s) há mais de {lim} dias</div></div>
        <div className="kpi"><div className="rot">Análises concluídas</div><div className="val">{concluidos.length}</div>
          <div className="det">com laudo anexado</div></div>
        <div className="kpi"><div className="rot">Sem conhecimento</div><div className="val" style={{ color: scAbertos.length + lotesAguardando.length ? 'var(--bad)' : undefined }}>{scAbertos.length + lotesAguardando.length}</div>
          <div className="det">{scAbertos.length} peça(s) avulsa(s) · {lotesAguardando.length} recebimento(s) sem pedido</div></div>
      </div>

      {(scAbertos.length > 0 || parados.length > 0 || lotesAguardando.length > 0) && (
        <div className="card">
          <h2 style={{ marginBottom: 10 }}>Alertas</h2>
          {lotesAguardando.map((l) => (
            <div key={l.id} className="alerta bad">
              <div><b>Recebimento sem pedido:</b> <span className="mono">{l.numero}</span>{l.processo_externo ? ` (processo ${l.processo_externo})` : ''} · <b>{l.cliente || 'cliente não identificado'}</b> ·
                {' '}{pecasDoLote(l).length} peça(s) ({resumoTotais(pecasDoLote(l))}) · chegada {fmtData(l.data_chegada)}{l.recebimento_via ? ` via ${l.recebimento_via}` : ''}. Defina o destino.</div>
              <div className="acoes"><button className="btn peq" onClick={() => setLoteAberto(l)}>Definir destino</button></div>
            </div>
          ))}
          {scAbertos.map((s) => (
            <div key={s.id} className="alerta bad">
              <div><b>Peça sem conhecimento:</b> <span className="mono">{s.serial}</span> ({s.modelo}) bipada em {fmtDataHora(s.bipado_em)} por {s.bipado_por_nome}. Identifique o cliente e defina o destino.</div>
              <div className="acoes"><button className="btn peq" onClick={() => setSc(s)}>Resolver</button></div>
            </div>
          ))}
          {parados.map((p) => (
            <div key={p.id} className="alerta warn">
              <div><b>Pedido parado:</b> <span className="mono">{p.numero}</span> · {p.cliente} aguarda chegada há <b>{diasParado(p)} dias</b> (limite {lim}). Cobrar o cliente.
                {(p.contato_nome || p.contato_telefone) && <> Contato: <b>{[p.contato_nome, p.contato_telefone].filter(Boolean).join(' · ')}</b>.</>}
                {p.envio_rastreio ? <> Rastreio: <span className="mono">{p.envio_rastreio}</span>.</> : <> Sem código de rastreio.</>}</div>
              <div className="acoes"><button className="btn peq" onClick={() => setAberto(p)}>Ver</button></div>
            </div>
          ))}
        </div>
      )}

      <div className="card">
        <div className="linha-titulo">
          <h2>Análise concluída <small>· para dar andamento com o cliente</small></h2>
        </div>
        {!concluidos.length ? <div className="vazio">Nenhuma análise concluída ainda.</div> : (
          <div className="tabela-rolagem" style={{ maxHeight: 300 }}>
            <table>
              <thead><tr><th>Pedido</th><th>Cliente</th><th>Concluído em</th><th>Analista</th><th className="num">Boas</th><th className="num">Ruins</th><th>Laudo</th></tr></thead>
              <tbody>
                {concluidos.map((p) => {
                  const ps = dados.pecas.filter((x) => x.pedido_id === p.id)
                  return (
                    <tr key={p.id} className="clicavel" onClick={() => setAberto(p)}>
                      <td className="mono">{p.numero}</td><td>{p.cliente}</td><td>{fmtDataHora(p.concluido_em)}</td><td>{p.analista_nome}</td>
                      <td className="num">{ps.filter((x) => x.status === 'Boa').length}</td>
                      <td className="num">{ps.filter((x) => x.status === 'Ruim').length}</td>
                      <td>{p.laudo_path
                        ? <button className="btn peq laranja" onClick={(e) => { e.stopPropagation(); abrirLaudo(p.laudo_path, p.numero, p.id) }}>📄 Ver laudo</button>
                        : <button className="btn peq" onClick={async (e) => { e.stopPropagation(); const b = await gerarLaudo(user, p.id); recarregar(); mostrarLaudo(b, p.numero, p.id) }}>Gerar laudo</button>}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {dados.lotesSc.length > 0 && (
        <div className="card">
          <h2 style={{ marginBottom: 10 }}>Recebimentos sem pedido <small>· caixas que chegaram sem pedido aberto</small></h2>
          <div className="tabela-rolagem" style={{ maxHeight: 260 }}>
            <table>
              <thead><tr><th>Recebimento</th><th>Processo</th><th>Cliente</th><th>Chegada</th><th className="num">Peças</th><th>Status</th><th>Pedido gerado</th></tr></thead>
              <tbody>{dados.lotesSc.map((l) => (
                <tr key={l.id} className="clicavel" onClick={() => setLoteAberto(l)}>
                  <td className="mono">{l.numero}</td><td>{l.processo_externo || '—'}</td><td>{l.cliente || <span className="muted">não identificado</span>}</td>
                  <td>{fmtData(l.data_chegada)}</td><td className="num">{pecasDoLote(l).length}</td><td><BadgeLote s={l.status} /></td><td className="mono">{l.pedido_numero || '—'}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </div>
      )}

      <div className="card">
        <div className="linha-titulo">
          <h2>Pedidos <small>· status em tempo real</small></h2>
          <div className="dir">
            <input type="text" placeholder="Buscar pedido, cliente ou ID…" value={busca} onChange={(e) => setBusca(e.target.value)} style={{ width: 260 }} />
            <select value={filtro} onChange={(e) => setFiltro(e.target.value)} style={{ width: 200 }}>
              <option value="abertos">Em aberto</option><option value="todos">Todos</option>
              {STATUS.map((s) => <option key={s}>{s}</option>)}
            </select>
            <button className="btn laranja" onClick={() => irPara('abrir')}>+ Abrir pedido</button>
          </div>
        </div>
        <div className="tabela-rolagem">
          <table>
            <thead><tr><th>Pedido</th><th>Tipo</th><th>Cliente</th><th>Abertura</th><th>Aberto por</th><th>Status</th><th>NF</th><th className="num">Esperada</th><th className="num">Recebida</th><th>Parado</th></tr></thead>
            <tbody>
              {lista.map((p) => (
                <tr key={p.id} className="clicavel" onClick={() => setAberto(p)}>
                  <td className="mono">{p.numero}</td><td>{p.tipo === 'DEV' ? 'Devolução' : 'Assistência'}</td><td>{p.cliente}</td>
                  <td>{fmtData(p.criado_em)}</td><td>{p.criado_por_nome}</td><td><Badge s={p.status} />{aguardandoIds(p) && <div><span className="badge b-warn" style={{ marginTop: 3 }}>IDs na chegada</span></div>}</td>
                  <td><span className={'badge ' + (p.nf_situacao === 'Com NF' ? 'b-ok' : p.nf_situacao === 'Sem NF' ? 'b-neutro' : 'b-warn')}>{textoNf(p)}</span></td>
                  <td className="num">{textoEsperada(p)}</td><td className="num">{p.qtd_recebida}</td><td><DiasParado pedido={p} limite={lim} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          {!lista.length && <div className="vazio">Nenhum pedido encontrado.</div>}
        </div>
      </div>
      {aberto && <DetalhePedido pedido={aberto} onClose={() => setAberto(null)} />}
      {sc && <ResolverSC reg={sc} onClose={() => setSc(null)} />}
      {loteAberto && <DetalheLoteSc lote={loteAberto} onClose={() => setLoteAberto(null)} />}
    </>
  )
}
