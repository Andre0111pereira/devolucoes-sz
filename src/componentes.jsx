import React, { useEffect, useState } from 'react'
import { useApp } from './contexto.jsx'
import { interacoesDoAtendimento, urlArquivo, listar, adicionarAnexos, atualizarAtendimento, desfazerAnalise, gerarLaudo, laudoAtualizado, laudoCliente, laudoInterno, montarEmailResultado, relatorioCliente, salvarFotosPeca, laudoIndividual, laudosIndividuaisZip, laudosIndividuaisPdf, reabrirAnalise, removerAnexo, voltarParaTratativa } from './lib/api.js'
import { nomeTratativa, aguardandoIds, analiseFechada, atendimentoVazio, diasParado, fmtData, fmtDataHora, fotosDe, textoEsperada, totaisPorModelo } from './lib/regras.js'
import { CamposAtendimento, EscolherAnexos } from './atendimento.jsx'
import { backend } from './lib/backend.js'
import { avisar, baixarArquivo, confirmar } from './lib/dialogos.js'

const COR_STATUS = {
  'Pendente de chegada': 'b-warn', 'Recebido parcial': 'b-info', Recebido: 'b-info',
  'Em análise': 'b-navy', 'Análise concluída': 'b-info', 'Aguardando destinação': 'b-warn', Finalizado: 'b-ok',
  Esperada: 'b-neutro', Recebida: 'b-info', Boa: 'b-ok', Ruim: 'b-bad',
  Aberto: 'b-bad', Resolvido: 'b-ok', Dentro: 'b-ok', Fora: 'b-bad', 'Sem data de saída': 'b-neutro',
  'Em atendimento': 'b-navy', 'Aguardando cliente': 'b-warn', 'Virou pedido': 'b-info', Cancelado: 'b-neutro',
  Montando: 'b-neutro', Enviado: 'b-warn', Retornado: 'b-ok', Consertada: 'b-ok', 'Sem conserto/descarte': 'b-bad',
}
// Link para conversar no WhatsApp (abre o WhatsApp Web ou o aplicativo) com uma mensagem já escrita.
// Aceita o telefone como foi digitado: (11) 98765-4321, 11987654321, +55 11 9…
export function linkWhatsApp(telefone, mensagem) {
  let d = String(telefone || '').replace(/\D/g, '').replace(/^0+/, '')
  if (d.length === 10 || d.length === 11) d = '55' + d // DDD + número: Brasil
  if (d.length < 12 || d.length > 13) return null
  return `https://wa.me/${d}` + (mensagem ? `?text=${encodeURIComponent(mensagem)}` : '')
}
export function Telefone({ numero, mensagem }) {
  if (!numero) return <>—</>
  const url = linkWhatsApp(numero, mensagem)
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
      <span>{numero}</span>
      {url && <a className="btn peq" href={url} target="_blank" rel="noopener noreferrer" title="Abrir conversa no WhatsApp"
        style={{ background: '#25D366', color: '#fff', borderColor: '#25D366', padding: '1px 8px', textDecoration: 'none' }}
        onClick={(e) => e.stopPropagation()}>WhatsApp</a>}
    </span>
  )
}
export const saudacao = (nome) => `Olá${nome ? `, ${String(nome).trim().split(/\s+/)[0]}` : ''}! Aqui é do Suporte da Santos & Zanon`

// Atendimento (ticket) que originou o pedido: de onde veio e tudo o que aconteceu nele.
const ICONE_HIST = { abertura: '🎫', nota: '📝', contato: '📞', status: '🔁', pedido: '📦', edicao: '✏️' }
export function OrigemAtendimento({ pedido }) {
  const { dados, atualizado } = useApp()
  const atd = pedido?.atendimento_id ? dados.atendimentos?.find((a) => a.id === pedido.atendimento_id) : null
  const [aberto, setAberto] = useState(false)
  const [hist, setHist] = useState(null)
  useEffect(() => {
    if (!atd || !aberto) return
    let vivo = true
    interacoesDoAtendimento(atd.id).then((h) => vivo && setHist(h)).catch(() => vivo && setHist([]))
    return () => { vivo = false }
  }, [atd?.id, atd?.atualizado_em, atualizado, aberto])
  if (!pedido?.atendimento_id) return null
  if (!atd) return <span className="badge b-info">Origem: atendimento {pedido.chamado || ''}</span>
  return (
    <>
      <button type="button" className="btn peq" title="Ver de onde veio o pedido e o que aconteceu no atendimento" onClick={() => setAberto(true)}>
        🎫 Histórico do atendimento <span className="mono">{atd.numero}</span>
      </button>
      {aberto && (
        <Modal titulo={`Atendimento ${atd.numero} · ${atd.cliente}`} onClose={() => setAberto(false)} largura={720}>
          <div className="chips" style={{ marginBottom: 8 }}>
            <Badge s={atd.status} />
            <span className="chip">{atd.canal}</span>
            <span className="chip">{atd.categoria}</span>
            <span className="chip">Aberto em {fmtDataHora(atd.criado_em)} pelo {atd.criado_por_nome}</span>
          </div>
          <div><b>{atd.assunto}</b></div>
          {atd.descricao && <div style={{ whiteSpace: 'pre-wrap', fontSize: 14, marginTop: 2 }}>{atd.descricao}</div>}
          {(atd.contato_nome || atd.contato_telefone) && <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>Contato: {[atd.contato_nome, atd.contato_telefone, atd.contato_email].filter(Boolean).join(' · ')}</div>}
          {atd.solucao && <div className="alerta ok" style={{ marginTop: 8 }}><div><b>Solução:</b> {atd.solucao}</div></div>}
          <h3 style={{ fontSize: 15, margin: '12px 0 6px' }}>Histórico</h3>
          <div style={{ borderLeft: '2px solid var(--line)', paddingLeft: 10 }}>
            {hist === null && <div className="muted">Carregando…</div>}
            {hist?.map((h) => (
              <div key={h.id} style={{ marginBottom: 8 }}>
                <div className="muted" style={{ fontSize: 12.5 }}>{ICONE_HIST[h.tipo] || '•'} {fmtDataHora(h.em)} · {h.por_nome}{h.tipo === 'contato' ? ' · contato com o cliente' : h.tipo === 'nota' ? ' · nota interna' : ''}</div>
                <div style={{ whiteSpace: 'pre-wrap', fontSize: 14 }}>{h.texto}</div>
              </div>
            ))}
          </div>
        </Modal>
      )}
    </>
  )
}

