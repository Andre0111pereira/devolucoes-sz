import React, { useEffect, useState } from 'react'
import { backend } from './lib/backend.js'
import { ProvedorDados, useApp } from './contexto.jsx'
import { atdParado, diasParado } from './lib/regras.js'
import { Modal, VisualizadorLaudo } from './componentes.jsx'
import { avisar } from './lib/dialogos.js'
import AbrirPedido from './pages/AbrirPedido.jsx'
import PainelSuporte from './pages/PainelSuporte.jsx'
import PendentesDestino from './pages/PendentesDestino.jsx'
import PainelTV from './pages/PainelTV.jsx'
import Bipagem from './pages/Bipagem.jsx'
import Analise from './pages/Analise.jsx'
import QuadroSetor, { QuadroFinalizados } from './pages/QuadroSetor.jsx'
import { ETAPAS, DIAS_ALERTA, diasDesde, etapasDoSetor } from './pages/QuadroLab.jsx'
import Suntech from './pages/Suntech.jsx'
import PedidosLab from './pages/PedidosLab.jsx'
import Separacao from './pages/Separacao.jsx'
import TriagemLotes from './pages/TriagemLotes.jsx'
import DestinoTriagem from './pages/DestinoTriagem.jsx'
import ConsultaCaixa from './pages/ConsultaCaixa.jsx'
import Destinacao from './pages/Destinacao.jsx'
import Indicadores from './pages/Indicadores.jsx'
import Configuracoes from './pages/Configuracoes.jsx'
import Pendencias from './pages/Pendencias.jsx'
import JaVoltaram from './pages/JaVoltaram.jsx'
import Recebimento from './pages/Recebimento.jsx'
import Atendimentos from './pages/Atendimentos.jsx'
import Dialogos from './Dialogos.jsx'

// Avisa quando há uma versão nova publicada (a aba aberta continua rodando a antiga até recarregar).
const scriptAtual = () => document.querySelector('script[type="module"][src*="assets/"]')?.getAttribute('src')
function AvisoNovaVersao() {
  const [nova, setNova] = useState(false)
  useEffect(() => {
    const atual = scriptAtual()
    if (!atual || import.meta.env.DEV) return
    const checar = async () => {
      try {
        const html = await (await fetch(`./index.html?v=${Date.now()}`, { cache: 'no-store' })).text()
        const m = html.match(/src="([^"]*assets\/[^"]+\.js)"/)
        if (m && m[1] !== atual) setNova(true)
      } catch { /* sem rede: tenta de novo depois */ }
    }
    const t = setInterval(checar, 2 * 60 * 1000)
    const aoVoltar = () => document.visibilityState === 'visible' && checar()
    document.addEventListener('visibilitychange', aoVoltar)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', aoVoltar) }
  }, [])
  if (!nova) return null
  return (
    <div className="alerta info" style={{ marginBottom: 16, display: 'flex', alignItems: 'center', gap: 12 }}>
      <div><b>Há uma versão nova do sistema.</b> Clique em Atualizar para carregar as novidades.</div>
      <div className="acoes"><button className="btn primario peq" onClick={() => location.reload()}>Atualizar</button></div>
    </div>
  )
}

