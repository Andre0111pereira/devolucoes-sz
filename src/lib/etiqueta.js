// Etiquetas do lote de triagem para a impressora Zebra (100 x 150 mm, 10 x 15 cm):
//  1ª página: etiqueta da caixa — logotipo, número do lote, QR code, modelo, origem, total e data da triagem;
//  2ª página em diante: etiqueta só com os IDs, em letra grande (30 por etiqueta).
// Imprimir em "Tamanho real" (100%), com a Zebra configurada para 100 x 150 mm.
import { jsPDF } from 'jspdf'
import qrcode from 'qrcode-generator'
import { fmtData } from './regras.js'

const L = 100, A = 150, M = 5
export const ORIGEM_TRIAGEM = 'Mapeamento interno'
const IDS_POR_ETIQUETA = 30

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

function cabecalhoLogo(doc, logo, altura) {
  if (logo) {
    const w = Math.min(L - 2 * M, (logo.w / logo.h) * altura)
    const h = (logo.h / logo.w) * w
    doc.addImage(logo.url, 'PNG', (L - w) / 2, M, w, h)
    return M + h
  }
  doc.setFont('helvetica', 'bold'); doc.setFontSize(20)
  doc.text('Santos & Zanon', L / 2, M + 9, { align: 'center' })
  return M + 12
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

function paginaLote(doc, logo, lote, pecas) {
  doc.setTextColor(0, 0, 0); doc.setDrawColor(0, 0, 0)
  let y = cabecalhoLogo(doc, logo, 17) + 2.5
  doc.setLineWidth(0.7); doc.line(M, y, L - M, y); y += 6

  doc.setFont('helvetica', 'bold'); doc.setFontSize(11)
  doc.text('LOTE DE TRIAGEM', L / 2, y, { align: 'center' }); y += 10.5
  textoCabendo(doc, lote.numero, L / 2, y, L - 2 * M, 34, { align: 'center' }); y += 4

  const lado = 44
  desenharQr(doc, lote.numero, (L - lado) / 2, y, lado); y += lado + 3

  // modelo em destaque
  const modelos = modelosDe(pecas)
  doc.setLineWidth(0.8); doc.roundedRect(M, y, L - 2 * M, 19, 2, 2)
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.text('MODELO', M + 3, y + 5)
  doc.setFont('helvetica', 'bold')
  textoCabendo(doc, modelos.join(' / ') || '—', L / 2, y + 15, L - 2 * M - 6, 28, { align: 'center' })
  y += 19 + 7.5

  const linha = (rot, val, tam = 14) => {
    doc.setFont('helvetica', 'normal'); doc.setFontSize(11); doc.text(rot, M, y)
    doc.setFont('helvetica', 'bold'); doc.setFontSize(tam); doc.text(String(val), L - M, y, { align: 'right' })
    doc.setLineWidth(0.2); doc.line(M, y + 2.2, L - M, y + 2.2)
    y += 8
  }
  linha('Origem', ORIGEM_TRIAGEM)
  linha('Total de peças', String(pecas.length), 18)
  linha('Data da triagem', dataTriagem(lote))
  if (lote.observacao) linha('Local', String(lote.observacao).slice(0, 28), 11)
}

function paginasIds(doc, lote, pecas) {
  const ids = [...pecas].map((p) => p.serial).sort()
  const modelos = modelosDe(pecas).join(' / ')
  const folhas = Math.max(1, Math.ceil(ids.length / IDS_POR_ETIQUETA))
  for (let f = 0; f < folhas; f++) {
    doc.addPage([L, A], 'portrait')
    doc.setTextColor(0, 0, 0); doc.setDrawColor(0, 0, 0)
    // cabeçalho: lote + modelo + QR pequeno
    const q = 22
    desenharQr(doc, lote.numero, L - M - q, M, q)
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.text('IDs DO LOTE', M, M + 4)
    doc.setFont('helvetica', 'bold'); textoCabendo(doc, lote.numero, M, M + 12, L - 3 * M - q, 20)
    doc.setFontSize(12); doc.text(`${modelos} · ${ids.length} peças`, M, M + 18.5)
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9)
    doc.text(`Triagem ${dataTriagem(lote)}${folhas > 1 ? ` · etiqueta ${f + 1}/${folhas}` : ''}`, M, M + 23.5)
    let y0 = M + q + 3
    doc.setLineWidth(0.7); doc.line(M, y0, L - M, y0); y0 += 2

    // IDs em 2 colunas, letra grande
    const parte = ids.slice(f * IDS_POR_ETIQUETA, (f + 1) * IDS_POR_ETIQUETA)
    const linhas = 15, alt = (A - M - y0 - 6) / linhas
    const col = (L - 2 * M) / 2
    parte.forEach((s, i) => {
      const c = Math.floor(i / linhas), r = i % linhas
      const x = M + c * col, yy = y0 + r * alt + alt * 0.72
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8)
      doc.text(String(f * IDS_POR_ETIQUETA + i + 1).padStart(2, '0'), x + (c ? 2 : 0), yy)
      doc.setFont('courier', 'bold')
      textoCabendo(doc, s, x + (c ? 8 : 6), yy, col - 10, 15)
      if (r < linhas - 1) { doc.setLineWidth(0.1); doc.line(x + (c ? 2 : 0), y0 + (r + 1) * alt, x + col - (c ? 0 : 2), y0 + (r + 1) * alt) }
    })
    doc.setLineWidth(0.3); doc.line(L / 2, y0, L / 2, A - M - 5)
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8)
    doc.text(`Santos & Zanon · ${ORIGEM_TRIAGEM}`, L / 2, A - M, { align: 'center' })
  }
}

// lote: { numero, observacao, data_chegada, concluido_em, criado_em }, pecas: [{ serial, modelo }]
// Um PDF só: etiqueta da caixa + etiqueta(s) de IDs, para sair tudo numa impressão na Zebra.
export async function gerarEtiquetaLote({ lote, pecas }) {
  const logo = await logoPB()
  const doc = new jsPDF({ unit: 'mm', format: [L, A] })
  paginaLote(doc, logo, lote, pecas)
  paginasIds(doc, lote, pecas)
  return doc.output('blob')
}
