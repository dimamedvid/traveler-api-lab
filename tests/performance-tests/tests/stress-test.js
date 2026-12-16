/**
 * STRESS TEST
 *
 * Сходинки 30 -> 60 -> 120 -> 200 -> 300 сесій/с, потім повернення до 30 сесій/с, щоб перевірити відновлення.
 *
 * Executor: ramping-arrival-rate. Задаємо кількість нових сесій
 * користувачів за секунду, а не кількість VU. Якщо API сповільнюється,
 * k6 не зменшує навантаження сам, а запускає більше VU або
 * рахує dropped_iterations.
 *
 * Конкурентність: перед тестом створюється пул з USERS * 0.6 планів.
 * Більшість користувачів читає список і редагує випадковий план з пулу,
 * тому одночасні зміни одного плану дають 409 Conflict.
 */

import { createSharedPool, deleteSharedPool } from '../utils/shared-pool.js';
import { userJourney, COMMON_THRESHOLDS } from '../utils/concurrent-journey.js';

const USERS = Number(__ENV.USERS || 200);

export const options = {
  setupTimeout: '2m',
  scenarios: {
    main: {
      executor: 'ramping-arrival-rate',
      startRate: 0,
      timeUnit: '1s',
      preAllocatedVUs: 200,
      maxVUs: 3000,
      stages: [
        { duration: '30s', target: 30 },
        { duration: '90s', target: 30 },
        { duration: '30s', target: 60 },
        { duration: '90s', target: 60 },
        { duration: '30s', target: 120 },
        { duration: '90s', target: 120 },
        { duration: '30s', target: 200 },
        { duration: '90s', target: 200 },
        { duration: '30s', target: 300 },  // критичне навантаження
        { duration: '90s', target: 300 },
        { duration: '30s', target: 30 },   // різке зниження
        { duration: '150s', target: 30 },  // перевірка відновлення
        { duration: '10s', target: 0 },
      ],
      exec: 'journey',
    },
  },
  thresholds: COMMON_THRESHOLDS,
  summaryTrendStats: ['avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
};

export function setup() {
  return { pool: createSharedPool(USERS) };
}

export function journey() {
  userJourney();
}

export function teardown(data) {
  deleteSharedPool(data.pool);
}
