// Supabase Edge Function "notify": envia os e-mails do sistema
//  - alertas ao Suporte (texto simples);
//  - "Resultado de Análise" (HTML + planilha e laudo anexos).
//
// Dois jeitos de enviar (configure UM deles nos segredos da função, em Supabase › Edge Functions › Secrets):
//
//  A) Microsoft 365 (recomendado: sai de uma caixa da empresa e fica nos Itens Enviados dela)
//     MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET  → app registrado no Entra ID com permissão de aplicativo Mail.Send
//     MS_REMETENTE                                   → caixa que envia (ex.: laboratorio@empresa.com.br)
//
//  B) Resend
//     RESEND_API_KEY, EMAIL_FROM ("Laboratório <laboratorio@empresa.com.br>", domínio verificado no Resend)
//
//  Opcionais: EMAIL_SUPORTE (destino padrão dos alertas) e EMAIL_DOMINIOS (ex.: "empresa.com.br": só deixa
//  enviar para esses domínios, para a função não servir para mandar e-mail para fora).
//
// Deploy: supabase functions deploy notify   (ou colar este arquivo no editor de Edge Functions do painel)

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (obj: unknown, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { ...cors, "content-type": "application/json" } });

type Anexo = { nome: string; tipo?: string; base64: string };

async function viaMicrosoft(env: Record<string, string>, to: string[], assunto: string, html: string | undefined, texto: string, anexos: Anexo[]) {
  const tok = await fetch(`https://login.microsoftonline.com/${env.MS_TENANT_ID}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env.MS_CLIENT_ID, client_secret: env.MS_CLIENT_SECRET,
      scope: "https://graph.microsoft.com/.default", grant_type: "client_credentials",
    }),
  });
  if (!tok.ok) return { ok: false, status: tok.status, motivo: "o Microsoft 365 recusou o acesso (confira o app e o segredo)" };
  const { access_token } = await tok.json();
  const r = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(env.MS_REMETENTE)}/sendMail`, {
    method: "POST",
    headers: { Authorization: `Bearer ${access_token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      message: {
        subject: assunto,
        body: { contentType: html ? "HTML" : "Text", content: html || texto },
        toRecipients: to.map((address) => ({ emailAddress: { address } })),
        attachments: anexos.map((a) => ({
          "@odata.type": "#microsoft.graph.fileAttachment", name: a.nome, contentType: a.tipo || "application/octet-stream", contentBytes: a.base64,
        })),
      },
      saveToSentItems: true,
    }),
  });
  return r.ok ? { ok: true, status: r.status } : { ok: false, status: r.status, motivo: `o Microsoft 365 não enviou (${r.status}): ${(await r.text()).slice(0, 200)}` };
}

async function viaResend(env: Record<string, string>, to: string[], assunto: string, html: string | undefined, texto: string, anexos: Anexo[]) {
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: env.EMAIL_FROM, to, subject: assunto, text: texto, ...(html ? { html } : {}),
      ...(anexos.length ? { attachments: anexos.map((a) => ({ filename: a.nome, content: a.base64 })) } : {}),
    }),
  });
  return r.ok ? { ok: true, status: r.status } : { ok: false, status: r.status, motivo: `o Resend não enviou (${r.status}): ${(await r.text()).slice(0, 200)}` };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  // Só usuários logados no sistema podem enviar (o Supabase também confere o token).
  if (!req.headers.get("authorization")) return new Response("unauthorized", { status: 401, headers: cors });

  const env = Deno.env.toObject();
  const { assunto, mensagem, html, para, anexos = [] } = await req.json();
  const to = String(para || env.EMAIL_SUPORTE || "").split(/[,;\n]/).map((s) => s.trim()).filter(Boolean);
  if (!to.length) return json({ ok: false, motivo: "nenhum destinatário" });

  const dominios = String(env.EMAIL_DOMINIOS || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  const fora = dominios.length ? to.filter((e) => !dominios.some((d) => e.toLowerCase().endsWith("@" + d))) : [];
  if (fora.length) return json({ ok: false, motivo: `destinatário fora dos domínios permitidos: ${fora.join(", ")}` });

  const usaMs = env.MS_TENANT_ID && env.MS_CLIENT_ID && env.MS_CLIENT_SECRET && env.MS_REMETENTE;
  const usaResend = env.RESEND_API_KEY && env.EMAIL_FROM;
  if (!usaMs && !usaResend) return json({ ok: false, motivo: "o envio de e-mail ainda não foi configurado no Supabase" });

  try {
    const r = usaMs
      ? await viaMicrosoft(env, to, assunto, html, mensagem || "", anexos)
      : await viaResend(env, to, assunto, html, mensagem || "", anexos);
    return json(r);
  } catch (e) {
    return json({ ok: false, motivo: `erro ao enviar: ${(e as Error).message}` });
  }
});
