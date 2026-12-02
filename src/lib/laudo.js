// Gera o laudo técnico em PDF com o logotipo da Santos e Zanon.
import { jsPDF } from 'jspdf'
import { fmtData, fmtDataHora } from './regras.js'

const AZUL = [22, 38, 84]

async function paraDataUrl(url) {
  if (!url) return null
  if (url.startsWith('data:')) return url
  const r = await fetch(url)
  const b = await r.blob()
  return new Promise((res) => { const f = new FileReader(); f.onload = () => res(f.result); f.readAsDataURL(b) })
}

// Recorta as bordas brancas do logotipo para ele ocupar bem o cabeçalho.
async function logoRecortado() {
  const src = await paraDataUrl(new URL('logo.png', document.baseURI).href)
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src })
  const c = document.createElement('canvas')
  c.width = img.width; c.height = img.height
  const ctx = c.getContext('2d')
  ctx.drawImage(img, 0, 0)
  const { data } = ctx.getImageData(0, 0, c.width, c.height)
  let x0 = c.width, y0 = c.height, x1 = 0, y1 = 0
  for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
    const i = (y * c.width + x) * 4
    if (data[i] < 235 || data[i + 1] < 235 || data[i + 2] < 235) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y }
  }
  if (x1 <= x0) return { url: src, w: img.width, h: img.height }
  const pad = 6
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(c.width - 1, x1 + pad); y1 = Math.min(c.height - 1, y1 + pad)
  const o = document.createElement('canvas')
  o.width = x1 - x0 + 1; o.height = y1 - y0 + 1
  const octx = o.getContext('2d')
  octx.fillStyle = '#fff'; octx.fillRect(0, 0, o.width, o.height)
  octx.drawImage(c, x0, y0, o.width, o.height, 0, 0, o.width, o.height)
  return { url: o.toDataURL('image/jpeg', 0.92), w: o.width, h: o.height, fmt: 'JPEG' }
}

const tamanhoImagem = (url) => new Promise((res) => { const i = new Image(); i.onload = () => res({ w: i.width, h: i.height }); i.onerror = () => res(null); i.src = url })

