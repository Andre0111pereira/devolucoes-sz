import React, { useEffect, useMemo, useState } from 'react'
import { useApp } from '../contexto.jsx'
import { Anexo, Badge, Modal } from '../componentes.jsx'
import { desfazerBaixaPendencia, encerrarPendenciasSemRetorno, listarPendencias, registrarCobranca } from '../lib/api.js'
import { COBRANCA_CANAIS, COBRANCA_SITUACOES, SEM_RETORNO, baixarCsv, diasEntre, fmtData, fmtDataHora, emCobranca, semRetorno, normalizarId } from '../lib/regras.js'
import { confirmar } from '../lib/dialogos.js'
import { EscolherAnexos } from '../atendimento.jsx'

// Lê o CSV da lista de pendências (gerado do cruzamento planilha de Pedidos × Sitallcom).
// Colunas pelo cabeçalho: ID; Pedido AS; Cliente; Data do pedido; Situação; Conta atual; Comercial.
// Sem cabeçalho, usa essa ordem. Separador ; , ou tab.
const semAcento = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
function dataIso(v) {
  const t = String(v || '').trim()
  if (/^\d{4}-\d{2}-\d{2}/.test(t)) return t.slice(0, 10)
  const m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/)
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null
}
export function lerPendencias(texto) {
  const linhas = texto.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim())
  if (!linhas.length) return { ok: [], erros: [] }
  const sep = linhas[0].includes(';') ? ';' : linhas[0].includes('\t') ? '\t' : ','
  const partes = (l) => l.split(sep).map((x) => x.trim().replace(/^"|"$/g, ''))
  const cab = partes(linhas[0]).map(semAcento)
  const temCab = cab.some((c) => /^(id|serial)$/.test(c))
  const col = (re, padrao) => { const i = cab.findIndex((c) => re.test(c)); return temCab ? i : padrao }
  const C = { serial: col(/^(id|serial)$/, 0), pedido: col(/pedido/, 1), cliente: col(/cliente/, 2), data: col(/data/, 3),
    situacao: col(/situa/, 4), conta: col(/conta/, 5), comercial: col(/comercial/, 6), retorno: col(/retorno/, 7) }
  const ok = [], erros = [], vistos = new Map()
  for (const l of temCab ? linhas.slice(1) : linhas) {
    const p = partes(l)
    const serial = String(p[C.serial] || '').replace(/\D/g, '')
    if (serial.length < 7) { erros.push(l); continue }
    const v = (k) => (C[k] >= 0 ? p[C[k]] || null : null)
    const reg = { serial, pedido_as: v('pedido'), cliente: v('cliente'), data_pedido: dataIso(v('data')), situacao: v('situacao'), conta_atual: v('conta'), comercial: v('comercial'), retorno: v('retorno') }
    // o mesmo ID em mais de um pedido: junta os pedidos numa linha só
    if (vistos.has(serial)) { const a = vistos.get(serial); if (reg.pedido_as && !String(a.pedido_as).includes(reg.pedido_as)) a.pedido_as += ' / ' + reg.pedido_as; continue }
    vistos.set(serial, reg); ok.push(reg)
  }
  return { ok, erros }
}

const statusDe = (p) => (p.devolvido_em ? 'Recebido' : semRetorno(p) ? 'Sem retorno' : 'Pendente')

