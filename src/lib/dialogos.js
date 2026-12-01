// Confirmações e avisos dentro da própria página.
// (Na versão online, as janelas do navegador — confirm/alert — não aparecem.)

export function confirmar(mensagem, { ok = 'Confirmar', cancelar = 'Cancelar', perigo = false } = {}) {
  return new Promise((resolver) => {
    window.dispatchEvent(new CustomEvent('sz-dialogo', { detail: { tipo: 'confirmar', mensagem, ok, cancelar, perigo, resolver } }))
  })
}

export function avisar(mensagem) {
  window.dispatchEvent(new CustomEvent('sz-dialogo', { detail: { tipo: 'aviso', mensagem } }))
}

// Armazenamento do navegador pode estar bloqueado: nunca deixa a página quebrar.
export const guardar = {
  get(k) { try { return sessionStorage.getItem(k) } catch { return null } },
  set(k, v) { try { sessionStorage.setItem(k, v) } catch { /* bloqueado */ } },
  del(k) { try { sessionStorage.removeItem(k) } catch { /* bloqueado */ } },
}
export const guardarFixo = {
  get(k) { try { return localStorage.getItem(k) } catch { return null } },
  set(k, v) { try { localStorage.setItem(k, v) } catch { /* bloqueado */ } },
  del(k) { try { localStorage.removeItem(k) } catch { /* bloqueado */ } },
}

// Baixar um arquivo gerado (CSV, PDF). A versão online troca por um salvamento permitido pelo claude.ai.
let baixador = async (nome, blob) => {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = nome
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
export function definirBaixador(fn) { baixador = fn }
export async function baixarArquivo(nome, blob) {
  try { await baixador(nome, blob) } catch (e) { avisar('Não foi possível baixar o arquivo: ' + (e?.message || e?.code || 'erro')) }
}
