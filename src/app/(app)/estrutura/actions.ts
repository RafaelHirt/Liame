"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import type { EstadoForm } from "@/components/formulario";
import { mensagemDeErro } from "@/lib/erros";
import { normalizarSigla, SIGLA_REGEX } from "@/lib/formato";
import { conferirEntidade } from "@/lib/entidade-do-formulario";
import { obterSessao } from "@/lib/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";

const sigla = z
  .string()
  .transform(normalizarSigla)
  .pipe(z.string().regex(SIGLA_REGEX, "Sigla: 2 a 12 letras ou números, sem espaços."));
const siglaOrgao = z
  .string()
  .transform(normalizarSigla)
  .pipe(z.string().regex(/^[A-Z0-9]{2,12}(\/[A-Z0-9]{2,12}){0,3}$/, "Use o formato ÓRGÃO/SETOR, ex.: SES/COFIN."));
const nome = z.string().trim().min(2, "Informe o nome.").max(200);
const marcado = z.preprocess((v) => v === "on", z.boolean());

function primeiraMensagem(erro: z.ZodError): string {
  return erro.issues[0]?.message ?? "Confira os campos.";
}

/** Garante que quem chama é admin da entidade em uso (o RLS também bloqueia; aqui damos uma mensagem clara). */
async function exigirAdmin(dados: FormData) {
  const s = await obterSessao({ uso: "estrutura" });
  // Formulário aberto em outra entidade (troca em outra aba): nada é gravado.
  const trocou = conferirEntidade(dados, s);
  if (trocou) return { erro: trocou };
  if (!s.eAdmin) return { erro: { mensagem: "Só a administração da entidade altera a estrutura." } as EstadoForm };
  return { sessao: s };
}

export async function criarUnidade(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { sessao, erro } = await exigirAdmin(dados);
  if (!sessao) return erro;
  const r = z
    .object({ sigla, nome, ente_id: z.union([z.uuid(), z.literal("")]).transform((v) => v || null) })
    .safeParse({ sigla: dados.get("sigla"), nome: dados.get("nome"), ente_id: dados.get("ente_id") ?? "" });
  if (!r.success) return { mensagem: primeiraMensagem(r.error) };

  const supabase = await criarClienteServidor();
  // criar_unidade já cria a Diretoria e vincula ao ente público escolhido.
  const { data, error } = await supabase.rpc("criar_unidade", {
    p_entidade: sessao.entidade.id,
    p_sigla: r.data.sigla,
    p_nome: r.data.nome,
    p_ente: r.data.ente_id,
  });
  if (error) return { mensagem: mensagemDeErro(error) };
  const res = data as { ok: boolean; erro?: string } | null;
  if (!res?.ok) return { mensagem: mensagemDeErro({ hint: res?.erro ?? "sem_permissao" }) };
  refresh();
  return { ok: true, mensagem: `Unidade ${r.data.sigla} criada.` };
}

export async function criarArea(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { sessao, erro } = await exigirAdmin(dados);
  if (!sessao) return erro;
  const r = z
    .object({
      unidade_id: z.union([z.uuid(), z.literal("")]).transform((v) => v || null),
      sigla,
      nome,
      e_diretoria: marcado,
      recebe_ciencia: marcado,
    })
    .safeParse({
      unidade_id: dados.get("unidade_id") ?? "",
      sigla: dados.get("sigla"),
      nome: dados.get("nome"),
      e_diretoria: dados.get("e_diretoria"),
      recebe_ciencia: dados.get("recebe_ciencia"),
    });
  if (!r.success) return { mensagem: primeiraMensagem(r.error) };
  if (r.data.e_diretoria && !r.data.unidade_id) {
    return { mensagem: "Só áreas de uma unidade podem ser marcadas como diretoria da unidade." };
  }

  const supabase = await criarClienteServidor();
  const { error } = await supabase.from("area").insert({ entidade_id: sessao.entidade.id, ...r.data });
  if (error) {
    return {
      mensagem:
        error.code === "23505" && r.data.e_diretoria
          ? "Esta unidade já tem diretoria, ou a sigla já existe."
          : mensagemDeErro(error),
    };
  }
  refresh();
  return { ok: true, mensagem: `Área ${r.data.sigla} criada.` };
}

export async function criarOrgao(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { sessao, erro } = await exigirAdmin(dados);
  if (!sessao) return erro;
  const r = z.object({ sigla: siglaOrgao, nome }).safeParse({ sigla: dados.get("sigla"), nome: dados.get("nome") });
  if (!r.success) return { mensagem: primeiraMensagem(r.error) };

  const supabase = await criarClienteServidor();
  const { error } = await supabase.from("orgao_externo").insert({ entidade_id: sessao.entidade.id, ...r.data });
  if (error) return { mensagem: mensagemDeErro(error) };
  refresh();
  return { ok: true, mensagem: `Órgão ${r.data.sigla} cadastrado.` };
}

const alternar = z.object({
  tabela: z.enum(["unidade", "area", "orgao_externo"]),
  id: z.uuid(),
  ativo: z.enum(["true", "false"]).transform((v) => v === "true"),
});