export const Badge = ({ s, children }) => <span className={'badge ' + (COR_STATUS[s] || 'b-neutro')}>{children || s || '—'}</span>

// Área onde dá para ARRASTAR arquivos (do Explorer, da área de trabalho, do WhatsApp Web…).
export function AreaSoltar({ onArquivos, aceitar = () => true, children, texto = 'Arraste os arquivos para cá' }) {
  const [sobre, setSobre] = useState(false)
  return (
    <div className={'area-soltar' + (sobre ? ' sobre' : '')}
      onDragOver={(e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; setSobre(true) } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setSobre(false) }}
      onDrop={(e) => {
        e.preventDefault(); setSobre(false)
        const todos = [...e.dataTransfer.files]
        const ok = todos.filter(aceitar)
        if (ok.length) onArquivos(ok)
        if (ok.length < todos.length) avisarDepois(`${todos.length - ok.length} arquivo(s) ignorado(s): tipo não aceito aqui.`)
      }}>
      {children}
      <div className="area-soltar-dica">{sobre ? '⬇ Solte aqui' : texto}</div>
    </div>
  )
}
const avisarDepois = (m) => setTimeout(() => avisar(m), 0)

// Clique no fundo escuro fecha a janela — mas só um clique de verdade (apertou E soltou no fundo).
// Arrastar a barra de rolagem do fundo, ou selecionar um texto e soltar fora, não fecha mais.
export function cliqueNoFundo(fechar) {
  let apertouNoFundo = false
  const naBarra = (e) => e.clientX >= e.currentTarget.clientWidth || e.clientY >= e.currentTarget.clientHeight
  return {
    onMouseDown: (e) => { apertouNoFundo = e.target === e.currentTarget && !naBarra(e) },
    onClick: (e) => { if (apertouNoFundo && e.target === e.currentTarget && !naBarra(e)) fechar(); apertouNoFundo = false },
  }
}

export function Modal({ titulo, onClose, children, largura }) {
  useEffect(() => {
    const f = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', f)
    return () => window.removeEventListener('keydown', f)
  }, [onClose])
  return (
    <div className="fundo-modal" {...cliqueNoFundo(onClose)}>
      <div className="modal" style={largura ? { width: largura } : null}>
        <button className="btn peq fechar" onClick={onClose}>Fechar ✕</button>
        <h2 style={{ marginBottom: 14 }}>{titulo}</h2>
        {children}
      </div>
    </div>
  )
}

export function Foto({ path }) {
  const [url, setUrl] = useState(null)
  const [grande, setGrande] = useState(false)
  useEffect(() => { let vivo = true; urlArquivo(path).then((u) => vivo && setUrl(u)); return () => { vivo = false } }, [path])
  if (!path) return <span className="muted">—</span>
  if (!url) return <span className="muted">…</span>
  return (
    <>
      <img className="foto-mini" src={url} alt="foto da peça" onClick={(e) => { e.stopPropagation(); setGrande(true) }} />
      {grande && (
        <Modal titulo="Foto da peça" onClose={() => setGrande(false)}>
          <img src={url} alt="foto da peça" style={{ maxWidth: '100%', maxHeight: '75vh', display: 'block', margin: '0 auto', borderRadius: 8 }} />
        </Modal>
      )}
    </>
  )
}

// Várias fotos da peça, lado a lado (clique amplia).
export function Fotos({ peca }) {
  const lista = fotosDe(peca)
  if (!lista.length) return <span className="muted">—</span>
  return <span style={{ display: 'inline-flex', gap: 4, flexWrap: 'wrap' }}>{lista.map((f) => <Foto key={f} path={f} />)}</span>
}

// ---- Laudo em PDF ----
// O laudo abre numa janela dentro do sistema (com Baixar e Abrir em nova aba),
// em vez de window.open depois de carregar o arquivo, que o Chrome bloqueia como pop-up.
export function abrirLaudo(path, nome, pedidoId) {
  window.dispatchEvent(new CustomEvent('sz-laudo', { detail: { path, nome, pedidoId } }))
}
export function mostrarLaudo(blob, nome, pedidoId, titulo) {
  window.dispatchEvent(new CustomEvent('sz-laudo', { detail: { blob, nome, pedidoId, titulo } }))
}

