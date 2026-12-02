-- All changes go through the checked functions. Nobody can write to tables directly,
-- and the old "rename yourself" policy let a removed person edit their own row to get back in.
revoke insert, update, delete, truncate, references, trigger on all tables in schema public from anon, authenticated;
revoke select on all tables in schema public from anon;
alter default privileges in schema public revoke insert, update, delete, truncate on tables from anon, authenticated;
alter default privileges in schema public revoke select on tables from anon;
