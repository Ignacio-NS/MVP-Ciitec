-- Deja los 4 roles en uso: retira Analista de Operaciones, Asesor de Operaciones
-- y Oficial de Seguridad. Los usuarios y su historial se conservan.
-- Se puede ejecutar más de una vez.
BEGIN;

DELETE FROM usuario_roles WHERE rol_id IN (
    SELECT id FROM roles
    WHERE nombre IN ('Analista de Operaciones', 'Asesor de Operaciones', 'Oficial de Seguridad')
);

DELETE FROM roles
WHERE nombre IN ('Analista de Operaciones', 'Asesor de Operaciones', 'Oficial de Seguridad');

COMMIT;