// Quadro do setor: uma tela por etapa (A caminho, No recebimento, Na fila, Triagem, Análise técnica, Falta o laudo)
const PERFIS_QUADRO = ['laboratorio', 'tecnico', 'gestao', 'suporte', 'recebimento']
const TELAS_ETAPA = Object.fromEntries(ETAPAS.map((e) => [e.id, (props) => <QuadroSetor {...props} etapaFixa={e.id} />]))
const ABAS = [
  { id: 'atendimentos', icone: '💬', grupo: 'Atendimento', dica: 'registre cada contato do cliente (ticket) e acompanhe até resolver ou virar pedido', nome: 'Atendimentos', perfis: ['suporte', 'gestao'], C: Atendimentos },
  { id: 'abrir', icone: '➕', grupo: 'Atendimento', dica: 'abra um pedido de devolução (DEV) ou assistência (AST) com os IDs', nome: 'Abrir pedido', perfis: ['suporte', 'gestao'], C: AbrirPedido },
  { id: 'suporte', icone: '📋', grupo: 'Atendimento', dica: 'acompanhe os pedidos, o que está com o laboratório e o que precisa da sua decisão', nome: 'Painel do Suporte', perfis: ['suporte', 'gestao'], C: PainelSuporte },
  { id: 'pendentes-destino', icone: '🧭', grupo: 'Atendimento', dica: 'tudo que espera o Suporte definir o destino: sem pedido, sem conhecimento e tratativas', nome: 'Pendentes de destinação', perfis: ['suporte', 'gestao'], C: PendentesDestino },
  { id: 'quadro-setor', icone: '📊', grupo: 'Quadro do setor', dica: 'todas as etapas de uma vez: quantas campanhas e peças em cada uma', nome: 'Visão geral', perfis: PERFIS_QUADRO, C: QuadroSetor, quadro: true },
  ...ETAPAS.map((e) => ({ id: 'quadro-' + e.id, icone: e.icone, grupo: 'Quadro do setor', dica: e.dica, nome: e.titulo, perfis: PERFIS_QUADRO, C: TELAS_ETAPA[e.id], quadro: true, etapa: e.id })),
  { id: 'quadro-finalizados', icone: '✅', grupo: 'Quadro do setor', dica: 'análise concluída e laudo gerado, com o resultado de cada peça', nome: 'Finalizados', perfis: PERFIS_QUADRO, C: QuadroFinalizados, quadro: true },
  { id: 'bipagem', icone: '📦', grupo: 'Recebimento', dica: 'bipe os IDs que chegaram', nome: 'Bipagem e recebimento', perfis: ['laboratorio', 'gestao', 'recebimento'], C: Bipagem },
  { id: 'triagem-lotes', icone: '🏷', grupo: 'Recebimento', dica: 'bipe as peças misturadas: o sistema separa por modelo em caixas de 30, com número e etiqueta (caixa + IDs)', nome: 'Triagem em lotes', perfis: ['laboratorio', 'gestao', 'tecnico'], C: TriagemLotes },
  { id: 'recebimento', icone: '🚚', grupo: 'Recebimento', dica: 'avise o laboratório que chegaram equipamentos', nome: 'Avisos de chegada', perfis: ['recebimento', 'gestao'], C: Recebimento },
  { id: 'pendencias', icone: '⏳', grupo: 'Retornos de assistência', dica: 'IDs trocados em assistência que o cliente ainda não devolveu', nome: 'Pendências de retorno', perfis: ['suporte', 'laboratorio', 'gestao'], C: Pendencias },
  { id: 'javoltaram', icone: '✅', grupo: 'Retornos de assistência', dica: 'IDs de assistência que já voltaram', nome: 'Retornos concluídos', perfis: ['suporte', 'laboratorio', 'gestao'], C: JaVoltaram },
  { id: 'analise', icone: '🔬', grupo: 'Laboratório', dica: 'analise as peças recebidas e gere o laudo', nome: 'Análise e baixa', perfis: ['laboratorio', 'gestao', 'tecnico'], C: Analise },
  { id: 'destinacao', icone: '🏁', grupo: 'Laboratório', dica: 'dê o destino final às peças depois da decisão do Suporte', nome: 'Destinação final', perfis: ['laboratorio', 'gestao'], C: Destinacao },
  { id: 'consulta-caixa', icone: '🔎', grupo: 'Laboratório', dica: 'digite o ID para saber onde a peça está, ou bipe o QR code da etiqueta para ver o que tem na caixa', nome: 'Localizar peça/caixa', perfis: ['laboratorio', 'tecnico', 'gestao'], C: ConsultaCaixa },
  { id: 'destino-triagem', icone: '📦', grupo: 'Laboratório', dica: 'triagem interna verificada: separe em caixas de 30 (estoque ou reparo) e registre o reparo do laboratório (salvou → estoque, não salvou → descarte)', nome: 'Destinação da triagem', perfis: ['laboratorio', 'tecnico', 'gestao'], C: DestinoTriagem },
  { id: 'separacao', icone: '🗂', grupo: 'Laboratório', dica: 'bipe as peças analisadas para saber o que vai para a Logística (reutilização) e o que vai para a Manutenção; gera o Excel', nome: 'Separação para envio', perfis: ['laboratorio', 'gestao', 'tecnico'], C: Separacao },
  { id: 'pedidos', icone: '📄', grupo: 'Laboratório', dica: 'consulte pedidos e laudos', nome: 'Pedidos e laudos', perfis: ['laboratorio', 'tecnico'], C: PedidosLab },
  { id: 'suntech', icone: '🛠', grupo: 'Laboratório', dica: 'lotes enviados para conserto na Suntech', nome: 'Suntech', perfis: [], C: Suntech /* fora do menu a pedido; a tela continua no código */ },
  { id: 'tv', icone: '📺', grupo: 'Gestão', dica: 'painel para a TV', nome: 'Painel TV', perfis: ['suporte', 'laboratorio', 'gestao'], C: PainelTV },
  { id: 'indicadores', icone: '📊', grupo: 'Gestão', dica: 'números do período e exportação', nome: 'Indicadores', perfis: ['gestao'], C: Indicadores },
  { id: 'config', icone: '⚙️', grupo: 'Gestão', dica: 'parâmetros, listas, clientes e auditoria', nome: 'Configurações e auditoria', perfis: ['gestao'], C: Configuracoes },
]
const NOME_PERFIL = { suporte: 'Suporte', laboratorio: 'Laboratório', gestao: 'Gestão', recebimento: 'Recebimento', tecnico: 'Técnico' }