// O Suporte registra que o(s) equipamento(s) não vão voltar, com o alinhamento e o comprovante.
function EncerrarSemRetorno({ pendencias, onClose, onFeito }) {
  const { user } = useApp()
  const [motivo, setMotivo] = useState('')
  const [obs, setObs] = useState('')
  const [arquivos, setArquivos] = useState([])
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)
  const clientes = [...new Set(pendencias.map((p) => p.cliente || '—'))]
  const salvar = async () => {
    setErro(''); setSalvando(true)
    try { await encerrarPendenciasSemRetorno(user, pendencias, { motivo, obs, arquivos }); onFeito({ motivo, qtd: pendencias.length, seriais: pendencias.map((p) => p.serial) }) }
    catch (e) { setErro(e.message); setSalvando(false) }
  }
  return (
    <Modal titulo={`Encerrar sem retorno · ${pendencias.length} ID(s)`} onClose={onClose} largura={640}>
      <div className="alerta info" style={{ display: 'block', marginBottom: 10 }}>
        <div><b>{pendencias.length} ID(s) serão encerrados</b>{clientes.length > 1 ? ` · ${clientes.length} clientes` : ` · ${clientes[0]}`}</div>
        {clientes.length > 1 && <div style={{ fontSize: 13 }}>{clientes.map((c) => `${c}: ${pendencias.filter((p) => (p.cliente || '—') === c).length}`).join(' · ')}</div>}
        <div className="mono" style={{ fontSize: 12.5, maxHeight: 90, overflowY: 'auto', marginTop: 4 }}>{pendencias.map((p) => p.serial).join(', ')}</div>
      </div>
      <div className="grid">
        <div className="campo"><span>Motivo</span>
          <div className="seg">{SEM_RETORNO.map((m) => <button key={m} type="button" className={motivo === m ? 'on' : ''} onClick={() => setMotivo(m)}>{m}</button>)}</div>
        </div>
        <label className="campo">Alinhamento com o cliente (com quem, quando, o que foi combinado)
          <textarea style={{ minHeight: 80 }} value={obs} onChange={(e) => setObs(e.target.value)}
            placeholder={motivo === 'Pago pelo cliente' ? 'Ex.: cliente pagou o equipamento, NF/boleto nº …, pago em …' : 'Ex.: contrato cancelado, cliente informou que o equipamento não será devolvido …'} />
        </label>
        <div>
          <EscolherAnexos arquivos={arquivos} onChange={setArquivos} />
          <div className="muted" style={{ fontSize: 12.5, marginTop: 4 }}>Anexe o print da conversa, e-mail ou comprovante de pagamento.</div>
        </div>
        {!arquivos.length && motivo && <div className="alerta warn">Nenhum comprovante anexado. Dá para salvar assim, mas o ideal é anexar o print ou o comprovante.</div>}
        {erro && <div className="alerta bad">{erro}</div>}
        <div><button className="btn primario" disabled={salvando || !motivo || !obs.trim()} onClick={salvar}>{salvando ? 'Salvando…' : `Encerrar ${pendencias.length} pendência(s)`}</button></div>
      </div>
    </Modal>
  )
}

// O Suporte registra que cobrou o cliente: a pendência continua aberta e ganha o histórico do contato.
function RegistrarCobranca({ pendencias, onClose, onFeito }) {
  const { user } = useApp()
  const [canal, setCanal] = useState('WhatsApp')
  const [situacao, setSituacao] = useState('')
  const [obs, setObs] = useState('')
  const [arquivos, setArquivos] = useState([])
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)
  const clientes = [...new Set(pendencias.map((p) => p.cliente || '—'))]
  const salvar = async () => {
    setErro(''); setSalvando(true)
    try { await registrarCobranca(user, pendencias, { canal, situacao, obs, arquivos }); onFeito({ situacao, qtd: pendencias.length, seriais: pendencias.map((p) => p.serial) }) }
    catch (e) { setErro(e.message); setSalvando(false) }
  }
  const historico = pendencias.length === 1 ? pendencias[0].cobrancas || [] : []
  return (
    <Modal titulo={`Registrar cobrança · ${pendencias.length} ID(s)`} onClose={onClose} largura={640}>
      <div className="alerta info" style={{ display: 'block', marginBottom: 10 }}>
        <div><b>{pendencias.length} ID(s)</b>{clientes.length > 1 ? ` · ${clientes.length} clientes` : ` · ${clientes[0]}`}. A pendência continua aberta, agora como <b>Em cobrança</b>.</div>
        <div className="mono" style={{ fontSize: 12.5, maxHeight: 90, overflowY: 'auto', marginTop: 4 }}>{pendencias.map((p) => p.serial).join(', ')}</div>
      </div>
      {historico.length > 0 && <div style={{ marginBottom: 10 }}><div className="muted" style={{ fontSize: 13, marginBottom: 4 }}>Contatos anteriores</div><HistoricoCobranca p={pendencias[0]} /></div>}
      <div className="grid">
        <div className="campo"><span>Como foi o contato</span>
          <div className="seg">{COBRANCA_CANAIS.map((c) => <button key={c} type="button" className={canal === c ? 'on' : ''} onClick={() => setCanal(c)}>{c}</button>)}</div>
        </div>
        <div className="campo"><span>Situação</span>
          <div className="seg">{COBRANCA_SITUACOES.map((s) => <button key={s} type="button" className={situacao === s ? 'on' : ''} onClick={() => setSituacao(s)}>{s}</button>)}</div>
        </div>
        <label className="campo">Anotação (com quem falou, o que foi dito, próximo passo)
          <textarea style={{ minHeight: 70 }} value={obs} onChange={(e) => setObs(e.target.value)} placeholder="Ex.: mandei mensagem para o João (logística) cobrando os 5 IDs, sem resposta até agora." />
        </label>
        <div>
          <EscolherAnexos arquivos={arquivos} onChange={setArquivos} />
          <div className="muted" style={{ fontSize: 12.5, marginTop: 4 }}>Opcional: anexe o print da mensagem ou do e-mail.</div>
        </div>
        {erro && <div className="alerta bad">{erro}</div>}
        <div><button className="btn primario" disabled={salvando || !situacao} onClick={salvar}>{salvando ? 'Salvando…' : `Registrar cobrança (${pendencias.length})`}</button></div>
      </div>
    </Modal>
  )
}

