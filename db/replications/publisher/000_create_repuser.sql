-- Користувач, під яким репліка підключається до master.
-- Ім'я і пароль беруться зі змінних оточення REPL_USER і REPL_PASSWORD (.env)
\getenv dbname POSTGRES_DB
\getenv repl_user REPL_USER
\getenv repl_password REPL_PASSWORD

CREATE ROLE :"repl_user" WITH LOGIN REPLICATION PASSWORD :'repl_password';
GRANT CONNECT ON DATABASE :"dbname" TO :"repl_user";
GRANT USAGE ON SCHEMA public TO :"repl_user";
GRANT SELECT ON ALL TABLES IN SCHEMA public TO :"repl_user";

ALTER DEFAULT PRIVILEGES IN SCHEMA public
GRANT SELECT ON TABLES TO :"repl_user";
