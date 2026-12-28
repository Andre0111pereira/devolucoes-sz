// Operações do sistema (usadas pelas telas). Toda ação relevante gera registro de auditoria.
import { backend as db } from './backend.js'
import { CAMPOS_ATENDIMENTO, CATEGORIAS_ATD, DIAG_PADRAO, atdEncerrado, DESTINOS_FINAIS, linhasDe, analiseFechada, calcularStatus, fotosDe, fmtData, modeloPorId, reduzirImagem, verificarGarantia, podeConcluir, podeEditarRuim, NAO_IDENTIFICADO } from './regras.js'
import { gerarLaudoPdf, gerarLaudosIndividuaisPdf } from './laudo.js'
import { assuntoResultado, linhasPlanilha, montarHtmlResultado } from './emailResultado.js'
import { gerarXlsx, gerarZip } from './xlsx.js'

const agora = () => new Date().toISOString()

export async function auditar(user, acao, entidade, entidade_id, detalhe) {
  try {
    await db.insert('auditoria', { usuario_nome: user?.nome, acao, entidade, entidade_id: entidade_id ? String(entidade_id) : null, detalhe: detalhe || null })
  } catch (e) { console.warn('Falha ao gravar auditoria', e) }
}

// Quem assina no laudo: nome real do cadastro (só no laudo; nas telas aparece o perfil).
export const assinaturaDe = (user) => ({ nome: user?.nomeLaudo || user?.nome || 'Laboratório', perfil: user?.perfil || null })

// Envia e-mail ao Suporte (endereço definido em Configurações).
async function avisarSuporte(assunto, mensagem) {
  try { const cfg = await lerConfig(); await db.notify(assunto, mensagem, cfg.email_suporte) } catch (e) { console.warn(e) }
}

export async function lerConfig() {
  const rows = await db.list('config')
  const c = Object.fromEntries(rows.map((r) => [r.chave, r.valor]))
  return { dias_alerta_parado: Number(c.dias_alerta_parado || 7), garantia_padrao_dias: Number(c.garantia_padrao_dias || 90), email_suporte: c.email_suporte || '',
    analista_laudo: c.analista_laudo || '',
    // quem assina o laudo e os relatórios enviados ao cliente
    assinatura_nome: c.assinatura_nome || 'Andre Pereira', assinatura_cargo: c.assinatura_cargo || 'Supervisor de Operações',
    atd_categorias: c.atd_categorias ? linhasDe(c.atd_categorias) : CATEGORIAS_ATD,
    diag: Object.fromEntries(Object.keys(DIAG_PADRAO).map((k) => [k, c[`diag_${k}`] ? linhasDe(c[`diag_${k}`]) : DIAG_PADRAO[k]])) }
}

export async function salvarConfig(user, valores) {
  // só valores simples (listas do diagnóstico são gravadas como texto, uma por linha)
  await db.upsert('config', Object.entries(valores).filter(([, v]) => v == null || typeof v !== 'object').map(([chave, valor]) => ({ chave, valor: String(valor ?? '') })), 'chave')
  await auditar(user, 'Alterou configurações', 'config', null, valores)
}

// ---------------- Pedidos ----------------
export async function pedidosAbertosComSerial(seriais) {
  if (!seriais.length) return []
  const pecas = await db.list('pecas', { serial: seriais })
  const ativas = pecas.filter((p) => p.pedido_id && p.status === 'Esperada')
  if (!ativas.length) return []
  const pedidos = await db.list('pedidos', { id: [...new Set(ativas.map((p) => p.pedido_id))] })
  return ativas.map((p) => ({ serial: p.serial, numero: pedidos.find((x) => x.id === p.pedido_id)?.numero }))
}

// Normaliza os dados do atendimento (vazio vira null).
function limparAtendimento(v = {}) {
  const out = {}
  for (const k of Object.keys(CAMPOS_ATENDIMENTO)) {
    if (!(k in v)) continue
    const t = typeof v[k] === 'string' ? v[k].trim() : v[k]
    out[k] = t === '' || t === undefined ? null : t
  }
  return out
}

export async function criarPedido(user, { tipo, cliente, retornavel, observacao, problemaReportado, atendimento, anexos = [], clienteSemNf,
  idsNaChegada = false, qtdEstimada, clienteSemIds, origemLote, origem, atendimentoId, itens, numeroFixo }) {
  if (!itens.length && !idsNaChegada && !origemLote) throw new Error('Informe ao menos um ID de peça, ou marque que os IDs serão identificados na chegada.')
  const dadosAtendimento = limparAtendimento(atendimento || {})
  const semModelo = itens.filter((i) => !i.modelo || i.modelo === NAO_IDENTIFICADO)
  if (semModelo.length) throw new Error(`Escolha o modelo das peças não identificadas: ${semModelo.map((i) => i.serial).join(', ')}`)
  const nomeCliente = cliente.trim()
  const clientes = await db.list('clientes', { nome: nomeCliente })
  if (!clientes.length) {
    const [novo] = await db.insert('clientes', { nome: nomeCliente, sem_nf: !!clienteSemNf, sem_ids: !!clienteSemIds })
    if (clienteSemNf) await auditar(user, `${nomeCliente}: marcado como "não envia NF"`, 'cliente', novo.id)
  } else if (clienteSemNf !== undefined && !!clientes[0].sem_nf !== !!clienteSemNf) {
    await salvarClienteSemNf(user, clientes[0], !!clienteSemNf)
  }
  if (clientes.length && clienteSemIds !== undefined && !!clientes[0].sem_ids !== !!clienteSemIds) {
    await db.update('clientes', clientes[0].id, { sem_ids: !!clienteSemIds })
    await auditar(user, `${nomeCliente}: ${clienteSemIds ? 'marcado' : 'desmarcado'} "não informa os IDs"`, 'cliente', clientes[0].id)
  }

  // numeroFixo: o pedido usa um número que já existe (ex.: caixa da triagem já etiquetada com TRI-AAAA-NNNN)
  const num = numeroFixo || await db.proximoNumero(tipo)
  const [pedido] = await db.insert('pedidos', {
    numero: num.numero, tipo, ano: num.ano, seq: num.seq, cliente: nomeCliente, retornavel,
    ...dadosAtendimento,
    lote_sc_id: origemLote?.id || null, processo_externo: origemLote?.processo_externo || null,
    ...(origem ? { origem } : {}),
    ...(atendimentoId ? { atendimento_id: atendimentoId } : {}),
    ids_na_chegada: !!idsNaChegada, qtd_estimada: idsNaChegada && Number(qtdEstimada) > 0 ? Number(qtdEstimada) : null, recebimento_fechado: false,
    observacao: observacao || null, problema_reportado: problemaReportado?.trim() || null, status: 'Pendente de chegada', qtd_esperada: itens.length, qtd_recebida: 0,
    criado_por: db.modo === 'supabase' ? user.id : null, criado_por_nome: user.nome, criado_em: agora(),
  })
  // Problema reportado por peça; se não houver, vale o informado para o pedido todo.
  if (itens.length) await db.insert('pecas', itens.map((i) => ({ pedido_id: pedido.id, serial: i.serial, modelo: i.modelo, status: 'Esperada',
    problema_reportado: i.problema_reportado?.trim() || problemaReportado?.trim() || null })))
  await auditar(user, `Abriu o pedido ${pedido.numero}`, 'pedido', pedido.id, { cliente: nomeCliente, pecas: itens.length, tipo })
  if (atendimentoId) await ligarPedidoAoAtendimento(user, atendimentoId, pedido)
  if (anexos.length) return adicionarAnexos(user, pedido.id, anexos)
  return pedido
}

// Atualiza contato, forma de envio etc. depois da abertura.
export async function atualizarAtendimento(user, pedidoId, valores) {
  const [pedido] = await db.list('pedidos', { id: pedidoId })
  const novo = limparAtendimento(valores)
  const mudou = Object.keys(novo).filter((k) => (pedido[k] ?? null) !== novo[k])
  if (!mudou.length) return pedido
  const atualizado = await db.update('pedidos', pedidoId, Object.fromEntries(mudou.map((k) => [k, novo[k]])))
  await auditar(user, `Alterou ${mudou.map((k) => CAMPOS_ATENDIMENTO[k]).join(', ')} do pedido ${pedido.numero}`, 'pedido', pedidoId,
    Object.fromEntries(mudou.map((k) => [k, { antes: pedido[k] ?? null, depois: novo[k] }])))
  return atualizado
}

// Anexos enviados pelo cliente (fotos, prints, e-mails, PDF).
export async function adicionarAnexos(user, pedidoId, arquivos) {
  const novos = []
  for (const f of arquivos) {
    const ehImagem = f.type?.startsWith('image/')
    const blob = ehImagem ? await reduzirImagem(f) : f
    if (db.modo === 'demo' && !db.zerado && blob.size > 1.5 * 1024 * 1024) throw new Error(`"${f.name}" é grande demais para o modo demonstração (máx. 1,5 MB).`)
    if ((db.modo === 'supabase' || db.zerado) && blob.size > 50 * 1024 * 1024) throw new Error(`"${f.name}" passa de 50 MB. Envie um vídeo mais curto ou com resolução menor.`)
    if (db.modo === 'online' && blob.size > 20 * 1024 * 1024) throw new Error(`"${f.name}" passa de 20 MB.`)
    const nome = f.name.replace(/[^\w.\-]+/g, '_')
    const path = await db.upload(`anexos/${pedidoId}/${Date.now()}-${nome}`, blob, ehImagem ? 'image/jpeg' : f.type || 'application/octet-stream')
    novos.push({ path, nome: f.name, tipo: ehImagem ? 'image/jpeg' : f.type || '', tamanho: blob.size, em: agora(), por: user.nome })
  }
  const [pedido] = await db.list('pedidos', { id: pedidoId })
  const atualizado = await db.update('pedidos', pedidoId, { anexos: [...(pedido.anexos || []), ...novos] })
  await auditar(user, `Anexou ${novos.map((n) => n.nome).join(', ')} ao pedido ${pedido.numero}`, 'pedido', pedidoId)
  return atualizado
}

export async function removerAnexo(user, pedidoId, path) {
  const [pedido] = await db.list('pedidos', { id: pedidoId })
  const anexo = (pedido.anexos || []).find((a) => a.path === path)
  await db.update('pedidos', pedidoId, { anexos: (pedido.anexos || []).filter((a) => a.path !== path) })
  await auditar(user, `Removeu o anexo ${anexo?.nome || path} do pedido ${pedido.numero}`, 'pedido', pedidoId)
}

export async function salvarClienteSemNf(user, cliente, semNf) {
  await db.update('clientes', cliente.id, { sem_nf: semNf })
  await auditar(user, `${cliente.nome}: ${semNf ? 'marcado como "não envia NF"' : 'desmarcado "não envia NF"'}`, 'cliente', cliente.id)
}

export async function recalcularPedido(pedidoId) {
  const [pedido] = await db.list('pedidos', { id: pedidoId })
  if (!pedido) return null
  const pecas = await db.list('pecas', { pedido_id: pedidoId })
  const recebidas = pecas.filter((p) => p.status !== 'Esperada')
  const analisadas = pecas.filter((p) => p.analisado_em)
  const min = (arr, k) => arr.map((p) => p[k]).filter(Boolean).sort()[0] || null
  const max = (arr, k) => arr.map((p) => p[k]).filter(Boolean).sort().at(-1) || null
  const patch = {
    status: calcularStatus(pedido, pecas),
    qtd_esperada: pecas.length,
    qtd_recebida: recebidas.length,
    recebido_em: min(recebidas, 'recebido_em'),
    recebido_total_em: pedido.ids_na_chegada
      ? (pedido.recebimento_fechado ? pedido.recebido_total_em || agora() : null)
      : recebidas.length === pecas.length && pecas.length ? max(recebidas, 'recebido_em') : null,
    analise_inicio_em: [pedido.analise_iniciada_em, min(analisadas, 'analisado_em')].filter(Boolean).sort()[0] || null,
  }
  return db.update('pedidos', pedidoId, patch)
}

// ---------------- Bipagem ----------------
// Última comunicação do ID segundo a base de monitoramento do Sitallcom (a Torre de Controle envia a cada ~30 min).
// É gravada na peça quando ela chega (antes dos testes do laboratório, que fazem o equipamento comunicar de novo).
export async function comunicacoes(seriais) {
  if (!seriais.length) return {}
  try {
    const r = await db.list('comunicacao_equip', { serial: seriais })
    return Object.fromEntries(r.map((c) => [c.serial, c.data_sistema || c.data_gps]).filter(([, d]) => d))
  } catch { return {} }
}
const comunicacaoDe = async (serial) => (await comunicacoes([serial]))[serial] || null
const comUc = (uc) => (uc ? { ultima_comunicacao: uc } : {})

// Completa a última comunicação das peças que ainda estão sem (ex.: recebidas antes da integração).
export async function completarComunicacao(pecas) {
  const faltam = pecas.filter((p) => !p.ultima_comunicacao)
  const mapa = await comunicacoes(faltam.map((p) => p.serial))
  let n = 0
  for (const p of faltam) if (mapa[p.serial]) { await db.update('pecas', p.id, { ultima_comunicacao: mapa[p.serial] }); n++ }
  return n
}

async function garantiaDe(serial, cliente) {
  const [saida] = await db.list('saidas', { serial })
  const cfg = await lerConfig()
  let dias = cfg.garantia_padrao_dias
  if (cliente) {
    const [c] = await db.list('clientes', { nome: cliente })
    if (c?.garantia_dias) dias = c.garantia_dias
  }
  return { ...verificarGarantia(saida?.data_saida, new Date(), dias), data_saida: saida?.data_saida || null }
}

