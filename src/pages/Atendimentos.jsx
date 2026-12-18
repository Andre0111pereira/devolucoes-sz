import React, { useEffect, useMemo, useState } from 'react'
import { useApp } from '../contexto.jsx'
import { Badge, DetalhePedido, Modal, Telefone, saudacao } from '../componentes.jsx'
import { criarAtendimento, editarAtendimento, interacoesDoAtendimento, movimentarAtendimento } from '../lib/api.js'
import {
  CANAIS_ATD, PRIORIDADES_ATD, HORAS_ATD_PARADO, atdEmAberto, atdEncerrado, atdParado, fmtDataHora, parseIds, textoEsperada, normalizarId,
} from '../lib/regras.js'
import { confirmar, guardar } from '../lib/dialogos.js'
import { tempoDesde } from './Recebimento.jsx'

const COR_PRIORIDADE = { Normal: 'b-neutro', Alta: 'b-warn', Urgente: 'b-bad' }
const ICONE_INTERACAO = { abertura: '🎫', nota: '📝', contato: '📞', status: '🔁', pedido: '📦', edicao: '✏️' }
export const CHAVE_PEDIDO_DE_ATD = 'sz_pedido_de_atendimento'
export const CHAVE_TIPO_DE_ATD = 'sz_pedido_de_atendimento_tipo'

export const BadgePrioridade = ({ p }) => (p && p !== 'Normal' ? <span className={'badge ' + COR_PRIORIDADE[p]}>{p}</span> : null)

// ---------------- Novo atendimento ----------------
function NovoAtendimento({ onClose, onCriado }) {
  const { user, dados, recarregar } = useApp()
  const categorias = dados.cfg.atd_categorias
  const [v, setV] = useState({ cliente: '', contato_nome: '', contato_telefone: '', contato_email: '', canal: 'Telefone', categoria: categorias[0] || 'Outros',
    prioridade: 'Normal', assunto: '', descricao: '', ids: '' })
  const [emAtendimento, setEmAtendimento] = useState(true)
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value })
  const { ids } = useMemo(() => parseIds(v.ids), [v.ids])
  // Sugere o contato do último atendimento/pedido do mesmo cliente.
  const ultimoContato = useMemo(() => {
    const c = v.cliente.trim().toLowerCase()
    if (!c) return null
    return [...dados.atendimentos, ...dados.pedidos].find((x) => x.cliente?.toLowerCase() === c && x.contato_nome) || null
  }, [v.cliente, dados.atendimentos, dados.pedidos])

  const salvar = async () => {
    setErro(''); setSalvando(true)
    try {
      const atd = await criarAtendimento(user, { ...v, seriais: ids, emAtendimento })
      recarregar(); onCriado(atd)
    } catch (e) { setErro(e.message); setSalvando(false) }
  }
  return (
    <Modal titulo="Novo atendimento" onClose={onClose} largura={720}>
      <div className="grid">
        <div className="form-linha">
          <label className="campo">Cliente
            <input type="text" list="cli-atd" value={v.cliente} onChange={set('cliente')} placeholder="Nome do cliente" autoFocus />
            <datalist id="cli-atd">{dados.clientes.map((c) => <option key={c.id} value={c.nome} />)}</datalist>
          </label>
          <label className="campo">Canal
            <div className="seg">{CANAIS_ATD.map((c) => (
              <button key={c} type="button" className={v.canal === c ? 'on' : ''} onClick={() => { setV({ ...v, canal: c }); setEmAtendimento(c === 'Telefone') }}>{c}</button>
            ))}</div>
          </label>
        </div>
        <div className="form-linha">
          <label className="campo">Contato (quem chamou)<input type="text" value={v.contato_nome} onChange={set('contato_nome')} placeholder="Nome" /></label>
          <label className="campo">Telefone<input type="text" value={v.contato_telefone} onChange={set('contato_telefone')} placeholder="(00) 00000-0000" /></label>
          <label className="campo">E-mail<input type="text" value={v.contato_email} onChange={set('contato_email')} /></label>
        </div>
        {ultimoContato && !v.contato_nome && (
          <div className="muted" style={{ fontSize: 13, marginTop: -6 }}>
            Último contato deste cliente: <b>{ultimoContato.contato_nome}</b>{ultimoContato.contato_telefone ? ` · ${ultimoContato.contato_telefone}` : ''}{' '}
            <button type="button" className="btn peq" onClick={() => setV({ ...v, contato_nome: ultimoContato.contato_nome || '', contato_telefone: ultimoContato.contato_telefone || '', contato_email: ultimoContato.contato_email || '' })}>Usar</button>
          </div>
        )}
        <div className="form-linha">
          <label className="campo">Categoria
            <select value={v.categoria} onChange={set('categoria')}>{categorias.map((c) => <option key={c}>{c}</option>)}</select>
          </label>
          <label className="campo">Prioridade
            <div className="seg">{PRIORIDADES_ATD.map((p) => (
              <button key={p} type="button" className={v.prioridade === p ? 'on' : ''} onClick={() => setV({ ...v, prioridade: p })}>{p}</button>
            ))}</div>
          </label>
        </div>
        <label className="campo">Assunto (resumo em uma linha)
          <input type="text" value={v.assunto} onChange={set('assunto')} placeholder="Ex.: rastreador do caminhão parou de comunicar" maxLength={140} />
        </label>
        <label className="campo">O que o cliente relatou
          <textarea style={{ minHeight: 80 }} value={v.descricao} onChange={set('descricao')} />
        </label>
        <label className="campo">IDs dos equipamentos (opcional)
          <textarea className="mono" style={{ minHeight: 52 }} value={v.ids} onChange={set('ids')} placeholder="Um por linha, ou separados por vírgula/espaço" />
          {ids.length > 0 && <span className="muted" style={{ fontSize: 12.5 }}>{ids.length} ID(s)</span>}
        </label>
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', cursor: 'pointer', fontSize: 14.5 }}>
          <input type="checkbox" checked={emAtendimento} onChange={(e) => setEmAtendimento(e.target.checked)} />
          <span><b>Já estou atendendo</b><span className="muted"> · desmarque se for para atender depois (o ticket fica na fila como Aberto)</span></span>
        </label>
        {erro && <div className="alerta bad">{erro}</div>}
        <div><button className="btn laranja" disabled={salvando} onClick={salvar}>{salvando ? 'Salvando…' : 'Abrir atendimento'}</button></div>
      </div>
    </Modal>
  )
}