/** Ativa ou desativa um item da estrutura. Nada é apagado: o histórico continua apontando para ele. */
export async function alternarAtivo(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { sessao, erro } = await exigirAdmin(dados);
  if (!sessao) return erro;
  const r = alternar.safeParse({ tabela: dados.get("tabela"), id: dados.get("id"), ativo: dados.get("ativo") });
  if (!r.success) return { mensagem: "Pedido inválido." };
  const coluna = r.data.tabela === "orgao_externo" ? "ativo" : "ativa";
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase
    .from(r.data.tabela)
    .update({ [coluna]: r.data.ativo })
    .eq("id", r.data.id)
    .eq("entidade_id", sessao.entidade.id)
    .select("id");
  if (error) {
    return {
      mensagem:
        error.code === "23505" && r.data.tabela === "area" && r.data.ativo
          ? "A unidade já tem outra diretoria ativa. Desative-a antes de reativar esta."
          : mensagemDeErro(error),
    };
  }
  if (!data?.length) return { mensagem: "Item não encontrado ou sem permissão." };
  refresh();
  return { ok: true };
}

/** Marca uma área ativa como diretoria da unidade (usada na troca de diretoria). */
export async function marcarDiretoria(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { sessao, erro } = await exigirAdmin(dados);
  if (!sessao) return erro;
  const id = z.uuid().safeParse(dados.get("id"));
  if (!id.success) return { mensagem: "Pedido inválido." };
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase
    .from("area")
    .update({ e_diretoria: true })
    .eq("id", id.data)
    .eq("entidade_id", sessao.entidade.id)
    .select("id");
  if (error) {
    return {
      mensagem:
        error.code === "23505" ? "A unidade já tem uma diretoria ativa. Desative-a antes." : mensagemDeErro(error),
    };
  }
  if (!data?.length) return { mensagem: "Área não encontrada ou sem permissão." };
  refresh();
  return { ok: true };
}

/** Move os processos abertos de uma área para outra da entidade, com andamento em cada processo. */
export async function redistribuirProcessos(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { sessao, erro } = await exigirAdmin(dados);
  if (!sessao) return erro;
  const r = z.object({ origem_id: z.uuid(), destino_id: z.uuid({ message: "Escolha a área de destino." }) }).safeParse({
    origem_id: dados.get("origem_id"),
    destino_id: dados.get("destino_id"),
  });
  if (!r.success) return { mensagem: r.error.issues[0]?.message ?? "Pedido inválido." };
  const admin = sessao.perfisNaEntidade.find((p) => p.papel === "admin_entidade");
  if (!admin) return { mensagem: "Só a administração da entidade redistribui processos." };
  const supabase = await criarClienteServidor(admin.id);
  const { data, error } = await supabase.rpc("redistribuir_processos", {
    p_perfil: admin.id,
    p_origem: r.data.origem_id,
    p_destino: r.data.destino_id,
  });
  if (error) return { mensagem: mensagemDeErro(error) };
  refresh();
  const r2 = data as { processos: number; retornos_transferidos: number; retornos_cancelados: number };
  const partes = [
    r2.processos === 1 ? "1 processo redistribuído" : `${r2.processos} processos redistribuídos`,
    r2.retornos_transferidos ? `${r2.retornos_transferidos} retorno(s) programado(s) transferido(s)` : null,
    r2.retornos_cancelados ? `${r2.retornos_cancelados} retorno(s) programado(s) cancelado(s), com registro no andamento` : null,
  ].filter(Boolean);
  return { ok: true, mensagem: `${partes.join("; ")}.` };
}

const idOpcional = z.union([z.uuid(), z.literal("")]).transform((v) => v || null);

/**
 * Fase 2.5a: a administração edita o nome, a especialidade e o "ligada a" da área (a sigla não
 * muda). O banco confere as regras do organograma e registra antes → depois.
 */
export async function salvarArea(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { sessao, erro } = await exigirAdmin(dados);
  if (!sessao) return erro;
  const r = z
    .object({ id: z.uuid(), nome, especialidade_id: idOpcional, ligada_a_id: idOpcional })
    .safeParse({
      id: dados.get("id"),
      nome: dados.get("nome"),
      especialidade_id: dados.get("especialidade_id") ?? "",
      ligada_a_id: dados.get("ligada_a_id") ?? "",
    });
  if (!r.success) return { mensagem: primeiraMensagem(r.error) };
  const { id, ...campos } = r.data;
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.from("area").update(campos).eq("id", id).eq("entidade_id", sessao.entidade.id).select("id");
  if (error) return { mensagem: mensagemDeErro(error) };
  if (!data?.length) return { mensagem: "Área não encontrada ou sem permissão." };
  refresh();
  return { ok: true, mensagem: "Salvo." };
}