export async function historicoSerial(serial, excetoPecaId) {
  const pecas = (await db.list('pecas', { serial })).filter((p) => p.id !== excetoPecaId && p.status !== 'Esperada')
  const pedidos = pecas.length ? await db.list('pedidos', { id: [...new Set(pecas.map((p) => p.pedido_id).filter(Boolean))] }) : []
  const sc = await db.list('sem_conhecimento', { serial })
  return [
    ...pecas.map((p) => {
      const ped = pedidos.find((x) => x.id === p.pedido_id)
      return { origem: ped?.numero || (p.lote_sc_id ? 'Recebimento sem pedido' : '—'), cliente: ped?.cliente, data: p.recebido_em || ped?.criado_em, status: p.status, problema: p.problema }
    }),
    ...sc.map((s) => ({ origem: 'Sem conhecimento', cliente: s.cliente, data: s.bipado_em, status: s.status, problema: s.destino })),
  ].sort((a, b) => String(b.data).localeCompare(String(a.data)))
}

// Ao bipar, verifica também se o ID é uma pendência de devolução de assistência (pedido AS):
// se for, o resultado traz a pendência e ela é marcada como devolvida.
export async function biparPeca(user, serialBruto, pedidoFocoId, loteFocoId) {
  const r = await biparPecaBase(user, serialBruto, pedidoFocoId, loteFocoId)
  if (!r?.serial) return r
  // Recebimento bipando: é a entrada oficial e avisa o Laboratório que há peças para retirar.
  // Laboratório bipando: mostra que já retirou os equipamentos avisados no recebimento.
  if (user.perfil === 'recebimento') await registrarEntradaNoRecebimento(user, r, 1)
  else if (r.tipo === 'ok' && r.pedido?.id) await retirarChegadasDoPedido(user, r.pedido.id, 'Bipagem no laboratório')
  // Laboratório bipando uma peça que o Recebimento já deu entrada: não é repetição, é a conferência
  // da retirada. Abre o pedido para seguir para a análise (e baixa o aviso de retirada).
  if (r.tipo === 'repetida' && user.perfil !== 'recebimento' && r.peca?.pedido_id && r.peca.status === 'Recebida' &&
      r.peca.recebido_por_nome === 'Recebimento') {
    r.tipo = 'conferida'
    await retirarChegadasDoPedido(user, r.pedido.id, 'Conferida na bipagem do laboratório')
    await auditar(user, `Conferiu ${r.serial} no pedido ${r.pedido.numero} (entrada feita pelo Recebimento)`, 'peca', r.peca.id)
  }
  const pend = await pendenciaDoSerial(r.serial)
  if (pend) {
    r.pendencia = pend
    if (!pend.devolvido_em && !pend.retorno) { // a peça chegou fisicamente: a pendência está resolvida
      const ref = r.pedido?.numero || r.lote?.numero || (r.tipo === 'sem_conhecimento' ? 'Sem conhecimento' : 'Bipagem')
      try {
        await db.update('pendencias_assist', pend.id, { devolvido_em: agora(), devolvido_por_nome: user.nome, devolvido_ref: ref })
        await auditar(user, `Devolução da assistência ${pend.pedido_as || ''}: ${r.serial} voltou (${pend.cliente || 'cliente'})`, 'pendencia', pend.id)
        r.pendencia = { ...pend, baixada_agora: true, devolvido_ref: ref }
      } catch (e) { console.warn('Falha ao dar baixa na pendência', e) }
    }
  }
  return r
}

async function biparPecaBase(user, serialBruto, pedidoFocoId, loteFocoId) {
  const serial = serialBruto.trim().toUpperCase()
  if (!serial) return null
  const todas = await db.list('pecas', { serial })
  const pedidosIds = [...new Set(todas.map((p) => p.pedido_id).filter(Boolean))]
  const pedidos = pedidosIds.length ? await db.list('pedidos', { id: pedidosIds }) : []
  const abertos = new Set(pedidos.filter((p) => !analiseFechada(p)).map((p) => p.id))

  const esperadas = todas.filter((p) => p.status === 'Esperada' && abertos.has(p.pedido_id))
  const alvo = esperadas.find((p) => p.pedido_id === pedidoFocoId) || esperadas[0]

  if (alvo) {
    const pedido = pedidos.find((p) => p.id === alvo.pedido_id)
    const garantia = await garantiaDe(serial, pedido.cliente)
    await db.update('pecas', alvo.id, { status: 'Recebida', recebido_em: agora(), recebido_por_nome: user.nome, garantia: garantia.status,
      ...(alvo.ultima_comunicacao ? {} : comUc(await comunicacaoDe(serial))) })
    const atualizado = await recalcularPedido(pedido.id)
    await auditar(user, `Bipou ${serial} no pedido ${pedido.numero}`, 'peca', alvo.id)
    return { tipo: 'ok', serial, peca: alvo, pedido: atualizado, garantia, historico: await historicoSerial(serial, alvo.id) }
  }

  const jaRecebida = todas.find((p) => p.status !== 'Esperada' && abertos.has(p.pedido_id))
  if (jaRecebida) {
    const pedido = pedidos.find((p) => p.id === jaRecebida.pedido_id)
    return { tipo: 'repetida', serial, peca: jaRecebida, pedido, historico: await historicoSerial(serial, jaRecebida.id) }
  }
  // Já bipada num recebimento sem pedido que ainda não virou pedido
  const lotesAbertosIds = new Set((await lotesScAbertos(true)).map((l) => l.id))
  const noLote = todas.find((p) => !p.pedido_id && lotesAbertosIds.has(p.lote_sc_id))
  if (noLote) {
    const [lote] = await db.list('lotes_sc', { id: noLote.lote_sc_id })
    return { tipo: 'repetida', serial, peca: noLote, pedido: { numero: lote.numero, cliente: lote.cliente || 'cliente não identificado' }, historico: await historicoSerial(serial, noLote.id) }
  }

  // ID com pendência de retorno de assistência em aberto: cliente e pedido AS já são conhecidos,
  // então a peça vai para o pedido de retorno DAQUELE cliente (mesmo que outro pedido esteja em foco).
  const pend = await pendenciaDoSerial(serial)
  if (pend && !pend.devolvido_em && !pend.retorno) return receberRetornoAssistencia(user, serial, pend)

  // Recebimento sem pedido (lote) em foco: a peça entra nele.
  if (loteFocoId) {
    const [lote] = await db.list('lotes_sc', { id: loteFocoId })
    if (lote && lote.status === 'Recebendo') {
      const r = await incluirNoLote(user, serial, lote)
      return { tipo: 'lote_ok', serial, ...r, historico: await historicoSerial(serial, r.peca.id) }
    }
  }

  // Pedido em foco aguardando IDs: a peça entra direto nele.
  if (pedidoFocoId) {
    const [foco] = await db.list('pedidos', { id: pedidoFocoId })
    if (foco && foco.ids_na_chegada && !foco.recebimento_fechado && !analiseFechada(foco) && foco.origem !== ORIGEM_ASSIST) {
      const r = await incluirPecaNoPedido(user, serial, foco)
      return { tipo: 'ok', adicionada: true, serial, ...r, historico: await historicoSerial(serial, r.peca.id) }
    }
  }

  // Existem pedidos aguardando IDs: pergunta antes de criar "sem conhecimento" (evita alerta falso ao Suporte).
  const aguardando = await pedidosAguardandoIds()
  const lotesRecebendo = await lotesScAbertos(false)
  if ((aguardando.length || lotesRecebendo.length) && !pedidoFocoId && !loteFocoId) {
    return { tipo: 'escolher_pedido', serial, modelo: modeloPorId(serial), pedidosSemIds: aguardando, lotes: lotesRecebendo, historico: await historicoSerial(serial) }
  }
  return registrarSemConhecimento(user, serial)
}

// Pedidos abertos cujos IDs serão identificados na chegada.
export async function pedidosAguardandoIds() {
  const lista = await db.list('pedidos', { ids_na_chegada: true })
  return lista.filter((p) => !p.recebimento_fechado && !analiseFechada(p) && p.origem !== ORIGEM_ASSIST)
    .sort((a, b) => String(a.criado_em).localeCompare(String(b.criado_em)))
}

async function incluirPecaNoPedido(user, serial, pedido, problema) {
  const garantia = await garantiaDe(serial, pedido.cliente)
  const [peca] = await db.insert('pecas', {
    pedido_id: pedido.id, serial, modelo: modeloPorId(serial), status: 'Recebida', recebido_em: agora(), recebido_por_nome: user.nome,
    garantia: garantia.status, problema_reportado: problema || pedido.problema_reportado || null, ...comUc(await comunicacaoDe(serial)),
  })
  const atualizado = await recalcularPedido(pedido.id)
  await auditar(user, `Bipou ${serial} e incluiu no pedido ${pedido.numero} (IDs identificados na chegada)`, 'peca', peca.id)
  return { peca, pedido: atualizado, garantia }
}

export const ORIGEM_ASSIST = 'Retorno de assistência'

// Usa o pedido de retorno de assistência em aberto do cliente (caixa sendo recebida) ou abre um novo.
async function receberRetornoAssistencia(user, serial, pend) {
  const cliente = (pend.cliente || '').trim() || 'Cliente não identificado'
  const abertos = (await db.list('pedidos', { cliente }))
    .filter((p) => p.origem === ORIGEM_ASSIST && p.ids_na_chegada && !p.recebimento_fechado && !analiseFechada(p))
    .sort((a, b) => String(b.criado_em).localeCompare(String(a.criado_em)))
  const pedido = abertos[0] || await criarPedido(user, {
    tipo: 'AST', cliente, retornavel: true, idsNaChegada: true, itens: [], origem: ORIGEM_ASSIST,
    observacao: `Retorno de assistência (pedido ${pend.pedido_as || '—'}). Aberto automaticamente na bipagem do laboratório.`,
  })
  const r = await incluirPecaNoPedido(user, serial, pedido, `Retorno da assistência ${pend.pedido_as || ''}`.trim())
  return { tipo: 'ok', adicionada: true, assistencia: true, pedidoNovo: !abertos.length, serial, ...r, historico: await historicoSerial(serial, r.peca.id) }
}

// Laboratório confirma que a peça é do pedido que aguardava IDs.
export async function incluirNoPedidoSemIds(user, serial, pedidoId) {
  const [pedido] = await db.list('pedidos', { id: pedidoId })
  const r = await incluirPecaNoPedido(user, serial, pedido)
  if (user.perfil === 'recebimento') await registrarEntradaNoRecebimento(user, { tipo: 'ok', pedido: r.pedido }, 1)
  return { tipo: 'ok', adicionada: true, serial, ...r, historico: await historicoSerial(serial, r.peca.id) }
}

export async function definirModelo(user, peca, modelo) {
  await db.update('pecas', peca.id, { modelo })
  await auditar(user, `Definiu o modelo de ${peca.serial} como ${modelo}`, 'peca', peca.id)
}

// Laboratório terminou de bipar a caixa: o pedido passa a "Recebido" com o total real.
export async function concluirRecebimento(user, pedidoId) {
  const [pedido] = await db.list('pedidos', { id: pedidoId })
  await db.update('pedidos', pedidoId, { recebimento_fechado: true, recebido_total_em: agora() })
  const atualizado = await recalcularPedido(pedidoId)
  await auditar(user, `Concluiu o recebimento de ${pedido.numero}: ${atualizado.qtd_recebida} peça(s)` +
    (pedido.qtd_estimada ? ` (estimado ${pedido.qtd_estimada})` : ''), 'pedido', pedidoId)
  return atualizado
}

// ================= Recebimento: aviso de chegada =================
// O perfil Recebimento avisa que os equipamentos chegaram e estão disponíveis para retirada.
// O aviso aparece na Bipagem do Laboratório e sai sozinho quando uma peça do pedido é bipada.
export async function avisarChegada(user, { pedido, cliente, qtd, observacao }) {
  const [c] = await db.insert('chegadas', {
    pedido_id: pedido?.id || null, pedido_numero: pedido?.numero || null,
    cliente: (pedido?.cliente || cliente || '').trim() || null,
    qtd: Number(qtd) > 0 ? Number(qtd) : null, observacao: (observacao || '').trim() || null,
    status: 'Aguardando retirada', criado_por_nome: user.nome,
  })
  await auditar(user, `Avisou chegada no recebimento: ${pedido ? pedido.numero : 'sem pedido'} · ${c.cliente || 'cliente não identificado'}` +
    (c.qtd ? ` · ${c.qtd} equipamento(s)` : ''), 'chegada', c.id)
  return c
}

export async function marcarRetirada(user, chegada) {
  await db.update('chegadas', chegada.id, { status: 'Retirado', retirado_em: agora(), retirado_por_nome: user.nome, retirado_ref: 'Retirada confirmada' })
  await auditar(user, `Retirou no recebimento: ${chegada.pedido_numero || 'sem pedido'} · ${chegada.cliente || 'cliente não identificado'}`, 'chegada', chegada.id)
}

// Pede de novo a etiqueta da Zebra deste recebimento: o servidor de etiquetas vê a data nova e põe na fila.
export async function reimprimirEtiquetaChegada(user, chegada) {
  await db.update('chegadas', chegada.id, { etiqueta_pedida_em: agora() })
  await auditar(user, `Pediu reimpressão da etiqueta do recebimento ${chegada.pedido_numero || 'sem pedido'} · ${chegada.cliente || ''}`, 'chegada', chegada.id)
}

export async function cancelarChegada(user, chegada) {
  await db.update('chegadas', chegada.id, { status: 'Cancelado', retirado_em: agora(), retirado_por_nome: user.nome, retirado_ref: 'Aviso cancelado' })
  await auditar(user, `Cancelou o aviso de chegada: ${chegada.pedido_numero || 'sem pedido'} · ${chegada.cliente || ''}`, 'chegada', chegada.id)
}