function useHash() {
  const rota = () => location.hash.replace(/^#\/?/, '')
  const [h, setH] = useState(rota)
  useEffect(() => { const f = () => setH(rota()); window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f) }, [])
  return [h, (v) => { location.hash = '#' + v; setH(v) }]
}

function Login() {
  const [email, setEmail] = useState('')
  const [senha, setSenha] = useState('')
  const [erro, setErro] = useState('')
  const [ocupado, setOcupado] = useState(false)
  return (
    <div className="login">
      <div className="card">
        <img src="./logo-horizontal.png" alt="Santos & Zanon" />
        <h2 style={{ textAlign: 'center' }}>Devoluções e Assistência</h2>
        {backend.usuariosDemo ? (
          <>
            <div className="demo-aviso">
              {backend.zerado ? <><b>Teste em campo.</b> Os dados ficam no computador que está rodando o sistema e são os mesmos para todos na rede. Escolha seu perfil:</> : backend.modo === 'online' ? <><b>Ambiente de teste.</b> Os dados ficam guardados online e são compartilhados com quem tem acesso a este link. Escolha seu perfil:</> : <><b>Modo demonstração.</b> O Supabase ainda não foi configurado; os dados são fictícios{backend.compartilhado ? ' e compartilhados entre os navegadores deste computador' : ' e ficam só neste navegador'}. Escolha um perfil:</>}
            </div>
            <div className="grid">
              {backend.usuariosDemo.map((u) => (
                <button key={u.id} className="btn primario" style={{ justifyContent: 'center', padding: 12 }} onClick={() => backend.loginDemo(u.id)}>
                  Entrar como {u.nome}
                </button>
              ))}
            </div>
          </>
        ) : (
          <form className="grid" style={{ marginTop: 14 }} onSubmit={async (e) => {
            e.preventDefault(); setErro(''); setOcupado(true)
            try { await backend.login(email, senha) } catch (er) { setErro(er.message === 'Invalid login credentials' ? 'E-mail ou senha incorretos.' : er.message) }
            setOcupado(false)
          }}>
            <label className="campo">E-mail<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus /></label>
            <label className="campo">Senha<input type="password" value={senha} onChange={(e) => setSenha(e.target.value)} required /></label>
            {(erro || backend.erroLink) && <div className="alerta bad">{erro || backend.erroLink}</div>}
            <button className="btn primario" style={{ justifyContent: 'center', padding: 12 }} disabled={ocupado}>{ocupado ? 'Entrando…' : 'Entrar'}</button>
          </form>
        )}
      </div>
    </div>
  )
}

