import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '../contexto.jsx'
import { AreaSoltar, Badge, Foto, Fotos, ListaAnexos, Modal, OrigemAtendimento, Reportado, abrirLaudo, mostrarLaudo, FotosPeca } from '../componentes.jsx'
import { voltarDaAnaliseTecnica, completarComunicacao, comunicacoes, concluirAnalise, concluirRecebimento, desfazerAnalise, enviarParaTecnico, iniciarAnalise, marcarBoas, marcarBoaComDados, registrarRuim, salvarDadosAnalise, salvarRascunhoAnalise } from '../lib/api.js'
import { ETAPA, ehTriagem, naAnaliseTecnica, podeConcluir, podeValidar, aguardandoIds, analiseFechada, diasParado, fmtData, fmtDataHora, fotosDe, parseIds, textoEsperada, totaisPorModelo, normalizarId } from '../lib/regras.js'
import { avisar, confirmar, guardar } from '../lib/dialogos.js'
import { ETAPAS, etapasDoSetor } from './QuadroLab.jsx'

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
  if (r.tecnico) return (
    <span title={`Enviada em ${fmtDataHora(r.tecnico.enviado_em)}${r.tecnico.enviado_por_nome ? ' por ' + r.tecnico.enviado_por_nome : ''}`}>
      <span className="badge b-navy">🔧 análise técnica</span>
      {r.tecnico.motivo && <div style={{ fontSize: 12.5, marginTop: 2 }}>{r.tecnico.motivo}</div>}
      <div className="muted" style={{ fontSize: 12 }}>enviada {fmtData(r.tecnico.enviado_em)} {hora(r.tecnico.enviado_em)}</div>
    </span>
  )
  return (
    <span title={`Salvo em ${fmtDataHora(r.salvo_em)}${r.salvo_por_nome ? ' por ' + r.salvo_por_nome : ''}`}>
      <span className="badge b-warn">⏸ em andamento · {(r.testes || []).length}/{total}</span>
      {r.pendencia && <div style={{ fontSize: 12.5, marginTop: 2 }}>{r.pendencia}</div>}
      <div className="muted" style={{ fontSize: 12 }}>salvo {fmtData(r.salvo_em)} {hora(r.salvo_em)}</div>
    </span>
  )
}