function HistoricoCobranca({ p }) {
  return (
    <div style={{ fontSize: 12.5, maxWidth: 420 }}>
      {[...(p.cobrancas || [])].reverse().map((c, i) => (
        <div key={i} style={{ borderLeft: '3px solid #e5e8ef', paddingLeft: 8, marginBottom: 6 }}>
          <div><b>{c.situacao}</b> <span className="muted">· {fmtDataHora(c.em)}{c.canal && ` · ${c.canal}`}{c.por_nome && ` · ${c.por_nome}`}</span></div>
          {c.obs && <div style={{ whiteSpace: 'pre-wrap' }}>{c.obs}</div>}
          {(c.anexos || []).length > 0 && <div className="chips" style={{ marginTop: 2 }}>{c.anexos.map((a) => <Anexo key={a.path} anexo={a} />)}</div>}
        </div>
      ))}
    </div>
  )
}

function DetalheSemRetorno({ p }) {
  return (
    <div style={{ marginTop: 4, fontSize: 12.5, maxWidth: 380 }}>
      <div className="muted">{fmtDataHora(p.retorno_em)}{p.retorno_por_nome && ` · ${p.retorno_por_nome}`}</div>
      {p.retorno_obs && <div style={{ whiteSpace: 'pre-wrap' }}>{p.retorno_obs}</div>}
      {(p.retorno_anexos || []).length > 0 && <div className="chips" style={{ marginTop: 4 }}>{p.retorno_anexos.map((a) => <Anexo key={a.path} anexo={a} />)}</div>}
    </div>
  )
}