// ---------------- Detalhe do atendimento ----------------
export function DetalheAtendimento({ atendimento, onClose, irPara }) {
  const { user, dados, recarregar, atualizado } = useApp()
  const atd = dados.atendimentos.find((a) => a.id === atendimento.id) || atendimento
  const [historico, setHistorico] = useState([])
  const [texto, setTexto] = useState('')
  const [tipo, setTipo] = useState('contato')
  const [encerrando, setEncerrando] = useState(null) // 'Resolvido' | 'Cancelado'
  const [solucao, setSolucao] = useState('')
  const [editando, setEditando] = useState(null)
  const [pedidoAberto, setPedidoAberto] = useState(null)
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)
  const podeEditar = ['suporte', 'gestao'].includes(user.perfil)
  const pedidos = dados.pedidos.filter((p) => p.atendimento_id === atd.id)
  const seriais = Array.isArray(atd.seriais) ? atd.seriais : []

  useEffect(() => { interacoesDoAtendimento(atd.id).then(setHistorico).catch(() => {}) }, [atd.id, atualizado, atd.atualizado_em])

  const agir = async (fn) => {
    setErro(''); setSalvando(true)
    try { await fn(); recarregar(); setHistorico(await interacoesDoAtendimento(atd.id)) } catch (e) { setErro(e.message) }
    setSalvando(false)
  }
  const mover = (status, extra = {}) => agir(() => movimentarAtendimento(user, atd, { status, ...extra }))
  const registrar = () => agir(async () => { await movimentarAtendimento(user, atd, { texto, tipo }); setTexto('') })
  const gerarPedido = (tipoPedido) => { guardar.set(CHAVE_PEDIDO_DE_ATD, atd.id); guardar.set(CHAVE_TIPO_DE_ATD, tipoPedido); onClose(); irPara?.('abrir') }
  const mudarCategoria = (categoria) => agir(() => editarAtendimento(user, atd, { categoria }))

  return (
    <Modal titulo={`${atd.numero} · ${atd.cliente}`} onClose={onClose} largura={860}>
      <div className="chips" style={{ marginBottom: 10 }}>
        <Badge s={atd.status} />
        <BadgePrioridade p={atd.prioridade} />
        {atdParado(atd) && <span className="badge b-bad">Parado há {tempoDesde(atd.atualizado_em || atd.criado_em)}</span>}
        {podeEditar ? (
          <select value={atd.categoria} disabled={salvando} onChange={(e) => mudarCategoria(e.target.value)} title="Categoria do atendimento (a mudança fica no histórico)"
            style={{ width: 'auto', padding: '3px 8px', fontSize: 13, borderRadius: 999 }}>
            {[...new Set([...dados.cfg.atd_categorias, atd.categoria])].map((c) => <option key={c}>{c}</option>)}
          </select>
        ) : <span className="chip">{atd.categoria}</span>}
        <span className="chip">{atd.canal}</span>
        <span className="chip">Aberto em {fmtDataHora(atd.criado_em)} pelo {atd.criado_por_nome}</span>
        {atd.primeira_resposta_em && <span className="chip">1º atendimento {fmtDataHora(atd.primeira_resposta_em)}</span>}
      </div>
      <h3 style={{ margin: '4px 0 6px' }}>{atd.assunto}</h3>
      {atd.descricao && <div className="alerta info" style={{ marginBottom: 10, whiteSpace: 'pre-wrap' }}><div>{atd.descricao}</div></div>}

      <div className="card" style={{ padding: '10px 14px', marginBottom: 12, background: 'var(--bg-2)' }}>
        <div className="linha-titulo" style={{ marginBottom: 4 }}>
          <b>Contato</b>
          {podeEditar && <div className="dir"><button className="btn peq" onClick={() => setEditando({ ...atd })}>✏️ Editar</button></div>}
        </div>
        <div className="grid g3" style={{ gap: 4, fontSize: 14 }}>
          <div><span className="muted">Nome:</span> {atd.contato_nome || '—'}</div>
          <div><span className="muted">Telefone:</span> <Telefone numero={atd.contato_telefone} mensagem={`${saudacao(atd.contato_nome)}, sobre o atendimento ${atd.numero} (${atd.assunto}).`} /></div>
          <div><span className="muted">E-mail:</span> {atd.contato_email || '—'}</div>
        </div>
        {seriais.length > 0 && <div style={{ marginTop: 6, fontSize: 14 }}><span className="muted">IDs citados:</span> <span className="mono">{seriais.join(', ')}</span></div>}
      </div>

      {editando && (
        <Modal titulo={`Editar ${atd.numero}`} onClose={() => setEditando(null)} largura={600}>
          <div className="grid">
            <label className="campo">Assunto<input type="text" value={editando.assunto || ''} onChange={(e) => setEditando({ ...editando, assunto: e.target.value })} /></label>
            <div className="form-linha">
              <label className="campo">Contato<input type="text" value={editando.contato_nome || ''} onChange={(e) => setEditando({ ...editando, contato_nome: e.target.value })} /></label>
              <label className="campo">Telefone<input type="text" value={editando.contato_telefone || ''} onChange={(e) => setEditando({ ...editando, contato_telefone: e.target.value })} /></label>
            </div>
            <label className="campo">E-mail<input type="text" value={editando.contato_email || ''} onChange={(e) => setEditando({ ...editando, contato_email: e.target.value })} /></label>
            <div className="form-linha">
              <label className="campo">Categoria<select value={editando.categoria} onChange={(e) => setEditando({ ...editando, categoria: e.target.value })}>
                {[...new Set([...dados.cfg.atd_categorias, editando.categoria])].map((c) => <option key={c}>{c}</option>)}</select></label>
              <label className="campo">Prioridade<select value={editando.prioridade} onChange={(e) => setEditando({ ...editando, prioridade: e.target.value })}>
                {PRIORIDADES_ATD.map((c) => <option key={c}>{c}</option>)}</select></label>
              <label className="campo">Canal<select value={editando.canal} onChange={(e) => setEditando({ ...editando, canal: e.target.value })}>
                {CANAIS_ATD.map((c) => <option key={c}>{c}</option>)}</select></label>
            </div>
            <label className="campo">O que o cliente relatou<textarea value={editando.descricao || ''} onChange={(e) => setEditando({ ...editando, descricao: e.target.value })} /></label>
            <div><button className="btn primario" disabled={salvando || !editando.assunto?.trim()} onClick={() => agir(async () => { await editarAtendimento(user, atd, editando); setEditando(null) })}>Salvar</button></div>
          </div>
        </Modal>
      )}

      {(pedidos.length > 0 || (podeEditar && !atdEncerrado(atd))) && (
        <div className="card" style={{ padding: '10px 14px', marginBottom: 12 }}>
          <div className="linha-titulo" style={{ marginBottom: 6 }}>
            <b>Pedidos deste atendimento</b>
            {podeEditar && !atdEncerrado(atd) && <div className="dir">
              <button className="btn laranja peq" onClick={() => gerarPedido('AST')}>🔧 Gerar assistência (AST)</button>
              <button className="btn laranja peq" onClick={() => gerarPedido('DEV')}>↩ Gerar devolução (DEV)</button>
            </div>}
          </div>
          {!pedidos.length && <div className="muted" style={{ fontSize: 13.5 }}>Se não der para resolver no atendimento, gere o pedido de assistência ou de devolução (mesmo que tenha começado como dúvida): ele já vai com o cliente, os IDs e o relato, e o andamento no laboratório aparece aqui.</div>}
          {pedidos.length > 0 && (
            <table>
              <thead><tr><th>Pedido</th><th>Status</th><th>Peças</th><th>Laudo</th></tr></thead>
              <tbody>{pedidos.map((p) => (
                <tr key={p.id} className="clicavel" onClick={() => setPedidoAberto(p)}>
                  <td className="mono">{p.numero}</td>
                  <td><Badge s={p.status} />{p.analise_iniciada_em && p.status === 'Em análise' ? <span className="muted" style={{ fontSize: 12 }}> desde {fmtDataHora(p.analise_iniciada_em)}</span> : null}</td>
                  <td>{p.qtd_recebida}/{textoEsperada(p)} recebida(s)</td>
                  <td>{p.laudo_path ? '📄 pronto' : '—'}</td>
                </tr>
              ))}</tbody>
            </table>
          )}
        </div>
      )}

      {atd.solucao && <div className="alerta ok" style={{ marginBottom: 10 }}><div><b>Solução:</b> {atd.solucao}</div></div>}
      {atdEncerrado(atd) && <p className="muted">Encerrado como <b>{atd.status}</b> em {fmtDataHora(atd.encerrado_em)} pelo {atd.encerrado_por_nome}.</p>}

      {podeEditar && (
        <div className="card" style={{ padding: '10px 14px', marginBottom: 12 }}>
          <div className="chips" style={{ marginBottom: 8 }}>
            {['Aberto', 'Aguardando cliente'].includes(atd.status) && <button className="btn peq primario" disabled={salvando} onClick={() => mover('Em atendimento')}>▶ Atender agora</button>}
            {atdEmAberto(atd) && atd.status !== 'Aguardando cliente' && <button className="btn peq" disabled={salvando} onClick={() => mover('Aguardando cliente')}>⏸ Aguardando cliente</button>}
            {!atdEncerrado(atd) && <button className="btn peq" disabled={salvando} onClick={() => { setEncerrando('Resolvido'); setSolucao('') }}>✓ Encerrar como resolvido</button>}
            {!atdEncerrado(atd) && !pedidos.length && <button className="btn peq" disabled={salvando} onClick={() => { setEncerrando('Cancelado'); setSolucao('') }}>Cancelar</button>}
            {atdEncerrado(atd) && <button className="btn peq" disabled={salvando} onClick={async () => { if (await confirmar('Reabrir este atendimento?')) mover(pedidos.length ? 'Virou pedido' : 'Em atendimento', { texto: 'Atendimento reaberto.' }) }}>Reabrir</button>}
          </div>
          {encerrando && (
            <div className="grid" style={{ marginBottom: 10 }}>
              <label className="campo">{encerrando === 'Resolvido' ? 'Como foi resolvido (vai para o histórico)' : 'Motivo do cancelamento'}
                <textarea style={{ minHeight: 56 }} value={solucao} onChange={(e) => setSolucao(e.target.value)} autoFocus
                  placeholder={encerrando === 'Resolvido' ? 'Ex.: reconfigurado o APN por telefone, equipamento voltou a comunicar' : ''} /></label>
              <div className="chips">
                <button className="btn primario peq" disabled={salvando || !solucao.trim()} onClick={() => mover(encerrando, { solucao }).then(() => setEncerrando(null))}>Confirmar</button>
                <button className="btn peq" onClick={() => setEncerrando(null)}>Voltar</button>
              </div>
            </div>
          )}
          <div className="seg" style={{ marginBottom: 6 }}>
            <button type="button" className={tipo === 'contato' ? 'on' : ''} onClick={() => setTipo('contato')}>📞 Contato com o cliente</button>
            <button type="button" className={tipo === 'nota' ? 'on' : ''} onClick={() => setTipo('nota')}>📝 Nota interna</button>
          </div>
          <div className="form-linha" style={{ alignItems: 'flex-end' }}>
            <label className="campo" style={{ flex: 1 }}>
              <textarea style={{ minHeight: 56 }} value={texto} onChange={(e) => setTexto(e.target.value)}
                placeholder={tipo === 'contato' ? 'O que foi conversado / orientado' : 'Anotação para a equipe'} />
            </label>
            <div><button className="btn primario" disabled={salvando || !texto.trim()} onClick={registrar}>Registrar</button></div>
          </div>
          {erro && <div className="alerta bad" style={{ marginTop: 8 }}>{erro}</div>}
        </div>
      )}

      <h3 style={{ fontSize: 15, margin: '6px 0' }}>Histórico</h3>
      <div style={{ borderLeft: '2px solid var(--line)', paddingLeft: 12 }}>
        {historico.map((h) => (
          <div key={h.id} style={{ marginBottom: 8 }}>
            <div className="muted" style={{ fontSize: 12.5 }}>{ICONE_INTERACAO[h.tipo] || '•'} {fmtDataHora(h.em)} · {h.por_nome}{h.tipo === 'contato' ? ' · contato com o cliente' : h.tipo === 'nota' ? ' · nota interna' : ''}</div>
            <div style={{ whiteSpace: 'pre-wrap', fontSize: 14 }}>{h.texto}</div>
          </div>
        ))}
        {!historico.length && <div className="muted">Carregando…</div>}
      </div>
      {pedidoAberto && <DetalhePedido pedido={pedidoAberto} onClose={() => setPedidoAberto(null)} />}
    </Modal>
  )
}

