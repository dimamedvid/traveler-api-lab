/**
 * LOCATIONS TEST (порівняння таблиці locations і JSONB)
 *
 * setup: створюємо PLANS планів, у кожному LOCS локацій (як типовий маршрут).
 * Далі постійна інтенсивність RATE ітерацій за секунду протягом DURATION.
 * Кожна ітерація працює з випадковим планом:
 *   1. GET плану разом з локаціями (читання);
 *   2. PUT однієї з його локацій з версією з GET (200 або 409, якщо хтось встиг раніше);
 *   3. POST нової локації;
 *   4. DELETE цієї локації, щоб кількість локацій у плані не росла.
 */

import http from 'k6/http';
import { check } from 'k6';
import { BASE_URL } from '../config/endpoints.js';

const PLANS = Number(__ENV.PLANS || 1000);
const LOCS = Number(__ENV.LOCS || 8);
const RATE = Number(__ENV.RATE || 150);
const HEADERS = { 'Content-Type': 'application/json' };

export const options = {
  setupTimeout: '5m',
  scenarios: {
    locations: {
      executor: 'constant-arrival-rate',
      rate: RATE,
      timeUnit: '1s',
      duration: __ENV.DURATION || '3m',
      preAllocatedVUs: 100,
      maxVUs: 500,
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{op:get_plan}': ['p(95)<500'],
    'http_req_duration{op:put_location}': ['p(95)<500'],
    'http_req_duration{op:post_location}': ['p(95)<500'],
    'http_req_duration{op:delete_location}': ['p(95)<500'],
  },
  summaryTrendStats: ['avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
};

function location(i) {
  return {
    name: `Stop ${i}`,
    address: `Main street ${i}`,
    latitude: 48 + i / 10,
    longitude: 24 + i / 10,
    arrival_date: `2027-07-0${(i % 9) + 1}T10:00:00Z`,
    departure_date: `2027-07-0${(i % 9) + 1}T18:00:00Z`,
    budget: 100 + i,
    notes: 'Seed location for the JSONB test',
  };
}

export function setup() {
  const ids = [];
  for (let start = 0; start < PLANS; start += 50) {
    const batch = [];
    for (let i = start; i < Math.min(start + 50, PLANS); i++) {
      batch.push(['POST', `${BASE_URL}/api/travel-plans`,
        JSON.stringify({ title: `JSONB test ${i}`, budget: 5000 }), { headers: HEADERS }]);
    }
    for (const r of http.batch(batch)) {
      if (r.status === 201) ids.push(r.json('id'));
    }
  }
  // локації додаємо по черзі для кожного плану, щоб visit_order був 1..LOCS
  for (let n = 0; n < LOCS; n++) {
    for (let start = 0; start < ids.length; start += 50) {
      http.batch(ids.slice(start, start + 50).map((id) =>
        ['POST', `${BASE_URL}/api/travel-plans/${id}/locations`,
          JSON.stringify(location(n + 1)), { headers: HEADERS }]));
    }
  }
  return { ids };
}

export default function (data) {
  const id = data.ids[Math.floor(Math.random() * data.ids.length)];

  const plan = http.get(`${BASE_URL}/api/travel-plans/${id}`,
    { tags: { op: 'get_plan', type: 'read' } });
  if (!check(plan, { 'plan read': (r) => r.status === 200 && r.json('locations').length >= LOCS })) {
    return;
  }

  const locs = plan.json('locations');
  const loc = locs[Math.floor(Math.random() * locs.length)];
  const put = http.put(`${BASE_URL}/api/locations/${loc.id}`,
    JSON.stringify({ notes: `Updated by VU ${__VU}`, version: loc.version }),
    {
      headers: HEADERS,
      tags: { op: 'put_location', type: 'write' },
      responseCallback: http.expectedStatuses(200, 409, 404),
    });
  check(put, { 'location updated or conflict': (r) => [200, 409, 404].includes(r.status) });

  const created = http.post(`${BASE_URL}/api/travel-plans/${id}/locations`,
    JSON.stringify(location(99)),
    { headers: HEADERS, tags: { op: 'post_location', type: 'write' } });
  if (!check(created, { 'location created': (r) => r.status === 201 })) {
    return;
  }

  const del = http.del(`${BASE_URL}/api/locations/${created.json('id')}`, null,
    { tags: { op: 'delete_location', type: 'write' } });
  check(del, { 'location deleted': (r) => r.status === 204 });
}
