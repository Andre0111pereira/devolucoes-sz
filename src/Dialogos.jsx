import React, { useEffect, useState } from 'react'
import { cliqueNoFundo } from './componentes.jsx'

// Mostra as confirmações e avisos pedidos por lib/dialogos.js
export default function Dialogos() {
  const [lista, setLista] = useState([])
  useEffect(() => {
    const f = (e) => setLista((l) => [...l, { ...e.detail, chave: Math.random() }])
    window.addEventListener('sz-dialogo', f)
    return () => window.removeEventListener('sz-dialogo', f)
  }, [])
  if (!lista.length) return null
  const d = lista[0]
  const fechar = (valor) => { d.resolver?.(valor); setLista((l) => l.slice(1)) }
  return (
    <div className="fundo-modal" style={{ zIndex: 80, alignItems: 'center' }} {...cliqueNoFundo(() => fechar(false))}>
      <div className="modal" role="dialog" aria-modal="true" style={{ width: 'min(480px, 100%)' }}>
        <p style={{ fontSize: 16, margin: '0 0 18px', whiteSpace: 'pre-line' }}>{d.mensagem}</p>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          {d.tipo === 'confirmar' ? (
            <>
              <button className="btn" onClick={() => fechar(false)}>{d.cancelar}</button>
              <button className={'btn ' + (d.perigo ? 'perigo' : 'primario')} autoFocus onClick={() => fechar(true)}>{d.ok}</button>
            </>
          ) : <button className="btn primario" autoFocus onClick={() => fechar(true)}>OK</button>}
        </div>
      </div>
    </div>
  )
}