// Peças bipadas pelo Recebimento: um aviso por pedido (ou recebimento sem pedido), somando a quantidade.
async function registrarEntradaNoRecebimento(user, r, n) {
  if (!['ok', 'lote_ok'].includes(r?.tipo)) return
  const alvo = r.tipo === 'ok' ? r.pedido : r.lote
  if (!alvo?.id) return
  const chave = r.tipo === 'ok' ? { pedido_id: alvo.id } : { lote_sc_id: alvo.id }
  try {
    const [aberta] = await db.list('chegadas', { ...chave, status: 'Aguardando retirada', via: 'bipagem' })
    if (aberta) await db.update('chegadas', aberta.id, { qtd: (aberta.qtd || 0) + n })
    else await db.insert('chegadas', { ...chave, pedido_numero: alvo.numero, cliente: alvo.cliente || null, qtd: n, via: 'bipagem',
      status: 'Aguardando retirada', criado_por_nome: user.nome })
  } catch (e) { console.warn('Falha ao registrar o aviso de retirada', e) }
}

async function retirarChegadasDoPedido(user, pedidoId, ref) {
  try {
    const abertas = await db.list('chegadas', { pedido_id: pedidoId, status: 'Aguardando retirada' })
    if (abertas.length) await db.updateMany('chegadas', abertas.map((c) => c.id), { status: 'Retirado', retirado_em: agora(), retirado_por_nome: user.nome, retirado_ref: ref })
  } catch (e) { console.warn('Falha ao baixar o aviso de chegada', e) }
}

// ================= Recebimento sem pedido (lote "sem conhecimento") =================
// Ex.: o cliente mandou uma caixa com centenas de equipamentos sem avisar. O laboratório abre
// um lote, bipa (ou cola) os IDs e conclui; o Suporte recebe UM alerta e gera o pedido depois.

// recebendoOuAguardando = true inclui também os lotes já concluídos aguardando o Suporte.
export async function lotesScAbertos(recebendoOuAguardando) {
  const todos = await db.list('lotes_sc')
  return todos.filter((l) => l.status === 'Recebendo' || (recebendoOuAguardando && l.status === 'Aguardando Suporte'))
}

export async function criarLoteSc(user, { cliente, processoExterno, recebimentoVia, dataChegada, observacao }) {
  const num = await db.proximoNumero('SC')
  const [lote] = await db.insert('lotes_sc', {
    numero: num.numero, ano: num.ano, seq: num.seq, cliente: cliente?.trim() || null, processo_externo: processoExterno?.trim() || null,
    recebimento_via: recebimentoVia || null, data_chegada: dataChegada || null, observacao: observacao?.trim() || null,
    status: 'Recebendo', criado_por_nome: user.nome, criado_em: agora(),
  })
  await auditar(user, `Abriu o recebimento sem pedido ${lote.numero}${lote.cliente ? ` (${lote.cliente})` : ''}`, 'lote_sc', lote.id)
  return lote
}

async function incluirNoLote(user, serial, lote) {
  const garantia = await garantiaDe(serial, lote.cliente)
  const [peca] = await db.insert('pecas', {
    pedido_id: null, lote_sc_id: lote.id, serial, modelo: modeloPorId(serial), status: 'Recebida',
    recebido_em: agora(), recebido_por_nome: user.nome, garantia: garantia.status, ...comUc(await comunicacaoDe(serial)),
  })
  await auditar(user, `Bipou ${serial} no recebimento sem pedido ${lote.numero}`, 'peca', peca.id)
  return { peca, lote, garantia }
}

export async function incluirNoLoteSc(user, serial, loteId) {
  const [lote] = await db.list('lotes_sc', { id: loteId })
  const r = await incluirNoLote(user, serial, lote)
  if (user.perfil === 'recebimento') await registrarEntradaNoRecebimento(user, { tipo: 'lote_ok', lote }, 1)
  return { tipo: 'lote_ok', serial, ...r, historico: await historicoSerial(serial, r.peca.id) }
}

// Lista colada (ex.: coluna de IDs da planilha que veio no e-mail). Inclui de uma vez.
export async function incluirListaNoLoteSc(user, loteId, seriais, { modelo: modeloFixo } = {}) {
  const [lote] = await db.list('lotes_sc', { id: loteId })
  const existentes = seriais.length ? await db.list('pecas', { serial: seriais }) : []
  const pedidosIds = [...new Set(existentes.map((p) => p.pedido_id).filter(Boolean))]
  const pedidos = pedidosIds.length ? await db.list('pedidos', { id: pedidosIds }) : []
  const abertos = new Map(pedidos.filter((p) => !analiseFechada(p)).map((p) => [p.id, p]))
  // Onde a peça já está: lotes abertos e caixas da triagem já fechadas (aguardando tratativa).
  const todosLotes = await db.list('lotes_sc')
  const loteDe = new Map(todosLotes.map((l) => [l.id, l]))
  const clienteDoLote = (l) => l?.cliente || (l?.recebimento_via === VIA_TRIAGEM ? 'Mapeamento interno' : 'cliente não identificado')
  const lotesAbertos = new Set(todosLotes.filter((l) => l.status === 'Recebendo' || l.status === 'Aguardando Suporte'
    || (l.recebimento_via === VIA_TRIAGEM && l.status === 'Lote fechado')).map((l) => l.id))
  const cfg = await lerConfig()
  let dias = cfg.garantia_padrao_dias
  if (lote.cliente) { const [c] = await db.list('clientes', { nome: lote.cliente }); if (c?.garantia_dias) dias = c.garantia_dias }
  const saidas = seriais.length ? await db.list('saidas', { serial: seriais }) : []

  const resultado = { incluidas: [], jaNoLote: [], dePedidos: [], ondeJa: {} }
  const ucs = await comunicacoes(seriais)
  const novas = []
  for (const serial of seriais) {
    const emPedido = existentes.find((p) => p.serial === serial && abertos.has(p.pedido_id))
    if (emPedido) { const pd = abertos.get(emPedido.pedido_id); resultado.dePedidos.push({ serial, numero: pd.numero, cliente: pd.cliente || '' }); continue }
    const jaEm = existentes.find((p) => p.serial === serial && !p.pedido_id && lotesAbertos.has(p.lote_sc_id))
    if (jaEm) { resultado.jaNoLote.push(serial); const l = loteDe.get(jaEm.lote_sc_id); resultado.ondeJa[serial] = { lote: l?.numero || '?', loteId: jaEm.lote_sc_id, cliente: clienteDoLote(l) }; continue }
    const saida = saidas.find((s) => s.serial === serial)
    novas.push({ pedido_id: null, lote_sc_id: lote.id, serial, modelo: modeloFixo || modeloPorId(serial), status: 'Recebida', recebido_em: agora(),
      recebido_por_nome: user.nome, garantia: verificarGarantia(saida?.data_saida, new Date(), dias).status, ...comUc(ucs[serial]) })
    resultado.incluidas.push(serial)
  }
  if (novas.length) await db.insert('pecas', novas)
  if (novas.length && user.perfil === 'recebimento') await registrarEntradaNoRecebimento(user, { tipo: 'lote_ok', lote }, novas.length)
  await auditar(user, `Incluiu ${novas.length} ID(s) colado(s) no recebimento sem pedido ${lote.numero}`, 'lote_sc', lote.id,
    { ignorados_ja_no_lote: resultado.jaNoLote.length, de_pedidos: resultado.dePedidos.length })
  return resultado
}

export async function definirModeloLote(user, lote, modeloDe, modeloPara) {
  const pecas = (await db.list('pecas', { lote_sc_id: lote.id })).filter((p) => p.modelo === modeloDe)
  if (!pecas.length) return
  await db.updateMany('pecas', pecas.map((p) => p.id), { modelo: modeloPara })
  await auditar(user, `Definiu ${pecas.length} peça(s) "${modeloDe}" como ${modeloPara} no ${lote.numero}`, 'lote_sc', lote.id)
}

// Laboratório terminou de bipar: o Suporte recebe UM alerta com os totais.
export async function concluirLoteSc(user, loteId) {
  const [lote] = await db.list('lotes_sc', { id: loteId })
  const pecas = await db.list('pecas', { lote_sc_id: loteId })
  const totais = {}
  for (const p of pecas) totais[p.modelo] = (totais[p.modelo] || 0) + 1
  // Lote de triagem fica só com a operação: fecha (entrada sistêmica) sem avisar o Suporte.
  if (lote.recebimento_via === VIA_TRIAGEM) {
    // etiqueta_pedida_em: o servidor de etiquetas põe as etiquetas (caixa + IDs) na fila da Zebra
    const fechado = await db.update('lotes_sc', loteId, { status: 'Lote fechado', concluido_em: agora(), qtd: pecas.length, totais, etiqueta_pedida_em: agora() })
    await auditar(user, `Fechou o lote de triagem ${lote.numero}: ${pecas.length} peça(s)`, 'lote_sc', loteId, totais)
    return fechado
  }
  const atualizado = await db.update('lotes_sc', loteId, { status: 'Aguardando Suporte', concluido_em: agora(), qtd: pecas.length, totais })
  await auditar(user, `Concluiu o recebimento sem pedido ${lote.numero}: ${pecas.length} peça(s)`, 'lote_sc', loteId, totais)
  avisarSuporte(`Recebimento sem pedido ${lote.numero}${lote.cliente ? ` · ${lote.cliente}` : ''} · ${pecas.length} peça(s)`,
    `O laboratório recebeu equipamentos sem pedido aberto.\n` +
    `Recebimento: ${lote.numero}${lote.processo_externo ? ` (processo ${lote.processo_externo})` : ''}\n` +
    `Cliente: ${lote.cliente || 'não identificado'}\nChegada: ${fmtData(lote.data_chegada)} · via ${lote.recebimento_via || '—'}\n` +
    Object.entries(totais).map(([m, n]) => `  ${m}: ${n}`).join('\n') + `\nTotal: ${pecas.length}\n\n` +
    `Defina a destinação no Painel do Suporte (gerar pedido de devolução ou encerrar).`)
  return atualizado
}

// Suporte: transforma o lote num pedido; as peças entram já recebidas.
export async function gerarPedidoDoLote(user, loteId, { tipo, cliente, retornavel, problemaReportado, atendimento, clienteSemNf }) {
  const [lote] = await db.list('lotes_sc', { id: loteId })
  if (lote.status === 'Convertido em pedido') throw new Error('Este recebimento já virou pedido.')
  if (!cliente?.trim()) throw new Error('Informe o cliente.')
  const pecas = await db.list('pecas', { lote_sc_id: loteId })
  const pedido = await criarPedido(user, {
    tipo, cliente, retornavel, problemaReportado, atendimento, clienteSemNf, origemLote: lote, itens: [],
    observacao: `Gerado a partir do recebimento sem pedido ${lote.numero}${lote.processo_externo ? ` (processo ${lote.processo_externo})` : ''}.`,
  })
  if (pecas.length) await db.updateMany('pecas', pecas.map((p) => p.id), { pedido_id: pedido.id, problema_reportado: problemaReportado?.trim() || null })
  const atualizado = await recalcularPedido(pedido.id)
  await db.update('lotes_sc', loteId, { status: 'Convertido em pedido', pedido_id: pedido.id, pedido_numero: pedido.numero, cliente: cliente.trim(), resolvido_em: agora(), resolvido_por_nome: user.nome })
  await auditar(user, `Gerou o pedido ${pedido.numero} a partir do recebimento sem pedido ${lote.numero} (${pecas.length} peça(s))`, 'lote_sc', loteId)
  return atualizado
}

export async function encerrarLoteSc(user, loteId, destino) {
  const [lote] = await db.list('lotes_sc', { id: loteId })
  await db.update('lotes_sc', loteId, { status: 'Encerrado', destino, resolvido_em: agora(), resolvido_por_nome: user.nome })
  await auditar(user, `Encerrou o recebimento sem pedido ${lote.numero}: ${destino}`, 'lote_sc', loteId)
}

export async function atualizarLoteSc(user, loteId, patch) {
  const [lote] = await db.list('lotes_sc', { id: loteId })
  await db.update('lotes_sc', loteId, patch)
  await auditar(user, `Alterou dados do recebimento sem pedido ${lote.numero}`, 'lote_sc', loteId, patch)
}

// Remove uma bipagem errada (peça bipada por engano ou leitura com dois IDs grudados).
// - recebimento sem pedido em andamento, ou pedido "IDs na chegada": a peça é apagada;
// - pedido com IDs informados: a peça volta para "Esperada".
export async function removerPecaBipada(user, peca) {
  if (peca.status === 'Boa' || peca.status === 'Ruim') throw new Error('Esta peça já foi analisada. Desfaça a análise antes.')
  if (!peca.pedido_id && peca.lote_sc_id) {
    const [lote] = await db.list('lotes_sc', { id: peca.lote_sc_id })
    if (lote?.status !== 'Recebendo') throw new Error('Este recebimento já foi concluído.')
    await db.remove('pecas', peca.id)
    await auditar(user, `Removeu ${peca.serial} do recebimento sem pedido ${lote.numero}`, 'peca', peca.id)
    return
  }
  const [pedido] = await db.list('pedidos', { id: peca.pedido_id })
  if (!pedido || analiseFechada(pedido)) throw new Error('O pedido já foi concluído.')
  if (pedido.ids_na_chegada && !pedido.recebimento_fechado) {
    await db.remove('pecas', peca.id)
    await auditar(user, `Removeu ${peca.serial} do pedido ${pedido.numero}`, 'peca', peca.id)
  } else {
    await db.update('pecas', peca.id, { status: 'Esperada', recebido_em: null, recebido_por_nome: null, garantia: null })
    await auditar(user, `Desfez o recebimento de ${peca.serial} no pedido ${pedido.numero}`, 'peca', peca.id)
  }
  await recalcularPedido(pedido.id)
}

