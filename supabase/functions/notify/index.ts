// Supabase Edge Function: envia e-mail de alerta ao Suporte.
// Usa o Resend (plano gratuito: 3.000 e-mails/mês). Configure os segredos:
//   supabase secrets set RESEND_API_KEY=re_xxx EMAIL_FROM="Devoluções <alertas@seudominio.com.br>" EMAIL_SUPORTE=suporte@seudominio.com.br
// Deploy: supabase functions deploy notify

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  // Só usuários logados no sistema podem disparar alertas.
  if (!req.headers.get("authorization")) {
    return new Response("unauthorized", { status: 401, headers: cors });
  }

  const { assunto, mensagem, para } = await req.json();
  const apiKey = Deno.env.get("RESEND_API_KEY");
  const from = Deno.env.get("EMAIL_FROM");
  const to = para || Deno.env.get("EMAIL_SUPORTE");

  if (!apiKey || !from || !to) {
    return new Response(JSON.stringify({ ok: false, motivo: "e-mail não configurado" }), {
      headers: { ...cors, "content-type": "application/json" },
    });
  }

  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from,
      to: String(to).split(",").map((s) => s.trim()).filter(Boolean),
      subject: assunto,
      text: mensagem,
    }),
  });

  return new Response(JSON.stringify({ ok: r.ok, status: r.status }), {
    headers: { ...cors, "content-type": "application/json" },
  });
});
