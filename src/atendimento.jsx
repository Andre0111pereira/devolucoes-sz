// Campos do atendimento: contato, forma de envio e quando parou.
// Usado na abertura do pedido e na edição posterior.
import React from 'react'
import { FORMAS_ENVIO } from './lib/regras.js'
import { AreaSoltar } from './componentes.jsx'

export function CamposAtendimento({ valor, onChange }) {
  const set = (k) => (e) => onChange({ ...valor, [k]: e.target.value })
  return (
    <div className="grid" style={{ gap: 12 }}>
      <div className="form-linha">
        <label className="campo">Contato (quem ligou)<input type="text" value={valor.contato_nome} onChange={set('contato_nome')} placeholder="Nome" /></label>
        <label className="campo">Telefone<input type="text" value={valor.contato_telefone} onChange={set('contato_telefone')} placeholder="(00) 00000-0000" /></label>
      </div>
      <div className="form-linha">
        <label className="campo">Forma de envio
          <select value={valor.envio_forma} onChange={set('envio_forma')}>
            <option value="">A definir</option>
            {FORMAS_ENVIO.map((f) => <option key={f}>{f}</option>)}
          </select>
        </label>
        <label className="campo">Parou de funcionar em<input type="date" value={valor.parou_em} onChange={set('parou_em')} /></label>
      </div>
    </div>
  )
}

// Seleção de arquivos que o cliente mandou (fotos, prints, e-mails, PDF).
export function EscolherAnexos({ arquivos, onChange }) {
  return (
    <AreaSoltar onArquivos={(fs) => onChange([...arquivos, ...fs])} texto="📥 ou arraste os arquivos para cá">
      <label className="btn" style={{ cursor: 'pointer' }}>📎 Anexar fotos, vídeos ou arquivos do cliente
        <input type="file" multiple hidden accept="image/*,video/*,.pdf,.eml,.msg,.txt,.doc,.docx,.xls,.xlsx"
          onChange={(e) => { onChange([...arquivos, ...e.target.files]); e.target.value = '' }} />
      </label>
      {arquivos.length > 0 && (
        <div className="chips" style={{ marginTop: 8 }}>
          {arquivos.map((f, i) => (
            <span key={i} className="chip">{f.name} <button type="button" className="btn peq" style={{ padding: '0 6px', marginLeft: 6 }}
              onClick={() => onChange(arquivos.filter((_, j) => j !== i))}>✕</button></span>
          ))}
        </div>
      )}
    </AreaSoltar>
  )
}
