import Link from "next/link";
import { montarArvore } from "@/lib/arvore";
import type { DocumentoItem } from "@/lib/processos";
import { formatarData } from "@/lib/formato";

// Árvore do processo no estilo do SEI, invertida (pacote D, decisão D-1 do Rafael): o último
// documento em cima, a raiz (número do processo) embaixo, pastas de 20 em romanos.

// Nome na árvore, como no SEI ("Despacho …", "Ofício …"): o título quando já começa pelo tipo.
const TIPO_CURTO: Record<DocumentoItem["tipo"], string> = { oficio_recebido: "Ofício", despacho: "Despacho", oficio_resposta: "Ofício" };
export function nomeNaArvore(doc: Pick<DocumentoItem, "tipo" | "titulo">): string {
  const tipo = TIPO_CURTO[doc.tipo];
  return doc.titulo.toLocaleLowerCase("pt-BR").startsWith(tipo.toLocaleLowerCase("pt-BR")) ? doc.titulo : `${tipo} · ${doc.titulo}`;
}

const COR: Record<DocumentoItem["tipo"], string> = {
  oficio_recebido: "text-info",
  despacho: "text-marca",
  oficio_resposta: "text-alerta",
};

function IconeDocumento({ tipo }: { tipo: DocumentoItem["tipo"] }) {
  if (tipo === "oficio_recebido") {
    return (
      <svg aria-hidden="true" viewBox="0 0 20 20" width="16" height="16" className={`shrink-0 ${COR[tipo]}`} fill="currentColor">
        <path d="M2 5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5Zm2.3-.2 5.7 4.6 5.7-4.6H4.3Z" />
      </svg>
    );
  }
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" width="16" height="16" className={`shrink-0 ${COR[tipo]}`} fill="currentColor">
      <path d="M5 2h7l4 4v11a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1Zm7 0v4h4" />
      <path d="M12 2v4h4" fill="none" stroke="white" strokeOpacity=".7" />
    </svg>
  );
}

function IconePasta({ aberta }: { aberta?: boolean }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" width="18" height="18" className="shrink-0 text-[#e8b84a]" fill="currentColor">
      {aberta ? (
        <path d="M2 5a1 1 0 0 1 1-1h4l2 2h7a1 1 0 0 1 1 1v1H5.5a1 1 0 0 0-.95.7L2 15V5Zm3.2 4h12.6l-2.3 7H2.9l2.3-7Z" />
      ) : (
        <path d="M2 5a1 1 0 0 1 1-1h4l2 2h8a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V5Z" />
      )}
    </svg>
  );
}

export function ArvoreProcesso({
  nup,
  documentos,
  selecionado,
  href,
}: {
  nup: string;
  documentos: DocumentoItem[];
  /** id do documento aberto, ou "raiz" quando o número do processo está selecionado. */
  selecionado: string;
  href: (doc: string) => string;
}) {
  const { pastas, semPastas, total } = montarArvore(documentos, selecionado);
  const item =
    "flex min-h-8 items-center gap-2 rounded-md px-2 py-1 text-[13px] hover:bg-papel aria-[current=true]:bg-marca-suave aria-[current=true]:font-semibold";

  const lista = (itens: (typeof pastas)[number]["itens"]) => (
    <ul className={semPastas ? "" : "ml-4 border-l border-dotted border-linha pl-2"}>
      {itens.map(({ doc, numero }) => (
        <li key={doc.id} data-doc-numero={numero} data-doc-tipo={doc.tipo}>
          <Link
            href={href(doc.id)}
            prefetch={false}
            scroll={false}
            aria-current={doc.id === selecionado ? "true" : undefined}
            title={`${doc.autor_caminho} · ${formatarData(doc.criado_em)}`}
            className={item}
          >
            <IconeDocumento tipo={doc.tipo} />
            <span className="min-w-0 truncate">{nomeNaArvore(doc)}</span>
            <span className="ml-auto shrink-0 font-mono text-[11px] text-apagado">({numero})</span>
          </Link>
        </li>
      ))}
    </ul>
  );

  return (
    <nav aria-label="Árvore do processo" className="rounded-cartao border border-linha bg-cartao p-2" data-testid="arvore">
      <p className="px-2 pb-1 pt-1 text-[11px] uppercase tracking-wider text-apagado">
        {total} {total === 1 ? "documento" : "documentos"} · o mais recente em cima
      </p>
      {semPastas ? (
        pastas[0] && lista(pastas[0].itens)
      ) : (
        <ul>
          {pastas.map((p) => (
            <li key={p.numero}>
              <details open={p.aberta} className="group" data-pasta={p.romano}>
                <summary className="flex min-h-8 cursor-pointer list-none items-center gap-2 rounded-md px-2 py-1 text-[13px] font-medium hover:bg-papel">
                  <span aria-hidden className="w-3 font-mono text-[11px] text-apagado group-open:hidden">
                    +
                  </span>
                  <span aria-hidden className="hidden w-3 font-mono text-[11px] text-apagado group-open:inline">
                    −
                  </span>
                  <IconePasta />
                  {p.romano}
                  <span className="sr-only">
                    , documentos {p.itens.at(-1)?.numero} a {p.itens[0]?.numero}
                  </span>
                </summary>
                {lista(p.itens)}
              </details>
            </li>
          ))}
        </ul>
      )}
      <Link
        href={href("raiz")}
        prefetch={false}
        scroll={false}
        aria-current={selecionado === "raiz" ? "true" : undefined}
        className={`${item} mt-1 border-t border-linha-2 pt-2 font-mono`}
        data-testid="arvore-raiz"
      >
        <IconePasta aberta />
        <span className="text-info">{nup}</span>
        <span className="ml-auto font-sans text-[11px] font-normal text-apagado">raiz</span>
      </Link>
      <a href="#andamento" className="mt-1 flex items-center gap-2 rounded-md px-2 py-1.5 text-[13px] text-marca hover:bg-papel">
        <svg aria-hidden="true" viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="9" cy="9" r="5.5" />
          <path d="m13.5 13.5 4 4" />
        </svg>
        Consultar andamento
      </a>
    </nav>
  );
}