// Laudo técnico de análise.
// interno = false → versão para o cliente: parecer técnico, equipamentos sem anomalia (com a última
//                    comunicação) e equipamentos com anomalia (diagnóstico e foto).
// interno = true  → mesma coisa + destinação e depósito de cada peça.
export async function gerarLaudoPdf({ pedido, pecas, ruins, fotos, analista, interno = false }) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true })
  const W = 210, M = 16, L = W - 2 * M, BASE = 297 - 18
  const CINZA = [95, 100, 112], TEXTO = [28, 32, 40]
  let y = M

  const pl = (n, s, p) => `${n} ${n === 1 ? s : p}`
  const semPonto = (t) => String(t || '').trim().replace(/[.;:\s]+$/, '')
  const garantir = (h) => { if (y + h > BASE) { doc.addPage(); y = M } }
  const paragrafo = (texto, { tam = 10, peso = 'normal', cor = TEXTO, depois = 2.5, x = M, largura = L } = {}) => {
    doc.setFont('helvetica', peso); doc.setFontSize(tam); doc.setTextColor(...cor)
    const lh = tam * 0.43
    for (const linha of doc.splitTextToSize(texto, largura)) { garantir(lh); doc.text(linha, x, y + lh * 0.78); y += lh }
    y += depois
  }
  const secao = (t) => {
    garantir(16)
    y += 2
    doc.setFont('helvetica', 'bold'); doc.setFontSize(11.5); doc.setTextColor(...AZUL)
    doc.text(t, M, y + 4.5)
    doc.setDrawColor(...AZUL); doc.setLineWidth(0.4); doc.line(M, y + 6.5, W - M, y + 6.5)
    y += 10
  }

  // ---------------- Cabeçalho ----------------
  try {
    const logo = await logoRecortado()
    const h = 17, w = (logo.w / logo.h) * h
    doc.addImage(logo.url, logo.fmt || 'PNG', M, y, w, h)
  } catch { doc.setFontSize(14); doc.text('Santos & Zanon', M, y + 8) }
  doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.setTextColor(...AZUL)
  doc.text(interno ? 'LAUDO DE ANÁLISE · INTERNO' : 'LAUDO TÉCNICO DE ANÁLISE', W - M, y + 7, { align: 'right' })
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...CINZA)
  doc.text(pedido.tipo === 'DEV' ? 'Devolução de equipamentos' : 'Assistência técnica', W - M, y + 12.5, { align: 'right' })
  if (interno) doc.text('Documento de uso interno · não enviar ao cliente', W - M, y + 17, { align: 'right' })
  y += 23
  doc.setDrawColor(...AZUL); doc.setLineWidth(0.7); doc.line(M, y, W - M, y)
  y += 6

  const dataAnalise = pedido.concluido_em || new Date().toISOString()
  const campos = [
    ['Pedido', pedido.numero], ['Cliente', pedido.cliente],
    ['Data de abertura', fmtDataHora(pedido.criado_em)], ['Data de recebimento', fmtDataHora(pedido.recebido_em)],
    ['Data da análise', fmtData(dataAnalise)], ['Analista responsável', analista || '—'],
  ]
  if (pedido.chamado) campos.push(['Nº do chamado', pedido.chamado])
  if (pedido.nf_situacao) campos.push(['NF de retorno', pedido.nf_situacao === 'Com NF' ? pedido.nf_numero : pedido.nf_situacao])
  campos.forEach(([k, v], i) => {
    const x = i % 2 === 0 ? M : W / 2 + 2
    const yy = y + Math.floor(i / 2) * 10
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...CINZA); doc.text(k.toUpperCase(), x, yy)
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10.5); doc.setTextColor(...TEXTO)
    doc.text(doc.splitTextToSize(String(v ?? '—'), W / 2 - M - 4)[0], x, yy + 4.6)
  })
  y += Math.ceil(campos.length / 2) * 10 + 1

  const boas = pecas.filter((p) => p.status === 'Boa').sort((a, b) => a.serial.localeCompare(b.serial))
  const recebidas = pecas.filter((p) => p.status !== 'Esperada')
  const naoRecebidas = pecas.filter((p) => p.status === 'Esperada')
  const analisadas = boas.length + ruins.length
  const repGeral = semPonto(pedido.problema_reportado)

  // faixa de resumo
  doc.setFillColor(242, 245, 250); doc.roundedRect(M, y, L, 11, 1.5, 1.5, 'F')
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(...TEXTO)
  const resumo = [`Recebidos: ${recebidas.length}`, `Analisados: ${analisadas}`, `Sem anomalia: ${boas.length}`, `Com anomalia: ${ruins.length}`]
  if (naoRecebidas.length) resumo.push(`Não recebidos: ${naoRecebidas.length}`)
  doc.text(resumo.join('     ·     '), W / 2, y + 7, { align: 'center' })
  y += 16

  // ---------------- 1. Parecer técnico ----------------
  secao('1. Parecer técnico')
  paragrafo(
    `O presente laudo apresenta o resultado da análise técnica realizada pelo laboratório da Santos e Zanon nos ` +
    `equipamentos recebidos referentes ao pedido ${pedido.numero}` +
    (repGeral ? `, cujo problema reportado pelo cliente foi: "${repGeral}".` : '.') +
    ` Cada equipamento foi identificado pelo seu ID e submetido aos testes de funcionamento previstos no ` +
    `procedimento de análise do laboratório, considerando o problema relatado.`)

  // ---------------- 2. Equipamentos sem anomalia ----------------
  let n = 1
  if (boas.length) {
    n++
    secao(`${n}. Equipamentos sem anomalia (${boas.length})`)
    const comData = boas.filter((p) => p.ultima_comunicacao).length
    paragrafo(
      `De acordo com as análises realizadas` +
      (repGeral ? ` e considerando o problema reportado ("${repGeral}")` : '') +
      `, não foi identificada nenhuma anomalia ${boas.length === 1 ? 'no equipamento relacionado abaixo' : 'nos equipamentos relacionados abaixo'}. ` +
      `${boas.length === 1 ? 'O equipamento apresentou' : 'Os equipamentos apresentaram'} funcionamento normal durante os testes e ` +
      `${boas.length === 1 ? 'encontra-se apto' : 'encontram-se aptos'} para uso.` +
      (comData ? ` A data e a hora da última comunicação registrada de cada equipamento estão indicadas na tabela.` : ''))

    const reportado = (p) => semPonto(p.problema_reportado || pedido.problema_reportado) || '—'
    const cols = [
      { t: 'ID', w: 28, v: (p) => p.serial },
      { t: 'Modelo', w: 22, v: (p) => p.modelo },
      { t: 'Problema reportado', w: 48, v: reportado },
      { t: 'Última comunicação', w: 33, v: (p) => (p.ultima_comunicacao ? fmtDataHora(p.ultima_comunicacao) : 'não informada') },
      { t: 'Resultado', w: L - 131, v: (p) => ['Sem anomalia. Apto para uso.', p.parecer, interno && p.deposito ? `Destino: ${p.deposito}` : ''].filter(Boolean).join('\n') },
    ]
    const cabecalho = () => {
      doc.setFillColor(...AZUL); doc.rect(M, y, L, 7.5, 'F')
      doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5); doc.setTextColor(255)
      let x = M
      for (const c of cols) { doc.text(c.t, x + 2, y + 5); x += c.w }
      y += 7.5
    }
    garantir(20); cabecalho()
    boas.forEach((p, i) => {
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8.8)
      const txt = cols.map((c) => doc.splitTextToSize(String(c.v(p)), c.w - 4))
      const h = Math.max(...txt.map((t) => t.length)) * 3.9 + 3.5
      if (y + h > BASE) { doc.addPage(); y = M; cabecalho(); doc.setFont('helvetica', 'normal'); doc.setFontSize(8.8) }
      if (i % 2) { doc.setFillColor(247, 248, 251); doc.rect(M, y, L, h, 'F') }
      let x = M
      cols.forEach((c, k) => {
        doc.setTextColor(...(k === 3 && !p.ultima_comunicacao ? CINZA : TEXTO))
        doc.setFont('helvetica', k === 4 ? 'bold' : 'normal')
        doc.text(txt[k], x + 2, y + 4.6)
        x += c.w
      })
      doc.setDrawColor(220); doc.setLineWidth(0.2); doc.line(M, y + h, W - M, y + h)
      y += h
    })
    y += 4
  }

  // ---------------- 3. Equipamentos com anomalia ----------------
  if (ruins.length) {
    n++
    // título, texto e a primeira ficha ficam juntos na mesma página
    if (y + 125 > BASE) { doc.addPage(); y = M }
    secao(`${n}. Equipamentos com anomalia (${ruins.length})`)
    paragrafo(
      `Nos equipamentos relacionados a seguir, a análise técnica identificou anomalias que comprometem o ` +
      `funcionamento ou justificam o problema reportado. O diagnóstico de cada equipamento e o respectivo ` +
      `registro fotográfico estão descritos abaixo.`)
    const LT = 80, FW = L - LT - 6, FH = 74
    let k = 0
    for (const p of ruins) {
      k++
      const foto = fotos[p.id] ? await paraDataUrl(fotos[p.id]).catch(() => null) : null
      const dim = foto ? await tamanhoImagem(foto) : null
      let fw = 0, fh = 0
      if (foto) { const e = dim ? Math.min(FW / dim.w, FH / dim.h) : 1; fw = dim ? dim.w * e : FW; fh = dim ? dim.h * e : FH }
      const rep = semPonto(p.problema_reportado || pedido.problema_reportado)
      doc.setFontSize(9.5)
      const blocos = [
        ['PROBLEMA REPORTADO PELO CLIENTE', rep || 'Não informado', 'normal'],
        ['DIAGNÓSTICO', `Após a análise técnica, foi identificada a seguinte anomalia: ${semPonto(p.problema) || '—'}.` + (p.parecer ? ` ${p.parecer}` : ''), 'bold'],
        ['ÚLTIMA COMUNICAÇÃO', p.ultima_comunicacao ? fmtDataHora(p.ultima_comunicacao) : 'Não informada', 'normal'],
        ...(interno ? [['DESTINAÇÃO', [p.destinacao, p.deposito ? `Depósito: ${p.deposito}` : ''].filter(Boolean).join(' · ') || '—', 'normal']] : []),
      ].map(([rot, val, peso]) => [rot, doc.splitTextToSize(String(val), LT - 6), peso])
      const altTexto = blocos.reduce((h, [, linhas]) => h + 4.6 + linhas.length * 4.3 + 3, 0)
      const corpo = Math.max(altTexto, foto ? fh : 12) + 6
      if (y + 9 + corpo > BASE) { doc.addPage(); y = M }
      doc.setFillColor(...AZUL); doc.rect(M, y, L, 8, 'F')
      doc.setTextColor(255); doc.setFont('helvetica', 'bold'); doc.setFontSize(10)
      doc.text(`${k}.  ID ${p.serial}`, M + 3, y + 5.5)
      doc.setFont('helvetica', 'normal'); doc.text(`Modelo ${p.modelo}`, W - M - 3, y + 5.5, { align: 'right' })
      const topo = y + 8
      doc.setDrawColor(210); doc.setLineWidth(0.3); doc.rect(M, topo, L, corpo)
      let ty = topo + 6
      for (const [rot, linhas, peso] of blocos) {
        doc.setFont('helvetica', 'normal'); doc.setFontSize(7.6); doc.setTextColor(...CINZA); doc.text(rot, M + 3, ty)
        doc.setFont('helvetica', peso); doc.setFontSize(9.5); doc.setTextColor(...TEXTO); doc.text(linhas, M + 3, ty + 4.6)
        ty += 4.6 + linhas.length * 4.3 + 3
      }
      const fx = M + LT + 3, fy = topo + 3
      if (foto) {
        doc.addImage(foto, 'JPEG', fx + (FW - fw) / 2, fy, fw, fh, undefined, 'MEDIUM')
        doc.setDrawColor(190); doc.rect(fx + (FW - fw) / 2, fy, fw, fh)
      } else {
        doc.setFillColor(245, 246, 249); doc.rect(fx, fy, FW, 12, 'F')
        doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(150)
        doc.text('sem registro fotográfico', fx + FW / 2, fy + 7.5, { align: 'center' })
      }
      y = topo + corpo + 6
    }
  }

  if (!analisadas) { secao(`${++n}. Equipamentos analisados`); paragrafo('Nenhum equipamento foi analisado neste pedido.') }

  // ---------------- Conclusão ----------------
  n++
  secao(`${n}. Conclusão`)
  let conclusao = `Dos ${pl(analisadas, 'equipamento analisado', 'equipamentos analisados')}, ` +
    `${pl(boas.length, 'não apresentou', 'não apresentaram')} anomalia e ${boas.length === 1 ? 'está apto' : 'estão aptos'} para uso`
  if (!boas.length) conclusao = `Dos ${pl(analisadas, 'equipamento analisado', 'equipamentos analisados')}, nenhum ficou sem anomalia`
  if (ruins.length) conclusao += `, e ${pl(ruins.length, 'apresentou', 'apresentaram')} anomalia, conforme o diagnóstico descrito neste laudo`
  conclusao += '.'
  if (naoRecebidas.length) conclusao += ` ${pl(naoRecebidas.length, 'equipamento previsto', 'equipamentos previstos')} no pedido não ${naoRecebidas.length === 1 ? 'foi recebido' : 'foram recebidos'} pelo laboratório e, portanto, não ${naoRecebidas.length === 1 ? 'foi analisado' : 'foram analisados'}.`
  conclusao += ' Este laudo refere-se exclusivamente aos equipamentos e às condições verificadas na data da análise.'
  paragrafo(conclusao)

  // ---------------- Assinatura ----------------
  garantir(30)
  y += 12
  const cx = W / 2
  doc.setDrawColor(120); doc.setLineWidth(0.3); doc.line(cx - 45, y, cx + 45, y)
  doc.setFont('helvetica', 'bold'); doc.setFontSize(10.5); doc.setTextColor(...TEXTO)
  doc.text(analista || 'Laboratório', cx, y + 5, { align: 'center' })
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...CINZA)
  doc.text('Analista responsável · Laboratório de Análise Técnica', cx, y + 10, { align: 'center' })
  doc.text(`Santos e Zanon · Tecnologia e Rastreamento · ${fmtData(dataAnalise)}`, cx, y + 14.5, { align: 'center' })

  // ---------------- Rodapé ----------------
  const total = doc.getNumberOfPages()
  for (let i = 1; i <= total; i++) {
    doc.setPage(i)
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(130)
    doc.text(`Santos e Zanon · Tecnologia e Rastreamento · ${pedido.numero}${interno ? ' · USO INTERNO' : ''} · emitido em ${fmtData(new Date())}`, M, 297 - 9)
    doc.text(`Página ${i} de ${total}`, W - M, 297 - 9, { align: 'right' })
  }
  return doc.output('blob')
}