// Ficha de análise da peça: dá para fazer por etapas, salvar e voltar depois sem perder nada.
function FormAnalise({ peca, onClose, onConcluida }) {
  const { user, dados, recarregar } = useApp()
  const diag = dados.cfg.diag
  const triagem = ehTriagem(user)
  const emAberto = peca.status === 'Recebida'
  const envio = emAberto ? peca.analise_rascunho?.tecnico : null
  const soVer = triagem && !!envio // a triagem já enviou: agora quem conclui é o técnico
  const r = (emAberto && peca.analise_rascunho) || null
  const base = r || peca
  // Registros antigos (só texto) entram como "outro defeito".
  const [defeitos, setDefeitos] = useState(() => r ? (r.defeitos || []) : peca.defeitos?.length ? peca.defeitos.filter((d) => diag.defeitos.includes(d)) : [])
  const [outro, setOutro] = useState(() => r ? (r.outro || '') : peca.defeitos?.length ? peca.defeitos.filter((d) => !diag.defeitos.includes(d)).join(' · ') : peca.problema || '')
  const [testes, setTestes] = useState(base.testes || [])
  const [testesEm, setTestesEm] = useState((r && r.testes_em) || {})
  const [pendencia, setPendencia] = useState((r && r.pendencia) || '')
  const [causa, setCausa] = useState((r ? r.causa : peca.causa) || '')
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
  // O técnico consertou a peça: continua "com anomalia" no laudo (o defeito existia), mas vai para o estoque.
  const [reparado, setReparado] = useState(() => (r ? !!r.reparado : peca.reparo_resultado === 'Salvou'))
  const [reparoTxt, setReparoTxt] = useState(() => (r ? r.reparoTxt || '' : peca.reparo_descricao || ''))
  // Fotos do conserto: separadas das fotos da análise (essas vão ao cliente; as do conserto só no laudo interno)
  const [manterReparo, setManterReparo] = useState(() => (r ? r.fotos_reparo || [] : Array.isArray(peca.fotos_reparo) ? peca.fotos_reparo : []))
  const [novasReparo, setNovasReparo] = useState([])
  const addFotosReparo = (arqs) => { setMudou(true); setNovasReparo((l) => [...l, ...arqs.map((a) => ({ arquivo: a, previa: URL.createObjectURL(a) }))]) }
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
  // A garantia (coberta ou não) é decidida pelo Suporte na tratativa; aqui só a causa.
  const escolherCausa = (c) => { setMudou(true); setCausa(c) }
  const rascunho = () => ({ defeitos, outro, testes, testes_em: testesEm, pendencia: pendencia.trim(), causa, fotos: manter, fotos_reparo: manterReparo, parecer, ultimaCom, reparado, reparoTxt })
  // concluiu = a peça ficou com resultado (boa/defeito/reparada): a tela confere se falta só o laudo
  const executar = async (f, concluiu = false) => {
    setSalvando(true); setErro('')
    try { await f(); recarregar(); onClose(); if (concluiu) onConcluida?.(peca) } catch (e) { setErro(e.message); setSalvando(false) }
  }
  const guardarDepois = () => executar(() => salvarRascunhoAnalise(user, peca, rascunho(), novas.map((n) => n.arquivo), novasReparo.map((n) => n.arquivo)))
  // Fechar a ficha (✕, Esc ou clique fora) não perde o que foi feito: a peça fica "em andamento".
  const fechar = () => {
    if (salvando) return
    if (emAberto && !soVer && (mudou || novas.length || novasReparo.length)) return guardarDepois()
    onClose()
  }

  return (
    <Modal titulo={`${emAberto ? 'Análise da peça' : 'Peça com defeito'} · ${peca.serial}`} onClose={fechar} largura={760}>
      <p className="muted" style={{ marginTop: -6 }}>Modelo {peca.modelo}{peca.garantia && <> · prazo de garantia: <Badge s={peca.garantia} /></>}</p>
      <div className="alerta info" style={{ marginBottom: 12 }}><div><b>Problema reportado pelo cliente:</b> {peca.problema_reportado || 'não informado'}</div></div>
      {envio && <div className="alerta info" style={{ marginBottom: 12, borderLeft: '4px solid var(--navy)' }}><div>🔧 <b>Enviada para a análise técnica</b> em {fmtDataHora(envio.enviado_em)}{envio.enviado_por_nome ? ` por ${envio.enviado_por_nome}` : ''}.{envio.motivo && <> Motivo: <b>{envio.motivo}</b></>}{triagem && <> Aguardando o técnico.</>}</div></div>}
      {r && !envio && <div className="alerta warn" style={{ marginBottom: 12 }}><div>⏸ <b>Continuando a análise</b> salva em {fmtDataHora(r.salvo_em)}{r.salvo_por_nome ? ` por ${r.salvo_por_nome}` : ''}.</div></div>}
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
        {emAberto && <div className="separador-ficha">{triagem ? 'Se a peça não estiver ok (o técnico confirma)' : 'Se a peça tiver defeito'}</div>}
        <div className="campo"><span>{triagem ? 'Defeito suspeito (pode marcar mais de um · o técnico confirma)' : 'Defeito constatado (pode marcar mais de um · vai no laudo)'}</span>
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
        </div>
        <label className="campo">Descrição técnica deste equipamento (vai no laudo, na ficha dele)
          <textarea rows={3} value={parecer} onChange={(e) => mexeu(setParecer)(e.target.value)} placeholder="Ex.: conector com sinais de umidade, trilha da placa rompida próxima ao chip GSM" />
        </label>
        {!triagem && (
          <div className="campo" style={{ border: '1px solid ' + (reparado ? 'var(--ok)' : 'var(--line)'), borderRadius: 12, padding: '10px 12px', background: reparado ? 'var(--ok-bg)' : undefined }}>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 700, cursor: 'pointer' }}>
              <input type="checkbox" checked={reparado} onChange={(e) => { setMudou(true); setReparado(e.target.checked) }} />
              🔧 Consegui reparar esta peça (vai para o estoque)
            </label>
            {reparado && <>
              <textarea rows={2} value={reparoTxt} onChange={(e) => mexeu(setReparoTxt)(e.target.value)} style={{ marginTop: 8 }}
                placeholder="O que foi feito no reparo (vai no laudo). Ex.: botão substituído, testado e funcionando" aria-label="O que foi feito no reparo" />
              <div className="muted" style={{ fontSize: 12.5, marginTop: 4 }}>Marque acima o defeito que a peça tinha. No laudo ela sai com o defeito constatado e o reparo feito; na separação vai para o <b>estoque (reutilização)</b>.</div>
              <AreaSoltar onArquivos={addFotosReparo} aceitar={(f) => f.type.startsWith('image/')} texto="📥 Arraste aqui as fotos do conserto">
                <div style={{ fontWeight: 600, fontSize: 13.5, margin: '8px 0 6px' }}>Fotos do conserto ({manterReparo.length + novasReparo.length}) <span className="muted" style={{ fontWeight: 400 }}>· só no laudo interno, não vão ao cliente</span></div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  {manterReparo.map((f) => (
                    <span key={f} style={{ position: 'relative', display: 'inline-block' }}>
                      <Foto path={f} />
                      <button type="button" className="btn peq" title="Tirar esta foto" style={{ position: 'absolute', top: -6, right: -6, padding: '0 6px' }}
                        onClick={() => { setMudou(true); setManterReparo((l) => l.filter((x) => x !== f)) }}>✕</button>
                    </span>
                  ))}
                  {novasReparo.map((n, i) => (
                    <span key={n.previa} style={{ position: 'relative', display: 'inline-block' }}>
                      <img className="foto-mini" src={n.previa} alt="foto do conserto" />
                      <button type="button" className="btn peq" title="Tirar esta foto" style={{ position: 'absolute', top: -6, right: -6, padding: '0 6px' }}
                        onClick={() => setNovasReparo((l) => l.filter((_, j) => j !== i))}>✕</button>
                    </span>
                  ))}
                  <label className="btn peq" style={{ cursor: 'pointer' }}>📷 Fotos do conserto
                    <input type="file" accept="image/*" multiple style={{ display: 'none' }} aria-label="Adicionar fotos do conserto" onChange={(e) => { addFotosReparo([...e.target.files]); e.target.value = '' }} />
                  </label>
                </div>
              </AreaSoltar>
            </>}
          </div>
        )}
        <AreaSoltar onArquivos={addFotos} aceitar={(f) => f.type.startsWith('image/')} texto="📥 Arraste as fotos para cá (ou cole um print com Ctrl+V)">
          <div style={{ fontWeight: 600, fontSize: 13.5, marginBottom: 6 }}>Fotos da análise ({total}) <span className="muted" style={{ fontWeight: 400 }}>· vão no laudo do cliente</span></div>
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
        <div className="muted" style={{ fontSize: 13 }}>O destino da peça (estoque, devolver ao cliente, descarte ou Suntech) é definido depois que o Suporte fechar a tratativa com o cliente. A garantia (coberta ou não) também é decidida pelo Suporte.</div>
        {erro && <div className="alerta bad">{erro}</div>}
        <div className="acoes-ficha">
          {emAberto && !soVer && <button className="btn laranja" disabled={salvando} onClick={guardarDepois} title="Guarda tudo o que foi feito; a peça fica em andamento e você pode passar para a próxima">⏸ Salvar e continuar depois</button>}
          {emAberto && envio && <button className="btn" disabled={salvando}
            title="A peça foi enviada por engano: volta para a verificação, com o que já foi feito, e você pode concluir (ex.: sem anomalia)"
            onClick={async () => { if (await confirmar(`Tirar ${peca.serial} da análise técnica? Ela volta para a verificação e você pode concluir normalmente.`)) executar(() => voltarDaAnaliseTecnica(user, peca)) }}>↩ Tirar da análise técnica (enviei por engano)</button>}
          {emAberto && triagem && !envio && <button className="btn primario" disabled={salvando}
            title="A peça não está ok: vai para o técnico fazer a análise final, com o que você já viu"
            onClick={() => executar(() => enviarParaTecnico(user, peca, rascunho(), novas.map((n) => n.arquivo), [todosDefeitos.join(' · '), pendencia.trim()].filter(Boolean).join(' — ')))}>🔧 Enviar para análise técnica</button>}
          {emAberto && !soVer && <button className="btn ok" disabled={salvando || todosDefeitos.length > 0} title={todosDefeitos.length ? 'Há defeito marcado: tire o defeito ou salve como peça com defeito' : ''}
            onClick={() => executar(() => marcarBoaComDados(user, peca, { testes, parecer, ultima_comunicacao: deCampo(ultimaCom), fotosManter: manter, fotosNovas: novas.map((n) => n.arquivo) }), true)}>✓ Concluir: sem anomalia</button>}
          {!triagem && <button className={'btn ' + (reparado ? 'ok' : 'primario')} disabled={!todosDefeitos.length || (reparado && !reparoTxt.trim()) || salvando}
            title={!todosDefeitos.length ? 'Marque o defeito constatado' : reparado && !reparoTxt.trim() ? 'Descreva o que foi feito no reparo' : ''}
            onClick={() => executar(async () => {
            const r2 = novas.length || novasReparo.length ? await salvarRascunhoAnalise(user, peca, rascunho(), novas.map((n) => n.arquivo), novasReparo.map((n) => n.arquivo)) : null
            await registrarRuim(user, peca, { problema: todosDefeitos.join(' · '), defeitos: todosDefeitos, testes, causa,
              fotosManter: r2 ? r2.fotos : manter, fotosNovas: [], parecer, ultima_comunicacao: deCampo(ultimaCom),
              reparo: reparado ? { descricao: reparoTxt } : null, fotosReparo: r2 ? r2.fotos_reparo : manterReparo })
          }, emAberto)}>{salvando ? 'Salvando…' : reparado ? (emAberto ? '🔧 Concluir: reparada → estoque' : '🔧 Salvar reparada → estoque') : emAberto ? 'Concluir: peça com defeito' : 'Salvar peça com defeito'}</button>}
        </div>
        {emAberto && <div className="muted" style={{ fontSize: 12.5 }}>Se fechar a ficha sem concluir, o que foi feito fica salvo e a peça aparece como <b>em andamento</b> na lista.</div>}
        {emAberto && triagem && <div className="muted" style={{ fontSize: 12.5 }}>Peça ok: <b>✓ Concluir: sem anomalia</b> (segue para a destinação). Peça com problema: <b>🔧 Enviar para análise técnica</b> — o técnico faz a análise final e as fotos do defeito. Com tudo analisado, você ou o técnico gera o laudo.</div>}
      </div>
    </Modal>
  )
}

