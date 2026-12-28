import { avisar, baixarArquivo } from './dialogos.js'
// Regras de negócio puras (sem acesso a banco).

export const MODELOS = ['ST8410G', 'ST4410G', 'ST410G', 'ST419', 'SZ ONE', 'GL33', 'Outras tecnologias']

// Ordem importa: prefixos mais longos primeiro.
const PREFIXOS = [
  ['20100', 'ST4410G'],
  ['244', 'ST8410G'],
  ['109', 'ST410G'],
  ['35643007', 'ST410G'], // ST410G que vem com o número completo (15 dígitos) de outra série: o ID fica o número inteiro
  ['356428', 'ST419'], // ST419: ID é o número completo de 15 dígitos, sempre começa com 356428 (ex.: 356428078869305)
  ['54', 'SZ ONE'],
]

export const NAO_IDENTIFICADO = 'Não identificado'

// Diagnóstico do laboratório (peça com anomalia). Listas padrão; a Gestão ajusta em Configurações.
export const DIAG_PADRAO = {
  defeitos: [
    'Não liga / sem alimentação', 'Sem comunicação GSM/GPRS', 'Sem sinal GPS', 'Bateria interna danificada ou estufada',
    'Oxidação ou umidade na placa', 'Dano físico (carcaça, conector ou placa)', 'Chicote ou cabo danificado', 'Antena danificada',
    'SIM card ausente ou danificado', 'Falha de firmware ou configuração', 'Violação (lacre rompido ou placa adulterada)',
    'Desgaste de bateria', 'Superaquecimento da placa',
  ],
  testes: ['Inspeção visual', 'Alimentação', 'Comunicação GSM/GPRS', 'Posição GPS', 'Bateria de backup', 'Entradas e saídas (bloqueio, sensores)'],
  causas: ['Defeito de fabricação ou componente', 'Desgaste natural', 'Instalação incorreta ou mau uso', 'Dano externo (impacto, água, curto)', 'Violação do equipamento', 'Indeterminada'],
  // causas que tiram a cobertura da garantia
  semGarantia: ['Instalação incorreta ou mau uso', 'Dano externo (impacto, água, curto)', 'Violação do equipamento'],
}
export const linhasDe = (t) => String(t || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean)

export function modeloPorId(serial) {
  const s = String(serial).trim()
  for (const [p, m] of PREFIXOS) if (s.startsWith(p)) return m
  return NAO_IDENTIFICADO
}

// Aceita lista colada (quebra de linha, vírgula, ponto e vírgula, tab ou espaço) ou bipada.
// Algumas etiquetas trazem o número completo do equipamento (15 dígitos, formato IMEI)
// e o ID usado no sistema fica dentro dele. Ex.: ST410G 351541099207837 → ID 109920783
// (dígitos 6 a 14, começando com o prefixo do modelo). Para incluir outro modelo, acrescente uma linha.
const REGRAS_LEITURA = [
  { modelo: 'ST410G', tamanho: 15, inicio: 5, fim: 14, prefixo: '109' },
]
export function normalizarId(texto) {
  const s = String(texto || '').trim().toUpperCase()
  if (!/^\d+$/.test(s)) return s
  for (const r of REGRAS_LEITURA) {
    if (s.length !== r.tamanho) continue
    const id = s.slice(r.inicio, r.fim)
    if (id.startsWith(r.prefixo)) return id
  }
  return s
}

export function parseIds(texto) {
  const brutos = String(texto || '')
    .split(/[\s,;]+/)
    .map((s) => normalizarId(s))
    .filter(Boolean)
  const vistos = new Set()
  const ids = []
  const duplicados = []
  for (const id of brutos) {
    if (vistos.has(id)) duplicados.push(id)
    else { vistos.add(id); ids.push(id) }
  }
  return { ids, duplicados }
}

export function totaisPorModelo(itens, campo = 'modelo') {
  const t = {}
  for (const it of itens) t[it[campo]] = (t[it[campo]] || 0) + 1
  return Object.entries(t).sort((a, b) => b[1] - a[1])
}

