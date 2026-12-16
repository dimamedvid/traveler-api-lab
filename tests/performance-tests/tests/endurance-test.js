/**
 * ENDURANCE (SOAK) TEST
 *
 * Помірне навантаження 20 сесій/с (близько 60-70 одночасних користувачів) протягом 30 хвилин.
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

const USERS = Number(__ENV.USERS || 60);

export const options = {
  setupTimeout: '2m',
  scenarios: {
    main: {
      executor: 'ramping-arrival-rate',
      startRate: 0,
      timeUnit: '1s',
      preAllocatedVUs: 80,
      maxVUs: 600,
      stages: [
        { duration: '2m', target: 20 },
        { duration: '26m', target: 20 },
        { duration: '2m', target: 0 },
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
