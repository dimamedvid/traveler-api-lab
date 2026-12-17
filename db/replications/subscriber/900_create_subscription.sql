-- Запускається на репліці після створення схеми.
-- Підписка на публікацію tp_pub з master, copy_data = true копіює дані, які вже є.
-- Логін і пароль для підключення беруться зі змінних оточення (.env)
\getenv dbname POSTGRES_DB
\getenv repl_user REPL_USER
\getenv repl_password REPL_PASSWORD
\set conninfo 'host=postgres port=5432 dbname=' :dbname ' user=' :repl_user ' password=' :repl_password

CREATE SUBSCRIPTION tp_sub
CONNECTION :'conninfo'
PUBLICATION tp_pub
WITH (create_slot = true, slot_name = 'tp_sub_slot', copy_data = true, enabled = true);
