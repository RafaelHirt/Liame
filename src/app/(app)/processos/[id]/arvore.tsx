import Link from "next/link";
import { montarArvore, nomeNaArvore, TIPO_COMPLETO } from "@/lib/arvore";
import { PastaArvore } from "./pasta-arvore";
import type { DocumentoItem } from "@/lib/processos";
import { formatarData } from "@/lib/formato";

// Árvore do processo no estilo do SEI, invertida (pacote D, decisão D-1 do Rafael): o último
// documento em cima, a raiz (número do processo) embaixo, pastas de 20 em romanos.

// Ícones de contorno, na cor do texto do item (como no protótipo do Figma).
function IconeDocumento({ tipo }: { tipo: DocumentoItem["tipo"] }) {
  const base = { "aria-hidden": true, viewBox: "0 0 20 20", width: 16, height: 16, fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinejoin: "round" as const, className: "shrink-0" };
  if (tipo === "oficio_recebido") {
    return (
      <svg {...base}>
        <rect x="2.5" y="4" width="15" height="12" rx="1.5" />
        <path d="m3 5 7 5.5L17 5" />
      </svg>
    );
  }
  return (
    <svg {...base}>
      <path d="M5 2.5h6.5l3.5 3.5v11a.5.5 0 0 1-.5.5h-9.5a.5.5 0 0 1-.5-.5v-14a.5.5 0 0 1 .5-.5Z" />
      <path d="M11.5 2.5V6H15M7.5 10h5M7.5 13h5" />
    </svg>
  );
}

function IconePasta() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" width="18" height="18" className="shrink-0 text-marca" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">
      <path d="M2.5 5.5a1 1 0 0 1 1-1h4l2 2h7a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1h-13a1 1 0 0 1-1-1v-10Z" />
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
  // Visual do protótipo do Figma (pacote UX): linhas da árvore, item com título, autor e número.
  const item =
    "flex min-h-12 w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-tinta hover:bg-linha-2 aria-[current=true]:bg-marca-suave aria-[current=true]:font-bold aria-[current=true]:text-marca-escura aria-[current=true]:ring-1 aria-[current=true]:ring-inset aria-[current=true]:ring-[#c8e4dc]";
  const galho =
    "relative before:absolute before:top-1/2 before:left-[-13px] before:w-3 before:border-t before:border-[#c8d8d3]";

  const lista = (itens: (typeof pastas)[number]["itens"]) => (
    <ul className={`${semPastas ? "ml-1" : "ml-3"} grid gap-1 border-l border-[#c8d8d3] pl-3`}>
      {itens.map(({ doc, numero }) => (
        <li key={doc.id} data-doc-numero={numero} data-doc-tipo={doc.tipo} className={galho}>
          <Link
            href={href(doc.id)}
            prefetch={false}
            scroll={false}
            aria-current={doc.id === selecionado ? "true" : undefined}
            title={`${doc.autor_caminho} · ${formatarData(doc.criado_em)}`}
            className={item}
          >
            <span className="mt-0.5">
              <IconeDocumento tipo={doc.tipo} />
            </span>
            <span className="min-w-0 flex-1 wrap-anywhere">
              <span className="sr-only">{TIPO_COMPLETO[doc.tipo]}: </span>
              {nomeNaArvore(doc)}
              <span className="mt-0.5 block text-sm font-medium text-apagado">{doc.autor_caminho}</span>
            </span>
            <span className="shrink-0 text-xs font-semibold text-apagado">({numero})</span>
          </Link>
        </li>
      ))}
    </ul>
  );

  return (
    <nav aria-label="Árvore do processo" className="self-start rounded-xl border border-linha bg-cartao shadow-[0_1px_2px_#142c2810]" data-testid="arvore">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 border-b border-linha px-4 py-4">
        <IconePasta />
        <h2 className="font-bold">Árvore do processo</h2>
        <span className="ml-auto rounded-md bg-linha-2 px-2 py-1 text-xs font-bold text-apagado">
          {total} {total === 1 ? "documento" : "documentos"}
        </span>
      </div>
      <div className="p-3.5">
        <p className="mb-2 px-1 text-sm text-apagado">Mais recentes primeiro</p>
        {semPastas ? (
          pastas[0] && lista(pastas[0].itens)
        ) : (
          <ul>
            {pastas.map((p) => (
              <li key={p.numero}>
                <PastaArvore
                  aberta={p.aberta}
                  selecionado={selecionado}
                  romano={p.romano}
                  resumo={
                    <summary className="mb-1 flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg px-1.5 text-sm font-bold hover:bg-linha-2 [&::-webkit-details-marker]:hidden">
                      <svg aria-hidden="true" viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" className="shrink-0 text-apagado transition-transform group-open:rotate-90">
                        <path d="m7 4 6 6-6 6" />
                      </svg>
                      <IconePasta />
                      <span>Pasta {p.romano}</span>
                      <span className="ml-auto text-sm font-medium text-apagado">
                        <span className="sr-only">, documentos </span>
                        {p.itens.at(-1)?.numero} a {p.itens[0]?.numero}
                      </span>
                    </summary>
                  }
                >
                  <div className="mb-1">{lista(p.itens)}</div>
                </PastaArvore>
              </li>
            ))}
          </ul>
        )}
        <Link
          href={href("raiz")}
          prefetch={false}
          scroll={false}
          aria-current={selecionado === "raiz" ? "true" : undefined}
          className="mt-2 flex min-h-11 items-center gap-2.5 rounded-lg bg-linha-2 px-3 font-mono text-sm font-bold hover:bg-marca-suave aria-[current=true]:bg-marca-suave aria-[current=true]:text-marca-escura aria-[current=true]:ring-1 aria-[current=true]:ring-inset aria-[current=true]:ring-[#c8e4dc]"
          data-testid="arvore-raiz"
        >
          <IconePasta />
          <span>{nup}</span>
          <span className="ml-auto font-sans text-xs font-medium text-apagado">raiz</span>
        </Link>
        <a href="#andamento" className="mt-1 flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm font-semibold text-marca-escura hover:bg-linha-2">
          <svg aria-hidden="true" viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="9" cy="9" r="5.5" />
            <path d="m13.5 13.5 4 4" />
          </svg>
          Consultar andamento
        </a>
      </div>
    </nav>
  );
}