/** Pede ao Liame uma especialidade que não está no catálogo (a equipe aprova ou recusa). */
export async function pedirEspecialidade(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { sessao, erro } = await exigirAdmin(dados);
  if (!sessao) return erro;
  const r = z
    .object({
      nome: z.string().trim().min(2, "Informe o nome da especialidade.").max(80),
      motivo: z.string().trim().min(10, "Explique o motivo (10 a 500 caracteres).").max(500, "Explique o motivo (10 a 500 caracteres)."),
    })
    .safeParse({ nome: dados.get("nome"), motivo: dados.get("motivo") });
  if (!r.success) return { mensagem: primeiraMensagem(r.error) };
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.rpc("pedir_especialidade", { p_entidade: sessao.entidade.id, p_nome: r.data.nome, p_motivo: r.data.motivo });
  if (error) return { mensagem: mensagemDeErro(error) };
  if (!(data as { ok: boolean }).ok) return { mensagem: "Só a administração da entidade pede temas." };
  refresh();
  return { ok: true, mensagem: "Pedido enviado à equipe Liame." };
}

/**
 * Caixa máxima (docs/PLANO-caixa-sem-ninguem.md, seção 9): recebe quando a diretoria da unidade (ou a
 * Diretoria Executiva, no Corporativo) está sem usuários habilitados. Vazio = padrão (Diretoria
 * Executiva). O banco valida (ativa, Corporativo ou a própria unidade, diferente da diretoria) e
 * registra a troca.
 */
export async function definirCaixaMaxima(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { sessao, erro } = await exigirAdmin(dados);
  if (!sessao) return erro;
  const r = z
    .object({
      unidade_id: z.union([z.uuid(), z.literal("")]).transform((v) => v || null),
      area_id: z.union([z.uuid(), z.literal("")]).transform((v) => v || null),
    })
    .safeParse({ unidade_id: dados.get("unidade_id") ?? "", area_id: dados.get("area_id") ?? "" });
  if (!r.success) return { mensagem: "Pedido inválido." };
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.rpc("definir_caixa_maxima", {
    p_entidade: sessao.entidade.id,
    p_unidade: r.data.unidade_id,
    p_area: r.data.area_id,
  });
  if (error) return { mensagem: mensagemDeErro(error) };
  const res = data as { ok: boolean; erro?: string } | null;
  if (!res?.ok) return { mensagem: mensagemDeErro({ hint: res?.erro ?? "sem_permissao" }) };
  refresh();
  return { ok: true, mensagem: "Caixa máxima salva." };
}

/** Caixa do protocolo central (entrada simulada): uma caixa do Corporativo; vazio = Diretoria Executiva. */
export async function definirCaixaProtocolo(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { sessao, erro } = await exigirAdmin(dados);
  if (!sessao) return erro;
  const r = z.union([z.uuid(), z.literal("")]).transform((v) => v || null).safeParse(dados.get("area_id") ?? "");
  if (!r.success) return { mensagem: "Pedido inválido." };
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.rpc("definir_caixa_protocolo", { p_entidade: sessao.entidade.id, p_area: r.data });
  if (error) return { mensagem: mensagemDeErro(error) };
  const res = data as { ok: boolean; erro?: string } | null;
  if (!res?.ok) return { mensagem: mensagemDeErro({ hint: res?.erro ?? "sem_permissao" }) };
  refresh();
  return { ok: true, mensagem: "Caixa do protocolo salva." };
}

const idOuVazio = z.union([z.uuid(), z.literal("")]).transform((v) => v || null);

/** Ente público da Unidade: para quem ela envia os ofícios (os setores vêm do organograma do ente). */
export async function definirEnteUnidade(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { sessao, erro } = await exigirAdmin(dados);
  if (!sessao) return erro;
  const r = z.object({ unidade_id: z.uuid(), ente_id: idOuVazio }).safeParse({ unidade_id: dados.get("unidade_id"), ente_id: dados.get("ente_id") ?? "" });
  if (!r.success) return { mensagem: "Pedido inválido." };
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.rpc("definir_ente_unidade", { p_unidade: r.data.unidade_id, p_ente: r.data.ente_id });
  if (error) return { mensagem: mensagemDeErro(error) };
  const res = data as { ok: boolean; erro?: string } | null;
  if (!res?.ok) return { mensagem: mensagemDeErro({ hint: res?.erro ?? "sem_permissao" }) };
  refresh();
  return { ok: true, mensagem: "Ente público salvo." };
}

/** Protocolo da Unidade (entrada simulada): uma área da própria Unidade; vazio = usa o do Corporativo. */
export async function definirProtocoloUnidade(_: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const { sessao, erro } = await exigirAdmin(dados);
  if (!sessao) return erro;
  const r = z.object({ unidade_id: z.uuid(), area_id: idOuVazio }).safeParse({ unidade_id: dados.get("unidade_id"), area_id: dados.get("area_id") ?? "" });
  if (!r.success) return { mensagem: "Pedido inválido." };
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.rpc("definir_protocolo_unidade", { p_unidade: r.data.unidade_id, p_area: r.data.area_id });
  if (error) return { mensagem: mensagemDeErro(error) };
  const res = data as { ok: boolean; erro?: string } | null;
  if (!res?.ok) return { mensagem: mensagemDeErro({ hint: res?.erro ?? "sem_permissao" }) };
  refresh();
  return { ok: true, mensagem: "Protocolo da unidade salvo." };
}
