import React, { useState } from 'react'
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

// Quadro do setor (item do menu): números por etapa; ao clicar numa etapa, as campanhas dela com os IDs.
export default function QuadroSetor({ irPara }) {
  const { user, dados } = useApp()
  const [aberta, setAbertaSt] = useState(() => guardar.get('sz_quadro_etapa') || null)
  const setAberta = (v) => { setAbertaSt(v); v ? guardar.set('sz_quadro_etapa', v) : guardar.del('sz_quadro_etapa') }
  const porEtapa = etapasDoSetor(dados)
  const etapa = ETAPAS.find((e) => e.id === aberta)

  const abrir = (p, onde) => {
    if (onde === 'analise') { guardar.set('sz_analise_pedido', p.id); irPara?.('analise') } else irPara?.(onde)
  }
  const destino = (id) => (['fila', 'triagem', 'tecnica', 'laudo'].includes(id) && PODE_ANALISE.includes(user.perfil) ? 'analise'
    : id === 'recebimento' && PODE_BIPAGEM.includes(user.perfil) ? 'bipagem' : null)

  return (
    <>
      <div className="card quadro-setor">
        <div className="linha-titulo" style={{ marginBottom: 10 }}>
          <h2>Quadro do setor <small>· clique numa etapa para ver as campanhas e os IDs</small></h2>
          {aberta && <div className="dir"><button className="btn peq" onClick={() => setAberta(null)}>Ver todas as etapas</button></div>}
        </div>
        <NumerosSetor porEtapa={porEtapa} aberta={aberta} onEscolher={setAberta} />
        {!aberta && <ColunasSetor porEtapa={porEtapa} onAbrir={(p) => { const e = ETAPAS.find((x) => porEtapa[x.id].some((i) => i.p.id === p.id)); const d = e && destino(e.id); d && abrir(p, d) }} />}
      </div>

      {etapa && (
        <div className="card" style={{ borderTop: `4px solid ${etapa.cor}` }}>
          <div className="linha-titulo" style={{ marginBottom: 4 }}>
            <h2>{etapa.icone} {etapa.titulo} <small>· {porEtapa[etapa.id].length} {porEtapa[etapa.id].length === 1 ? 'campanha' : 'campanhas'} · {porEtapa[etapa.id].reduce((s, x) => s + x.n, 0)} peças</small></h2>
          </div>
          <div className="muted" style={{ marginBottom: 12 }}>{etapa.dica}</div>
          {!porEtapa[etapa.id].length && <div className="vazio">Nenhuma campanha nesta etapa agora.</div>}
          {porEtapa[etapa.id].map((item) => {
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
      )}
    </>
  )
}
