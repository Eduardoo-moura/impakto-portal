"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  alterarUsuarioDoPortal,
  criarUsuarioDoPortal,
  definirSetoresDoUsuario,
  type Resultado,
  type UsuarioDoPortal,
  type VinculoDepartamento,
} from "@/lib/admin/usuarios";
import { SENHA_MINIMA, DOMINIO_LOGIN } from "@/lib/portaria/constantes";
import { formatarDataHora } from "@/lib/portaria/datas";
import { Aviso } from "@/components/ui/Aviso";
import { Botao } from "@/components/ui/Botao";
import { Campo } from "@/components/ui/Campo";
import { Cartao } from "@/components/ui/Cartao";
import { Modal } from "@/components/ui/Modal";
import { SeletorDeSetores } from "./SeletorDeSetores";
import type { DepartmentRow } from "@/lib/tipos/database";

const NOVO = {
  login: "",
  nome: "",
  email: "",
  senha: "",
  ehAdminPlataforma: false,
};

/**
 * Administracao de usuarios do portal. Cria a pessoa e, na mesma tela, decide
 * em quais setores ela entra e com que nivel em cada um.
 * Visivel so para administrador da plataforma - a rota revalida e o banco
 * repete a barreira.
 */
export function TelaUsuariosPortal({
  usuarios,
  departamentos,
}: {
  usuarios: UsuarioDoPortal[];
  departamentos: DepartmentRow[];
}) {
  const router = useRouter();
  const [pendente, iniciar] = useTransition();
  const [resposta, setResposta] = useState<Resultado | null>(null);
  const [busca, setBusca] = useState("");

  const [criando, setCriando] = useState(false);
  const [novo, setNovo] = useState(NOVO);
  const [novosVinculos, setNovosVinculos] = useState<VinculoDepartamento[]>([]);

  const [editando, setEditando] = useState<UsuarioDoPortal | null>(null);
  const [nomeEdicao, setNomeEdicao] = useState("");
  const [emailEdicao, setEmailEdicao] = useState("");
  const [senhaEdicao, setSenhaEdicao] = useState("");
  const [adminEdicao, setAdminEdicao] = useState(false);
  const [vinculosEdicao, setVinculosEdicao] = useState<VinculoDepartamento[]>([]);

  const porId = useMemo(
    () => new Map(departamentos.map((d) => [d.id, d])),
    [departamentos],
  );

  const filtrados = useMemo(() => {
    const t = busca.trim().toUpperCase();
    if (!t) return usuarios;
    return usuarios.filter((u) =>
      [u.login, u.nome, u.email].some((c) => (c ?? "").toUpperCase().includes(t)),
    );
  }, [usuarios, busca]);

  const executar = (fn: () => Promise<Resultado>) =>
    iniciar(async () => {
      const r = await fn();
      setResposta(r);
      if (r.ok) router.refresh();
    });

  const abrirEdicao = (u: UsuarioDoPortal) => {
    setEditando(u);
    setNomeEdicao(u.nome ?? "");
    setEmailEdicao(u.email ?? "");
    setSenhaEdicao("");
    setAdminEdicao(u.ehAdminPlataforma);
    setVinculosEdicao(u.vinculos);
    setResposta(null);
  };

  const salvarEdicao = () =>
    executar(async () => {
      const alvo = editando!;
      const r1 = await alterarUsuarioDoPortal({
        id: alvo.id,
        nome: nomeEdicao,
        email: emailEdicao,
        ehAdminPlataforma: adminEdicao,
        ...(senhaEdicao ? { senha: senhaEdicao } : {}),
      });
      if (!r1.ok) return r1;

      const r2 = await definirSetoresDoUsuario(alvo.id, vinculosEdicao);
      if (!r2.ok) return r2;

      setEditando(null);
      return { ok: true, aviso: `${alvo.login} atualizado.` };
    });

  return (
    <main className="mx-auto w-full max-w-5xl p-4">
      <Cartao
        titulo={`Usuarios do portal (${usuarios.length})`}
        acoes={
          <>
            <input
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Buscar login ou nome"
              className="w-52 rounded border border-borda-forte px-2 py-1 text-sm"
            />
            <Botao
              tamanho="pequeno"
              onClick={() => {
                setNovo(NOVO);
                setNovosVinculos([]);
                setResposta(null);
                setCriando(true);
              }}
            >
              + NOVO USUARIO
            </Botao>
          </>
        }
      >
        {resposta?.erro ? (
          <Aviso tom="erro" className="mb-3">
            {resposta.erro}
          </Aviso>
        ) : null}
        {resposta?.ok ? (
          <Aviso tom="sucesso" className="mb-3">
            {resposta.aviso ?? "Alteracao gravada."}
          </Aviso>
        ) : null}

        <div className="overflow-auto rounded border border-borda">
          <table className="w-full border-collapse text-sm">
            <thead className="bg-superficie-3 text-[11px] uppercase tracking-wider text-texto-2">
              <tr>
                <th className="px-2 py-2 text-left font-bold">Login</th>
                <th className="px-2 py-2 text-left font-bold">Nome</th>
                <th className="px-2 py-2 text-left font-bold">Setores</th>
                <th className="px-2 py-2 text-left font-bold">Situacao</th>
                <th className="px-2 py-2 text-left font-bold">Ultimo acesso</th>
                <th className="px-2 py-2" />
              </tr>
            </thead>
            <tbody>
              {filtrados.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-3 py-8 text-center text-texto-suave">
                    Nenhum usuario encontrado.
                  </td>
                </tr>
              ) : (
                filtrados.map((u) => (
                  <tr key={u.id} className="border-t border-borda align-top">
                    <td className="px-2 py-2 font-semibold">
                      {u.login}
                      {u.ehAdminPlataforma ? (
                        <span className="ml-2 rounded bg-marca-tenue px-1.5 py-0.5 text-[10px] font-bold uppercase text-marca-contraste">
                          Plataforma
                        </span>
                      ) : null}
                    </td>
                    <td className="px-2 py-2">
                      <span className="block">{u.nome || "—"}</span>
                      <span className="block text-xs text-texto-suave">{u.email}</span>
                    </td>
                    <td className="px-2 py-2">
                      {u.vinculos.length === 0 ? (
                        <span className="text-xs text-texto-fraco">nenhum</span>
                      ) : (
                        <span className="flex flex-wrap gap-1">
                          {u.vinculos.map((v) => {
                            const d = porId.get(v.departmentId);
                            if (!d) return null;
                            return (
                              <span
                                key={v.departmentId}
                                title={v.role === "admin" ? "Nivel 1 — total" : "Nivel 2 — operacao"}
                                className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                                  v.role === "admin"
                                    ? "bg-marca-600 text-white"
                                    : "bg-superficie-3 text-texto-2"
                                }`}
                              >
                                {d.name}
                                {v.role === "admin" ? " ·1" : ""}
                              </span>
                            );
                          })}
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-2 py-2">
                      {u.ativo ? (
                        <span className="rounded bg-ok-tenue px-2 py-0.5 text-xs font-bold text-ok-texto">
                          ATIVO
                        </span>
                      ) : (
                        <span className="rounded bg-superficie-4 px-2 py-0.5 text-xs font-bold text-texto-2">
                          INATIVO
                        </span>
                      )}
                      {u.trocarSenha ? (
                        <span className="ml-1 rounded bg-atencao-tenue px-2 py-0.5 text-xs font-bold text-atencao-texto">
                          TROCA PENDENTE
                        </span>
                      ) : null}
                    </td>
                    <td className="whitespace-nowrap px-2 py-2 tabular">
                      {formatarDataHora(u.ultimoLogin)}
                    </td>
                    <td className="whitespace-nowrap px-2 py-2 text-right">
                      <Botao
                        tamanho="pequeno"
                        variante="secundario"
                        disabled={pendente}
                        onClick={() => abrirEdicao(u)}
                      >
                        EDITAR
                      </Botao>
                      <Botao
                        tamanho="pequeno"
                        variante={u.ativo ? "perigo" : "sucesso"}
                        className="ml-2"
                        disabled={pendente}
                        onClick={() =>
                          executar(() => alterarUsuarioDoPortal({ id: u.id, ativo: !u.ativo }))
                        }
                      >
                        {u.ativo ? "INATIVAR" : "ATIVAR"}
                      </Botao>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Cartao>

      {/* ------------------------------------------------------------- criar */}
      <Modal
        aberto={criando}
        titulo="Novo usuario"
        largura="max-w-2xl"
        onFechar={() => setCriando(false)}
        rodape={
          <>
            <Botao variante="secundario" onClick={() => setCriando(false)}>
              CANCELAR
            </Botao>
            <Botao
              disabled={pendente}
              onClick={() =>
                executar(async () => {
                  const r = await criarUsuarioDoPortal({ ...novo, vinculos: novosVinculos });
                  if (r.ok) setCriando(false);
                  return r;
                })
              }
            >
              {pendente ? "CRIANDO..." : "CRIAR USUARIO"}
            </Botao>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Campo
              rotulo="Login *"
              value={novo.login}
              onChange={(e) => setNovo({ ...novo, login: e.target.value.toUpperCase() })}
              dica="Sem espacos. E o que a pessoa digita para entrar."
            />
            <Campo
              rotulo="Nome"
              value={novo.nome}
              onChange={(e) => setNovo({ ...novo, nome: e.target.value.toUpperCase() })}
            />
            <Campo
              rotulo="E-mail (opcional)"
              value={novo.email}
              caixaAlta={false}
              onChange={(e) => setNovo({ ...novo, email: e.target.value })}
              dica={
                novo.email
                  ? "Sera usado no lugar do dominio padrao."
                  : `Em branco vira ${(novo.login || "LOGIN").toLowerCase()}@${DOMINIO_LOGIN}`
              }
            />
            <Campo
              rotulo="Senha inicial *"
              type="password"
              caixaAlta={false}
              minLength={SENHA_MINIMA}
              value={novo.senha}
              onChange={(e) => setNovo({ ...novo, senha: e.target.value })}
              dica={`Minimo ${SENHA_MINIMA} caracteres. Troca obrigatoria no 1o acesso.`}
            />
          </div>

          <SeletorDeSetores
            departamentos={departamentos}
            vinculos={novosVinculos}
            onChange={setNovosVinculos}
          />

          <label className="flex items-start gap-2 rounded-md border border-atencao-borda bg-atencao-tenue p-3 text-sm">
            <input
              type="checkbox"
              checked={novo.ehAdminPlataforma}
              onChange={(e) => setNovo({ ...novo, ehAdminPlataforma: e.target.checked })}
              className="mt-0.5 h-4 w-4"
            />
            <span>
              <span className="font-bold text-atencao-texto">Administrador da plataforma</span>
              <span className="block text-atencao-texto">
                Enxerga todos os setores, mesmo os nao marcados acima, e administra usuarios.
                Marque so para quem realmente precisa.
              </span>
            </span>
          </label>
        </div>
      </Modal>

      {/* ------------------------------------------------------------ editar */}
      <Modal
        aberto={editando !== null}
        titulo={`Editar — ${editando?.login ?? ""}`}
        largura="max-w-2xl"
        onFechar={() => setEditando(null)}
        rodape={
          <>
            <Botao variante="secundario" onClick={() => setEditando(null)}>
              CANCELAR
            </Botao>
            <Botao disabled={pendente} onClick={salvarEdicao}>
              {pendente ? "SALVANDO..." : "SALVAR"}
            </Botao>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Campo
              rotulo="Login"
              value={editando?.login ?? ""}
              disabled
              dica="O login nao muda: ele identifica o usuario na trilha de auditoria."
            />
            <Campo
              rotulo="E-mail"
              type="email"
              caixaAlta={false}
              value={emailEdicao}
              onChange={(e) => setEmailEdicao(e.target.value)}
              dica={
                emailEdicao.trim().toLowerCase() !== (editando?.email ?? "").toLowerCase()
                  ? "O usuario continua entrando com o mesmo login."
                  : "Usado para entrar e para o Supabase Auth."
              }
            />
            <Campo
              rotulo="Nome"
              value={nomeEdicao}
              onChange={(e) => setNomeEdicao(e.target.value.toUpperCase())}
            />
            <Campo
              rotulo="Nova senha"
              type="password"
              caixaAlta={false}
              value={senhaEdicao}
              onChange={(e) => setSenhaEdicao(e.target.value)}
              dica="Em branco mantem a senha atual."
            />
          </div>

          <SeletorDeSetores
            departamentos={departamentos}
            vinculos={vinculosEdicao}
            onChange={setVinculosEdicao}
          />

          <label className="flex items-start gap-2 rounded-md border border-atencao-borda bg-atencao-tenue p-3 text-sm">
            <input
              type="checkbox"
              checked={adminEdicao}
              onChange={(e) => setAdminEdicao(e.target.checked)}
              className="mt-0.5 h-4 w-4"
            />
            <span className="font-bold text-atencao-texto">Administrador da plataforma</span>
          </label>

          <p className="text-xs text-texto-suave">
            Tirar um setor nao apaga nada do que a pessoa registrou: os acessos guardam o login
            gravado no momento do registro.
          </p>
        </div>
      </Modal>
    </main>
  );
}