// ---- Bipar a caixa (QR code da etiqueta) para começar a análise ----
const RE_CAIXA = /\b(TRI|SC|DEV|AST|EST|REP|DESC)-\d{4}-\d{4}\b/i
const SITUACAO_PECA = { Recebida: 'A verificar', Boa: 'Sem anomalia', Ruim: 'Com anomalia', Esperada: 'Não chegou' }
const situacaoPeca = (p) => (p.status === 'Ruim' && p.reparo_resultado === 'Salvou' ? '🔧 Reparada → estoque' : SITUACAO_PECA[p.status] || p.status)

// O leitor manda "Enter" a cada linha do QR (o do recebimento tem várias): junta o que chega em
// sequência rápida e entrega o texto inteiro de uma vez.
function useLeitorQr(aoLer) {
  const buffer = useRef('')
  const timer = useRef(null)
  const [texto, setTexto] = useState('')
  const aoTeclar = (e) => {
    if (e.key !== 'Enter') return
    e.preventDefault()
    buffer.current += (buffer.current ? '\n' : '') + texto
    setTexto('')
    clearTimeout(timer.current)
    timer.current = setTimeout(() => { const b = buffer.current.trim(); buffer.current = ''; if (b) aoLer(b) }, 300)
  }
  return { value: texto, onChange: (e) => setTexto(e.target.value), onKeyDown: aoTeclar }
}

// Lista da esquerda: só as etapas de cada perfil (o resto fica no Quadro do setor).
const SECOES_PERFIL = { laboratorio: ['triagem', 'laudo'], tecnico: ['tecnica', 'laudo'], gestao: ['triagem', 'tecnica', 'laudo'] }