// Formulário de senha nova (usado ao trocar a senha e no primeiro acesso pelo convite).
function FormSenha({ onPronto, botao = 'Salvar nova senha' }) {
  const [a, setA] = useState('')
  const [b, setB] = useState('')
  const [erro, setErro] = useState('')
  const [ocupado, setOcupado] = useState(false)
  return (
    <form className="grid" onSubmit={async (e) => {
      e.preventDefault(); setErro('')
      if (a.length < 8) return setErro('A senha precisa ter pelo menos 8 caracteres.')
      if (a !== b) return setErro('As duas senhas não são iguais.')
      setOcupado(true)
      try { await backend.trocarSenha(a); onPronto() } catch (er) {
        setErro(/different from the old/i.test(er.message) ? 'A nova senha precisa ser diferente da atual.' : er.message)
      }
      setOcupado(false)
    }}>
      <label className="campo">Nova senha<input type="password" value={a} onChange={(e) => setA(e.target.value)} autoComplete="new-password" autoFocus /></label>
      <label className="campo">Repita a nova senha<input type="password" value={b} onChange={(e) => setB(e.target.value)} autoComplete="new-password" /></label>
      {erro && <div className="alerta bad">{erro}</div>}
      <div><button className="btn primario" disabled={ocupado}>{ocupado ? 'Salvando…' : botao}</button></div>
    </form>
  )
}

// Primeiro acesso pelo link do e-mail de convite: a pessoa cria a senha antes de usar o sistema.
function DefinirSenha({ user, onPronto }) {
  return (
    <div className="login">
      <div className="card">
        <img src="./logo-horizontal.png" alt="Santos & Zanon" />
        <h2 style={{ textAlign: 'center' }}>Bem-vindo(a)!</h2>
        <p className="muted" style={{ textAlign: 'center', margin: '4px 0 14px' }}>
          Crie a sua senha para acessar o sistema.<br />Nos próximos acessos, entre com <b>{user.email}</b> e essa senha.
        </p>
        <FormSenha onPronto={onPronto} botao="Criar senha e entrar" />
      </div>
    </div>
  )
}

// Sistema oficial: cada pessoa troca a própria senha.
function TrocarSenha({ onClose }) {
  return (
    <Modal titulo="Trocar senha" onClose={onClose} largura={420}>
      <FormSenha onPronto={() => { onClose(); avisar('Senha alterada.') }} />
    </Modal>
  )
}