// Descarta um recebimento sem pedido que foi aberto por engano (as peças bipadas são apagadas).
export async function cancelarLoteSc(user, loteId, motivo) {
  const [lote] = await db.list('lotes_sc', { id: loteId })
  if (lote.status !== 'Recebendo') throw new Error('Só dá para cancelar enquanto o recebimento está em andamento.')
  const pecas = (await db.list('pecas', { lote_sc_id: loteId })).filter((p) => !p.pedido_id)
  for (const p of pecas) await db.remove('pecas', p.id)
  await db.update('lotes_sc', loteId, { status: 'Cancelado', destino: motivo || 'Cancelado no recebimento', resolvido_em: agora(), resolvido_por_nome: user.nome })
  await auditar(user, `Cancelou o recebimento sem pedido ${lote.numero} (${pecas.length} peça(s) apagadas)`, 'lote_sc', loteId)
}

// Peça sem pedido aberto → registro "sem conhecimento" + alerta ao Suporte.
export async function registrarSemConhecimento(user, serial) {
  const existentes = await db.list('sem_conhecimento', { serial, status: ['Aberto', 'Aguardando laboratório'] })
  if (existentes.length) return { tipo: 'sem_conhecimento', serial, novo: false, registro: existentes[0], historico: await historicoSerial(serial) }
  const modelo = modeloPorId(serial)
  const [registro] = await db.insert('sem_conhecimento', { serial, modelo, status: 'Aberto', bipado_em: agora(), bipado_por_nome: user.nome })
  await auditar(user, `Bipou ${serial} sem pedido (sem conhecimento)`, 'sem_conhecimento', registro.id)
  avisarSuporte(`Peça sem conhecimento: ${serial}`,
    `O laboratório bipou a peça ${serial} (${modelo}) em ${new Date().toLocaleString('pt-BR')}, mas ela não pertence a nenhum pedido aberto.\n` +
    `Bipada por: ${user.nome}.\nIdentifique o cliente e defina o destino no Painel do Suporte.`)
  return { tipo: 'sem_conhecimento', serial, novo: true, registro, historico: await historicoSerial(serial) }
}

// Decisão do Suporte para a peça sem conhecimento. Toda opção volta para o laboratório:
//  - incluir em pedido aberto / abrir pedido: a peça entra no pedido já recebida e vai para a Análise;
//  - devolver ou outro: o laboratório vê a instrução na Bipagem e confirma quando fizer.
export const ACOES_SC = {
  pedido_existente: 'Incluir em pedido aberto',
  novo_pedido: 'Abrir pedido com esta peça',
  devolver: 'Devolver ao cliente',
  outro: 'Outro (descrever)',
}

async function receberPecaSc(user, reg, pedido, problema) {
  const garantia = await garantiaDe(reg.serial, pedido.cliente)
  const campos = { status: 'Recebida', recebido_em: reg.bipado_em || agora(), recebido_por_nome: reg.bipado_por_nome || user.nome, garantia: garantia.status,
    ...comUc(await comunicacaoDe(reg.serial)) }
  const esperada = (await db.list('pecas', { serial: reg.serial })).find((p) => p.pedido_id === pedido.id && p.status === 'Esperada')
  if (esperada) await db.update('pecas', esperada.id, campos)
  else await db.insert('pecas', { pedido_id: pedido.id, serial: reg.serial, modelo: reg.modelo || modeloPorId(reg.serial),
    problema_reportado: problema || pedido.problema_reportado || null, ...campos })
}

export async function resolverSemConhecimento(user, reg, { acao, cliente, pedidoId, tipo, retornavel, obs }) {
  const nota = obs?.trim() || ''
  if (acao === 'pedido_existente' || acao === 'novo_pedido') {
    let pedido
    if (acao === 'pedido_existente') {
      ;[pedido] = await db.list('pedidos', { id: pedidoId })
      if (!pedido || analiseFechada(pedido)) throw new Error('Escolha um pedido em aberto.')
    } else {
      if (!cliente?.trim()) throw new Error('Informe o cliente.')
      pedido = await criarPedido(user, { tipo: tipo || 'DEV', cliente, retornavel: retornavel !== false, idsNaChegada: true, itens: [],
        observacao: `Aberto pelo Suporte para a peça sem conhecimento ${reg.serial}.${nota ? ' ' + nota : ''}` })
    }
    await receberPecaSc(user, reg, pedido, nota)
    if (acao === 'novo_pedido') await db.update('pedidos', pedido.id, { recebimento_fechado: true, recebido_total_em: agora() })
    await recalcularPedido(pedido.id)
    const destino = `${acao === 'novo_pedido' ? 'Pedido aberto' : 'Incluída no pedido'} ${pedido.numero}${nota ? ' · ' + nota : ''}`
    await db.update('sem_conhecimento', reg.id, { status: 'Resolvido', acao, cliente: pedido.cliente, destino, pedido_id: pedido.id, pedido_numero: pedido.numero,
      resolvido_em: agora(), resolvido_por_nome: user.nome })
    await auditar(user, `Peça sem conhecimento ${reg.serial}: ${destino}`, 'sem_conhecimento', reg.id)
    return pedido
  }
  if (!ACOES_SC[acao]) throw new Error('Escolha o que fazer com a peça.')
  if (acao === 'outro' && !nota) throw new Error('Descreva o que o laboratório deve fazer.')
  const destino = acao === 'outro' ? nota : `${ACOES_SC[acao]}${nota ? ' · ' + nota : ''}`
  await db.update('sem_conhecimento', reg.id, { status: 'Aguardando laboratório', acao, cliente: cliente?.trim() || null, destino,
    resolvido_em: agora(), resolvido_por_nome: user.nome })
  await auditar(user, `Peça sem conhecimento ${reg.serial}: Suporte definiu "${destino}"`, 'sem_conhecimento', reg.id)
}

// Laboratório confirma que executou a decisão do Suporte (devolveu, descartou…).
export async function confirmarDecisaoSc(user, reg) {
  await db.update('sem_conhecimento', reg.id, { status: 'Resolvido', lab_ciente_em: agora(), lab_ciente_por_nome: user.nome })
  await auditar(user, `Laboratório executou a decisão para ${reg.serial}: ${reg.destino}`, 'sem_conhecimento', reg.id)
}

// ---------------- Análise ----------------
// "Start" da análise: o pedido passa a "Em análise" (com quem e desde quando), mesmo antes da primeira peça analisada.
export async function iniciarAnalise(user, pedidoId) {
  const [pedido] = await db.list('pedidos', { id: pedidoId })
  if (!pedido || analiseFechada(pedido)) throw new Error('Este pedido não está mais em análise.')
  if (pedido.analise_iniciada_em) return pedido
  await retirarChegadasDoPedido(user, pedidoId, 'Análise iniciada')
  await db.update('pedidos', pedidoId, { analise_iniciada_em: agora(), analise_iniciada_por_nome: user.nome })
  const atualizado = await recalcularPedido(pedidoId)
  await auditar(user, `Iniciou a análise de ${pedido.numero}`, 'pedido', pedidoId)
  return atualizado
}

// Ao analisar a primeira peça sem ter clicado em Iniciar análise, o start é registrado sozinho.
async function garantirInicioAnalise(user, pedidoId) {
  await retirarChegadasDoPedido(user, pedidoId, 'Análise iniciada')
  try {
    const [pedido] = await db.list('pedidos', { id: pedidoId })
    if (pedido && !pedido.analise_iniciada_em) await db.update('pedidos', pedidoId, { analise_iniciada_em: agora(), analise_iniciada_por_nome: user.nome })
  } catch (e) { console.warn('Falha ao registrar o início da análise', e) }
}

export async function marcarBoas(user, pedidoId, pecaIds) {
  await garantirInicioAnalise(user, pedidoId)
  // As fotos ficam: peça sem anomalia também leva as fotos ao laudo (inclusive as da análise em andamento).
  for (const p of await db.list('pecas', { id: pecaIds })) {
    const doRascunho = p.analise_rascunho?.fotos || []
    const tri = p.analise_rascunho?.tecnico?.enviado_por_laudo
    const { reparo: _r, ...outras } = p.assinaturas || {}
    const assinaturas = { ...outras, analise: assinaturaDe(user), ...(tri ? { triagem: tri } : {}) }
    const fotos = [...new Set([...fotosDe(p), ...doRascunho])]
    await db.update('pecas', p.id, { assinaturas, ...(doRascunho.length ? { fotos, foto_path: fotos[0] || null } : {}) })
  }
  await db.updateMany('pecas', pecaIds, {
    status: 'Boa', problema: null,
    analisado_em: agora(), analisado_por_nome: user.nome, analise_rascunho: null,
  })
  await completarComunicacao(await db.list('pecas', { id: pecaIds }))
  await recalcularPedido(pedidoId)
  await auditar(user, `Marcou ${pecaIds.length} peça(s) como boas`, 'pedido', pedidoId, { pecas: pecaIds })
}

// Análise em andamento (feita por etapas): guarda o que já foi feito na peça para continuar depois,
// sem perder nada. A peça continua "Recebida" até ser concluída como boa ou com defeito.
export async function salvarRascunhoAnalise(user, peca, rascunho, fotosNovas = [], fotosReparoNovas = []) {
  if (peca.pedido_id) await garantirInicioAnalise(user, peca.pedido_id)
  const fotos = [...(rascunho.fotos || [])]
  let i = 0
  for (const f of fotosNovas) {
    const blob = await reduzirImagem(f)
    fotos.push(await db.upload(`fotos/${peca.pedido_id}/${peca.serial}-${Date.now()}-${i++}.jpg`, blob, 'image/jpeg'))
  }
  // fotos do conserto: separadas (só no laudo interno)
  const fotos_reparo = [...(rascunho.fotos_reparo || [])]
  for (const f of fotosReparoNovas) {
    const blob = await reduzirImagem(f)
    fotos_reparo.push(await db.upload(`fotos/${peca.pedido_id}/${peca.serial}-conserto-${Date.now()}-${i++}.jpg`, blob, 'image/jpeg'))
  }
  rascunho = { ...rascunho, fotos_reparo }
  // quem salva a ficha depois do envio não tira a peça da análise técnica
  const tecnico = rascunho.tecnico || peca.analise_rascunho?.tecnico
  const r = { ...rascunho, ...(tecnico ? { tecnico } : {}), fotos, salvo_em: agora(), salvo_por_nome: user.nome }
  await db.update('pecas', peca.id, { analise_rascunho: r })
  await auditar(user, `Salvou a análise em andamento de ${peca.serial}`, 'peca', peca.id, { etapas: (r.testes || []).length, pendencia: r.pendencia || '' })
  return r
}

// Triagem → análise técnica: a peça que não está ok vai para o técnico com o que já foi visto
// (testes, defeito suspeito, fotos, anotação). Ela continua "Recebida" até o técnico concluir.
export async function enviarParaTecnico(user, peca, rascunho = {}, fotosNovas = [], motivo = '') {
  const base = rascunho && Object.keys(rascunho).length ? rascunho : (peca.analise_rascunho || {})
  const r = await salvarRascunhoAnalise(user, peca, { ...base, tecnico: { enviado_em: agora(), enviado_por_nome: user.nome, enviado_por_laudo: assinaturaDe(user), motivo: String(motivo || '').trim() } }, fotosNovas)
  await auditar(user, `Enviou ${peca.serial} para a análise técnica`, 'peca', peca.id, { motivo })
  return r
}

// Enviou para a análise técnica por engano: a peça volta para a verificação (mantém o que já foi feito).
export async function voltarDaAnaliseTecnica(user, peca) {
  const r = peca.analise_rascunho || {}
  if (!r.tecnico || peca.status !== 'Recebida') throw new Error('Esta peça não está na análise técnica.')
  const { tecnico, ...resto } = r
  await db.update('pecas', peca.id, { analise_rascunho: { ...resto, salvo_em: agora(), salvo_por_nome: user.nome } })
  await auditar(user, `Tirou ${peca.serial} da análise técnica (enviada por engano)`, 'peca', peca.id, { enviado_em: tecnico.enviado_em, motivo: tecnico.motivo })
}

// Concluir uma peça como boa a partir da ficha de análise (guarda os testes feitos e a descrição).
export async function marcarBoaComDados(user, peca, { testes = [], parecer, ultima_comunicacao, fotosManter = [], fotosNovas = [] }) {
  const fotos = [...fotosManter]
  let i = 0
  for (const f of fotosNovas) {
    const blob = await reduzirImagem(f)
    fotos.push(await db.upload(`fotos/${peca.pedido_id}/${peca.serial}-${Date.now()}-${i++}.jpg`, blob, 'image/jpeg'))
  }
  const tri = peca.analise_rascunho?.tecnico?.enviado_por_laudo
  await db.update('pecas', peca.id, { analise_rascunho: null, fotos, foto_path: fotos[0] || null,
    ...(tri ? { assinaturas: { ...(peca.assinaturas || {}), triagem: tri } } : {}) })
  await marcarBoas(user, peca.pedido_id, [peca.id])
  await db.update('pecas', peca.id, { testes, defeitos: [], parecer: parecer?.trim() || null, ...(ultima_comunicacao ? { ultima_comunicacao } : {}) })
}

// Dados da análise que vão no laudo: última comunicação do equipamento e observação técnica.
export async function salvarDadosAnalise(user, peca, campos) {
  const patch = {}
  if ('ultima_comunicacao' in campos) patch.ultima_comunicacao = campos.ultima_comunicacao || null
  if ('parecer' in campos) patch.parecer = campos.parecer?.trim() || null
  await db.update('pecas', peca.id, patch)
  await auditar(user, `Atualizou dados da análise de ${peca.serial}`, 'peca', peca.id, patch)
}

