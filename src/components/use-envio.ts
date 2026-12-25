"use client";

import { useActionState, useEffect, useRef, useTransition, type FormEvent } from "react";
import type { EstadoForm } from "@/components/formulario";

type Acao = (estado: EstadoForm, dados: FormData) => Promise<EstadoForm>;

/**
 * Trava de reentrada (I3 da auditoria do PR #23): um envio por vez, mesmo com dois cliques antes de a
 * tela desabilitar o botão. Solta quando o envio termina (pendente volta a falso).
 */
export function useTrava(pendente: boolean) {
  const trava = useRef(false);
  useEffect(() => {
    if (!pendente) trava.current = false;
  }, [pendente]);
  return {
    /** Tenta pegar a trava: false se já há um envio em andamento. */
    pegar: () => {
      if (trava.current) return false;
      trava.current = true;
      return true;
    },
    /** Solta a trava quando o envio nem chegou a começar (erro na preparação). */
    soltar: () => {
      trava.current = false;
    },
  };
}

/**
 * Envio de formulário que NÃO apaga o que a pessoa digitou quando dá erro (U15 do plano de
 * melhorias). Com `<form action={...}>` o React limpa os campos depois de todo envio, inclusive
 * quando o banco recusa; aqui o envio vai pelo onSubmit e o formulário só é limpo quando dá certo
 * (o mesmo de antes nesse caso). O botão que enviou entra no FormData (name/value) e, se tiver
 * `data-operacao`, ela vai no campo "operacao". Enquanto envia, os campos ficam travados (use
 * `<Travado>` com `pendente`: I4 da auditoria do PR #23, nada digitado durante o envio se perde na
 * limpeza) e um segundo envio é ignorado (I3).
 */
export function useEnvio(acao: Acao, { limparNoSucesso = true }: { limparNoSucesso?: boolean } = {}) {
  const [estado, enviar, pendenteAcao] = useActionState(acao, null);
  const [pendenteTransicao, iniciar] = useTransition();
  const pendente = pendenteAcao || pendenteTransicao;
  const trava = useTrava(pendente);
  const ref = useRef<HTMLFormElement>(null);
  const ultimo = useRef<EstadoForm>(null);

  useEffect(() => {
    if (estado === ultimo.current) return;
    ultimo.current = estado;
    if (estado?.ok && limparNoSucesso) ref.current?.reset();
  }, [estado, limparNoSucesso]);

  const aoEnviar = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!trava.pegar()) return;
    let dados: FormData;
    try {
      const botao = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
      dados = new FormData(e.currentTarget, botao);
      const operacao = botao?.dataset.operacao;
      if (operacao) dados.set("operacao", operacao);
    } catch (erro) {
      trava.soltar(); // I2 da 2ª auditoria: erro antes do envio não deixa o formulário preso
      throw erro;
    }
    iniciar(() => enviar(dados));
  };

  return { estado, pendente, aoEnviar, ref };
}
