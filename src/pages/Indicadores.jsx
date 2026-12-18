import React, { useMemo, useState } from 'react'
import { useApp } from '../contexto.jsx'
import { nomeTratativa, STATUS, baixarCsv, fmtData, fmtDataHora } from '../lib/regras.js'

const dia = (d) => d.toISOString().slice(0, 10)
const media = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null)
const horasEntre = (a, b) => (a && b ? (new Date(b) - new Date(a)) / 3600000 : null)
const fmtTempo = (h) => (h == null ? '—' : h < 48 ? `${h.toFixed(1)} h` : `${(h / 24).toFixed(1)} dias`)

function Barras({ itens, sufixo = '' }) {
  if (!itens.length) return <div className="vazio">Sem dados no período.</div>
  const max = Math.max(...itens.map((i) => i[1]))
  return (
    <div className="barras">
      {itens.slice(0, 12).map(([nome, v]) => (
        <div key={nome} className="barra">
          <span className="nome" title={nome}>{nome}</span>
          <div className="trilho"><div className="preench" style={{ width: `${(v / max) * 100}%` }} /></div>
          <span className="num" style={{ textAlign: 'right' }}>{v}{sufixo}</span>
        </div>
      ))}
    </div>
  )
}

const contar = (arr, f) => {
  const m = {}
  for (const x of arr) { const k = f(x); if (k) m[k] = (m[k] || 0) + 1 }
  return Object.entries(m).sort((a, b) => b[1] - a[1])
}