// ---------------- Resumo (Painel do Suporte) ----------------
export function ResumoAtendimentos({ irPara }) {
  const { dados } = useApp()
  const abertos = dados.atendimentos.filter(atdEmAberto)
  const parados = abertos.filter((a) => atdParado(a))
  const aguardando = abertos.filter((a) => a.status === 'Aguardando cliente')
  const naFila = abertos.filter((a) => a.status === 'Aberto')
  const comPedido = dados.atendimentos.filter((a) => a.status === 'Virou pedido')
  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="linha-titulo" style={{ marginBottom: 8 }}>
        <h2>Atendimentos <small>· tickets do Suporte</small></h2>
        <div className="dir"><button className="btn peq" onClick={() => irPara('atendimentos')}>Abrir atendimentos →</button></div>
      </div>
      <div className="chips">
        <span className="chip">Em aberto <b>{abertos.length}</b></span>
        <span className="chip">Na fila (não atendidos) <b>{naFila.length}</b></span>
        <span className={'chip' + (parados.length ? ' b-bad' : '')}>Parados há mais de {HORAS_ATD_PARADO} h <b>{parados.length}</b></span>
        <span className="chip">Aguardando cliente <b>{aguardando.length}</b></span>
        <span className="chip">Acompanhando pedido <b>{comPedido.length}</b></span>
      </div>
    </div>
  )
}

