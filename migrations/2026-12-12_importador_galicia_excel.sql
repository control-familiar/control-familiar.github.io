-- ============================================================
-- MIGRACIÓN: importador de Galicia desde el Excel del extracto
--
-- Aplicada en el proyecto Supabase el 2026-12-12.
--
-- Agrega la fila 'galicia_excel' a importadores, que se conecta
-- con parseGaliciaExcel() en app.js (se sube el .xlsx en vez de
-- pegar texto). Como se guardan los ocultos, les aparece a todas
-- las familias. No borra nada.
-- ============================================================

insert into importadores (codigo, nombre, orden) values ('galicia_excel', 'Galicia (Excel)', 7)
on conflict (codigo) do nothing;
