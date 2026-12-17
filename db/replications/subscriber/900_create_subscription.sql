-- Запускається на репліці після створення схеми.
-- Підписка на публікацію tp_pub з master, copy_data = true копіює дані, які вже є.
\getenv dbname POSTGRES_DB
\set conninfo 'host=postgres port=5432 dbname=' :dbname ' user=repuser password=rep_pass'

CREATE SUBSCRIPTION tp_sub
CONNECTION :'conninfo'
PUBLICATION tp_pub
WITH (create_slot = true, slot_name = 'tp_sub_slot', copy_data = true, enabled = true);