// Abre no visualizador os laudos individuais juntos (cada equipamento numa folha), prontos para imprimir.
export async function abrirIndividuais(pedidoId, soAnomalia, aoMudar) {
  aoMudar?.('Montando…')
  try { const r = await laudosIndividuaisPdf(pedidoId, { soAnomalia }); mostrarLaudo(r.blob, r.nome) } catch (e) { avisar(e.message) }
  aoMudar?.('')
}

export function VisualizadorLaudo() {
  const { user, recarregar } = useApp()
  const [pedido, setPedido] = useState(null) // { path?, blob?, nome, pedidoId? }
  const [versao, setVersao] = useState('cliente') // cliente = laudo guardado, sem destinação; interna = com destinação
  const [email, setEmail] = useState(false)
  const [arq, setArq] = useState(null) // { blob, previa, link }
  const [erro, setErro] = useState('')
  const [montando, setMontando] = useState('')
  const quadro = React.useRef(null)
  const online = backend.modo === 'online'
  const imprimir = () => {
    try { quadro.current.contentWindow.focus(); quadro.current.contentWindow.print() } catch { if (arq?.link) window.open(arq.link, '_blank') }
  }

  useEffect(() => {
    const f = (e) => { setPedido(e.detail); setVersao('cliente') }
    window.addEventListener('sz-laudo', f)
    return () => window.removeEventListener('sz-laudo', f)
  }, [])

  useEffect(() => {
    if (!pedido) return
    let vivo = true, criado = null
    setArq(null); setErro('')
    ;(async () => {
      try {
        let blob = null, caminho = pedido.path
        if (versao === 'interna') blob = await laudoInterno(pedido.pedidoId)
        else {
          if (pedido.pedidoId) {
            // Sempre montado na hora, com as fotos e os dados atuais. Laboratório e Gestão também
            // atualizam o laudo guardado; o Suporte só vê (não grava).
            if (online) {
              const novo = await laudoAtualizado(user, pedido.pedidoId)
              if (novo) { blob = novo; recarregar() }
              const [p] = await listar('pedidos', { id: pedido.pedidoId })
              caminho = p?.laudo_path || caminho
            } else {
              blob = user.perfil === 'suporte' ? await laudoCliente(pedido.pedidoId) : await gerarLaudo(user, pedido.pedidoId)
              caminho = null
            }
          }
          blob = blob || pedido.blob
        }
        const urlGuardado = versao === 'cliente' && caminho ? await urlArquivo(caminho) : null
        if (!blob) {
          if (!urlGuardado) throw new Error('Arquivo do laudo não encontrado.')
          blob = await (await fetch(urlGuardado)).blob()
        }
        const falhas = blob.fotosFalharam || [], semFoto = blob.semFoto || []
        blob = new Blob([blob], { type: 'application/pdf' })
        // Online, a pré-visualização usa o arquivo guardado; localmente, um link temporário.
        let previa = urlGuardado
        if (!online) { criado = URL.createObjectURL(blob); previa = criado }
        if (vivo) setArq({ blob, previa, link: online ? urlGuardado : criado, falhas, semFoto })
      } catch (e) { if (vivo) setErro(e.message) }
    })()
    return () => { vivo = false; if (criado) URL.revokeObjectURL(criado) }
  }, [pedido, versao])

  if (!pedido) return null
  const arquivo = pedido.titulo ? `${pedido.titulo}.pdf` : `Laudo ${pedido.nome || ''}${versao === 'interna' ? ' - interno' : ''}.pdf`
  return (
    <Modal titulo={pedido.titulo || `Laudo ${pedido.nome || ''}`} onClose={() => setPedido(null)} largura={1000}>
      {pedido.pedidoId && (
        <div className="linha-titulo">
          <div className="seg">
            <button className={versao === 'cliente' ? 'on' : ''} onClick={() => setVersao('cliente')}>Para o cliente</button>
            <button className={versao === 'interna' ? 'on' : ''} onClick={() => setVersao('interna')}>Interno (com destinação)</button>
          </div>
          <span className="muted">{versao === 'cliente'
            ? 'Problema reportado, problema identificado e foto. Esta é a versão que pode ser enviada ao cliente.'
            : 'Inclui destinação e depósito. Uso interno, não enviar ao cliente.'}</span>
        </div>
      )}
      {erro && <div className="alerta bad">{erro}</div>}
      {!arq && !erro && <div className="vazio">Carregando o laudo…</div>}
      {arq && (
        <>
          {arq.falhas?.length > 0 && (
            <div className="alerta warn" style={{ marginBottom: 10 }}><div>
              <b>⚠ {arq.falhas.length} foto(s) não carregaram</b> e ficaram fora do laudo (ID {[...new Set(arq.falhas)].join(', ')}). Feche e abra o laudo de novo; se continuar, ponha a foto de novo pelo botão 📷 da peça.
            </div></div>
          )}
          {arq.semFoto?.length > 0 && (
            <div className="alerta warn" style={{ marginBottom: 10 }}><div>
              <b>⚠ {arq.semFoto.length} peça(s) com anomalia sem foto:</b> ID {arq.semFoto.join(', ')}. Ponha as fotos pelo botão 📷 da peça (no detalhe do pedido) e monte de novo.
            </div></div>
          )}
          <div className="chips" style={{ marginBottom: 10 }}>
            {arq.previa && <button className="btn primario" onClick={imprimir}>🖨 Imprimir</button>}
            <button className="btn laranja" onClick={() => baixarArquivo(arquivo, arq.blob)}>⬇ Baixar PDF</button>
            {arq.link && <a className="btn" href={arq.link} target="_blank" rel="noreferrer">Abrir em nova aba</a>}
            {pedido.pedidoId && <button className="btn" disabled={!!montando} title="Um laudo por equipamento com anomalia, cada um numa folha, com as fotos" onClick={() => abrirIndividuais(pedido.pedidoId, true, setMontando)}>{montando || '🖨 Individuais com anomalia'}</button>}
            {pedido.pedidoId && <button className="btn" onClick={() => setEmail(true)}>📧 E-mail do resultado</button>}
          </div>
          {arq.previa
            ? <iframe ref={quadro} title="Laudo" src={arq.previa} style={{ width: '100%', height: '72vh', border: '1px solid var(--line)', borderRadius: 8 }} />
            : <div className="alerta info">A versão interna não fica guardada no sistema: use <b>Baixar PDF</b> para abrir.</div>}
        </>
      )}
      {email && <EmailResultado pedido={{ id: pedido.pedidoId, numero: pedido.nome }} onClose={() => setEmail(false)} />}
    </Modal>
  )
}

