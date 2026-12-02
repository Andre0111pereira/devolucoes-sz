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
// interno = false → versão para o cliente: parecer, resumo e uma ficha por equipamento (relato, análise,
//                    resultado, descrição técnica, última comunicação e fotos).
// interno = true  → mesma coisa + decisão do Suporte e destino final de cada peça.
// fotos = { [id da peça]: [urls] }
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
    ` Cada equipamento foi identificado pelo seu ID e analisado individualmente, com os testes de funcionamento ` +
    `previstos no procedimento do laboratório. O resultado de cada um está descrito na sua própria ficha.`)

  // ---------------- 2. Resumo ----------------
  const analisadasLista = pecas.filter((p) => p.status === 'Boa' || p.status === 'Ruim').sort((a, b) => a.serial.localeCompare(b.serial))
  let n = 1
  if (analisadasLista.length) {
    n++
    secao(`${n}. Resumo dos equipamentos analisados (${analisadasLista.length})`)
    const cols = [
      { t: 'Nº', w: 12, v: (p, i) => String(i + 1) },
      { t: 'ID', w: 34, v: (p) => p.serial },
      { t: 'Modelo', w: 28, v: (p) => p.modelo },
      { t: 'Resultado', w: L - 74, v: (p) => (p.status === 'Boa' ? 'Sem anomalia · apto para uso' : `Com anomalia · ${semPonto(p.problema) || 'ver ficha'}`) },
    ]
    const cabecalho = () => {
      doc.setFillColor(...AZUL); doc.rect(M, y, L, 7, 'F')
      doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5); doc.setTextColor(255)
      let x = M
      for (const c of cols) { doc.text(c.t, x + 2, y + 4.8); x += c.w }
      y += 7
    }
    garantir(20); cabecalho()
    analisadasLista.forEach((p, i) => {
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8.8)
      const txt = cols.map((c) => doc.splitTextToSize(c.v(p, i), c.w - 4))
      const h = Math.max(...txt.map((t) => t.length)) * 3.9 + 3
      if (y + h > BASE) { doc.addPage(); y = M; cabecalho(); doc.setFont('helvetica', 'normal'); doc.setFontSize(8.8) }
      if (i % 2) { doc.setFillColor(247, 248, 251); doc.rect(M, y, L, h, 'F') }
      let x = M
      cols.forEach((c, k) => {
        doc.setTextColor(...(k === 3 ? (p.status === 'Boa' ? [24, 120, 70] : [180, 40, 40]) : TEXTO))
        doc.setFont('helvetica', k === 3 ? 'bold' : 'normal')
        doc.text(txt[k], x + 2, y + 4.3)
        x += c.w
      })
      doc.setDrawColor(220); doc.setLineWidth(0.2); doc.line(M, y + h, W - M, y + h)
      y += h
    })
    y += 4
  }

  // ---------------- 3. Análise individual ----------------
  // monta os textos da ficha de um equipamento e mede a altura (para não separar título e primeira ficha)
  const fichaDe = (p) => {
      const boa = p.status === 'Boa'
      const rep = semPonto(p.problema_reportado || pedido.problema_reportado)
      const ult = p.ultima_comunicacao ? fmtDataHora(p.ultima_comunicacao) : null
      const analise =
        `O equipamento ID ${p.serial} (${p.modelo}) foi submetido aos testes de funcionamento previstos no procedimento do laboratório` +
        (rep ? `, considerando o problema reportado pelo cliente ("${rep}")` : '') + '. ' +
        (boa
          ? 'Não foi identificada nenhuma anomalia neste equipamento: ele apresentou funcionamento normal durante os testes.'
          : `Após a análise técnica, foi identificada a seguinte anomalia neste equipamento: ${semPonto(p.problema) || 'não descrita'}.`) +
        (ult ? ` A última comunicação registrada deste equipamento ocorreu em ${ult}.` : '')
      const blocos = [
        ['PROBLEMA REPORTADO PELO CLIENTE', rep || 'Não informado', 'normal'],
        ['ANÁLISE REALIZADA', analise, 'normal'],
        ['RESULTADO', boa ? 'Sem anomalia. Equipamento apto para uso.' : `Com anomalia: ${semPonto(p.problema) || '—'}.`, 'bold'],
        ...(p.parecer ? [['DESCRIÇÃO TÉCNICA', p.parecer, 'normal']] : []),
        ['ÚLTIMA COMUNICAÇÃO', ult || 'Não informada', 'normal'],
        ...(interno ? [
          ['DECISÃO DO SUPORTE COM O CLIENTE', p.tratativa || 'Ainda não registrada', 'normal'],
          ['DESTINO FINAL', [p.destino_final || p.destinacao, p.deposito ? `Depósito: ${p.deposito}` : ''].filter(Boolean).join(' · ') || 'Ainda não definido', 'normal'],
        ] : []),
      ].map(([rot, val, peso]) => { doc.setFont('helvetica', peso); doc.setFontSize(9.5); return [rot, doc.splitTextToSize(String(val), L - 8), peso] })
      const corpo = blocos.reduce((h, [, linhas]) => h + 4.6 + linhas.length * 4.3 + 3, 0) + 3
      return { boa, blocos, corpo }
  }
  if (analisadasLista.length) {
    n++
    if (y + 30 + fichaDe(analisadasLista[0]).corpo + 8 > BASE) { doc.addPage(); y = M }
    secao(`${n}. Análise individual dos equipamentos`)
    paragrafo('Cada equipamento foi analisado separadamente. A seguir estão o relato do cliente, a análise realizada, o resultado ' +
      'e as observações técnicas de cada um, com o registro fotográfico quando houver.')
    let k = 0
    for (const p of analisadasLista) {
      k++
      const { boa, blocos, corpo } = fichaDe(p)
      if (y + 8 + corpo > BASE) { doc.addPage(); y = M }
      doc.setFillColor(...AZUL); doc.rect(M, y, L, 8, 'F')
      doc.setTextColor(255); doc.setFont('helvetica', 'bold'); doc.setFontSize(10)
      doc.text(`${k}.  ID ${p.serial}  ·  ${p.modelo}`, M + 3, y + 5.5)
      const selo = boa ? 'SEM ANOMALIA' : 'COM ANOMALIA'
      doc.setFontSize(8.5)
      const sw = doc.getTextWidth(selo) + 6
      doc.setFillColor(...(boa ? [34, 150, 90] : [200, 55, 55])); doc.roundedRect(W - M - sw - 2, y + 1.6, sw, 4.8, 1.2, 1.2, 'F')
      doc.setTextColor(255); doc.text(selo, W - M - 2 - sw / 2, y + 5, { align: 'center' })
      const topo = y + 8
      doc.setDrawColor(210); doc.setLineWidth(0.3); doc.rect(M, topo, L, corpo)
      let ty = topo + 6
      for (const [rot, linhas, peso] of blocos) {
        doc.setFont('helvetica', 'normal'); doc.setFontSize(7.6); doc.setTextColor(...CINZA); doc.text(rot, M + 4, ty)
        doc.setFont('helvetica', peso); doc.setFontSize(9.5); doc.setTextColor(...(rot === 'RESULTADO' ? (boa ? [24, 120, 70] : [180, 40, 40]) : TEXTO))
        doc.text(linhas, M + 4, ty + 4.6)
        ty += 4.6 + linhas.length * 4.3 + 3
      }
      y = topo + corpo + 4

      // registro fotográfico: uma foto grande, ou duas por linha
      const urls = fotos[p.id] || []
      const imgs = []
      for (const u of urls) {
        const d = await paraDataUrl(u).catch(() => null)
        if (d) imgs.push({ d, dim: await tamanhoImagem(d) })
      }
      if (imgs.length) {
        const umaSo = imgs.length === 1
        const CW = umaSo ? 130 : (L - 6) / 2, CH = umaSo ? 95 : 70
        garantir(8 + CH)
        doc.setFont('helvetica', 'normal'); doc.setFontSize(7.6); doc.setTextColor(...CINZA)
        doc.text(`REGISTRO FOTOGRÁFICO · ID ${p.serial} (${imgs.length} ${imgs.length === 1 ? 'foto' : 'fotos'})`, M, y + 3)
        y += 5
        for (let i = 0; i < imgs.length; i += umaSo ? 1 : 2) {
          garantir(CH + 3)
          imgs.slice(i, i + (umaSo ? 1 : 2)).forEach((im, j) => {
            const e = im.dim ? Math.min(CW / im.dim.w, CH / im.dim.h) : 1
            const fw = im.dim ? im.dim.w * e : CW, fh = im.dim ? im.dim.h * e : CH
            const cx = umaSo ? M + (L - CW) / 2 : M + j * (CW + 6)
            const fx = cx + (CW - fw) / 2
            doc.addImage(im.d, 'JPEG', fx, y, fw, fh, undefined, 'MEDIUM')
            doc.setDrawColor(190); doc.rect(fx, y, fw, fh)
          })
          y += CH + 3
        }
        y += 3
      } else if (!boa) {
        doc.setFont('helvetica', 'italic'); doc.setFontSize(8.5); doc.setTextColor(150)
        doc.text('Sem registro fotográfico para este equipamento.', M, y + 2)
        y += 6
      }
      y += 2
    }
  }

  if (!analisadas) { secao(`${++n}. Equipamentos analisados`); paragrafo('Nenhum equipamento foi analisado neste pedido.') }

  // ---------------- Conclusão ----------------
  n++
  secao(`${n}. Conclusão`)
  let conclusao = `Dos ${pl(analisadas, 'equipamento analisado', 'equipamentos analisados')}, ` +
    `${pl(boas.length, 'não apresentou', 'não apresentaram')} anomalia e ${boas.length === 1 ? 'está apto' : 'estão aptos'} para uso`
  if (!boas.length) conclusao = `Dos ${pl(analisadas, 'equipamento analisado', 'equipamentos analisados')}, nenhum ficou sem anomalia`
  if (ruins.length) conclusao += `, e ${pl(ruins.length, 'apresentou', 'apresentaram')} anomalia, conforme a ficha individual de cada equipamento`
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
