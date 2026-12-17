-- Запускається на репліці після створення схеми.
-- Підписка на публікацію tp_pub з master, copy_data = true копіює дані, які вже є.
-- Логін і пароль для підключення беруться зі змінних оточення (.env).
-- У кожної репліки своя підписка і свій слот на master (REPLICA_NAME)
\getenv dbname POSTGRES_DB
\getenv repl_user REPL_USER
\getenv repl_password REPL_PASSWORD
\getenv replica_name REPLICA_NAME
\set sub_name 'tp_sub_' :replica_name
\set slot_name 'tp_slot_' :replica_name
\set conninfo 'host=postgres port=5432 dbname=' :dbname ' user=' :repl_user ' password=' :repl_password

CREATE SUBSCRIPTION :"sub_name"
CONNECTION :'conninfo'
PUBLICATION tp_pub
WITH (create_slot = true, slot_name = :'slot_name', copy_data = true, enabled = true);