// Mostra o relato da peça só quando é diferente do relato do pedido inteiro.
export function Reportado({ peca, pedido }) {
  const r = peca.problema_reportado
  if (!r) return <span className="muted">—</span>
  if (pedido?.problema_reportado && r === pedido.problema_reportado) return <span className="muted">igual ao pedido</span>
  return <span>{r}</span>
}

export function DiasParado({ pedido, limite }) {
  const d = diasParado(pedido)
  if (pedido.status === 'Finalizado') return <span className="muted">—</span>
  const cls = pedido.status === 'Pendente de chegada' && d > limite ? 'b-bad' : d > limite ? 'b-warn' : 'b-neutro'
  return <span className={'badge ' + cls}>{d} {d === 1 ? 'dia' : 'dias'}</span>
}

// ---- Dados do atendimento no detalhe do pedido ----
export function Anexo({ anexo, onRemover }) {
  const [url, setUrl] = useState(null)
  const [ver, setVer] = useState(false)
  useEffect(() => {
    let vivo = true
    urlArquivo(anexo.path).then((u) => { if (vivo) setUrl(u) }).catch(() => {})
    return () => { vivo = false }
  }, [anexo.path])
  const baixar = async () => { try { baixarArquivo(anexo.nome, await (await fetch(url)).blob()) } catch (e) { avisar('Não foi possível abrir o anexo.') } }
  const imagem = anexo.tipo?.startsWith('image/')
  const video = anexo.tipo?.startsWith('video/')
  return (
    <span className="chip" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
      {imagem ? '🖼' : video ? '🎬' : '📄'}
      {url ? (imagem || video ? <a href="#" onClick={(e) => { e.preventDefault(); setVer(true) }}>{anexo.nome}</a> : <a href="#" onClick={(e) => { e.preventDefault(); baixar() }}>{anexo.nome}</a>) : anexo.nome}
      <span className="muted" style={{ fontSize: 12 }}>{fmtData(anexo.em)} · {anexo.por}</span>
      {onRemover && <button className="btn peq" style={{ padding: '0 6px' }} title="Remover anexo" onClick={onRemover}>✕</button>}
      {ver && <Modal titulo={anexo.nome} onClose={() => setVer(false)}>{video
        ? <video src={url} controls autoPlay playsInline style={{ width: '100%', maxHeight: '75vh', background: '#000', borderRadius: 8 }} />
        : <img src={url} alt={anexo.nome} style={{ maxWidth: '100%', maxHeight: '75vh', display: 'block', margin: '0 auto' }} />}</Modal>}
    </span>
  )
}

// Anexos do cliente (fotos, vídeos, PDF) só para consulta — usado na tela de análise do laboratório.
export function ListaAnexos({ pedido }) {
  const anexos = pedido?.anexos || []
  if (!anexos.length) return null
  return (
    <div className="alerta info" style={{ marginBottom: 10, flexDirection: 'column', alignItems: 'stretch' }}>
      <b>Anexos do cliente ({anexos.length})</b>
      <div className="chips" style={{ marginTop: 6 }}>{anexos.map((a) => <Anexo key={a.path} anexo={a} />)}</div>
    </div>
  )
}

