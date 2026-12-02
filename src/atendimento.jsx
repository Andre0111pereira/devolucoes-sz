// Campos do atendimento: contato, envio/rastreio, local de instalação.
// Usado na abertura do pedido e na edição posterior (o rastreio costuma chegar depois).
import React from 'react'
import { FORMAS_ENVIO } from './lib/regras.js'

export function CamposAtendimento({ valor, onChange }) {
  const set = (k) => (e) => onChange({ ...valor, [k]: e.target.value })
  return (
    <div className="grid" style={{ gap: 12 }}>
      <div className="form-linha">
        <label className="campo">Contato (quem ligou)<input type="text" value={valor.contato_nome} onChange={set('contato_nome')} placeholder="Nome" /></label>
        <label className="campo">Telefone<input type="text" value={valor.contato_telefone} onChange={set('contato_telefone')} placeholder="(00) 00000-0000" /></label>
        <label className="campo">E-mail<input type="email" value={valor.contato_email} onChange={set('contato_email')} placeholder="contato@cliente.com.br" /></label>
      </div>
      <div className="form-linha">
        <label className="campo">Forma de envio
          <select value={valor.envio_forma} onChange={set('envio_forma')}>
            <option value="">A definir</option>
            {FORMAS_ENVIO.map((f) => <option key={f}>{f}</option>)}
          </select>
        </label>
        <label className="campo">Código de rastreio<input type="text" className="mono" value={valor.envio_rastreio} onChange={set('envio_rastreio')} placeholder="Pode informar depois" /></label>
      </div>
      <div className="form-linha">
        <label className="campo">Onde estava instalado<input type="text" value={valor.local_instalacao} onChange={set('local_instalacao')} placeholder="Placa do veículo ou local" /></label>
        <label className="campo" style={{ flex: '0 1 200px' }}>Parou de funcionar em<input type="date" value={valor.parou_em} onChange={set('parou_em')} /></label>
      </div>
    </div>
  )
}

// Seleção de arquivos que o cliente mandou (fotos, prints, e-mails, PDF).
export function EscolherAnexos({ arquivos, onChange }) {
  return (
    <div>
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
    </div>
  )
}
