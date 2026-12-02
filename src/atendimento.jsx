// Campos do atendimento: contato, chamado, envio/rastreio, NF, local de instalação.
// Usado na abertura do pedido e na edição posterior (rastreio e NF costumam chegar depois).
import React from 'react'
import { FORMAS_ENVIO, NF_SITUACOES } from './lib/regras.js'

// lembrarSemNf/onLembrarSemNf: marcação do cliente "não envia NF" (vale para os próximos pedidos dele).
export function CamposAtendimento({ valor, onChange, clienteSemNf, lembrarSemNf, onLembrarSemNf, nomeCliente }) {
  const set = (k) => (e) => onChange({ ...valor, [k]: e.target.value })
  return (
    <div className="grid" style={{ gap: 12 }}>
      <div className="form-linha">
        <label className="campo">Contato (quem ligou)<input type="text" value={valor.contato_nome} onChange={set('contato_nome')} placeholder="Nome" /></label>
        <label className="campo">Telefone<input type="text" value={valor.contato_telefone} onChange={set('contato_telefone')} placeholder="(00) 00000-0000" /></label>
        <label className="campo">E-mail<input type="email" value={valor.contato_email} onChange={set('contato_email')} placeholder="contato@cliente.com.br" /></label>
      </div>
      <div className="form-linha">
        <label className="campo">Nº do chamado (opcional)<input type="text" value={valor.chamado} onChange={set('chamado')} placeholder="Protocolo do atendimento" /></label>
        <label className="campo">Forma de envio
          <select value={valor.envio_forma} onChange={set('envio_forma')}>
            <option value="">A definir</option>
            {FORMAS_ENVIO.map((f) => <option key={f}>{f}</option>)}
          </select>
        </label>
        <label className="campo">Código de rastreio<input type="text" className="mono" value={valor.envio_rastreio} onChange={set('envio_rastreio')} placeholder="Pode informar depois" /></label>
      </div>
      <div className="form-linha">
        <label className="campo" style={{ flex: '0 1 auto' }}>Nota fiscal de retorno
          <div className="seg">
            {NF_SITUACOES.map((s) => (
              <button type="button" key={s} className={valor.nf_situacao === s ? 'on' : ''} onClick={() => onChange({ ...valor, nf_situacao: s, nf_numero: s === 'Com NF' ? valor.nf_numero : '' })}>{s}</button>
            ))}
          </div>
        </label>
        {valor.nf_situacao === 'Com NF' && (
          <label className="campo">Nº da NF<input type="text" className="mono" value={valor.nf_numero} onChange={set('nf_numero')} placeholder="Número da nota" autoFocus /></label>
        )}
      </div>
      {clienteSemNf && valor.nf_situacao === 'Sem NF' && (
        <div className="muted" style={{ fontSize: 13, marginTop: -6 }}>Este cliente está marcado como "não envia NF", por isso Sem NF já veio selecionado.</div>
      )}
      {onLembrarSemNf && (
        <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 14, marginTop: -4, cursor: 'pointer' }}>
          <input type="checkbox" checked={!!lembrarSemNf} style={{ marginTop: 3 }}
            onChange={(e) => {
              onLembrarSemNf(e.target.checked)
              if (e.target.checked && valor.nf_situacao === 'NF pendente') onChange({ ...valor, nf_situacao: 'Sem NF', nf_numero: '' })
            }} />
          <span><b>{nomeCliente ? `${nomeCliente} não costuma enviar NF` : 'Cliente não costuma enviar NF'}</b>
            <span className="muted"> · nos próximos pedidos deste cliente, "Sem NF" já vem marcado</span></span>
        </label>
      )}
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