// Peça com defeito: diagnóstico, várias fotos, observação técnica e última comunicação.
// O destino físico (estoque, cliente, descarte…) é dado depois, na destinação final.
// reparo: undefined = não mexe · null = sem reparo · { descricao } = o técnico consertou (vai para o estoque;
// o laudo continua mostrando o defeito constatado e acrescenta o reparo feito).
export async function registrarRuim(user, peca, { problema, defeitos = [], testes = [], causa, garantia_cobertura, garantia_motivo, fotosManter = [], fotosNovas = [], parecer, ultima_comunicacao, reparo, fotosReparo }) {
  if (reparo && !reparo.descricao?.trim()) throw new Error('Descreva o que foi feito no reparo (vai no laudo).')
  if (user.perfil === 'laboratorio') {
    // confere no banco: a peça pode ter ido para o técnico (ou já ter sido concluída por ele) com a ficha aberta
    const [atual] = await db.list('pecas', { id: peca.id })
    if (atual?.analise_rascunho?.tecnico) throw new Error('Esta peça está na análise técnica: quem conclui é o técnico.')
    if (atual?.status === 'Ruim' && !podeEditarRuim(user, atual)) throw new Error('Esta peça foi concluída pelo técnico: só ele ou a Gestão podem alterar.')
    if (reparo) throw new Error('O reparo é registrado pelo técnico. Use "Enviar para análise técnica".')
  }
  if (peca.pedido_id) await garantirInicioAnalise(user, peca.pedido_id)
  const fotos = [...fotosManter]
  let i = 0
  for (const f of fotosNovas) {
    const blob = await reduzirImagem(f)
    fotos.push(await db.upload(`fotos/${peca.pedido_id}/${peca.serial}-${Date.now()}-${i++}.jpg`, blob, 'image/jpeg'))
  }
  const tri = peca.analise_rascunho?.tecnico?.enviado_por_laudo
  const { reparo: repAnt, ...outras } = peca.assinaturas || {}
  const assinaturas = { ...outras, analise: assinaturaDe(user), ...(tri ? { triagem: tri } : {}),
    ...(reparo ? { reparo: peca.reparo_resultado === 'Salvou' && repAnt ? repAnt : assinaturaDe(user) } : reparo === undefined && repAnt ? { reparo: repAnt } : {}) }
  await db.update('pecas', peca.id, { status: 'Ruim', problema, fotos, foto_path: fotos[0] || null, analisado_em: agora(), analisado_por_nome: user.nome, assinaturas,
    ...(fotosReparo !== undefined ? { fotos_reparo: reparo ? fotosReparo : [] } : {}),
    parecer: parecer?.trim() || null, ultima_comunicacao: ultima_comunicacao || peca.ultima_comunicacao || await comunicacaoDe(peca.serial),
    defeitos, testes, causa: causa || null, analise_rascunho: null,
    ...(reparo === undefined ? {} : reparo
      ? { reparo_resultado: 'Salvou', reparo_descricao: reparo.descricao.trim(), reparo_em: peca.reparo_resultado === 'Salvou' && peca.reparo_em ? peca.reparo_em : agora(), reparo_por_nome: user.nome }
      : { reparo_resultado: null, reparo_descricao: null, reparo_em: null, reparo_por_nome: null }),
    // a garantia é do Suporte: o laboratório só mexe nela se mandar (não apaga o que o Suporte decidiu)
    ...(garantia_cobertura !== undefined ? { garantia_cobertura: garantia_cobertura || null, garantia_motivo: garantia_motivo?.trim() || null } : {}) })
  await recalcularPedido(peca.pedido_id)
  await auditar(user, reparo ? `Registrou ${peca.serial} como reparada no laboratório (estoque)` : `Registrou ${peca.serial} como ruim`, 'peca', peca.id,
    { problema, causa, garantia_cobertura, fotos: fotos.length, ...(reparo ? { reparo: reparo.descricao } : {}) })
}

export async function desfazerAnalise(user, peca) {
  await db.update('pecas', peca.id, { status: 'Recebida', problema: null, destinacao: null, deposito: null, foto_path: null, fotos: [], analisado_em: null, analisado_por_nome: null,
    defeitos: [], testes: [], causa: null, garantia_cobertura: null, garantia_motivo: null,
    assinaturas: peca.assinaturas?.triagem ? { triagem: peca.assinaturas.triagem } : null,
    ...(peca.reparo_resultado && !peca.caixa_reparo_id ? { reparo_resultado: null, reparo_descricao: null, reparo_em: null, reparo_por_nome: null } : {}) })
  await recalcularPedido(peca.pedido_id)
  await auditar(user, `Desfez a análise de ${peca.serial}`, 'peca', peca.id)
}

// ---------------- Depois da análise ----------------
// 1) Suporte fecha a tratativa com o cliente, peça por peça, e devolve ao laboratório.
// Suporte: garantia de cada peça com defeito (coberta ou não). Atualiza o laudo para já sair com ela.
export async function salvarGarantias(user, pedidoId, garantias) {
  const [pedido] = await db.list('pedidos', { id: pedidoId })
  if (pedido?.status !== 'Análise concluída') throw new Error('A garantia é definida enquanto o pedido está na tratativa do Suporte.')
  for (const [id, g] of Object.entries(garantias)) {
    await db.update('pecas', id, { garantia_cobertura: g.cobertura || null, garantia_motivo: g.cobertura === 'Não coberta' ? (g.motivo?.trim() || null) : null })
  }
  await auditar(user, `Definiu a garantia das peças de ${pedido.numero}`, 'pedido', pedidoId, garantias)
  return gerarLaudo(user, pedidoId)
}

export async function registrarTratativa(user, pedidoId, { decisoes, obs, garantias }) {
  const [pedido] = await db.list('pedidos', { id: pedidoId })
  if (pedido?.status !== 'Análise concluída') throw new Error('Este pedido não está aguardando a tratativa do Suporte.')
  if (garantias && Object.keys(garantias).length) await salvarGarantias(user, pedidoId, garantias)
  const porDecisao = {}
  for (const [id, d] of Object.entries(decisoes)) (porDecisao[d] ||= []).push(id)
  for (const [d, ids] of Object.entries(porDecisao)) await db.updateMany('pecas', ids, { tratativa: d })
  await db.update('pedidos', pedidoId, { status: 'Aguardando destinação', tratativa_em: agora(), tratativa_por_nome: user.nome, tratativa_obs: obs?.trim() || null })
  await auditar(user, `Finalizou a tratativa de ${pedido.numero} com o cliente`, 'pedido', pedidoId, { decisoes: porDecisao, obs })
}

// 2) Laboratório dá o destino físico de cada peça e finaliza o pedido.
export async function concluirDestinacao(user, pedidoId, { destinos }) {
  const [pedido] = await db.list('pedidos', { id: pedidoId })
  if (pedido?.status !== 'Aguardando destinação') throw new Error('Este pedido não está aguardando a destinação final.')
  const porDestino = {}
  for (const [id, d] of Object.entries(destinos)) (porDestino[d] ||= []).push(id)
  for (const [d, ids] of Object.entries(porDestino)) {
    const def = DESTINOS_FINAIS.find((x) => x.nome === d)
    await db.updateMany('pecas', ids, { destino_final: d, destinacao: d, deposito: def?.deposito || null, destino_em: agora(), destino_por_nome: user.nome })
  }
  await db.update('pedidos', pedidoId, { status: 'Finalizado', finalizado_em: agora(), finalizado_por_nome: user.nome })
  await auditar(user, `Deu o destino final e finalizou ${pedido.numero}`, 'pedido', pedidoId, { destinos: porDestino })
}

// Volta um passo (ex.: o Suporte errou a decisão): destinação → tratativa.
export async function voltarParaTratativa(user, pedidoId) {
  const [pedido] = await db.list('pedidos', { id: pedidoId })
  await db.update('pedidos', pedidoId, { status: 'Análise concluída', tratativa_em: null })
  await auditar(user, `Devolveu ${pedido.numero} para a tratativa do Suporte`, 'pedido', pedidoId)
}

// Versão do layout do laudo. Ao mudar o layout, aumente este número: os laudos guardados
// em formato antigo são refeitos automaticamente quando alguém abre.
export const FORMATO_LAUDO = 11

// Monta o PDF. O laudo guardado (que pode ir ao cliente) é a versão sem destinação;
// a versão interna, com destinação e depósito, é gerada na hora quando alguém pede.
async function montarLaudo(pedidoId, analista, interno) {
  const [pedido] = await db.list('pedidos', { id: pedidoId })
  const pecas = await db.list('pecas', { pedido_id: pedidoId })
  const ruins = pecas.filter((p) => p.status === 'Ruim')
  const fotos = {}
  // foto que não existe mais no armazenamento não impede o laudo: entra como falha (aviso a quem abriu)
  for (const p of pecas) { const lista = fotosDe(p); if (lista.length) fotos[p.id] = await Promise.all(lista.map((f) => db.url(f).catch(() => null))) }
  // fotos do conserto: só na versão interna (a do cliente leva as fotos da análise)
  const fotosReparo = {}
  if (interno) for (const p of pecas) { const l = Array.isArray(p.fotos_reparo) ? p.fotos_reparo : []; if (l.length) fotosReparo[p.id] = await Promise.all(l.map((f) => db.url(f).catch(() => null))) }
  // Responsável: nome e cargo definidos em Configurações; os analistas vêm de cada peça (assinaturas).
  const cfg = await lerConfig()
  const blob = await gerarLaudoPdf({ pedido, pecas, fotos, fotosReparo, analista: cfg.assinatura_nome || cfg.analista_laudo || analista || pedido.analista_nome, cargo: cfg.assinatura_cargo, interno })
  return { pedido, pecas, ruins, blob, formato: FORMATO_LAUDO }
}

// Laudo para o cliente montado na hora, com as fotos e os dados atuais (sem gravar).
export async function laudoCliente(pedidoId) {
  return (await montarLaudo(pedidoId, null, false)).blob
}

export async function laudoInterno(pedidoId) {
  return (await montarLaudo(pedidoId, null, true)).blob
}

export async function concluirAnalise(user, pedidoId) {
  if (!podeConcluir(user)) throw new Error('A validação final e o laudo são feitos pelo Laboratório, pelo Técnico ou pela Gestão.')
  // confere no banco: outra pessoa pode ter mandado peça ao técnico (ou recebido mais) com esta tela aberta
  const pendentes = (await db.list('pecas', { pedido_id: pedidoId })).filter((p) => p.status === 'Recebida')
  if (pendentes.length) throw new Error(`Ainda há ${pendentes.length} peça(s) sem conclusão (${pendentes.slice(0, 5).map((p) => p.serial).join(', ')}${pendentes.length > 5 ? '…' : ''}). Atualize a tela.`)
  // grava a data de conclusão antes de gerar, para o laudo sair com a data certa
  await db.update('pedidos', pedidoId, { concluido_em: agora(), validado_por: assinaturaDe(user) })
  await completarComunicacao((await db.list('pecas', { pedido_id: pedidoId })).filter((p) => p.status === 'Boa' || p.status === 'Ruim'))
  const { pedido, pecas, ruins, blob, formato } = await montarLaudo(pedidoId, user.nome, false)
  const laudo_path = await db.upload(`laudos/${pedido.numero}.pdf`, blob, 'application/pdf')
  const interno = pedido.origem === VIA_TRIAGEM // triagem em lotes: sem tratativa do Suporte, vai direto para a destinação
  const atualizado = await db.update('pedidos', pedidoId, { status: interno ? 'Aguardando destinação' : 'Análise concluída', concluido_em: pedido.concluido_em, analista_nome: user.nome, laudo_path, laudo_formato: formato,
    ...(interno ? { tratativa_em: agora(), tratativa_por_nome: user.nome, tratativa_obs: 'Triagem em lotes: sem tratativa do Suporte.' } : {}) })
  await auditar(user, `Concluiu a análise de ${pedido.numero}`, 'pedido', pedidoId, { boas: pecas.filter((p) => p.status === 'Boa').length, ruins: ruins.length })
  if (interno) return { pedido: atualizado, blob }
  avisarSuporte(`Análise concluída: ${pedido.numero}`,
    `A análise do pedido ${pedido.numero} (${pedido.cliente}) foi concluída por ${user.nome}.\n` +
    `Peças boas: ${pecas.filter((p) => p.status === 'Boa').length} · Peças ruins: ${ruins.length}.\nO laudo está no Painel do Suporte. Registre a tratativa com o cliente para o Laboratório dar o destino das peças.`)
  return { pedido: atualizado, blob }
}

