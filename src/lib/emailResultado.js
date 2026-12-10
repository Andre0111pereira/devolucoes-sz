// E-mail "Resultado de Análise" enviado quando o Laboratório conclui a análise de um pedido.
// Mesmo formato do e-mail que o Laboratório mandava à mão (faixa roxa, quadros por modelo).
// HTML só com tabelas e estilos na linha, para abrir certo no Outlook.

const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const dia = (iso) => { if (!iso) return ''; const d = new Date(iso); return isNaN(d) ? '' : `${String(d.getDate()).padStart(2, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${d.getFullYear()}` }
const porModelo = (pecas) => {
  const t = {}
  for (const p of pecas) t[p.modelo || '—'] = (t[p.modelo || '—'] || 0) + 1
  return Object.entries(t).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
}
export const resultadoDaPeca = (p) => p.status === 'Boa' ? 'SEM ANOMALIA (BOM PARA USO)'
  : String((p.defeitos?.length ? p.defeitos.join(' · ') : p.problema) || 'COM ANOMALIA').toUpperCase()

// Referência do pedido no e-mail: o processo da Logística (ex.: 875259|SC) quando existe; senão o número do pedido.
export function referencia(pedido, lote) {
  const proc = pedido.processo_externo || lote?.processo_externo
  return proc ? `${proc}${lote ? '|SC' : ''}` : pedido.numero
}

export function assuntoResultado(pedido, lote) {
  const proc = pedido.processo_externo || lote?.processo_externo
  const cliente = String(pedido.cliente || '').toUpperCase()
  // Mesmo assunto do aviso de chegada da Logística, com "RES:", para cair na mesma conversa no Outlook.
  if (proc && lote) return `RES: ${proc}|SC - ${dia(lote.data_chegada || lote.criado_em)} - ${cliente}`
  return `Resultado de Análise - ${referencia(pedido, lote)} - ${cliente}`
}

function quadro(titulo, lista) {
  const total = lista.reduce((s, [, n]) => s + n, 0)
  const cel = 'border:1px solid #E8E8E8;padding:6px 10px;text-align:center;font-family:Arial,sans-serif;font-size:14px;'
  const tabela = !lista.length ? '' : `
    <table cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:6px 0 10px 0">
      <tr><td style="${cel}"></td><td style="${cel}"><b>QUANTIDADE</b></td></tr>
      ${lista.map(([m, n]) => `<tr><td style="${cel}"><b>${esc(m)}</b></td><td style="${cel}">${n}</td></tr>`).join('')}
    </table>`
  return `
    <hr style="border:none;border-top:1px solid #9a9a9a;margin:14px 0">
    <p style="margin:0 0 8px 0"><b>${titulo}</b></p>
    ${tabela}
    <p style="margin:0"><b>QUANTIDADE TOTAL: </b>${total}</p>`
}

export function montarHtmlResultado({ pedido, lote, pecas, analista }) {
  const analisadas = pecas.filter((p) => p.status === 'Boa' || p.status === 'Ruim')
  const boas = analisadas.filter((p) => p.status === 'Boa')
  const ruins = analisadas.filter((p) => p.status === 'Ruim')
  const ref = referencia(pedido, lote)
  const data = dia(pedido.concluido_em || new Date().toISOString())
  const frase = ruins.length
    ? 'Após a execução de todas as etapas de avaliação,<b> foram identificadas anomalias ou falhas</b> nos equipamentos analisados.'
    : 'Após a execução de todas as etapas de avaliação, <b>não foram identificadas anomalias ou falhas</b> nos equipamentos analisados.'
  const fonte = 'font-family:Arial,sans-serif;font-size:15px;color:#1a1a1a;line-height:1.45;'
  const html = `<!DOCTYPE html><html><body style="margin:0;padding:0">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#EDEDF2"><tr><td align="center" style="padding:24px 0">
  <table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%">
    <tr><td style="background:#5B4FCF;padding:22px 30px;text-align:center;font-family:Arial,sans-serif;font-size:22px;color:#ffffff"><b>Resultado de Análise - ${esc(ref)}</b></td></tr>
    <tr><td style="background:#ffffff;padding:30px 36px;${fonte}">
      <p style="margin:0 0 14px 0"><b>CLIENTE: </b>${esc(String(pedido.cliente || '').toUpperCase())}</p>
      <p style="margin:0 0 14px 0"><b>Prezados,</b></p>
      <p style="margin:0 0 14px 0">Informamos que o <b>procedimento de testes foi concluído com sucesso</b>.<br>${frase}</p>
      <p style="margin:0 0 14px 0"><b>Estamos encaminhando os equipamentos ao Departamento de Logística e aguardaremos o retorno sobre a destinação dos equipamentos.</b></p>
      <p style="margin:0"><b>DATA DO RESULTADO DE ANÁLISE:</b> ${data}</p>
      ${quadro('EQUIPAMENTOS BONS PARA USO', porModelo(boas))}
      ${quadro('EQUIPAMENTOS NÃO APROVADOS', porModelo(ruins))}
      <hr style="border:none;border-top:1px solid #9a9a9a;margin:14px 0">
      <p style="margin:0;font-size:13px;color:#555">Pedido no sistema: <b>${esc(pedido.numero)}</b>. Em anexo: planilha com o resultado de cada ID${'{{LAUDO}}'}.</p>
    </td></tr>
  </table>
  <p style="${fonte}font-size:14px;margin:18px 0 0 0"><b><i>Atenciosamente;</i></b><br>${esc(analista || 'Laboratório')}${analista ? ' · Laboratório' : ''} | Santos &amp; Zanon</p>
</td></tr></table></body></html>`
  const texto = [
    `Resultado de Análise - ${ref}`, `CLIENTE: ${pedido.cliente || ''}`, '',
    'Prezados,', 'Informamos que o procedimento de testes foi concluído com sucesso.',
    ruins.length ? 'Foram identificadas anomalias ou falhas nos equipamentos analisados.' : 'Não foram identificadas anomalias ou falhas nos equipamentos analisados.',
    'Estamos encaminhando os equipamentos ao Departamento de Logística e aguardaremos o retorno sobre a destinação dos equipamentos.', '',
    `DATA DO RESULTADO DE ANÁLISE: ${data}`, '',
    `EQUIPAMENTOS BONS PARA USO: ${boas.length}`, ...porModelo(boas).map(([m, n]) => `  ${m}: ${n}`),
    `EQUIPAMENTOS NÃO APROVADOS: ${ruins.length}`, ...porModelo(ruins).map(([m, n]) => `  ${m}: ${n}`), '',
    `Pedido no sistema: ${pedido.numero}`, '', 'Atenciosamente;', `${analista || 'Laboratório'} | Santos & Zanon`,
  ].join('\n')
  return { html, texto, boas: boas.length, ruins: ruins.length }
}

// Linhas da planilha anexa (mesmas colunas da planilha que o Laboratório anexava).
export function linhasPlanilha({ pedido, pecas }) {
  const dt = (iso) => { if (!iso) return ''; const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString('pt-BR') }
  return [
    ['DATA DE RECEBIMENTO', 'CLIENTE', 'ID', 'GERAÇÃO', 'RESULTADO DA ANÁLISE'],
    ...pecas.filter((p) => p.status === 'Boa' || p.status === 'Ruim').sort((a, b) => a.status.localeCompare(b.status) || a.serial.localeCompare(b.serial))
      .map((p) => [dt(p.recebido_em), String(pedido.cliente || '').toUpperCase(), p.serial, p.modelo || '', resultadoDaPeca(p)]),
  ]
}
