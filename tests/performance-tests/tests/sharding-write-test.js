/**
 * SHARDING WRITE TEST
 *
 * Порівняння однієї БД і 16 шардів під інтенсивним записом.
 * Постійна інтенсивність (constant-arrival-rate): RATE ітерацій за секунду, 3 хвилини.
 * Кожна ітерація: створити план, додати локацію, прочитати план з локаціями,
 * оновити план. Тобто 3 запити на запис і 1 на читання.
 * Список усіх планів тут не читаємо, бо після тесту в ньому десятки тисяч рядків.
 */

import http from 'k6/http';
import { check } from 'k6';
import { BASE_URL } from '../config/endpoints.js';

const RATE = Number(__ENV.RATE || 200);
const JSON_HEADERS = { 'Content-Type': 'application/json' };

export const options = {
  scenarios: {
    writes: {
      executor: 'constant-arrival-rate',
      rate: RATE,
      timeUnit: '1s',
      duration: __ENV.DURATION || '3m',
      preAllocatedVUs: 100,
      maxVUs: 1000,
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
  },
  summaryTrendStats: ['avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
};

export default function () {
  const write = { tags: { type: 'write' }, headers: JSON_HEADERS };

  const created = http.post(
    `${BASE_URL}/api/travel-plans`,
    JSON.stringify({ title: `Shard test ${__VU}-${__ITER}`, budget: 1000 }),
    write
  );
  if (!check(created, { 'plan created': (r) => r.status === 201 })) {
    return;
  }
  const plan = created.json();

  const location = http.post(
    `${BASE_URL}/api/travel-plans/${plan.id}/locations`,
    JSON.stringify({ name: 'Kyiv', latitude: 50.45, longitude: 30.52 }),
    write
  );
  check(location, { 'location created': (r) => r.status === 201 });

  const read = http.get(`${BASE_URL}/api/travel-plans/${plan.id}`, { tags: { type: 'read' } });
  check(read, { 'plan has location': (r) => r.status === 200 && r.json('locations').length === 1 });

  const updated = http.put(
    `${BASE_URL}/api/travel-plans/${plan.id}`,
    JSON.stringify({ title: 'Updated', version: plan.version }),
    write
  );
  check(updated, { 'plan updated': (r) => r.status === 200 });
}
