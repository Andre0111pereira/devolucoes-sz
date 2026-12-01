// Recebimento sem pedido ("sem conhecimento" em lote): caixa que chegou sem pedido aberto.
import React, { useState } from 'react'
import { useApp } from '../contexto.jsx'
import { Badge, Modal } from '../componentes.jsx'
import { CamposAtendimento } from '../atendimento.jsx'
import { criarLoteSc, encerrarLoteSc, gerarPedidoDoLote } from '../lib/api.js'
import { FORMAS_ENVIO, atendimentoVazio, fmtData, fmtDataHora, totaisPorModelo } from '../lib/regras.js'

const COR = { Recebendo: 'b-info', 'Aguardando Suporte': 'b-bad', 'Convertido em pedido': 'b-ok', Encerrado: 'b-neutro', Cancelado: 'b-neutro' }
export const BadgeLote = ({ s }) => <span className={'badge ' + (COR[s] || 'b-neutro')}>{s}</span>

export const resumoTotais = (pecas) => totaisPorModelo(pecas).map(([m, n]) => `${m} ${n}`).join(' · ')

export function NovoLoteSc({ onCriado, onClose }) {
  const { user, dados, recarregar } = useApp()
  const [v, setV] = useState({ cliente: '', processoExterno: '', recebimentoVia: '', dataChegada: new Date().toISOString().slice(0, 10), observacao: '' })
  const [erro, setErro] = useState('')
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value })
  return (
    <Modal titulo="Receber sem pedido" onClose={onClose} largura={640}>
      <p className="muted" style={{ marginTop: -6 }}>Use quando chegar uma caixa sem pedido aberto (ex.: cliente mandou sem avisar). Bipe ou cole todos os IDs; ao concluir, o Suporte recebe um único aviso para definir o destino.</p>
      <div className="grid" style={{ gap: 12 }}>
        <div className="form-linha">
          <label className="campo">Cliente (se souber)
            <input type="text" list="cli-lote" value={v.cliente} onChange={set('cliente')} placeholder="Deixe vazio se não souber" autoFocus />
            <datalist id="cli-lote">{dados.clientes.map((c) => <option key={c.id} value={c.nome} />)}</datalist>
          </label>
          <label className="campo" style={{ flex: '0 1 200px' }}>Nº do processo (opcional)<input type="text" value={v.processoExterno} onChange={set('processoExterno')} placeholder="Ex.: 123456" /></label>
        </div>
        <div className="form-linha">
          <label className="campo">Recebido via
            <select value={v.recebimentoVia} onChange={set('recebimentoVia')}>
              <option value="">—</option>{FORMAS_ENVIO.map((f) => <option key={f}>{f}</option>)}
            </select>
          </label>
          <label className="campo" style={{ flex: '0 1 200px' }}>Data de chegada<input type="date" value={v.dataChegada} onChange={set('dataChegada')} /></label>
        </div>
        <label className="campo">Observação / motivo
          <input type="text" value={v.observacao} onChange={set('observacao')} placeholder="Ex.: aguardando retorno do setor responsável para a destinação" />
        </label>
        {erro && <div className="alerta bad">{erro}</div>}
        <div><button className="btn primario" onClick={async () => {
          try { const lote = await criarLoteSc(user, v); recarregar(); onCriado(lote) } catch (e) { setErro(e.message) }
        }}>Abrir recebimento e começar a bipar</button></div>
      </div>
    </Modal>
  )
}

function GerarPedido({ lote, pecas, onFeito }) {
  const { user, dados, recarregar } = useApp()
  const [tipo, setTipo] = useState('DEV')
  const [cliente, setCliente] = useState(lote.cliente || '')
  const [retornavel, setRetornavel] = useState(true)
  const [problema, setProblema] = useState(lote.observacao || '')
  const clienteCad = dados.clientes.find((c) => c.nome.toLowerCase() === cliente.trim().toLowerCase())
  const [atendimento, setAtendimento] = useState(() => ({ ...atendimentoVazio(), envio_forma: lote.recebimento_via || '', nf_situacao: clienteCad?.sem_nf ? 'Sem NF' : 'NF pendente' }))
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)
  return (
    <div className="card" style={{ background: '#fafbfd' }}>
      <h3 style={{ fontSize: 16, marginBottom: 10 }}>Gerar pedido com as {pecas.length} peça(s)</h3>
      <div className="grid" style={{ gap: 12 }}>
        <div className="form-linha">
          <label className="campo" style={{ flex: '0 1 auto' }}>Tipo
            <div className="seg">
              <button type="button" className={tipo === 'DEV' ? 'on' : ''} onClick={() => setTipo('DEV')}>Devolução</button>
              <button type="button" className={tipo === 'AST' ? 'on' : ''} onClick={() => setTipo('AST')}>Assistência</button>
            </div>
          </label>
          <label className="campo" style={{ flex: '0 1 auto' }}>Destino da peça
            <div className="seg">
              <button type="button" className={retornavel ? 'on' : ''} onClick={() => setRetornavel(true)}>Retornável</button>
              <button type="button" className={!retornavel ? 'on' : ''} onClick={() => setRetornavel(false)}>Descartável</button>
            </div>
          </label>
          <label className="campo">Cliente
            <input type="text" list="cli-gerar" value={cliente} onChange={(e) => setCliente(e.target.value)} />
            <datalist id="cli-gerar">{dados.clientes.map((c) => <option key={c.id} value={c.nome} />)}</datalist>
          </label>
        </div>
        <label className="campo">Problema reportado / motivo da devolução
          <input type="text" value={problema} onChange={(e) => setProblema(e.target.value)} />
        </label>
        <CamposAtendimento valor={atendimento} onChange={setAtendimento} clienteSemNf={!!clienteCad?.sem_nf} />
        {erro && <div className="alerta bad">{erro}</div>}
        <div><button className="btn laranja" disabled={salvando} onClick={async () => {
          setSalvando(true); setErro('')
          try {
            const p = await gerarPedidoDoLote(user, lote.id, { tipo, cliente, retornavel, problemaReportado: problema, atendimento })
            recarregar(); onFeito(p)
          } catch (e) { setErro(e.message) }
          setSalvando(false)
        }}>{salvando ? 'Gerando…' : 'Gerar pedido'}</button></div>
      </div>
    </div>
  )
}

