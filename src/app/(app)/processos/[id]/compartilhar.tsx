"use client";

import { useRef, useState } from "react";

const botao =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-linha bg-cartao px-3.5 text-sm font-semibold text-tinta hover:bg-linha-2";

/**
 * Compartilhar o processo (Pacote Cliente, item 1.8): copiar o link ou abrir o WhatsApp com o
 * link. Só o endereço sai, sem a área de quem compartilhou (?como=) e sem nenhum conteúdo do
 * processo (LGPD). Quem recebe o link só abre o processo se entrar no Liame e tiver acesso a ele
 * (a regra continua no banco). Nada é enviado sozinho: o WhatsApp abre para a pessoa escolher.
 */
export function Compartilhar({ processoId }: { processoId: string }) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const [copiado, setCopiado] = useState<boolean | null>(null);
  const endereco = () => `${window.location.origin}/processos/${processoId}`;
  return (
    <>
      <button type="button" className={botao} data-testid="compartilhar" onClick={() => dialogo.current?.showModal()}>
        <svg aria-hidden="true" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
          <circle cx="6" cy="12" r="2.5" />
          <circle cx="18" cy="5" r="2.5" />
          <circle cx="18" cy="19" r="2.5" />
          <path d="m8 11 8-5M8 13l8 5" />
        </svg>
        Compartilhar
      </button>
      <dialog
        ref={dialogo}
        aria-labelledby="compartilhar-titulo"
        className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-xl border border-linha bg-cartao p-5 text-tinta shadow-xl backdrop:bg-[#102822]/55"
        data-testid="dialogo-compartilhar"
      >
        <h2 id="compartilhar-titulo" className="text-lg font-extrabold">
          Compartilhar processo
        </h2>
        <p className="mt-1 text-sm text-apagado">Só o link. Para abrir, é preciso entrar no Liame.</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            className={botao}
            data-testid="copiar-link"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(endereco());
                setCopiado(true);
              } catch {
                setCopiado(false);
              }
              setTimeout(() => setCopiado(null), 2500);
            }}
          >
            {copiado === true ? "Link copiado ✓" : copiado === false ? "Não foi possível copiar" : "Copiar link"}
          </button>
          <button
            type="button"
            className={`${botao} border-marca bg-marca text-sobre-forte hover:bg-marca-escura`}
            data-testid="whatsapp"
            onClick={() => {
              window.open(`https://wa.me/?text=${encodeURIComponent(endereco())}`, "_blank", "noopener,noreferrer");
              dialogo.current?.close();
            }}
          >
            WhatsApp
          </button>
          <button type="button" className={botao} onClick={() => dialogo.current?.close()}>
            Fechar
          </button>
        </div>
      </dialog>
    </>
  );
}
