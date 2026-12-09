import React, { useEffect, useMemo, useState } from 'react'
import { useApp } from '../contexto.jsx'
import { AreaSoltar, Badge, Foto, Fotos, ListaAnexos, Modal, OrigemAtendimento, Reportado, abrirLaudo, mostrarLaudo } from '../componentes.jsx'
import { completarComunicacao, comunicacoes, concluirAnalise, concluirRecebimento, desfazerAnalise, iniciarAnalise, marcarBoas, marcarBoaComDados, registrarRuim, salvarDadosAnalise, salvarRascunhoAnalise } from '../lib/api.js'
import { ETAPA, aguardandoIds, analiseFechada, diasParado, fmtData, fmtDataHora, fotosDe, parseIds, textoEsperada, totaisPorModelo } from '../lib/regras.js'
import { avisar, confirmar, guardar } from '../lib/dialogos.js'
import QuadroLab from './QuadroLab.jsx'

// Data/hora no formato do campo do navegador (AAAA-MM-DDTHH:mm), no fuso local.
const paraCampo = (iso) => {
  if (!iso) return ''
  const d = new Date(iso)
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}
const deCampo = (v) => (v ? new Date(v).toISOString() : null)

// Campo salvo ao sair dele (última comunicação ou observação técnica da peça).
function CampoPeca({ peca, campo, tipo }) {
  const { user, recarregar } = useApp()
  const inicial = campo === 'ultima_comunicacao' ? paraCampo(peca.ultima_comunicacao) : peca.parecer || ''
  const [v, setV] = useState(inicial)
  return (
    <input type={tipo} value={v} onClick={(e) => e.stopPropagation()} onChange={(e) => setV(e.target.value)}
      placeholder={campo === 'parecer' ? 'descrição deste equipamento' : undefined}
      style={{ padding: '4px 6px', fontSize: 13, minWidth: campo === 'parecer' ? 240 : 170 }}
      onBlur={async () => {
        if (v === inicial) return
        try { await salvarDadosAnalise(user, peca, { [campo]: campo === 'ultima_comunicacao' ? deCampo(v) : v }); recarregar() }
        catch (e) { avisar('Não foi possível salvar: ' + e.message) }
      }} />
  )
}

const hora = (iso) => (iso ? new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '')

// Selo da análise em andamento (lista de peças a analisar).
function Andamento({ peca, total }) {
  const r = peca.analise_rascunho
  if (!r) return <span className="muted">—</span>
  return (
    <span title={`Salvo em ${fmtDataHora(r.salvo_em)}${r.salvo_por_nome ? ' por ' + r.salvo_por_nome : ''}`}>
      <span className="badge b-warn">⏸ em andamento · {(r.testes || []).length}/{total}</span>
      {r.pendencia && <div style={{ fontSize: 12.5, marginTop: 2 }}>{r.pendencia}</div>}
      <div className="muted" style={{ fontSize: 12 }}>salvo {fmtData(r.salvo_em)} {hora(r.salvo_em)}</div>
    </span>
  )
}