export default function Indicadores() {
  const { dados } = useApp()
  const hoje = new Date()
  const [de, setDe] = useState(dia(new Date(hoje.getFullYear(), hoje.getMonth() - 2, 1)))
  const [ate, setAte] = useState(dia(hoje))
  const [cliente, setCliente] = useState('')
  const [status, setStatus] = useState('')

  const f = useMemo(() => {
    const noPeriodo = (d) => d && d.slice(0, 10) >= de && d.slice(0, 10) <= ate
    const pedidos = dados.pedidos.filter((p) => noPeriodo(p.criado_em) && (!cliente || p.cliente === cliente) && (!status || p.status === status))
    const ids = new Set(pedidos.map((p) => p.id))
    const pecas = dados.pecas.filter((p) => ids.has(p.pedido_id))
    const sc = dados.semConhecimento.filter((s) => noPeriodo(s.bipado_em))
    const lotes = dados.lotesSc.filter((l) => noPeriodo(l.criado_em))
    const atds = (dados.atendimentos || []).filter((a) => noPeriodo(a.criado_em) && (!cliente || a.cliente === cliente))
    return { pedidos, pecas, sc, lotes, atds }
  }, [dados, de, ate, cliente, status])

  const boas = f.pecas.filter((p) => p.status === 'Boa').length
  const ruins = f.pecas.filter((p) => p.status === 'Ruim').length
  const taxa = boas + ruins ? (boas / (boas + ruins)) * 100 : null
  const tChegada = media(f.pedidos.map((p) => horasEntre(p.criado_em, p.recebido_em)).filter((x) => x != null))
  const tAnalise = media(f.pedidos.map((p) => horasEntre(p.recebido_em, p.concluido_em)).filter((x) => x != null))
  const tTotal = media(f.pedidos.map((p) => horasEntre(p.criado_em, p.concluido_em)).filter((x) => x != null))
  const pedNum = Object.fromEntries(dados.pedidos.map((p) => [p.id, p]))

  const porCliente = contar(f.pecas, (p) => pedNum[p.pedido_id]?.cliente)
  const porModelo = contar(f.pecas, (p) => p.modelo)
  const porDefeito = contar(f.pecas.filter((p) => p.status === 'Ruim').flatMap((p) => (p.defeitos?.length ? p.defeitos : [p.problema?.trim()]).map((d) => ({ d }))), (x) => x.d)
  const reaprovModelo = porModelo.map(([m]) => {
    const ps = f.pecas.filter((p) => p.modelo === m)
    const b = ps.filter((p) => p.status === 'Boa').length, r = ps.filter((p) => p.status === 'Ruim').length
    return [m, b + r ? Math.round((b / (b + r)) * 100) : 0]
  }).filter(([m]) => f.pecas.some((p) => p.modelo === m && (p.status === 'Boa' || p.status === 'Ruim')))

  // Atendimentos (tickets do Suporte)
  const tPrimeiro = media(f.atds.map((a) => horasEntre(a.criado_em, a.primeira_resposta_em)).filter((x) => x != null))
  const atdComPedido = f.atds.filter((a) => dados.pedidos.some((p) => p.atendimento_id === a.id))
  const atdResolvidosSemPedido = f.atds.filter((a) => a.status === 'Resolvido' && !atdComPedido.includes(a))
  const atdFechados = atdResolvidosSemPedido.length + atdComPedido.length
  const taxaSemPedido = atdFechados ? (atdResolvidosSemPedido.length / atdFechados) * 100 : null
  const porCategoria = contar(f.atds, (a) => a.categoria)
  const porCanal = contar(f.atds, (a) => a.canal)

  const sufixo = `${de}_a_${ate}`
  const exportar = {
    pedidos: () => baixarCsv(`pedidos_${sufixo}.csv`, f.pedidos.map((p) => ({
      Pedido: p.numero, Tipo: p.tipo === 'DEV' ? 'Devolução' : 'Assistência', Cliente: p.cliente, Retornavel: p.retornavel ? 'Sim' : 'Não',
      Status: p.status, Problema_reportado: p.problema_reportado || '', Esperadas: p.qtd_esperada, Recebidas: p.qtd_recebida, Aberto_em: fmtDataHora(p.criado_em), Aberto_por: p.criado_por_nome,
      Contato: p.contato_nome || '', Telefone: p.contato_telefone || '',
      Forma_envio: p.envio_forma || '',
      IDs_na_chegada: p.ids_na_chegada ? 'Sim' : 'Não', Qtd_estimada: p.qtd_estimada || '', Parou_em: fmtData(p.parou_em) === '—' ? '' : fmtData(p.parou_em), Anexos: (p.anexos || []).length,
      Recebido_em: fmtDataHora(p.recebido_em), Concluido_em: fmtDataHora(p.concluido_em), Analista: p.analista_nome || '',
    }))),
    pecas: () => baixarCsv(`pecas_${sufixo}.csv`, f.pecas.map((p) => ({
      ID: p.serial, Modelo: p.modelo, Pedido: pedNum[p.pedido_id]?.numero, Cliente: pedNum[p.pedido_id]?.cliente, Status: p.status,
      Problema_reportado: p.problema_reportado || '', Recebida_em: fmtDataHora(p.recebido_em), Recebida_por: p.recebido_por_nome || '', Garantia: p.garantia || '',
    }))),
    analises: () => baixarCsv(`analises_${sufixo}.csv`, f.pecas.filter((p) => p.analisado_em).map((p) => ({
      ID: p.serial, Modelo: p.modelo, Pedido: pedNum[p.pedido_id]?.numero, Cliente: pedNum[p.pedido_id]?.cliente, Resultado: p.status,
      Problema_reportado: p.problema_reportado || '', Problema_identificado: p.problema || '', Testes: (p.testes || []).join(', '), Causa_provavel: p.causa || '',
      Garantia_cobertura: p.garantia_cobertura || '', Garantia_motivo: p.garantia_motivo || '', Tratativa: nomeTratativa(p.tratativa), Destinacao: p.destino_final || p.destinacao || '', Deposito: p.deposito || '', Garantia: p.garantia || '',
      Analisada_em: fmtDataHora(p.analisado_em), Analisada_por: p.analisado_por_nome || '', Suntech: p.suntech_resultado || '',
    }))),
    indicadores: () => baixarCsv(`indicadores_${sufixo}.csv`, [
      { Indicador: 'Pedidos', Valor: f.pedidos.length },
      { Indicador: 'Peças', Valor: f.pecas.length },
      { Indicador: 'Peças boas', Valor: boas }, { Indicador: 'Peças ruins', Valor: ruins },
      { Indicador: 'Taxa de reaproveitamento (%)', Valor: taxa == null ? '' : taxa.toFixed(1).replace('.', ',') },
      { Indicador: 'Tempo médio abertura→chegada (h)', Valor: tChegada?.toFixed(1).replace('.', ',') ?? '' },
      { Indicador: 'Tempo médio chegada→conclusão (h)', Valor: tAnalise?.toFixed(1).replace('.', ',') ?? '' },
      { Indicador: 'Tempo médio abertura→conclusão (h)', Valor: tTotal?.toFixed(1).replace('.', ',') ?? '' },
      { Indicador: 'Registros sem conhecimento', Valor: f.sc.length },
      ...porCliente.map(([k, v]) => ({ Indicador: `Peças · cliente · ${k}`, Valor: v })),
      ...porModelo.map(([k, v]) => ({ Indicador: `Peças · modelo · ${k}`, Valor: v })),
      ...porDefeito.map(([k, v]) => ({ Indicador: `Defeito · ${k}`, Valor: v })),
    ]),
    atendimentos: () => baixarCsv(`atendimentos_${sufixo}.csv`, f.atds.map((a) => ({
      Atendimento: a.numero, Cliente: a.cliente, Contato: a.contato_nome || '', Telefone: a.contato_telefone || '', Canal: a.canal, Categoria: a.categoria,
      Prioridade: a.prioridade, Assunto: a.assunto, Status: a.status, Aberto_em: fmtDataHora(a.criado_em), Aberto_por: a.criado_por_nome || '',
      Primeiro_atendimento: fmtDataHora(a.primeira_resposta_em), Encerrado_em: fmtDataHora(a.encerrado_em), Solucao: a.solucao || '',
      Pedidos: dados.pedidos.filter((p) => p.atendimento_id === a.id).map((p) => p.numero).join(' / '),
    }))),
    sc: () => baixarCsv(`sem_conhecimento_${sufixo}.csv`, f.sc.map((s) => ({
      ID: s.serial, Modelo: s.modelo, Status: s.status, Bipado_em: fmtDataHora(s.bipado_em), Bipado_por: s.bipado_por_nome,
      Cliente: s.cliente || '', Destino: s.destino || '', Resolvido_em: fmtDataHora(s.resolvido_em),
    }))),
  }

  return (
    <>
      <div className="card" style={{ marginBottom: 16 }}>
        <div className="form-linha">
          <label className="campo">De<input type="date" value={de} onChange={(e) => setDe(e.target.value)} /></label>
          <label className="campo">Até<input type="date" value={ate} onChange={(e) => setAte(e.target.value)} /></label>
          <label className="campo">Cliente
            <select value={cliente} onChange={(e) => setCliente(e.target.value)}><option value="">Todos</option>{dados.clientes.map((c) => <option key={c.id}>{c.nome}</option>)}</select>
          </label>
          <label className="campo">Status
            <select value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Todos</option>{STATUS.map((s) => <option key={s}>{s}</option>)}</select>
          </label>
        </div>
        <div className="chips" style={{ marginTop: 12, alignItems: 'center' }}>
          <span className="muted">Exportar (Excel/CSV):</span>
          <button className="btn peq" onClick={exportar.pedidos}>⬇ Pedidos</button>
          <button className="btn peq" onClick={exportar.pecas}>⬇ Peças</button>
          <button className="btn peq" onClick={exportar.analises}>⬇ Análises</button>
          <button className="btn peq" onClick={exportar.indicadores}>⬇ Indicadores</button>
          <button className="btn peq" onClick={exportar.sc}>⬇ Sem conhecimento</button>
          <button className="btn peq" onClick={exportar.atendimentos}>⬇ Atendimentos</button>
        </div>
      </div>

      <div className="grid g4" style={{ marginBottom: 16 }}>
        <div className="kpi destaque"><div className="rot">Pedidos no período</div><div className="val">{f.pedidos.length}</div><div className="det">{f.pecas.length} peças · {fmtData(de)} a {fmtData(ate)}</div></div>
        <div className="kpi"><div className="rot">Taxa de reaproveitamento</div><div className="val">{taxa == null ? '—' : `${taxa.toFixed(0)}%`}</div><div className="det">{boas} boas × {ruins} ruins</div></div>
        <div className="kpi"><div className="rot">Tempo médio total</div><div className="val">{fmtTempo(tTotal)}</div><div className="det">chegada {fmtTempo(tChegada)} · análise {fmtTempo(tAnalise)}</div></div>
        <div className="kpi"><div className="rot">Sem conhecimento</div><div className="val">{f.sc.length}</div><div className="det">{f.sc.filter((s) => s.status === 'Aberto').length} avulsas abertas · {f.lotes.length} recebimento(s) sem pedido ({f.lotes.reduce((s, l) => s + dados.pecas.filter((p) => p.lote_sc_id === l.id).length, 0)} peças)</div></div>
      </div>

      <div className="grid g2">
        <div className="card"><h2 style={{ marginBottom: 12 }}>Peças por cliente</h2><Barras itens={porCliente} /></div>
        <div className="card"><h2 style={{ marginBottom: 12 }}>Peças por modelo</h2><Barras itens={porModelo} /></div>
        <div className="card"><h2 style={{ marginBottom: 12 }}>Peças ruins por defeito</h2><Barras itens={porDefeito} /></div>
        <div className="card"><h2 style={{ marginBottom: 12 }}>Reaproveitamento por modelo</h2><Barras itens={reaprovModelo} sufixo="%" /></div>
      </div>

      <h2 style={{ margin: '22px 0 10px' }}>Atendimentos do Suporte</h2>
      <div className="grid g4" style={{ marginBottom: 16 }}>
        <div className="kpi destaque"><div className="rot">Atendimentos no período</div><div className="val">{f.atds.length}</div><div className="det">{f.atds.filter((a) => ['Aberto', 'Em atendimento', 'Aguardando cliente'].includes(a.status)).length} ainda em aberto</div></div>
        <div className="kpi"><div className="rot">Tempo até o 1º atendimento</div><div className="val">{fmtTempo(tPrimeiro)}</div><div className="det">média, da abertura do ticket</div></div>
        <div className="kpi"><div className="rot">Resolvidos sem pedido</div><div className="val">{taxaSemPedido == null ? '—' : `${taxaSemPedido.toFixed(0)}%`}</div><div className="det">{atdResolvidosSemPedido.length} no atendimento × {atdComPedido.length} viraram pedido</div></div>
        <div className="kpi"><div className="rot">Viraram pedido</div><div className="val">{atdComPedido.length}</div><div className="det">DEV/AST abertos a partir de ticket</div></div>
      </div>
      <div className="grid g2">
        <div className="card"><h2 style={{ marginBottom: 12 }}>Atendimentos por categoria</h2><Barras itens={porCategoria} /></div>
        <div className="card"><h2 style={{ marginBottom: 12 }}>Atendimentos por canal</h2><Barras itens={porCanal} /></div>
      </div>
    </>
  )
}
