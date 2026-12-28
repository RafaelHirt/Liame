// Fase 2.5i · Edge Function ler-importacao (Deno, Supabase).
//
// Recebe SÓ o id da importação e o token de quem pediu. iniciar_leitura (com esse token) confere a
// permissão, encerra tentativa vencida, reserva cota e orçamento e devolve os caminhos registrados
// pelo banco. A resposta é 202; a leitura continua em segundo plano (EdgeRuntime.waitUntil) e grava
// com registrar_resultado_leitura (chave de serviço). A IA nunca grava na estrutura: só propõe.
//
// Segredos (Supabase › Edge Functions › Secrets): ANTHROPIC_API_KEY. SUPABASE_URL, a chave pública e
// a chave de serviço o Supabase injeta. LIAME_IA_SIMULADA=1 só no ambiente local e no CI (recusado
// quando plataforma_config.ambiente = 'producao').

import Anthropic from "npm:@anthropic-ai/sdk@1.24.0";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.121.0";
import { encodeBase64 } from "jsr:@std/encoding@1/base64";
import {
  type ArquivoLido,
  custoDaLeitura,
  type Destino,
  ESQUEMA_PROPOSTA,
  INSTRUCOES,
  montarConteudo,
  type Papel,
  type Proposta,
  type TipoArquivo,
  tipoPelosBytes,
  validarProposta,
} from "../_shared/importacao.ts";

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Arquivo = { id: string; papel: Papel; caminho: string; tipo: TipoArquivo; bytes: number; sha256: string };
type Inicio = {
  ok: boolean;
  erro?: string;
  tentativa: string;
  modelo: string;
  max_tokens: number;
  reserva_usd: number;
  ambiente: string;
  destino: Destino;
  arquivos: Arquivo[];
  siglas: string[];
};
type Resultado = {
  proposta?: Proposta;
  falha?: "tecnica" | "arquivo_alterado" | "recusa" | "esquema" | "limite";
  modelo?: string;
  entrada?: number;
  saida?: number;
  custo?: number;
  incerto?: boolean;
};

function resposta(corpo: unknown, status = 200) {
  return new Response(JSON.stringify(corpo), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

function chavePublica() {
  return Deno.env.get("SUPABASE_ANON_KEY") ?? JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ?? "{}").default ?? "";
}
function chaveServico() {
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}").default ?? "";
}

async function sha256(b: Uint8Array) {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", b));
  return Array.from(h, (x) => x.toString(16).padStart(2, "0")).join("");
}

async function gravar(servico: SupabaseClient, tentativa: string, r: Resultado) {
  const { error } = await servico.rpc("registrar_resultado_leitura", {
    p_tentativa: tentativa,
    p_proposta: r.proposta ?? null,
    p_falha: r.proposta ? null : (r.falha ?? "tecnica"),
    p_modelo: r.modelo ?? null,
    p_tokens_entrada: r.entrada ?? null,
    p_tokens_saida: r.saida ?? null,
    p_custo_usd: r.custo ?? null,
    p_custo_incerto: r.incerto ?? false,
  });
  // Sem conteúdo do documento nos logs: só o código do erro.
  if (error) console.error("registrar_resultado_leitura", error.code);
}