// ---------------- Página ----------------
const FILTROS = {
  abertos: { nome: 'Em aberto', f: atdEmAberto },
  pedido: { nome: 'Acompanhando pedido', f: (a) => a.status === 'Virou pedido' },
  encerrados: { nome: 'Encerrados', f: atdEncerrado },
  todos: { nome: 'Todos', f: () => true },
}

export default function Atendimentos({ irPara }) {
  const { user, dados } = useApp()
  const [filtro, setFiltro] = useState('abertos')
  const [busca, setBusca] = useState('')
  const [novo, setNovo] = useState(false)
  const [aberto, setAberto] = useState(null)
  const podeEditar = ['suporte', 'gestao'].includes(user.perfil)

  // Volta do "Gerar pedido": reabre o ticket que originou o pedido.
  useEffect(() => {
    const id = guardar.get('sz_atd_aberto')
    if (id) { guardar.del('sz_atd_aberto'); const a = dados.atendimentos.find((x) => x.id === id); if (a) setAberto(a) }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const b = normalizarId(busca).toLowerCase()
  const lista = dados.atendimentos
    .filter(FILTROS[filtro].f)
    .filter((a) => !b || [a.numero, a.cliente, a.assunto, a.contato_nome, a.categoria, ...(a.seriais || [])].some((x) => String(x || '').toLowerCase().includes(b)))
  // Em aberto: parados e urgentes primeiro, depois os mais antigos.
  const peso = (a) => (atdParado(a) ? 0 : 2) + (a.prioridade === 'Urgente' ? 0 : a.prioridade === 'Alta' ? 0.5 : 1)
  if (filtro === 'abertos') lista.sort((x, y) => peso(x) - peso(y) || String(x.atualizado_em || x.criado_em).localeCompare(String(y.atualizado_em || y.criado_em)))

  const abertos = dados.atendimentos.filter(atdEmAberto)
  const parados = abertos.filter((a) => atdParado(a))
  const pedidosDe = (a) => dados.pedidos.filter((p) => p.atendimento_id === a.id)

  return (
    <>
      <div className="grid g4" style={{ marginBottom: 16 }}>
        <div className="kpi destaque"><div className="rot">Em aberto</div><div className="val">{abertos.length}</div><div className="det">{abertos.filter((a) => a.status === 'Aberto').length} na fila · {abertos.filter((a) => a.status === 'Em atendimento').length} em atendimento</div></div>
        <div className="kpi"><div className="rot">Parados há mais de {HORAS_ATD_PARADO} h</div><div className="val" style={{ color: parados.length ? 'var(--bad)' : undefined }}>{parados.length}</div><div className="det">sem movimentação do Suporte</div></div>
        <div className="kpi"><div className="rot">Aguardando cliente</div><div className="val">{abertos.filter((a) => a.status === 'Aguardando cliente').length}</div><div className="det">retorno do cliente pendente</div></div>
        <div className="kpi"><div className="rot">Acompanhando pedido</div><div className="val">{dados.atendimentos.filter((a) => a.status === 'Virou pedido').length}</div><div className="det">no recebimento ou no laboratório</div></div>
      </div>

      <div className="card">
        <div className="linha-titulo" style={{ marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
          <div className="seg">{Object.entries(FILTROS).map(([k, x]) => (
            <button key={k} className={filtro === k ? 'on' : ''} onClick={() => setFiltro(k)}>{x.nome} ({dados.atendimentos.filter(x.f).length})</button>
          ))}</div>
          <input type="text" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar nº, cliente, assunto, ID…" style={{ maxWidth: 280 }} />
          {podeEditar && <div className="dir"><button className="btn laranja" onClick={() => setNovo(true)}>+ Novo atendimento</button></div>}
        </div>
        {!lista.length ? <div className="vazio">Nenhum atendimento {filtro === 'todos' ? '' : FILTROS[filtro].nome.toLowerCase()}.</div> : (
          <div className="tabela-rolagem">
            <table>
              <thead><tr><th>Nº</th><th>Cliente</th><th>Assunto</th><th>Categoria</th><th>Status</th><th>Pedido</th><th>Última movimentação</th></tr></thead>
              <tbody>{lista.map((a) => {
                const ps = pedidosDe(a)
                return (
                  <tr key={a.id} className="clicavel" onClick={() => setAberto(a)}>
                    <td className="mono">{a.numero}</td>
                    <td>{a.cliente}{a.contato_nome ? <div className="muted" style={{ fontSize: 12.5 }}>{a.contato_nome}</div> : null}</td>
                    <td>{a.assunto} <BadgePrioridade p={a.prioridade} /></td>
                    <td>{a.categoria}<div className="muted" style={{ fontSize: 12.5 }}>{a.canal}</div></td>
                    <td><Badge s={a.status} />{atdParado(a) && <div><span className="badge b-bad" style={{ marginTop: 3 }}>parado</span></div>}</td>
                    <td>{ps.map((p) => <div key={p.id}><span className="mono">{p.numero}</span> <Badge s={p.status} /></div>)}{!ps.length && <span className="muted">—</span>}</td>
                    <td title={fmtDataHora(a.atualizado_em || a.criado_em)}>há {tempoDesde(a.atualizado_em || a.criado_em)}</td>
                  </tr>
                )
              })}</tbody>
            </table>
          </div>
        )}
      </div>
      {novo && <NovoAtendimento onClose={() => setNovo(false)} onCriado={(a) => { setNovo(false); setAberto(a) }} />}
      {aberto && <DetalheAtendimento atendimento={aberto} onClose={() => setAberto(null)} irPara={irPara} />}
    </>
  )
}