function DadosAtendimento({ pedido }) {
  const { user, dados, recarregar } = useApp()
  const [editando, setEditando] = useState(false)
  const [valor, setValor] = useState(null)
  const [novos, setNovos] = useState([])
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)
  const abrir = () => {
    const v = atendimentoVazio()
    for (const k of Object.keys(v)) if (pedido[k] != null) v[k] = pedido[k]
    setValor(v); setNovos([]); setErro(''); setEditando(true)
  }
  const linha = (rot, val) => (val ? <div><span className="muted">{rot}:</span> {val}</div> : null)
  const anexos = pedido.anexos || []
  return (
    <div className="card" style={{ padding: '12px 14px', marginBottom: 12, background: 'var(--bg-2)' }}>
      <div className="linha-titulo" style={{ marginBottom: 6 }}>
        <b>Dados do atendimento</b>
        {pedido.envio_forma && <span className="badge b-info">{pedido.envio_forma}</span>}
        <div className="dir"><button className="btn peq" onClick={abrir}>✏️ Editar dados / anexar</button></div>
      </div>
      <div className="grid g3" style={{ gap: 4, fontSize: 14 }}>
        {linha('Contato', pedido.contato_nome)}
        {linha('Telefone', pedido.contato_telefone && <Telefone numero={pedido.contato_telefone} mensagem={`${saudacao(pedido.contato_nome)}, sobre o pedido ${pedido.numero}.`} />)}
        {linha('Parou em', pedido.parou_em && fmtData(pedido.parou_em))}
      </div>
      {anexos.length > 0 && <div className="chips" style={{ marginTop: 8 }}>{anexos.map((a) => <Anexo key={a.path} anexo={a}
        onRemover={async () => { if (await confirmar(`Remover o anexo "${a.nome}"?`)) { await removerAnexo(user, pedido.id, a.path); recarregar() } }} />)}</div>}
      {editando && (
        <Modal titulo={`Dados do atendimento · ${pedido.numero}`} onClose={() => setEditando(false)}>
          <CamposAtendimento valor={valor} onChange={setValor} />
          <div style={{ marginTop: 12 }}><EscolherAnexos arquivos={novos} onChange={setNovos} /></div>
          {erro && <div className="alerta bad" style={{ marginTop: 10 }}>{erro}</div>}
          <div style={{ marginTop: 14 }}>
            <button className="btn primario" disabled={salvando} onClick={async () => {
              setSalvando(true); setErro('')
              try {
                await atualizarAtendimento(user, pedido.id, valor)
                if (novos.length) await adicionarAnexos(user, pedido.id, novos)
                recarregar(); setEditando(false)
              } catch (e) { setErro(e.message) }
              setSalvando(false)
            }}>{salvando ? 'Salvando…' : 'Salvar'}</button>
          </div>
        </Modal>
      )}
    </div>
  )
}

// E-mail "Resultado de Análise" pronto para colar no Outlook (Responder a todos no e-mail da Logística).
async function copiarHtml(html, texto, previa) {
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([texto], { type: 'text/plain' }) })])
    return true
  } catch {
    // sem acesso direto à área de transferência: seleciona a prévia (isolada dos estilos do sistema) e copia
    const doc = previa?.contentDocument
    if (doc?.body) {
      const sel = doc.getSelection(), r = doc.createRange()
      r.selectNodeContents(doc.body); sel.removeAllRanges(); sel.addRange(r)
      let ok = false
      try { ok = doc.execCommand('copy') } catch { ok = false }
      sel.removeAllRanges()
      if (ok) return true
    }
    return copiarSelecionando(html, true)
  }
}
function copiarSelecionando(conteudo, rico) {
  const sel = window.getSelection()
  let ok = false
  if (rico) {
    // Cópia escondida dentro de um "shadow root": os estilos do sistema não chegam nela,
    // então só vai para o Outlook o que o próprio e-mail define.
    const host = document.createElement('div')
    host.style.cssText = 'position:fixed;left:-10000px;top:0;all:initial'
    document.body.appendChild(host)
    const raiz = host.attachShadow({ mode: 'open' })
    const d = document.createElement('div')
    d.style.cssText = 'font-family:Arial,sans-serif;color:#1a1a1a'
    d.innerHTML = conteudo
    raiz.appendChild(d)
    const r = document.createRange(); r.selectNodeContents(d); sel.removeAllRanges(); sel.addRange(r)
    try { ok = document.execCommand('copy') } catch { ok = false }
    sel.removeAllRanges(); host.remove()
    return ok
  }
  const t = document.createElement('textarea')
  t.style.cssText = 'position:fixed;left:-10000px;top:0;opacity:0'
  t.value = conteudo
  document.body.appendChild(t); t.select()
  try { ok = document.execCommand('copy') } catch { ok = false }
  sel.removeAllRanges(); t.remove()
  return ok
}

