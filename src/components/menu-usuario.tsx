"use client";

import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition, type KeyboardEvent } from "react";
import { usePerfilDaTela } from "@/components/perfil-da-tela";
import { iniciais } from "@/lib/formato";
import { edicaoEmAndamento, useTrocarDeArea } from "@/components/trocar-area";
import { AVISO_TEXTO_NAO_SALVO } from "@/lib/troca-area";
import { trocarEntidade } from "../app/(app)/trocar-entidade";
import { destinoDaTroca } from "@/lib/troca-area";
import { sair } from "../app/login/actions";

/** Perfil no menu: `consulta` = sem área (só consulta; não recebe processos). */
export type AreaDoMenu = { id: string; caminho: string; papel: string; consulta?: boolean };

/**
 * Menu no nome do usuário (Fase 2.5a, I3): minhas áreas (trocar a área em que estou) e sair.
 * Trocar de área nunca abre um processo na área nova (não registra recebimento): na tela de um
 * processo, leva ao Controle da área nova com o aviso. Com texto não salvo, pede confirmação.
 * Acessível: aria-expanded, Esc fecha e devolve o foco, setas navegam entre os itens.
 */
export type EntidadeDoMenu = { id: string; sigla: string; nome: string; situacao: string };

export function MenuUsuario({
  nome,
  papeis,
  areas,
  entidades = [],
  entidadeAtual,
}: {
  nome: string;
  papeis: string;
  areas: AreaDoMenu[];
  /** Entidades em que a pessoa tem perfil (só quando são mais de uma). */
  entidades?: EntidadeDoMenu[];
  entidadeAtual?: string;
}) {
  const [, iniciar] = useTransition();
  const [aberto, setAberto] = useState(false);
  const botao = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const id = useId();
  const trocarDeArea = useTrocarDeArea();
  const caminho = usePathname();
  const atual = usePerfilDaTela();

  const itens = () => [...(menu.current?.querySelectorAll<HTMLElement>("[role=menuitem], [role=menuitemradio]") ?? [])];
  const fechar = (devolverFoco = true) => {
    setAberto(false);
    if (devolverFoco) botao.current?.focus();
  };

  useEffect(() => {
    if (!aberto) return;
    itens()[0]?.focus();
    const fora = (e: MouseEvent) => {
      if (!menu.current?.contains(e.target as Node) && !botao.current?.contains(e.target as Node)) setAberto(false);
    };
    document.addEventListener("mousedown", fora);
    return () => document.removeEventListener("mousedown", fora);
  }, [aberto]);

  const teclas = (e: KeyboardEvent) => {
    const lista = itens();
    const i = lista.indexOf(document.activeElement as HTMLElement);
    if (e.key === "Escape") {
      e.preventDefault();
      fechar();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      lista[(i + 1) % lista.length]?.focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      lista[(i - 1 + lista.length) % lista.length]?.focus();
    } else if (e.key === "Home") {
      e.preventDefault();
      lista[0]?.focus();
    } else if (e.key === "End") {
      e.preventDefault();
      lista.at(-1)?.focus();
    } else if (e.key === "Tab") {
      fechar(false);
    }
  };

  const trocar = (a: AreaDoMenu) => {
    if (a.id === atual) return fechar();
    if (!trocarDeArea(destinoDaTroca(caminho, a.id, { consulta: a.consulta }))) return fechar();
    setAberto(false);
  };

  const escolherEntidade = (e: EntidadeDoMenu) => {
    if (e.id === entidadeAtual) return fechar();
    if (edicaoEmAndamento() && !window.confirm(AVISO_TEXTO_NAO_SALVO.replace("Trocar de área", "Trocar de entidade"))) return fechar();
    setAberto(false);
    iniciar(() => trocarEntidade(e.id));
  };

  return (
    <div className="relative">
      <button
        ref={botao}
        type="button"
        aria-haspopup="menu"
        aria-expanded={aberto}
        aria-controls={`${id}-menu`}
        onClick={() => setAberto((v) => !v)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" && !aberto) {
            e.preventDefault();
            setAberto(true);
          }
        }}
        className="flex items-center gap-3 rounded-lg px-1.5 py-1 text-left hover:bg-papel"
        data-testid="menu-usuario"
      >
        <span className="hidden text-right sm:block">
          <span className="block text-sm font-medium" data-testid="usuario-nome">
            {nome}
          </span>
          <span className="block text-xs text-apagado">{papeis}</span>
        </span>
        <span className="grid size-9 place-items-center rounded-full bg-marca text-xs font-semibold text-sobre-forte" aria-hidden="true">
          {iniciais(nome)}
        </span>
        <span aria-hidden className="text-xs text-apagado">
          ▾
        </span>
        <span className="sr-only">Menu de {nome}</span>
      </button>
      {aberto && (
        <div
          ref={menu}
          id={`${id}-menu`}
          role="menu"
          aria-label={`Menu de ${nome}`}
          onKeyDown={teclas}
          className="absolute right-0 z-40 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-cartao border border-linha bg-cartao py-2 shadow-lg"
        >
          {entidades.length > 0 && (
            <div role="group" aria-label="Minhas entidades">
              <p className="px-4 pb-1 pt-1 text-[11px] font-medium uppercase tracking-wider text-apagado">Minhas entidades</p>
              {entidades.map((e) => (
                <button
                  key={e.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={e.id === entidadeAtual}
                  tabIndex={-1}
                  onClick={() => escolherEntidade(e)}
                  className="flex w-full items-center justify-between gap-2 px-4 py-2 text-left text-sm hover:bg-papel focus:bg-papel focus:outline-none aria-checked:font-semibold"
                  data-entidade-menu={e.sigla}
                >
                  <span className="min-w-0">
                    <span className="block truncate font-mono text-xs">{e.sigla}</span>
                    <span className="block truncate text-xs text-apagado">
                      {e.nome} · {e.situacao}
                    </span>
                  </span>
                  {e.id === entidadeAtual && (
                    <span aria-hidden className="text-marca">
                      ✓
                    </span>
                  )}
                </button>
              ))}
              <div className="my-2 border-t border-linha-2" />
            </div>
          )}
          {areas.length > 0 && (
            <div role="group" aria-label="Minhas áreas">
              <p className="px-4 pb-1 pt-1 text-[11px] font-medium uppercase tracking-wider text-apagado">Minhas áreas</p>
              {areas.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={a.id === atual}
                  tabIndex={-1}
                  onClick={() => trocar(a)}
                  className="flex w-full items-center justify-between gap-2 px-4 py-2 text-left text-sm hover:bg-papel focus:bg-papel focus:outline-none aria-checked:font-semibold"
                  data-perfil={a.id}
                >
                  <span className="min-w-0">
                    <span className="block truncate font-mono text-xs">{a.caminho}</span>
                    <span className="block text-xs text-apagado">{a.consulta ? `${a.papel} · só consulta` : a.papel}</span>
                  </span>
                  {a.id === atual && (
                    <span aria-hidden className="text-marca">
                      ✓
                    </span>
                  )}
                </button>
              ))}
              <div className="my-2 border-t border-linha-2" />
            </div>
          )}
          <form action={sair}>
            <button type="submit" role="menuitem" tabIndex={-1} className="w-full px-4 py-2 text-left text-sm text-perigo hover:bg-papel focus:bg-papel focus:outline-none">
              Sair
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
