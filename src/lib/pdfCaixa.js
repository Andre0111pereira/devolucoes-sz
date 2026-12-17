// PDF da caixa (tela Consultar caixa): logotipo, tipo e número da caixa, QR code do número,
// modelo/chip, situação, totais e a lista numerada de IDs que ainda estão na caixa.
import { jsPDF } from 'jspdf'
import qrcode from 'qrcode-generator'
import { logoRecortado } from './laudo.js'

// Desenha o QR code com quadradinhos (vetor, sai nítido na impressão).
function desenharQr(doc, texto, x, y, tam) {
  const q = qrcode(0, 'M')
  q.addData(texto)
  q.make()
  const n = q.getModuleCount()
  const m = tam / (n + 2) // 1 módulo de margem em volta
  doc.setFillColor(255, 255, 255); doc.rect(x, y, tam, tam, 'F')
  doc.setFillColor(0, 0, 0)
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) doc.rect(x + (c + 1) * m, y + (r + 1) * m, m + 0.02, m + 0.02, 'F')
}

// caixa: { numero, titulo, modelo, chip, situacao, cliente, quando, ainda: [peças], sairam: [peças] }
// extras: { pedidoDe(p) → número do pedido, situacaoDe(p) → texto, usuario, fmtDataHora }
export async function gerarPdfCaixa(caixa, { pedidoDe, situacaoDe, usuario, fmtDataHora }) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const W = 210, H = 297, M = 14
  let y = M

  try {
    const logo = await logoRecortado()
    const h = 14, w = (logo.w / logo.h) * h
    doc.addImage(logo.url, logo.fmt || 'PNG', M, y, w, h)
  } catch { /* sem logotipo: segue sem */ }

  // QR code do número da caixa (o mesmo da etiqueta), no canto direito
  const qs = 38
  desenharQr(doc, caixa.numero, W - M - qs, y - 2, qs)
  doc.setFontSize(8); doc.setTextColor(90)
  doc.text(caixa.numero, W - M - qs / 2, y + qs, { align: 'center' })

  y += 22
  doc.setTextColor(0)
  doc.setFont('helvetica', 'bold'); doc.setFontSize(13)
  doc.text(String(caixa.titulo || 'Caixa').toUpperCase(), M, y)
  y += 11
  doc.setFontSize(28)
  doc.text(caixa.numero, M, y)
  y += 9
  doc.setFont('helvetica', 'normal'); doc.setFontSize(11)
  const linhas = [
    caixa.modelo ? `Modelo: ${caixa.modelo}${caixa.chip ? ' · ' + caixa.chip : ''}` : null,
    caixa.cliente ? `Cliente: ${caixa.cliente}` : null,
    caixa.situacao ? `Situação: ${caixa.situacao}` : null,
    caixa.quando ? `Data: ${fmtDataHora(caixa.quando)}` : null,
  ].filter(Boolean)
  linhas.forEach((l) => { doc.text(l, M, y); y += 5.5 })
  y = Math.max(y, M + qs + 6) + 2

  // Totais em destaque
  const totais = [['Peças na caixa', caixa.ainda.length]]
  if (caixa.sairam.length) totais.push(['Já saíram', caixa.sairam.length])
  const bw = (W - 2 * M - (totais.length - 1) * 4) / totais.length
  totais.forEach(([rot, v], i) => {
    const x = M + i * (bw + 4)
    doc.setDrawColor(180); doc.setLineWidth(0.3); doc.roundedRect(x, y, bw, 16, 2, 2)
    doc.setFontSize(8.5); doc.setTextColor(90); doc.text(rot.toUpperCase(), x + 3, y + 5)
    doc.setFont('helvetica', 'bold'); doc.setFontSize(16); doc.setTextColor(0); doc.text(String(v), x + 3, y + 13)
    doc.setFont('helvetica', 'normal')
  })
  y += 22

  // Lista de IDs
  const cols = [{ t: '#', w: 10 }, { t: 'ID', w: 48 }, { t: 'Modelo', w: 28 }, { t: 'Situação', w: 52 }, { t: 'Pedido', w: 44 }]
  const cabecalho = () => {
    doc.setFillColor(28, 43, 74); doc.rect(M, y, W - 2 * M, 7, 'F')
    doc.setTextColor(255); doc.setFont('helvetica', 'bold'); doc.setFontSize(9)
    let x = M + 2
    cols.forEach((c) => { doc.text(c.t, x, y + 4.8); x += c.w })
    doc.setTextColor(0); doc.setFont('helvetica', 'normal')
    y += 7
  }
  cabecalho()
  const lista = caixa.ainda.slice().sort((a, b) => a.serial.localeCompare(b.serial))
  const lh = 6.2
  lista.forEach((p, i) => {
    if (y + lh > H - 16) { doc.addPage(); y = M; doc.setFontSize(10); doc.setFont('helvetica', 'bold'); doc.text(`${caixa.numero} (continuação)`, M, y + 4); doc.setFont('helvetica', 'normal'); y += 9; cabecalho() }
    if (i % 2) { doc.setFillColor(243, 245, 249); doc.rect(M, y, W - 2 * M, lh, 'F') }
    const vals = [String(i + 1), p.serial, p.modelo || '—', situacaoDe(p), pedidoDe(p) || '—']
    let x = M + 2
    vals.forEach((v, k) => {
      doc.setFont(k === 1 ? 'courier' : 'helvetica', k === 1 ? 'bold' : 'normal'); doc.setFontSize(k === 1 ? 10.5 : 9)
      doc.text(doc.splitTextToSize(String(v), cols[k].w - 2)[0], x, y + 4.3); x += cols[k].w
    })
    y += lh
  })
  if (!lista.length) { doc.setFontSize(10); doc.text('Nenhuma peça nesta caixa agora.', M, y + 6); y += 10 }

  // Rodapé em todas as páginas
  const total = doc.getNumberOfPages()
  for (let pg = 1; pg <= total; pg++) {
    doc.setPage(pg)
    doc.setFontSize(8); doc.setTextColor(120); doc.setFont('helvetica', 'normal')
    doc.text(`Santos e Zanon · ${caixa.numero} · gerado em ${fmtDataHora(new Date().toISOString())}${usuario ? ' por ' + usuario : ''}`, M, H - 8)
    doc.text(`Página ${pg} de ${total}`, W - M, H - 8, { align: 'right' })
  }
  return doc.output('blob')
}
