/**
 * Спільний пул планів для конкурентних тестів.
 *
 * Ідея з коментаря викладача: створюємо заздалегідь
 * POOL_SIZE = кількість користувачів * 0.6 планів.
 * Користувачів більше, ніж планів, тому кілька людей
 * одночасно редагують той самий план, і оптимістичне
 * блокування реально дає 409 Conflict.
 */

import http from 'k6/http';
import { ENDPOINTS, DEFAULT_HEADERS } from '../config/endpoints.js';
import { generateTravelPlan, generateLocationWithDates } from './data-generator.js';

export const POOL_PREFIX = '[POOL]';
export const POOL_RATIO = 0.6;
const BATCH = 50;

export function poolSizeFor(users) {
  return Math.ceil(users * POOL_RATIO);
}

function postBatch(items) {
  const out = [];
  for (let i = 0; i < items.length; i += BATCH) {
    const chunk = items.slice(i, i + BATCH).map((it) => ({
      method: 'POST',
      url: it.url,
      body: JSON.stringify(it.body),
      params: { headers: DEFAULT_HEADERS, tags: { name: 'setup' } },
    }));
    out.push(...http.batch(chunk));
  }
  return out;
}

/**
 * Створює пул спільних планів, у кожному 2 локації.
 * Викликається в setup(), повертає масив id.
 */
export function createSharedPool(users) {
  const size = poolSizeFor(users);

  // якщо попередній запуск обірвався і не дійшов до teardown,
  // старий пул видаляємо, щоб розмір пулу був саме users * 0.6
  const old = JSON.parse(http.get(ENDPOINTS.TRAVEL_PLANS, { tags: { name: 'setup' } }).body)
    .filter((p) => p.title && p.title.startsWith(POOL_PREFIX))
    .map((p) => p.id);
  if (old.length > 0) {
    console.log(`Removing ${old.length} plans left from previous run`);
    deleteSharedPool(old);
  }

  const planReqs = [];
  for (let i = 0; i < size; i++) {
    const plan = generateTravelPlan();
    plan.title = `${POOL_PREFIX} ${plan.title} #${i + 1}`;
    planReqs.push({ url: ENDPOINTS.TRAVEL_PLANS, body: plan });
  }

  const ids = postBatch(planReqs)
    .filter((r) => r.status === 201)
    .map((r) => JSON.parse(r.body).id);

  // по 2 локації в кожен план (дві хвилі, щоб не було гонки за visit_order)
  for (let wave = 0; wave < 2; wave++) {
    postBatch(ids.map((id) => ({
      url: ENDPOINTS.LOCATIONS_FOR_PLAN(id),
      body: generateLocationWithDates(30 + wave),
    })));
  }

  console.log(`Shared pool: ${ids.length} plans for ${users} users (ratio ${POOL_RATIO})`);
  return ids;
}

/** Видаляє пул після тесту (локації видаляються каскадно). */
export function deleteSharedPool(ids) {
  for (let i = 0; i < ids.length; i += BATCH) {
    http.batch(ids.slice(i, i + BATCH).map((id) => ({
      method: 'DELETE',
      url: ENDPOINTS.TRAVEL_PLAN_BY_ID(id),
      params: { tags: { name: 'teardown' } },
    })));
  }
}
