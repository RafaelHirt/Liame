import { renderToReactElement } from "@tiptap/static-renderer/pm/react";
import { type ConteudoDocumento, conteudoValido, EXTENSOES } from "@/lib/documento-formatado";

/** Documento com formatação, só leitura (sem HTML cru: o renderizador monta elementos React). */
export function DocumentoLido({ conteudo, texto }: { conteudo: ConteudoDocumento | null | undefined; texto: string }) {
  if (!conteudo || !conteudoValido(conteudo)) return <div className="whitespace-pre-line">{texto}</div>;
  return <div className="texto-liame">{renderToReactElement({ content: conteudo, extensions: EXTENSOES })}</div>;
}
