// Dados fictícios para o modo demonstração.
import { modeloPorId } from './regras.js'

export function seedDemo() {
  const ano = new Date().getFullYear()
  const dias = (n, h = 10) => { const d = new Date(); d.setDate(d.getDate() - n); d.setHours(h, 15, 0, 0); return d.toISOString() }
  let n = 0
  const id = () => 'seed-' + ++n
  let c = 1000
  const serial = (pfx, tam = 10) => pfx + String(c++ * 7919).padStart(tam - pfx.length, '0').slice(-(tam - pfx.length))

  const db = { pedidos: [], pecas: [], sem_conhecimento: [], lotes_suntech: [], clientes: [], saidas: [], auditoria: [],
    config: [
      { id: id(), chave: 'dias_alerta_parado', valor: '7' },
      { id: id(), chave: 'garantia_padrao_dias', valor: '90' },
      { id: id(), chave: 'email_suporte', valor: '' },
    ],
    numeracao: {}, arquivos: {} }

  const clientes = ['Transportadora Alfa Ltda', 'Beta Logística S.A.', 'Gama Cargas Ltda', 'Delta Transportes Ltda', 'Épsilon Distribuição']
  clientes.forEach((nome, i) => db.clientes.push({ id: id(), nome, garantia_dias: i === 1 ? 180 : null, sem_nf: i === 2, sem_ids: i === 2 }))

  const suporte = 'Suporte', lab = 'Laboratório'
  const pedido = (tipo, cliente, abertoHa, extra = {}) => {
    const k = tipo + ano
    db.numeracao[k] = (db.numeracao[k] || 0) + 1
    const p = { id: id(), tipo, ano, seq: db.numeracao[k], numero: `${tipo}-${ano}-${String(db.numeracao[k]).padStart(4, '0')}`,
      cliente, retornavel: true, status: 'Pendente de chegada', qtd_esperada: 0, qtd_recebida: 0,
      criado_em: dias(abertoHa, 9), criado_por_nome: suporte, ...extra }
    db.pedidos.push(p)
    return p
  }
  const peca = (p, s, extra = {}) => {
    const pc = { id: id(), pedido_id: p.id, serial: s, modelo: extra.modelo || modeloPorId(s), status: 'Esperada', criado_em: p.criado_em,
      problema_reportado: p.problema_reportado || null, ...extra }
    db.pecas.push(pc)
    return pc
  }
  const reincidente = serial('244')

  // 1) Concluído com laudo
  const p1 = pedido('DEV', clientes[0], 25, { problema_reportado: 'Rastreadores sem comunicação com a central.', status: 'Análise concluída', recebido_em: dias(22), recebido_total_em: dias(22),
    analise_inicio_em: dias(20), concluido_em: dias(19), analista_nome: lab })
  const lote = { id: id(), numero: `LOTE-${ano}-001`, status: 'Enviado', criado_em: dias(18), enviado_em: dias(17), criado_por_nome: lab }
  db.lotes_suntech.push(lote)
  ;['244', '244', '20100', '109'].forEach((pf) => peca(p1, serial(pf), { status: 'Boa', recebido_em: dias(22), recebido_por_nome: lab,
    destinacao: 'Retorno ao estoque', deposito: 'ALMOX-MATRIZ', analisado_em: dias(20), analisado_por_nome: lab, garantia: 'Fora' }))
  peca(p1, reincidente, { status: 'Ruim', recebido_em: dias(22), recebido_por_nome: lab, problema: 'Peça oxidada (conector)',
    destinacao: 'Enviar para conserto', deposito: 'SUNT-MANUT', lote_id: lote.id, analisado_em: dias(20), analisado_por_nome: lab, garantia: 'Dentro' })
  peca(p1, serial('54'), { status: 'Ruim', recebido_em: dias(22), recebido_por_nome: lab, problema: 'Peça quebrada (carcaça)',
    destinacao: 'Descarte', deposito: 'AN-MATRIZ', analisado_em: dias(20), analisado_por_nome: lab, garantia: 'Fora' })

  // 2) Em análise
  const p2 = pedido('AST', clientes[1], 9, { problema_reportado: 'Equipamentos desligando sozinhos; bateria não segura carga.', status: 'Em análise', recebido_em: dias(6), recebido_total_em: dias(6), analise_inicio_em: dias(5) })
  ;['244', '244', '20100', '20100', '109'].forEach((pf, i) => peca(p2, serial(pf), i < 2
    ? { status: 'Boa', recebido_em: dias(6), recebido_por_nome: lab, destinacao: 'Retorno ao estoque', deposito: 'ALMOX-MATRIZ', analisado_em: dias(5), analisado_por_nome: lab, garantia: 'Dentro' }
    : { status: 'Recebida', recebido_em: dias(6), recebido_por_nome: lab, garantia: i === 4 ? 'Fora' : 'Dentro' }))

  // 3) Recebido parcial (contém a peça reincidente)
  const p3 = pedido('DEV', clientes[2], 6, { problema_reportado: 'Fim de contrato, devolução dos equipamentos.', status: 'Recebido parcial', recebido_em: dias(3) })
  ;[reincidente, serial('244'), serial('244'), serial('54'), serial('54'), serial('20100'), serial('109'), serial('109')].forEach((s, i) =>
    peca(p3, s, i < 5 ? { status: 'Recebida', recebido_em: dias(3), recebido_por_nome: lab, garantia: 'Fora' } : {}))

  // 4) Pendente de chegada há 12 dias (gera alerta)
  const p4 = pedido('DEV', clientes[3], 12, { problema_reportado: 'Iscas sem posição GPS.' })
  ;['244', '244', '244', '20100'].forEach((pf) => peca(p4, serial(pf)))

  // 5) Pendente recente, com GL33 escolhido manualmente
  const p5 = pedido('AST', clientes[4], 1, { retornavel: false })
  peca(p5, serial('109'), { problema_reportado: 'Tampa quebrada.' }); peca(p5, 'GL33A77120', { modelo: 'GL33', problema_reportado: 'Não liga.' })

  // 6) Recebido completo
  const p6 = pedido('DEV', clientes[0], 4, { problema_reportado: 'Sem sinal após instalação.', status: 'Recebido', recebido_em: dias(1), recebido_total_em: dias(1) })
  ;['20100', '20100', '54'].forEach((pf) => peca(p6, serial(pf), { status: 'Recebida', recebido_em: dias(1), recebido_por_nome: lab, garantia: 'Dentro' }))

  // 7) Pedido sem IDs (cliente não sabe os IDs; laboratório identifica na chegada)
  pedido('DEV', clientes[2], 3, { problema_reportado: 'Equipamentos retirados da frota, cliente não tem a relação dos IDs.', ids_na_chegada: true, qtd_estimada: 4, recebimento_fechado: false })

  // Dados do atendimento de exemplo
  const contatos = [['Responsável pela frota', '(11) 98888-1111', 'frota@alfa.exemplo'], ['Setor de compras', '(19) 97777-2222', 'compras@beta.exemplo'],
    ['Monitoramento', '(41) 96666-3333', ''], ['Logística', '(31) 95555-4444', 'logistica@delta.exemplo'], ['Operação', '(21) 94444-5555', '']]
  db.pedidos.forEach((p, i) => {
    const [nome, tel, email] = contatos[i % contatos.length]
    const semNf = db.clientes.find((c) => c.nome === p.cliente)?.sem_nf
    Object.assign(p, { contato_nome: nome, contato_telefone: tel, contato_email: email || null, chamado: `CH-${4100 + i}`,
      envio_forma: ['Correios', 'Transportadora', 'Coleta', null][i % 4], envio_rastreio: i % 4 === 0 ? `QB${712300 + i}BR` : null,
      nf_situacao: semNf ? 'Sem NF' : i % 3 === 1 ? 'NF pendente' : 'Com NF', nf_numero: !semNf && i % 3 !== 1 ? String(55210 + i) : null,
      local_instalacao: i % 2 ? `Placa ABC-${1234 + i}` : null, anexos: [] })
  })

  for (const p of db.pedidos) {
    const ps = db.pecas.filter((x) => x.pedido_id === p.id)
    p.qtd_esperada = ps.length
    p.qtd_recebida = ps.filter((x) => x.status !== 'Esperada').length
  }

  // Sem conhecimento
  db.sem_conhecimento.push({ id: id(), serial: serial('244'), modelo: 'ST8410G', status: 'Aberto', bipado_em: dias(2, 14), bipado_por_nome: lab })

  // Aviso do recebimento: o pedido 5 chegou e está disponível para o Laboratório retirar
  db.chegadas = [{ id: id(), pedido_id: p5.id, pedido_numero: p5.numero, cliente: p5.cliente, qtd: 2, observacao: '1 caixa, veio pelo motorista',
    status: 'Aguardando retirada', criado_em: dias(0, 10), criado_por_nome: 'Recebimento' }]

  // Datas de saída (garantia)
  db.pecas.forEach((pc, i) => {
    if (i % 3 !== 2) db.saidas.push({ id: id(), serial: pc.serial, data_saida: dias(i % 2 ? 40 : 200).slice(0, 10), cliente: '', origem: 'Sitallcom' })
  })

  db.auditoria.push({ id: id(), em: dias(0, 8), usuario_nome: 'Sistema', acao: 'Dados de demonstração criados', entidade: 'sistema' })
  return db
}