// Ficha de análise da peça: dá para fazer por etapas, salvar e voltar depois sem perder nada.
function FormAnalise({ peca, onClose }) {
  const { user, dados, recarregar } = useApp()
  const diag = dados.cfg.diag
  const emAberto = peca.status === 'Recebida'
  const r = (emAberto && peca.analise_rascunho) || null
  const base = r || peca
  // Registros antigos (só texto) entram como "outro defeito".
  const [defeitos, setDefeitos] = useState(() => r ? (r.defeitos || []) : peca.defeitos?.length ? peca.defeitos.filter((d) => diag.defeitos.includes(d)) : [])
  const [outro, setOutro] = useState(() => r ? (r.outro || '') : peca.defeitos?.length ? peca.defeitos.filter((d) => !diag.defeitos.includes(d)).join(' · ') : peca.problema || '')
  const [testes, setTestes] = useState(base.testes || [])
  const [testesEm, setTestesEm] = useState((r && r.testes_em) || {})
  const [pendencia, setPendencia] = useState((r && r.pendencia) || '')
  const [causa, setCausa] = useState((r ? r.causa : peca.causa) || '')
  const [cobertura, setCobertura] = useState((r ? r.cobertura : peca.garantia_cobertura) || '')
  const [motivo, setMotivo] = useState((r ? r.motivo : peca.garantia_motivo) || '')
  const [manter, setManter] = useState(r ? (r.fotos || []) : fotosDe(peca))
  const [novas, setNovas] = useState([]) // { arquivo, previa }
  const addFotos = (arqs) => setNovas((l) => [...l, ...arqs.map((a) => ({ arquivo: a, previa: URL.createObjectURL(a) }))])
  // Print copiado (Ctrl+V) com a ficha aberta também entra como foto.
  useEffect(() => {
    const colar = (e) => {
      const imgs = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'))
      if (imgs.length) { e.preventDefault(); addFotos(imgs) }
    }
    window.addEventListener('paste', colar)
    return () => window.removeEventListener('paste', colar)
  }, [])
  const [parecer, setParecer] = useState((r ? r.parecer : peca.parecer) || '')
  const [ultimaCom, setUltimaCom] = useState(r?.ultimaCom || paraCampo(peca.ultima_comunicacao))
  // Sem data na peça: busca a última comunicação da base do Sitallcom.
  useEffect(() => { if (!peca.ultima_comunicacao) comunicacoes([peca.serial]).then((m) => m[peca.serial] && setUltimaCom((c) => c || paraCampo(m[peca.serial]))) }, [peca.id])
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState('')
  const [mudou, setMudou] = useState(false)
  const sugestoes = (campo) => [...new Set(dados.pecas.map((p) => p[campo]).filter(Boolean))].filter((s) => !s.startsWith('Boa –')).sort()
  const total = manter.length + novas.length
  const mexeu = (set) => (v) => { setMudou(true); set(v) }
  const alternar = (lista, set, v) => { setMudou(true); set((l) => (l.includes(v) ? l.filter((x) => x !== v) : [...l, v])) }
  const alternarTeste = (t) => {
    alternar(testes, setTestes, t)
    setTestesEm((m) => { const n = { ...m }; if (testes.includes(t)) delete n[t]; else n[t] = new Date().toISOString(); return n })
  }
  const todosDefeitos = [...defeitos, ...(outro.trim() ? [outro.trim()] : [])]
  // Garantia sugerida pela causa e pelo prazo (o laboratório pode trocar).
  const escolherCausa = (c) => {
    setMudou(true); setCausa(c)
    if (peca.garantia === 'Fora') { setCobertura('Não coberta'); setMotivo('Fora do prazo de garantia') }
    else if (diag.semGarantia.includes(c)) { setCobertura('Não coberta'); setMotivo(c) }
    else if (c) { setCobertura('Coberta'); setMotivo('') }
  }
  const rascunho = () => ({ defeitos, outro, testes, testes_em: testesEm, pendencia: pendencia.trim(), causa, cobertura, motivo, fotos: manter, parecer, ultimaCom })
  const executar = async (f) => {
    setSalvando(true); setErro('')
    try { await f(); recarregar(); onClose() } catch (e) { setErro(e.message); setSalvando(false) }
  }
  const guardarDepois = () => executar(() => salvarRascunhoAnalise(user, peca, rascunho(), novas.map((n) => n.arquivo)))
  // Fechar a ficha (✕, Esc ou clique fora) não perde o que foi feito: a peça fica "em andamento".
  const fechar = () => {
    if (salvando) return
    if (emAberto && (mudou || novas.length)) return guardarDepois()
    onClose()
  }

  return (
    <Modal titulo={`${emAberto ? 'Análise da peça' : 'Peça com defeito'} · ${peca.serial}`} onClose={fechar} largura={760}>
      <p className="muted" style={{ marginTop: -6 }}>Modelo {peca.modelo}{peca.garantia && <> · prazo de garantia: <Badge s={peca.garantia} /></>}</p>
      <div className="alerta info" style={{ marginBottom: 12 }}><div><b>Problema reportado pelo cliente:</b> {peca.problema_reportado || 'não informado'}</div></div>
      {r && <div className="alerta warn" style={{ marginBottom: 12 }}><div>⏸ <b>Continuando a análise</b> salva em {fmtDataHora(r.salvo_em)}{r.salvo_por_nome ? ` por ${r.salvo_por_nome}` : ''}.</div></div>}
      <div className="grid">
        <div className="campo"><span>{emAberto ? '1. Etapas / testes realizados (marque conforme for fazendo)' : '2. Testes realizados'}</span>
          <div className="etapas">{diag.testes.map((t) => (
            <label key={t} className={testes.includes(t) ? 'feita' : ''}>
              <input type="checkbox" checked={testes.includes(t)} onChange={() => alternarTeste(t)} /> {t}
              {testesEm[t] && <span className="muted" style={{ fontSize: 12 }}>· {hora(testesEm[t])}</span>}
            </label>
          ))}</div>
        </div>
        {emAberto && (
          <label className="campo">Pendência / anotação para quando voltar
            <input type="text" value={pendencia} onChange={(e) => mexeu(setPendencia)(e.target.value)} placeholder="Ex.: sem bateria, colocado para carregar às 10h · falta testar GPS" />
          </label>
        )}
        {emAberto && <div className="separador-ficha">Se a peça tiver defeito</div>}
        <div className="campo"><span>Defeito constatado (pode marcar mais de um · vai no laudo)</span>
          <div className="chips">{diag.defeitos.map((d) => (
            <button key={d} type="button" className={'btn peq' + (defeitos.includes(d) ? ' perigo' : '')} onClick={() => alternar(defeitos, setDefeitos, d)}>{defeitos.includes(d) ? '✓ ' : ''}{d}</button>
          ))}</div>
          <input type="text" list="sug-prob" value={outro} onChange={(e) => mexeu(setOutro)(e.target.value)} placeholder="Outro defeito (se não estiver na lista)" style={{ marginTop: 6 }} />
          <datalist id="sug-prob">{sugestoes('problema').map((s) => <option key={s} value={s} />)}</datalist>
        </div>
        <div className="form-linha">
          <label className="campo">Causa provável
            <select value={causa} onChange={(e) => escolherCausa(e.target.value)}><option value="">Escolha…</option>{diag.causas.map((c) => <option key={c}>{c}</option>)}</select>
          </label>
          <label className="campo">Garantia
            <select value={cobertura} onChange={(e) => mexeu(setCobertura)(e.target.value)}><option value="">Não avaliada</option><option>Coberta</option><option>Não coberta</option></select>
          </label>
          {cobertura === 'Não coberta' && <label className="campo">Motivo
            <input type="text" value={motivo} onChange={(e) => mexeu(setMotivo)(e.target.value)} placeholder="Ex.: dano por umidade" /></label>}
        </div>
        <label className="campo">Descrição técnica deste equipamento (vai no laudo, na ficha dele)
          <textarea rows={3} value={parecer} onChange={(e) => mexeu(setParecer)(e.target.value)} placeholder="Ex.: conector com sinais de umidade, trilha da placa rompida próxima ao chip GSM" />
        </label>
        <AreaSoltar onArquivos={addFotos} aceitar={(f) => f.type.startsWith('image/')} texto="📥 Arraste as fotos para cá (ou cole um print com Ctrl+V)">
          <div style={{ fontWeight: 600, fontSize: 13.5, marginBottom: 6 }}>Fotos ({total})</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            {manter.map((f) => (
              <span key={f} style={{ position: 'relative', display: 'inline-block' }}>
                <Foto path={f} />
                <button type="button" className="btn peq" title="Tirar esta foto" style={{ position: 'absolute', top: -6, right: -6, padding: '0 6px' }}
                  onClick={() => { setMudou(true); setManter((l) => l.filter((x) => x !== f)) }}>✕</button>
              </span>
            ))}
            {novas.map((n, i) => (
              <span key={n.previa} style={{ position: 'relative', display: 'inline-block' }}>
                <img className="foto-mini" src={n.previa} alt="nova foto" />
                <button type="button" className="btn peq" title="Tirar esta foto" style={{ position: 'absolute', top: -6, right: -6, padding: '0 6px' }}
                  onClick={() => setNovas((l) => l.filter((_, j) => j !== i))}>✕</button>
              </span>
            ))}
            <label className="btn peq" style={{ cursor: 'pointer' }}>📷 Adicionar fotos
              <input type="file" accept="image/*" multiple style={{ display: 'none' }} onChange={(e) => {
                addFotos([...e.target.files])
                e.target.value = ''
              }} />
            </label>
          </div>
          <div className="muted" style={{ fontSize: 12.5, marginTop: 4 }}>Pode escolher ou arrastar várias de uma vez. Todas vão no laudo, na ficha deste equipamento.</div>
        </AreaSoltar>
        <label className="campo" style={{ maxWidth: 260 }}>Última comunicação
          <input type="datetime-local" value={ultimaCom} onChange={(e) => mexeu(setUltimaCom)(e.target.value)} />
        </label>
        <div className="muted" style={{ fontSize: 13 }}>O destino da peça (estoque, devolver ao cliente, descarte ou Suntech) é definido depois que o Suporte fechar a tratativa com o cliente.</div>
        {erro && <div className="alerta bad">{erro}</div>}
        <div className="acoes-ficha">
          {emAberto && <button className="btn laranja" disabled={salvando} onClick={guardarDepois} title="Guarda tudo o que foi feito; a peça fica em andamento e você pode passar para a próxima">⏸ Salvar e continuar depois</button>}
          {emAberto && <button className="btn ok" disabled={salvando || todosDefeitos.length > 0} title={todosDefeitos.length ? 'Há defeito marcado: tire o defeito ou salve como peça com defeito' : ''}
            onClick={() => executar(() => marcarBoaComDados(user, peca, { testes, parecer, ultima_comunicacao: deCampo(ultimaCom) }))}>✓ Concluir: sem anomalia</button>}
          <button className="btn primario" disabled={!todosDefeitos.length || salvando} onClick={() => executar(async () => {
            const r2 = novas.length ? await salvarRascunhoAnalise(user, peca, rascunho(), novas.map((n) => n.arquivo)) : null
            await registrarRuim(user, peca, { problema: todosDefeitos.join(' · '), defeitos: todosDefeitos, testes, causa, garantia_cobertura: cobertura,
              garantia_motivo: cobertura === 'Não coberta' ? motivo : '', fotosManter: r2 ? r2.fotos : manter, fotosNovas: [], parecer, ultima_comunicacao: deCampo(ultimaCom) })
          })}>{salvando ? 'Salvando…' : emAberto ? 'Concluir: peça com defeito' : 'Salvar peça com defeito'}</button>
        </div>
        {emAberto && <div className="muted" style={{ fontSize: 12.5 }}>Se fechar a ficha sem concluir, o que foi feito fica salvo e a peça aparece como <b>em andamento</b> na lista.</div>}
      </div>
    </Modal>
  )
}