// Monta o e-mail "Resultado de Análise" de um pedido para o Laboratório copiar e colar no Outlook
// (Responder a todos no e-mail da Logística), com a planilha e o laudo para anexar.
export async function montarEmailResultado(pedidoId, { laudo } = {}) {
  const [pedido] = await db.list('pedidos', { id: pedidoId })
  const pecas = await db.list('pecas', { pedido_id: pedidoId })
  const lote = pedido.lote_sc_id ? (await db.list('lotes_sc', { id: pedido.lote_sc_id }))[0] : null
  const cfg = await lerConfig()
  const { html, texto, boas, ruins } = montarHtmlResultado({ pedido, lote, pecas, analista: cfg.analista_laudo })
  const planilha = gerarXlsx(linhasPlanilha({ pedido, pecas }), { larguras: [20, 28, 16, 12, 46] })
  let pdf = laudo || null
  if (!pdf && pedido.laudo_path) { try { const u = await db.url(pedido.laudo_path); if (u) pdf = await (await fetch(u)).blob() } catch { /* sem laudo anexo */ } }
  const nomeArq = String(pedido.cliente || pedido.numero).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '')
  const anexos = [{ nome: `${nomeArq || pedido.numero}.xlsx`, tipo: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', blob: planilha }]
  if (pdf) anexos.push({ nome: `Laudo ${pedido.numero}.pdf`, tipo: 'application/pdf', blob: pdf })
  return {
    pedido, assunto: assuntoResultado(pedido, lote),
    html: html.replace('{{LAUDO}}', pdf ? ' e o laudo técnico em PDF' : ''), texto, anexos, boas, ruins,
  }
}


// Gera de novo o laudo de um pedido concluído (ex.: concluído sem laudo ou após correção).
export async function gerarLaudo(user, pedidoId) {
  const [p0] = await db.list('pedidos', { id: pedidoId })
  const { pedido, blob, formato } = await montarLaudo(pedidoId, p0.analista_nome || user.nome, false)
  const laudo_path = await db.upload(`laudos/${pedido.numero}.pdf`, blob, 'application/pdf')
  await db.update('pedidos', pedidoId, { laudo_path, laudo_formato: formato })
  await auditar(user, `Gerou o laudo de ${pedido.numero}`, 'pedido', pedidoId)
  return blob
}

// Devolve o laudo novo se o guardado estiver em formato antigo (e já guarda o novo); senão null.
export async function laudoAtualizado(user, pedidoId) {
  const [pedido] = await db.list('pedidos', { id: pedidoId })
  if (pedido?.laudo_path && pedido.laudo_formato === FORMATO_LAUDO) return null
  return gerarLaudo(user, pedidoId)
}

export async function reabrirAnalise(user, pedidoId) {
  const [pedido] = await db.list('pedidos', { id: pedidoId })
  if (pedido.status !== 'Análise concluída') throw new Error('Só dá para reabrir a análise antes da tratativa do Suporte.')
  await db.update('pedidos', pedidoId, { status: 'Em análise', concluido_em: null })
  await recalcularPedido(pedidoId)
  await auditar(user, `Reabriu a análise de ${pedido.numero}`, 'pedido', pedidoId)
}

export const urlArquivo = (path) => db.url(path)

// ---------------- Suntech ----------------
export async function criarLote(user, pecaIds) {
  const lotes = await db.list('lotes_suntech')
  const ano = new Date().getFullYear()
  const seq = lotes.filter((l) => l.numero.includes(`-${ano}-`)).length + 1
  const [lote] = await db.insert('lotes_suntech', { numero: `LOTE-${ano}-${String(seq).padStart(3, '0')}`, status: 'Montando', criado_por_nome: user.nome })
  await db.updateMany('pecas', pecaIds, { lote_id: lote.id })
  await auditar(user, `Criou o lote ${lote.numero} com ${pecaIds.length} peça(s)`, 'lote', lote.id)
  return lote
}
export async function enviarLote(user, lote) {
  await db.update('lotes_suntech', lote.id, { status: 'Enviado', enviado_em: agora() })
  await auditar(user, `Enviou o lote ${lote.numero} à Suntech`, 'lote', lote.id)
}
export async function retornoPecaSuntech(user, peca, resultado) {
  await db.update('pecas', peca.id, { suntech_resultado: resultado })
  await auditar(user, `Retorno Suntech de ${peca.serial}: ${resultado}`, 'peca', peca.id)
}
export async function fecharLote(user, lote) {
  await db.update('lotes_suntech', lote.id, { status: 'Retornado', retornado_em: agora() })
  await auditar(user, `Registrou o retorno do lote ${lote.numero}`, 'lote', lote.id)
}

// ---------------- Cadastros ----------------
export async function salvarGarantiaCliente(user, cliente, dias) {
  await db.update('clientes', cliente.id, { garantia_dias: dias ? Number(dias) : null })
  await auditar(user, `Garantia de ${cliente.nome}: ${dias || 'padrão'} dias`, 'cliente', cliente.id)
}

export async function importarSaidas(user, linhas) {
  await db.upsert('saidas', linhas, 'serial')
  await auditar(user, `Importou ${linhas.length} data(s) de saída`, 'saidas')
}

// ---------------- Pendências de devolução das assistências ----------------
// Sem a tabela no banco (sistema antigo), as funções simplesmente não encontram nada.
export async function pendenciaDoSerial(serial) {
  try {
    const s = String(serial || '').trim().toUpperCase()
    if (!s) return null
    const [p] = await db.list('pendencias_assist', { serial: s })
    return p || null
  } catch { return null }
}

export async function listarPendencias() {
  try { return await db.list('pendencias_assist') } catch (e) { return { erro: e.message } }
}

export async function importarPendencias(user, linhas, substituir) {
  if (substituir) {
    const novos = new Set(linhas.map((l) => l.serial))
    const antigas = await db.list('pendencias_assist')
    for (const a of antigas) if (!a.devolvido_em && !a.retorno && !novos.has(a.serial)) await db.remove('pendencias_assist', a.id)
  }
  // Não apaga a baixa de quem já voltou: só atualiza os dados do pedido.
  await db.upsert('pendencias_assist', linhas.map((l) => ({ ...l, importado_em: agora() })), 'serial')
  const voltaram = linhas.filter((l) => l.retorno).length
  await auditar(user, `Importou ${linhas.length - voltaram} pendência(s) de assistência${voltaram ? ` e ${voltaram} que já voltaram` : ''}${substituir ? ' (lista substituída)' : ''}`, 'pendencias_assist')
}

// Envia arquivos (fotos/prints reduzidos) para o armazenamento e devolve a lista de anexos.
async function enviarArquivos(user, pasta, arquivos) {
  const out = []
  for (const f of arquivos) {
    const ehImagem = f.type?.startsWith('image/')
    const blob = ehImagem ? await reduzirImagem(f) : f
    if (db.modo === 'demo' && !db.zerado && blob.size > 1.5 * 1024 * 1024) throw new Error(`"${f.name}" é grande demais para o modo demonstração (máx. 1,5 MB).`)
    if (blob.size > 50 * 1024 * 1024) throw new Error(`"${f.name}" passa de 50 MB.`)
    const nome = f.name.replace(/[^\w.\-]+/g, '_')
    const tipo = ehImagem ? 'image/jpeg' : f.type || 'application/octet-stream'
    const path = await db.upload(`${pasta}/${Date.now()}-${nome}`, blob, tipo)
    out.push({ path, nome: f.name, tipo: ehImagem ? 'image/jpeg' : f.type || '', tamanho: blob.size, em: agora(), por: user.nome })
  }
  return out
}

// O Suporte encerra a pendência sem o equipamento voltar (cancelamento ou pago pelo cliente),
// com a informação do alinhamento e o print/comprovante. Vale para vários IDs de uma vez.
export async function encerrarPendenciasSemRetorno(user, pendencias, { motivo, obs, arquivos = [] }) {
  if (!pendencias.length) throw new Error('Escolha ao menos um ID.')
  if (!motivo) throw new Error('Escolha o motivo.')
  if (!obs?.trim()) throw new Error('Descreva o alinhamento feito com o cliente.')
  const anexos = await enviarArquivos(user, `pendencias/${Date.now()}`, arquivos)
  const t = agora()
  for (const p of pendencias) {
    await db.update('pendencias_assist', p.id, { retorno: motivo, retorno_obs: obs.trim(), retorno_anexos: anexos, retorno_em: t, retorno_por_nome: user.nome })
    await auditar(user, `Encerrou a pendência ${p.serial} sem retorno: ${motivo}`, 'pendencia', p.id, { obs: obs.trim(), anexos: anexos.map((a) => a.nome) })
  }
}

// O Suporte registra que cobrou o cliente (a pendência continua aberta, agora "Em cobrança").
// Cada contato fica no histórico da pendência. Vale para vários IDs de uma vez.
export async function registrarCobranca(user, pendencias, { canal, situacao, obs, arquivos = [] }) {
  if (!pendencias.length) throw new Error('Escolha ao menos um ID.')
  if (!situacao) throw new Error('Escolha a situação.')
  const anexos = await enviarArquivos(user, `pendencias/cobranca-${Date.now()}`, arquivos)
  const t = agora()
  const contato = { em: t, por_nome: user.nome, canal: canal || null, situacao, obs: obs?.trim() || null, anexos }
  for (const p of pendencias) {
    await db.update('pendencias_assist', p.id, { cobrancas: [...(p.cobrancas || []), contato], cobranca_status: situacao, cobranca_em: t })
  }
  await auditar(user, `Registrou cobrança ao cliente de ${pendencias.length} pendência(s): ${situacao}`, 'pendencia', pendencias[0].id,
    { seriais: pendencias.map((p) => p.serial), canal, obs: obs?.trim() || null })
}

export async function desfazerBaixaPendencia(user, pend) {
  await db.update('pendencias_assist', pend.id, { devolvido_em: null, devolvido_por_nome: null, devolvido_ref: null, retorno: null,
    ...(pend.retorno_em || pend.retorno_obs ? { retorno_obs: null, retorno_anexos: [], retorno_em: null, retorno_por_nome: null } : {}) })
  await auditar(user, `Desfez a baixa da pendência ${pend.serial} (${pend.pedido_as || ''})`, 'pendencia', pend.id)
}

export const listar = (t, m) => db.list(t, m)

// ---------------- Atendimentos (tickets do Suporte) ----------------
// O ticket é a porta de entrada: o cliente chama, o Suporte registra, e o atendimento termina
// resolvido na conversa ou vira um pedido DEV/AST que continua ligado ao ticket.
async function registrarInteracao(user, atendimentoId, tipo, texto) {
  const [i] = await db.insert('atendimento_interacoes', { atendimento_id: atendimentoId, tipo, texto, por_nome: user.nome, em: agora() })
  return i
}

export async function interacoesDoAtendimento(atendimentoId) {
  const lista = await db.list('atendimento_interacoes', { atendimento_id: atendimentoId })
  return lista.sort((a, b) => String(a.em).localeCompare(String(b.em)))
}

export async function criarAtendimento(user, { cliente, contato_nome, contato_telefone, contato_email, canal, categoria, prioridade, assunto, descricao, seriais, emAtendimento }) {
  const nomeCliente = (cliente || '').trim()
  if (!nomeCliente) throw new Error('Informe o cliente.')
  if (!(assunto || '').trim()) throw new Error('Informe o assunto (resumo do que o cliente precisa).')
  if (!(await db.list('clientes', { nome: nomeCliente })).length) await db.insert('clientes', { nome: nomeCliente })
  const num = await db.proximoNumero('ATD')
  const t = agora()
  const limpa = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null)
  const [atd] = await db.insert('atendimentos', {
    numero: num.numero, ano: num.ano, seq: num.seq, cliente: nomeCliente,
    contato_nome: limpa(contato_nome), contato_telefone: limpa(contato_telefone), contato_email: limpa(contato_email),
    canal: canal || 'Telefone', categoria: categoria || 'Outros', prioridade: prioridade || 'Normal',
    assunto: assunto.trim(), descricao: limpa(descricao), seriais: seriais || [],
    status: emAtendimento ? 'Em atendimento' : 'Aberto', primeira_resposta_em: emAtendimento ? t : null,
    criado_em: t, criado_por_nome: user.nome, atualizado_em: t,
  })
  await registrarInteracao(user, atd.id, 'abertura', `Atendimento aberto (${atd.canal})${emAtendimento ? ' com o cliente na linha' : ''}.`)
  await auditar(user, `Abriu o atendimento ${atd.numero}`, 'atendimento', atd.id, { cliente: nomeCliente, categoria: atd.categoria })
  return atd
}

// Mudança de status, nota interna ou registro de contato com o cliente.
export async function movimentarAtendimento(user, atd, { status, texto, tipo = 'nota', solucao }) {
  const [atual] = await db.list('atendimentos', { id: atd.id })
  if (!atual) throw new Error('Atendimento não encontrado.')
  const t = agora()
  const patch = { atualizado_em: t }
  if (!atual.primeira_resposta_em && (tipo === 'contato' || (status && status !== 'Aberto'))) patch.primeira_resposta_em = t
  if (status && status !== atual.status) {
    patch.status = status
    if (status === 'Resolvido' || status === 'Cancelado') {
      patch.encerrado_em = t; patch.encerrado_por_nome = user.nome
      if (solucao?.trim()) patch.solucao = solucao.trim()
    } else if (atdEncerrado(atual)) { patch.encerrado_em = null; patch.encerrado_por_nome = null }
  }
  const atualizado = await db.update('atendimentos', atd.id, patch)
  const partes = []
  if (patch.status) partes.push(`Status: ${atual.status} → ${patch.status}.`)
  if (solucao?.trim()) partes.push(`Solução: ${solucao.trim()}`)
  if (texto?.trim()) partes.push(texto.trim())
  if (partes.length) await registrarInteracao(user, atd.id, patch.status && !texto?.trim() ? 'status' : tipo, partes.join(' '))
  if (patch.status) await auditar(user, `Atendimento ${atual.numero}: ${atual.status} → ${patch.status}`, 'atendimento', atd.id)
  return atualizado
}

export async function editarAtendimento(user, atd, campos) {
  const permitidos = ['contato_nome', 'contato_telefone', 'contato_email', 'canal', 'categoria', 'prioridade', 'assunto', 'descricao']
  const [atual] = await db.list('atendimentos', { id: atd.id })
  const patch = {}
  for (const k of permitidos) {
    if (!(k in campos)) continue
    const v = typeof campos[k] === 'string' ? campos[k].trim() || null : campos[k]
    if ((atual[k] ?? null) !== v) patch[k] = v
  }
  if (!Object.keys(patch).length) return atual
  const atualizado = await db.update('atendimentos', atd.id, { ...patch, atualizado_em: agora() })
  const rot = { contato_nome: 'contato', contato_telefone: 'telefone', contato_email: 'e-mail', canal: 'canal', categoria: 'categoria', prioridade: 'prioridade', assunto: 'assunto', descricao: 'relato' }
  // Mostra de onde para onde mudou (ex.: categoria Dúvida/uso → Troca/Devolução).
  await registrarInteracao(user, atd.id, 'edicao', 'Alterou ' + Object.keys(patch).map((k) =>
    k === 'descricao' ? 'o relato' : `${rot[k]}: ${atual[k] || '(vazio)'} → ${patch[k] || '(vazio)'}`).join('; ') + '.')
  return atualizado
}

