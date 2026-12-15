// Relatório para o cliente: problemas observados, tempo em campo de cada equipamento
// (saída para a conta do cliente → chegada ao laboratório) e equipamentos aptos para reutilização.
import { jsPDF } from 'jspdf'
import { logoRecortado } from './laudo.js'
import { diasEmCampo, fmtData, textoTempoCampo } from './regras.js'
import { gerarXlsxAbas } from './xlsx.js'

const AZUL = [22, 38, 84], CINZA = [95, 100, 112], TEXTO = [28, 32, 40]
const VERDE = [24, 120, 70], VERMELHO = [180, 40, 40]
const FUNDO_VERDE = [232, 246, 238], FUNDO_VERMELHO = [251, 236, 236]

const semPonto = (t) => String(t || '').trim().replace(/[.;:\s]+$/, '')
// data só com o dia (ex.: data de saída '2025-03-10'), sem passar por fuso horário
const dataDia = (d) => { if (!d) return '—'; const m = String(d).match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : fmtData(d) }
const problemasDe = (p) => (Array.isArray(p.defeitos) && p.defeitos.length ? p.defeitos : p.problema ? [semPonto(p.problema)] : ['Não especificado'])
const media = (l) => (l.length ? Math.round(l.reduce((a, b) => a + b, 0) / l.length) : null)

