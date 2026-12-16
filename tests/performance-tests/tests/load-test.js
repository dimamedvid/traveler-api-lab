/**
 * LOAD TEST
 *
 * Очікуване навантаження: до 30 нових сесій за секунду (близько 100 одночасних користувачів), 5 хвилин утримання.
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

const USERS = Number(__ENV.USERS || 100);

export const options = {
  setupTimeout: '2m',
  scenarios: {
    main: {
      executor: 'ramping-arrival-rate',
      startRate: 0,
      timeUnit: '1s',
      preAllocatedVUs: 100,
      maxVUs: 600,
      stages: [
        { duration: '2m', target: 30 },  // наростання
        { duration: '5m', target: 30 },  // утримання
        { duration: '1m', target: 0 },   // зниження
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