export function EmailResultado({ pedido, onClose }) {
  const [m, setM] = useState(null)
  const [erro, setErro] = useState('')
  const [copiado, setCopiado] = useState('')
  const previa = React.useRef(null)
  useEffect(() => { montarEmailResultado(pedido.id).then(setM).catch((e) => setErro(e.message)) }, [pedido.id])
  const copiar = async (oque) => {
    const ok = oque === 'assunto' ? await navigator.clipboard.writeText(m.assunto).then(() => true, () => copiarSelecionando(m.assunto, false)) : await copiarHtml(m.html, m.texto, previa.current)
    setCopiado(ok ? oque : 'erro')
    setTimeout(() => setCopiado(''), 4000)
  }
  return (
    <Modal titulo={`E-mail do resultado · ${pedido.numero}`} onClose={onClose} largura={760}>
      <div className="alerta info" style={{ marginBottom: 10, display: 'block' }}>
        <b>Como enviar:</b> no Outlook, abra o e-mail da Logística deste pedido e clique em <b>Responder a todos</b>.
        Clique em <b>📋 Copiar e-mail</b> aqui e cole no Outlook (<b>Ctrl+V</b>). Depois anexe a planilha e o laudo (botões abaixo) e envie.
      </div>
      {copiado && <div className={'alerta ' + (copiado === 'erro' ? 'bad' : 'ok')} style={{ marginBottom: 10 }}><div>{copiado === 'erro' ? 'Não consegui copiar. Selecione a prévia (Ctrl+A dentro dela) e copie com Ctrl+C.' : copiado === 'assunto' ? 'Assunto copiado.' : 'E-mail copiado. Agora é só colar no Outlook com Ctrl+V.'}</div></div>}
      {erro && <div className="alerta bad">{erro}</div>}
      {!m && !erro && <div className="vazio">Montando o e-mail…</div>}
      {m && (
        <>
          <div style={{ marginBottom: 10, fontSize: 14 }}><b>Assunto sugerido:</b> {m.assunto}</div>
          <div style={{ marginBottom: 10, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button className="btn primario" onClick={() => copiar('email')}>📋 Copiar e-mail</button>
            <button className="btn" onClick={() => copiar('assunto')}>Copiar assunto</button>
            {m.anexos.map((x) => <button key={x.nome} className="btn" onClick={() => baixarArquivo(x.nome, x.blob)}>⬇ {x.nome}</button>)}
          </div>
          <iframe ref={previa} title="Prévia do e-mail" srcDoc={m.html} style={{ width: '100%', height: 480, border: '1px solid var(--line)', borderRadius: 12, background: '#fff' }} />
        </>
      )}
    </Modal>
  )
}

// Relatório para o cliente (PDF + planilha): problemas, equipamentos analisados e aptos para reutilização.
export function RelatorioCliente({ pedido, onClose }) {
  const [r, setR] = useState(null)
  const [erro, setErro] = useState('')
  const url = React.useMemo(() => (r ? URL.createObjectURL(r.pdf) : null), [r])
  useEffect(() => { relatorioCliente(pedido.id).then(setR).catch((e) => setErro(e.message)) }, [pedido.id])
  useEffect(() => () => url && URL.revokeObjectURL(url), [url])
  return (
    <Modal titulo={`Relatório para o cliente · ${pedido.numero}`} onClose={onClose} largura={900}>
      <div className="alerta info" style={{ marginBottom: 10, display: 'block' }}>
        Problemas observados, lista dos equipamentos analisados
        e os equipamentos aptos para reutilização. Baixe o PDF para enviar ao cliente; a planilha traz as mesmas linhas.
      </div>
      {erro && <div className="alerta bad">{erro}</div>}
      {!r && !erro && <div className="vazio">Montando o relatório…</div>}
      {r && (
        <>
          <div style={{ marginBottom: 10, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <button className="btn laranja" onClick={() => baixarArquivo(`${r.nome}.pdf`, r.pdf)}>⬇ Baixar PDF</button>
            <button className="btn" onClick={() => baixarArquivo(`${r.nome}.xlsx`, r.xlsx)}>⬇ Baixar planilha (.xlsx)</button>
            <span className="muted">{r.resumo.total} analisados · <b style={{ color: 'var(--ok, #18784a)' }}>{r.resumo.boas} aptos para reutilização</b> · <b style={{ color: 'var(--bad, #b42828)' }}>{r.resumo.ruins} com anomalia</b></span>
          </div>
          <iframe title="Prévia do relatório" src={url} style={{ width: '100%', height: 620, border: '1px solid var(--line)', borderRadius: 12, background: '#fff' }} />
        </>
      )}
    </Modal>
  )
}

// Fotos de uma peça já concluída (sem anomalia ou com defeito): acrescentar ou tirar, e o laudo é refeito.
export function FotosPeca({ peca, onClose }) {
  const { user, recarregar } = useApp()
  const [manter, setManter] = useState(fotosDe(peca))
  const [novas, setNovas] = useState([])
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState('')
  const addFotos = (arqs) => setNovas((l) => [...l, ...arqs.map((a) => ({ arquivo: a, previa: URL.createObjectURL(a) }))])
  useEffect(() => {
    const colar = (e) => { const imgs = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/')); if (imgs.length) { e.preventDefault(); addFotos(imgs) } }
    window.addEventListener('paste', colar)
    return () => window.removeEventListener('paste', colar)
  }, [])
  const salvar = async () => {
    setSalvando(true); setErro('')
    try { await salvarFotosPeca(user, peca, manter, novas.map((n) => n.arquivo)); recarregar(); onClose() } catch (e) { setErro(e.message); setSalvando(false) }
  }
  return (
    <Modal titulo={`Fotos · ${peca.serial}`} onClose={() => !salvando && onClose()} largura={640}>
      <p className="muted" style={{ marginTop: -6 }}>Modelo {peca.modelo} · {peca.status === 'Boa' ? 'sem anomalia' : 'com defeito'}. As fotos vão no laudo, na ficha deste equipamento.</p>
      <AreaSoltar onArquivos={addFotos} aceitar={(f) => f.type.startsWith('image/')} texto="📥 Arraste as fotos para cá (ou cole um print com Ctrl+V)">
        <div style={{ fontWeight: 600, fontSize: 13.5, marginBottom: 6 }}>Fotos ({manter.length + novas.length})</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          {manter.map((f) => (
            <span key={f} style={{ position: 'relative', display: 'inline-block' }}>
              <Foto path={f} />
              <button type="button" className="btn peq" title="Tirar esta foto" style={{ position: 'absolute', top: -6, right: -6, padding: '0 6px' }} onClick={() => setManter((l) => l.filter((x) => x !== f))}>✕</button>
            </span>
          ))}
          {novas.map((n, i) => (
            <span key={n.previa} style={{ position: 'relative', display: 'inline-block' }}>
              <img className="foto-mini" src={n.previa} alt="nova foto" />
              <button type="button" className="btn peq" title="Tirar esta foto" style={{ position: 'absolute', top: -6, right: -6, padding: '0 6px' }} onClick={() => setNovas((l) => l.filter((_, j) => j !== i))}>✕</button>
            </span>
          ))}
          <label className="btn peq" style={{ cursor: 'pointer' }}>📷 Adicionar fotos
            <input type="file" accept="image/*" multiple style={{ display: 'none' }} onChange={(e) => { addFotos([...e.target.files]); e.target.value = '' }} />
          </label>
        </div>
      </AreaSoltar>
      {erro && <div className="alerta bad" style={{ marginTop: 10 }}>{erro}</div>}
      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <button className="btn primario" disabled={salvando} onClick={salvar}>{salvando ? 'Salvando…' : 'Salvar fotos'}</button>
        <button className="btn" disabled={salvando} onClick={onClose}>Cancelar</button>
      </div>
    </Modal>
  )
}

export function DetalhePedido({ pedido, onClose }) {
  const { dados, user, recarregar } = useApp()
  const pecas = dados.pecas.filter((p) => p.pedido_id === pedido.id).sort((a, b) => a.serial.localeCompare(b.serial))
  const atual = dados.pedidos.find((p) => p.id === pedido.id) || pedido
  const podeEditar = user.perfil !== 'suporte'
  const [verEmail, setVerEmail] = useState(false)
  const [verRelatorio, setVerRelatorio] = useState(false)
  const [fotosDaPeca, setFotosDaPeca] = useState(null)
  const [gerandoZip, setGerandoZip] = useState('')
  const analisadas = pecas.filter((p) => p.status === 'Boa' || p.status === 'Ruim')
  const ruinsPed = pecas.filter((p) => p.status === 'Ruim').length
  const [montando, setMontando] = useState('')
  const abrirIndividual = async (p) => { try { const r = await laudoIndividual(p.id); mostrarLaudo(r.blob, r.nome.replace(/^Laudo /, '').replace(/\.pdf$/, '')) } catch (e) { avisar('Não foi possível gerar o laudo: ' + e.message) } }
  const baixarZip = async () => {
    setGerandoZip('Gerando…')
    try { const r = await laudosIndividuaisZip(atual.id, (n, t) => setGerandoZip(`Gerando ${n} de ${t}…`)); baixarArquivo(r.nome, r.blob) } catch (e) { avisar('Não foi possível gerar os laudos: ' + e.message) }
    setGerandoZip('')
  }
  return (
    <Modal titulo={`${atual.numero} · ${atual.cliente}`} onClose={onClose}>
      {verEmail && <EmailResultado pedido={atual} onClose={() => setVerEmail(false)} />}
      {verRelatorio && <RelatorioCliente pedido={atual} onClose={() => setVerRelatorio(false)} />}
      {fotosDaPeca && <FotosPeca peca={fotosDaPeca} onClose={() => setFotosDaPeca(null)} />}
      <div className="chips" style={{ marginBottom: 12 }}>
        <Badge s={atual.status} />
        <span className="chip">{atual.tipo === 'DEV' ? 'Devolução' : 'Assistência'}</span>
        <span className="chip">{atual.retornavel ? 'Retornável' : 'Descartável'}</span>
        <span className="chip">Aberto em {fmtDataHora(atual.criado_em)} por {atual.criado_por_nome}</span>
        <span className="chip">Recebido: <b>{atual.qtd_recebida}/{textoEsperada(atual)}</b></span>
        {atual.lote_sc_id && (() => {
          const tri = (dados.lotesTriagem || []).find((l) => l.id === atual.lote_sc_id)
          return tri ? <span className="badge b-info">Origem: triagem em lotes {tri.numero}</span>
            : <span className="badge b-info">Origem: recebimento sem pedido {dados.lotesSc.find((l) => l.id === atual.lote_sc_id)?.numero || ''}{atual.processo_externo ? ` · processo ${atual.processo_externo}` : ''}</span>
        })()}
        <OrigemAtendimento pedido={atual} />
        {atual.ids_na_chegada && <span className={'badge ' + (aguardandoIds(atual) ? 'b-warn' : 'b-neutro')}>{aguardandoIds(atual) ? 'IDs serão identificados na chegada' : 'IDs identificados na chegada'}</span>}
        {totaisPorModelo(pecas).map(([m, n]) => <span key={m} className="chip">{m}<b>{n}</b></span>)}
      </div>
      {atual.problema_reportado && <div className="alerta info" style={{ marginBottom: 10 }}><div><b>Problema reportado pelo cliente:</b> {atual.problema_reportado}</div></div>}
      {atual.observacao && <p className="muted">Obs. interna: {atual.observacao}</p>}
      {atual.tratativa_em && <div className="alerta warn" style={{ marginBottom: 10 }}><div><b>Tratativa com o cliente</b> registrada pelo {atual.tratativa_por_nome} em {fmtDataHora(atual.tratativa_em)}{atual.tratativa_obs ? <>: {atual.tratativa_obs}</> : '.'}</div></div>}
      {atual.finalizado_em && <div className="alerta ok" style={{ marginBottom: 10 }}><div><b>Finalizado</b> pelo {atual.finalizado_por_nome} em {fmtDataHora(atual.finalizado_em)}: destino de cada peça na tabela abaixo.</div></div>}
      <DadosAtendimento pedido={atual} />
      <div className="linha-titulo">
        {atual.laudo_path && <button className="btn laranja" onClick={() => abrirLaudo(atual.laudo_path, atual.numero, atual.id)}>📄 Ver laudo (PDF)</button>}
        {atual.laudo_path && podeEditar && <button className="btn" title="Gera o laudo de novo com os dados atuais" onClick={async () => { const b = await gerarLaudo(user, atual.id); recarregar(); mostrarLaudo(b, atual.numero, atual.id) }}>Atualizar laudo</button>}
        {analiseFechada(atual) && !atual.laudo_path && (
          <button className="btn laranja" onClick={async () => { const b = await gerarLaudo(user, atual.id); recarregar(); mostrarLaudo(b, atual.numero, atual.id) }}>Gerar laudo (PDF)</button>
        )}
        {analiseFechada(atual) && (
          <button className="btn" title="E-mail do resultado pronto para colar no Outlook, com a planilha e o laudo" onClick={() => setVerEmail(true)}>📧 E-mail do resultado</button>
        )}
        {analisadas.length > 0 && (
          <button className="btn" title="Problemas observados, equipamentos analisados e os aptos para reutilização (PDF e planilha)" onClick={() => setVerRelatorio(true)}>📊 Relatório para o cliente</button>
        )}
        {ruinsPed > 0 && (
          <button className="btn laranja" disabled={!!montando} title="Um laudo por equipamento com anomalia, cada um numa folha, com as fotos: pronto para imprimir" onClick={() => abrirIndividuais(atual.id, true, setMontando)}>{montando || `🖨 Laudos individuais com anomalia (${ruinsPed})`}</button>
        )}
        {analisadas.length > 1 && (
          <button className="btn" disabled={!!montando} title="Um laudo por equipamento (todos), cada um numa folha, num PDF só para imprimir" onClick={() => abrirIndividuais(atual.id, false, setMontando)}>🖨 Individuais · todos ({analisadas.length})</button>
        )}
        {analisadas.length > 1 && (
          <button className="btn" disabled={!!gerandoZip} title="Um PDF por equipamento, todos numa pasta .zip (para abrir um laudo só, use o 📄 na linha da peça)" onClick={baixarZip}>{gerandoZip || '🗂 Individuais em arquivos separados (.zip)'}</button>
        )}
        {atual.status === 'Análise concluída' && podeEditar && (
          <button className="btn" onClick={async () => { if (await confirmar('Reabrir a análise deste pedido?')) { await reabrirAnalise(user, atual.id); recarregar() } }}>Reabrir análise</button>
        )}
        {atual.status === 'Aguardando destinação' && (
          <button className="btn" onClick={async () => { if (await confirmar('Devolver este pedido para a tratativa do Suporte (para mudar a decisão com o cliente)?')) { await voltarParaTratativa(user, atual.id); recarregar() } }}>Voltar para a tratativa</button>
        )}
      </div>
      <div className="tabela-rolagem">
        <table>
          <thead><tr><th>ID</th><th>Modelo</th><th>Status</th><th>Recebida em</th><th>Garantia</th><th>Reportado</th><th>Identificado</th><th>Descrição técnica</th><th>Fotos</th><th>Decisão do Suporte</th><th>Destino final</th><th></th></tr></thead>
          <tbody>
            {pecas.map((p) => (
              <tr key={p.id}>
                <td className="mono">{p.serial}</td><td>{p.modelo}</td><td><Badge s={p.status} /></td>
                <td>{fmtDataHora(p.recebido_em)}</td><td>{p.garantia ? <Badge s={p.garantia} /> : '—'}</td>
                <td><Reportado peca={p} pedido={atual} /></td><td>{p.problema || '—'}</td><td>{p.parecer || '—'}</td><td><Fotos peca={p} />{podeEditar && (p.status === 'Boa' || p.status === 'Ruim') && <button className="btn peq" title="Acrescentar ou tirar fotos (o laudo é refeito)" onClick={() => setFotosDaPeca(p)}>📷</button>}</td><td>{nomeTratativa(p.tratativa) || '—'}</td><td>{p.destino_final || p.destinacao || '—'}{p.deposito && <div className="muted" style={{ fontSize: 12 }}>{p.deposito}</div>}</td>
                <td style={{ whiteSpace: 'nowrap' }}>{(p.status === 'Boa' || p.status === 'Ruim') && <button className="btn peq" title="Laudo só deste equipamento" onClick={() => abrirIndividual(p)}>📄 Laudo</button>}
                  {podeEditar && (p.status === 'Boa' || p.status === 'Ruim') && !analiseFechada(atual) &&
                  <> <button className="btn peq" onClick={async () => { await desfazerAnalise(user, p); recarregar() }}>Desfazer</button></>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Modal>
  )
}