function Casca() {
  const { user, dados, atualizado } = useApp()
  const [trocandoSenha, setTrocandoSenha] = useState(false)
  const [menuAberto, setMenuAberto] = useState(false)
  const permitidas = ABAS.filter((a) => a.perfis.includes(user.perfil))
  const [hash, irPara] = useHash()
  const inicial = permitidas.find((a) => !a.quadro) || permitidas[0]
  const aba = permitidas.find((a) => a.id === hash) || inicial

  if (!dados) return <div className="vazio">Carregando…</div>
  if (aba.id === 'tv') return <PainelTV sair={() => irPara(inicial.id)} />

  const alertasSuporte = dados.semConhecimento.filter((s) => s.status === 'Aberto').length +
    dados.lotesSc.filter((l) => l.status === 'Aguardando Suporte').length +
    dados.pedidos.filter((p) => p.status === 'Pendente de chegada' && diasParado(p) > dados.cfg.dias_alerta_parado).length +
    dados.pedidos.filter((p) => p.status === 'Análise concluída').length
  const pendDestinoSuporte = dados.semConhecimento.filter((s) => s.status === 'Aberto').length +
    dados.lotesSc.filter((l) => l.status === 'Aguardando Suporte').length +
    dados.pedidos.filter((p) => p.status === 'Análise concluída').length
  const aguardandoDestino = dados.pedidos.filter((p) => p.status === 'Aguardando destinação' && p.origem !== 'Triagem em lotes').length
  const instrucoesLab = dados.semConhecimento.filter((s) => s.status === 'Aguardando laboratório' ||
    (s.status === 'Resolvido' && s.pedido_id && dados.pecas.some((p) => p.pedido_id === s.pedido_id && p.serial === s.serial && p.status === 'Recebida'))).length
  const paraRetirar = (dados.chegadas || []).filter((c) => c.status === 'Aguardando retirada').length
  const atdNaFila = dados.atendimentos.filter((a) => a.status === 'Aberto').length
  const atdParados = dados.atendimentos.filter((a) => atdParado(a)).length
  const porEtapa = permitidas.some((a) => a.quadro) ? etapasDoSetor(dados) : null
  const atrasadas = (id) => id !== 'caminho' && porEtapa[id].some((x) => diasDesde(x.desde) >= DIAS_ALERTA)
  const C = aba.C
  const grupos = [...new Set(permitidas.map((a) => a.grupo))]
  const hoje = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' })
  const modo = backend.modo === 'demo' ? (backend.zerado ? 'Teste em campo' : 'Modo demonstração') : backend.modo === 'online' ? 'Ambiente de teste' : ''
  const papel = user.nome !== NOME_PERFIL[user.perfil] ? NOME_PERFIL[user.perfil] : (user.email || 'Perfil ' + (NOME_PERFIL[user.perfil] || ''))
  const ir = (id) => { setMenuAberto(false); irPara(id); document.querySelector('.conteudo')?.scrollTo?.(0, 0) }
  return (
    <div className={`casca${menuAberto ? ' menu-aberto' : ''}`}>
      <aside className="lateral" aria-label="Menu principal">
        <div className="lateral-topo">
          <img src="./logo.png" alt="" />
          <div><b>Santos &amp; Zanon</b><span>Devoluções e Assistência</span></div>
        </div>
        <nav className="menu">
          {grupos.map((g) => (
            <div key={g} className="grupo">
              <p className="grupo-nome">{g}</p>
              {permitidas.filter((a) => a.grupo === g).map((a) => (
                <button key={a.id} className={a.id === aba.id ? 'ativa' : ''} onClick={() => ir(a.id)} title={a.dica} aria-label={a.nome} aria-current={a.id === aba.id ? 'page' : undefined}>
                  <span className="ico">{a.icone}</span><span className="nome">{a.nome}</span>
                  {a.etapa && porEtapa?.[a.etapa].length > 0 && <span className={'badge ' + (atrasadas(a.etapa) ? 'b-bad' : 'b-info')} title={atrasadas(a.etapa) ? 'campanhas · alguma parada há 3 dias ou mais' : 'campanhas nesta etapa'}>{porEtapa[a.etapa].length}</span>}
                  {a.id === 'suporte' && alertasSuporte > 0 && <span className="badge b-bad">{alertasSuporte}</span>}
                  {a.id === 'atendimentos' && atdParados > 0 && <span className="badge b-bad" title="Atendimentos parados há mais de 24 h">{atdParados}</span>}
                  {a.id === 'atendimentos' && !atdParados && atdNaFila > 0 && <span className="badge b-info" title="Atendimentos na fila (ainda não atendidos)">{atdNaFila}</span>}
                  {a.id === 'pendentes-destino' && pendDestinoSuporte > 0 && <span className="badge b-warn" title="Esperando o Suporte definir o destino">{pendDestinoSuporte}</span>}
                  {a.id === 'destinacao' && aguardandoDestino > 0 && <span className="badge b-warn">{aguardandoDestino}</span>}
                  {a.id === 'bipagem' && instrucoesLab > 0 && <span className="badge b-warn" title="Instruções do Suporte para peças sem conhecimento">{instrucoesLab}</span>}
                  {a.id === 'bipagem' && paraRetirar > 0 && user.perfil !== 'recebimento' && <span className="badge b-info" title="Equipamentos disponíveis para retirada no recebimento">📦 {paraRetirar}</span>}
                </button>
              ))}
            </div>
          ))}
        </nav>
        <div className="lateral-usuario">
          <span className="avatar">{(user.nome || '?').trim().charAt(0).toUpperCase()}</span>
          <div className="quem"><b>{user.nome}</b><span>{papel}</span></div>
          <div className="acoes-usuario">
            <BotaoTema />
            {backend.trocarSenha && <button onClick={() => setTrocandoSenha(true)} title="Trocar senha">Trocar senha</button>}
            <button onClick={() => backend.logout()}>Sair</button>
          </div>
        </div>
      </aside>
      <div className="fundo-lateral" onClick={() => setMenuAberto(false)} />
      <div className="principal">
        <header className="topo">
          <button className="abrir-menu" aria-label="Abrir menu" onClick={() => setMenuAberto(true)}>☰</button>
          <div className="topo-titulo">
            <h1>{aba.nome}</h1>
            <div className="sub">{aba.dica.charAt(0).toUpperCase() + aba.dica.slice(1)}</div>
          </div>
          <div className="topo-dir">
            {modo && <span className="pilula aviso">{modo}</span>}
            <span className="pilula" title={'Dados atualizados em ' + (atualizado?.toLocaleString('pt-BR') || '')}><span className="dot" /> {hoje.charAt(0).toUpperCase() + hoje.slice(1)} · {atualizado?.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span>
            {permitidas.some((a) => a.id === 'tv') && <button className="btn primario" onClick={() => ir('tv')}>📺 Painel TV</button>}
          </div>
        </header>
        <main className="conteudo">
          <AvisoNovaVersao />
          <C irPara={irPara} />
        </main>
        <footer className="rodape">© {new Date().getFullYear()} Santos &amp; Zanon. Todos os direitos reservados.</footer>
      </div>
      {trocandoSenha && <TrocarSenha onClose={() => setTrocandoSenha(false)} />}
      <VisualizadorLaudo />
    </div>
  )
}

// Arquivo solto fora de uma área de anexos: o navegador abriria a imagem no lugar do sistema.
if (typeof window !== 'undefined') {
  window.addEventListener('dragover', (e) => e.preventDefault())
  window.addEventListener('drop', (e) => e.preventDefault())
}

export default function App() {
  const [user, setUser] = useState(undefined)
  const [erroInicio, setErroInicio] = useState('')
  const [definirSenha, setDefinirSenha] = useState(() => !!backend.precisaDefinirSenha?.())
  useEffect(() => {
    const ler = () => backend.getUser().then(setUser).catch(() => setUser(null))
    // modo demonstração / online: carrega os dados compartilhados antes de abrir
    ;(backend.init ? backend.init() : Promise.resolve()).then(ler).catch((e) => setErroInicio(e.message))
    return backend.onAuth(ler)
  }, [])
  if (user === undefined) return <div className="vazio">{erroInicio || 'Carregando…'}</div>
  return (
    <>
      {!user ? <Login /> : definirSenha ? <DefinirSenha user={user} onPronto={() => setDefinirSenha(false)} /> : <ProvedorDados key={user.id} user={user}><Casca /></ProvedorDados>}
      <Dialogos />
    </>
  )
}

// Alterna entre tela clara e escura (fica salvo neste computador).
function BotaoTema() {
  const [escuro, setEscuro] = React.useState(() => document.documentElement.dataset.tema === 'escuro')
  const trocar = () => {
    const novo = !escuro
    setEscuro(novo)
    if (novo) document.documentElement.dataset.tema = 'escuro'
    else delete document.documentElement.dataset.tema
    try { localStorage.setItem('sz_tema', novo ? 'escuro' : 'claro') } catch {}
  }
  return <button onClick={trocar} title={escuro ? 'Voltar para a tela clara' : 'Usar a tela escura'}>{escuro ? '☀️ Clara' : '🌙 Escura'}</button>
}
