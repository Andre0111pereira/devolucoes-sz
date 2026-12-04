# Devoluções e Assistência · Santos e Zanon

Sistema web que liga o **Suporte** (abre pedidos de devolução/assistência) ao **Laboratório** (recebe, bipa, analisa) e devolve ao Suporte o resultado com **laudo em PDF**.

Tecnologia: React + Vite (código no GitHub) · Supabase (banco, fotos/laudos e login) · funciona no navegador, com atualização em tempo real.

## Testar agora (modo demonstração)

Sem configurar nada, o sistema abre com dados fictícios salvos só no navegador:

```
npm install
npm run dev
```

Abra http://localhost:5173 e escolha um perfil (Suporte, Laboratório ou Gestão).

## Telas

| Aba | Perfil | O que faz |
|---|---|---|
| Abrir pedido | Suporte, Gestão | Número automático DEV/AST-ano-sequência (reinicia a cada ano), cliente, retornável/descartável, IDs colados ou bipados, total e separação por modelo pelo prefixo (244 ST8410G, 20100 ST4410G, 109 ST410G, 54 SZ ONE; outros escolhidos à mão, ex.: GL33). Avisa IDs repetidos ou já em outro pedido aberto. |
| Painel do Suporte | Suporte, Gestão | Pedidos com status em tempo real, alertas de peças sem conhecimento e de pedidos parados, análises concluídas com o laudo. |
| Bipagem e recebimento | Laboratório, Gestão | Reconhece o pedido na primeira peça, mostra esperada × recebida, faltantes, garantia, histórico e reincidência do ID. Peça sem pedido gera registro "sem conhecimento" e alerta (painel + e-mail); o Suporte escolhe o destino (incluir em pedido, abrir pedido ou devolver) e a decisão volta ao Laboratório; descarte só depois da análise, na Destinação final. ID com pendência de retorno de assistência entra direto num pedido AST do cliente e segue para a Análise. |
| Pendências de retorno | todos | IDs trocados em pedido AS (planilha de Pedidos) que ainda não voltaram do cliente, com pedido, cliente e situação no Sitallcom. Filtros e download em CSV (lista e resumo por cliente). Ao bipar um desses IDs a Bipagem avisa "pendência de assistência" e dá baixa automática. Requer `supabase/pendencias_assistencia.sql` rodado uma vez no Supabase. |
| Retornos concluídos | todos | Equipamentos de assistência (pedidos AS) já retornados: em posse da Santos & Zanon (laboratório, devoluções, almoxarifado, Suntech, descarte, estoque), realocados para outro cliente ou recebidos via bipagem. Quadros por local e por cliente de destino, filtros, download da lista e do resumo; a Gestão pode reabrir a pendência. |
| Análise e baixa | Laboratório, Gestão | Seleção em lote de peças boas (retorno ao estoque, ALMOX-MATRIZ). Peça ruim: problema, foto, destinação e depósito (AN-MATRIZ, ALMOX-MATRIZ, SUNT-MANUT). Concluir gera o laudo PDF e devolve ao Suporte. |
| Suntech | Laboratório, Gestão | Lotes de envio das peças SUNT-MANUT: montar, enviar, registrar retorno (consertada / sem conserto). |
| Painel TV | todos | Colunas por status com cliente, abertura, esperada/recebida e dias parado. Use F11 na TV. |
| Indicadores | Gestão | Volume por cliente, modelo e defeito; reaproveitamento; tempos médios; sem conhecimento. Exporta pedidos, peças, análises e indicadores em CSV (abre no Excel) com filtros de período, cliente e status. |
| Configurações e auditoria | Gestão | Dias para alerta de pedido parado, garantia padrão e por cliente, e-mail do Suporte, importação das datas de saída (Sitallcom/planilha), perfis de usuário e registro de auditoria. |

Os campos de problema e destinação já sugerem o que foi digitado antes, o que serve de base para a futura lista de seleção.

## Colocar em produção

### 1. Supabase (plano gratuito)
1. Crie um projeto em https://supabase.com.
2. Em **SQL Editor**, cole e rode todo o arquivo `supabase/schema.sql`. Ele cria tabelas, numeração automática, permissões por perfil, auditoria, tempo real e o bucket de arquivos.
3. Em **Authentication → Users**, convide as pessoas. Todas entram como *Suporte*; para a primeira pessoa da Gestão, rode no SQL Editor:
   ```sql
   update profiles set perfil = 'gestao' where email = 'email@da.pessoa';
   ```
   Depois a Gestão ajusta os perfis pela aba Configurações.
4. Em **Project Settings → API**, copie a *Project URL* e a *anon public key*.

### 2. Rodar com o Supabase
Copie `.env.example` para `.env.local` e preencha as duas variáveis. `npm run dev` passa a usar o banco real (o modo demonstração some).

### 3. GitHub e publicação
1. O endereço e a chave pública do Supabase ficam em `.env.production` (a chave `anon` é pública; nunca coloque a `service_role`).
2. Em **Settings → Pages**, a origem é *GitHub Actions*. A cada push na `main` o site é publicado (`.github/workflows/deploy.yml`).
3. Endereço oficial: https://andre0111pereira.github.io/devolucoes-sz/
   (Também funciona na Vercel ou Netlify: comando `npm run build`, pasta `dist`.)
4. No Supabase, em **Authentication → URL Configuration**, coloque o endereço publicado como *Site URL*.

### 4. E-mails de alerta (opcional)
Usa a função `supabase/functions/notify` com o Resend (gratuito até 3.000 e-mails/mês):
```
supabase functions deploy notify
supabase secrets set RESEND_API_KEY=re_xxx EMAIL_FROM="Devoluções <alertas@seudominio.com.br>" EMAIL_SUPORTE=suporte@seudominio.com.br
```
O e-mail definido em Configurações tem prioridade sobre `EMAIL_SUPORTE`. Sem isso, os alertas continuam aparecendo no painel.

## Regras importantes
- **Status do pedido** é calculado pelas peças: Pendente de chegada → Recebido parcial → Recebido → Em análise → Análise concluída.
- **Dias parado** contam desde a última etapa (abertura, chegada ou início da análise). O alerta do Suporte dispara quando um pedido *Pendente de chegada* passa do limite configurado.
- **Garantia**: compara a data de saída do ID (importada em Configurações) com a data da bipagem; o padrão é 90 dias, ajustável por cliente.
- **Concluir análise** exige que todas as peças recebidas estejam analisadas; se faltar chegar alguma, o sistema pede confirmação. A Gestão ou o Laboratório podem reabrir.
- **Auditoria**: o sistema registra quem abriu, bipou, analisou e alterou, e o banco guarda também todo o histórico de alterações em pedidos e peças.

## Estrutura
```
src/lib/regras.js     regras de negócio (prefixos, status, garantia, CSV)
src/lib/api.js        operações (abrir, bipar, analisar, concluir, lotes…)
src/lib/backend.js    acesso ao Supabase ou ao modo demonstração
src/lib/laudo.js      geração do PDF
src/pages/            telas
supabase/schema.sql   banco de dados
```
