"use client";

import { useEffect, useRef, useState, type InputHTMLAttributes } from "react";
import { formatarCnpj } from "@/lib/funil";
import { estiloCampo } from "@/components/ui";

/**
 * CNPJ com máscara enquanto digita (C4); o servidor guarda só os dígitos. O valor é controlado
 * pelo React, então a limpeza do formulário depois do sucesso (reset nativo) também zera o estado
 * (I2 da auditoria do PR #23).
 */
export function CampoCnpj(props: Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "className">) {
  const [valor, setValor] = useState("");
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const form = ref.current?.form;
    if (!form) return;
    const limpar = () => setValor("");
    form.addEventListener("reset", limpar);
    return () => form.removeEventListener("reset", limpar);
  }, []);
  return (
    <input
      {...props}
      ref={ref}
      inputMode="numeric"
      maxLength={18}
      value={valor}
      onChange={(e) => setValor(formatarCnpj(e.target.value))}
      className={estiloCampo}
    />
  );
}