export default function Analise() {
  const { user, dados, recarregar } = useApp()
  const emAnalise = dados.pedidos.filter((p) => ['Recebido parcial', 'Recebido', 'Em análise'].includes(p.status))
  const [selId, setSelId] = useState(() => guardar.get('sz_analise_pedido'))
  const sel = emAnalise.find((p) => p.id === selId) || emAnalise[0]
  const [marcadas, setMarcadas] = useState(new Set())
  const [ruim, setRuim] = useState(null)
  const [ocupado, setOcupado] = useState(false)
  const concluidos = dados.pedidos.filter(analiseFechada).sort((a, b) => String(b.concluido_em).localeCompare(String(a.concluido_em))).slice(0, 6)

  const pecas = useMemo(() => (sel ? dados.pecas.filter((p) => p.pedido_id === sel.id).sort((a, b) => a.serial.localeCompare(b.serial)) : []), [dados, sel])
  const aAnalisar = pecas.filter((p) => p.status === 'Recebida')
  const analisadas = pecas.filter((p) => p.status === 'Boa' || p.status === 'Ruim')
  const naoChegaram = pecas.filter((p) => p.status === 'Esperada')

  // Localizar uma peça pelo ID (inteiro ou só o final), sem precisar do Ctrl+F.
  const [busca, setBusca] = useState('')
  const termo = busca.replace(/\D/g, '')
  const casa = (p) => !termo || p.serial.includes(termo)
  const aAnalisarVis = aAnalisar.filter(casa)
  const analisadasVis = analisadas.filter(casa)
  const achadas = termo ? pecas.filter(casa) : []
  const emOutroPedido = termo.length >= 7 && !achadas.length ? dados.pecas.find((p) => p.serial === termo && p.pedido_id !== sel?.id) : null
  const pedidoDe = (id) => dados.pedidos.find((x) => x.id === id)
  const realce = (serial) => {
    const i = termo ? serial.indexOf(termo) : -1
    return i < 0 ? serial : <>{serial.slice(0, i)}<mark className="achado">{serial.slice(i, i + termo.length)}</mark>{serial.slice(i + termo.length)}</>
  }
  const umaBoa = async (p) => { setOcupado(true); await marcarBoas(user, sel.id, [p.id]); setBusca(''); recarregar(); setOcupado(false) }

  const escolher = (id) => { setSelId(id); guardar.set('sz_analise_pedido', id); setMarcadas(new Set()); setBusca('') }
  const alternar = (id) => setMarcadas((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })
  const marcadasValidas = aAnalisar.filter((p) => marcadas.has(p.id)).map((p) => p.id)
  // Peças do pedido sem última comunicação (recebidas antes da integração com a base): completa ao abrir.
  useEffect(() => {
    const faltam = pecas.filter((p) => p.status !== 'Esperada' && !p.ultima_comunicacao)
    if (faltam.length) completarComunicacao(faltam).then((n) => n && recarregar()).catch(() => {})
  }, [sel?.id])
  // Bipar (ou colar) as peças sem anomalia: cada ID lido fica marcado na lista.
  const [leitura, setLeitura] = useState('')
  const [retBip, setRetBip] = useState(null)
  const biparBoas = (e) => {
    e.preventDefault()
    const { ids } = parseIds(leitura)
    setLeitura('')
    if (!ids.length) return
    const achadas = [], jaAnalisadas = [], fora = []
    let ultimo = ''
    for (const id of ids) {
      const p = aAnalisar.find((x) => x.serial === id)
      if (p) { achadas.push(p.id); ultimo = id }
      else if (analisadas.some((x) => x.serial === id)) jaAnalisadas.push(id)
      else fora.push(id)
    }
    if (achadas.length) setMarcadas((m) => new Set([...m, ...achadas]))
    setRetBip({ ok: achadas.length, jaAnalisadas, fora, ultimo })
  }

  const concluir = async () => {
    if (aAnalisar.length) return avisar(`Ainda há ${aAnalisar.length} peça(s) recebida(s) sem análise.`)
    if (aguardandoIds(sel)) {
      if (!await confirmar(`O recebimento deste pedido (IDs identificados na chegada) ainda não foi concluído. Concluir o recebimento com ${sel.qtd_recebida} peça(s) e a análise?`)) return
      await concluirRecebimento(user, sel.id)
    }
    if (naoChegaram.length && !await confirmar(`${naoChegaram.length} peça(s) do pedido não chegaram. Concluir a análise mesmo assim?`)) return
    // Só as peças COM anomalia precisam de descrição técnica (nas boas o laudo já diz que funcionou normalmente).
    const semDescricao = analisadas.filter((p) => p.status === 'Ruim' && !p.parecer)
    if (semDescricao.length && !await confirmar(`${semDescricao.length} peça(s) com anomalia sem descrição técnica (${semDescricao.slice(0, 5).map((p) => p.serial).join(', ')}${semDescricao.length > 5 ? '…' : ''}). ` +
      'A descrição explica o defeito no laudo. Para preencher, clique em Cancelar e use a coluna "Descrição técnica" da tabela Analisadas. Concluir mesmo assim?')) return
    setOcupado(true)
    try {
      const { blob } = await concluirAnalise(user, sel.id)
      mostrarLaudo(blob, sel.numero, sel.id)
      guardar.del('sz_analise_pedido')
      recarregar()
    } catch (e) { avisar('Erro ao concluir: ' + e.message) }
    setOcupado(false)
  }

  const naoIniciada = sel && !sel.analise_iniciada_em && sel.status !== 'Em análise'
  const iniciar = async () => {
    setOcupado(true)
    try { await iniciarAnalise(user, sel.id); recarregar() } catch (e) { avisar(e.message) }
    setOcupado(false)
  }

  return (
    <>
    <QuadroLab compacto onAbrir={(p) => emAnalise.some((x) => x.id === p.id) && escolher(p.id)} />
    <div className="grid" style={{ gridTemplateColumns: 'minmax(240px, 1fr) minmax(0, 3fr)', alignItems: 'start' }}>
      <div className="card" style={{ padding: 12 }}>
        <h2 style={{ padding: '4px 6px 8px' }}>Pedidos para análise</h2>
        {!emAnalise.length && <div className="vazio">Nenhum pedido recebido aguardando análise.</div>}
        {emAnalise.map((p) => (
          <div key={p.id} onClick={() => escolher(p.id)} style={{ padding: '10px 10px', borderRadius: 10, cursor: 'pointer', marginBottom: 4,
            background: sel?.id === p.id ? 'var(--info-bg)' : undefined, border: '1px solid ' + (sel?.id === p.id ? '#b9cff0' : 'transparent') }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}><b className="mono">{p.numero}</b><Badge s={p.status} /></div>
            <div style={{ fontSize: 13.5 }}>{p.cliente}</div>
            <div className="muted" style={{ fontSize: 12.5 }}>{p.qtd_recebida}/{textoEsperada(p)} recebidas · {diasParado(p)}d parado</div>
            <div style={{ fontSize: 12.5, marginTop: 2 }}>{p.status === 'Em análise'
              ? <span style={{ color: 'var(--ok, #1a7f45)' }}>🔬 em análise{p.analise_iniciada_em ? ` desde ${fmtDataHora(p.analise_iniciada_em)}` : ''}</span>
              : <span className="muted">⏳ na fila · análise não iniciada</span>}</div>
          </div>
        ))}
        {concluidos.length > 0 && <>
          <h2 style={{ padding: '14px 6px 6px', fontSize: 15 }}>Concluídos recentemente</h2>
          {concluidos.map((p) => (
            <div key={p.id} style={{ padding: '8px 10px', borderRadius: 10, marginBottom: 4, border: '1px solid var(--line)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}><b className="mono">{p.numero}</b><Badge s={p.status}>{ETAPA[p.status]}</Badge></div>
              <div style={{ fontSize: 13 }}>{p.cliente}</div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
                <span className="muted" style={{ fontSize: 12 }}>{fmtData(p.concluido_em)}</span>
                {p.laudo_path && <button className="btn peq laranja" onClick={() => abrirLaudo(p.laudo_path, p.numero, p.id)}>📄 Laudo</button>}
              </div>
            </div>
          ))}
          <div className="muted" style={{ fontSize: 12, padding: '4px 6px' }}>Todos os pedidos e laudos: aba <b>Pedidos e laudos</b>.</div>
        </>}
      </div>

      {sel && (
        <div>
          <div className="card">
            <div className="linha-titulo">
              <h2><span className="mono">{sel.numero}</span> <small>· {sel.cliente} · aberto em {fmtData(sel.criado_em)} · recebido em {fmtData(sel.recebido_em)}</small></h2>
              <div className="dir"><button className="btn ok" disabled={ocupado} onClick={concluir}>{ocupado ? 'Gerando laudo…' : '✓ Concluir análise e gerar laudo'}</button></div>
            </div>
            {naoIniciada ? (
              <div className="alerta warn" style={{ marginBottom: 10 }}>
                <div><b>Análise ainda não iniciada.</b> Clique em Iniciar análise quando começar a verificar este pedido: o Suporte e a Gestão passam a ver que ele está em análise.</div>
                <div className="acoes"><button className="btn primario" disabled={ocupado} onClick={iniciar}>▶ Iniciar análise</button></div>
              </div>
            ) : sel.analise_iniciada_em && (
              <div className="muted" style={{ marginBottom: 8, fontSize: 13 }}>🔬 Análise iniciada em {fmtDataHora(sel.analise_iniciada_em)}{sel.analise_iniciada_por_nome ? ` por ${sel.analise_iniciada_por_nome}` : ''}</div>
            )}
            {sel.problema_reportado && <div className="alerta info" style={{ marginBottom: 10 }}><div><b>Problema reportado pelo cliente:</b> {sel.problema_reportado}</div></div>}
            <ListaAnexos pedido={sel} />
            {sel.atendimento_id && <div style={{ marginBottom: 10 }}><OrigemAtendimento pedido={sel} /></div>}
            <div className="chips">
              <span className="chip">A analisar<b>{aAnalisar.length}</b></span>
              {aAnalisar.some((p) => p.analise_rascunho) && <span className="chip" style={{ background: 'var(--warn-bg)' }}>⏸ Em andamento<b>{aAnalisar.filter((p) => p.analise_rascunho).length}</b></span>}
              <span className="chip">Boas<b>{pecas.filter((p) => p.status === 'Boa').length}</b></span>
              <span className="chip">Ruins<b>{pecas.filter((p) => p.status === 'Ruim').length}</b></span>
              <span className="chip">Não chegaram<b>{naoChegaram.length}</b></span>
              {totaisPorModelo(pecas).map(([m, n]) => <span key={m} className="chip">{m}<b>{n}</b></span>)}
            </div>
          </div>

          <div className="card localizar">
            <label className="campo" style={{ fontSize: 14 }}>🔎 Localizar peça neste pedido
              <div style={{ display: 'flex', gap: 8 }}>
                <input type="text" inputMode="numeric" value={busca} onChange={(e) => setBusca(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Escape') setBusca('') }}
                  placeholder="Digite ou bipe o ID (pode ser só o final, ex.: 3914)" aria-label="Localizar peça pelo ID" />
                {busca && <button type="button" className="btn" onClick={() => setBusca('')}>Limpar</button>}
              </div>
            </label>
            {termo && (
              <div style={{ marginTop: 10 }}>
                {!achadas.length ? (
                  <div className="alerta warn"><div>
                    Nenhuma peça deste pedido tem <b className="mono">{termo}</b> no ID.
                    {emOutroPedido && <> Esse ID está no pedido <b className="mono">{pedidoDe(emOutroPedido.pedido_id)?.numero || '—'}</b> ({pedidoDe(emOutroPedido.pedido_id)?.cliente || ''}).</>}
                  </div></div>
                ) : achadas.length > 6 ? (
                  <div className="muted" style={{ fontSize: 13.5 }}>{achadas.length} peças com <b className="mono">{termo}</b> no ID — as listas abaixo mostram só elas. Digite mais números para achar uma só.</div>
                ) : (
                  <div className="grid" style={{ gap: 8 }}>
                    {achadas.map((p) => (
                      <div key={p.id} className="achado-linha">
                        <b className="mono" style={{ fontSize: 17 }}>{realce(p.serial)}</b>
                        <span>{p.modelo}</span>
                        {p.status === 'Recebida' ? (p.analise_rascunho ? <span className="badge b-warn">⏸ em andamento</span> : <span className="badge b-info">A analisar</span>) : p.status === 'Esperada' ? <span className="badge b-neutro">Não chegou</span> : <Badge s={p.status} />}
                        <span className="acoes-achado">
                          {p.status === 'Recebida' && <>
                            <button className="btn ok peq" disabled={ocupado} onClick={() => umaBoa(p)}>✓ Sem anomalia</button>
                            <button className={'btn peq' + (p.analise_rascunho ? ' laranja' : '')} onClick={() => setRuim(p)}>{p.analise_rascunho ? '▶ Continuar análise' : 'Analisar…'}</button>
                          </>}
                          {p.status === 'Ruim' && <button className="btn peq" onClick={() => setRuim(p)}>Editar / fotos</button>}
                          {(p.status === 'Boa' || p.status === 'Ruim') && <button className="btn peq" onClick={async () => { await desfazerAnalise(user, p); recarregar() }}>Desfazer</button>}
                          {p.status === 'Esperada' && <span className="muted" style={{ fontSize: 13 }}>não foi bipada no recebimento</span>}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="card">
            <div className="linha-titulo">
              <h2>Peças a analisar <small>· {termo ? `${aAnalisarVis.length} de ${aAnalisar.length} (filtrando por ${termo})` : aAnalisar.length}</small></h2>
              <div className="dir">
                <button className="btn" onClick={() => setMarcadas(new Set(marcadasValidas.length === aAnalisar.length ? [] : aAnalisar.map((p) => p.id)))}>
                  {marcadasValidas.length === aAnalisar.length && aAnalisar.length ? 'Desmarcar todas' : 'Selecionar todas'}
                </button>
                <button className="btn ok" disabled={!marcadasValidas.length || ocupado} onClick={async () => {
                  setOcupado(true); await marcarBoas(user, sel.id, marcadasValidas); setMarcadas(new Set()); setRetBip(null); recarregar(); setOcupado(false)
                }}>✓ Sem anomalia ({marcadasValidas.length})</button>
              </div>
            </div>
            {aAnalisar.length > 0 && (
              <form onSubmit={biparBoas} style={{ marginBottom: 10 }}>
                <input type="text" className="bip-input" value={leitura} onChange={(e) => setLeitura(e.target.value)}
                  placeholder="Bipe (ou cole) as peças SEM ANOMALIA: elas ficam marcadas. Depois clique em ✓ Sem anomalia." />
                {retBip && (
                  <div className={'alerta ' + (retBip.fora.length || retBip.jaAnalisadas.length ? 'warn' : 'ok')} style={{ marginTop: 6, display: 'block' }}>
                    {retBip.ok > 0 && <>{retBip.ok} marcada(s){retBip.ok === 1 && <> (<span className="mono">{retBip.ultimo}</span>)</>}. </>}
                    {retBip.jaAnalisadas.length > 0 && <>Já analisada(s): <span className="mono">{retBip.jaAnalisadas.join(', ')}</span>. </>}
                    {retBip.fora.length > 0 && <>Não é deste pedido: <span className="mono">{retBip.fora.join(', ')}</span>.</>}
                    {' '}Total marcado: <b>{marcadasValidas.length}</b> de {aAnalisar.length}.
                  </div>
                )}
              </form>
            )}
            {!aAnalisar.length ? <div className="vazio">Todas as peças recebidas já foram analisadas.</div> : (
              <div className="tabela-rolagem">
                <table>
                  <thead><tr><th style={{ width: 36 }}></th><th>ID</th><th>Modelo</th><th>Problema reportado</th><th>Garantia</th><th>Andamento</th><th>Última comunicação</th><th></th></tr></thead>
                  <tbody>{!aAnalisarVis.length && <tr><td colSpan={8} className="vazio">Nenhuma peça a analisar com <b className="mono">{termo}</b> no ID.</td></tr>}
                  {aAnalisarVis.map((p) => (
                    <tr key={p.id} className={'clicavel' + (p.analise_rascunho ? ' em-andamento' : '')} onClick={() => alternar(p.id)}>
                      <td><input type="checkbox" checked={marcadas.has(p.id)} readOnly /></td>
                      <td className="mono">{realce(p.serial)}</td><td>{p.modelo}</td><td><Reportado peca={p} pedido={sel} /></td><td>{p.garantia ? <Badge s={p.garantia} /> : '—'}</td>
                      <td><Andamento peca={p} total={dados.cfg.diag.testes.length} /></td>
                      <td><CampoPeca peca={p} campo="ultima_comunicacao" tipo="datetime-local" /></td>
                      <td className="num"><button className={'btn peq' + (p.analise_rascunho ? ' laranja' : '')} onClick={(e) => { e.stopPropagation(); setRuim(p) }}>{p.analise_rascunho ? '▶ Continuar' : 'Analisar…'}</button></td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
          </div>

          <div className="card">
            <h2 style={{ marginBottom: 10 }}>Analisadas <small>· {termo ? `${analisadasVis.length} de ${analisadas.length}` : analisadas.length}</small></h2>
            {!analisadas.length ? <div className="vazio">Nada analisado ainda.</div> : (
              <div className="tabela-rolagem">
                <table>
                  <thead><tr><th>ID</th><th>Modelo</th><th>Resultado</th><th>Problema reportado</th><th>Problema identificado</th><th>Última comunicação</th><th>Descrição técnica (vai no laudo)</th><th>Fotos</th><th></th></tr></thead>
                  <tbody>{termo && !analisadasVis.length && <tr><td colSpan={9} className="vazio">Nenhuma peça analisada com <b className="mono">{termo}</b> no ID.</td></tr>}
                  {analisadasVis.map((p) => (
                    <tr key={p.id}>
                      <td className="mono">{realce(p.serial)}</td><td>{p.modelo}</td><td><Badge s={p.status} /></td><td><Reportado peca={p} pedido={sel} /></td><td>{p.problema || '—'}</td>
                      <td><CampoPeca peca={p} campo="ultima_comunicacao" tipo="datetime-local" /></td>
                      <td><CampoPeca peca={p} campo="parecer" tipo="text" /></td>
                      <td><Fotos peca={p} /></td>
                      <td className="num" style={{ whiteSpace: 'nowrap' }}>
                        {p.status === 'Ruim' && <button className="btn peq" onClick={() => setRuim(p)}>Editar / fotos</button>}{' '}
                        <button className="btn peq" onClick={async () => { await desfazerAnalise(user, p); recarregar() }}>Desfazer</button>
                      </td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
      {ruim && <FormAnalise peca={ruim} onClose={() => setRuim(null)} />}
    </div>
    </>
  )
}
