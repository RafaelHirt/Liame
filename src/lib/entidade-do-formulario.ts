import type { EstadoForm } from "@/components/formulario";
import type { Sessao } from "@/lib/sessao";

export const AVISO_ENTIDADE_TROCADA =
  "A entidade em uso foi alterada em outra aba. Para evitar alterações no cliente errado, confira a entidade antes de continuar.";

/**
 * Confere, no servidor, que o formulário foi aberto na entidade em uso agora (campo `_entidade`).
 * Sem o campo, ou com outra entidade, recusa (nada é gravado). O banco continua conferindo as
 * permissões de cada gravação.
 */
export function conferirEntidade(dados: FormData, s: Pick<Sessao, "entidade">): EstadoForm | null {
  const v = dados.get("_entidade");
  return typeof v === "string" && v === s.entidade.id ? null : { mensagem: AVISO_ENTIDADE_TROCADA };
}

/**
 * Para as ações presas a um perfil (processos, ferramentas da área): o perfil é da pessoa, mas de
 * outra entidade que não a em uso agora. Nada é gravado; a mensagem explica o porquê.
 */
export function perfilDeOutraEntidade(s: Pick<Sessao, "perfis" | "entidade">, perfilId: string): boolean {
  return s.perfis.some((p) => p.id === perfilId && p.entidade_id !== s.entidade.id);
}