export const STATUS = ['Pendente de chegada', 'Recebido parcial', 'Recebido', 'Em análise', 'Análise concluída', 'Aguardando destinação', 'Finalizado']

// Depois da análise: o Suporte fecha a tratativa com o cliente ("Análise concluída"),
// o laboratório dá o destino físico de cada peça ("Aguardando destinação") e o pedido termina ("Finalizado").
export const POS_ANALISE = ['Análise concluída', 'Aguardando destinação', 'Finalizado']
export const analiseFechada = (p) => POS_ANALISE.includes(p?.status)
export const finalizado = (p) => p?.status === 'Finalizado'
// Nome de cada etapa para quem está olhando (o status gravado continua o mesmo).
export const ETAPA = {
  'Análise concluída': 'Tratativa com o Suporte',
  'Aguardando destinação': 'Destinação final',
  Finalizado: 'Finalizado',
}

// Decisão do Suporte com o cliente, peça por peça.
export const TRATATIVAS = ['Devolver o mesmo equipamento ao cliente', 'Cancelamento', 'Cliente já recebeu outra peça no lugar (esta fica com a gente)', 'Outro']
// Nomes antigos das opções (registros já gravados) → nome atual, para exibir e editar.
const TRATATIVA_ANTIGA = { 'Nova adesão (troca por peça quebrada)': 'Cliente já recebeu outra peça no lugar (esta fica com a gente)' }
export const nomeTratativa = (t) => TRATATIVA_ANTIGA[t] || t || ''
// Destino físico dado pelo laboratório depois da tratativa.
export const DESTINOS_FINAIS = [
  { nome: 'Estoque (reutilização)', deposito: 'ALMOX-MATRIZ' },
  { nome: 'Devolver ao cliente', deposito: null },
  { nome: 'Descarte', deposito: null },
  { nome: 'Suntech – manutenção', deposito: 'SUNT-MANUT' },
]
// Sugestão de destino a partir da decisão do Suporte (o laboratório pode trocar).
export function destinoSugerido(peca) {
  if (peca.tratativa === 'Devolver o mesmo equipamento ao cliente') return 'Devolver ao cliente'
  if (peca.status === 'Boa' || peca.reparo_resultado === 'Salvou') return 'Estoque (reutilização)'
  return ''
}
// Fotos da peça (várias); peças antigas tinham uma só em foto_path.
export const fotosDe = (p) => (Array.isArray(p?.fotos) && p.fotos.length ? p.fotos : p?.foto_path ? [p.foto_path] : [])

export const DEPOSITOS = [
  { cod: 'AN-MATRIZ', nome: 'Departamento de Análise' },
  { cod: 'ALMOX-MATRIZ', nome: 'Almoxarifado' },
  { cod: 'SUNT-MANUT', nome: 'Suntech – Manutenção' },
]

// Status do pedido calculado a partir das peças.
export function calcularStatus(pedido, pecas) {
  if (POS_ANALISE.includes(pedido.status)) return pedido.status
  const total = pecas.length
  const recebidas = pecas.filter((p) => p.status !== 'Esperada').length
  const analisadas = pecas.filter((p) => p.status === 'Boa' || p.status === 'Ruim').length
  if (analisadas > 0) return 'Em análise'
  if (recebidas === 0) return 'Pendente de chegada'
  if (pedido.analise_iniciada_em) return 'Em análise' // o laboratório deu o start na análise
  // Pedido com IDs identificados na chegada: só fica "Recebido" quando o laboratório conclui o recebimento.
  if (pedido.ids_na_chegada && !pedido.recebimento_fechado) return 'Recebido parcial'
  if (recebidas < total) return 'Recebido parcial'
  return 'Recebido'
}

// Onde o pedido está dentro do Laboratório (para o quadro "Com o Laboratório"):
//  'recebimento' = chegou e aguarda o Laboratório retirar; 'fila' = com o Laboratório, análise não iniciada;
//  'analise' = análise iniciada. Fora do Laboratório: null.
export function etapaLab(pedido, chegadas = []) {
  if (analiseFechada(pedido)) return null
  if (pedido.status === 'Em análise') return 'analise'
  if (!['Recebido', 'Recebido parcial'].includes(pedido.status) || !pedido.qtd_recebida) return null
  return chegadas.some((c) => c.pedido_id === pedido.id && c.status === 'Aguardando retirada') ? 'recebimento' : 'fila'
}

