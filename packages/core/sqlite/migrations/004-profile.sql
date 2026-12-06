-- Perfil da conta: nome, como prefere ser chamado e avatar pré-feito.
ALTER TABLE preferences ADD COLUMN display_name TEXT;
ALTER TABLE preferences ADD COLUMN nickname TEXT;
ALTER TABLE preferences ADD COLUMN avatar TEXT;
