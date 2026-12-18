-- Перевірка відкату: скрипт змінює дані, але в одній БД (db_7) падає.
-- Після запуску зміни не мають з'явитися в жодній з 16 БД.
UPDATE travel_plans SET title = title || ' (changed)';

DO $$
BEGIN
    IF current_database() = 'db_7' THEN
        RAISE EXCEPTION 'test error in %', current_database();
    END IF;
END
$$;
