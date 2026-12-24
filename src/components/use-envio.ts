"use client";

import { useActionState, useEffect, useRef, useTransition, type FormEvent } from "react";
import type { EstadoForm } from "@/components/formulario";

type Acao = (estado: EstadoForm, dados: FormData) => Promise<EstadoForm>;

/**
 * Envio de formulário que NÃO apaga o que a pessoa digitou quando dá erro (U15 do plano de
 * melhorias). Com `<form action={...}>` o React limpa os campos depois de todo envio, inclusive
 * quando o banco recusa; aqui o envio vai pelo onSubmit e o formulário só é limpo quando dá certo
 * (o mesmo de antes nesse caso). O botão que enviou entra no FormData (name/value) e, se tiver
 * `data-operacao`, ela vai no campo "operacao".
 */
export function useEnvio(acao: Acao, { limparNoSucesso = true }: { limparNoSucesso?: boolean } = {}) {
  const [estado, enviar, pendenteAcao] = useActionState(acao, null);
  const [pendenteTransicao, iniciar] = useTransition();
  const ref = useRef<HTMLFormElement>(null);
  const ultimo = useRef<EstadoForm>(null);

  useEffect(() => {
    if (estado === ultimo.current) return;
    ultimo.current = estado;
    if (estado?.ok && limparNoSucesso) ref.current?.reset();
  }, [estado, limparNoSucesso]);

  const aoEnviar = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const botao = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const dados = new FormData(e.currentTarget, botao);
    const operacao = botao?.dataset.operacao;
    if (operacao) dados.set("operacao", operacao);
    iniciar(() => enviar(dados));
  };

  return { estado, pendente: pendenteAcao || pendenteTransicao, aoEnviar, ref };
}
