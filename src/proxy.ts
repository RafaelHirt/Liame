import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

// /convite: quem recebe o link ainda não tem conta (Fase 2.5b1).
const ROTAS_PUBLICAS = ["/login", "/convite"];

/** Renova a sessão do Supabase a cada navegação e protege as rotas internas. */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const chave = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const { pathname, search } = request.nextUrl;
  const publica = ROTAS_PUBLICAS.some((r) => pathname === r || pathname.startsWith(r + "/"));

  let logado = false;
  if (url && chave) {
    const supabase = createServerClient(url, chave, {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (lista) => {
          lista.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          lista.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    });
    try {
      const { data } = await supabase.auth.getClaims();
      logado = Boolean(data?.claims?.sub);
    } catch {
      logado = false;
    }
  }

  const redirecionar = (destino: URL) => {
    const r = NextResponse.redirect(destino);
    response.cookies.getAll().forEach((c) => r.cookies.set(c));
    return r;
  };

  if (!logado && !publica) {
    const destino = new URL("/login", request.url);
    if (pathname !== "/") destino.searchParams.set("volta", pathname + search);
    return redirecionar(destino);
  }
  // Logado sem perfil ativo: obterSessao manda para /login?erro=…; deixar o aviso aparecer (sem ciclo).
  if (logado && pathname === "/login" && !request.nextUrl.searchParams.has("erro")) {
    return redirecionar(new URL("/", request.url));
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