export async function gerarRelatorioCliente({ pedido, pecas, naoRecebidas = [], saidas = {}, assinatura = {} }) {
  const linhas = pecas
    .map((p) => {
      const dias = diasEmCampo(saidas[p.serial], p.recebido_em)
      return { p, boa: p.status === 'Boa', saida: saidas[p.serial] || null, dias, problemas: p.status === 'Ruim' ? problemasDe(p) : [] }
    })
    .sort((a, b) => (a.boa === b.boa ? a.p.serial.localeCompare(b.p.serial) : a.boa ? 1 : -1))
  const boas = linhas.filter((l) => l.boa), ruins = linhas.filter((l) => !l.boa)
  const comDias = linhas.filter((l) => l.dias != null)
  const contagem = {}
  for (const l of ruins) for (const d of l.problemas) contagem[d] = (contagem[d] || 0) + 1
  const problemas = Object.entries(contagem).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  const causas = {}
  for (const l of ruins) if (l.p.causa) causas[l.p.causa] = (causas[l.p.causa] || 0) + 1
  const listaCausas = Object.entries(causas).sort((a, b) => b[1] - a[1])
  const recebido = pedido.recebido_em || pecas.map((p) => p.recebido_em).filter(Boolean).sort()[0]
  const dataAnalise = pedido.concluido_em || new Date().toISOString()

  // ---------------- PDF ----------------
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true })
  const W = 210, M = 16, L = W - 2 * M, BASE = 297 - 18
  let y = M
  const garantir = (h) => { if (y + h > BASE) { doc.addPage(); y = M } }
  // título nunca fica sozinho no pé da página: exige espaço para o título, uma linha de texto e o começo da tabela
  const secao = (t, cor = AZUL) => {
    garantir(44)
    y += 3
    doc.setFont('helvetica', 'bold'); doc.setFontSize(11.5); doc.setTextColor(...cor)
    doc.text(t, M, y + 4.5)
    doc.setDrawColor(...cor); doc.setLineWidth(0.4); doc.line(M, y + 6.5, W - M, y + 6.5)
    y += 10
  }
  const paragrafo = (t, { tam = 9.5, cor = TEXTO, estilo = 'normal' } = {}) => {
    doc.setFont('helvetica', estilo); doc.setFontSize(tam); doc.setTextColor(...cor)
    const l = doc.splitTextToSize(t, L)
    garantir(l.length * tam * 0.42 + 2)
    doc.text(l, M, y + 3.5); y += l.length * tam * 0.42 + 2.5
  }
  // tabela: cols = [{ t, w, v(linha) → texto, cor?(linha), negrito?, alinha? }]
  const tabela = (cols, dados, { cabecalhoCor = AZUL, fundo } = {}) => {
    const cab = () => {
      doc.setFillColor(...cabecalhoCor); doc.rect(M, y, L, 7, 'F')
      doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(255)
      let x = M
      for (const c of cols) {
        const tl = doc.splitTextToSize(c.t, c.w - 2)
        doc.text(tl, x + c.w / 2, y + (tl.length > 1 ? 3 : 4.6), { align: 'center' }); x += c.w
      }
      y += 7
    }
    garantir(16); cab()
    dados.forEach((d, i) => {
      doc.setFontSize(8.6)
      const txt = cols.map((c) => { doc.setFont('helvetica', c.negrito ? 'bold' : 'normal'); return doc.splitTextToSize(String(c.v(d, i) ?? '—'), c.w - 3) })
      const h = Math.max(...txt.map((t) => t.length)) * 3.7 + 3
      if (y + h > BASE) { doc.addPage(); y = M; cab() }
      if (fundo) { doc.setFillColor(...fundo(d, i)); doc.rect(M, y, L, h, 'F') } else if (i % 2) { doc.setFillColor(247, 248, 251); doc.rect(M, y, L, h, 'F') }
      let x = M
      cols.forEach((c, k) => {
        doc.setFont('helvetica', c.negrito ? 'bold' : 'normal'); doc.setFontSize(8.6)
        doc.setTextColor(...(c.cor ? c.cor(d) : TEXTO))
        const al = c.alinha || 'center'
        doc.text(txt[k], al === 'left' ? x + 2 : x + c.w / 2, y + 4.4, { align: al })
        x += c.w
      })
      doc.setDrawColor(222); doc.setLineWidth(0.2); doc.line(M, y + h, W - M, y + h)
      y += h
    })
    y += 3
  }

  // Cabeçalho
  try {
    const logo = await logoRecortado()
    const h = 15, w = (logo.w / logo.h) * h
    doc.addImage(logo.url, logo.fmt || 'PNG', M, y, w, h)
  } catch { doc.setFontSize(14); doc.text('Santos & Zanon', M, y + 8) }
  doc.setFont('helvetica', 'bold'); doc.setFontSize(14.5); doc.setTextColor(...AZUL)
  doc.text('RELATÓRIO DE ANÁLISE', W - M, y + 6.5, { align: 'right' })
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...CINZA)
  doc.text('Equipamentos recebidos e analisados', W - M, y + 11.5, { align: 'right' })
  y += 20
  doc.setDrawColor(...AZUL); doc.setLineWidth(0.7); doc.line(M, y, W - M, y)
  y += 5.5
  const campos = [['Cliente', pedido.cliente], ['Pedido', pedido.numero], ['Recebido no laboratório', recebido ? fmtData(recebido) : '—'], ['Data da análise', fmtData(dataAnalise)]]
  campos.forEach(([k, v], i) => {
    const x = i % 2 === 0 ? M : W / 2 + 2, yy = y + Math.floor(i / 2) * 9.5
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7.8); doc.setTextColor(...CINZA); doc.text(k.toUpperCase(), x, yy)
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10.2); doc.setTextColor(...TEXTO)
    doc.text(doc.splitTextToSize(String(v ?? '—'), W / 2 - M - 4)[0], x, yy + 4.4)
  })
  y += 20

  // Números principais
  const kpis = [
    ['EQUIPAMENTOS ANALISADOS', String(linhas.length), TEXTO, [244, 245, 249]],
    ['APTOS PARA REUTILIZAÇÃO', String(boas.length), VERDE, FUNDO_VERDE],
    ['COM ANOMALIA', String(ruins.length), VERMELHO, FUNDO_VERMELHO],
    ['TEMPO MÉDIO EM CAMPO', media(comDias.map((l) => l.dias)) != null ? `${media(comDias.map((l) => l.dias))} dias` : '—', AZUL, [236, 240, 250]],
  ]
  const kw = (L - 9) / 4
  kpis.forEach(([rot, val, cor, fundo], i) => {
    const x = M + i * (kw + 3)
    doc.setFillColor(...fundo); doc.roundedRect(x, y, kw, 19, 1.8, 1.8, 'F')
    doc.setFont('helvetica', 'bold'); doc.setFontSize(16); doc.setTextColor(...cor); doc.text(val, x + kw / 2, y + 9, { align: 'center' })
    doc.setFont('helvetica', 'normal'); doc.setFontSize(6.8); doc.setTextColor(...CINZA); doc.text(rot, x + kw / 2, y + 15, { align: 'center' })
  })
  y += 24

  const pct = (n) => (linhas.length ? Math.round((n / linhas.length) * 100) : 0)
  paragrafo(`Este relatório reúne o resultado da análise técnica dos equipamentos do pedido ${pedido.numero}: os problemas observados, ` +
    'o tempo que cada equipamento ficou em campo (da saída para a conta do cliente até a chegada ao nosso laboratório) ' +
    'e os equipamentos aprovados, que estão aptos para reutilização.')
  if (linhas.length) {
    paragrafo(`Dos ${linhas.length} equipamentos analisados, ${ruins.length} (${pct(ruins.length)}%) apresentaram anomalia e ` +
      `${boas.length} (${pct(boas.length)}%) não apresentaram anomalia nos testes e estão aptos para reutilização.`, { estilo: 'bold' })
  }

  let n = 0
  // 1. Problemas observados
  n++
  secao(`${n}. Problemas observados`)
  if (pedido.problema_reportado) paragrafo(`Relato do cliente na abertura: ${semPonto(pedido.problema_reportado)}.`, { cor: CINZA, tam: 9 })
  if (problemas.length) {
    tabela([
      { t: 'Problema observado pelo laboratório', w: L - 70, v: (d) => d[0], alinha: 'left' },
      { t: 'Equipamentos', w: 35, v: (d) => String(d[1]), negrito: true, cor: () => VERMELHO },
      { t: '% dos analisados', w: 35, v: (d) => `${pct(d[1])}%` },
    ], problemas)
    paragrafo('Um mesmo equipamento pode ter mais de um problema.', { cor: CINZA, tam: 7.8, estilo: 'italic' })
    if (listaCausas.length) {
      tabela([
        { t: 'Causa provável', w: L - 35, v: (d) => d[0], alinha: 'left' },
        { t: 'Equipamentos', w: 35, v: (d) => String(d[1]), negrito: true },
      ], listaCausas)
    }
  } else paragrafo('Nenhum equipamento apresentou anomalia na análise.', { cor: VERDE, estilo: 'bold' })

  // 2. Tempo em campo
  n++
  secao(`${n}. Tempo em campo de cada equipamento`)
  paragrafo('Entrou na conta: data de saída do equipamento para o cliente. Chegou ao laboratório: data em que o equipamento foi recebido e registrado no nosso laboratório.', { cor: CINZA, tam: 8.4 })
  tabela([
    { t: 'Nº', w: 8, v: (d, i) => String(i + 1) },
    { t: 'ID', w: 28, v: (d) => d.p.serial, negrito: true },
    { t: 'Modelo', w: 19, v: (d) => d.p.modelo },
    { t: 'Entrou na conta', w: 24, v: (d) => dataDia(d.saida) },
    { t: 'Chegou ao laboratório', w: 24, v: (d) => (d.p.recebido_em ? fmtData(d.p.recebido_em) : '—') },
    { t: 'Tempo em campo', w: 36, v: (d) => textoTempoCampo(d.dias) },
    { t: 'Resultado', w: L - 139, v: (d) => (d.boa ? 'Apto para reutilização' : 'Com anomalia'), negrito: true, cor: (d) => (d.boa ? VERDE : VERMELHO) },
  ], linhas)
  if (comDias.length) {
    const ds = comDias.map((l) => l.dias)
    const mr = media(ruins.filter((l) => l.dias != null).map((l) => l.dias)), mb = media(boas.filter((l) => l.dias != null).map((l) => l.dias))
    paragrafo(`Tempo médio em campo: ${media(ds)} dias · menor: ${Math.min(...ds)} dias · maior: ${Math.max(...ds)} dias` +
      `${mr != null ? ` · com anomalia: ${mr} dias em média` : ''}${mb != null ? ` · aptos: ${mb} dias em média` : ''}.`, { tam: 8.8 })
  }
  const semSaida = linhas.filter((l) => !l.saida).length
  if (semSaida) paragrafo(`${semSaida} equipamento(s) sem data de saída registrada no nosso cadastro: tempo em campo não calculado.`, { cor: CINZA, tam: 8, estilo: 'italic' })

  // 3. Aptos para reutilização
  n++
  secao(`${n}. Equipamentos aptos para reutilização (${boas.length})`, VERDE)
  if (boas.length) {
    paragrafo('Equipamentos testados e aprovados, sem anomalia: estão em condições de voltar a uso.', { tam: 9 })
    tabela([
      { t: 'ID', w: 34, v: (d) => d.p.serial, negrito: true },
      { t: 'Modelo', w: 24, v: (d) => d.p.modelo },
      { t: 'Tempo em campo', w: 40, v: (d) => textoTempoCampo(d.dias) },
      { t: 'Testes realizados', w: L - 98, v: (d) => (Array.isArray(d.p.testes) && d.p.testes.length ? d.p.testes.join(', ') : 'Testes de funcionamento'), alinha: 'left' },
    ], boas, { cabecalhoCor: VERDE, fundo: (d, i) => (i % 2 ? [244, 251, 247] : [255, 255, 255]) })
  } else paragrafo('Nenhum equipamento deste pedido está apto para reutilização.', { cor: CINZA })

  // 4. Com anomalia
  if (ruins.length) {
    n++
    secao(`${n}. Equipamentos com anomalia (${ruins.length})`, VERMELHO)
    tabela([
      { t: 'ID', w: 30, v: (d) => d.p.serial, negrito: true },
      { t: 'Modelo', w: 20, v: (d) => d.p.modelo },
      { t: 'Problema observado', w: 58, v: (d) => d.problemas.join('; '), alinha: 'left', cor: () => VERMELHO },
      { t: 'Descrição técnica', w: L - 108, v: (d) => [d.p.causa ? `Causa provável: ${d.p.causa}.` : '', semPonto(d.p.parecer) ? `${semPonto(d.p.parecer)}.` : ''].filter(Boolean).join(' ') || '—', alinha: 'left' },
    ], ruins, { cabecalhoCor: VERMELHO, fundo: (d, i) => (i % 2 ? [253, 246, 246] : [255, 255, 255]) })
  }

  if (naoRecebidas.length) {
    paragrafo(`Não ${naoRecebidas.length === 1 ? 'recebido' : 'recebidos'} pelo laboratório (sem análise): ${naoRecebidas.map((p) => p.serial).join(', ')}.`, { cor: CINZA, tam: 8.6 })
  }

  // Assinatura
  garantir(26)
  y += 6
  doc.setFont('helvetica', 'italic'); doc.setFontSize(8); doc.setTextColor(...CINZA)
  doc.text(`Resultados válidos para os equipamentos identificados acima, nas condições verificadas em ${fmtData(dataAnalise)}.`, W / 2, y, { align: 'center' })
  y += 7
  doc.setFont('helvetica', 'bold'); doc.setFontSize(10.5); doc.setTextColor(...TEXTO)
  doc.text(assinatura.nome || 'Santos e Zanon', W / 2, y + 4.8, { align: 'center' })
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8.8); doc.setTextColor(...CINZA)
  doc.text(`${assinatura.cargo ? `${assinatura.cargo} · ` : ''}Santos e Zanon`, W / 2, y + 9.2, { align: 'center' })

  const total = doc.getNumberOfPages()
  for (let i = 1; i <= total; i++) {
    doc.setPage(i)
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(130)
    doc.text(`Santos e Zanon · Tecnologia e Rastreamento · Relatório de análise ${pedido.numero} · emitido em ${fmtData(new Date())}`, M, 297 - 8)
    doc.text(`Página ${i} de ${total}`, W - M, 297 - 8, { align: 'right' })
  }

  // ---------------- Planilha ----------------
  const xlsx = gerarXlsxAbas([
    {
      aba: 'Equipamentos',
      larguras: [16, 10, 16, 20, 14, 26, 24, 50, 30, 50],
      linhas: [
        ['ID', 'MODELO', 'ENTROU NA CONTA', 'CHEGOU AO LABORATÓRIO', 'DIAS EM CAMPO', 'TEMPO EM CAMPO', 'RESULTADO', 'PROBLEMA OBSERVADO', 'CAUSA PROVÁVEL', 'DESCRIÇÃO TÉCNICA'],
        ...linhas.map((l) => [l.p.serial, l.p.modelo, dataDia(l.saida), l.p.recebido_em ? fmtData(l.p.recebido_em) : '—', l.dias ?? '', textoTempoCampo(l.dias),
          l.boa ? 'Apto para reutilização' : 'Com anomalia', l.problemas.join('; '), l.p.causa || '', semPonto(l.p.parecer)]),
      ],
    },
    { aba: 'Problemas observados', larguras: [50, 14, 16], linhas: [['PROBLEMA', 'EQUIPAMENTOS', '% DOS ANALISADOS'], ...problemas.map(([d, q]) => [d, q, `${pct(q)}%`])] },
  ])

  const nome = `Relatório de análise ${pedido.numero} - ${String(pedido.cliente || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w .-]+/g, ' ').trim()}`.slice(0, 120)
  return { pdf: doc.output('blob'), xlsx, nome, resumo: { total: linhas.length, boas: boas.length, ruins: ruins.length } }
}
