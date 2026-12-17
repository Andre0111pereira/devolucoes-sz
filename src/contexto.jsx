import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { backend } from './lib/backend.js'
import { lerConfig } from './lib/api.js'
import { avisar } from './lib/dialogos.js'

// Mantém o mesmo contexto quando o código é recarregado durante o desenvolvimento.
const Ctx = window.__szCtx || (window.__szCtx = createContext(null))
export const useApp = () => useContext(Ctx)

// Carrega os dados principais e recarrega sozinho quando algo muda (tempo real).
export function ProvedorDados({ user, children }) {
  const [dados, setDados] = useState(null)
  const [atualizado, setAtualizado] = useState(null)
  const timer = useRef(null)

  const carregar = useCallback(async () => {
    const [pedidos, pecas, semConhecimento, lotes, clientes, cfg, lotesSc, chegadas, atendimentos, caixas] = await Promise.all([
      backend.list('pedidos'), backend.list('pecas'), backend.list('sem_conhecimento'),
      backend.list('lotes_suntech'), backend.list('clientes'), lerConfig(), backend.list('lotes_sc'),
      backend.list('chegadas').catch(() => []), // avisos do recebimento (não trava o sistema se a tabela faltar)
      backend.list('atendimentos').catch(() => []), // tickets do Suporte
      backend.list('caixas').catch(() => []), // caixas da destinação da triagem (EST/REP/DESC)
    ])
    pedidos.sort((a, b) => String(b.criado_em).localeCompare(String(a.criado_em)))
    lotesSc.sort((a, b) => String(b.criado_em).localeCompare(String(a.criado_em)))
    // Lotes da Triagem em lotes são internos da operação: ficam fora das telas de recebimento/Suporte/TV/indicadores.
    const lotesTriagem = lotesSc.filter((l) => l.recebimento_via === 'Triagem em lotes')
    const lotesRecebimento = lotesSc.filter((l) => l.recebimento_via !== 'Triagem em lotes')
    chegadas.sort((a, b) => String(a.criado_em).localeCompare(String(b.criado_em)))
    atendimentos.sort((a, b) => String(b.criado_em).localeCompare(String(a.criado_em)))
    const chegadasRecebimento = chegadas.filter((c) => !String(c.pedido_numero || '').startsWith('TRI-') && !lotesTriagem.some((l) => l.id === c.lote_sc_id))
    setDados({ pedidos, pecas, semConhecimento, lotes, clientes, cfg, lotesSc: lotesRecebimento, lotesTriagem, chegadas: chegadasRecebimento, atendimentos, caixas })
    setAtualizado(new Date())
  }, [])

  const recarregar = useCallback(() => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => carregar().catch((e) => console.error(e)), 250)
  }, [carregar])

  useEffect(() => {
    carregar().catch((e) => avisar('Erro ao carregar dados: ' + e.message))
    const off = backend.subscribe(recarregar)
    const iv = setInterval(recarregar, 60000) // segurança: atualiza a cada minuto
    return () => { off(); clearInterval(iv) }
  }, [carregar, recarregar])

  return <Ctx.Provider value={{ user, dados, recarregar, atualizado }}>{children}</Ctx.Provider>
}
