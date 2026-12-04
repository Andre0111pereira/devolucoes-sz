import React, { useEffect, useRef, useState } from 'react'
import { useApp } from '../contexto.jsx'
import { analiseFechada, diasEntre, diasParado, fmtData, textoEsperada } from '../lib/regras.js'

// Painel para a TV do laboratório: visão do dia, alertas e fila de pedidos por etapa.
// Feito para ser lido de longe; as colunas rolam sozinhas quando não cabem na tela.

const COR = { 'Pendente de chegada': '#e0a43a', 'Recebido parcial': '#4f8fe0', Recebido: '#2fb3a6', 'Em análise': '#9b7bf0', 'Análise concluída': '#3ccf7a', 'Aguardando destinação': '#ff9f43' }
const TITULO = { 'Pendente de chegada': 'Aguardando chegada', 'Recebido parcial': 'Recebido parcial', Recebido: 'Recebido · na fila', 'Em análise': 'Em análise', 'Análise concluída': 'Com o Suporte · tratativa', 'Aguardando destinação': 'Destinação final' }
const COLUNAS = Object.keys(TITULO)
const ehHoje = (d) => d && new Date(d).toDateString() === new Date().toDateString()

// Coluna que rola devagar quando os cartões não cabem (TV não tem mouse).
function ListaRolante({ children }) {
  const ref = useRef(null)
  useEffect(() => {
    let pausa = 60, pos = 0
    const t = setInterval(() => {
      const el = ref.current
      if (!el || el.scrollHeight <= el.clientHeight + 4) { pos = 0; if (el) el.scrollTop = 0; return }
      if (pausa > 0) { pausa--; return }
      pos += 0.6
      el.scrollTop = pos
      if (el.scrollTop + el.clientHeight >= el.scrollHeight - 1) { pausa = 90; pos = -1 }
      if (pos < 0) { pos = 0; el.scrollTop = 0; pausa = 90 }
    }, 40)
    return () => clearInterval(t)
  }, [])
  return <div className="tv2-lista" ref={ref}>{children}</div>
}

function Cartao({ p, pecas, s, lim }) {
  const d = diasParado(p)
  const fechada = analiseFechada(p)
  const atrasado = d > lim
  const nivel = atrasado ? 'bad' : d >= Math.max(2, Math.ceil(lim / 2)) ? 'warn' : 'ok'
  const recebidas = pecas.filter((x) => x.status !== 'Esperada').length
  const analisadas = pecas.filter((x) => x.status === 'Boa' || x.status === 'Ruim').length
  const boas = pecas.filter((x) => x.status === 'Boa').length
  const ruins = pecas.filter((x) => x.status === 'Ruim').length
  let barra = null
  if (s === 'Em análise') barra = { rot: 'analisadas', v: analisadas, t: Math.max(recebidas, 1), txt: `${analisadas}/${recebidas}` }
  else if (!fechada) barra = { rot: 'recebidas', v: p.qtd_recebida, t: Math.max(Number(p.qtd_esperada) || Number(p.qtd_estimada) || 1, 1), txt: `${p.qtd_recebida}/${textoEsperada(p)}` }
  return (
    <div className={'tv2-card' + (atrasado ? ' atrasado' : '')} style={{ '--cor': COR[s] }}>
      <div className="tv2-card-topo">
        <span className="tv2-num">{p.numero}</span>
        <span className={'tv2-tipo ' + p.tipo}>{p.tipo === 'DEV' ? 'Devolução' : 'Assistência'}</span>
      </div>
      <div className="tv2-cliente">{p.cliente}</div>
      {barra && (
        <div className="tv2-barra">
          <div className="tv2-barra-trilho"><div style={{ width: `${Math.min(100, (barra.v / barra.t) * 100)}%` }} /></div>
          <span><b>{barra.txt}</b> {barra.rot}</span>
        </div>
      )}
      {fechada && (
        <div className="tv2-resultado"><b>laudo {fmtData(p.concluido_em)}</b> · <span className="ok">{boas} sem anomalia</span>{ruins > 0 && <> · <span className="bad">{ruins} com defeito</span></>}</div>
      )}
      <div className="tv2-rodape">
        {<span className={'tv2-dias ' + nivel}>{atrasado ? '⚠ ' : ''}{d === 0 ? 'hoje' : `${d} ${d === 1 ? 'dia' : 'dias'}`}</span>}
        {p.ids_na_chegada && !p.recebimento_fechado && <span className="tv2-flag">IDs na chegada</span>}
        {p.lote_sc_id && <span className="tv2-flag">veio sem pedido</span>}
        {(p.anexos || []).some((a) => a.tipo?.startsWith('video/')) && <span className="tv2-flag">🎬 vídeo</span>}
      </div>
    </div>
  )
}

