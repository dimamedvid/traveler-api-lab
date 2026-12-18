
const shards = require("../db/shards");

// у JSONB числа вже числа; travel_plan_id не зберігаємо в кожній локації, а додаємо у відповідь
function formatLocation(location, planId) {
  return {
    ...location,
    travel_plan_id: planId
  };
}

function isValidDateTime(value) {
  if (value instanceof Date) {
    return !Number.isNaN(value.getTime());
  }

  return (
    typeof value === "string" &&
    !Number.isNaN(Date.parse(value))
  );
}

function validateLocation(data) {
  const {
    name,
    latitude,
    longitude,
    arrival_date,
    departure_date,
    budget
  } = data;

  if (
    typeof name !== "string" ||
    name.trim().length === 0 ||
    name.length > 200
  ) {
    return "Name must contain between 1 and 200 characters";
  }

  if (latitude !== undefined && latitude !== null) {
    if (
      typeof latitude !== "number" ||
      !Number.isFinite(latitude) ||
      latitude < -90 ||
      latitude > 90
    ) {
      return "Latitude must be between -90 and 90";
    }
  }

  if (longitude !== undefined && longitude !== null) {
    if (
      typeof longitude !== "number" ||
      !Number.isFinite(longitude) ||
      longitude < -180 ||
      longitude > 180
    ) {
      return "Longitude must be between -180 and 180";
    }
  }

  if (arrival_date !== undefined && arrival_date !== null) {
    if (!isValidDateTime(arrival_date)) {
      return "Invalid arrival date";
    }
  }

  if (departure_date !== undefined && departure_date !== null) {
    if (!isValidDateTime(departure_date)) {
      return "Invalid departure date";
    }
  }

  if (
    arrival_date &&
    departure_date &&
    new Date(departure_date) < new Date(arrival_date)
  ) {
    return "Departure date cannot be before arrival date";
  }

  if (budget !== undefined && budget !== null) {
    if (
      typeof budget !== "number" ||
      !Number.isFinite(budget) ||
      budget < 0
    ) {
      return "Budget must be a non-negative number";
    }
  }

  return null;
}

// дата як рядок ISO, щоб у JSONB усі дати мали однаковий вигляд
function toIso(value) {
  return value !== undefined && value !== null
    ? new Date(value).toISOString()
    : null;
}

// умова для GIN індексу: план, у масиві якого є локація з таким id
function containsLocation(id) {
  return JSON.stringify([{ id }]);
}

async function createLocation(req, res) {
  try {
    const { id } = req.params;

    const validationError = validateLocation(req.body);

    if (validationError) {
      return res.status(400).json({
        error: `Validation error: ${validationError}`
      });
    }

    const location = {
      // останній символ id локації такий самий, як у плану
      id: shards.newId(shards.shardKey(id)),
      name: req.body.name,
      address: req.body.address ?? null,
      latitude: req.body.latitude ?? null,
      longitude: req.body.longitude ?? null,
      arrival_date: toIso(req.body.arrival_date),
      departure_date: toIso(req.body.departure_date),
      budget: req.body.budget ?? null,
      notes: req.body.notes ?? null,
      version: 1,
      created_at: new Date().toISOString()
    };

    // один UPDATE: рядок плану блокується, visit_order = max + 1 рахується з того ж масиву,
    // тому дві паралельні вставки не отримають однаковий номер
    const result = await shards.poolFor(id).query(
      `
      UPDATE travel_plans
      SET locations = locations || jsonb_build_array(
        $2::jsonb || jsonb_build_object(
          'visit_order',
          COALESCE(
            (SELECT MAX((l ->> 'visit_order')::int)
             FROM jsonb_array_elements(locations) AS l),
            0
          ) + 1
        )
      )
      WHERE id = $1
      RETURNING locations -> -1 AS location;
      `,
      [id, JSON.stringify(location)]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        error: "Travel plan not found"
      });
    }

    return res
      .status(201)
      .json(formatLocation(result.rows[0].location, id));

  } catch (error) {
    console.error("Create location error:", error);

    return res.status(500).json({
      error: "Internal server error"
    });
  }
}

async function updateLocation(req, res) {
  const { id } = req.params;
  const { version } = req.body;

  if (!Number.isInteger(version) || version <= 0) {
    return res.status(400).json({
      error: "Validation error: Version must be a positive integer"
    });
  }

  const client = await shards.poolFor(id).connect();
  let inTransaction = false;

  try {
    await client.query("BEGIN");
    inTransaction = true;

    // блокуємо рядок плану, у якому лежить ця локація
    const planResult = await client.query(
      `
      SELECT id, locations
      FROM travel_plans
      WHERE locations @> $1::jsonb
      FOR UPDATE;
      `,
      [containsLocation(id)]
    );

    if (planResult.rows.length === 0) {
      await client.query("ROLLBACK");
      inTransaction = false;

      return res.status(404).json({
        error: "Location not found"
      });
    }

    const plan = planResult.rows[0];
    const index = plan.locations.findIndex((l) => l.id === id);
    const existing = plan.locations[index];

    const pick = (field) =>
      req.body[field] !== undefined ? req.body[field] : existing[field];

    const updatedData = {
      name: pick("name"),
      address: pick("address"),
      latitude: pick("latitude"),
      longitude: pick("longitude"),
      arrival_date: pick("arrival_date"),
      departure_date: pick("departure_date"),
      budget: pick("budget"),
      notes: pick("notes")
    };

    const validationError = validateLocation(updatedData);

    if (validationError) {
      await client.query("ROLLBACK");
      inTransaction = false;

      return res.status(400).json({
        error: `Validation error: ${validationError}`
      });
    }

    // оптимістичне блокування як і раніше: версія з запиту має збігатися з поточною
    if (existing.version !== version) {
      await client.query("ROLLBACK");
      inTransaction = false;

      return res.status(409).json({
        error: "Conflict: location was modified by another request",
        current_version: existing.version
      });
    }

    const updated = {
      ...existing,
      ...updatedData,
      arrival_date: toIso(updatedData.arrival_date),
      departure_date: toIso(updatedData.departure_date),
      version: existing.version + 1
    };

    await client.query(
      `
      UPDATE travel_plans
      SET locations = jsonb_set(locations, $2::text[], $3::jsonb)
      WHERE id = $1;
      `,
      [plan.id, [String(index)], JSON.stringify(updated)]
    );

    await client.query("COMMIT");
    inTransaction = false;

    return res
      .status(200)
      .json(formatLocation(updated, plan.id));

  } catch (error) {
    if (inTransaction) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        console.error("Update location rollback error:", rollbackError);
      }
    }

    console.error("Update location error:", error);

    return res.status(500).json({
      error: "Internal server error"
    });

  } finally {
    client.release();
  }
}

async function deleteLocation(req, res) {
  try {
    const { id } = req.params;

    // збираємо масив заново без цієї локації, порядок решти не змінюється
    const result = await shards.poolFor(id).query(
      `
      UPDATE travel_plans
      SET locations = (
        SELECT COALESCE(jsonb_agg(l ORDER BY n), '[]'::jsonb)
        FROM jsonb_array_elements(locations) WITH ORDINALITY AS x(l, n)
        WHERE l ->> 'id' <> $2
      )
      WHERE locations @> $1::jsonb
      RETURNING id;
      `,
      [containsLocation(id), id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        error: "Location not found"
      });
    }

    return res.status(204).send();

  } catch (error) {
    console.error("Delete location error:", error);

    return res.status(500).json({
      error: "Internal server error"
    });
  }
}

module.exports = {
  formatLocation,
  createLocation,
  updateLocation,
  deleteLocation
};