export function diasEntre(a, b = new Date()) {
  if (!a) return null
  return Math.floor((paraData(b) - paraData(a)) / 86400000)
}

// Dias parado = dias desde a última movimentação relevante do pedido.
export function diasParado(pedido) {
  if (pedido.status === 'Finalizado') return 0
  if (pedido.status === 'Análise concluída') return diasEntre(pedido.concluido_em)
  if (pedido.status === 'Aguardando destinação') return diasEntre(pedido.tratativa_em || pedido.concluido_em)
  const ref = pedido.analise_inicio_em || pedido.recebido_em || pedido.criado_em
  return diasEntre(ref)
}

export function verificarGarantia(dataSaida, dataRef, dias) {
  if (!dataSaida) return { status: 'Sem data de saída', dias: null }
  const d = diasEntre(dataSaida, dataRef || new Date())
  return { status: d <= dias ? 'Dentro' : 'Fora', dias: d, limite: dias }
}

// Datas sem hora (AAAA-MM-DD) são lidas ao meio-dia para não "voltar um dia" no fuso do Brasil.
const paraData = (d) => (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(d + 'T12:00:00') : new Date(d))
export const fmtData = (d) => (d ? paraData(d).toLocaleDateString('pt-BR') : '—')
export const fmtDataHora = (d) =>
  d ? new Date(d).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—'

// CSV com ";" e BOM, abre direto no Excel em português.
export function baixarCsv(nome, linhas) {
  if (!linhas.length) { avisar('Nada para exportar com esses filtros.'); return }
  const cols = Object.keys(linhas[0])
  const esc = (v) => {
    if (v === null || v === undefined) return ''
    const s = String(v)
    return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s
  }
  const csv = [cols.join(';'), ...linhas.map((l) => cols.map((c) => esc(l[c])).join(';'))].join('\r\n')
  const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' })
  baixarArquivo(nome, blob)
}

// Reduz a foto antes de enviar (economiza o armazenamento gratuito do Supabase).
export function reduzirImagem(file, max = 1200, qualidade = 0.8) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height))
      const c = document.createElement('canvas')
      c.width = Math.round(img.width * k)
      c.height = Math.round(img.height * k)
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
      c.toBlob((b) => (b ? resolve(b) : reject(new Error('Falha ao converter a foto'))), 'image/jpeg', qualidade)
      URL.revokeObjectURL(img.src)
    }
    img.onerror = () => reject(new Error('Arquivo de imagem inválido'))
    img.src = URL.createObjectURL(file)
  })
}

export const blobParaDataUrl = (blob) =>
  new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(blob) })

// ---- Dados do atendimento (abertura do pedido) ----
export const FORMAS_ENVIO = ['Coleta', 'Correios', 'Transportadora', 'Motoboy', 'Motorista', 'Cliente entrega', 'Outro']
export const STATUS_LOTE_SC = ['Recebendo', 'Lote fechado', 'Aguardando Suporte', 'Convertido em pedido', 'Encerrado', 'Cancelado']
export const CAMPOS_ATENDIMENTO = {
  contato_nome: 'Contato (quem ligou)',
  contato_telefone: 'Telefone',
  envio_forma: 'Forma de envio',
  parou_em: 'Parou de funcionar em',
}
export const atendimentoVazio = () => Object.fromEntries(Object.keys(CAMPOS_ATENDIMENTO).map((k) => [k, '']))


// Quantidade esperada para exibir: em pedidos sem IDs, mostra a estimativa até concluir o recebimento.
export const aguardandoIds = (p) => !!p.ids_na_chegada && !p.recebimento_fechado
export const textoEsperada = (p) => (aguardandoIds(p) ? (p.qtd_estimada ? `~${p.qtd_estimada}` : '?') : p.qtd_esperada)