// Chamado pelo criarPedido quando o pedido nasce de um atendimento.
async function ligarPedidoAoAtendimento(user, atendimentoId, pedido) {
  try {
    const [atd] = await db.list('atendimentos', { id: atendimentoId })
    if (!atd) return
    const t = agora()
    // Começou como dúvida (ou outra categoria) e acabou em devolução: a categoria acompanha, e o histórico guarda como começou.
    const CAT_DEV = 'Troca/Devolução'
    const viraDevolucao = pedido.tipo === 'DEV' && atd.categoria !== CAT_DEV && (await lerConfig()).atd_categorias.includes(CAT_DEV)
    await db.update('atendimentos', atd.id, { status: 'Virou pedido', atualizado_em: t, ...(atd.primeira_resposta_em ? {} : { primeira_resposta_em: t }),
      ...(viraDevolucao ? { categoria: CAT_DEV } : {}) })
    if (!pedido.chamado) await db.update('pedidos', pedido.id, { chamado: atd.numero })
    await registrarInteracao(user, atd.id, 'pedido', `Gerou o pedido ${pedido.numero} (${pedido.tipo === 'DEV' ? 'devolução' : 'assistência'}). O andamento no laboratório aparece neste atendimento.` +
      (viraDevolucao ? ` Categoria: ${atd.categoria} → ${CAT_DEV} (o atendimento começou como ${atd.categoria}).` : ''))
  } catch (e) { console.warn('Falha ao ligar o pedido ao atendimento', e) }
}

// ---------------- Relatório para o cliente ----------------
// Problemas observados, tempo em campo de cada equipamento (saída para o cliente → chegada ao laboratório)
// e os equipamentos aptos para reutilização. PDF para enviar + planilha com as mesmas linhas.
export async function relatorioCliente(pedidoId) {
  const [pedido] = await db.list('pedidos', { id: pedidoId })
  const todas = await db.list('pecas', { pedido_id: pedidoId })
  const pecas = todas.filter((p) => p.status === 'Boa' || p.status === 'Ruim')
  const saidas = pecas.length ? await db.list('saidas', { serial: pecas.map((p) => p.serial) }) : []
  const cfg = await lerConfig()
  const { gerarRelatorioCliente } = await import('./relatorioCliente.js')
  return gerarRelatorioCliente({ pedido, pecas, naoRecebidas: todas.filter((p) => p.status === 'Esperada'),
    saidas: Object.fromEntries(saidas.map((s) => [s.serial, s.data_saida])), assinatura: { nome: cfg.assinatura_nome, cargo: cfg.assinatura_cargo } })
}

// Fotos de uma peça já analisada (ex.: sem anomalia). O laudo guardado é refeito com as fotos novas.
export async function salvarFotosPeca(user, peca, fotosManter = [], fotosNovas = []) {
  const fotos = [...fotosManter]
  let i = 0
  for (const f of fotosNovas) {
    const blob = await reduzirImagem(f)
    fotos.push(await db.upload(`fotos/${peca.pedido_id}/${peca.serial}-${Date.now()}-${i++}.jpg`, blob, 'image/jpeg'))
  }
  await db.update('pecas', peca.id, { fotos, foto_path: fotos[0] || null })
  await auditar(user, `Atualizou as fotos de ${peca.serial}`, 'peca', peca.id, { fotos: fotos.length })
  const [pedido] = peca.pedido_id ? await db.list('pedidos', { id: peca.pedido_id }) : []
  if (pedido?.laudo_path) await gerarLaudo(user, pedido.id)
  return fotos
}

// ---------------- Laudo individual (um PDF por equipamento) ----------------
// Mesmo laudo do pedido, mas só com a ficha de um equipamento. Gerado na hora, com os dados atuais.
async function laudoDe(pedido, peca, cfg) {
  const lista = fotosDe(peca)
  const fotos = lista.length ? { [peca.id]: await Promise.all(lista.map((f) => db.url(f).catch(() => null))) } : {}
  return gerarLaudoPdf({ pedido, pecas: [peca], fotos, analista: cfg.assinatura_nome || cfg.analista_laudo || pedido.analista_nome, cargo: cfg.assinatura_cargo })
}
export async function laudoIndividual(pecaId) {
  const [peca] = await db.list('pecas', { id: pecaId })
  const [pedido] = await db.list('pedidos', { id: peca.pedido_id })
  return { blob: await laudoDe(pedido, peca, await lerConfig()), nome: `Laudo ${pedido.numero} - ID ${peca.serial}.pdf` }
}
export async function laudosIndividuaisZip(pedidoId, aoAvancar) {
  const [pedido] = await db.list('pedidos', { id: pedidoId })
  const pecas = (await db.list('pecas', { pedido_id: pedidoId })).filter((p) => p.status === 'Boa' || p.status === 'Ruim').sort((a, b) => a.serial.localeCompare(b.serial))
  const cfg = await lerConfig()
  const arquivos = []
  for (const p of pecas) {
    arquivos.push({ nome: `Laudo ${pedido.numero} - ID ${p.serial}.pdf`, blob: await laudoDe(pedido, p, cfg) })
    aoAvancar?.(arquivos.length, pecas.length)
  }
  return { blob: await gerarZip(arquivos), nome: `Laudos individuais ${pedido.numero}.zip`, total: arquivos.length }
}

// Laudos individuais juntos num PDF para impressão (todos ou só os com anomalia).
// Avisa as peças com anomalia que estão sem foto.
export async function laudosIndividuaisPdf(pedidoId, { soAnomalia = false } = {}) {
  const [pedido] = await db.list('pedidos', { id: pedidoId })
  const pecas = (await db.list('pecas', { pedido_id: pedidoId }))
    .filter((p) => (soAnomalia ? p.status === 'Ruim' : p.status === 'Boa' || p.status === 'Ruim'))
    .sort((a, b) => (a.status === b.status ? a.serial.localeCompare(b.serial) : a.status === 'Ruim' ? -1 : 1))
  if (!pecas.length) throw new Error(soAnomalia ? 'Nenhuma peça com anomalia neste pedido.' : 'Nenhuma peça analisada neste pedido.')
  const fotos = {}
  for (const p of pecas) { const l = fotosDe(p); if (l.length) fotos[p.id] = await Promise.all(l.map((f) => db.url(f).catch(() => null))) }
  const cfg = await lerConfig()
  const blob = await gerarLaudosIndividuaisPdf({ pedido, pecas, fotos, analista: cfg.assinatura_nome || cfg.analista_laudo || pedido.analista_nome, cargo: cfg.assinatura_cargo })
  blob.semFoto = pecas.filter((p) => p.status === 'Ruim' && !fotosDe(p).length).map((p) => p.serial)
  return { blob, nome: `${pedido.numero} - individuais${soAnomalia ? ' com anomalia' : ''}`, total: pecas.length }
}

// Separação física concluída: todas as peças do pedido foram bipadas na tela "Separação para envio".
export async function registrarSeparacao(user, pedidoId, resumo) {
  const [pedido] = await db.list('pedidos', { id: pedidoId })
  await auditar(user, `Fechou a separação do pedido ${pedido?.numero || ''}: ${resumo.logistica} para a Logística, ${resumo.manutencao} para a Manutenção${resumo.outros ? `, ${resumo.outros} outro(s) destino(s)` : ''}`, 'pedido', pedidoId, resumo)
}

// ================= Triagem em lotes de 30 =================
// Caixas com muitas peças (ex.: iscas): qualquer pessoa da operação bipa; a cada 30 peças o lote
// fecha sozinho, ganha número (TRI-AAAA-NNNN) e etiqueta, e vai para o Suporte iniciar a tratativa
// (gerar o pedido). Daí segue o fluxo normal: análise no laboratório e destinação.
export const TAM_LOTE_TRIAGEM = 30
export const VIA_TRIAGEM = 'Triagem em lotes'

export async function abrirLoteTriagem(user, { cliente, observacao } = {}) {
  const num = await db.proximoNumero('TRI')
  const [lote] = await db.insert('lotes_sc', {
    numero: num.numero, ano: num.ano, seq: num.seq, cliente: cliente?.trim() || null, observacao: observacao?.trim() || null,
    recebimento_via: VIA_TRIAGEM, data_chegada: new Date().toLocaleDateString('sv-SE'), status: 'Recebendo', criado_por_nome: user.nome, criado_em: agora(),
  })
  await auditar(user, `Abriu o lote de triagem ${lote.numero}`, 'lote_sc', lote.id)
  return lote
}

// Bipa (ou cola) IDs separando POR MODELO: cada modelo tem o seu lote (caixa) aberto. A peça vai
// para a caixa do modelo dela; ao completar 30, aquela caixa fecha e o próximo daquele modelo abre outra.
// destinos: para cada ID incluído, em qual lote/modelo entrou e quantas a caixa ficou.
export async function biparTriagem(user, { observacao, fixarLoteId, modeloFixo } = {}, seriaisBrutos) {
  const seriais = [...new Set(seriaisBrutos)]
  const res = { incluidas: [], jaNoLote: [], dePedidos: [], fechados: [], destinos: [], ondeJa: {} }
  if (fixarLoteId) return biparNaCaixaFixa(user, { observacao, fixarLoteId, modeloFixo }, seriais, res)
  const abertos = await db.list('lotes_sc', { recebimento_via: VIA_TRIAGEM, status: 'Recebendo' })
  const pecasAbertas = abertos.length ? await db.list('pecas', { lote_sc_id: abertos.map((l) => l.id) }) : []
  const caixas = abertos.map((l) => {
    const ps = pecasAbertas.filter((p) => p.lote_sc_id === l.id)
    return { lote: l, modelo: ps[0]?.modelo || null, qtd: ps.length }
  }).sort((a, b) => String(a.lote.criado_em).localeCompare(String(b.lote.criado_em)))
  const porModelo = new Map()
  for (const s of seriais) { const m = modeloPorId(s); if (!porModelo.has(m)) porModelo.set(m, []); porModelo.get(m).push(s) }
  for (const [modelo, lista] of porModelo) {
    const fila = [...lista]
    while (fila.length) {
      let cx = caixas.find((c) => c.modelo === modelo) || caixas.find((c) => !c.modelo && !c.qtd)
      if (!cx) { cx = { lote: await abrirLoteTriagem(user, { observacao }), modelo, qtd: 0 }; caixas.push(cx) }
      cx.modelo = modelo
      const cabe = TAM_LOTE_TRIAGEM - cx.qtd
      if (cabe <= 0) { res.fechados.push({ ...(await concluirLoteSc(user, cx.lote.id)), modelo }); caixas.splice(caixas.indexOf(cx), 1); continue }
      const r = await incluirListaNoLoteSc(user, cx.lote.id, fila.splice(0, cabe))
      for (const s of r.incluidas) { cx.qtd++; res.destinos.push({ serial: s, modelo, lote: cx.lote.numero, loteId: cx.lote.id, qtd: cx.qtd }) }
      res.incluidas.push(...r.incluidas); res.jaNoLote.push(...r.jaNoLote); res.dePedidos.push(...r.dePedidos); Object.assign(res.ondeJa, r.ondeJa)
      if (cx.qtd >= TAM_LOTE_TRIAGEM) { res.fechados.push({ ...(await concluirLoteSc(user, cx.lote.id)), modelo }); caixas.splice(caixas.indexOf(cx), 1) }
    }
  }
  return res
}

// Operação inicia a tratativa do lote fechado: vira pedido (origem "Triagem em lotes") e vai
// para a Análise e baixa. Sem Suporte: na validação final o pedido segue direto para a destinação.
const SEQ_TRIAGEM = 900000
export async function iniciarTratativaLote(user, loteId) {
  const [lote] = await db.list('lotes_sc', { id: loteId })
  if (lote?.status !== 'Lote fechado') throw new Error('Este lote não está fechado aguardando a tratativa.')
  const pecas = await db.list('pecas', { lote_sc_id: loteId })
  const pedido = await criarPedido(user, {
    tipo: 'DEV', cliente: 'Triagem interna', retornavel: false, origemLote: lote, origem: VIA_TRIAGEM, itens: [],
    // Mantém o número da caixa (já etiquetada) até o fim. seq alto para não ocupar a numeração dos DEV.
    numeroFixo: { numero: lote.numero, ano: lote.ano, seq: SEQ_TRIAGEM + Number(lote.seq) },
    observacao: `Triagem em lotes: lote ${lote.numero}${lote.observacao ? ` (${lote.observacao})` : ''}.`,
  })
  if (pecas.length) await db.updateMany('pecas', pecas.map((p) => p.id), { pedido_id: pedido.id })
  const atualizado = await recalcularPedido(pedido.id)
  await db.update('lotes_sc', loteId, { status: 'Convertido em pedido', pedido_id: pedido.id, pedido_numero: pedido.numero, resolvido_em: agora(), resolvido_por_nome: user.nome })
  await auditar(user, `Iniciou a tratativa do lote ${lote.numero}: pedido ${pedido.numero} (${pecas.length} peça(s))`, 'lote_sc', loteId)
  return atualizado
}