/** Proposta fixa do modo simulado (testes): nenhum documento sai do ambiente. */
function propostaSimulada(destino: Destino): Proposta {
  if (destino === "ente") {
    return {
      titulo: "Organograma de ente de teste",
      unidade_sugerida: null,
      caixas: [
        { ref: "c1", nome: "Gabinete do Secretário", sigla_sugerida: "GABT", ligada_a_ref: null, e_diretoria_sugerida: false, conferir: false, motivo: "" },
        { ref: "c2", nome: "Superintendência de Testes", sigla_sugerida: "SUPT", ligada_a_ref: "c1", e_diretoria_sugerida: false, conferir: false, motivo: "" },
        { ref: "c3", nome: "Coordenação de Ensaios", sigla_sugerida: "COENS", ligada_a_ref: "c2", e_diretoria_sugerida: false, conferir: true, motivo: "Ligação pouco nítida." },
      ],
      ligacoes_consultivas: [],
      cargos: [],
      observacoes: ["Documento de teste."],
    };
  }
  return {
    titulo: "Organograma de teste",
    unidade_sugerida: destino === "nova_unidade" ? { nome: "Hospital de Teste Importado", sigla: "HTI" } : null,
    caixas: [
      { ref: "c1", nome: "Conselho de Administração", sigla_sugerida: "CONSAD", ligada_a_ref: null, e_diretoria_sugerida: false, conferir: true, motivo: "Acima da diretoria." },
      { ref: "c2", nome: "Diretoria Geral", sigla_sugerida: "DG", ligada_a_ref: null, e_diretoria_sugerida: true, conferir: false, motivo: "" },
      { ref: "c3", nome: "Gerência Administrativa", sigla_sugerida: "GEADM", ligada_a_ref: "c2", e_diretoria_sugerida: false, conferir: false, motivo: "" },
      { ref: "c4", nome: "Gerência de Enfermagem", sigla_sugerida: "GENF", ligada_a_ref: "c2", e_diretoria_sugerida: false, conferir: true, motivo: "Ligação pouco nítida." },
      { ref: "c5", nome: "Coordenação de Compras", sigla_sugerida: "COMP", ligada_a_ref: "c3", e_diretoria_sugerida: false, conferir: false, motivo: "" },
    ],
    ligacoes_consultivas: [{ de_ref: "c1", para_ref: "c2" }],
    cargos: [
      { nome: "Gerente administrativo", caixa_ref: "c3", conferir: false },
      { nome: "Enfermeiro supervisor", caixa_ref: "c4", conferir: false },
    ],
    observacoes: ["Documento de teste."],
  };
}

async function lerComIa(inicio: Inicio, arquivos: ArquivoLido[], chave: string): Promise<Resultado> {
  // Sem retentativa automática: uma falha de rede depois do envio pode já ter sido cobrada (I2).
  const cliente = new Anthropic({ apiKey: chave, maxRetries: 0, timeout: 6 * 60 * 1000 });
  // deno-lint-ignore no-explicit-any
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const messages = [{ role: "user" as const, content: montarConteudo(arquivos, inicio.destino, inicio.siglas) as any }];
  const output_config = { effort: "high" as const, format: { type: "json_schema" as const, schema: ESQUEMA_PROPOSTA } };
  // I3 da auditoria do PR #13: conta os tokens exatos (sem custo) e não envia se a leitura puder
  // passar da reserva feita para este conjunto de arquivos, ao maior preço por token (US$ 5 / 25).
  // A contagem também transmite o documento à Anthropic: só chega aqui o que já passou pela
  // verificação no servidor e pela D20 (iniciar_leitura recusa antes).
  try {
    // O esquema da resposta entra na margem de 10% e nos 10 mil tokens fixos da reserva.
    const contagem = await cliente.messages.countTokens({ model: inicio.modelo, system: INSTRUCOES, messages });
    const teto = (contagem.input_tokens * 1.1 * 5 + inicio.max_tokens * 25) / 1_000_000;
    if (teto > inicio.reserva_usd) return { falha: "limite", custo: 0 };
  } catch (e) {
    if (e instanceof Anthropic.APIError && e.status === 413) return { falha: "limite", custo: 0 };
    return { falha: "tecnica", custo: 0 };
  }
  try {
    const stream = cliente.beta.messages.stream({
      model: inicio.modelo,
      max_tokens: inicio.max_tokens,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      thinking: { type: "adaptive" },
      output_config,
      system: INSTRUCOES,
      messages,
    });
    const m = await stream.finalMessage();
    const usouReserva = (m.usage.iterations ?? []).some((i: { type: string }) => i.type === "fallback_message");
    const uso = custoDaLeitura(usouReserva ? "reserva" : m.model, m.usage);
    const base = { modelo: m.model, entrada: uso.entrada, saida: uso.saida, custo: uso.usd };
    if (m.stop_reason === "refusal") return { ...base, falha: "recusa" };
    if (m.stop_reason === "max_tokens") return { ...base, falha: "limite" };
    if (m.stop_reason !== "end_turn") return { ...base, falha: "esquema" };
    const textoJson = m.content.flatMap((b: { type: string; text?: string }) => (b.type === "text" && b.text ? [b.text] : [])).join("");
    let bruto: unknown = null;
    try {
      bruto = JSON.parse(textoJson);
    } catch {
      return { ...base, falha: "esquema" };
    }
    const proposta = validarProposta(bruto);
    return proposta ? { ...base, proposta } : { ...base, falha: "esquema" };
  } catch (e) {
    // Erro com código HTTP 4xx: a API recusou antes de processar (sem cobrança). 413 e 400 com
    // documento grande = limite. Rede, tempo esgotado e 5xx: cobrança incerta (reserva mantida).
    if (e instanceof Anthropic.APIError && typeof e.status === "number" && e.status >= 400 && e.status < 500) {
      return { falha: e.status === 413 || e.status === 400 ? "limite" : "tecnica", custo: 0 };
    }
    return { falha: "tecnica", incerto: true };
  }
}