// Leitor bipando rápido pode juntar dois IDs na mesma leitura (ex.: 20100066992010029426).
// Separa por espaço/vírgula e, se um texto só de números for 2 a 4 IDs de prefixo conhecido
// colados com o mesmo tamanho, divide. Textos longos demais que não se dividem são marcados.
export function separarLeitura(texto) {
  const partes = String(texto || '').split(/[\s,;]+/).map((s) => s.trim().toUpperCase()).filter(Boolean)
  const out = []
  for (const s of partes) {
    // número completo da etiqueta (ex.: IMEI do ST410G) → ID do sistema
    const id = normalizarId(s)
    if (id !== s) { out.push({ serial: id, lido: s }); continue }
    let dividido = null
    if (/^\d{16,}$/.test(s)) {
      for (const n of [2, 3, 4]) {
        if (s.length % n) continue
        const t = s.length / n
        const pedacos = Array.from({ length: n }, (_, i) => normalizarId(s.slice(i * t, i * t + t)))
        if (t >= 8 && pedacos.every((p) => modeloPorId(p) !== NAO_IDENTIFICADO)) { dividido = pedacos; break }
      }
    }
    if (dividido) out.push(...dividido.map((serial) => ({ serial, dividido: true })))
    else out.push({ serial: s, suspeito: /^\d{16,}$/.test(s) })
  }
  return out
}

// ---------------- Atendimentos (tickets do Suporte) ----------------
export const CANAIS_ATD = ['Telefone', 'WhatsApp', 'E-mail', 'Outro']
export const CATEGORIAS_ATD = ['Dúvida/uso', 'Configuração', 'Falha de equipamento', 'Troca/Devolução', 'Outros']
export const PRIORIDADES_ATD = ['Normal', 'Alta', 'Urgente']
// Em aberto: o Suporte ainda está tratando. "Virou pedido": acompanha o pedido no laboratório.
export const STATUS_ATD_ABERTOS = ['Aberto', 'Em atendimento', 'Aguardando cliente']
export const STATUS_ATD = [...STATUS_ATD_ABERTOS, 'Virou pedido', 'Resolvido', 'Cancelado']
export const atdEmAberto = (a) => STATUS_ATD_ABERTOS.includes(a?.status)
export const atdEncerrado = (a) => a?.status === 'Resolvido' || a?.status === 'Cancelado'
export const HORAS_ATD_PARADO = 24
// Parado: o Suporte ainda não respondeu (ou não mexeu) há mais de 24 h. "Aguardando cliente" não conta.
export const atdParado = (a, agora = Date.now()) =>
  ['Aberto', 'Em atendimento'].includes(a?.status) && agora - new Date(a.atualizado_em || a.criado_em).getTime() > HORAS_ATD_PARADO * 3600000
// Tipo de pedido sugerido ao gerar pedido a partir do atendimento.
export const tipoPedidoDaCategoria = (c) => (c === 'Troca/Devolução' ? 'DEV' : 'AST')

// ---------------- Pendências de retorno encerradas sem retorno ----------------
// O Suporte alinhou com o cliente que o equipamento não vai voltar (com comprovante do alinhamento).
export const SEM_RETORNO = ['Cancelamento (não vai voltar)', 'Pago pelo cliente']
export const semRetorno = (p) => SEM_RETORNO.includes(p?.retorno)
// Cobrança ao cliente das pendências de retorno (histórico de contatos)
export const COBRANCA_SITUACOES = ['Aguardando resposta', 'Cliente não responde', 'Cliente vai devolver', 'Cliente vai verificar']
export const COBRANCA_CANAIS = ['WhatsApp', 'E-mail', 'Telefone', 'Outro']
export const emCobranca = (p) => !p?.devolvido_em && !semRetorno(p) && (p?.cobrancas || []).length > 0

