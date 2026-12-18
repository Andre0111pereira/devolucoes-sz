import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '../contexto.jsx'
import { criarPedido, pedidosAbertosComSerial } from '../lib/api.js'
import { MODELOS, NAO_IDENTIFICADO, atendimentoVazio, modeloPorId, parseIds, totaisPorModelo, fmtDataHora, tipoPedidoDaCategoria } from '../lib/regras.js'
import { CamposAtendimento, EscolherAnexos } from '../atendimento.jsx'
import { guardar } from '../lib/dialogos.js'
import { CHAVE_PEDIDO_DE_ATD, CHAVE_TIPO_DE_ATD } from './Atendimentos.jsx'

export default function AbrirPedido({ irPara }) {
  const { user, dados, recarregar } = useApp()
  const [tipo, setTipo] = useState('DEV')
  const [cliente, setCliente] = useState('')
  const [retornavel, setRetornavel] = useState(true)
  const [obs, setObs] = useState('')
  const [problema, setProblema] = useState('')
  const [reportados, setReportados] = useState({})
  const [atendimento, setAtendimento] = useState(atendimentoVazio)
  const [anexos, setAnexos] = useState([])
  const [idsNaChegada, setIdsNaChegada] = useState(false)
  const [qtdEstimada, setQtdEstimada] = useState('')
  const [lembrarSemIds, setLembrarSemIds] = useState(false)
  const [texto, setTexto] = useState('')
  const [bip, setBip] = useState('')
  const [manuais, setManuais] = useState({})
  const [emAberto, setEmAberto] = useState([])
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState('')
  const [criado, setCriado] = useState(null)
  const [agora, setAgora] = useState(new Date())
  const bipRef = useRef()
  const [atdOrigem, setAtdOrigem] = useState(null) // ticket que originou o pedido

  // Veio do "Gerar pedido" de um atendimento: já preenche com os dados do ticket.
  useEffect(() => {
    const id = guardar.get(CHAVE_PEDIDO_DE_ATD)
    const tipoEscolhido = guardar.get(CHAVE_TIPO_DE_ATD)
    if (!id) return
    guardar.del(CHAVE_PEDIDO_DE_ATD); guardar.del(CHAVE_TIPO_DE_ATD)
    const a = dados.atendimentos.find((x) => x.id === id)
    if (!a) return
    setAtdOrigem(a)
    setTipo(['DEV', 'AST'].includes(tipoEscolhido) ? tipoEscolhido : tipoPedidoDaCategoria(a.categoria))
    setCliente(a.cliente)
    setProblema([a.assunto, a.descricao].filter(Boolean).join(' · '))
    if (Array.isArray(a.seriais) && a.seriais.length) setTexto(a.seriais.join('\n'))
    setAtendimento((v) => ({ ...v, contato_nome: a.contato_nome || '', contato_telefone: a.contato_telefone || '' }))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { const t = setInterval(() => setAgora(new Date()), 30000); return () => clearInterval(t) }, [])

  const clienteCad = dados.clientes.find((c) => c.nome.toLowerCase() === cliente.trim().toLowerCase())
  // Cliente marcado como "não informa os IDs": já marca a identificação na chegada.
  useEffect(() => { setLembrarSemIds(!!clienteCad?.sem_ids); if (clienteCad?.sem_ids) setIdsNaChegada(true) }, [clienteCad?.id, clienteCad?.sem_ids])

  const { ids, duplicados } = useMemo(() => parseIds(texto), [texto])
  const itens = ids.map((s) => {
    const auto = modeloPorId(s)
    return { serial: s, auto, modelo: auto === NAO_IDENTIFICADO ? manuais[s] || NAO_IDENTIFICADO : auto, problema_reportado: reportados[s] || '' }
  })
  const naoIdent = itens.filter((i) => i.auto === NAO_IDENTIFICADO)

  // Avisa se algum ID já está em outro pedido aguardando chegada.
  useEffect(() => {
    const t = setTimeout(() => pedidosAbertosComSerial(ids).then(setEmAberto).catch(() => {}), 500)
    return () => clearTimeout(t)
  }, [texto]) // eslint-disable-line react-hooks/exhaustive-deps

  const adicionarBip = (e) => {
    e.preventDefault()
    if (!bip.trim()) return
    setTexto((t) => (t.trim() ? t.trimEnd() + '\n' : '') + bip.trim().toUpperCase())
    setBip('')
    bipRef.current?.focus()
  }

  const salvar = async () => {
    setErro('')
    if (!cliente.trim()) return setErro('Informe o cliente.')
    setSalvando(true)
    try {
      const p = await criarPedido(user, { tipo, cliente, retornavel, observacao: obs, problemaReportado: problema, atendimento, anexos,
        idsNaChegada, qtdEstimada, atendimentoId: atdOrigem?.id, clienteSemIds: cliente.trim() && idsNaChegada ? lembrarSemIds : (clienteCad?.sem_ids && !idsNaChegada ? false : undefined), itens })
      setCriado({ ...p, atdNumero: atdOrigem?.numero, atdId: atdOrigem?.id })
      setAtdOrigem(null)
      setTexto(''); setObs(''); setManuais({}); setCliente(''); setProblema(''); setReportados({}); setAtendimento(atendimentoVazio()); setAnexos([]); setIdsNaChegada(false); setQtdEstimada(''); setLembrarSemIds(false)
      recarregar()
    } catch (e) { setErro(e.message) }
    setSalvando(false)
  }

  const ano = new Date().getFullYear()
  const proximo = dados.pedidos.filter((p) => p.tipo === tipo && p.ano === ano && String(p.numero).startsWith(tipo + '-')).reduce((m, p) => Math.max(m, p.seq), 0) + 1

  return (
    <div className="grid g2" style={{ alignItems: 'start' }}>
      <div className="card">
        <h2>Novo pedido</h2>
        <p className="muted" style={{ marginTop: 0 }}>
          Número gerado ao salvar (próximo previsto: <b className="mono">{tipo}-{ano}-{String(proximo).padStart(4, '0')}</b>) ·
          registrado por <b>{user.nome}</b> em {fmtDataHora(agora)}
        </p>

        {criado && (
          <div className="alerta ok" style={{ marginBottom: 14 }}>
            <div>Pedido <b className="mono">{criado.numero}</b> aberto para <b>{criado.cliente}</b>{criado.ids_na_chegada && !criado.qtd_esperada ? ' · IDs serão identificados na chegada' : ` com ${criado.qtd_esperada} peça(s)`}.</div>
            {criado.atdNumero && <div>Ligado ao atendimento <b className="mono">{criado.atdNumero}</b>: o andamento aparece no ticket.</div>}
            <div className="acoes">
              {criado.atdId && <button className="btn peq" onClick={() => { guardar.set('sz_atd_aberto', criado.atdId); irPara('atendimentos') }}>Voltar ao atendimento</button>}
              <button className="btn peq" onClick={() => irPara('suporte')}>Ver no painel</button>
            </div>
          </div>
        )}

        {atdOrigem && (
          <div className="alerta info" style={{ marginBottom: 14 }}>
            <div>Pedido a partir do atendimento <b className="mono">{atdOrigem.numero}</b> · {atdOrigem.assunto}. Confira os dados e salve.</div>
            <div className="acoes"><button className="btn peq" onClick={() => setAtdOrigem(null)} title="Abrir o pedido sem ligar ao ticket">Desvincular</button></div>
          </div>
        )}
        <div className="grid">
          <div className="form-linha">
            <label className="campo">Tipo
              <div className="seg">
                <button type="button" className={tipo === 'DEV' ? 'on' : ''} onClick={() => setTipo('DEV')}>Devolução</button>
                <button type="button" className={tipo === 'AST' ? 'on' : ''} onClick={() => setTipo('AST')}>Assistência</button>
              </div>
            </label>
            <label className="campo">Destino da peça
              <div className="seg">
                <button type="button" className={retornavel ? 'on' : ''} onClick={() => setRetornavel(true)}>Retornável</button>
                <button type="button" className={!retornavel ? 'on' : ''} onClick={() => setRetornavel(false)}>Descartável</button>
              </div>
            </label>
          </div>
          <label className="campo">Cliente
            <input type="text" list="lista-clientes" value={cliente} onChange={(e) => setCliente(e.target.value)} placeholder="Nome do cliente" />
            <datalist id="lista-clientes">{dados.clientes.map((c) => <option key={c.id} value={c.nome} />)}</datalist>
          </label>
          <div className="card" style={{ padding: '10px 12px', background: idsNaChegada ? 'var(--warn-bg)' : 'var(--bg-2)' }}>
            <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', cursor: 'pointer', fontSize: 14.5 }}>
              <input type="checkbox" checked={idsNaChegada} onChange={(e) => setIdsNaChegada(e.target.checked)} style={{ marginTop: 3 }} />
              <span><b>O cliente não sabe os IDs</b><span className="muted"> · o laboratório identifica as peças quando a caixa chegar</span></span>
            </label>
            {idsNaChegada && (
              <div className="form-linha" style={{ marginTop: 10, alignItems: 'center' }}>
                <label className="campo" style={{ flex: '0 1 220px' }}>Quantidade estimada (opcional)
                  <input type="number" min="1" value={qtdEstimada} onChange={(e) => setQtdEstimada(e.target.value)} placeholder="Ex.: 10" />
                </label>
                {cliente.trim() && (
                  <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', cursor: 'pointer', fontSize: 14 }}>
                    <input type="checkbox" checked={lembrarSemIds} onChange={(e) => setLembrarSemIds(e.target.checked)} style={{ marginTop: 3 }} />
                    <span><b>{cliente.trim()} normalmente não informa os IDs</b><span className="muted"> · marcar isto automaticamente nos próximos pedidos</span></span>
                  </label>
                )}
              </div>
            )}
          </div>
          <form onSubmit={adicionarBip}>
            <label className="campo">{idsNaChegada ? 'Bipar ID (opcional, se souber algum)' : 'Bipar ID (Enter adiciona)'}
              <input ref={bipRef} type="text" className="mono" value={bip} onChange={(e) => setBip(e.target.value)} placeholder="Bipe ou digite um ID" />
            </label>
          </form>
          <label className="campo">IDs das peças (cole a lista: um por linha, ou separados por vírgula/espaço)
            <textarea className="mono" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder={'2441234567\n2010098765\n1095551234'} />
          </label>
          <label className="campo">Problema reportado pelo cliente
            <textarea style={{ minHeight: 64 }} value={problema} onChange={(e) => setProblema(e.target.value)}
              placeholder="O que o cliente relatou. Vale para todas as peças; se alguma tiver um relato diferente, informe na lista ao lado." />
          </label>
          <div style={{ borderTop: '1px solid var(--line)', paddingTop: 12 }}>
            <h3 style={{ fontSize: 16, marginBottom: 10 }}>Dados do atendimento</h3>
            <CamposAtendimento valor={atendimento} onChange={setAtendimento} />
          </div>
          <EscolherAnexos arquivos={anexos} onChange={setAnexos} />
          <label className="campo">Observação interna (opcional)
            <input type="text" value={obs} onChange={(e) => setObs(e.target.value)} />
          </label>
          {duplicados.length > 0 && <div className="alerta warn">IDs repetidos na lista foram considerados uma vez: {[...new Set(duplicados)].join(', ')}</div>}
          {emAberto.length > 0 && (
            <div className="alerta warn">Atenção: {emAberto.map((x) => `${x.serial} (${x.numero})`).join(', ')} já estão em pedido aguardando chegada.</div>
          )}
          {erro && <div className="alerta bad">{erro}</div>}
          <div><button className="btn laranja" disabled={salvando || (!itens.length && !idsNaChegada)} onClick={salvar}>
            {salvando ? 'Salvando…' : idsNaChegada && !itens.length ? 'Abrir pedido (IDs identificados na chegada)' : `Abrir pedido com ${itens.length} peça(s)`}</button></div>
        </div>
      </div>

      <div className="card">
        <div className="linha-titulo">
          <h2>Peças <small>· {itens.length} no total</small></h2>
        </div>
        <div className="chips" style={{ marginBottom: 12 }}>
          {totaisPorModelo(itens).map(([m, n]) => (
            <span key={m} className={'chip' + (m === NAO_IDENTIFICADO ? ' b-warn' : '')}>{m}<b>{n}</b></span>
          ))}
          {!itens.length && <span className="muted">{idsNaChegada
            ? 'Sem IDs: o laboratório vai bipar as peças quando a caixa chegar, e elas aparecem neste pedido.'
            : 'Os totais por modelo aparecem aqui conforme os IDs são informados.'}</span>}
        </div>
        {naoIdent.length > 0 && (
          <div className="alerta warn" style={{ marginBottom: 10 }}>
            {naoIdent.length} ID(s) sem prefixo conhecido. Escolha o modelo manualmente (ex.: GL33).
            <div className="acoes">
              <select onChange={(e) => e.target.value && setManuais((m) => ({ ...m, ...Object.fromEntries(naoIdent.map((i) => [i.serial, e.target.value])) }))} defaultValue="">
                <option value="">Aplicar a todos…</option>
                {MODELOS.map((m) => <option key={m}>{m}</option>)}
              </select>
            </div>
          </div>
        )}
        <div className="tabela-rolagem">
          <table>
            <thead><tr><th>#</th><th>ID</th><th>Modelo</th><th>Problema reportado (se diferente)</th></tr></thead>
            <tbody>
              {itens.map((i, k) => (
                <tr key={i.serial}>
                  <td className="muted">{k + 1}</td>
                  <td className="mono">{i.serial}</td>
                  <td>
                    {i.auto !== NAO_IDENTIFICADO ? i.modelo : (
                      <select value={manuais[i.serial] || ''} onChange={(e) => setManuais((m) => ({ ...m, [i.serial]: e.target.value }))}
                        style={{ maxWidth: 200, borderColor: manuais[i.serial] ? undefined : 'var(--warn)' }}>
                        <option value="">Escolher modelo…</option>
                        {MODELOS.map((m) => <option key={m}>{m}</option>)}
                      </select>
                    )}
                  </td>
                  <td>
                    <input type="text" value={reportados[i.serial] || ''} placeholder={problema ? 'igual ao do pedido' : '—'}
                      onChange={(e) => setReportados((r) => ({ ...r, [i.serial]: e.target.value }))} style={{ padding: '5px 8px', fontSize: 13.5 }} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
