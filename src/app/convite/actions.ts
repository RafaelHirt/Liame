"use server";

import { isAuthSessionMissingError } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { z } from "zod";
import { COOKIE_ENTIDADE } from "@/lib/escolha-entidade";
import { clienteAdministrativo } from "@/lib/supabase/admin";
import { criarClienteServidor } from "@/lib/supabase/server";

// Aceite do convite (Fase 2.5b1, D2/D8). O link chega no fragmento (#), lido só no navegador e
// enviado aqui no corpo do pedido: nunca vai para URL de servidor, log ou registro. Mensagens
// genéricas: nada revela se um e-mail tem conta ou se outro convite existe.

const token = z.string().regex(/^[A-Za-z0-9_-]{32,64}$/);
const LINK_INVALIDO = "Este link de convite não vale mais (vencido, já usado ou cancelado). Peça um novo a quem fez o convite.";

export type InfoConvite = { valido: false } | { valido: true; entidade: string; email: string; podeCriarConta: boolean };

export async function consultarConvite(t: string): Promise<InfoConvite> {
  const r = token.safeParse(t);
  if (!r.success) return { valido: false };
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.rpc("consultar_convite", { p_token: r.data });
  const c = data as { valido: boolean; entidade?: string; email?: string; pode_criar_conta?: boolean } | null;
  if (error || !c?.valido) return { valido: false };
  return { valido: true, entidade: c.entidade ?? "", email: c.email ?? "", podeCriarConta: Boolean(c.pode_criar_conta) && clienteAdministrativo() !== null };
}

/** Resultado de desconectar a conta aberta antes de mostrar um convite (C16). */
export type SaidaAnterior = "sem_sessao" | "encerrada" | "falhou" | "convite_invalido";

/**
 * C16 do plano de melhorias: abrir um segundo convite no mesmo navegador não pode continuar na conta
 * de quem estava conectado. A ação confere ela mesma o convite (B1 da auditoria do PR #23: nunca
 * desconecta sem um convite válido) e encerra só a sessão deste navegador (`scope: "local"`, nunca
 * as outras da conta). Falha ao sair é "falhou", não "sem_sessao": a tela não libera o formulário.
 */
export async function encerrarSessaoAnterior(t: string): Promise<SaidaAnterior> {
  const r = token.safeParse(t);
  if (!r.success) return "convite_invalido";
  try {
    const supabase = await criarClienteServidor();
    const { data: info, error: erroConvite } = await supabase.rpc("consultar_convite", { p_token: r.data });
    if (erroConvite || !(info as { valido?: boolean } | null)?.valido) return "convite_invalido";
    // B1 da 2ª auditoria: só a falta de sessão é "sem_sessao". Qualquer outro estado (usuário,
    // erro do serviço, sessão inválida) passa pela saída local, que limpa os cookies; se ela
    // falhar, "falhou" e o formulário não aparece.
    const { data, error: erroUsuario } = await supabase.auth.getUser();
    if (!data.user && isAuthSessionMissingError(erroUsuario)) return "sem_sessao";
    const { error } = await supabase.auth.signOut({ scope: "local" });
    if (error) return "falhou";
    (await cookies()).delete(COOKIE_ENTIDADE);
    return "encerrada";
  } catch {
    return "falhou";
  }
}

export type ResultadoAceite = { ok: false; mensagem: string } | { ok: true; aguardaConfirmacao: boolean; perfis: number; entidadeAtiva: boolean };

export async function aceitarConvite(entrada: { token: string; email: string; senha: string; repetir: string }): Promise<ResultadoAceite> {
  const r = z
    .object({
      token,
      email: z.email("Informe o seu e-mail."),
      senha: z.string().min(8, "A senha precisa ter pelo menos 8 caracteres.").max(72, "Senha longa demais."),
      repetir: z.string(),
    })
    .safeParse(entrada);
  if (!r.success) return { ok: false, mensagem: r.error.issues[0]?.path[0] === "token" ? LINK_INVALIDO : (r.error.issues[0]?.message ?? "Confira os campos.") };
  const { email, senha } = r.data;
  const supabase = await criarClienteServidor();

  const { data: info } = await supabase.rpc("consultar_convite", { p_token: r.data.token, p_email: email });
  const c = info as { valido: boolean; email_confere?: boolean; pode_criar_conta?: boolean } | null;
  if (!c?.valido) return { ok: false, mensagem: LINK_INVALIDO };
  if (!c.email_confere) return { ok: false, mensagem: "Este não é o e-mail do convite. Use o e-mail para o qual o convite foi feito." };

  // Homologação com e-mail de teste: cria a conta com a senha escolhida (o link de uso único já
  // comprova o e-mail). Conta que já existe segue para a entrada com a senha dela.
  const admin = c.pode_criar_conta ? clienteAdministrativo() : null;
  if (admin) {
    if (senha !== r.data.repetir) return { ok: false, mensagem: "As senhas não são iguais." };
    const { error } = await admin.auth.admin.createUser({ email, password: senha, email_confirm: true });
    if (error && error.code !== "email_exists" && error.status !== 422) {
      return { ok: false, mensagem: "Não foi possível criar a conta agora. Tente de novo em instantes." };
    }
  }

  const { error: erroEntrada } = await supabase.auth.signInWithPassword({ email, password: senha });
  if (erroEntrada) {
    return { ok: false, mensagem: "Não foi possível entrar com essa senha. Se você já tem conta no Liame, use a senha dela." };
  }
  (await cookies()).delete(COOKIE_ENTIDADE);

  const { data, error } = await supabase.rpc("aceitar_convite", { p_token: r.data.token });
  const resp = data as { ok: boolean; erro?: string; perfis?: number; aguarda_confirmacao?: boolean; entidade_ativa?: boolean } | null;
  if (error || !resp?.ok) {
    // Só a sessão aberta aqui (B2 da auditoria do PR #21): nunca derruba as outras da conta.
    await supabase.auth.signOut({ scope: "local" });
    return { ok: false, mensagem: resp?.erro === "convite_utilizado" ? "Este convite já foi usado. Entre pela página de login." : LINK_INVALIDO };
  }
  return { ok: true, aguardaConfirmacao: Boolean(resp.aguarda_confirmacao), perfis: Number(resp.perfis ?? 0), entidadeAtiva: Boolean(resp.entidade_ativa) };
}
