import React, { useMemo, useState } from 'react'
import { useApp } from '../contexto.jsx'
import { Badge, Foto, ListaAnexos, Modal, Reportado, mostrarLaudo } from '../componentes.jsx'
import { concluirAnalise, concluirRecebimento, desfazerAnalise, marcarBoas, registrarRuim, salvarDadosAnalise } from '../lib/api.js'
import { DEPOSITOS, aguardandoIds, diasParado, fmtData, textoEsperada, totaisPorModelo } from '../lib/regras.js'
import { avisar, confirmar, guardar } from '../lib/dialogos.js'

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
      placeholder={campo === 'parecer' ? 'opcional' : undefined}
      style={{ padding: '4px 6px', fontSize: 13, minWidth: campo === 'parecer' ? 180 : 170 }}
      onBlur={async () => {
        if (v === inicial) return
        try { await salvarDadosAnalise(user, peca, { [campo]: campo === 'ultima_comunicacao' ? deCampo(v) : v }); recarregar() }
        catch (e) { avisar('Não foi possível salvar: ' + e.message) }
      }} />
  )
}

function FormRuim({ peca, onClose }) {
  const { user, dados, recarregar } = useApp()
  const [problema, setProblema] = useState(peca.problema || '')
  const [destinacao, setDestinacao] = useState(peca.destinacao || '')
  const [deposito, setDeposito] = useState(peca.deposito || 'AN-MATRIZ')
  const [foto, setFoto] = useState(null)
  const [parecer, setParecer] = useState(peca.parecer || '')
  const [ultimaCom, setUltimaCom] = useState(paraCampo(peca.ultima_comunicacao))
  const [previa, setPrevia] = useState(null)
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState('')
  // Sugestões a partir do que já foi digitado (base para a futura lista de seleção).
  const sugestoes = (campo) => [...new Set(dados.pecas.map((p) => p[campo]).filter(Boolean))].filter((s) => !s.startsWith('Boa –')).sort()

  return (
    <Modal titulo={`Peça ruim · ${peca.serial}`} onClose={onClose} largura={620}>
      <p className="muted" style={{ marginTop: -6 }}>Modelo {peca.modelo}{peca.garantia && <> · garantia: <Badge s={peca.garantia} /></>}</p>
      <div className="alerta info" style={{ marginBottom: 12 }}><div><b>Problema reportado pelo cliente:</b> {peca.problema_reportado || 'não informado'}</div></div>
      <div className="grid">
        <label className="campo">Problema identificado (diagnóstico do laboratório · vai no laudo do cliente)
          <input type="text" list="sug-prob" value={problema} onChange={(e) => setProblema(e.target.value)} placeholder="Ex.: peça quebrada, peça oxidada" autoFocus />
          <datalist id="sug-prob">{sugestoes('problema').map((s) => <option key={s} value={s} />)}</datalist>
        </label>
        <label className="campo">Foto
          <input type="file" accept="image/*" capture="environment" onChange={(e) => { const f = e.target.files[0]; setFoto(f || null); setPrevia(f ? URL.createObjectURL(f) : null) }} />
        </label>
        {previa ? <img src={previa} alt="prévia" style={{ maxHeight: 180, borderRadius: 8, objectFit: 'contain' }} /> : peca.foto_path && <Foto path={peca.foto_path} />}
        <div className="form-linha">
          <label className="campo">Destinação (só no laudo interno)
            <input type="text" list="sug-dest" value={destinacao} onChange={(e) => setDestinacao(e.target.value)} placeholder="Ex.: enviar para conserto, descarte" />
            <datalist id="sug-dest">{sugestoes('destinacao').map((s) => <option key={s} value={s} />)}</datalist>
          </label>
          <label className="campo" style={{ flex: '0 1 240px' }}>Depósito (Sitallcom)
            <select value={deposito} onChange={(e) => setDeposito(e.target.value)}>
              {DEPOSITOS.map((d) => <option key={d.cod} value={d.cod}>{d.cod} – {d.nome}</option>)}
            </select>
          </label>
        </div>
        <div className="form-linha">
          <label className="campo">Observação técnica (opcional · vai no laudo)
            <input type="text" value={parecer} onChange={(e) => setParecer(e.target.value)} placeholder="Ex.: conector com sinais de umidade" />
          </label>
          <label className="campo" style={{ flex: '0 1 220px' }}>Última comunicação
            <input type="datetime-local" value={ultimaCom} onChange={(e) => setUltimaCom(e.target.value)} />
          </label>
        </div>
        {deposito === 'SUNT-MANUT' && <div className="alerta info">A peça ficará disponível na aba Suntech para entrar em um lote de envio.</div>}
        {erro && <div className="alerta bad">{erro}</div>}
        <div><button className="btn primario" disabled={!problema.trim() || !destinacao.trim() || salvando} onClick={async () => {
          setSalvando(true); setErro('')
          try { await registrarRuim(user, peca, { problema: problema.trim(), destinacao: destinacao.trim(), deposito, foto, parecer, ultima_comunicacao: deCampo(ultimaCom) }); recarregar(); onClose() }
          catch (e) { setErro(e.message); setSalvando(false) }
        }}>{salvando ? 'Salvando…' : 'Registrar peça ruim'}</button></div>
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

  const pecas = useMemo(() => (sel ? dados.pecas.filter((p) => p.pedido_id === sel.id).sort((a, b) => a.serial.localeCompare(b.serial)) : []), [dados, sel])
  const aAnalisar = pecas.filter((p) => p.status === 'Recebida')
  const analisadas = pecas.filter((p) => p.status === 'Boa' || p.status === 'Ruim')
  const naoChegaram = pecas.filter((p) => p.status === 'Esperada')

  const escolher = (id) => { setSelId(id); guardar.set('sz_analise_pedido', id); setMarcadas(new Set()) }
  const alternar = (id) => setMarcadas((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })
  const marcadasValidas = aAnalisar.filter((p) => marcadas.has(p.id)).map((p) => p.id)

  const concluir = async () => {
    if (aAnalisar.length) return avisar(`Ainda há ${aAnalisar.length} peça(s) recebida(s) sem análise.`)
    if (aguardandoIds(sel)) {
      if (!await confirmar(`O recebimento deste pedido (IDs identificados na chegada) ainda não foi concluído. Concluir o recebimento com ${sel.qtd_recebida} peça(s) e a análise?`)) return
      await concluirRecebimento(user, sel.id)
    }
    if (naoChegaram.length && !await confirmar(`${naoChegaram.length} peça(s) do pedido não chegaram. Concluir a análise mesmo assim?`)) return
    setOcupado(true)
    try {
      const { blob } = await concluirAnalise(user, sel.id)
      mostrarLaudo(blob, sel.numero, sel.id)
      guardar.del('sz_analise_pedido')
      recarregar()
    } catch (e) { avisar('Erro ao concluir: ' + e.message) }
    setOcupado(false)
  }

  return (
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
          </div>
        ))}
      </div>

      {sel && (
        <div>
          <div className="card">
            <div className="linha-titulo">
              <h2><span className="mono">{sel.numero}</span> <small>· {sel.cliente} · aberto em {fmtData(sel.criado_em)} · recebido em {fmtData(sel.recebido_em)}</small></h2>
              <div className="dir"><button className="btn ok" disabled={ocupado} onClick={concluir}>{ocupado ? 'Gerando laudo…' : '✓ Concluir análise e gerar laudo'}</button></div>
            </div>
            {sel.problema_reportado && <div className="alerta info" style={{ marginBottom: 10 }}><div><b>Problema reportado pelo cliente:</b> {sel.problema_reportado}</div></div>}
            <ListaAnexos pedido={sel} />
            <div className="chips">
              <span className="chip">A analisar<b>{aAnalisar.length}</b></span>
              <span className="chip">Boas<b>{pecas.filter((p) => p.status === 'Boa').length}</b></span>
              <span className="chip">Ruins<b>{pecas.filter((p) => p.status === 'Ruim').length}</b></span>
              <span className="chip">Não chegaram<b>{naoChegaram.length}</b></span>
              {totaisPorModelo(pecas).map(([m, n]) => <span key={m} className="chip">{m}<b>{n}</b></span>)}
            </div>
          </div>

          <div className="card">
            <div className="linha-titulo">
              <h2>Peças a analisar <small>· {aAnalisar.length}</small></h2>
              <div className="dir">
                <button className="btn" onClick={() => setMarcadas(new Set(marcadasValidas.length === aAnalisar.length ? [] : aAnalisar.map((p) => p.id)))}>
                  {marcadasValidas.length === aAnalisar.length && aAnalisar.length ? 'Desmarcar todas' : 'Selecionar todas'}
                </button>
                <button className="btn ok" disabled={!marcadasValidas.length || ocupado} onClick={async () => {
                  setOcupado(true); await marcarBoas(user, sel.id, marcadasValidas); setMarcadas(new Set()); recarregar(); setOcupado(false)
                }}>Boa – reutilização ({marcadasValidas.length})</button>
              </div>
            </div>
            {!aAnalisar.length ? <div className="vazio">Todas as peças recebidas já foram analisadas.</div> : (
              <div className="tabela-rolagem">
                <table>
                  <thead><tr><th style={{ width: 36 }}></th><th>ID</th><th>Modelo</th><th>Problema reportado</th><th>Garantia</th><th>Última comunicação</th><th></th></tr></thead>
                  <tbody>{aAnalisar.map((p) => (
                    <tr key={p.id} className="clicavel" onClick={() => alternar(p.id)}>
                      <td><input type="checkbox" checked={marcadas.has(p.id)} readOnly /></td>
                      <td className="mono">{p.serial}</td><td>{p.modelo}</td><td><Reportado peca={p} pedido={sel} /></td><td>{p.garantia ? <Badge s={p.garantia} /> : '—'}</td>
                      <td><CampoPeca peca={p} campo="ultima_comunicacao" tipo="datetime-local" /></td>
                      <td className="num"><button className="btn peq perigo" onClick={(e) => { e.stopPropagation(); setRuim(p) }}>Peça ruim…</button></td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
          </div>

          <div className="card">
            <h2 style={{ marginBottom: 10 }}>Analisadas <small>· {analisadas.length}</small></h2>
            {!analisadas.length ? <div className="vazio">Nada analisado ainda.</div> : (
              <div className="tabela-rolagem">
                <table>
                  <thead><tr><th>ID</th><th>Modelo</th><th>Resultado</th><th>Problema reportado</th><th>Problema identificado</th><th>Última comunicação</th><th>Observação técnica</th><th>Foto</th><th>Destinação</th><th>Depósito</th><th></th></tr></thead>
                  <tbody>{analisadas.map((p) => (
                    <tr key={p.id}>
                      <td className="mono">{p.serial}</td><td>{p.modelo}</td><td><Badge s={p.status} /></td><td><Reportado peca={p} pedido={sel} /></td><td>{p.problema || '—'}</td>
                      <td><CampoPeca peca={p} campo="ultima_comunicacao" tipo="datetime-local" /></td>
                      <td><CampoPeca peca={p} campo="parecer" tipo="text" /></td>
                      <td><Foto path={p.foto_path} /></td><td>{p.destinacao}</td><td>{p.deposito}</td>
                      <td className="num" style={{ whiteSpace: 'nowrap' }}>
                        {p.status === 'Ruim' && <button className="btn peq" onClick={() => setRuim(p)}>Editar</button>}{' '}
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
      {ruim && <FormRuim peca={ruim} onClose={() => setRuim(null)} />}
    </div>
  )
}
