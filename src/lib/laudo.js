// Gera o laudo técnico em PDF com o logotipo da Santos e Zanon.
import { jsPDF } from 'jspdf'
import { fmtData, fmtDataHora, nomeTratativa } from './regras.js'

const AZUL = [22, 38, 84]

export async function paraDataUrl(url) {
  if (!url) return null
  if (url.startsWith('data:')) return url
  const r = await fetch(url)
  const b = await r.blob()
  return new Promise((res) => { const f = new FileReader(); f.onload = () => res(f.result); f.readAsDataURL(b) })
}

// Recorta as bordas brancas do logotipo para ele ocupar bem o cabeçalho.
export async function logoRecortado() {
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
// Cada equipamento é único: o laudo traz uma ficha por equipamento, sem textos genéricos de lote.
// interno = false → versão para o cliente (relato, diagnóstico, descrição técnica, última comunicação e fotos).
// interno = true  → versão curta (cabe em uma folha por equipamento) + decisão do Suporte e destino final.
// fotos = { [id da peça]: [urls] }
// docBase: monta este laudo no fim de um PDF já começado (laudos individuais juntos para impressão).
export async function gerarLaudoPdf({ pedido, pecas, fotos = {}, fotosReparo = {}, analista, cargo, interno = false, docBase = null }) {
  const doc = docBase || new jsPDF({ unit: 'mm', format: 'a4', compress: true })
  if (docBase?.__usado) doc.addPage()
  if (docBase) docBase.__usado = true
  const primeira = doc.getNumberOfPages()
  const W = 210, M = 16, L = W - 2 * M, BASE = 297 - 16
  const CINZA = [95, 100, 112], TEXTO = [28, 32, 40], VERDE = [24, 120, 70], VERMELHO = [180, 40, 40]
  const C = interno ? 0.82 : 1 // o interno é mais compacto
  const falhas = [] // IDs com foto que não carregou
  let y = M

  const semPonto = (t) => String(t || '').trim().replace(/[.;:\s]+$/, '')
  const garantir = (h) => { if (y + h > BASE) { doc.addPage(); y = M } }
  const secao = (t) => {
    garantir(14)
    y += 1.5
    doc.setFont('helvetica', 'bold'); doc.setFontSize(11 * (interno ? 0.95 : 1)); doc.setTextColor(...AZUL)
    doc.text(t, M, y + 4.5)
    doc.setDrawColor(...AZUL); doc.setLineWidth(0.4); doc.line(M, y + 6.5, W - M, y + 6.5)
    y += 9.5
  }

  // ---------------- Cabeçalho ----------------
  try {
    const logo = await logoRecortado()
    const h = 15, w = (logo.w / logo.h) * h
    doc.addImage(logo.url, logo.fmt || 'PNG', M, y, w, h)
  } catch { doc.setFontSize(14); doc.text('Santos & Zanon', M, y + 8) }
  doc.setFont('helvetica', 'bold'); doc.setFontSize(14.5); doc.setTextColor(...AZUL)
  doc.text(interno ? 'LAUDO DE ANÁLISE · INTERNO' : 'LAUDO TÉCNICO DE ANÁLISE', W - M, y + 6.5, { align: 'right' })
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...CINZA)
  doc.text(pedido.tipo === 'DEV' ? 'Devolução de equipamentos' : 'Assistência técnica', W - M, y + 11.5, { align: 'right' })
  if (interno) doc.text('Uso interno · não enviar ao cliente', W - M, y + 15.5, { align: 'right' })
  y += 20
  doc.setDrawColor(...AZUL); doc.setLineWidth(0.7); doc.line(M, y, W - M, y)
  y += 5.5

  // laudo de uma peça só, com o pedido ainda em análise: vale a data em que a peça foi analisada
  const dataAnalise = pedido.concluido_em || (pecas.length === 1 && pecas[0].analisado_em) || new Date().toISOString()
  const campos = [
    ['Pedido', pedido.numero], ['Cliente', pedido.cliente],
    ['Data de recebimento', fmtDataHora(pedido.recebido_em)], ['Data da análise', fmtData(dataAnalise)],
  ]
  campos.forEach(([k, v], i) => {
    const x = i % 2 === 0 ? M : W / 2 + 2
    const yy = y + Math.floor(i / 2) * 9.5
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7.8); doc.setTextColor(...CINZA); doc.text(k.toUpperCase(), x, yy)
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10.2); doc.setTextColor(...TEXTO)
    doc.text(doc.splitTextToSize(String(v ?? '—'), W / 2 - M - 4)[0], x, yy + 4.4)
  })
  y += Math.ceil(campos.length / 2) * 9.5 + 1

  const lista = pecas.filter((p) => p.status === 'Boa' || p.status === 'Ruim').sort((a, b) => a.serial.localeCompare(b.serial))
  const naoRecebidas = pecas.filter((p) => p.status === 'Esperada')
  const umSo = lista.length === 1
  let n = 0

  // ---------------- Resumo (só quando há mais de um equipamento) ----------------
  if (lista.length > 1 && !interno) { // no interno as fichas já bastam (economiza espaço)
    n++
    secao(`${n}. Resumo dos equipamentos analisados`)
    const cols = [
      { t: 'Nº', w: 14, v: (p, i) => String(i + 1) },
      { t: 'ID', w: 40, v: (p) => p.serial },
      { t: 'Modelo', w: 32, v: (p) => p.modelo },
      { t: 'Resultado', w: L - 86, v: (p) => (p.status === 'Boa' ? 'Sem anomalia' : `Com anomalia: ${semPonto(p.problema) || 'ver ficha'}${p.reparo_resultado === 'Salvou' ? ' · reparado no laboratório' : ''}`) },
    ]
    const cabecalho = () => {
      doc.setFillColor(...AZUL); doc.rect(M, y, L, 6.5, 'F')
      doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5); doc.setTextColor(255)
      let x = M
      for (const c of cols) { doc.text(c.t, x + c.w / 2, y + 4.5, { align: 'center' }); x += c.w }
      y += 6.5
    }
    garantir(16); cabecalho()
    lista.forEach((p, i) => {
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8.8)
      const txt = cols.map((c) => doc.splitTextToSize(c.v(p, i), c.w - 4))
      const h = Math.max(...txt.map((t) => t.length)) * 3.8 + 2.8
      if (y + h > BASE) { doc.addPage(); y = M; cabecalho(); doc.setFont('helvetica', 'normal'); doc.setFontSize(8.8) }
      if (i % 2) { doc.setFillColor(247, 248, 251); doc.rect(M, y, L, h, 'F') }
      let x = M
      cols.forEach((c, k) => {
        doc.setTextColor(...(k === 3 ? (p.status === 'Boa' ? VERDE : VERMELHO) : TEXTO))
        doc.setFont('helvetica', k === 3 ? 'bold' : 'normal')
        doc.text(txt[k], x + c.w / 2, y + 4.1, { align: 'center' })
        x += c.w
      })
      doc.setDrawColor(220); doc.setLineWidth(0.2); doc.line(M, y + h, W - M, y + h)
      y += h
    })
    y += 3
  }

  // ---------------- Ficha de cada equipamento ----------------
  const RW = 33
  const ROT_CURTO = { 'PROBLEMA REPORTADO PELO CLIENTE': 'RELATO DO CLIENTE', 'DIAGNÓSTICO DO LABORATÓRIO': 'DIAGNÓSTICO', 'ÚLTIMA COMUNICAÇÃO': 'ÚLT. COMUNICAÇÃO',
    'TESTES REALIZADOS': 'TESTES', 'CAUSA PROVÁVEL': 'CAUSA', 'REPARO NO LABORATÓRIO': 'REPARO' }
  // fração da largura usada pelo texto quando a ficha tem fotos (as fotos ficam ao lado, dentro da ficha)
  const FR = interno ? 0.6 : 0.56
  const fichaDe = (p) => {
    const boa = p.status === 'Boa'
    const comFotos = (fotos[p.id] || []).length > 0
    const rep = semPonto(p.problema_reportado || pedido.problema_reportado)
    const blocos = [
      ['PROBLEMA REPORTADO PELO CLIENTE', rep || 'Não informado', 'normal', TEXTO],
      ['DIAGNÓSTICO DO LABORATÓRIO', boa
        ? 'Sem anomalia: funcionou normalmente nos testes e está apto para uso.'
        : p.defeitos?.length ? `Com anomalia. Defeito constatado: ${p.defeitos.map(semPonto).join('; ')}.` : `Com anomalia: ${semPonto(p.problema) || 'não descrita'}.`,
        'bold', boa ? VERDE : VERMELHO],
      ...(!boa && p.testes?.length ? [['TESTES REALIZADOS', `${p.testes.join(', ')}.`, 'normal', TEXTO]] : []),
      ...(!boa && p.causa ? [['CAUSA PROVÁVEL', p.causa, 'normal', TEXTO]] : []),
      ...(!boa && p.garantia_cobertura ? [['GARANTIA', p.garantia_cobertura === 'Não coberta' ? `Não coberta${p.garantia_motivo ? `: ${semPonto(p.garantia_motivo)}` : ''}.` : 'Coberta pela garantia.', 'bold', p.garantia_cobertura === 'Coberta' ? VERDE : VERMELHO]] : []),
      ...(p.parecer ? [['DESCRIÇÃO TÉCNICA', p.parecer, 'normal', TEXTO]] : []),
      ...(!boa && p.reparo_resultado === 'Salvou' ? [['REPARO NO LABORATÓRIO', `Reparado${p.reparo_descricao ? `: ${semPonto(p.reparo_descricao)}` : ''}. Apto para uso após o reparo.`, 'bold', VERDE]] : []),
      ['ÚLTIMA COMUNICAÇÃO', p.ultima_comunicacao ? fmtDataHora(p.ultima_comunicacao) : 'Não informada', 'normal', TEXTO],
      ...(interno ? [
        ['DECISÃO DO SUPORTE', nomeTratativa(p.tratativa) || 'Aguardando a tratativa com o cliente', 'normal', TEXTO],
        ['DESTINO FINAL', [p.destino_final || p.destinacao, p.deposito ? `depósito ${p.deposito}` : ''].filter(Boolean).join(' · ') || 'Ainda não definido', 'normal', TEXTO],
      ] : []),
    ].map(([rot, val, peso, cor]) => {
      doc.setFont('helvetica', peso); doc.setFontSize(interno ? 9 : 9.5)
      // interno: rótulo e valor na mesma linha (rótulo numa coluna de RW mm)
      return [interno ? (ROT_CURTO[rot] || rot) : rot, doc.splitTextToSize(String(val), interno ? L * FR - 8 - RW : comFotos ? L * FR - 8 : L - 8), peso, cor]
    })
    const lh = interno ? 3.9 : 4.2
    const corpo = interno
      ? blocos.reduce((h, [, linhas]) => h + linhas.length * lh + 1.9, 0) + 5
      : blocos.reduce((h, [, linhas]) => h + 4.3 + linhas.length * lh + 2.6 * C, 0) + 2.5
    return { boa, blocos, corpo, lh }
  }

  if (lista.length) {
    n++
    const primeira = fichaDe(lista[0])
    if (y + 14 + 8 + primeira.corpo > BASE) { doc.addPage(); y = M }
    secao(umSo ? `${n}. Equipamento analisado` : `${n}. Ficha de cada equipamento`)
    let k = 0
    for (const p of lista) {
      k++
      const { boa, blocos, corpo, lh } = fichaDe(p)
      // fotos carregadas antes, para a ficha e a primeira linha de fotos ficarem na mesma página
      const imgs = []
      const urls = [...(fotos[p.id] || []).map((u) => [u, false]), ...(interno ? (fotosReparo[p.id] || []).map((u) => [u, true]) : [])]
      for (const [u, conserto] of urls) {
        // tenta duas vezes; se a foto não carregar, o laudo sai sem ela e avisa quem abriu
        const d = u ? await paraDataUrl(u).catch(() => paraDataUrl(u)).catch(() => null) : null
        const dim = d ? await tamanhoImagem(d) : null
        if (d && dim) imgs.push({ d, dim, conserto })
        else falhas.push(p.serial)
      }
      const nConserto = imgs.filter((im) => im.conserto).length
      // fotos ao lado do texto, dentro da ficha: uma foto maior quando é só uma (laudo do cliente), senão duas por linha
      const PX = M + L * FR, PW = L * (1 - FR) - 4
      const porLinha = !interno && imgs.length === 1 ? 1 : 2
      const TW = porLinha === 1 ? PW : (PW - 3) / 2, TH = interno ? 27 : porLinha === 1 ? 52 : 34
      const fotosLado = imgs.length ? 7.5 + Math.ceil(imgs.length / porLinha) * (TH + 2) + 1 : 0
      const caixa = Math.max(corpo, fotosLado)
      if (y + 8 + caixa + 3 > BASE && y > M + 30) { doc.addPage(); y = M }
      doc.setFillColor(...AZUL); doc.rect(M, y, L, 7.5, 'F')
      doc.setTextColor(255); doc.setFont('helvetica', 'bold'); doc.setFontSize(10)
      doc.text(`${umSo ? '' : `${k}.  `}ID ${p.serial}  ·  ${p.modelo}`, M + 3, y + 5.2)
      const selo = boa ? 'SEM ANOMALIA' : 'COM ANOMALIA'
      doc.setFontSize(8.3)
      const sw = doc.getTextWidth(selo) + 6
      doc.setFillColor(...(boa ? [34, 150, 90] : [200, 55, 55])); doc.roundedRect(W - M - sw - 2, y + 1.4, sw, 4.7, 1.2, 1.2, 'F')
      doc.setTextColor(255); doc.text(selo, W - M - 2 - sw / 2, y + 4.7, { align: 'center' })
      const topo = y + 7.5
      doc.setDrawColor(210); doc.setLineWidth(0.3); doc.rect(M, topo, L, caixa)
      if (imgs.length) {
        doc.setFont('helvetica', 'normal'); doc.setFontSize(7.4); doc.setTextColor(...CINZA)
        doc.text(interno ? [imgs.length - nConserto ? `FOTOS (${imgs.length - nConserto})` : '', nConserto ? `CONSERTO (${nConserto}, borda verde)` : ''].filter(Boolean).join(' · ') : `REGISTRO FOTOGRÁFICO (${imgs.length})`, PX, topo + 5.5)
        imgs.forEach((im, i) => {
          const e = im.dim ? Math.min(TW / im.dim.w, TH / im.dim.h) : 1
          const fw = im.dim ? im.dim.w * e : TW, fh = im.dim ? im.dim.h * e : TH
          const fx = PX + (i % porLinha) * (TW + 3) + (TW - fw) / 2, fy = topo + 7.5 + Math.floor(i / porLinha) * (TH + 2)
          doc.addImage(im.d, 'JPEG', fx, fy, fw, fh, undefined, 'MEDIUM')
          if (im.conserto) { doc.setDrawColor(...VERDE); doc.setLineWidth(0.8) } else { doc.setDrawColor(190); doc.setLineWidth(0.3) }
          doc.rect(fx, fy, fw, fh); doc.setLineWidth(0.3)
        })
      }
      let ty = topo + 5.5
      for (const [rot, linhas, peso, cor] of blocos) {
        if (interno) {
          doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(...CINZA); doc.text(rot, M + 4, ty)
          doc.setFont('helvetica', peso); doc.setFontSize(9); doc.setTextColor(...cor)
          doc.text(linhas, M + 4 + RW, ty)
          ty += linhas.length * lh + 1.9
          continue
        }
        doc.setFont('helvetica', 'normal'); doc.setFontSize(7.4); doc.setTextColor(...CINZA); doc.text(rot, M + 4, ty)
        doc.setFont('helvetica', peso); doc.setFontSize(9.5); doc.setTextColor(...cor)
        doc.text(linhas, M + 4, ty + 4.3)
        ty += 4.3 + linhas.length * lh + 2.6 * C
      }
      y = topo + caixa + 3

      y += 2
    }
  } else {
    n++
    secao(`${n}. Equipamentos analisados`)
    doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(...TEXTO)
    doc.text('Nenhum equipamento foi analisado neste pedido.', M, y + 3); y += 8
  }

  if (naoRecebidas.length) {
    garantir(10)
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8.8); doc.setTextColor(...CINZA)
    const t = `Não ${naoRecebidas.length === 1 ? 'recebido' : 'recebidos'} pelo laboratório (sem análise): ${naoRecebidas.map((p) => p.serial).join(', ')}.`
    const linhas = doc.splitTextToSize(t, L); doc.text(linhas, M, y + 3); y += linhas.length * 3.8 + 3
  }

  // ---------------- Responsável ----------------
  // nome e cargo de quem assina (Configurações), sem linha para assinar
  garantir(22)
  y += 4
  doc.setFont('helvetica', 'italic'); doc.setFontSize(8); doc.setTextColor(...CINZA)
  doc.text(umSo
    ? `Resultado válido para o equipamento ID ${lista[0].serial}, nas condições verificadas em ${fmtData(dataAnalise)}.`
    : `Resultados válidos para os equipamentos identificados acima, nas condições verificadas em ${fmtData(dataAnalise)}.`, W / 2, y, { align: 'center' })
  y += 6
  // Quem fez a análise (triagem, análise técnica, reparo, validação final), com o nome do cadastro,
  // e o responsável definido em Configurações. Laudos antigos (sem esse registro): só o responsável.
  const CARGO = { laboratorio: 'Analista de laboratório', tecnico: 'Técnico', gestao: 'Gestão' }
  const pessoas = new Map()
  const juntar = (a, papel) => {
    if (!a?.nome) return
    const k = a.nome.trim().toLowerCase()
    const x = pessoas.get(k) || { nome: a.nome.trim(), perfil: a.perfil, papeis: [] }
    if (!x.papeis.includes(papel)) x.papeis.push(papel)
    pessoas.set(k, x)
  }
  for (const p of lista) {
    const as = p.assinaturas || {}
    juntar(as.triagem, 'Triagem')
    juntar(as.analise, as.analise?.perfil === 'tecnico' ? 'Análise técnica' : 'Análise')
    if (p.reparo_resultado === 'Salvou') juntar(as.reparo, 'Reparo')
  }
  juntar(pedido.validado_por, 'Validação final')
  const cols = [...pessoas.values()].map((x) => ({ nome: x.nome, l1: CARGO[x.perfil] || 'Laboratório', l2: x.papeis.join(' · ') }))
  if (!cols.some((c) => c.nome.toLowerCase() === String(analista || '').trim().toLowerCase()))
    cols.push({ nome: analista || 'Laboratório', l1: cargo || 'Analista responsável · Laboratório de Análise Técnica', l2: cols.length ? 'Responsável' : '' })
  const porLinha = Math.min(cols.length, 4)
  for (let i = 0; i < cols.length; i += porLinha) {
    garantir(16)
    const linha = cols.slice(i, i + porLinha), cw = L / linha.length
    linha.forEach((c, j) => {
      const cx = M + cw * j + cw / 2
      doc.setFont('helvetica', 'bold'); doc.setFontSize(10.2); doc.setTextColor(...TEXTO)
      doc.text(doc.splitTextToSize(c.nome, cw - 4)[0], cx, y + 4.8, { align: 'center' })
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8.2); doc.setTextColor(...CINZA)
      doc.text(doc.splitTextToSize(c.l1, cw - 4)[0], cx, y + 9, { align: 'center' })
      if (c.l2) doc.text(doc.splitTextToSize(c.l2, cw - 4)[0], cx, y + 12.6, { align: 'center' })
    })
    y += 16
  }

  // ---------------- Rodapé ----------------
  // numeração própria de cada laudo (no PDF com vários laudos individuais, cada um conta as suas páginas)
  const total = doc.getNumberOfPages()
  const ref = docBase && pecas.length === 1 ? ` · ID ${pecas[0].serial}` : ''
  for (let i = primeira; i <= total; i++) {
    doc.setPage(i)
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(130)
    doc.text(`Santos e Zanon · Tecnologia e Rastreamento · ${pedido.numero}${ref}${interno ? ' · USO INTERNO' : ''} · emitido em ${fmtData(new Date())}`, M, 297 - 8)
    doc.text(`Página ${i - primeira + 1} de ${total - primeira + 1}`, W - M, 297 - 8, { align: 'right' })
  }
  if (docBase) return { falhas }
  const out = doc.output('blob')
  out.fotosFalharam = falhas
  return out
}

// Laudos individuais num PDF só, para imprimir: cada equipamento começa numa folha nova.
export async function gerarLaudosIndividuaisPdf({ pedido, pecas, fotos = {}, analista, cargo }) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true })
  const falhas = []
  for (const p of pecas) falhas.push(...(await gerarLaudoPdf({ pedido, pecas: [p], fotos, analista, cargo, docBase: doc })).falhas)
  const out = doc.output('blob')
  out.fotosFalharam = falhas
  return out
}
