import React, { useState } from 'react'
import { useApp } from '../contexto.jsx'
import { Badge, DetalhePedido, DiasParado } from '../componentes.jsx'
import { STATUS, aguardandoIds, fmtDataHora, textoEsperada, textoNf, totaisPorModelo } from '../lib/regras.js'

// Pedidos lançados pelo Suporte, vistos pelo Laboratório: o que vai chegar,
// o que o cliente relatou, como está vindo e os anexos (fotos e vídeos).
const NOVO_HORAS = 24
const ehNovo = (p) => p.criado_em && Date.now() - new Date(p.criado_em).getTime() < NOVO_HORAS * 3600 * 1000

export default function PedidosLab() {
  const { dados } = useApp()
  const [filtro, setFiltro] = useState('chegar')
  const [busca, setBusca] = useState('')
  const [aberto, setAberto] = useState(null)
  const lim = dados.cfg.dias_alerta_parado

  const pecasDe = {}
  for (const x of dados.pecas) if (x.pedido_id) (pecasDe[x.pedido_id] ||= []).push(x)

  const aguardando = dados.pedidos.filter((p) => p.status === 'Pendente de chegada' || p.status === 'Recebido parcial')
  const aCaminho = aguardando.reduce((s, p) => s + Math.max(0, (Number(p.qtd_esperada) || 0) - (Number(p.qtd_recebida) || 0)), 0)
  const semIds = aguardando.filter(aguardandoIds).length
  const novos = dados.pedidos.filter(ehNovo).length

  const b = busca.trim().toLowerCase()
  const lista = dados.pedidos
    .filter((p) =>
      (filtro === 'todos' || (filtro === 'abertos' ? p.status !== 'Análise concluída' : filtro === 'novos' ? ehNovo(p) : filtro === 'chegar' ? aguardando.includes(p) : p.status === filtro)) &&
      (!b || p.numero.toLowerCase().includes(b) || p.cliente.toLowerCase().includes(b) ||
        String(p.problema_reportado || '').toLowerCase().includes(b) ||
        (pecasDe[p.id] || []).some((x) => x.serial.toLowerCase().includes(b))))
    .sort((x, y) => String(y.criado_em).localeCompare(String(x.criado_em)))

  return (
    <>
      <div className="grid g4" style={{ marginBottom: 16 }}>
        <div className="kpi destaque"><div className="rot">Para chegar</div><div className="val">{aguardando.length}</div>
          <div className="det">pedido(s) aguardando as peças</div></div>
        <div className="kpi"><div className="rot">Peças a caminho</div><div className="val">{aCaminho}</div>
          <div className="det">{semIds ? `+ ${semIds} pedido(s) com IDs a identificar na chegada` : 'informadas pelo Suporte'}</div></div>
        <div className="kpi"><div className="rot">Lançados nas últimas 24h</div><div className="val">{novos}</div>
          <div className="det">pedidos novos do Suporte</div></div>
        <div className="kpi"><div className="rot">Com vídeo ou foto</div>
          <div className="val">{aguardando.filter((p) => (p.anexos || []).length).length}</div>
          <div className="det">entre os que vão chegar</div></div>
      </div>

      <div className="card">
        <div className="linha-titulo">
          <h2>Pedidos lançados pelo Suporte <small>· clique para ver os IDs, o relato do cliente e os anexos</small></h2>
          <div className="dir">
            <input type="text" placeholder="Buscar pedido, cliente, ID ou problema…" value={busca} onChange={(e) => setBusca(e.target.value)} style={{ width: 280 }} />
            <select value={filtro} onChange={(e) => setFiltro(e.target.value)} style={{ width: 210 }}>
              <option value="chegar">Para chegar</option>
              <option value="novos">Lançados nas últimas 24h</option>
              <option value="abertos">Em aberto</option>
              <option value="todos">Todos</option>
              {STATUS.map((s) => <option key={s}>{s}</option>)}
            </select>
          </div>
        </div>
        <div className="tabela-rolagem">
          <table>
            <thead><tr><th>Pedido</th><th>Tipo</th><th>Cliente</th><th>Lançado em</th><th>Problema reportado</th><th>Peças</th><th>Envio</th><th>NF</th><th>Anexos</th><th>Status</th><th>Parado</th></tr></thead>
            <tbody>
              {lista.map((p) => {
                const ps = pecasDe[p.id] || []
                const anexos = p.anexos || []
                const videos = anexos.filter((a) => a.tipo?.startsWith('video/')).length
                return (
                  <tr key={p.id} className="clicavel" onClick={() => setAberto(p)}>
                    <td className="mono" style={{ whiteSpace: 'nowrap' }}>{p.numero}{ehNovo(p) && <div><span className="badge b-info" style={{ marginTop: 3 }}>Novo</span></div>}</td>
                    <td>{p.tipo === 'DEV' ? 'Devolução' : 'Assistência'}</td>
                    <td>{p.cliente}</td>
                    <td>{fmtDataHora(p.criado_em)}</td>
                    <td style={{ maxWidth: 260 }}><div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={p.problema_reportado || ''}>{p.problema_reportado || <span className="muted">—</span>}</div></td>
                    <td>
                      <b>{p.qtd_recebida}/{textoEsperada(p)}</b> <span className="muted">recebidas</span>
                      {aguardandoIds(p)
                        ? <div><span className="badge b-warn" style={{ marginTop: 3 }}>IDs na chegada</span></div>
                        : <div className="muted" style={{ fontSize: 12 }}>{totaisPorModelo(ps).map(([m, n]) => `${n} ${m}`).join(' · ')}</div>}
                    </td>
                    <td>{p.envio_forma || <span className="muted">—</span>}{p.envio_rastreio && <div className="mono" style={{ fontSize: 12 }}>{p.envio_rastreio}</div>}</td>
                    <td><span className={'badge ' + (p.nf_situacao === 'Com NF' ? 'b-ok' : p.nf_situacao === 'Sem NF' ? 'b-neutro' : 'b-warn')}>{textoNf(p)}</span></td>
                    <td>{anexos.length ? <span className="badge b-info">{videos ? `🎬 ${videos}` : ''}{videos && anexos.length > videos ? ' · ' : ''}{anexos.length > videos ? `📎 ${anexos.length - videos}` : ''}</span> : <span className="muted">—</span>}</td>
                    <td><Badge s={p.status} /></td>
                    <td><DiasParado pedido={p} limite={lim} /></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {!lista.length && <div className="vazio">Nenhum pedido encontrado.</div>}
        </div>
      </div>
      {aberto && <DetalhePedido pedido={aberto} onClose={() => setAberto(null)} />}
    </>
  )
}
