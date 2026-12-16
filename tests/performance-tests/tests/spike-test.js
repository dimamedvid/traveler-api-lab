/**
 * SPIKE TEST
 *
 * Звичайний рівень 10 сесій/с, різкий сплеск до 200 сесій/с за 10 секунд, потім повернення до 10 сесій/с і спостереження за відновленням.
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
      preAllocatedVUs: 100,
      maxVUs: 2500,
      stages: [
        { duration: '20s', target: 10 },
        { duration: '60s', target: 10 },   // нормальний рівень
        { duration: '10s', target: 200 },  // сплеск
        { duration: '60s', target: 200 },
        { duration: '10s', target: 10 },   // швидке зниження
        { duration: '120s', target: 10 },  // відновлення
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