// ---------------- Tempo em campo ----------------
// Da saída para o cliente (entrou na conta dele) até a chegada no laboratório.
export function diasEmCampo(dataSaida, recebidoEm) {
  if (!dataSaida || !recebidoEm) return null
  const a = new Date(String(dataSaida).slice(0, 10) + 'T12:00:00'), b = new Date(recebidoEm)
  const d = Math.round((b - a) / 86400000)
  return Number.isFinite(d) && d >= 0 ? d : null
}
export function textoTempoCampo(dias) {
  if (dias == null) return 'Sem data de saída'
  if (dias < 31) return `${dias} ${dias === 1 ? 'dia' : 'dias'}`
  const meses = Math.floor(dias / 30.44), anos = Math.floor(meses / 12), m = meses % 12
  const partes = []
  if (anos) partes.push(`${anos} ${anos === 1 ? 'ano' : 'anos'}`)
  if (m) partes.push(`${m} ${m === 1 ? 'mês' : 'meses'}`)
  return `${partes.join(' e ')} (${dias} dias)`
}

// ---------------- Separação física das peças analisadas ----------------
// Para onde a peça vai depois da análise: logística (volta ao estoque para reutilização) ou manutenção.
// Se o laboratório já deu o destino final, vale o destino; senão, boa → logística, com anomalia → manutenção.
export const ENVIOS = {
  logistica: { nome: 'Logística', detalhe: 'reutilização', cor: 'ok' },
  manutencao: { nome: 'Manutenção', detalhe: 'equipamento com anomalia', cor: 'perigo' },
  devolver: { nome: 'Devolver ao cliente', detalhe: 'decisão do Suporte', cor: 'info' },
  descarte: { nome: 'Descarte', detalhe: 'destino definido', cor: 'neutro' },
  analisar: { nome: 'Ainda não analisada', detalhe: 'volte com ela para a análise', cor: 'warn' },
  desconhecida: { nome: 'Não encontrada', detalhe: 'ID sem análise no sistema', cor: 'warn' },
}
export function envioDaPeca(peca) {
  if (!peca) return 'desconhecida'
  const d = peca.destino_final || ''
  if (/reutiliza|estoque/i.test(d)) return 'logistica'
  if (/manuten|suntech|reparo/i.test(d)) return 'manutencao'
  if (/devolver/i.test(d)) return 'devolver'
  if (/descarte/i.test(d)) return 'descarte'
  if (peca.status === 'Boa') return 'logistica'
  if (peca.status === 'Ruim' && peca.reparo_resultado === 'Salvou' && peca.tratativa !== 'Devolver o mesmo equipamento ao cliente') return 'logistica' // reparada
  if (peca.status === 'Ruim') return peca.tratativa === 'Devolver o mesmo equipamento ao cliente' ? 'devolver' : 'manutencao'
  return peca.status === 'Recebida' ? 'analisar' : 'desconhecida'
}
// Registro mais recente do ID (o equipamento pode ter passado por mais de um pedido).
export function pecaMaisRecente(pecas, serial) {
  const doId = pecas.filter((p) => p.serial === serial && p.status !== 'Esperada')
  const data = (p) => p.analisado_em || p.recebido_em || p.criado_em || ''
  return doId.sort((a, b) => String(data(b)).localeCompare(String(data(a))))[0] || null
}

// ---------- Laboratório em duas etapas ----------
// Triagem (perfil Laboratório): recebe, posiciona, vê a parte sistêmica e fecha as peças boas.
// Peça com defeito: o próprio Laboratório conclui (defeito, fotos e descrição) ou, na dúvida ou para reparo,
// envia para a análise técnica (perfil Técnico); a que foi enviada só o Técnico ou a Gestão concluem. A validação final do pedido (conclusão e laudo) é do Laboratório, do Técnico
// ou da Gestão, e só sai quando não resta peça em triagem nem com o técnico.
export const naAnaliseTecnica = (p) => p?.status === 'Recebida' && !!p?.analise_rascunho?.tecnico
export const ehTriagem = (user) => user?.perfil === 'laboratorio'
export const podeValidar = (user) => ['tecnico', 'gestao'].includes(user?.perfil) // análise técnica das peças
// Corrigir ou desfazer uma peça já concluída com defeito: o Laboratório só nas que ele mesmo concluiu
export const podeEditarRuim = (user, p) => podeValidar(user) || (user?.perfil === 'laboratorio' && p?.assinaturas?.analise?.perfil === 'laboratorio' && p?.reparo_resultado !== 'Salvou')
export const podeConcluir = (user) => ['laboratorio', 'tecnico', 'gestao'].includes(user?.perfil) // validação final e laudo
