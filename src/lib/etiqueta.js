// Etiquetas do lote de triagem para a Zebra ZD230 (etiqueta 104 x 50,8 mm, deitada):
//  1ª: etiqueta da caixa — QR code, logotipo, número do lote, modelo, origem, total e data da triagem;
//  depois: etiquetas só com os IDs, em letra grande (10 por etiqueta: 3 etiquetas para um lote de 30).
// Imprimir em "Tamanho real" (100%).
import { jsPDF } from 'jspdf'
import qrcode from 'qrcode-generator'
import { fmtData } from './regras.js'

const L = 104, A = 50.8, M = 3 // etiqueta da Zebra ZD230: 104 x 50,8 mm (4 x 2 pol.), deitada
export const ORIGEM_TRIAGEM = 'Mapeamento interno'
const IDS_POR_ETIQUETA = 10

// QR code desenhado em quadradinhos pretos (nítido na térmica, sem imagem)
function desenharQr(doc, texto, x, y, lado) {
  const q = qrcode(0, 'M')
  q.addData(String(texto)); q.make()
  const n = q.getModuleCount()
  const m = lado / n
  doc.setFillColor(0, 0, 0)
  for (let r = 0; r < n; r++) {
    let c = 0
    while (c < n) {
      if (!q.isDark(r, c)) { c++; continue }
      let f = c
      while (f + 1 < n && q.isDark(r, f + 1)) f++
      doc.rect(x + c * m, y + r * m, (f - c + 1) * m + 0.02, m + 0.02, 'F')
      c = f + 1
    }
  }
}

// Logotipo horizontal em preto e branco (a térmica não imprime cor), sem as bordas brancas.
let logoCache = null
async function logoPB() {
  if (logoCache) return logoCache
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = new URL('logo-horizontal.png', document.baseURI).href })
    const c = document.createElement('canvas')
    c.width = img.width; c.height = img.height
    const ctx = c.getContext('2d')
    ctx.drawImage(img, 0, 0)
    const d = ctx.getImageData(0, 0, c.width, c.height)
    let x0 = c.width, y0 = c.height, x1 = 0, y1 = 0
    for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
      const i = (y * c.width + x) * 4
      const lum = 0.3 * d.data[i] + 0.59 * d.data[i + 1] + 0.11 * d.data[i + 2]
      const v = lum < 170 ? 0 : 255
      d.data[i] = d.data[i + 1] = d.data[i + 2] = v
      if (!v) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y }
    }
    ctx.putImageData(d, 0, 0)
    if (x1 <= x0) return null
    const o = document.createElement('canvas')
    o.width = x1 - x0 + 1; o.height = y1 - y0 + 1
    const octx = o.getContext('2d')
    octx.fillStyle = '#fff'; octx.fillRect(0, 0, o.width, o.height)
    octx.drawImage(c, x0, y0, o.width, o.height, 0, 0, o.width, o.height)
    logoCache = { url: o.toDataURL('image/png'), w: o.width, h: o.height }
  } catch { logoCache = null }
  return logoCache
}

const modelosDe = (pecas) => {
  const t = {}
  for (const p of pecas) t[p.modelo || '—'] = (t[p.modelo || '—'] || 0) + 1
  return Object.entries(t).sort((a, b) => b[1] - a[1]).map(([m]) => m)
}
const dataTriagem = (lote) => fmtData(lote.data_chegada || lote.concluido_em || lote.criado_em)

// Ajusta o tamanho da fonte para o texto caber na largura
function textoCabendo(doc, texto, x, y, largura, tamMax, opts = {}) {
  let t = tamMax
  doc.setFontSize(t)
  while (t > 8 && doc.getTextWidth(texto) > largura) { t -= 1; doc.setFontSize(t) }
  doc.text(texto, x, y, opts)
}

// Logotipo dentro de uma caixa (x, y, largura máx., altura máx.)
function logoEm(doc, logo, x, y, wMax, hMax) {
  if (!logo) { doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.text('Santos & Zanon', x, y + 5); return 7 }
  let h = hMax, w = (logo.w / logo.h) * h
  if (w > wMax) { w = wMax; h = (logo.h / logo.w) * w }
  doc.addImage(logo.url, 'PNG', x, y, w, h)
  return h
}