// Caixa FIXADA: tudo o que for bipado vai para essa caixa, qualquer que seja o modelo lido no ID
// (mesma peça com SKU/ID de outra série). A peça fica com o modelo da caixa. Ao completar 30, a caixa fecha
// e abre outra do mesmo modelo (e mesmo chip), que continua fixada (res.lote = caixa fixada agora).
async function biparNaCaixaFixa(user, { observacao, fixarLoteId, modeloFixo }, seriais, res) {
  let [lote] = await db.list('lotes_sc', { id: fixarLoteId })
  if (!lote || lote.status === 'Cancelado' || lote.status === 'Convertido em pedido') throw new Error('A caixa fixada não existe mais (excluída ou já virou pedido). Desafixe e bipe de novo.')
  const ps = await db.list('pecas', { lote_sc_id: lote.id })
  const modelo = ps[0]?.modelo || modeloFixo || null
  let qtd = lote.status === 'Recebendo' ? ps.length : TAM_LOTE_TRIAGEM // fechada (encheu): abre a próxima
  const proxima = async () => {
    if (lote.status === 'Recebendo') res.fechados.push({ ...(await concluirLoteSc(user, lote.id)), modelo })
    const novo = await abrirLoteTriagem(user, { observacao })
    lote = lote.chip ? await db.update('lotes_sc', novo.id, { chip: lote.chip }) : novo
    qtd = 0
  }
  const fila = [...seriais]
  while (fila.length) {
    if (qtd >= TAM_LOTE_TRIAGEM) await proxima()
    const r = await incluirListaNoLoteSc(user, lote.id, fila.splice(0, TAM_LOTE_TRIAGEM - qtd), { modelo })
    for (const s of r.incluidas) { qtd++; res.destinos.push({ serial: s, modelo: modelo || modeloPorId(s), lote: lote.numero, loteId: lote.id, qtd }) }
    res.incluidas.push(...r.incluidas); res.jaNoLote.push(...r.jaNoLote); res.dePedidos.push(...r.dePedidos); Object.assign(res.ondeJa, r.ondeJa)
  }
  if (qtd >= TAM_LOTE_TRIAGEM && lote.status === 'Recebendo') { res.fechados.push({ ...(await concluirLoteSc(user, lote.id)), modelo }); lote = { ...lote, status: 'Lote fechado' } }
  res.lote = lote
  res.modelo = modelo
  return res
}

// Exclui uma caixa (lote) da triagem montada errado: apaga as peças bipadas nela (podem ser bipadas de novo)
// e o lote some da tela (fica como Cancelado só no histórico/auditoria). Não vale depois da tratativa iniciada.
export async function excluirCaixaTriagem(user, lote) {
  const [l] = await db.list('lotes_sc', { id: lote.id })
  if (!l || l.recebimento_via !== VIA_TRIAGEM) throw new Error('Lote de triagem não encontrado.')
  if (!['Recebendo', 'Lote fechado'].includes(l.status)) throw new Error(`O lote ${l.numero} já virou pedido (${l.pedido_numero || 'tratativa iniciada'}); não dá mais para excluir.`)
  const pecas = (await db.list('pecas', { lote_sc_id: l.id })).filter((p) => !p.pedido_id)
  for (const p of pecas) await db.remove('pecas', p.id)
  await db.update('lotes_sc', l.id, { status: 'Cancelado', destino: 'Caixa excluída na triagem', resolvido_em: agora(), resolvido_por_nome: user.nome })
  await auditar(user, `Excluiu a caixa do lote de triagem ${l.numero} (${pecas.length} peça(s) apagadas)`, 'lote_sc', l.id)
  return pecas.length
}

// Tipo de chip da caixa de triagem (sai na etiqueta). Se o lote já fechou, reimprime a etiqueta com o chip certo.
export const CHIPS_TRIAGEM = ['Chip grande', 'Nano chip']
export async function definirChipTriagem(user, lote, chip) {
  const fechado = lote.status === 'Lote fechado'
  const r = await db.update('lotes_sc', lote.id, { chip: chip || null, ...(fechado ? { etiqueta_pedida_em: agora() } : {}) })
  await auditar(user, `Definiu ${chip || 'sem chip'} no lote de triagem ${lote.numero}${fechado ? ' (etiqueta reimpressa)' : ''}`, 'lote_sc', lote.id)
  return r
}

// Pede (de novo) as etiquetas do lote na Zebra: o servidor de etiquetas vê a marcação e põe na fila.
export async function reimprimirEtiquetaTriagem(user, lote) {
  const r = await db.update('lotes_sc', lote.id, { etiqueta_pedida_em: agora() })
  await auditar(user, `Pediu a reimpressão das etiquetas do lote de triagem ${lote.numero}`, 'lote_sc', lote.id)
  return r
}

// ======================= Destinação da triagem interna em caixas =======================
// Depois da verificação (pedido TRI em "Aguardando destinação"), cada peça bipada vai para uma caixa
// de 30, por tipo + modelo + chip: boa → EST (estoque/reutilização); com anomalia → REP (reparo no
// laboratório). No reparo: salvou → EST; não salvou → DESC (descarte). Caixa cheia fecha e pede a
// etiqueta na Zebra (o servidor de etiquetas vê caixas.etiqueta_pedida_em).
export const TAM_CAIXA = 30
export const TIPOS_CAIXA = {
  EST: { nome: 'Estoque', detalhe: 'reutilização', destino: 'Estoque (reutilização)', deposito: 'ALMOX-MATRIZ', cor: 'ok' },
  REP: { nome: 'Reparo', detalhe: 'laboratório tenta salvar', destino: 'Reparo no laboratório', deposito: 'AN-MATRIZ', cor: 'warn' },
  DESC: { nome: 'Descarte', detalhe: 'não deu para salvar', destino: 'Descarte', deposito: null, cor: 'perigo' },
}

async function caixaAberta(user, tipo, modelo, chip, cache) {
  const k = `${tipo}|${modelo || ''}|${chip || ''}`
  if (cache[k]) return cache[k]
  const abertas = await db.list('caixas', { tipo, status: 'Aberta' })
  let cx = abertas.find((c) => (c.modelo || '') === (modelo || '') && (c.chip || '') === (chip || ''))
  if (!cx) {
    const num = await db.proximoNumero(tipo)
    ;[cx] = await db.insert('caixas', { numero: num.numero, tipo, ano: num.ano, seq: num.seq, modelo: modelo || null, chip: chip || null,
      status: 'Aberta', qtd: 0, criado_em: agora(), criado_por_nome: user.nome })
    await auditar(user, `Abriu a caixa ${cx.numero} (${TIPOS_CAIXA[tipo].nome} · ${modelo || 'modelo n/i'}${chip ? ' · ' + chip : ''})`, 'caixa', cx.id)
  }
  cache[k] = cx
  return cx
}

async function fecharCaixaInterno(user, cx) {
  const atual = await db.update('caixas', cx.id, { status: 'Fechada', fechado_em: agora(), fechado_por_nome: user.nome, etiqueta_pedida_em: agora() })
  await auditar(user, `Fechou a caixa ${cx.numero} com ${cx.qtd} peça(s)`, 'caixa', cx.id)
  return atual
}

// Põe uma peça numa caixa (abre/fecha conforme precisar). Devolve o destino para a tela.
async function porNaCaixa(user, peca, tipo, modelo, chip, cache, extra = {}) {
  const cx = await caixaAberta(user, tipo, modelo, chip, cache)
  const def = TIPOS_CAIXA[tipo]
  await db.update('pecas', peca.id, { caixa_id: cx.id, destino_final: def.destino, destinacao: def.destino, deposito: def.deposito, destino_em: agora(), destino_por_nome: user.nome, ...extra })
  cx.qtd = (cx.qtd || 0) + 1
  let fechou = null
  if (cx.qtd >= TAM_CAIXA) { await db.update('caixas', cx.id, { qtd: cx.qtd }); fechou = await fecharCaixaInterno(user, cx); delete cache[`${tipo}|${modelo || ''}|${chip || ''}`] }
  else await db.update('caixas', cx.id, { qtd: cx.qtd })
  return { serial: peca.serial, tipo, modelo, chip, caixa: cx.numero, caixaId: cx.id, qtd: cx.qtd, fechou: !!fechou }
}

// Chip da peça: o da caixa da triagem de onde ela veio.
async function chipsDasPecas(pecas) {
  const ids = [...new Set(pecas.map((p) => p.lote_sc_id).filter(Boolean))]
  const lotes = ids.length ? await db.list('lotes_sc', { id: ids }) : []
  return new Map(lotes.map((l) => [l.id, l.chip || null]))
}

// Finaliza os pedidos TRI que já têm todas as peças analisadas numa caixa.
async function finalizarTriagensCompletas(user, pedidoIds) {
  const finalizados = []
  for (const pid of new Set(pedidoIds)) {
    const [pedido] = await db.list('pedidos', { id: pid })
    if (pedido?.status !== 'Aguardando destinação') continue
    const ps = (await db.list('pecas', { pedido_id: pid })).filter((p) => p.status === 'Boa' || p.status === 'Ruim')
    if (ps.length && ps.every((p) => p.caixa_id)) {
      await db.update('pedidos', pid, { status: 'Finalizado', finalizado_em: agora(), finalizado_por_nome: user.nome })
      await auditar(user, `Destinação em caixas concluída: ${pedido.numero} finalizado`, 'pedido', pid)
      finalizados.push(pedido.numero)
    }
  }
  return finalizados
}

const caixaDaPeca = async (p) => (p.caixa_id ? (await db.list('caixas', { id: p.caixa_id }))[0] : null)

// Bipa as peças verificadas de pedidos TRI: boa → EST, com anomalia → REP.
export async function separarTriagemEmCaixas(user, seriaisBrutos) {
  const seriais = [...new Set(seriaisBrutos)]
  const res = { destinos: [], erros: [], fechadas: [], finalizados: [] }
  const encontradas = seriais.length ? await db.list('pecas', { serial: seriais }) : []
  const pedIds = [...new Set(encontradas.map((p) => p.pedido_id).filter(Boolean))]
  const pedidos = new Map((pedIds.length ? await db.list('pedidos', { id: pedIds }) : []).map((p) => [p.id, p]))
  const chips = await chipsDasPecas(encontradas)
  const cache = {}
  const tocados = []
  for (const serial of seriais) {
    const doId = encontradas.filter((p) => p.serial === serial && pedidos.get(p.pedido_id)?.origem === VIA_TRIAGEM)
    const peca = doId.find((p) => pedidos.get(p.pedido_id)?.status === 'Aguardando destinação') || doId.find((p) => p.caixa_id) || doId[0]
    if (!peca) { res.erros.push({ serial, motivo: encontradas.some((p) => p.serial === serial) ? 'não é de uma triagem interna (use a Destinação final)' : 'ID não encontrado' }); continue }
    const ped = pedidos.get(peca.pedido_id)
    if (peca.caixa_id) { const cx = await caixaDaPeca(peca); res.erros.push({ serial, motivo: `já está na caixa ${cx?.numero || '?'}`, pedido: ped.numero }); continue }
    if (peca.status !== 'Boa' && peca.status !== 'Ruim') { res.erros.push({ serial, motivo: `ainda não verificada (${ped.numero} na Análise e baixa)`, pedido: ped.numero }); continue }
    if (ped.status !== 'Aguardando destinação') { res.erros.push({ serial, motivo: `${ped.numero} ainda não teve a validação final do técnico`, pedido: ped.numero }); continue }
    // reparada pelo técnico na análise: já vai para o estoque
    const d = await porNaCaixa(user, peca, peca.status === 'Boa' || peca.reparo_resultado === 'Salvou' ? 'EST' : 'REP', peca.modelo, chips.get(peca.lote_sc_id), cache)
    res.destinos.push({ ...d, pedido: ped.numero })
    if (d.fechou) res.fechadas.push(d.caixa)
    tocados.push(peca.pedido_id)
  }
  res.finalizados = await finalizarTriagensCompletas(user, tocados)
  if (res.destinos.length) await auditar(user, `Separou ${res.destinos.length} peça(s) da triagem em caixas`, 'caixa', null,
    { est: res.destinos.filter((d) => d.tipo === 'EST').length, rep: res.destinos.filter((d) => d.tipo === 'REP').length })
  return res
}

// Reparo no laboratório: peça de uma caixa REP → salvou: EST · não salvou: DESC.
export async function registrarReparo(user, seriaisBrutos, salvou) {
  const seriais = [...new Set(seriaisBrutos)]
  const res = { destinos: [], erros: [], fechadas: [] }
  const encontradas = seriais.length ? await db.list('pecas', { serial: seriais }) : []
  const cxIds = [...new Set(encontradas.map((p) => p.caixa_id).filter(Boolean))]
  const caixas = new Map((cxIds.length ? await db.list('caixas', { id: cxIds }) : []).map((c) => [c.id, c]))
  const chips = await chipsDasPecas(encontradas)
  const cache = {}
  for (const serial of seriais) {
    const doId = encontradas.filter((p) => p.serial === serial && p.caixa_id)
    const peca = doId.find((p) => caixas.get(p.caixa_id)?.tipo === 'REP')
    if (!peca) {
      const outra = doId[0] && caixas.get(doId[0].caixa_id)
      res.erros.push({ serial, motivo: outra ? `não está numa caixa de reparo (está na ${outra.numero})` : 'não está em nenhuma caixa de reparo' }); continue
    }
    const rep = caixas.get(peca.caixa_id)
    const d = await porNaCaixa(user, peca, salvou ? 'EST' : 'DESC', peca.modelo, rep.chip ?? chips.get(peca.lote_sc_id), cache,
      { caixa_reparo_id: rep.id, reparo_resultado: salvou ? 'Salvou' : 'Não salvou', reparo_em: agora(), reparo_por_nome: user.nome })
    res.destinos.push({ ...d, deCaixa: rep.numero })
    if (d.fechou) res.fechadas.push(d.caixa)
  }
  if (res.destinos.length) await auditar(user, `Reparo: ${res.destinos.length} peça(s) ${salvou ? 'salvas → estoque' : 'sem conserto → descarte'}`, 'caixa', null, { ids: res.destinos.map((d) => d.serial) })
  return res
}

// Fecha a caixa com menos de 30 (sobra) e manda a etiqueta.
export async function fecharCaixaAgora(user, caixa) {
  if (caixa.status !== 'Aberta') throw new Error('Esta caixa já está fechada.')
  const [atual] = await db.list('caixas', { id: caixa.id })
  if (!atual?.qtd) throw new Error('A caixa está vazia.')
  return fecharCaixaInterno(user, atual)
}

export async function reimprimirEtiquetaCaixa(user, caixa) {
  await db.update('caixas', caixa.id, { etiqueta_pedida_em: agora() })
  await auditar(user, `Pediu reimpressão da etiqueta da caixa ${caixa.numero}`, 'caixa', caixa.id)
}