export default function Analise({ irPara }) {
  const { user, dados, recarregar } = useApp()
  const triagem = ehTriagem(user)
  const validador = podeValidar(user) // edita a análise técnica das peças
  const conclui = podeConcluir(user) // validação final e laudo do pedido
  const qtdTecnica = (pid) => dados.pecas.filter((x) => x.pedido_id === pid && naAnaliseTecnica(x)).length
  const emAnalise = dados.pedidos.filter((p) => ['Recebido parcial', 'Recebido', 'Em análise'].includes(p.status))
    .map((p) => ({ p, t: qtdTecnica(p.id) })).sort((a, b) => (podeValidar(user) ? (b.t > 0) - (a.t > 0) : 0)).map((x) => x.p)
  const [selId, setSelId] = useState(() => guardar.get('sz_analise_pedido'))
  const porEtapa = useMemo(() => etapasDoSetor(dados), [dados])
  const secoes = (SECOES_PERFIL[user.perfil] || ['triagem', 'tecnica', 'laudo']).map((id) => ETAPAS.find((e) => e.id === id))
  const listados = secoes.flatMap((e) => porEtapa[e.id].map((x) => x.p)).filter((p) => emAnalise.includes(p))
  const sel = emAnalise.find((p) => p.id === selId) || listados[0] || null
  const [marcadas, setMarcadas] = useState(new Set())
  const [ruim, setRuim] = useState(null)
  const [fotosDaPeca, setFotosDaPeca] = useState(null)
  const [ocupado, setOcupado] = useState(false)

  const pecas = useMemo(() => (sel ? dados.pecas.filter((p) => p.pedido_id === sel.id).sort((a, b) => a.serial.localeCompare(b.serial)) : []), [dados, sel])
  const recebidas = pecas.filter((p) => p.status === 'Recebida')
  const naTecnica = recebidas.filter(naAnaliseTecnica)
  const aAnalisar = recebidas.filter((p) => !naAnaliseTecnica(p)) // triagem
  const analisadas = pecas.filter((p) => p.status === 'Boa' || p.status === 'Ruim')
  const naoChegaram = pecas.filter((p) => p.status === 'Esperada')

  // Localizar uma peça pelo ID (inteiro ou só o final), sem precisar do Ctrl+F.
  const [busca, setBusca] = useState('')
  // aceita também o número completo da etiqueta (ex.: ST410G 351541098874504 → 109887450)
  const termo = normalizarId(busca.replace(/\D/g, ''))
  const casa = (p) => !termo || p.serial.includes(termo)
  const aAnalisarVis = aAnalisar.filter(casa)
  const naTecnicaVis = naTecnica.filter(casa)
  const [motivoLote, setMotivoLote] = useState('')
  const enviarMarcadas = async () => {
    setOcupado(true)
    try { for (const p of aAnalisar.filter((x) => marcadas.has(x.id))) await enviarParaTecnico(user, p, null, [], motivoLote) }
    catch (e) { avisar(e.message) }
    setMarcadas(new Set()); setMotivoLote(''); setRetBip(null); recarregar(); setOcupado(false)
  }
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
      else if (analisadas.some((x) => x.serial === id) || naTecnica.some((x) => x.serial === id)) jaAnalisadas.push(id)
      else fora.push(id)
    }
    if (achadas.length) setMarcadas((m) => new Set([...m, ...achadas]))
    setRetBip({ ok: achadas.length, jaAnalisadas, fora, ultimo })
  }

  const concluir = async () => {
    if (naTecnica.length) return avisar(`Ainda há ${naTecnica.length} peça(s) na análise técnica sem conclusão.`)
    if (aAnalisar.length) return avisar(`Ainda há ${aAnalisar.length} peça(s) recebida(s) sem análise (triagem).`)
    if (aguardandoIds(sel)) {
      if (!await confirmar(`O recebimento deste pedido (IDs identificados na chegada) ainda não foi concluído. Concluir o recebimento com ${sel.qtd_recebida} peça(s) e a análise?`)) return
      await concluirRecebimento(user, sel.id)
    }
    if (naoChegaram.length && !await confirmar(`${naoChegaram.length} peça(s) do pedido não chegaram. Concluir a análise mesmo assim?`)) return
    // Só as peças COM anomalia precisam de descrição técnica (nas boas o laudo já diz que funcionou normalmente).
    const semDescricao = analisadas.filter((p) => p.status === 'Ruim' && !p.parecer && !(p.reparo_resultado === 'Salvou' && p.reparo_descricao))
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

  // Falta só o laudo: tudo analisado e o pedido ainda aberto.
  const faltaLaudo = sel && pecas.length > 0 && !aAnalisar.length && !naTecnica.length && analisadas.length > 0
  // Concluiu a última peça: pergunta na hora se já gera o laudo (validação final).
  const [perguntarLaudo, setPerguntarLaudo] = useState(null)
  useEffect(() => {
    if (!perguntarLaudo || !conclui || ocupado) return
    const p = dados.pecas.find((x) => x.id === perguntarLaudo.pecaId)
    if (!p || p.status === 'Recebida') return // espera os dados atualizarem
    setPerguntarLaudo(null)
    if (sel?.id !== perguntarLaudo.pedidoId || !faltaLaudo) return
    confirmar(`Todas as peças de ${sel.numero} foram analisadas. Fazer a validação final e gerar o laudo agora?`).then((ok) => ok && concluir())
  }, [perguntarLaudo, dados]) // eslint-disable-line react-hooks/exhaustive-deps

  const naoIniciada = sel && !sel.analise_iniciada_em && sel.status !== 'Em análise'
  const iniciar = async () => {
    setOcupado(true)
    try { await iniciarAnalise(user, sel.id); recarregar() } catch (e) { avisar(e.message) }
    setOcupado(false)
  }

  // Caixa bipada: { pedidoId } quando abriu um pedido desta tela; { erro } quando não deu.
  const [caixa, setCaixa] = useState(null)
  const [verPecas, setVerPecas] = useState(false)
  const campoCaixa = useRef(null)
  const lotesTodos = [...dados.lotesSc, ...(dados.lotesTriagem || [])]
  const caixaAberta = caixa?.pedidoId && sel?.id === caixa.pedidoId
  const lerCaixa = (texto) => {
    const m = texto.match(RE_CAIXA)
    if (!m) {
      // sem número de caixa: se já tem caixa aberta, trata como ID de peça e abre a análise dela
      const id = normalizarId((texto.match(/\S*\d{6,}\S*/) || [''])[0].replace(/\D/g, ''))
      if (!id) return setCaixa({ erro: 'Não reconheci esse código. Bipe o QR code da etiqueta da caixa.' })
      if (!caixaAberta) return setCaixa({ erro: `${id}: bipe primeiro o QR code da caixa.` })
      const p = pecas.find((x) => x.serial === id)
      if (!p) {
        const outra = dados.pecas.find((x) => x.serial === id)
        const ped = outra && pedidoDe(outra.pedido_id)
        return setCaixa({ ...caixa, aviso: { ok: false, txt: `${id} não é desta caixa${ped ? ` · está no pedido ${ped.numero}` : ''}.` } })
      }
      if (p.status === 'Esperada') return setCaixa({ ...caixa, aviso: { ok: false, txt: `${id} consta no pedido mas não chegou.` } })
      if (p.status !== 'Recebida') return setCaixa({ ...caixa, aviso: { ok: false, txt: `${id} já foi analisada: ${situacaoPeca(p)}.` } })
      setCaixa({ ...caixa, aviso: { ok: true, txt: `${id}: análise aberta.` } })
      setRuim(p)
      return
    }
    const num = m[0].toUpperCase()
    const tipo = num.split('-')[0]
    if (['EST', 'REP', 'DESC'].includes(tipo)) return setCaixa({ erro: `${num} é uma caixa da destinação (já analisada). Use as telas Destinação da triagem ou Consultar caixa.` })
    let ped = dados.pedidos.find((p) => String(p.numero).toUpperCase() === num)
    if (!ped) {
      const lote = lotesTodos.find((l) => String(l.numero).toUpperCase() === num)
      if (lote) {
        ped = dados.pedidos.find((p) => p.id === lote.pedido_id || (lote.pedido_numero && p.numero === lote.pedido_numero))
        if (!ped) {
          const tri = lote.recebimento_via === 'Triagem em lotes'
          if (lote.status === 'Cancelado') return setCaixa({ erro: `${num}: este lote foi cancelado.` })
          return setCaixa({ erro: tri
            ? `${num}: a tratativa desta caixa ainda não foi iniciada (situação: ${lote.status}). Inicie em Triagem em lotes.`
            : `${num}: este lote ainda está com o Suporte (situação: ${lote.status}), não virou pedido.` })
        }
      }
    }
    if (!ped) return setCaixa({ erro: `${num} não foi encontrado no sistema.` })
    if (!emAnalise.some((p) => p.id === ped.id)) return setCaixa({ erro: `${ped.numero} não está na análise agora: ${ETAPA[ped.status] || ped.status}.` })
    escolher(ped.id)
    setVerPecas(false)
    setCaixa({ pedidoId: ped.id, numeroLido: num })
  }
  const leitorCaixa = useLeitorQr(lerCaixa)
  const proxima = aAnalisar.find((p) => p.analise_rascunho) || aAnalisar[0]

  return (
    <>
    <div className="card" style={{ borderLeft: '4px solid var(--navy)' }}>
      <label className="campo" style={{ fontSize: 15, marginBottom: 0 }}><b>📷 Bipar caixa</b>
        <input ref={campoCaixa} className="bip-input" {...leitorCaixa} aria-label="Bipar o QR code da caixa"
          placeholder={caixaAberta ? 'Bipe o ID de uma peça para abrir a análise, ou outra caixa…' : 'Bipe o QR code da etiqueta da caixa…'} />
      </label>
      {caixa?.erro && <div className="alerta bad" style={{ marginTop: 10 }}><div>{caixa.erro}</div></div>}
      {caixaAberta && (() => {
        const boas = pecas.filter((p) => p.status === 'Boa').length, ruins = pecas.filter((p) => p.status === 'Ruim').length
        const pronta = !aAnalisar.length && !naTecnica.length
        return (
          <div style={{ marginTop: 12 }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
              <span className="mono" style={{ fontSize: 26, fontWeight: 800 }}>{sel.numero}</span>
              <span style={{ fontSize: 16 }}>{sel.cliente}</span>
              {sel.origem && <span className="chip">{sel.origem}</span>}
              <Badge s={sel.status} />
            </div>
            <div className="chips" style={{ margin: '10px 0' }}>
              <span className="chip">Peças na caixa<b>{pecas.filter((p) => p.status !== 'Esperada').length}</b></span>
              <span className="chip" style={aAnalisar.length ? { background: 'var(--warn-bg)' } : undefined}>A verificar<b>{aAnalisar.length}</b></span>
              {naTecnica.length > 0 && <span className="chip" style={{ background: 'var(--info-bg)' }}>🔧 Análise técnica<b>{naTecnica.length}</b></span>}
              <span className="chip">Sem anomalia<b>{boas}</b></span>
              <span className="chip">Com anomalia<b>{ruins}</b></span>
              {pecas.some((p) => p.reparo_resultado === 'Salvou') && <span className="chip" style={{ background: 'var(--ok-bg)' }}>🔧 Reparadas<b>{pecas.filter((p) => p.reparo_resultado === 'Salvou').length}</b></span>}
              {naoChegaram.length > 0 && <span className="chip">Não chegaram<b>{naoChegaram.length}</b></span>}
              {totaisPorModelo(pecas.filter((p) => p.status !== 'Esperada')).map(([m, n]) => <span key={m} className="chip">{m}<b>{n}</b></span>)}
            </div>
            <div className="acoes" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {naoIniciada && <button className="btn primario" disabled={ocupado} onClick={iniciar}>▶ Iniciar análise</button>}
              {proxima && <button className={'btn' + (naoIniciada ? '' : ' primario')} onClick={() => setRuim(proxima)}>
                {proxima.analise_rascunho ? '▶ Continuar' : '🔬 Analisar'} a próxima peça · <span className="mono">{proxima.serial}</span></button>}
              {aAnalisar.length > 0 && <button className="btn" onClick={() => document.querySelector('.card-verificar')?.scrollIntoView({ behavior: 'smooth' })}>✓ Marcar várias sem anomalia ↓</button>}
              {pronta && conclui && <button className="btn ok" disabled={ocupado} onClick={concluir}>✓ Validação final: concluir e gerar laudo</button>}
              {pronta && !conclui && <span className="muted" style={{ alignSelf: 'center' }}>Tudo verificado nesta caixa: falta a validação final.</span>}
              <button className="btn" onClick={() => setVerPecas((v) => !v)}>{verPecas ? 'Esconder as peças' : `Ver as peças da caixa`}</button>
            </div>
            {caixa.aviso && <div className={'alerta ' + (caixa.aviso.ok ? 'ok' : 'bad')} style={{ marginTop: 10 }}><div>{caixa.aviso.txt}</div></div>}
            {!caixa.aviso && aAnalisar.length > 0 && <div className="muted" style={{ marginTop: 8, fontSize: 13 }}>Dica: bipe o ID de uma peça no campo acima para abrir a análise dela direto.</div>}
            {verPecas && (
              <div className="tabela-rolagem" style={{ maxHeight: '45vh', marginTop: 10 }}>
                <table>
                  <thead><tr><th>#</th><th>ID</th><th>Modelo</th><th>Situação</th><th></th></tr></thead>
                  <tbody>{pecas.map((p, i) => (
                    <tr key={p.id}>
                      <td>{i + 1}</td><td className="mono" style={{ fontWeight: 700 }}>{p.serial}</td><td>{p.modelo || '—'}</td>
                      <td>{naAnaliseTecnica(p) ? '🔧 Análise técnica' : p.analise_rascunho && p.status === 'Recebida' ? '⏸ Em andamento' : situacaoPeca(p)}</td>
                      <td className="num">{p.status === 'Recebida' && !naAnaliseTecnica(p) && <button className="btn peq" onClick={() => setRuim(p)}>{p.analise_rascunho ? '▶ Continuar' : 'Analisar…'}</button>}</td>
                    </tr>))}</tbody>
                </table>
              </div>
            )}
          </div>
        )
      })()}
    </div>
    <div className="grid" style={{ gridTemplateColumns: 'minmax(240px, 1fr) minmax(0, 3fr)', alignItems: 'start' }}>
      <div className="card" style={{ padding: 12 }}>
        {secoes.map((sec) => (
          <div key={sec.id} style={{ marginBottom: 8 }}>
            <h2 style={{ padding: '4px 6px 2px', borderLeft: `4px solid ${sec.cor}`, paddingLeft: 8 }}>{sec.icone} {sec.id === 'triagem' ? 'Em triagem' : sec.titulo} <small>· {porEtapa[sec.id].length}</small></h2>
            <div className="muted" style={{ fontSize: 12.5, padding: '0 6px 6px 12px' }}>{sec.dica}</div>
            {!porEtapa[sec.id].length && <div className="vazio" style={{ padding: 10 }}>{sec.id === 'triagem' ? 'Nenhuma campanha em triagem. Bipe a caixa acima para começar.' : 'Nenhuma agora.'}</div>}
            {porEtapa[sec.id].map(({ p, n, total, feitas }) => (
              <div key={p.id} onClick={() => escolher(p.id)} style={{ padding: '10px 10px', borderRadius: 10, cursor: 'pointer', marginBottom: 4,
                background: sel?.id === p.id ? 'var(--info-bg)' : undefined, border: '1px solid ' + (sel?.id === p.id ? 'var(--info)' : 'var(--line)') }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}><b className="mono">{p.numero}</b><span className="muted" style={{ fontSize: 12 }}>{diasParado(p)}d parado</span></div>
                <div style={{ fontSize: 13.5, fontWeight: 600 }}>{p.cliente}</div>
                <div style={{ fontSize: 12.5 }}>
                  {sec.id === 'triagem' && <><b>{n}</b> para verificar · {feitas}/{total} prontas</>}
                  {sec.id === 'tecnica' && <><b>{n}</b> {n === 1 ? 'peça' : 'peças'} com o técnico</>}
                  {sec.id === 'laudo' && <span style={{ color: 'var(--ok)', fontWeight: 700 }}>📄 tudo analisado · falta o laudo</span>}
                </div>
                {sec.id === 'triagem' && total > 0 && <div className="progresso" style={{ marginTop: 4, height: 5 }}><div style={{ width: `${(feitas / total) * 100}%` }} /></div>}
              </div>
            ))}
          </div>
        ))}
        {/* O resto fica nas telas do Quadro do setor */}
        <div style={{ borderTop: '1px solid var(--line)', paddingTop: 8, display: 'flex', flexDirection: 'column', gap: 4 }}>
          {ETAPAS.filter((e) => ['fila', 'triagem', 'tecnica', 'laudo'].includes(e.id) && !secoes.some((x) => x.id === e.id)).map((e) => (
            <button key={e.id} className="btn peq" style={{ justifyContent: 'space-between', display: 'flex' }} onClick={() => irPara?.('quadro-' + e.id)} title={e.dica}>
              <span>{e.icone} {e.titulo}</span><b>{porEtapa[e.id].length} →</b></button>
          ))}
          <button className="btn peq" style={{ justifyContent: 'space-between', display: 'flex' }} onClick={() => irPara?.('quadro-finalizados')} title="análise concluída e laudo gerado">
            <span>✅ Finalizados</span><b>→</b></button>
        </div>
      </div>

      {sel && (
        <div>
          <div className="card">
            <div className="linha-titulo">
              <h2><span className="mono">{sel.numero}</span> <small>· {sel.cliente} · aberto em {fmtData(sel.criado_em)} · recebido em {fmtData(sel.recebido_em)}</small></h2>
              <div className="dir">{conclui
                ? <button className="btn ok" disabled={ocupado} onClick={concluir}>{ocupado ? 'Gerando laudo…' : '✓ Validação final: concluir e gerar laudo'}</button>
                : <span className="muted" style={{ fontSize: 13 }} >Validação final e laudo: <b>Laboratório ou Técnico</b></span>}</div>
            </div>
            {naoIniciada ? (
              <div className="alerta warn" style={{ marginBottom: 10 }}>
                <div><b>Análise ainda não iniciada.</b> Clique em Iniciar análise quando começar a verificar este pedido: o Suporte e a Gestão passam a ver que ele está em análise.</div>
                <div className="acoes"><button className="btn primario" disabled={ocupado} onClick={iniciar}>▶ Iniciar análise</button></div>
              </div>
            ) : sel.analise_iniciada_em && (
              <div className="muted" style={{ marginBottom: 8, fontSize: 13 }}>🔬 Análise iniciada em {fmtDataHora(sel.analise_iniciada_em)}{sel.analise_iniciada_por_nome ? ` por ${sel.analise_iniciada_por_nome}` : ''}</div>
            )}
            {faltaLaudo && (
              <div className="alerta ok" style={{ marginBottom: 10, borderLeft: '4px solid var(--ok)' }}>
                <div><b>✅ Todas as peças foram analisadas.</b> {conclui ? 'Falta a validação final para gerar o laudo e liberar o pedido.' : 'Falta a validação final, que gera o laudo.'}</div>
                {conclui && <div className="acoes"><button className="btn ok" disabled={ocupado} onClick={concluir}>{ocupado ? 'Gerando laudo…' : '📄 Gerar o laudo agora'}</button></div>}
              </div>
            )}
            {sel.problema_reportado && <div className="alerta info" style={{ marginBottom: 10 }}><div><b>Problema reportado pelo cliente:</b> {sel.problema_reportado}</div></div>}
            <ListaAnexos pedido={sel} />
            {sel.atendimento_id && <div style={{ marginBottom: 10 }}><OrigemAtendimento pedido={sel} /></div>}
            <div className="chips">
              <span className="chip">Triagem<b>{aAnalisar.length}</b></span>
              <span className="chip" style={naTecnica.length ? { background: 'var(--info-bg)' } : undefined}>🔧 Análise técnica<b>{naTecnica.length}</b></span>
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
                        {p.status === 'Recebida' ? (naAnaliseTecnica(p) ? <span className="badge b-navy">🔧 análise técnica</span> : p.analise_rascunho ? <span className="badge b-warn">⏸ em andamento</span> : <span className="badge b-info">A analisar</span>) : p.status === 'Esperada' ? <span className="badge b-neutro">Não chegou</span> : <Badge s={p.status} />}
                        <span className="acoes-achado">
                          {p.status === 'Recebida' && (!naAnaliseTecnica(p) || validador) && <>
                            <button className="btn ok peq" disabled={ocupado} onClick={() => umaBoa(p)}>✓ Sem anomalia</button>
                            <button className={'btn peq' + (p.analise_rascunho ? ' laranja' : '')} onClick={() => setRuim(p)}>{p.analise_rascunho ? '▶ Continuar análise' : 'Analisar…'}</button>
                          </>}
                          {p.status === 'Recebida' && naAnaliseTecnica(p) && !validador && <button className="btn peq" onClick={() => setRuim(p)}>Ver envio</button>}
                          {p.status === 'Ruim' && validador && <button className="btn peq" onClick={() => setRuim(p)}>Editar / fotos</button>}
                          {p.status === 'Boa' && <button className="btn peq" onClick={() => setFotosDaPeca(p)}>📷 Fotos</button>}
                          {(p.status === 'Boa' || (p.status === 'Ruim' && validador)) && <button className="btn peq" onClick={async () => { await desfazerAnalise(user, p); recarregar() }}>Desfazer</button>}
                          {p.status === 'Esperada' && <span className="muted" style={{ fontSize: 13 }}>não foi bipada no recebimento</span>}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {(naTecnica.length > 0 || validador) && (
          <div className="card" style={{ borderLeft: '4px solid var(--navy)' }}>
            <h2 style={{ marginBottom: 6 }}>🔧 Análise técnica <small>· {termo ? `${naTecnicaVis.length} de ${naTecnica.length}` : naTecnica.length}</small></h2>
            <p className="muted" style={{ marginTop: 0, fontSize: 13 }}>{validador
              ? 'Peças que a triagem enviou porque não estavam ok. Faça a análise final: confirme o defeito, coloque as fotos e a descrição técnica (vai no laudo) — ou conclua sem anomalia.'
              : 'Peças que você enviou ao técnico. Ele faz a análise final e as fotos do defeito. Quando ele terminar, o laudo já pode ser gerado aqui.'}</p>
            {!naTecnica.length ? <div className="vazio">Nenhuma peça na análise técnica.</div> : (
              <div className="tabela-rolagem">
                <table>
                  <thead><tr><th>ID</th><th>Modelo</th><th>Problema reportado</th><th>Enviada pela triagem</th><th>Testes feitos</th><th>Fotos</th><th></th></tr></thead>
                  <tbody>{termo && !naTecnicaVis.length && <tr><td colSpan={7} className="vazio">Nenhuma peça na análise técnica com <b className="mono">{termo}</b> no ID.</td></tr>}
                  {naTecnicaVis.map((p) => (
                    <tr key={p.id}>
                      <td className="mono"><b>{realce(p.serial)}</b></td><td>{p.modelo}</td><td><Reportado peca={p} pedido={sel} /></td>
                      <td><Andamento peca={p} total={dados.cfg.diag.testes.length} /></td>
                      <td>{(p.analise_rascunho.testes || []).length}/{dados.cfg.diag.testes.length}</td>
                      <td>{(p.analise_rascunho.fotos || []).length || '—'}</td>
                      <td className="num">{validador
                        ? <button className="btn peq primario" onClick={() => setRuim(p)}>🔧 Analisar</button>
                        : <button className="btn peq" onClick={() => setRuim(p)}>Ver</button>}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
          </div>
          )}

          <div className="card card-verificar">
            <div className="linha-titulo">
              <h2>{triagem ? 'Triagem: peças a verificar' : 'Triagem: peças ainda não verificadas'} <small>· {termo ? `${aAnalisarVis.length} de ${aAnalisar.length} (filtrando por ${termo})` : aAnalisar.length}</small></h2>
              <div className="dir">
                <button className="btn" onClick={() => setMarcadas(new Set(marcadasValidas.length === aAnalisar.length ? [] : aAnalisar.map((p) => p.id)))}>
                  {marcadasValidas.length === aAnalisar.length && aAnalisar.length ? 'Desmarcar todas' : 'Selecionar todas'}
                </button>
                <button className="btn ok" disabled={!marcadasValidas.length || ocupado} onClick={async () => {
                  setOcupado(true); await marcarBoas(user, sel.id, marcadasValidas); setMarcadas(new Set()); setRetBip(null); recarregar(); setOcupado(false)
                }}>✓ Sem anomalia ({marcadasValidas.length})</button>
                {triagem && <button className="btn primario" disabled={!marcadasValidas.length || ocupado} onClick={enviarMarcadas}
                  title="As peças marcadas não estão ok: vão para o técnico fazer a análise final">🔧 Enviar para técnico ({marcadasValidas.length})</button>}
              </div>
            </div>
            {aAnalisar.length > 0 && (
              <form onSubmit={biparBoas} style={{ marginBottom: 10 }}>
                <input type="text" className="bip-input" value={leitura} onChange={(e) => setLeitura(e.target.value)}
                  placeholder={triagem ? 'Bipe (ou cole) as peças: elas ficam marcadas. Depois clique em ✓ Sem anomalia ou em 🔧 Enviar para técnico.' : 'Bipe (ou cole) as peças SEM ANOMALIA: elas ficam marcadas. Depois clique em ✓ Sem anomalia.'} />
                {triagem && marcadasValidas.length > 0 && (
                  <input type="text" value={motivoLote} onChange={(e) => setMotivoLote(e.target.value)} style={{ marginTop: 6 }}
                    placeholder="Motivo para o técnico (opcional, vale para as marcadas que forem enviadas) · ex.: não comunica, não liga" />
                )}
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
            {!aAnalisar.length ? <div className="vazio">{naTecnica.length ? 'Triagem concluída: as demais peças estão na análise técnica.' : 'Todas as peças recebidas já foram analisadas.'}</div> : (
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
                      <td className="mono">{realce(p.serial)}</td><td>{p.modelo}</td><td><Badge s={p.status} />{p.reparo_resultado === 'Salvou' && <div style={{ fontSize: 12, color: 'var(--ok)', fontWeight: 700, marginTop: 2 }} title={p.reparo_descricao || ''}>🔧 Reparada → estoque</div>}</td><td><Reportado peca={p} pedido={sel} /></td><td>{p.problema || '—'}</td>
                      <td><CampoPeca peca={p} campo="ultima_comunicacao" tipo="datetime-local" /></td>
                      <td><CampoPeca peca={p} campo="parecer" tipo="text" /></td>
                      <td><Fotos peca={p} /></td>
                      <td className="num" style={{ whiteSpace: 'nowrap' }}>
                        {p.status === 'Ruim' && validador && <button className="btn peq" onClick={() => setRuim(p)}>Editar / fotos</button>}
                        {p.status === 'Boa' && <button className="btn peq" onClick={() => setFotosDaPeca(p)}>📷 Fotos</button>}{' '}
                        {(p.status === 'Boa' || validador) && <button className="btn peq" onClick={async () => { await desfazerAnalise(user, p); recarregar() }}>Desfazer</button>}
                      </td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
      {ruim && <FormAnalise peca={ruim} onClose={() => setRuim(null)} onConcluida={(p) => setPerguntarLaudo({ pecaId: p.id, pedidoId: p.pedido_id })} />}
      {fotosDaPeca && <FotosPeca peca={fotosDaPeca} onClose={() => setFotosDaPeca(null)} />}
    </div>
    </>
  )
}
