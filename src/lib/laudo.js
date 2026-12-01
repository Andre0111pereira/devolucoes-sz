// Gera o laudo em PDF (somente peças ruins), com o logotipo da Santos e Zanon.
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

// interno = false → versão para o cliente: problema reportado, problema identificado e foto.
// interno = true  → versão interna: acrescenta destinação e depósito.
export async function gerarLaudoPdf({ pedido, pecas, ruins, fotos, analista, interno = false }) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true })
  const W = 210, M = 14, L = W - 2 * M
  let y = M

  try {
    const logo = await logoRecortado()
    const h = 18, w = (logo.w / logo.h) * h
    doc.addImage(logo.url, logo.fmt || 'PNG', M, y, w, h)
  } catch { doc.setFontSize(14); doc.text('Santos & Zanon', M, y + 8) }

  doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.setTextColor(...AZUL)
  doc.text(interno ? 'LAUDO DE ANÁLISE · INTERNO' : 'LAUDO TÉCNICO DE ANÁLISE', W - M, y + 7, { align: 'right' })
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(90)
  doc.text(pedido.tipo === 'DEV' ? 'Devolução' : 'Assistência técnica', W - M, y + 12.5, { align: 'right' })
  if (interno) doc.text('Documento de uso interno · não enviar ao cliente', W - M, y + 17, { align: 'right' })
  y += 24
  doc.setDrawColor(...AZUL); doc.setLineWidth(0.6); doc.line(M, y, W - M, y)
  y += 6

  // Cabeçalho
  const campos = [
    ['Pedido', pedido.numero], ['Cliente', pedido.cliente],
    ['Data de abertura', fmtDataHora(pedido.criado_em)], ['Data de recebimento', fmtDataHora(pedido.recebido_em)],
    ['Responsável pela análise', analista], ['Emitido em', fmtDataHora(new Date())],
  ]
  if (pedido.chamado) campos.push(['Nº do chamado', pedido.chamado])
  if (pedido.nf_situacao) campos.push(['NF de retorno', pedido.nf_situacao === 'Com NF' ? pedido.nf_numero : pedido.nf_situacao])
  doc.setFontSize(9)
  campos.forEach(([k, v], i) => {
    const x = i % 2 === 0 ? M : W / 2 + 2
    const yy = y + Math.floor(i / 2) * 10
    doc.setTextColor(110); doc.setFont('helvetica', 'normal'); doc.text(k.toUpperCase(), x, yy)
    doc.setTextColor(20); doc.setFont('helvetica', 'bold'); doc.setFontSize(10.5)
    doc.text(doc.splitTextToSize(String(v ?? '—'), W / 2 - M - 4)[0], x, yy + 4.6)
    doc.setFontSize(9)
  })
  y += Math.ceil(campos.length / 2) * 10

  if (pedido.problema_reportado) {
    doc.setTextColor(110); doc.setFont('helvetica', 'normal'); doc.setFontSize(9)
    doc.text('PROBLEMA REPORTADO PELO CLIENTE', M, y)
    doc.setTextColor(20); doc.setFontSize(10)
    const linhas = doc.splitTextToSize(pedido.problema_reportado, L)
    doc.text(linhas, M, y + 4.6)
    y += 4.6 + linhas.length * 4.4 + 3
  }

  const boas = pecas.filter((p) => p.status === 'Boa').length
  const recebidas = pecas.filter((p) => p.status !== 'Esperada').length
  doc.setFillColor(243, 245, 250); doc.roundedRect(M, y, L, 10, 1.5, 1.5, 'F')
  doc.setFont('helvetica', 'normal'); doc.setTextColor(40); doc.setFontSize(9.5)
  doc.text(`Peças esperadas: ${pecas.length}   ·   Recebidas: ${recebidas}   ·   Sem defeito: ${boas}   ·   Com defeito: ${ruins.length}`, M + 4, y + 6.4)
  y += 16

  doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(...AZUL)
  doc.text('Diagnóstico das peças com defeito', M, y)
  y += 4

  if (!ruins.length) {
    doc.setFont('helvetica', 'normal'); doc.setTextColor(60); doc.setFontSize(10)
    doc.text('Nenhuma peça com defeito neste pedido.', M, y + 6)
  } else {
    // Uma ficha por peça: texto à esquerda e foto grande à direita (para verificação).
    const reportado = (p) => p.problema_reportado || pedido.problema_reportado || '—'
    const LT = 74                 // largura da coluna de texto
    const FW = L - LT - 6          // largura máxima da foto (~96 mm)
    const FH = 78                  // altura máxima da foto
    const LIMITE = 297 - M - 10
    let n = 0
    for (const p of ruins) {
      n++
      const foto = fotos[p.id] ? await paraDataUrl(fotos[p.id]).catch(() => null) : null
      const dim = foto ? await tamanhoImagem(foto) : null
      // tamanho da foto mantendo a proporção
      let fw = 0, fh = 0
      if (foto) {
        const k = dim ? Math.min(FW / dim.w, FH / dim.h) : 1
        fw = dim ? dim.w * k : FW; fh = dim ? dim.h * k : FH
      }
      // textos da ficha
      doc.setFontSize(9.5)
      const blocos = [
        ['PROBLEMA REPORTADO PELO CLIENTE', reportado(p), 'normal'],
        ['PROBLEMA IDENTIFICADO', p.problema || '—', 'bold'],
        ...(interno ? [['DESTINAÇÃO', [p.destinacao, p.deposito ? `Depósito: ${p.deposito}` : ''].filter(Boolean).join(' · ') || '—', 'normal']] : []),
      ].map(([rot, val, peso]) => [rot, doc.splitTextToSize(String(val), LT - 4), peso])
      const alturaTexto = blocos.reduce((h, [, linhas]) => h + 4.5 + linhas.length * 4.4 + 3, 0)
      const corpo = Math.max(alturaTexto, foto ? fh : 12) + 6
      const altura = 9 + corpo
      if (y + altura > LIMITE) {
        doc.addPage(); y = M
        doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(...AZUL)
        doc.text('Diagnóstico das peças com defeito (continuação)', M, y + 4); y += 8
      }
      // faixa do título da ficha
      doc.setFillColor(...AZUL); doc.rect(M, y, L, 8, 'F')
      doc.setTextColor(255); doc.setFont('helvetica', 'bold'); doc.setFontSize(10)
      doc.text(`${n}.  ID ${p.serial}`, M + 3, y + 5.5)
      doc.setFont('helvetica', 'normal')
      doc.text(`Modelo ${p.modelo}`, W - M - 3, y + 5.5, { align: 'right' })
      const topo = y + 8
      // moldura
      doc.setDrawColor(210); doc.setLineWidth(0.3); doc.rect(M, topo, L, corpo)
      // textos
      let ty = topo + 6
      for (const [rot, linhas, peso] of blocos) {
        doc.setFont('helvetica', 'normal'); doc.setFontSize(7.8); doc.setTextColor(110)
        doc.text(rot, M + 3, ty)
        doc.setFont('helvetica', peso); doc.setFontSize(9.5); doc.setTextColor(25)
        doc.text(linhas, M + 3, ty + 4.5)
        ty += 4.5 + linhas.length * 4.4 + 3
      }
      // foto grande
      const fx = M + LT + 3, fy = topo + 3
      if (foto) {
        doc.addImage(foto, 'JPEG', fx + (FW - fw) / 2, fy, fw, fh, undefined, 'MEDIUM')
        doc.setDrawColor(190); doc.rect(fx + (FW - fw) / 2, fy, fw, fh)
      } else {
        doc.setFillColor(245, 246, 249); doc.rect(fx, fy, FW, 12, 'F')
        doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(150)
        doc.text('sem foto', fx + FW / 2, fy + 7.5, { align: 'center' })
      }
      y = topo + corpo + 6
    }
  }

  const total = doc.getNumberOfPages()
  for (let i = 1; i <= total; i++) {
    doc.setPage(i)
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(130)
    doc.text(`Santos e Zanon · Tecnologia e Rastreamento · ${pedido.numero}${interno ? ' · USO INTERNO' : ''} · gerado em ${fmtData(new Date())}`, M, 297 - 8)
    doc.text(`Página ${i} de ${total}`, W - M, 297 - 8, { align: 'right' })
  }
  return doc.output('blob')
}
