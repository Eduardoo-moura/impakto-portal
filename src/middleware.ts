import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

/**
 * `/api/v1` nao entra aqui de proposito: ela nao se autentica por sessao, e sim
 * por chave de API (`x-api-key`), conferida na propria rota. Passando por esta
 * porta, todo sistema externo levava 307 para /login - ele nao tem cookie - e a
 * API ficava inalcancavel de fora do navegador.
 *
 * `/acompanhar` e o acompanhamento da entrega pelo protocolo: o motorista e a
 * transportadora nao tem login, so o numero (especificacao ACO-01).
 */
const ROTAS_PUBLICAS = ["/login", "/auth", "/api/v1", "/acompanhar"];

/**
 * Renova a sessao a cada request e barra rota privada sem usuario.
 * A autorizacao por departamento e feita no layout de cada modulo e, sobretudo,
 * no banco (RLS) - aqui e so a primeira porta.
 */
export async function middleware(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options),
          );
        },
      },
    },
  );

  // getUser() valida o token no servidor do Supabase - nao confiar em getSession()
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { pathname } = request.nextUrl;
  const publica = ROTAS_PUBLICAS.some((r) => pathname === r || pathname.startsWith(`${r}/`));

  if (!user && !publica) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("proximo", pathname);
    return NextResponse.redirect(url);
  }

  if (user && pathname === "/login") {
    const url = request.nextUrl.clone();
    url.pathname = "/portal";
    url.search = "";
    return NextResponse.redirect(url);
  }

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
