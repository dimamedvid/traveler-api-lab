-- Локації переїжджають з окремої таблиці в travel_plans.locations (JSONB масив).
-- План читається одним рядком без JOIN, а локації завжди лежать у тому ж шарді, що й план.
-- На порожній БД (новий том) міграція теж працює: просто нема чого переносити.

ALTER TABLE travel_plans
    ADD COLUMN locations JSONB NOT NULL DEFAULT '[]'::jsonb;

-- перенесення даних не повинно міняти updated_at планів
ALTER TABLE travel_plans DISABLE TRIGGER trg_travel_plans_updated_at;

UPDATE travel_plans p
SET locations = l.items
FROM (
    SELECT
        travel_plan_id,
        jsonb_agg(
            jsonb_build_object(
                'id', id,
                'name', name,
                'address', address,
                'latitude', latitude,
                'longitude', longitude,
                'visit_order', visit_order,
                'arrival_date', to_char(arrival_date AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
                'departure_date', to_char(departure_date AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
                'budget', budget,
                'notes', notes,
                'version', version,
                'created_at', to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
            )
            ORDER BY visit_order
        ) AS items
    FROM locations
    GROUP BY travel_plan_id
) l
WHERE l.travel_plan_id = p.id;

ALTER TABLE travel_plans ENABLE TRIGGER trg_travel_plans_updated_at;

-- обмеження, які раніше були на таблиці locations, тепер перевіряються в JSON
ALTER TABLE travel_plans
    ADD CONSTRAINT check_locations_valid
    CHECK (
        jsonb_typeof(locations) = 'array'
        AND NOT jsonb_path_exists(
            locations,
            '$[*] ? (!(exists(@.id)) || !(exists(@.name)) || @.name like_regex "^\\s*$"
                     || @.latitude < -90 || @.latitude > 90
                     || @.longitude < -180 || @.longitude > 180
                     || @.budget < 0 || @.version < 1)'
        )
    );

-- PUT і DELETE /api/locations/:id шукають план за id локації: locations @> '[{"id": "..."}]'
CREATE INDEX idx_travel_plans_locations
ON travel_plans USING GIN (locations jsonb_path_ops);

DROP TABLE locations;
DROP FUNCTION assign_location_order();