export default function Pendencias() {
  const { user } = useApp()
  const [lista, setLista] = useState(null)
  const [erro, setErro] = useState('')
  const [busca, setBusca] = useState('')
  const [filtroStatus, setFiltroStatus] = useState('Pendente')
  const [cliente, setCliente] = useState('')
  const gestao = user.perfil === 'gestao'
  const podeEncerrar = ['suporte', 'gestao'].includes(user.perfil)
  const [sel, setSel] = useState(() => new Set())
  const [encerrando, setEncerrando] = useState(null)
  const [colando, setColando] = useState(false)
  const [textoIds, setTextoIds] = useState('')
  const [resColagem, setResColagem] = useState(null)
  const [soMarcados, setSoMarcados] = useState(false)
  const [feito, setFeito] = useState(null)
  const [cobrando, setCobrando] = useState(null)
  const [cobrado, setCobrado] = useState(null)
  const [abertos, setAbertos] = useState(() => new Set())

  const carregar = async () => {
    const r = await listarPendencias()
    // Os que já voltaram antes do sistema ficam na aba "Retornos concluídos".
    // Os encerrados sem retorno (cancelamento / pago) continuam aqui, com o comprovante.
    if (r?.erro) { setErro(r.erro); setLista([]) } else { setErro(''); setLista(r.filter((p) => !p.retorno || semRetorno(p))) }
  }
  useEffect(() => { carregar(); const t = setInterval(carregar, 30000); return () => clearInterval(t) }, [])

  const clientes = useMemo(() => [...new Set((lista || []).map((p) => p.cliente).filter(Boolean))].sort(), [lista])
  const filtrada = useMemo(() => {
    const b = normalizarId(busca).toLowerCase()
    return (lista || [])
      .filter((p) => !soMarcados || sel.has(p.id))
      .filter((p) => soMarcados || !filtroStatus || (filtroStatus === 'Em cobrança' ? emCobranca(p) : filtroStatus === 'Sem contato' ? statusDe(p) === 'Pendente' && !emCobranca(p) : statusDe(p) === filtroStatus))
      .filter((p) => !cliente || p.cliente === cliente)
      .filter((p) => !b || `${p.serial} ${p.pedido_as} ${p.cliente} ${p.comercial}`.toLowerCase().includes(b))
      .sort((a, b2) => String(a.cliente).localeCompare(String(b2.cliente)) || String(a.data_pedido).localeCompare(String(b2.data_pedido)))
  }, [lista, busca, filtroStatus, cliente, soMarcados, sel])

  if (lista === null) return <div className="vazio">Carregando…</div>

  const faltando = lista.filter((p) => !p.devolvido_em && !semRetorno(p))
  const encerradas = lista.filter((p) => !p.devolvido_em && semRetorno(p))
  const selecionadas = lista.filter((p) => sel.has(p.id) && statusDe(p) === 'Pendente')
  const porClienteSel = Object.entries(selecionadas.reduce((m, p) => ((m[p.cliente || '—'] = (m[p.cliente || '—'] || 0) + 1), m), {})).sort((a, b) => b[1] - a[1])
  // Cola vários IDs de uma vez: marca os pendentes e mostra o que não pôde ser marcado.
  const marcarColados = () => {
    const ids = [...new Set((textoIds.match(/\d{7,}/g) || []))]
    const porSerial = new Map(lista.map((p) => [String(p.serial), p]))
    const r = { colados: ids.length, marcados: [], recebidos: [], encerrados: [], fora: [] }
    for (const id of ids) {
      const p = porSerial.get(id)
      if (!p) r.fora.push(id)
      else if (statusDe(p) === 'Pendente') r.marcados.push(p)
      else if (statusDe(p) === 'Recebido') r.recebidos.push(id)
      else r.encerrados.push(id)
    }
    setSel((s) => new Set([...s, ...r.marcados.map((p) => p.id)]))
    setResColagem(r)
    if (r.marcados.length) setSoMarcados(true)
  }
  const pendentesVisiveis = filtrada.filter((p) => statusDe(p) === 'Pendente').slice(0, 1000)
  const alternar = (id) => setSel((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })
  const devolvidas = lista.filter((p) => p.devolvido_em)
  const mais90 = faltando.filter((p) => p.data_pedido && diasEntre(p.data_pedido) > 90).length
  const porCliente = Object.entries(faltando.reduce((m, p) => ((m[p.cliente || '—'] = (m[p.cliente || '—'] || 0) + 1), m), {})).sort((a, b) => b[1] - a[1])

  const linhaCsv = (p) => ({
    ID: p.serial, 'Pedido AS': p.pedido_as || '', Cliente: p.cliente || '', 'Data do pedido': fmtData(p.data_pedido),
    'Dias desde o pedido': p.data_pedido ? diasEntre(p.data_pedido) : '', 'Situação no Sitallcom': p.situacao || '', 'Conta atual': p.conta_atual || '',
    Comercial: p.comercial || '', Status: statusDe(p), 'Recebido em': p.devolvido_em ? fmtDataHora(p.devolvido_em) : '',
    'Bipada em': p.devolvido_ref || '', 'Bipada por': p.devolvido_por_nome || '',
    'Motivo sem retorno': semRetorno(p) ? p.retorno : '', 'Alinhamento': p.retorno_obs || '', 'Encerrada em': p.retorno_em ? fmtDataHora(p.retorno_em) : '',
    'Encerrada por': p.retorno_por_nome || '', 'Comprovantes': (p.retorno_anexos || []).map((a) => a.nome).join(' / '),
    'Cobrança: situação': emCobranca(p) ? p.cobranca_status || '' : '', 'Última cobrança': p.cobranca_em ? fmtDataHora(p.cobranca_em) : '',
    'Nº de cobranças': (p.cobrancas || []).length || '',
    'Histórico de cobranças': (p.cobrancas || []).map((c) => `${fmtDataHora(c.em)} ${c.canal || ''} ${c.por_nome || ''}: ${c.situacao}${c.obs ? ' (' + c.obs + ')' : ''}`).join(' | '),
  })
  const hoje = new Date().toISOString().slice(0, 10)

  return (
    <>
      {erro && (
        <div className="alerta bad" style={{ marginBottom: 16 }}>
          A lista de pendências ainda não existe no banco. A Gestão precisa rodar o arquivo <span className="mono">supabase/pendencias_assistencia.sql</span> no SQL Editor do Supabase. ({erro})
        </div>
      )}

      <div className="grid g5" style={{ marginBottom: 16 }}>
        <div className="kpi destaque clicavel" onClick={() => setFiltroStatus('Pendente')}><div className="rot">Pendentes de retorno</div><div className="val">{faltando.length}</div><div className="det">{mais90} com pedido há mais de 90 dias · {faltando.filter(emCobranca).length} em cobrança</div></div>
        <div className="kpi clicavel" onClick={() => setFiltroStatus('Recebido')}><div className="rot">Recebidos via bipagem</div><div className="val">{devolvidas.length}</div><div className="det">baixa automática ao bipar</div></div>
        <div className="kpi clicavel" onClick={() => setFiltroStatus('Sem retorno')}><div className="rot">Encerradas sem retorno</div><div className="val">{encerradas.length}</div><div className="det">{encerradas.filter((p) => p.retorno === SEM_RETORNO[0]).length} cancelamento · {encerradas.filter((p) => p.retorno === SEM_RETORNO[1]).length} pago(s)</div></div>
        <div className="kpi clicavel" onClick={() => setFiltroStatus('')}><div className="rot">Total da lista</div><div className="val">{lista.length}</div><div className="det">{new Set(lista.map((p) => p.pedido_as)).size} pedido(s) AS · {clientes.length} cliente(s)</div></div>
        <div className="kpi"><div className="rot">Cliente com mais pendências</div><div className="val" style={{ fontSize: 20 }}>{porCliente[0]?.[0] || '—'}</div><div className="det">{porCliente[0] ? `${porCliente[0][1]} ID(s) pendente(s)` : ''}</div></div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="linha-titulo">
          <h2 style={{ margin: 0 }}>Pendências de retorno <small>· equipamentos substituídos em assistência (pedido AS) ainda não devolvidos pelo cliente</small></h2>
          <div className="dir">
            <button className="btn primario" disabled={!filtrada.length} onClick={() => baixarCsv(`pendencias_assistencia_${hoje}.csv`, filtrada.map(linhaCsv))}>⬇ Exportar lista ({filtrada.length})</button>
            <button className="btn" disabled={!faltando.length} onClick={() => baixarCsv(`pendencias_por_cliente_${hoje}.csv`, porCliente.map(([c, n]) => ({ Cliente: c, 'IDs pendentes de retorno': n })))}>⬇ Exportar resumo por cliente</button>
          </div>
        </div>
        <div className="form-linha">
          <label className="campo">Buscar<input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="ID, pedido, cliente ou comercial" /></label>
          <label className="campo">Status
            <select value={filtroStatus} onChange={(e) => setFiltroStatus(e.target.value)}><option value="">Todas</option><option>Pendente</option><option value="Em cobrança">Pendente · em cobrança</option><option value="Sem contato">Pendente · sem contato ainda</option><option>Recebido</option><option>Sem retorno</option></select>
          </label>
          <label className="campo">Cliente
            <select value={cliente} onChange={(e) => setCliente(e.target.value)}><option value="">Todos</option>{clientes.map((c) => <option key={c}>{c}</option>)}</select>
          </label>
        </div>
        {feito && (
          <div className="alerta ok" style={{ marginTop: 12, display: 'block' }}>
            <b>✔ {feito.qtd} pendência(s) encerrada(s) como "{feito.motivo}".</b>
            <div className="mono" style={{ fontSize: 12.5, marginTop: 2 }}>{feito.seriais.join(', ')}</div>
            <div className="acoes"><button className="btn peq" onClick={() => setFeito(null)}>OK</button></div>
          </div>
        )}
        {cobrado && (
          <div className="alerta ok" style={{ marginTop: 12, display: 'block' }}>
            <b>✔ Cobrança registrada em {cobrado.qtd} pendência(s): "{cobrado.situacao}".</b>
            <div className="mono" style={{ fontSize: 12.5, marginTop: 2 }}>{cobrado.seriais.join(', ')}</div>
            <div className="acoes"><button className="btn peq" onClick={() => setCobrado(null)}>OK</button></div>
          </div>
        )}
        {podeEncerrar && faltando.length > 0 && (
          <div className="card" style={{ marginTop: 12, padding: '10px 14px', background: selecionadas.length ? 'var(--destaque-bg)' : 'var(--bg-2)' }}>
            <div className="chips" style={{ alignItems: 'center' }}>
              <span><b style={{ fontSize: 18 }}>{selecionadas.length}</b> ID(s) marcado(s)</span>
              {porClienteSel.length > 1 && <span className="muted" style={{ fontSize: 13 }}>{porClienteSel.map(([c, n]) => `${c}: ${n}`).join(' · ')}</span>}
              <button className="btn peq" onClick={() => { setColando((c) => !c); setResColagem(null) }}>📋 Colar lista de IDs</button>
              <button className="btn primario peq" disabled={!selecionadas.length} onClick={() => setCobrando(selecionadas)}>📞 Registrar cobrança ({selecionadas.length})</button>
              <button className="btn laranja peq" disabled={!selecionadas.length} onClick={() => setEncerrando(selecionadas)}>Encerrar sem retorno ({selecionadas.length})</button>
              {selecionadas.length > 0 && <label style={{ display: 'inline-flex', gap: 6, alignItems: 'center', fontSize: 14, cursor: 'pointer' }}>
                <input type="checkbox" checked={soMarcados} onChange={(e) => setSoMarcados(e.target.checked)} /> Mostrar só os marcados</label>}
              {selecionadas.length > 0 && <button className="btn peq" onClick={() => { setSel(new Set()); setSoMarcados(false); setResColagem(null) }}>Limpar seleção</button>}
            </div>
            <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>Cobrou o cliente? Marque os IDs (ou cole vários de uma vez) e registre a cobrança: fica o histórico, mesmo se ele não responder. Cancelamento ou já pago? Encerre sem retorno.</div>
            {colando && (
              <div style={{ marginTop: 8 }}>
                <textarea className="mono" style={{ minHeight: 90, width: '100%' }} value={textoIds} onChange={(e) => setTextoIds(e.target.value)}
                  placeholder={'Cole os IDs: um por linha, ou separados por vírgula/espaço\n2010012345\n2010012346'} />
                <div className="chips" style={{ marginTop: 6, alignItems: 'center' }}>
                  <button className="btn primario peq" disabled={!textoIds.trim()} onClick={marcarColados}>Marcar estes IDs</button>
                  <span className="muted" style={{ fontSize: 13 }}>{(textoIds.match(/\d{7,}/g) || []).length ? `${new Set(textoIds.match(/\d{7,}/g)).size} ID(s) na lista colada` : ''}</span>
                </div>
              </div>
            )}
            {resColagem && (
              <div className={'alerta ' + (resColagem.marcados.length === resColagem.colados ? 'ok' : 'warn')} style={{ marginTop: 8, display: 'block', fontSize: 14 }}>
                <div><b>{resColagem.marcados.length} de {resColagem.colados} ID(s) colado(s) foram marcados.</b></div>
                {resColagem.recebidos.length > 0 && <div>Já recebidos (voltaram): <span className="mono">{resColagem.recebidos.join(', ')}</span></div>}
                {resColagem.encerrados.length > 0 && <div>Já encerrados sem retorno: <span className="mono">{resColagem.encerrados.join(', ')}</span></div>}
                {resColagem.fora.length > 0 && <div>Não estão na lista de pendências: <span className="mono">{resColagem.fora.join(', ')}</span></div>}
              </div>
            )}
          </div>
        )}
        <div style={{ overflowX: 'auto', marginTop: 12 }}>
          {!filtrada.length ? <div className="vazio">{lista.length ? 'Nenhuma pendência com esses filtros.' : 'Nenhuma pendência importada ainda.'}</div> : (
            <table>
              <thead><tr>{podeEncerrar && <th style={{ width: 28 }}><input type="checkbox" title="Marcar todos os pendentes da lista"
                checked={pendentesVisiveis.length > 0 && pendentesVisiveis.every((p) => sel.has(p.id))}
                onChange={(e) => setSel(e.target.checked ? new Set(pendentesVisiveis.map((p) => p.id)) : new Set())} /></th>}<th>ID</th><th>Pedido AS</th><th>Cliente</th><th>Data do pedido</th><th>Dias</th><th>No Sitallcom</th><th>Comercial</th><th>Status</th>{podeEncerrar && <th />}</tr></thead>
              <tbody>{filtrada.slice(0, 1000).map((p) => (
                <tr key={p.id}>
                  {podeEncerrar && <td>{statusDe(p) === 'Pendente' && <input type="checkbox" checked={sel.has(p.id)} onChange={() => alternar(p.id)} />}</td>}
                  <td className="mono">{p.serial}</td>
                  <td className="mono">{p.pedido_as || '—'}</td>
                  <td>{p.cliente || '—'}</td>
                  <td>{fmtData(p.data_pedido)}</td>
                  <td>{p.data_pedido ? diasEntre(p.data_pedido) : '—'}</td>
                  <td title={p.conta_atual || ''}>{p.situacao || '—'}</td>
                  <td>{p.comercial || '—'}</td>
                  <td>{p.devolvido_em
                    ? <><Badge s="Boa">Recebido</Badge> <span className="muted" style={{ fontSize: 12 }}>{fmtDataHora(p.devolvido_em)}{p.devolvido_ref && ` · ${p.devolvido_ref}`}</span></>
                    : semRetorno(p) ? <><Badge s="Cancelado">{p.retorno}</Badge><DetalheSemRetorno p={p} /></>
                    : emCobranca(p) ? <>
                      <Badge s="Aguardando cliente">Em cobrança</Badge>
                      <div style={{ fontSize: 12.5, marginTop: 2 }}>{p.cobranca_status} <span className="muted">· {fmtData(p.cobranca_em)}</span>
                        {' '}<a href="#" onClick={(e) => { e.preventDefault(); setAbertos((s) => { const n = new Set(s); n.has(p.id) ? n.delete(p.id) : n.add(p.id); return n }) }}>
                          {abertos.has(p.id) ? 'ocultar' : `${p.cobrancas.length} contato(s)`}</a></div>
                      {abertos.has(p.id) && <div style={{ marginTop: 4 }}><HistoricoCobranca p={p} /></div>}
                    </>
                    : <Badge s="Ruim">Pendente</Badge>}</td>
                  {podeEncerrar && <td style={{ whiteSpace: 'nowrap' }}>{statusDe(p) === 'Pendente' && <><button className="btn peq" onClick={() => setCobrando([p])}>Cobrança…</button> <button className="btn peq" onClick={() => setEncerrando([p])}>Sem retorno…</button></>}
                    {semRetorno(p) && <button className="btn peq" title="Volta para Pendente" onClick={async () => {
                      if (await confirmar(`Reabrir a pendência de ${p.serial}? Ela volta para Pendente (o registro do alinhamento fica na auditoria).`)) { await desfazerBaixaPendencia(user, p); carregar() }
                    }}>Reabrir</button>}
                    {gestao && p.devolvido_em && <button className="btn peq" title="Volta a pendência para Pendente" onClick={async () => {
                    if (await confirmar(`Desfazer a baixa de ${p.serial}? Ela volta para Pendente.`)) { await desfazerBaixaPendencia(user, p); carregar() }
                  }}>Desfazer</button>}</td>}
                </tr>
              ))}</tbody>
            </table>
          )}
          {filtrada.length > 1000 && <div className="muted" style={{ marginTop: 8 }}>Mostrando 1.000 de {filtrada.length}. Use a busca ou baixe a lista completa.</div>}
        </div>
      </div>
      {cobrando && <RegistrarCobranca pendencias={cobrando} onClose={() => setCobrando(null)}
        onFeito={(r) => { setCobrando(null); setSel(new Set()); setSoMarcados(false); setResColagem(null); setTextoIds(''); setColando(false); setCobrado(r); carregar() }} />}
      {encerrando && <EncerrarSemRetorno pendencias={encerrando} onClose={() => setEncerrando(null)}
        onFeito={(r) => { setEncerrando(null); setSel(new Set()); setSoMarcados(false); setResColagem(null); setTextoIds(''); setColando(false); setFeito(r); carregar() }} />}
    </>
  )
}
