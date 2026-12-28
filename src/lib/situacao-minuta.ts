/** Situação de uma minuta (docs/PLANO-documentos.md): pode ser lida também nos componentes do navegador. */
export type SituacaoMinuta = "minuta" | "aguardando_assinatura" | "assinado";
export const ROTULO_SITUACAO: Record<SituacaoMinuta, string> = {
  minuta: "Minuta",
  aguardando_assinatura: "Aguardando assinatura",
  assinado: "Assinado",
};