// Etiqueta da caixa (deitada): QR à esquerda; logotipo, lote, modelo, origem, total e data à direita.
function paginaLote(doc, logo, lote, pecas) {
  doc.setTextColor(0, 0, 0); doc.setDrawColor(0, 0, 0)
  const q = A - 2 * M
  desenharQr(doc, lote.numero, M, M, q)
  const x = M + q + 3.5, w = L - x - M
  let y = M + logoEm(doc, logo, x, M, w, 9.5) + 1.8
  doc.setLineWidth(0.5); doc.line(x, y, L - M, y); y += 4.2
  doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.text('LOTE DE TRIAGEM', x, y); y += 6.2
  doc.setFont('helvetica', 'bold'); textoCabendo(doc, lote.numero, x, y, w, 21); y += 7.8
  textoCabendo(doc, modelosDe(pecas).join(' / ') || '—', x, y, w, 20); y += 2.6
  doc.setLineWidth(0.3); doc.line(x, y, L - M, y); y += 3.8
  const info = (rot, val) => {
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.text(rot, x, y)
    doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.text(String(val), L - M, y, { align: 'right' })
    y += 4.1
  }
  info('Origem', ORIGEM_TRIAGEM)
  info('Total de peças', pecas.length)
  info('Data da triagem', dataTriagem(lote))
}

// Etiquetas de IDs: 10 por etiqueta (2 colunas x 5), em letra grande.
function paginasIds(doc, lote, pecas) {
  const ids = [...pecas].map((p) => p.serial).sort()
  const modelos = modelosDe(pecas).join(' / ')
  const folhas = Math.max(1, Math.ceil(ids.length / IDS_POR_ETIQUETA))
  for (let f = 0; f < folhas; f++) {
    doc.addPage([L, A], 'landscape')
    doc.setTextColor(0, 0, 0); doc.setDrawColor(0, 0, 0)
    // faixa de cima: lote · modelo · data · etiqueta n/N
    doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.text(lote.numero, M, M + 3.6)
    const lw = doc.getTextWidth(lote.numero)
    doc.setFontSize(9.5); doc.text(modelos, M + lw + 3, M + 3.6)
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5)
    doc.text(`${dataTriagem(lote)} · IDs ${f + 1}/${folhas}`, L - M, M + 3.6, { align: 'right' })
    let y0 = M + 5.5
    doc.setLineWidth(0.5); doc.line(M, y0, L - M, y0); y0 += 0.5

    const parte = ids.slice(f * IDS_POR_ETIQUETA, (f + 1) * IDS_POR_ETIQUETA)
    const linhas = 5, alt = (A - M - y0) / linhas
    const col = (L - 2 * M) / 2
    parte.forEach((s, i) => {
      const c = Math.floor(i / linhas), r = i % linhas
      const x = M + c * col + (c ? 2 : 0), yy = y0 + r * alt + alt * 0.78
      doc.setFont('helvetica', 'normal'); doc.setFontSize(7)
      doc.text(String(f * IDS_POR_ETIQUETA + i + 1).padStart(2, '0'), x, yy)
      doc.setFont('courier', 'bold')
      textoCabendo(doc, s, x + 4.5, yy, col - 8, 17)
      if (r < linhas - 1) { doc.setLineWidth(0.1); doc.line(x, y0 + (r + 1) * alt, x + col - 3, y0 + (r + 1) * alt) }
    })
    doc.setLineWidth(0.3); doc.line(L / 2 + 0.5, y0 + 0.5, L / 2 + 0.5, A - M)
  }
}

// lote: { numero, observacao, data_chegada, concluido_em, criado_em }, pecas: [{ serial, modelo }]
// Um PDF só: etiqueta da caixa + etiquetas de IDs, para sair tudo numa impressão na Zebra.
export async function gerarEtiquetaLote({ lote, pecas }) {
  const logo = await logoPB()
  const doc = new jsPDF({ unit: 'mm', format: [L, A], orientation: 'landscape' })
  paginaLote(doc, logo, lote, pecas)
  paginasIds(doc, lote, pecas)
  return doc.output('blob')
}
