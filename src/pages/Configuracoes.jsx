import React, { useEffect, useState } from 'react'
import { useApp } from '../contexto.jsx'
import { backend } from '../lib/backend.js'
import { auditar, importarSaidas, listar, salvarConfig, salvarGarantiaCliente } from '../lib/api.js'
import { baixarCsv, fmtDataHora } from '../lib/regras.js'
import { avisar, confirmar, guardar } from '../lib/dialogos.js'

// Aceita "ID;data;cliente" (data em DD/MM/AAAA ou AAAA-MM-DD), separado por ; , ou tab.
function lerSaidas(texto) {
  const ok = [], erros = []
  for (const linha of texto.split(/\r?\n/)) {
    const l = linha.trim()
    if (!l) continue
    const [serial, data, cliente] = l.split(/[;\t,]/).map((s) => s?.trim())
    let iso = null
    if (/^\d{4}-\d{2}-\d{2}/.test(data || '')) iso = data.slice(0, 10)
    else { const m = (data || '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); if (m) iso = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` }
    if (!serial || !iso) { if (!/^id\b/i.test(l)) erros.push(l); continue }
    ok.push({ serial: serial.toUpperCase(), data_saida: iso, cliente: cliente || null, origem: 'Importação' })
  }
  return { ok, erros }
}

export default function Configuracoes() {
  const { user, dados, recarregar } = useApp()
  const [cfg, setCfg] = useState(dados.cfg)
  const [msg, setMsg] = useState('')
  const [saidasTxt, setSaidasTxt] = useState('')
  const [resImp, setResImp] = useState(null)
  const [audit, setAudit] = useState([])
  const [buscaAudit, setBuscaAudit] = useState('')
  const [perfis, setPerfis] = useState([])
  const [listas, setListas] = useState(() => Object.fromEntries(Object.entries(dados.cfg.diag).map(([k, v]) => [k, v.join('\n')])))
  const [msgListas, setMsgListas] = useState('')
  const [categoriasAtd, setCategoriasAtd] = useState(() => dados.cfg.atd_categorias.join('\n'))
  const [msgCategorias, setMsgCategorias] = useState('')

  // Últimos 2.000 registros. As linhas "db:" são o rastro técnico gravado pelo banco; ficam ocultas aqui.
  const carregarAudit = () => backend.recentes('auditoria', 'em', 2000).then((r) => setAudit(r.filter((a) => !String(a.acao).startsWith('db:'))))
  useEffect(() => { carregarAudit(); if (backend.modo === 'supabase') listar('profiles').then(setPerfis) }, [])

  const b = buscaAudit.toLowerCase()
  const auditFiltrada = audit.filter((a) => !b || `${a.usuario_nome} ${a.acao} ${a.entidade}`.toLowerCase().includes(b))

  return (
    <>
      <div className="grid g2" style={{ alignItems: 'start' }}>
        <div className="card">
          <h2 style={{ marginBottom: 12 }}>Parâmetros</h2>
          <div className="grid">
            <label className="campo">Dias para alerta de pedido parado (pendente de chegada)
              <input type="number" min="1" value={cfg.dias_alerta_parado} onChange={(e) => setCfg({ ...cfg, dias_alerta_parado: e.target.value })} />
            </label>
            <label className="campo">Garantia padrão (dias a partir da saída)
              <input type="number" min="1" value={cfg.garantia_padrao_dias} onChange={(e) => setCfg({ ...cfg, garantia_padrao_dias: e.target.value })} />
            </label>
            <label className="campo">Analista responsável (nome que assina o laudo)
              <input type="text" value={cfg.analista_laudo || ''} onChange={(e) => setCfg({ ...cfg, analista_laudo: e.target.value })} placeholder="Ex.: Mariana Araujo" />
            </label>
            <label className="campo">E-mail(s) do Suporte para alertas (separe por vírgula)
              <input type="text" value={cfg.email_suporte} onChange={(e) => setCfg({ ...cfg, email_suporte: e.target.value })} placeholder="suporte@empresa.com.br" />
            </label>
            <div className="separador-ficha">E-mail do Resultado de Análise</div>
            <label className="campo">Destinatários (separe por vírgula ou um por linha)
              <textarea rows={3} value={cfg.email_resultado || ''} onChange={(e) => setCfg({ ...cfg, email_resultado: e.target.value })} placeholder="logistica@empresa.com.br, suporte@empresa.com.br" />
            </label>
            <label className="campo" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <input type="checkbox" checked={!!cfg.email_resultado_auto} onChange={(e) => setCfg({ ...cfg, email_resultado_auto: e.target.checked })} />
              Enviar sozinho quando o Laboratório concluir a análise
            </label>
            <div className="muted" style={{ fontSize: 12.5, marginTop: -6 }}>Vai com o quadro do resultado (bons e não aprovados por modelo), a planilha com cada ID e o laudo em PDF. Dá para ver e reenviar no pedido, em 📧 E-mail do resultado.</div>
            {msg && <div className="alerta ok">{msg}</div>}
            <div><button className="btn primario" onClick={async () => { await salvarConfig(user, { ...cfg, email_resultado: (cfg.email_resultado || '').split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean).join(', '), email_resultado_auto: cfg.email_resultado_auto ? '1' : '' }); setMsg('Configurações salvas.'); recarregar(); carregarAudit() }}>Salvar</button></div>
          </div>
        </div>

        <div className="card">
          <h2 style={{ marginBottom: 6 }}>Diagnóstico do laboratório <small>· listas da peça com defeito (uma opção por linha)</small></h2>
          <p className="muted" style={{ marginTop: 0 }}>Aparecem para o Laboratório ao registrar uma peça com anomalia e saem no laudo. Mudar um nome aqui não altera laudos já gerados.</p>
          <div className="grid g2">
            {[['defeitos', 'Defeitos constatados'], ['testes', 'Testes realizados'], ['causas', 'Causas prováveis'], ['semGarantia', 'Causas que tiram a garantia']].map(([k, rot]) => (
              <label key={k} className="campo">{rot}<textarea rows={7} value={listas[k]} onChange={(e) => setListas({ ...listas, [k]: e.target.value })} /></label>
            ))}
          </div>
          {msgListas && <div className="alerta ok" style={{ marginTop: 8 }}>{msgListas}</div>}
          <div style={{ marginTop: 8 }}><button className="btn primario" onClick={async () => {
            await salvarConfig(user, Object.fromEntries(Object.entries(listas).map(([k, v]) => [`diag_${k}`, v])))
            setMsgListas('Listas salvas.'); recarregar(); carregarAudit()
          }}>Salvar listas</button></div>
        </div>

        <div className="card">
          <h2 style={{ marginBottom: 6 }}>Categorias de atendimento <small>· uma por linha</small></h2>
          <p className="muted" style={{ marginTop: 0 }}>Aparecem para o Suporte ao abrir um atendimento (ticket) e nos Indicadores. "Troca/Devolução" sugere pedido DEV; as demais, AST.</p>
          <textarea rows={7} value={categoriasAtd} onChange={(e) => setCategoriasAtd(e.target.value)} style={{ width: '100%' }} />
          {msgCategorias && <div className="alerta ok" style={{ marginTop: 8 }}>{msgCategorias}</div>}
          <div style={{ marginTop: 8 }}><button className="btn primario" onClick={async () => {
            await salvarConfig(user, { atd_categorias: categoriasAtd })
            setMsgCategorias('Categorias salvas.'); recarregar(); carregarAudit()
          }}>Salvar categorias</button></div>
        </div>

        <div className="card">
          <h2>Clientes: garantia e IDs <small>· vazio = padrão ({dados.cfg.garantia_padrao_dias} dias)</small></h2>
          <div className="tabela-rolagem" style={{ maxHeight: 320, marginTop: 10 }}>
            <table>
              <thead><tr><th>Cliente</th><th style={{ width: 140 }}>Dias de garantia</th><th style={{ width: 120 }}>Não informa IDs</th></tr></thead>
              <tbody>{dados.clientes.slice().sort((a, b) => a.nome.localeCompare(b.nome)).map((c) => (
                <tr key={c.id}><td>{c.nome}</td><td>
                  <input type="number" min="1" defaultValue={c.garantia_dias ?? ''} placeholder="padrão"
                    onBlur={async (e) => { const v = e.target.value; if (String(v) !== String(c.garantia_dias ?? '')) { await salvarGarantiaCliente(user, c, v); recarregar() } }} />
                </td><td style={{ textAlign: 'center' }}>
                  <input type="checkbox" checked={!!c.sem_ids} title="Ao abrir pedido deste cliente, já marca que os IDs serão identificados na chegada"
                    onChange={async (e) => { await backend.update('clientes', c.id, { sem_ids: e.target.checked }); await auditar(user, `${c.nome}: ${e.target.checked ? 'marcado' : 'desmarcado'} "não informa os IDs"`, 'cliente', c.id); recarregar() }} />
                </td></tr>
              ))}</tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="card">
        <h2>Datas de saída das peças <small>· base da verificação de garantia</small></h2>
        <p className="muted">Cole as linhas exportadas do Sitallcom ou da planilha de pedidos no formato <span className="mono">ID;data de saída;cliente</span> (data em DD/MM/AAAA). IDs já existentes são atualizados.</p>
        <textarea className="mono" value={saidasTxt} onChange={(e) => setSaidasTxt(e.target.value)} placeholder={'2441234567;15/08/2026;Cliente X\n2010098765;02/09/2026;Cliente Y'} />
        <div className="chips" style={{ marginTop: 10, alignItems: 'center' }}>
          <label className="btn">Abrir arquivo CSV…<input type="file" accept=".csv,.txt" hidden onChange={async (e) => { const f = e.target.files[0]; if (f) setSaidasTxt(await f.text()) }} /></label>
          <button className="btn primario" disabled={!saidasTxt.trim()} onClick={async () => {
            const r = lerSaidas(saidasTxt)
            if (r.ok.length) await importarSaidas(user, r.ok)
            setResImp(r); if (r.ok.length) setSaidasTxt('')
            carregarAudit()
          }}>Importar</button>
          {resImp && <span className={resImp.erros.length ? 'badge b-warn' : 'badge b-ok'}>{resImp.ok.length} importada(s){resImp.erros.length ? ` · ${resImp.erros.length} linha(s) ignorada(s)` : ''}</span>}
        </div>
        {resImp?.erros.length > 0 && <div className="alerta warn" style={{ marginTop: 10 }}>Linhas não reconhecidas: {resImp.erros.slice(0, 5).join(' | ')}{resImp.erros.length > 5 && '…'}</div>}
      </div>

      {backend.modo === 'supabase' && (
        <div className="card">
          <h2>Usuários e perfis</h2>
          <p className="muted">Para incluir alguém: no Supabase, <b>Authentication → Users → Add user → Create new user</b>, com o e-mail da pessoa e uma senha provisória (deixe "Auto confirm user" marcado). Passe a senha para ela, que troca em <b>Trocar senha</b> no primeiro acesso. Todo login novo entra como Suporte; ajuste o perfil aqui.</p>
          <table>
            <thead><tr><th>Nome</th><th>E-mail</th><th style={{ width: 200 }}>Perfil</th></tr></thead>
            <tbody>{perfis.map((p) => (
              <tr key={p.id}><td>{p.nome}</td><td>{p.email}</td><td>
                <select value={p.perfil} disabled={p.id === user.id} onChange={async (e) => {
                  await backend.update('profiles', p.id, { perfil: e.target.value })
                  await auditar(user, `Alterou o perfil de ${p.nome} para ${e.target.value}`, 'profile', p.id)
                  setPerfis(await listar('profiles'))
                }}>
                  <option value="suporte">Suporte</option><option value="laboratorio">Laboratório</option><option value="gestao">Gestão</option><option value="recebimento">Recebimento</option>
                </select>
              </td></tr>
            ))}</tbody>
          </table>
        </div>
      )}

      <div className="card">
        <div className="linha-titulo">
          <h2>Registro de auditoria <small>· últimos {audit.length} registros</small></h2>
          <div className="dir">
            <input type="text" placeholder="Filtrar por pessoa ou ação…" value={buscaAudit} onChange={(e) => setBuscaAudit(e.target.value)} style={{ width: 260 }} />
            <button className="btn" onClick={carregarAudit}>Atualizar</button>
            <button className="btn" onClick={() => baixarCsv('auditoria.csv', auditFiltrada.map((a) => ({ Data: fmtDataHora(a.em), Usuario: a.usuario_nome || '', Acao: a.acao, Entidade: a.entidade || '', Detalhe: a.detalhe ? JSON.stringify(a.detalhe) : '' })))}>⬇ CSV</button>
          </div>
        </div>
        <div className="tabela-rolagem">
          <table>
            <thead><tr><th style={{ width: 150 }}>Data e hora</th><th style={{ width: 200 }}>Quem</th><th>Ação</th></tr></thead>
            <tbody>{auditFiltrada.slice(0, 500).map((a) => (
              <tr key={a.id}><td>{fmtDataHora(a.em)}</td><td>{a.usuario_nome || '—'}</td><td>{a.acao}</td></tr>
            ))}</tbody>
          </table>
        </div>
      </div>

      {backend.modo === 'demo' && !backend.zerado && (
        <div className="card">
          <h2>Modo demonstração</h2>
          <p className="muted">{backend.compartilhado
            ? 'Os dados de teste estão guardados no servidor de teste deste computador e são os mesmos em todos os navegadores. Reiniciar apaga para todos.'
            : 'Os dados estão só neste navegador.'} Para voltar aos dados de exemplo:</p>
          <button className="btn perigo" onClick={async () => { if (await confirmar('Apagar todos os dados de demonstração e recriar os exemplos?')) { await backend.resetarDemo(); location.reload() } }}>Reiniciar dados de exemplo</button>
        </div>
      )}
    </>
  )
}
