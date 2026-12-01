import React, { useEffect, useState } from 'react'
import { useApp } from '../contexto.jsx'
import { STATUS, diasEntre, diasParado, fmtData, textoEsperada } from '../lib/regras.js'

const COR = { 'Pendente de chegada': '#b7791f', 'Recebido parcial': '#2b6cb0', Recebido: '#2c7a7b', 'Em análise': '#6b46c1', 'Análise concluída': '#1f9d55' }

// Painel para a TV do laboratório. Abra em tela cheia (F11).
export default function PainelTV({ sair }) {
  const { dados } = useApp()
  const [agora, setAgora] = useState(new Date())
  useEffect(() => { const t = setInterval(() => setAgora(new Date()), 1000); return () => clearInterval(t) }, [])
  const lim = dados.cfg.dias_alerta_parado

  return (
    <div className="tv">
      <div className="tv-topo">
        <img src="./logo-horizontal.png" alt="Santos & Zanon" />
        <h1>Laboratório · Devoluções e Assistência</h1>
        <div className="relogio">{agora.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</div>
      </div>
      <div className="tv-colunas">
        {STATUS.map((s) => {
          let lista = dados.pedidos.filter((p) => p.status === s)
          if (s === 'Análise concluída') lista = lista.filter((p) => diasEntre(p.concluido_em) <= 7) // só os últimos 7 dias
          lista.sort((a, b) => diasParado(b) - diasParado(a))
          return (
            <div key={s} className="tv-col">
              <h2 style={{ background: COR[s] }}><span>{s}</span><span>{lista.length}</span></h2>
              {lista.map((p) => {
                const d = diasParado(p)
                const alerta = s !== 'Análise concluída' && d > lim
                return (
                  <div key={p.id} className={'tv-card' + (alerta ? ' alerta-parado' : '')} style={{ borderLeftColor: alerta ? undefined : COR[s] }}>
                    <div className="n">{p.numero}</div>
                    <div className="c">{p.cliente}</div>
                    <div className="q">
                      <span>Aberto<br /><b>{fmtData(p.criado_em)}</b></span>
                      <span>Receb./Esp.<br /><b>{p.qtd_recebida}/{textoEsperada(p)}</b></span>
                      <span>{s === 'Análise concluída' ? 'Concluído' : 'Parado'}<br />
                        <b style={{ color: alerta ? '#ff8a8a' : undefined }}>{s === 'Análise concluída' ? fmtData(p.concluido_em) : `${d}d`}</b></span>
                    </div>
                  </div>
                )
              })}
            </div>
          )
        })}
      </div>
      <button className="btn peq tv-sair" onClick={sair}>Sair do modo TV</button>
    </div>
  )
}
