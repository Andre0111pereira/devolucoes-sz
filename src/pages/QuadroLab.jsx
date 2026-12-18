import React, { useState } from 'react'
import { useApp } from '../contexto.jsx'
import { etapaLab, fmtDataHora, naAnaliseTecnica, textoEsperada } from '../lib/regras.js'
import { tempoDesde } from './Recebimento.jsx'

// Etapas do setor, na ordem em que a campanha anda. Uma campanha pode estar em duas ao mesmo tempo
// (ex.: parte das peças na triagem e parte com o técnico): aparece nas duas, cada uma com as suas peças.
const ETAPAS = [
  { id: 'recebimento', icone: '📦', titulo: 'No recebimento', dica: 'chegou, falta o Laboratório retirar', cor: '#64748b' },
  { id: 'fila', icone: '⏳', titulo: 'Na fila', dica: 'com o Laboratório, ninguém começou ainda', cor: '#b45309' },
  { id: 'triagem', icone: '🔍', titulo: 'Triagem', dica: 'Laboratório verificando as peças', cor: '#1d4ed8' },
  { id: 'tecnica', icone: '🔧', titulo: 'Análise técnica', dica: 'peças com defeito com o técnico', cor: '#7c3aed' },
  { id: 'laudo', icone: '📄', titulo: 'Falta o laudo', dica: 'tudo analisado, falta a validação final', cor: '#0f9f6e' },
]
const DIAS_ALERTA = 3

// Quadro do setor: em que etapa está cada campanha, quantas peças em cada uma e há quanto tempo.
export default function QuadroLab({ onAbrir, compacto }) {
  const { dados } = useApp()
  const chegadas = dados.chegadas || []
  const [aberta, setAberta] = useState(null) // etapa escolhida nos números (null = todas)

  const porEtapa = Object.fromEntries(ETAPAS.map((e) => [e.id, []]))
  for (const p of dados.pedidos) {
    const e = etapaLab(p, chegadas)
    if (!e) continue
    const pecas = dados.pecas.filter((x) => x.pedido_id === p.id && x.status !== 'Esperada')
    const feitas = pecas.filter((x) => x.status === 'Boa' || x.status === 'Ruim')
    if (e === 'recebimento') { porEtapa.recebimento.push({ p, n: pecas.length, desde: chegadas.filter((c) => c.pedido_id === p.id && c.status === 'Aguardando retirada').map((c) => c.criado_em).sort()[0] }); continue }
    const tec = pecas.filter(naAnaliseTecnica)
    const tri = pecas.filter((x) => x.status === 'Recebida' && !naAnaliseTecnica(x))
    if (e === 'fila' && !feitas.length && !tec.length && !tri.some((x) => x.analise_rascunho)) { porEtapa.fila.push({ p, n: pecas.length, desde: p.recebido_em }); continue }
    if (tri.length) porEtapa.triagem.push({ p, n: tri.length, total: pecas.length, feitas: feitas.length, desde: p.analise_iniciada_em || p.recebido_em })
    if (tec.length) porEtapa.tecnica.push({ p, n: tec.length, total: pecas.length, desde: tec.map((x) => x.analise_rascunho.tecnico.enviado_em).sort()[0] })
    if (!tri.length && !tec.length && pecas.length) porEtapa.laudo.push({ p, n: pecas.length, desde: feitas.map((x) => x.analisado_em).filter(Boolean).sort().pop() })
  }
  for (const l of Object.values(porEtapa)) l.sort((a, b) => String(a.desde || '').localeCompare(String(b.desde || '')))
  const pecasDe = (id) => porEtapa[id].reduce((s, x) => s + x.n, 0)
  const dias = (d) => (d ? Math.floor((Date.now() - new Date(d)) / 86400000) : 0)
  const visiveis = ETAPAS.filter((e) => !aberta || e.id === aberta)

  return (
    <div className="card quadro-setor">
      <div className="linha-titulo" style={{ marginBottom: 10 }}>
        <h2>Quadro do setor <small>· onde está cada campanha agora</small></h2>
        {aberta && <div className="dir"><button className="btn peq" onClick={() => setAberta(null)}>Ver todas as etapas</button></div>}
      </div>

      {/* Números do setor: clique para ver só aquela etapa */}
      <div className="quadro-numeros">
        {ETAPAS.map((e) => (
          <button key={e.id} type="button" className={'quadro-numero' + (aberta === e.id ? ' on' : '')} style={{ '--cor': e.cor }}
            onClick={() => setAberta((a) => (a === e.id ? null : e.id))} title={e.dica}>
            <span className="rot">{e.icone} {e.titulo}</span>
            <b>{porEtapa[e.id].length}</b>
            <span className="det">{porEtapa[e.id].length === 1 ? 'campanha' : 'campanhas'} · {pecasDe(e.id)} {pecasDe(e.id) === 1 ? 'peça' : 'peças'}</span>
          </button>
        ))}
      </div>

      <div className="quadro-colunas" style={{ '--n': visiveis.length }}>
        {visiveis.map((e) => (
          <div key={e.id} className="quadro-coluna" style={{ '--cor': e.cor }}>
            <div className="quadro-coluna-topo"><b>{e.icone} {e.titulo}</b><span>{porEtapa[e.id].length}</span></div>
            <div className="muted" style={{ fontSize: 12.5, margin: '0 2px 8px' }}>{e.dica}</div>
            {!porEtapa[e.id].length && <div className="vazio" style={{ padding: 10 }}>Nenhuma.</div>}
            <div style={{ maxHeight: aberta ? 'none' : compacto ? 300 : 420, overflowY: 'auto' }}>
              {porEtapa[e.id].map(({ p, n, total, feitas, desde }) => {
                const atraso = dias(desde) >= DIAS_ALERTA
                return (
                  <div key={p.id} className={'quadro-cartao' + (onAbrir ? ' clicavel' : '')} onClick={() => onAbrir?.(p)} title={onAbrir ? 'Abrir esta campanha' : undefined}>
                    <b className="mono" style={{ whiteSpace: 'nowrap' }}>{p.numero}</b>
                    <div className="quadro-cliente">{p.cliente}</div>
                    <div style={{ fontSize: 13 }}>
                      {e.id === 'triagem' && <><b>{n}</b> para verificar · {feitas}/{total} prontas</>}
                      {e.id === 'tecnica' && <><b>{n}</b> {n === 1 ? 'peça' : 'peças'} com o técnico{total > n ? <span className="muted"> · de {total}</span> : ''}</>}
                      {e.id === 'laudo' && <><b>{n}</b> {n === 1 ? 'peça analisada' : 'peças analisadas'}</>}
                      {(e.id === 'fila' || e.id === 'recebimento') && <><b>{n}</b>/{textoEsperada(p)} {n === 1 ? 'peça' : 'peças'}</>}
                    </div>
                    {e.id === 'triagem' && total > 0 && <div className="progresso" style={{ marginTop: 5, height: 6 }}><div style={{ width: `${(feitas / total) * 100}%` }} /></div>}
                    {desde && <div className={atraso ? 'quadro-atraso' : 'muted'} style={{ fontSize: 12, marginTop: 3 }} title={fmtDataHora(desde)}>{atraso ? '⚠ ' : '🕒 '}há {tempoDesde(desde)}</div>}
                  </div>
                )
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