export default function PainelTV({ sair }) {
  const { dados, atualizado } = useApp()
  const [agora, setAgora] = useState(new Date())
  const [ocioso, setOcioso] = useState(false)
  useEffect(() => { const t = setInterval(() => setAgora(new Date()), 1000); return () => clearInterval(t) }, [])
  // esconde o cursor e os botões quando ninguém mexe no mouse
  useEffect(() => {
    let t = setTimeout(() => setOcioso(true), 4000)
    const mexeu = () => { setOcioso(false); clearTimeout(t); t = setTimeout(() => setOcioso(true), 4000) }
    window.addEventListener('mousemove', mexeu)
    return () => { clearTimeout(t); window.removeEventListener('mousemove', mexeu) }
  }, [])

  const lim = dados.cfg.dias_alerta_parado
  const pecasDe = {}
  for (const x of dados.pecas) if (x.pedido_id) (pecasDe[x.pedido_id] ||= []).push(x)
  const abertos = dados.pedidos.filter((p) => p.status !== 'Finalizado')

  // indicadores do dia
  const aCaminho = abertos.reduce((s, p) => s + Math.max(0, (Number(p.qtd_esperada) || 0) - (Number(p.qtd_recebida) || 0)), 0)
  const naBancada = dados.pecas.filter((x) => x.status === 'Recebida' && x.pedido_id && abertos.some((p) => p.id === x.pedido_id))
  const pedidosBancada = new Set(naBancada.map((x) => x.pedido_id)).size
  const analisadasHoje = dados.pecas.filter((x) => (x.status === 'Boa' || x.status === 'Ruim') && ehHoje(x.analisado_em))
  const laudosHoje = dados.pedidos.filter((p) => analiseFechada(p) && ehHoje(p.concluido_em)).length
  const laudos7 = dados.pedidos.filter((p) => analiseFechada(p) && diasEntre(p.concluido_em) <= 7).length
  const atrasados = abertos.filter((p) => diasParado(p) > lim)
  const semPedido = dados.lotesSc.filter((l) => l.status === 'Recebendo' || l.status === 'Aguardando Suporte')
  const semConhec = dados.semConhecimento.filter((x) => x.status === 'Aberto')
  const pecasSemPedido = dados.pecas.filter((x) => !x.pedido_id && semPedido.some((l) => l.id === x.lote_sc_id)).length

  const kpis = [
    { rot: 'Aguardando chegada', v: dados.pedidos.filter((p) => p.status === 'Pendente de chegada').length, det: `${aCaminho} peça(s) a caminho`, cor: COR['Pendente de chegada'] },
    { rot: 'Na bancada', v: naBancada.length, det: `peça(s) a analisar · ${pedidosBancada} pedido(s)`, cor: COR.Recebido },
    { rot: 'Analisadas hoje', v: analisadasHoje.length, det: `${analisadasHoje.filter((x) => x.status === 'Boa').length} sem anomalia · ${analisadasHoje.filter((x) => x.status === 'Ruim').length} com defeito`, cor: COR['Em análise'] },
    { rot: 'Laudos hoje', v: laudosHoje, det: `${laudos7} nos últimos 7 dias`, cor: COR['Análise concluída'] },
    { rot: 'Atrasados', v: atrasados.length, det: `parados há mais de ${lim} dias`, cor: atrasados.length ? '#ff5d5d' : '#5b6b8f', alerta: atrasados.length > 0 },
    { rot: 'Sem pedido', v: semPedido.length + semConhec.length, det: `${pecasSemPedido + semConhec.length} peça(s) sem pedido`, cor: semPedido.length + semConhec.length ? '#ff9f43' : '#5b6b8f' },
  ]

  const avisos = [
    ...semPedido.map((l) => `${l.numero} · ${l.cliente || 'cliente não identificado'} · ${dados.pecas.filter((x) => x.lote_sc_id === l.id && !x.pedido_id).length} peça(s) · ${l.status === 'Recebendo' ? 'recebendo' : 'aguardando o Suporte'}`),
    ...semConhec.map((x) => `Peça ${x.serial} sem pedido · aguardando o Suporte`),
    ...dados.semConhecimento.filter((x) => x.status === 'Aguardando laboratório').map((x) => `Peça ${x.serial} · Suporte decidiu: ${x.destino}`),
    ...dados.semConhecimento.filter((x) => x.status === 'Resolvido' && x.pedido_id && dados.pecas.some((p) => p.pedido_id === x.pedido_id && p.serial === x.serial && p.status === 'Recebida'))
      .map((x) => `Peça ${x.serial} (sem conhecimento) · analisar no pedido ${x.pedido_numero}`),
    ...atrasados.filter((p) => p.status === 'Pendente de chegada').map((p) => `${p.numero} · ${p.cliente} · aguardando chegada há ${diasParado(p)} dias`),
  ]

  return (
    <div className={'tv2' + (ocioso ? ' ocioso' : '')}>
      <header className="tv2-topo">
        <img src="./logo-horizontal.png" alt="Santos & Zanon" />
        <div className="tv2-titulo">
          <h1>Laboratório · Devoluções e Assistência</h1>
          <div className="tv2-vivo"><span className="dot" /> ao vivo · atualizado às {atualizado?.toLocaleTimeString('pt-BR')}</div>
        </div>
        <div className="tv2-relogio">
          <b>{agora.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</b>
          <span>{agora.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}</span>
        </div>
      </header>

      <section className="tv2-kpis">
        {kpis.map((k) => (
          <div key={k.rot} className={'tv2-kpi' + (k.alerta ? ' alerta' : '')} style={{ '--cor': k.cor }}>
            <span className="rot">{k.rot}</span>
            <b>{k.v}</b>
            <span className="det">{k.det}</span>
          </div>
        ))}
      </section>

      <section className="tv2-colunas">
        {COLUNAS.map((s) => {
          let lista = dados.pedidos.filter((p) => p.status === s)
          lista.sort((a, b) => diasParado(b) - diasParado(a))
          const pecasCol = lista.reduce((n, p) => n + (s === 'Pendente de chegada' ? Number(p.qtd_esperada) || 0 : Number(p.qtd_recebida) || 0), 0)
          return (
            <div key={s} className="tv2-col" style={{ '--cor': COR[s] }}>
              <div className="tv2-col-topo">
                <span>{TITULO[s]}</span>
                <span className="tv2-col-n">{lista.length}</span>
              </div>
              <div className="tv2-col-sub">{pecasCol} peça(s)</div>
              <ListaRolante>
                {lista.map((p) => <Cartao key={p.id} p={p} pecas={pecasDe[p.id] || []} s={s} lim={lim} />)}
                {!lista.length && <div className="tv2-vazio">—</div>}
              </ListaRolante>
            </div>
          )
        })}
      </section>

      {avisos.length > 0 && (
        <footer className="tv2-avisos">
          <span className="tv2-avisos-rot">Atenção</span>
          <div className="tv2-avisos-trilho"><div className="tv2-avisos-texto" style={{ animationDuration: `${Math.max(20, avisos.length * 9)}s` }}>
            {avisos.concat(avisos).map((a, i) => <span key={i}>{a}</span>)}
          </div></div>
        </footer>
      )}

      <div className="tv2-botoes">
        <button className="btn peq" onClick={() => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.().catch(() => {})}>⛶ Tela cheia</button>
        <button className="btn peq" onClick={sair}>Sair do modo TV</button>
      </div>
    </div>
  )
}