async function processar(inicio: Inicio, servico: SupabaseClient, simulada: boolean) {
  try {
    const lidos: ArquivoLido[] = [];
    for (const a of inicio.arquivos) {
      const { data, error } = await servico.storage.from("importacao").download(a.caminho);
      if (error || !data) return await gravar(servico, inicio.tentativa, { falha: "arquivo_alterado", custo: 0 });
      const bytes = new Uint8Array(await data.arrayBuffer());
      // Confere o arquivo efetivamente processado contra o registro do banco (B2).
      if (bytes.byteLength !== a.bytes || tipoPelosBytes(bytes) !== a.tipo || (await sha256(bytes)) !== a.sha256) {
        return await gravar(servico, inicio.tentativa, { falha: "arquivo_alterado", custo: 0 });
      }
      lidos.push({ papel: a.papel, tipo: a.tipo, base64: simulada ? "" : encodeBase64(bytes) });
    }
    if (simulada) {
      await new Promise((r) => setTimeout(r, 1500));
      return await gravar(servico, inicio.tentativa, { proposta: propostaSimulada(inicio.destino), modelo: "simulada", entrada: 0, saida: 0, custo: 0 });
    }
    const chave = Deno.env.get("ANTHROPIC_API_KEY") ?? "";
    await gravar(servico, inicio.tentativa, await lerComIa(inicio, lidos, chave));
  } catch (e) {
    console.error("ler-importacao", e instanceof Error ? e.name : "erro");
    await gravar(servico, inicio.tentativa, { falha: "tecnica", incerto: true });
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return resposta({ ok: false, erro: "metodo" }, 405);
  const token = req.headers.get("Authorization") ?? "";
  if (!token.startsWith("Bearer ")) return resposta({ ok: false, erro: "sem_sessao" }, 401);
  let id = "";
  try {
    id = String((await req.json())?.importacao_id ?? "");
  } catch {
    // corpo inválido: cai na checagem abaixo
  }
  if (!UUID.test(id)) return resposta({ ok: false, erro: "pedido_invalido" }, 400);

  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const usuario = createClient(url, chavePublica(), {
    global: { headers: { Authorization: token } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await usuario.rpc("iniciar_leitura", { p_importacao: id });
  if (error) return resposta({ ok: false, erro: error.code === "PGRST301" || error.code === "42501" ? "sem_sessao" : "falha" }, 400);
  const inicio = data as Inicio;
  if (!inicio?.ok) return resposta({ ok: false, erro: inicio?.erro ?? "falha" }, 409);

  const servico = createClient(url, chaveServico(), { auth: { persistSession: false, autoRefreshToken: false } });
  const simulada = Deno.env.get("LIAME_IA_SIMULADA") === "1";
  if (simulada && inicio.ambiente === "producao") {
    await gravar(servico, inicio.tentativa, { falha: "tecnica", custo: 0 });
    return resposta({ ok: false, erro: "configuracao" }, 500);
  }
  if (!simulada && !Deno.env.get("ANTHROPIC_API_KEY")) {
    await gravar(servico, inicio.tentativa, { falha: "tecnica", custo: 0 });
    return resposta({ ok: false, erro: "ia_indisponivel" }, 503);
  }
  EdgeRuntime.waitUntil(processar(inicio, servico, simulada));
  return resposta({ ok: true, tentativa: inicio.tentativa }, 202);
});
