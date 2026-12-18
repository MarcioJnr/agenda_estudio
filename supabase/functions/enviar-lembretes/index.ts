// Envia lembretes por Web Push antes de cada atendimento.
// Chamado a cada 5 min pelo pg_cron ({ tipo: "cron" }) e pela página para o teste ({ tipo: "teste", token }).
import webpush from "npm:web-push@3.6.7";
import { createClient, SupabaseClient } from "npm:@supabase/supabase-js@2.45.4";

const FUSO_HORARIO = "America/Sao_Paulo";
const TITULO_PADRAO = "Agenda";
const MS_POR_MINUTO = 60000;
const MINUTOS_POR_HORA = 60;
const TTL_SEGUNDOS = 3600;
const STATUS_INSCRICAO_EXPIRADA = [404, 410];

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

type Inscricao = { id: number; endpoint: string; p256dh: string; auth: string; titulo?: string };

function json(dados: unknown, status = 200): Response {
  return new Response(JSON.stringify(dados), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

// Gera o par VAPID na primeira execução e guarda no banco (a chave privada nunca sai do servidor)
async function obterChaves(sb: SupabaseClient): Promise<{ publica: string; privada: string }> {
  const { data } = await sb.from("chaves_push").select("publica, privada").eq("id", 1).maybeSingle();
  if (data) return data;
  const novas = webpush.generateVAPIDKeys();
  await sb.from("chaves_push").upsert({ id: 1, publica: novas.publicKey, privada: novas.privateKey }, { onConflict: "id", ignoreDuplicates: true });
  const { data: salvas } = await sb.from("chaves_push").select("publica, privada").eq("id", 1).single();
  return salvas!;
}

function textoFaltam(minutos: number): string {
  if (minutos < MINUTOS_POR_HORA) return `${minutos} min`;
  const h = Math.floor(minutos / MINUTOS_POR_HORA), m = minutos % MINUTOS_POR_HORA;
  const horas = h === 1 ? "1 hora" : `${h} horas`;
  return m ? `${horas} e ${m} min` : horas;
}

async function enviar(sb: SupabaseClient, i: Inscricao, corpo: string): Promise<boolean> {
  try {
    await webpush.sendNotification(
      { endpoint: i.endpoint, keys: { p256dh: i.p256dh, auth: i.auth } },
      JSON.stringify({ title: i.titulo || TITULO_PADRAO, body: corpo }),
      { TTL: TTL_SEGUNDOS },
    );
    return true;
  } catch (e) {
    const status = (e as { statusCode?: number }).statusCode ?? 0;
    if (STATUS_INSCRICAO_EXPIRADA.includes(status)) await sb.from("push_inscricoes").delete().eq("id", i.id);
    console.error("Falha no push", status, (e as Error).message);
    return false;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const chaveServico = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, chaveServico, { auth: { persistSession: false } });

  let corpo: { tipo?: string; token?: string } = {};
  try { corpo = await req.json(); } catch { /* corpo vazio */ }

  try {
    const chaves = await obterChaves(sb);
    if (corpo.tipo === "chave") return json({ publica: chaves.publica });

    const { data: assunto } = await sb.from("configuracao").select("valor").eq("chave", "vapid_assunto").single();
    webpush.setVapidDetails(assunto!.valor, chaves.publica, chaves.privada);

    if (corpo.tipo === "teste") {
      const { data, error } = await sb.rpc("inscricoes_da_sessao", { p_token: corpo.token });
      if (error) return json({ erro: "Sessão inválida." }, 401);
      let enviados = 0;
      for (const i of data as Inscricao[]) if (await enviar(sb, i, "Tudo certo! Os lembretes estão ativados.")) enviados++;
      return json({ enviados });
    }

    const { data: pendentes, error } = await sb.rpc("lembretes_pendentes");
    if (error) throw error;
    const hora = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: FUSO_HORARIO });
    let enviados = 0;
    for (const p of pendentes as (Inscricao & { inscricao_id: number; agendamento_id: number; inicio: string; titulo: string })[]) {
      const inicio = new Date(p.inicio);
      const faltam = Math.max(1, Math.round((inicio.getTime() - Date.now()) / MS_POR_MINUTO));
      const texto = `Seu atendimento das ${hora.format(inicio)} começa em ${textoFaltam(faltam)}.`;
      const ok = await enviar(sb, { id: p.inscricao_id, endpoint: p.endpoint, p256dh: p.p256dh, auth: p.auth, titulo: p.titulo }, texto);
      if (ok) {
        await sb.from("lembretes_enviados").insert({ agendamento_id: p.agendamento_id, inscricao_id: p.inscricao_id });
        enviados++;
      }
    }
    return json({ pendentes: pendentes.length, enviados });
  } catch (e) {
    console.error(e);
    return json({ erro: "Falha ao processar lembretes." }, 500);
  }
});
