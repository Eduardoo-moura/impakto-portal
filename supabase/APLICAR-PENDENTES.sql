-- ############################################################################
-- PENDENTE: excluir sugestao (admin qualquer uma; autor a propria enquanto nova).
-- Cole no SQL Editor do Supabase e execute. Idempotente.
-- ############################################################################

-- ============================================================================
-- 0015 - EXCLUIR SUGESTAO
--
-- A 0014 nao tinha DELETE: sugestao recusada ficava na lista, com a resposta.
-- A operacao pediu exclusao, com duas regras diferentes:
--
--   * o administrador da plataforma exclui qualquer uma - spam, teste,
--     duplicada;
--   * quem escreveu exclui a propria so enquanto ela esta NOVA e ninguem da
--     administracao mexeu nela. `respondida_em` e o que marca "mexeu": uma
--     sugestao que foi para EM_ANALISE e voltou para NOVA ja tem data, e fica.
--     Resposta dada nao some sem rastro pela mao de quem a recebeu.
-- ============================================================================

drop policy if exists sugestao_delete on public.sugestao;
create policy sugestao_delete on public.sugestao
    for delete to authenticated
    using (
        public.is_platform_admin()
        or (autor_id = auth.uid() and situacao = 'NOVA' and respondida_em is null)
    );

grant delete on public.sugestao to authenticated;
