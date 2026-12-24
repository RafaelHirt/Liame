"use client";

import { useState, type InputHTMLAttributes } from "react";
import { formatarCnpj } from "@/lib/funil";
import { estiloCampo } from "@/components/ui";

/** CNPJ com máscara enquanto digita (C4); o servidor guarda só os dígitos. */
export function CampoCnpj(props: Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "className">) {
  const [valor, setValor] = useState("");
  return (
    <input
      {...props}
      inputMode="numeric"
      maxLength={18}
      value={valor}
      onChange={(e) => setValor(formatarCnpj(e.target.value))}
      className={estiloCampo}
    />
  );
}
