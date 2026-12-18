import React, { useEffect, useState } from 'react'
import { useApp } from '../contexto.jsx'
import { Badge, DetalhePedido, DiasParado, Modal, Telefone, abrirLaudo, mostrarLaudo, saudacao } from '../componentes.jsx'
import { ACOES_SC, gerarLaudo, pendenciaDoSerial, registrarTratativa, resolverSemConhecimento, salvarGarantias } from '../lib/api.js'
import { BadgeLote, DetalheLoteSc, resumoTotais } from './LotesSc.jsx'
import { nomeTratativa, ETAPA, STATUS, TRATATIVAS, aguardandoIds, analiseFechada, diasParado, fmtData, fmtDataHora, textoEsperada, normalizarId } from '../lib/regras.js'
import { avisar } from '../lib/dialogos.js'
import QuadroLab from './QuadroLab.jsx'
import { ResumoAtendimentos } from './Atendimentos.jsx'

export function ResolverSC({ reg, onClose }) {
  const { user, dados, recarregar } = useApp()
  const [pend, setPend] = useState(null)
  const [acao, setAcao] = useState('')
  const [cliente, setCliente] = useState(reg.cliente || '')
  const [pedidoId, setPedidoId] = useState('')
  const [tipo, setTipo] = useState('DEV')
  const [retornavel, setRetornavel] = useState(true)
  const [obs, setObs] = useState('')
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)
  // ID de assistência (pedido AS): já sugere cliente e um pedido de assistência.
  useEffect(() => { pendenciaDoSerial(reg.serial).then((p) => {
    if (!p) return
    setPend(p); setCliente((c) => c || p.cliente || ''); setTipo('AST'); setAcao((a) => a || 'novo_pedido')
  }) }, [reg.serial])
  const c = cliente.trim().toLowerCase()
  const pedidosAbertos = dados.pedidos.filter((p) => !analiseFechada(p) && (!c || p.cliente.toLowerCase().includes(c)))
    .sort((a, b) => String(b.criado_em).localeCompare(String(a.criado_em)))
  const vaiParaPedido = acao === 'pedido_existente' || acao === 'novo_pedido'
  const pronto = acao && (acao === 'pedido_existente' ? pedidoId : acao === 'novo_pedido' ? cliente.trim() : acao === 'outro' ? obs.trim() : true)
  return (
    <Modal titulo={`Peça sem conhecimento · ${reg.serial}`} onClose={onClose} largura={620}>
      <p className="muted">Bipada em {fmtDataHora(reg.bipado_em)} por {reg.bipado_por_nome} · modelo {reg.modelo}</p>
      {pend && <div className="alerta info" style={{ display: 'block' }}><b>Equipamento de assistência:</b> pedido <span className="mono">{pend.pedido_as || '—'}</span> · cliente <b>{pend.cliente || '—'}</b>.</div>}
      {reg.destino && <div className="alerta warn" style={{ display: 'block' }}>Anotação anterior: {reg.destino}</div>}
      <div className="grid">
        <label className="campo">Cliente
          <input type="text" list="cli-sc" value={cliente} onChange={(e) => { setCliente(e.target.value); setPedidoId('') }} autoFocus />
          <datalist id="cli-sc">{dados.clientes.map((x) => <option key={x.id} value={x.nome} />)}</datalist>
        </label>
        <div className="campo"><span>O que fazer com a peça</span>
          <div className="chips">{Object.entries(ACOES_SC).map(([k, v]) => (
            <button key={k} type="button" className={'btn peq' + (acao === k ? ' primario' : '')} onClick={() => setAcao(k)}>{v}</button>
          ))}</div>
        </div>
        {acao === 'pedido_existente' && (
          <label className="campo">Pedido em aberto{c && ' do cliente'}
            <select value={pedidoId} onChange={(e) => setPedidoId(e.target.value)}>
              <option value="">{pedidosAbertos.length ? 'Escolha…' : 'Nenhum pedido em aberto' + (c ? ' para esse cliente' : '')}</option>
              {pedidosAbertos.map((p) => <option key={p.id} value={p.id}>{p.numero} · {p.cliente} · {p.status}</option>)}
            </select>
          </label>
        )}
        {acao === 'novo_pedido' && (
          <div className="form-linha">
            <label className="campo">Tipo<select value={tipo} onChange={(e) => setTipo(e.target.value)}><option value="DEV">Devolução (DEV)</option><option value="AST">Assistência (AST)</option></select></label>
            <label className="campo" style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><input type="checkbox" checked={retornavel} onChange={(e) => setRetornavel(e.target.checked)} /> Retornável</label>
          </div>
        )}
        {acao && <label className="campo">{acao === 'outro' ? 'O que o laboratório deve fazer' : 'Observação (opcional)'}
          <input type="text" value={obs} onChange={(e) => setObs(e.target.value)} placeholder={acao === 'devolver' ? 'Ex.: enviar pela transportadora X, endereço…' : ''} /></label>}
        {acao && <div className="muted" style={{ fontSize: 13 }}>
          {vaiParaPedido ? 'A peça entra no pedido já recebida e aparece para o laboratório em Análise e baixa.' : 'O laboratório recebe a instrução na Bipagem e confirma quando fizer.'}
        </div>}
        {erro && <div className="alerta bad">{erro}</div>}
        <div><button className="btn primario" disabled={!pronto || salvando} onClick={async () => {
          setSalvando(true); setErro('')
          try { await resolverSemConhecimento(user, reg, { acao, cliente, pedidoId, tipo, retornavel, obs }); recarregar(); onClose() }
          catch (e) { setErro(e.message); setSalvando(false) }
        }}>{salvando ? 'Salvando…' : vaiParaPedido ? 'Confirmar e enviar à Análise' : 'Enviar instrução ao laboratório'}</button></div>
      </div>
    </Modal>
  )
}

