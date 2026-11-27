"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState, type AnimationEvent } from "react";
import { useFormStatus } from "react-dom";
import { entrar, entrarFornecedor, type EstadoFormulario } from "@/lib/auth/acoes";
import { aplicarMascaraCnpj, MAX_CNPJ_FORMATADO } from "@/lib/recebimento/documento";
import { Aviso } from "@/components/ui/Aviso";
import { Botao } from "@/components/ui/Botao";
import { Campo } from "@/components/ui/Campo";

export type TipoLogin = "usuario" | "fornecedor";

function BotaoEntrar() {
  const { pending } = useFormStatus();
  return (
    <Botao type="submit" tamanho="grande" className="w-full" disabled={pending}>
      {pending ? "ENTRANDO..." : "ENTRAR"}
    </Botao>
  );
}

/**
 * Depois da troca de aba, o formulario abre vazio e fica vazio.
 *
 * As duas portas tem usuario + senha no mesmo endereco, entao o gerenciador de
 * senhas preenche a credencial salva de uma na outra (o CNPJ cai no campo
 * Usuario, e vice-versa), e faz isso quando quer - nao logo ao aparecer. Por
 * isso nao ha prazo: tudo o que entrar no formulario sem a pessoa ter mexido
 * nele e apagado. Duas pistas pegam o preenchimento: o evento `input` sem
 * tecla antes e a animacao `autopreenchimento` (globals.css), que e a unica
 * que ve a senha - o valor dela fica oculto ao JavaScript ate a interacao.
 *
 * Tecla, colagem ou clique no formulario encerram a limpeza: o que a pessoa
 * escreveu, ou a sugestao que ela mesma escolheu na lista do navegador, fica.
 * Na abertura da pagina nao limpa: ali o preenchimento e o que se quer.
 */
function useLimparAutopreenchimento(ativo: boolean, limparControlados?: () => void) {
  const formulario = useRef<HTMLFormElement>(null);
  const mexeu = useRef(false);
  const limparExtra = useRef(limparControlados);
  limparExtra.current = limparControlados;

  const limpar = () => {
    if (!ativo || mexeu.current) return;
    formulario.current?.reset();
    limparExtra.current?.();
  };

  useEffect(() => {
    if (!ativo) return;
    formulario.current?.reset();
    limparExtra.current?.();
  }, [ativo]);

  const marcar = () => {
    mexeu.current = true;
  };
  return {
    ref: formulario,
    onKeyDown: marcar,
    onPaste: marcar,
    onPointerDown: marcar,
    onInput: limpar,
    onAnimationStart: (e: AnimationEvent) => {
      if (e.animationName === "autopreenchimento") limpar();
    },
  };
}

/**
 * Duas portas no mesmo cartao. Controle segmentado no formato das abas da
 * barra (trilho + pilula em destaque), para nao inventar componente novo.
 * Cada porta tem a sua Server Action: um usuario interno nunca autentica pela
 * porta do fornecedor, nem o contrario (o e-mail do Auth e diferente).
 */
export function FormularioLogin({
  proximo,
  tipoInicial = "usuario",
}: {
  proximo: string;
  tipoInicial?: TipoLogin;
}) {
  const [tipo, setTipo] = useState<TipoLogin>(tipoInicial);
  /** Ja houve troca de aba: dali em diante o autopreenchimento e apagado. */
  const [trocou, setTrocou] = useState(false);

  const opcao = (valor: TipoLogin, rotulo: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={tipo === valor}
      onClick={() => {
        if (valor === tipo) return;
        setTipo(valor);
        setTrocou(true);
      }}
      className={`flex-1 rounded-full px-3 py-1.5 text-sm transition-colors ${
        tipo === valor
          ? "bg-destaque font-bold text-destaque-texto"
          : "font-medium text-pilula-texto hover:bg-pilula-hover hover:text-texto"
      }`}
    >
      {rotulo}
    </button>
  );

  return (
    <div className="flex flex-col gap-5">
      <div role="tablist" aria-label="Tipo de acesso" className="flex gap-0.5 rounded-full bg-trilho p-1">
        {opcao("usuario", "Usuário")}
        {opcao("fornecedor", "Fornecedor")}
      </div>

      {/* key: trocar de aba remonta o formulario e limpa o erro da outra porta */}
      {tipo === "usuario" ? (
        <FormularioUsuario key="usuario" proximo={proximo} limpar={trocou} />
      ) : (
        <FormularioFornecedor key="fornecedor" limpar={trocou} />
      )}
    </div>
  );
}

