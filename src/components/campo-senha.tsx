"use client";

import {
  useId,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
} from "react";
import { estiloCampo } from "@/components/ui";

/**
 * Campo de senha com o botão de olho para ver o que está sendo digitado (C1 do plano de melhorias).
 * O rótulo aponta só para a caixa da senha (o botão fica fora dele, com nome próprio).
 */
export function CampoSenha({
  rotulo,
  ...props
}: { rotulo: ReactNode } & Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "type" | "className" | "id"
>) {
  const [visivel, setVisivel] = useState(false);
  const id = useId();
  return (
    <div>
      <label id={`${id}-rotulo`} htmlFor={id} className="mb-1 block text-sm font-medium">
        {rotulo}
      </label>
      <span className="relative block">
        <input
          {...props}
          id={id}
          type={visivel ? "text" : "password"}
          className={`${estiloCampo} pr-11`}
        />
        <button
          type="button"
          onClick={() => setVisivel((v) => !v)}
          // S2 da auditoria do PR #23: nome estável (o estado vai no aria-pressed), ligado ao
          // próprio campo; a descrição é o rótulo dele (senha ou repetição).
          aria-label="Mostrar o que foi digitado"
          aria-pressed={visivel}
          aria-controls={id}
          aria-describedby={`${id}-rotulo`}
          title={visivel ? "Ocultar" : "Mostrar"}
          className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-lg text-apagado hover:text-marca focus-visible:text-marca"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            width="18"
            height="18"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
            <circle cx="12" cy="12" r="3" />
            {visivel && <path d="M3 3l18 18" />}
          </svg>
        </button>
      </span>
    </div>
  );
}
