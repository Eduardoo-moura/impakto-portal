-- ============================================================================
-- 0009 - REMOVER FOTO: de nivel 1 para qualquer porteiro, sempre auditado
--
-- Na 0008 eu restringi a exclusao ao nivel 1, com o argumento de que foto e
-- prova. Revendo: o sistema ja tem um precedente melhor para esse tipo de erro.
-- "Desfazer entrega" e operacao de qualquer porteiro e mora na auditoria com o
-- detalhe do que foi apagado (PROJETO-WEB 4.6). Foto errada e o mesmo caso: o
-- porteiro fotografa o volume errado, percebe na hora, e ter de chamar o nivel
-- 1 para corrigir um engano de dez segundos e atrito sem retorno.
--
-- O que preserva a responsabilidade nao e o cadeado, e a trilha: a exclusao
-- grava FOTO REMOVIDA com usuario, mercadoria e caminho do arquivo.
-- ============================================================================

drop policy if exists portaria_foto_delete on public.portaria_mercadoria_foto;
create policy portaria_foto_delete on public.portaria_mercadoria_foto
    for delete to authenticated
    using (public.has_department('portaria'));

drop policy if exists "portaria fotos exclusao" on storage.objects;
create policy "portaria fotos exclusao" on storage.objects
    for delete to authenticated
    using (bucket_id = 'portaria-fotos' and public.has_department('portaria'));