function FormularioUsuario({ proximo, limpar }: { proximo: string; limpar: boolean }) {
  const [estado, acao] = useActionState<EstadoFormulario, FormData>(entrar, {});
  const limpeza = useLimparAutopreenchimento(limpar);

  return (
    <form action={acao} className="flex flex-col gap-4" {...limpeza}>
      <input type="hidden" name="proximo" value={proximo} />

      {/* Sem caixa alta: aqui tambem se digita e-mail, e e-mail em maiusculas
          na tela parece outro endereco. O login segue achando o usuario de
          qualquer jeito - quem compara e o servidor, sem diferenciar caixa. */}
      <Campo
        rotulo="Usuário"
        name="identificador"
        autoFocus
        required
        caixaAlta={false}
        autoComplete="username"
        placeholder="seu nome ou e-mail"
        dica="Pode ser o login, o nome completo do cadastro ou o e-mail."
      />

      <Campo
        rotulo="Senha"
        name="senha"
        type="password"
        required
        caixaAlta={false}
        autoComplete="current-password"
      />

      {estado.erro ? <Aviso tom="erro">{estado.erro}</Aviso> : null}

      <BotaoEntrar />

      {/* Abaixo do botao de proposito: quem esquece a senha ja tentou entrar. */}
      <Link
        href="/login/esqueci-senha"
        className="text-center text-sm font-semibold text-marca-contraste"
      >
        Esqueci minha senha
      </Link>
    </form>
  );
}

function FormularioFornecedor({ limpar }: { limpar: boolean }) {
  const [estado, acao] = useActionState<EstadoFormulario, FormData>(entrarFornecedor, {});
  const [cnpj, setCnpj] = useState("");
  // o CNPJ e controlado: o reset() do formulario sozinho nao o zera
  const limpeza = useLimparAutopreenchimento(limpar, () => setCnpj(""));

  return (
    <form action={acao} className="flex flex-col gap-4" {...limpeza}>
      <Campo
        rotulo="CNPJ"
        name="cnpj"
        autoFocus
        required
        inputMode="numeric"
        autoComplete="username"
        placeholder="00.000.000/0000-00"
        maxLength={MAX_CNPJ_FORMATADO}
        value={cnpj}
        onChange={(e) => setCnpj(aplicarMascaraCnpj(e.target.value))}
        dica="O CNPJ cadastrado na Impakto."
      />

      <Campo
        rotulo="Senha"
        name="senha"
        type="password"
        required
        caixaAlta={false}
        autoComplete="current-password"
      />

      {estado.erro ? <Aviso tom="erro">{estado.erro}</Aviso> : null}

      <BotaoEntrar />

      {/* Abaixo do botao, como na porta do usuario. O link vai para o e-mail
          de contato do cadastro; sem ele, quem gera senha nova e o Recebimento. */}
      <Link
        href="/login/esqueci-senha?tipo=fornecedor"
        className="text-center text-sm font-semibold text-marca-contraste"
      >
        Esqueci minha senha
      </Link>
      <p className="text-center text-xs text-texto-suave">
        Primeiro acesso? A senha é enviada pela Impakto.
      </p>
      <Link href="/acompanhar" className="text-center text-sm font-semibold text-marca-contraste">
        Acompanhar uma entrega pelo protocolo
      </Link>
    </form>
  );
}
