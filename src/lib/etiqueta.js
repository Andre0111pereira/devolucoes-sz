// Etiqueta do lote de triagem (100 x 150 mm, impressora térmica ou folha A4 recortada):
// número do lote em letras grandes, código de barras do número, quantidade, modelos e os IDs.
import { jsPDF } from 'jspdf'
import { fmtDataHora } from './regras.js'

// ---- Código de barras Code 128 (conjunto B: letras, números e "-") ----
const PADROES = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
]
export function barrasCode128(texto) {
  const codigos = [104] // Start B
  for (const ch of String(texto)) {
    const c = ch.charCodeAt(0) - 32
    if (c < 0 || c > 94) throw new Error('Caractere inválido no código de barras: ' + ch)
    codigos.push(c)
  }
  let soma = codigos[0]
  for (let i = 1; i < codigos.length; i++) soma += codigos[i] * i
  codigos.push(soma % 103, 106) // verificador + Stop
  return codigos.map((c) => PADROES[c]).join('') // larguras alternando barra/espaço
}

function desenharBarras(doc, texto, x, y, largura, altura) {
  const larguras = barrasCode128(texto).split('').map(Number)
  const total = larguras.reduce((a, b) => a + b, 0) + 20 // 10 módulos de margem de cada lado
  const m = largura / total
  let cx = x + 10 * m
  larguras.forEach((w, i) => {
    if (i % 2 === 0) doc.rect(cx, y, w * m, altura, 'F')
    cx += w * m
  })
}

// lote: { numero, cliente, observacao, criado_em, concluido_em, criado_por_nome }, pecas: [{ serial, modelo }]
export function gerarEtiquetaLote({ lote, pecas }) {
  const doc = new jsPDF({ unit: 'mm', format: [100, 150] })
  const L = 100, M = 6
  doc.setTextColor(0, 0, 0); doc.setFillColor(0, 0, 0)
  doc.setFont('helvetica', 'bold'); doc.setFontSize(10)
  doc.text('SANTOS E ZANON · TRIAGEM', L / 2, 9, { align: 'center' })
  doc.setLineWidth(0.5); doc.line(M, 12, L - M, 12)
  doc.setFontSize(9); doc.setFont('helvetica', 'normal'); doc.text('LOTE', L / 2, 18, { align: 'center' })
  doc.setFont('helvetica', 'bold'); doc.setFontSize(26); doc.text(lote.numero, L / 2, 28, { align: 'center' })
  desenharBarras(doc, lote.numero, M, 31, L - 2 * M, 16)
  doc.setFontSize(8); doc.setFont('helvetica', 'normal'); doc.text(lote.numero, L / 2, 50.5, { align: 'center' })

  // quantidade em destaque + modelos
  doc.setLineWidth(0.4); doc.roundedRect(M, 53, 30, 20, 1.5, 1.5)
  doc.setFont('helvetica', 'bold'); doc.setFontSize(22); doc.text(String(pecas.length), M + 15, 64, { align: 'center' })
  doc.setFontSize(7); doc.setFont('helvetica', 'normal'); doc.text('PEÇAS', M + 15, 70, { align: 'center' })
  const totais = {}
  for (const p of pecas) totais[p.modelo || '—'] = (totais[p.modelo || '—'] || 0) + 1
  doc.setFontSize(8.5)
  let ty = 57
  doc.setFont('helvetica', 'bold'); doc.text('Modelos', M + 34, ty); ty += 4
  doc.setFont('helvetica', 'normal')
  Object.entries(totais).sort((a, b) => b[1] - a[1]).slice(0, 4).forEach(([m, n]) => { doc.text(`${m}: ${n}`, M + 34, ty); ty += 4 })

  doc.setFontSize(8)
  let iy = 78
  const linhaInfo = (rot, val) => { if (!val) return; doc.setFont('helvetica', 'bold'); doc.text(rot, M, iy); doc.setFont('helvetica', 'normal'); doc.text(String(val).slice(0, 52), M + 22, iy); iy += 4.2 }
  linhaInfo('Cliente:', lote.cliente || 'a identificar')
  linhaInfo('Caixa/obs.:', lote.observacao)
  linhaInfo('Fechado em:', fmtDataHora(lote.concluido_em || lote.criado_em))
  linhaInfo('Por:', lote.criado_por_nome)

  // IDs em 3 colunas
  doc.line(M, iy, L - M, iy); iy += 4
  doc.setFont('courier', 'normal'); doc.setFontSize(7.6)
  const col = (L - 2 * M) / 3
  const ordenadas = [...pecas].map((p) => p.serial).sort()
  ordenadas.forEach((s, i) => {
    const c = i % 3, r = Math.floor(i / 3)
    doc.text(s, M + c * col, iy + r * 3.6)
  })
  doc.setFont('helvetica', 'normal'); doc.setFontSize(6.5)
  doc.text('Próximo passo: o Suporte gera o pedido (tratativa) e o laboratório analisa.', L / 2, 146, { align: 'center' })
  return doc.output('blob')
}
