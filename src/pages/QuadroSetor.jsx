import React from 'react'
import { useApp } from '../contexto.jsx'
import { guardar } from '../lib/dialogos.js'
import { fmtData, fmtDataHora } from '../lib/regras.js'
import { tempoDesde } from './Recebimento.jsx'
import { ColunasSetor, DIAS_ALERTA, ETAPAS, NumerosSetor, diasDesde, etapasDoSetor } from './QuadroLab.jsx'

const PODE_ANALISE = ['laboratorio', 'tecnico', 'gestao']
const PODE_BIPAGEM = ['laboratorio', 'recebimento', 'gestao']

// Situação curta de cada peça, conforme a etapa em que ela está.
function situacao(etapa, x) {
  if (etapa === 'caminho') return x.status === 'Esperada' ? 'a caminho' : x.status
  if (etapa === 'triagem') return x.analise_rascunho ? '⏸ em andamento' : 'para verificar'
  if (etapa === 'tecnica') return x.analise_rascunho?.tecnico?.motivo ? `🔧 ${x.analise_rascunho.tecnico.motivo}` : '🔧 com o técnico'
  if (etapa === 'laudo') return x.status === 'Boa' ? 'sem anomalia' : 'com anomalia'
  return 'aguardando'
}

// Quadro do setor. Sem etapaFixa: visão geral (números + colunas; clicar num número abre a tela da etapa).
// Com etapaFixa: a tela daquela etapa, com todas as campanhas e os IDs.
export default function QuadroSetor({ irPara, etapaFixa }) {
  const { user, dados } = useApp()
  const porEtapa = etapasDoSetor(dados)

  const abrir = (p, onde) => {
    if (onde === 'analise') { guardar.set('sz_analise_pedido', p.id); irPara?.('analise') } else irPara?.(onde)
  }
  const destino = (id) => (['fila', 'triagem', 'tecnica', 'laudo'].includes(id) && PODE_ANALISE.includes(user.perfil) ? 'analise'
    : id === 'recebimento' && PODE_BIPAGEM.includes(user.perfil) ? 'bipagem' : null)

  if (!etapaFixa) return (
    <div className="card quadro-setor">
      <h2 style={{ marginBottom: 10 }}>Visão geral do setor <small>· clique numa etapa para ver as campanhas e os IDs</small></h2>
      <NumerosSetor porEtapa={porEtapa} aberta={null} onEscolher={(id) => id && irPara?.('quadro-' + id)} />
      <ColunasSetor porEtapa={porEtapa} onAbrir={(p) => { const e = ETAPAS.find((x) => porEtapa[x.id].some((i) => i.p.id === p.id)); const d = e && destino(e.id); d && abrir(p, d) }} />
    </div>
  )

  const etapa = ETAPAS.find((e) => e.id === etapaFixa)
  const itens = porEtapa[etapa.id]
  const totalPecas = itens.reduce((s, x) => s + x.n, 0)
  const paradas = etapa.id === 'caminho' ? 0 : itens.filter((x) => diasDesde(x.desde) >= DIAS_ALERTA).length
  return (
    <div className="card" style={{ borderTop: `4px solid ${etapa.cor}` }}>
      <div className="quadro-etapa-topo" style={{ '--cor': etapa.cor }}>
        <div className="quadro-etapa-num"><b>{itens.length}</b><span>{itens.length === 1 ? 'campanha' : 'campanhas'}</span></div>
        <div className="quadro-etapa-num"><b>{totalPecas}</b><span>{totalPecas === 1 ? 'peça' : 'peças'}</span></div>
        {etapa.id !== 'caminho' && <div className={'quadro-etapa-num' + (paradas ? ' alerta' : '')}><b>{paradas}</b><span>parada(s) há {DIAS_ALERTA}+ dias</span></div>}
        <div className="muted" style={{ alignSelf: 'center', flex: 1, minWidth: 200 }}>{etapa.icone} <b>{etapa.titulo}</b>: {etapa.dica}. Mais antigas primeiro.</div>
      </div>
      {!itens.length && <div className="vazio">Nenhuma campanha nesta etapa agora.</div>}
      {itens.map((item) => {
        const { p, pecas, n, total, feitas, desde } = item
        const atraso = etapa.id !== 'caminho' && diasDesde(desde) >= DIAS_ALERTA
        const onde = destino(etapa.id)
        return (
          <div key={p.id} className="quadro-detalhe" style={{ '--cor': etapa.cor }}>
            <div className="quadro-detalhe-topo">
              <div>
                <b className="mono" style={{ fontSize: 16 }}>{p.numero}</b> <span className="muted">· {p.tipo === 'AST' ? 'Assistência' : p.tipo === 'DEV' ? 'Devolução' : p.tipo || ''}</span>
                <div style={{ fontWeight: 700, fontSize: 15 }}>{p.cliente}</div>
                <div style={{ fontSize: 13.5 }}>
                  {etapa.id === 'triagem' ? <><b>{n}</b> para verificar · {feitas} de {total} prontas</>
                    : etapa.id === 'tecnica' ? <><b>{n}</b> {n === 1 ? 'peça' : 'peças'} com o técnico{total > n ? ` · de ${total} da campanha` : ''}</>
                    : etapa.id === 'caminho' ? <><b>{n || '?'}</b> {n === 1 ? 'peça esperada' : 'peças esperadas'} · aberto em {fmtData(p.criado_em)}</>
                    : <><b>{n}</b> {n === 1 ? 'peça' : 'peças'}{total > n ? ` · de ${total}` : ''}</>}
                  {desde && <span className={atraso ? 'quadro-atraso' : 'muted'} title={fmtDataHora(desde)}> · {atraso ? '⚠ ' : ''}há {tempoDesde(desde)}</span>}
                </div>
              </div>
              {onde && <button className="btn primario" onClick={() => abrir(p, onde)}>{onde === 'analise' ? 'Abrir na Análise →' : 'Abrir na Bipagem →'}</button>}
            </div>
            {pecas.length > 0 && (
              <div className="quadro-ids">
                {pecas.slice().sort((a, b) => a.serial.localeCompare(b.serial)).map((x) => (
                  <span key={x.id} className="quadro-id" title={situacao(etapa.id, x)}>
                    <b className="mono">{x.serial}</b>
                    <span>{x.modelo || '—'} · {situacao(etapa.id, x)}</span>
                  </span>
                ))}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