// Depois do laudo: o Suporte combina com o cliente o que acontece com cada peça e devolve ao laboratório.
export function Tratativa({ pedido, onClose }) {
  const { user, dados, recarregar } = useApp()
  const pecas = dados.pecas.filter((x) => x.pedido_id === pedido.id && (x.status === 'Boa' || x.status === 'Ruim')).sort((a, b) => a.serial.localeCompare(b.serial))
  const [dec, setDec] = useState(() => Object.fromEntries(pecas.map((x) => [x.id, nomeTratativa(x.tratativa)])))
  const [obs, setObs] = useState(pedido.tratativa_obs || '')
  const [salvando, setSalvando] = useState(false)
  // Garantia das peças com defeito: decisão do Suporte. Sem decisão gravada, já vem a sugestão
  // pelo prazo (fora do prazo) e pela causa que o laboratório apontou.
  const diag = dados.cfg.diag
  const sugerir = (x) => {
    if (x.garantia_cobertura) return { cobertura: x.garantia_cobertura, motivo: x.garantia_motivo || '', sugerida: false }
    if (x.garantia === 'Fora') return { cobertura: 'Não coberta', motivo: 'Fora do prazo de garantia', sugerida: true }
    if (x.causa && diag.semGarantia.includes(x.causa)) return { cobertura: 'Não coberta', motivo: x.causa, sugerida: true }
    if (x.causa) return { cobertura: 'Coberta', motivo: '', sugerida: true }
    return { cobertura: '', motivo: '', sugerida: false }
  }
  const comDefeito = pecas.filter((x) => x.status === 'Ruim')
  const [gar, setGar] = useState(() => Object.fromEntries(comDefeito.map((x) => [x.id, sugerir(x)])))
  const mudarGar = (id, campo, v) => setGar((g) => ({ ...g, [id]: { ...g[id], [campo]: v, sugerida: false } }))
  const garantias = Object.fromEntries(Object.entries(gar).map(([id, g]) => [id, { cobertura: g.cobertura, motivo: g.motivo }]))
  const semGarantia = comDefeito.filter((x) => !gar[x.id]?.cobertura).length
  const faltam = pecas.filter((x) => !dec[x.id]).length
  const temOutro = Object.values(dec).includes('Outro')
  const todas = (v) => setDec(Object.fromEntries(pecas.map((x) => [x.id, v])))
  return (
    <Modal titulo={`Tratativa com o cliente · ${pedido.numero} · ${pedido.cliente}`} onClose={onClose}>
      <p className="muted" style={{ marginTop: -4 }}>Leia o laudo, defina a <b>garantia</b> das peças com defeito, combine com o cliente o que acontece com cada equipamento e envie de volta ao Laboratório,
        que dá o destino final (estoque, devolver ao cliente, descarte ou Suntech).</p>
      <div className="linha-titulo" style={{ marginBottom: 8 }}>
        {pedido.laudo_path && <button className="btn laranja" onClick={() => abrirLaudo(pedido.laudo_path, pedido.numero, pedido.id)}>📄 Ver laudo</button>}
        <div className="dir" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <span className="muted" style={{ fontSize: 13 }}>Aplicar a todas:</span>
          <select value="" onChange={(e) => e.target.value && todas(e.target.value)} style={{ width: 300 }}>
            <option value="">Escolha…</option>
            {TRATATIVAS.map((t) => <option key={t}>{t}</option>)}
          </select>
        </div>
      </div>
      <div className="tabela-rolagem" style={{ maxHeight: '45vh' }}>
        <table>
          <thead><tr><th>ID</th><th>Modelo</th><th>Resultado da análise</th><th style={{ width: 220 }}>Garantia</th><th style={{ width: 300 }}>Decisão com o cliente</th></tr></thead>
          <tbody>{pecas.map((x) => (
            <tr key={x.id}>
              <td className="mono">{x.serial}</td><td>{x.modelo}</td>
              <td><Badge s={x.status}>{x.status === 'Boa' ? 'Sem anomalia' : 'Com defeito'}</Badge>{x.problema && <div style={{ fontSize: 12.5 }}>{x.problema}</div>}
                {x.causa && <div className="muted" style={{ fontSize: 12 }}>Causa: {x.causa}</div>}
                {x.garantia && <div style={{ marginTop: 2 }}><span className="muted" style={{ fontSize: 12 }}>prazo: </span><Badge s={x.garantia} /></div>}</td>
              <td>{x.status !== 'Ruim' ? <span className="muted">—</span> : (
                <>
                  <select value={gar[x.id]?.cobertura || ''} onChange={(e) => mudarGar(x.id, 'cobertura', e.target.value)} aria-label={'Garantia de ' + x.serial}>
                    <option value="">Escolha…</option><option>Coberta</option><option>Não coberta</option>
                  </select>
                  {gar[x.id]?.cobertura === 'Não coberta' && <input type="text" style={{ marginTop: 4 }} value={gar[x.id].motivo} placeholder="Motivo (vai no laudo)"
                    onChange={(e) => mudarGar(x.id, 'motivo', e.target.value)} aria-label={'Motivo de ' + x.serial} />}
                  {gar[x.id]?.sugerida && <div className="muted" style={{ fontSize: 11.5 }}>sugestão pela causa / prazo</div>}
                </>
              )}</td>
              <td><select value={dec[x.id]} onChange={(e) => setDec((d) => ({ ...d, [x.id]: e.target.value }))}>
                <option value="">Escolha…</option>
                {TRATATIVAS.map((t) => <option key={t}>{t}</option>)}
              </select></td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      <label className="campo" style={{ marginTop: 12 }}>Observação da tratativa {temOutro ? '(obrigatória quando a decisão é "Outro")' : '(opcional)'}
        <textarea rows={2} value={obs} onChange={(e) => setObs(e.target.value)} placeholder="Ex.: cliente vai pagar a peça quebrada; peça de reposição já enviada no contrato 1234" />
      </label>
      <div style={{ marginTop: 12, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        {comDefeito.length > 0 && <button className="btn" disabled={salvando || semGarantia > 0} title="Grava a garantia e gera o laudo de novo, já com ela, para enviar ao cliente" onClick={async () => {
          setSalvando(true)
          try { const blob = await salvarGarantias(user, pedido.id, garantias); recarregar(); mostrarLaudo(blob, pedido.numero, pedido.id) }
          catch (e) { avisar('Não foi possível salvar: ' + e.message) }
          setSalvando(false)
        }}>🛡 Salvar garantia e atualizar o laudo</button>}
        <button className="btn primario" disabled={salvando || faltam > 0 || semGarantia > 0 || (temOutro && !obs.trim())} onClick={async () => {
          setSalvando(true)
          try { await registrarTratativa(user, pedido.id, { decisoes: dec, obs, garantias }); recarregar(); onClose() }
          catch (e) { avisar('Não foi possível salvar: ' + e.message); setSalvando(false) }
        }}>{salvando ? 'Salvando…' : 'Finalizar tratativa e enviar ao Laboratório'}</button>
        {semGarantia > 0 && <span className="muted">Falta a garantia de {semGarantia} peça(s) com defeito.</span>}
        {faltam > 0 && <span className="muted">Falta decidir {faltam} equipamento(s).</span>}
      </div>
    </Modal>
  )
}

export default function PainelSuporte({ irPara }) {
  const { dados, user, recarregar } = useApp()
  const [aberto, setAberto] = useState(null)
  const [sc, setSc] = useState(null)
  const [loteAberto, setLoteAberto] = useState(null)
  const [tratar, setTratar] = useState(null)
  const [filtro, setFiltro] = useState('abertos')
  const [busca, setBusca] = useState('')
  const [kpi, setKpi] = useState(null) // qual indicador foi clicado (abre a lista dele)
  const lim = dados.cfg.dias_alerta_parado

  const lotesAguardando = dados.lotesSc.filter((l) => l.status === 'Aguardando Suporte')
  const pecasDoLote = (l) => dados.pecas.filter((p) => p.lote_sc_id === l.id)
  const scAbertos = dados.semConhecimento.filter((s) => s.status === 'Aberto').sort((a, b) => b.bipado_em.localeCompare(a.bipado_em))
  const parados = dados.pedidos.filter((p) => p.status === 'Pendente de chegada' && diasParado(p) > lim)
  const concluidos = dados.pedidos.filter((p) => p.status === 'Análise concluída').sort((a, b) => String(b.concluido_em).localeCompare(String(a.concluido_em)))
  const abertos = dados.pedidos.filter((p) => p.status !== 'Finalizado')
  const aguardandoChegada = dados.pedidos.filter((p) => p.status === 'Pendente de chegada')
  const cartao = (chave) => ({ role: 'button', tabIndex: 0, title: 'Clique para ver a lista',
    onClick: () => setKpi(chave), onKeyDown: (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setKpi(chave)) })
  const abrirPedido = (p) => { setKpi(null); setAberto(p) }

  const b = normalizarId(busca).toLowerCase()
  const lista = dados.pedidos.filter((p) =>
    (filtro === 'todos' || (filtro === 'abertos' ? p.status !== 'Finalizado' : p.status === filtro)) &&
    (!b || p.numero.toLowerCase().includes(b) || p.cliente.toLowerCase().includes(b) ||
      dados.pecas.some((x) => x.pedido_id === p.id && x.serial.toLowerCase().includes(b))))

  return (
    <>
      <div className="grid g4" style={{ marginBottom: 16 }}>
        <div className="kpi destaque clicavel" {...cartao('abertos')}><div className="rot">Pedidos em aberto</div><div className="val">{abertos.length}</div>
          <div className="det">{abertos.reduce((s, p) => s + p.qtd_esperada - p.qtd_recebida, 0)} peças ainda não chegaram</div></div>
        <div className="kpi clicavel" {...cartao('chegada')}><div className="rot">Aguardando chegada</div><div className="val">{aguardandoChegada.length}</div>
          <div className="det">{parados.length} parado(s) há mais de {lim} dias</div></div>
        <div className="kpi clicavel" {...cartao('tratativa')}><div className="rot">Aguardando sua tratativa</div><div className="val" style={{ color: concluidos.length ? 'var(--warn)' : undefined }}>{concluidos.length}</div>
          <div className="det">com laudo anexado</div></div>
        <div className="kpi clicavel" {...cartao('sc')}><div className="rot">Sem conhecimento</div><div className="val" style={{ color: scAbertos.length + lotesAguardando.length ? 'var(--bad)' : undefined }}>{scAbertos.length + lotesAguardando.length}</div>
          <div className="det">{scAbertos.length} peça(s) avulsa(s) · {lotesAguardando.length} recebimento(s) sem pedido</div></div>
      </div>

      <ResumoAtendimentos irPara={irPara} />
      <QuadroLab onAbrir={(p) => setAberto(p)} />

      {(scAbertos.length > 0 || parados.length > 0 || lotesAguardando.length > 0) && (
        <div className="card">
          <h2 style={{ marginBottom: 10 }}>Alertas</h2>
          {lotesAguardando.map((l) => (
            <div key={l.id} className="alerta bad">
              <div><b>Recebimento sem pedido:</b> <span className="mono">{l.numero}</span>{l.processo_externo ? ` (processo ${l.processo_externo})` : ''} · <b>{l.cliente || 'cliente não identificado'}</b> ·
                {' '}{pecasDoLote(l).length} peça(s) ({resumoTotais(pecasDoLote(l))}) · chegada {fmtData(l.data_chegada)}{l.recebimento_via ? ` via ${l.recebimento_via}` : ''}. Defina o destino.</div>
              <div className="acoes"><button className="btn peq" onClick={() => setLoteAberto(l)}>Definir destino</button></div>
            </div>
          ))}
          {scAbertos.map((s) => (
            <div key={s.id} className="alerta bad">
              <div><b>Peça sem conhecimento:</b> <span className="mono">{s.serial}</span> ({s.modelo}) bipada em {fmtDataHora(s.bipado_em)} por {s.bipado_por_nome}. Identifique o cliente e defina o que fazer.</div>
              <div className="acoes"><button className="btn peq" onClick={() => setSc(s)}>Resolver</button></div>
            </div>
          ))}
          {parados.map((p) => (
            <div key={p.id} className="alerta warn">
              <div><b>Pedido parado:</b> <span className="mono">{p.numero}</span> · {p.cliente} aguarda chegada há <b>{diasParado(p)} dias</b> (limite {lim}). Cobrar o cliente.
                {(p.contato_nome || p.contato_telefone) && <> Contato: <b>{p.contato_nome}</b>{p.contato_nome && p.contato_telefone && ' · '}{p.contato_telefone && <Telefone numero={p.contato_telefone}
                  mensagem={`${saudacao(p.contato_nome)}. Ainda não recebemos os equipamentos do pedido ${p.numero}. Pode nos informar a previsão de envio?`} />}</>}</div>
              <div className="acoes"><button className="btn peq" onClick={() => setAberto(p)}>Ver</button></div>
            </div>
          ))}
        </div>
      )}

      <div className="card">
        <div className="linha-titulo">
          <h2>Tratativa com o cliente <small>· análise concluída: decida com o cliente o que acontece com cada peça</small></h2>
        </div>
        {!concluidos.length ? <div className="vazio">Nenhum pedido aguardando tratativa.</div> : (
          <div className="tabela-rolagem" style={{ maxHeight: 300 }}>
            <table>
              <thead><tr><th>Pedido</th><th>Cliente</th><th>Concluído em</th><th>Analista</th><th className="num">Boas</th><th className="num">Com defeito</th><th>Laudo</th><th>Parado</th><th></th></tr></thead>
              <tbody>
                {concluidos.map((p) => {
                  const ps = dados.pecas.filter((x) => x.pedido_id === p.id)
                  return (
                    <tr key={p.id} className="clicavel" onClick={() => setAberto(p)}>
                      <td className="mono">{p.numero}</td><td>{p.cliente}</td><td>{fmtDataHora(p.concluido_em)}</td><td>{p.analista_nome}</td>
                      <td className="num">{ps.filter((x) => x.status === 'Boa').length}</td>
                      <td className="num">{ps.filter((x) => x.status === 'Ruim').length}</td>
                      <td>{p.laudo_path
                        ? <button className="btn peq laranja" onClick={(e) => { e.stopPropagation(); abrirLaudo(p.laudo_path, p.numero, p.id) }}>📄 Ver laudo</button>
                        : <button className="btn peq" onClick={async (e) => { e.stopPropagation(); const b = await gerarLaudo(user, p.id); recarregar(); mostrarLaudo(b, p.numero, p.id) }}>Gerar laudo</button>}</td>
                      <td><DiasParado pedido={p} limite={lim} /></td>
                      <td><button className="btn peq primario" onClick={(e) => { e.stopPropagation(); setTratar(p) }}>Registrar tratativa</button></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {dados.lotesSc.length > 0 && (
        <div className="card">
          <h2 style={{ marginBottom: 10 }}>Recebimentos sem pedido <small>· caixas que chegaram sem pedido aberto</small></h2>
          <div className="tabela-rolagem" style={{ maxHeight: 260 }}>
            <table>
              <thead><tr><th>Recebimento</th><th>Processo</th><th>Cliente</th><th>Chegada</th><th className="num">Peças</th><th>Status</th><th>Pedido gerado</th></tr></thead>
              <tbody>{dados.lotesSc.map((l) => (
                <tr key={l.id} className="clicavel" onClick={() => setLoteAberto(l)}>
                  <td className="mono">{l.numero}</td><td>{l.processo_externo || '—'}</td><td>{l.cliente || <span className="muted">não identificado</span>}</td>
                  <td>{fmtData(l.data_chegada)}</td><td className="num">{pecasDoLote(l).length}</td><td><BadgeLote s={l.status} /></td><td className="mono">{l.pedido_numero || '—'}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </div>
      )}

      <div className="card">
        <div className="linha-titulo">
          <h2>Pedidos <small>· status em tempo real</small></h2>
          <div className="dir">
            <input type="text" placeholder="Buscar pedido, cliente ou ID…" value={busca} onChange={(e) => setBusca(e.target.value)} style={{ width: 260 }} />
            <select value={filtro} onChange={(e) => setFiltro(e.target.value)} style={{ width: 200 }}>
              <option value="abertos">Em aberto</option><option value="todos">Todos</option>
              {STATUS.map((s) => <option key={s} value={s}>{ETAPA[s] ? `${s} · ${ETAPA[s]}` : s}</option>)}
            </select>
            <button className="btn laranja" onClick={() => irPara('abrir')}>+ Abrir pedido</button>
          </div>
        </div>
        <div className="tabela-rolagem">
          <table>
            <thead><tr><th>Pedido</th><th>Tipo</th><th>Cliente</th><th>Abertura</th><th>Aberto por</th><th>Status</th><th className="num">Esperada</th><th className="num">Recebida</th><th>Parado</th></tr></thead>
            <tbody>
              {lista.map((p) => (
                <tr key={p.id} className="clicavel" onClick={() => setAberto(p)}>
                  <td className="mono">{p.numero}</td><td>{p.tipo === 'DEV' ? 'Devolução' : 'Assistência'}</td><td>{p.cliente}</td>
                  <td>{fmtData(p.criado_em)}</td><td>{p.criado_por_nome}</td><td><Badge s={p.status} />{aguardandoIds(p) && <div><span className="badge b-warn" style={{ marginTop: 3 }}>IDs na chegada</span></div>}
                    {(dados.chegadas || []).some((c) => c.pedido_id === p.id && c.status === 'Aguardando retirada') && <div><span className="badge b-info" style={{ marginTop: 3 }} title="O recebimento avisou que chegou; aguardando o Laboratório retirar">📦 No recebimento</span></div>}</td>
                  <td className="num">{textoEsperada(p)}</td><td className="num">{p.qtd_recebida}</td><td><DiasParado pedido={p} limite={lim} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          {!lista.length && <div className="vazio">Nenhum pedido encontrado.</div>}
        </div>
      </div>
      {kpi && (
        <Modal titulo={{ abertos: `Pedidos em aberto (${abertos.length})`, chegada: `Aguardando chegada (${aguardandoChegada.length})`,
          tratativa: `Aguardando sua tratativa (${concluidos.length})`, sc: `Sem conhecimento (${scAbertos.length + lotesAguardando.length})` }[kpi]}
          onClose={() => setKpi(null)} largura={900}>
          {kpi === 'sc' ? (
            !scAbertos.length && !lotesAguardando.length ? <div className="vazio">Nada sem conhecimento no momento.</div> : (
              <div className="tabela-rolagem" style={{ maxHeight: '60vh' }}>
                <table>
                  <thead><tr><th>Tipo</th><th>Identificação</th><th>Detalhes</th><th>Quando</th><th></th></tr></thead>
                  <tbody>
                    {lotesAguardando.map((l) => (
                      <tr key={l.id} className="clicavel" onClick={() => { setKpi(null); setLoteAberto(l) }}>
                        <td>Recebimento sem pedido</td><td className="mono">{l.numero}</td>
                        <td>{l.cliente || <span className="muted">cliente não identificado</span>} · {pecasDoLote(l).length} peça(s)</td>
                        <td>{fmtData(l.data_chegada)}</td><td><button className="btn peq">Definir destino</button></td>
                      </tr>
                    ))}
                    {scAbertos.map((x) => (
                      <tr key={x.id} className="clicavel" onClick={() => { setKpi(null); setSc(x) }}>
                        <td>Peça avulsa</td><td className="mono">{x.serial}</td><td>{x.modelo}</td>
                        <td>{fmtDataHora(x.bipado_em)}</td><td><button className="btn peq">Resolver</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : (() => {
            const itens = kpi === 'abertos' ? abertos : kpi === 'chegada' ? aguardandoChegada : concluidos
            if (!itens.length) return <div className="vazio">Nenhum pedido nesta situação.</div>
            return (
              <div className="tabela-rolagem" style={{ maxHeight: '60vh' }}>
                <table>
                  <thead><tr><th>Pedido</th><th>Tipo</th><th>Cliente</th><th>Status</th><th className="num">Esperada</th><th className="num">Recebida</th><th>Parado</th><th></th></tr></thead>
                  <tbody>
                    {itens.map((p) => (
                      <tr key={p.id} className="clicavel" onClick={() => abrirPedido(p)}>
                        <td className="mono" style={{ whiteSpace: 'nowrap' }}>{p.numero}</td><td>{p.tipo === 'DEV' ? 'Devolução' : 'Assistência'}</td><td>{p.cliente}</td>
                        <td><Badge s={p.status} /></td><td className="num">{textoEsperada(p)}</td><td className="num">{p.qtd_recebida}</td>
                        <td><DiasParado pedido={p} limite={lim} /></td>
                        <td>{p.status === 'Análise concluída'
                          ? <button className="btn peq primario" onClick={(e) => { e.stopPropagation(); setKpi(null); setTratar(p) }}>Registrar tratativa</button>
                          : <button className="btn peq">Abrir</button>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          })()}
        </Modal>
      )}
      {aberto && <DetalhePedido pedido={aberto} onClose={() => setAberto(null)} />}
      {sc && <ResolverSC reg={sc} onClose={() => setSc(null)} />}
      {tratar && <Tratativa pedido={tratar} onClose={() => setTratar(null)} />}
      {loteAberto && <DetalheLoteSc lote={loteAberto} onClose={() => setLoteAberto(null)} />}
    </>
  )
}
