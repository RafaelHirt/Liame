import { createHmac } from "node:crypto";

// Código TOTP (RFC 6238: SHA-1, 6 dígitos, passo de 30 s) a partir da chave em base32 que a tela
// do segundo fator mostra. Só para os testes de fluxo: faz o papel do aplicativo autenticador.

function base32(texto: string): Buffer {
  const alfabeto = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const c of texto.replace(/=+$/, "").replace(/\s/g, "").toUpperCase()) {
    const v = alfabeto.indexOf(c);
    if (v < 0) throw new Error("Chave TOTP inválida");
    bits += v.toString(2).padStart(5, "0");
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(Number.parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

export function codigoTotp(segredo: string, agora = Date.now()): string {
  const passo = Math.floor(agora / 30_000);
  const contador = Buffer.alloc(8);
  contador.writeBigUInt64BE(BigInt(passo));
  const hmac = createHmac("sha1", base32(segredo)).update(contador).digest();
  const deslocamento = hmac[hmac.length - 1]! & 0x0f;
  const numero = (hmac.readUInt32BE(deslocamento) & 0x7fffffff) % 1_000_000;
  return numero.toString().padStart(6, "0");
}

/** Espera o próximo passo de 30 s (um código não deve ser reutilizado no mesmo passo). */
export async function proximoPasso(): Promise<void> {
  const falta = 30_000 - (Date.now() % 30_000);
  await new Promise((r) => setTimeout(r, falta + 500));
}