export function DetalheLoteSc({ lote, onClose }) {
  const { user, dados, recarregar } = useApp()
  const atual = dados.lotesSc.find((l) => l.id === lote.id) || lote
  const pecas = dados.pecas.filter((p) => p.lote_sc_id === atual.id).sort((a, b) => a.serial.localeCompare(b.serial))
  const [modo, setModo] = useState(null) // 'gerar' | 'encerrar'
  const [destino, setDestino] = useState('')
  const [feito, setFeito] = useState(null)
  const podeDecidir = user.perfil !== 'laboratorio' && atual.status === 'Aguardando Suporte'
  return (
    <Modal titulo={`${atual.numero} · ${atual.cliente || 'Cliente não identificado'}`} onClose={onClose}>
      <div className="chips" style={{ marginBottom: 10 }}>
        <BadgeLote s={atual.status} />
        <span className="chip">Recebimento sem pedido</span>
        {atual.processo_externo && <span className="chip">Processo <b>{atual.processo_externo}</b></span>}
        <span className="chip">Chegada {fmtData(atual.data_chegada)}{atual.recebimento_via ? ` · via ${atual.recebimento_via}` : ''}</span>
        <span className="chip">Aberto por {atual.criado_por_nome} em {fmtDataHora(atual.criado_em)}</span>
        <span className="chip">Peças <b>{pecas.length}</b></span>
        {totaisPorModelo(pecas).map(([m, n]) => <span key={m} className="chip">{m}<b>{n}</b></span>)}
      </div>
      {atual.observacao && <div className="alerta info" style={{ marginBottom: 10 }}><div><b>Observação:</b> {atual.observacao}</div></div>}
      {atual.status === 'Convertido em pedido' && <div className="alerta ok" style={{ marginBottom: 10 }}>Virou o pedido <b className="mono">{atual.pedido_numero}</b> ({atual.resolvido_por_nome}, {fmtDataHora(atual.resolvido_em)}).</div>}
      {atual.status === 'Cancelado' && <div className="alerta warn" style={{ marginBottom: 10 }}>Cancelado no recebimento ({atual.resolvido_por_nome}, {fmtDataHora(atual.resolvido_em)}).</div>}
      {atual.status === 'Encerrado' && <div className="alerta ok" style={{ marginBottom: 10 }}>Encerrado: {atual.destino} ({atual.resolvido_por_nome}, {fmtDataHora(atual.resolvido_em)}).</div>}
      {atual.status === 'Recebendo' && <div className="alerta warn" style={{ marginBottom: 10 }}>O laboratório ainda está bipando este recebimento.</div>}
      {feito && <div className="alerta ok" style={{ marginBottom: 10 }}>Pedido <b className="mono">{feito.numero}</b> gerado com {feito.qtd_recebida} peça(s) já recebidas. Ele segue para análise normalmente.</div>}

      {podeDecidir && !modo && (
        <div className="linha-titulo">
          <button className="btn laranja" onClick={() => setModo('gerar')}>Gerar pedido de devolução / assistência</button>
          <button className="btn" onClick={() => setModo('encerrar')}>Encerrar com outro destino</button>
        </div>
      )}
      {podeDecidir && modo === 'gerar' && <GerarPedido lote={atual} pecas={pecas} onFeito={(p) => { setFeito(p); setModo(null) }} />}
      {podeDecidir && modo === 'encerrar' && (
        <div className="card" style={{ background: '#fafbfd' }}>
          <label className="campo">Destino definido
            <input type="text" value={destino} onChange={(e) => setDestino(e.target.value)} placeholder="Ex.: devolvido ao cliente, enviado para outro setor…" autoFocus />
          </label>
          <div style={{ marginTop: 10 }}><button className="btn primario" disabled={!destino.trim()} onClick={async () => { await encerrarLoteSc(user, atual.id, destino.trim()); recarregar(); setModo(null) }}>Encerrar</button></div>
        </div>
      )}

      <div className="tabela-rolagem" style={{ marginTop: 12, maxHeight: 340 }}>
        <table>
          <thead><tr><th>ID</th><th>Modelo</th><th>Garantia</th><th>Bipada em</th><th>Por</th></tr></thead>
          <tbody>{pecas.map((p) => (
            <tr key={p.id}><td className="mono">{p.serial}</td><td>{p.modelo}</td><td>{p.garantia ? <Badge s={p.garantia} /> : '—'}</td><td>{fmtDataHora(p.recebido_em)}</td><td>{p.recebido_por_nome}</td></tr>
          ))}</tbody>
        </table>
        {!pecas.length && <div className="vazio">Nenhuma peça bipada ainda.</div>}
      </div>
    </Modal>
  )
}
