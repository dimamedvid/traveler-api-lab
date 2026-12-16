/**
 * Сценарій користувача з конкурентною роботою над спільними планами.
 *
 * Типи користувачів:
 *  - editor  (60%) читає список планів, бере випадковий план з пулу
 *                  і редагує його та одну з його локацій;
 *  - browser (25%) тільки переглядає список і 2-3 плани;
 *  - creator (15%) створює свій план, додає локації, редагує і видаляє.
 *
 * Якщо PUT повертає 409, план читається заново (свіжа version)
 * і зміна повторюється, максимум MAX_ATTEMPTS разів.
 */

import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';
import { ENDPOINTS, DEFAULT_HEADERS } from '../config/endpoints.js';
import { POOL_PREFIX } from './shared-pool.js';
import {
  generateTravelPlan,
  generateLocationWithDates,
} from './data-generator.js';

const MAX_ATTEMPTS = 4;
const REQUEST_TIMEOUT = __ENV.REQ_TIMEOUT || '10s';

export const planConflicts = new Counter('plan_conflicts_409');
export const locationConflicts = new Counter('location_conflicts_409');
export const conflictRate = new Rate('update_conflict_rate');
export const lostUpdates = new Rate('lost_updates');
export const editAttempts = new Trend('edit_attempts');
export const serverErrors = new Counter('server_errors_5xx');

function req(method, url, body, expected, type, name) {
  const params = {
    headers: DEFAULT_HEADERS,
    timeout: REQUEST_TIMEOUT,
    tags: { type, name },
    responseCallback: http.expectedStatuses(...expected),
  };
  const res = http.request(method, url, body ? JSON.stringify(body) : null, params);
  check(res, { [`${name} status ok`]: (r) => expected.includes(r.status) });
  if (res.status >= 500 || res.status === 0) serverErrors.add(1);
  return res;
}

function parse(res) {
  try {
    return JSON.parse(res.body);
  } catch (e) {
    return null;
  }
}

function think(min = 0.3, max = 1.0) {
  sleep(Math.random() * (max - min) + min);
}

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

function listPlans() {
  const res = req('GET', ENDPOINTS.TRAVEL_PLANS, null, [200], 'read', 'GET /travel-plans');
  return res.status === 200 ? parse(res) || [] : [];
}

function getPlan(id) {
  const res = req('GET', ENDPOINTS.TRAVEL_PLAN_BY_ID(id), null, [200, 404], 'read', 'GET /travel-plans/:id');
  return res.status === 200 ? parse(res) : null;
}

/** Редагування плану з повтором після 409. */
function editPlanWithRetry(planId, firstCopy) {
  let plan = firstCopy;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    if (!plan) return;
    const res = req('PUT', ENDPOINTS.TRAVEL_PLAN_BY_ID(planId), {
      description: `Edited by VU ${__VU} at ${Date.now()}`,
      budget: Number((Math.random() * 5000 + 100).toFixed(2)),
      version: plan.version,
    }, [200, 409], 'write', 'PUT /travel-plans/:id');

    if (res.status === 200) {
      conflictRate.add(0);
      lostUpdates.add(0);
      editAttempts.add(attempt);
      return;
    }
    if (res.status === 409) {
      planConflicts.add(1);
      conflictRate.add(1);
      think(0.1, 0.3);
      plan = getPlan(planId); // 409 = заново запитати документ
      continue;
    }
    return; // 4xx/5xx/timeout
  }
  lostUpdates.add(1);
  editAttempts.add(MAX_ATTEMPTS);
}

/** Редагування випадкової локації плану з повтором після 409. */
function editLocationWithRetry(planId, firstCopy) {
  let plan = firstCopy;
  if (!plan || !plan.locations || plan.locations.length === 0) return;
  // користувачі найчастіше правлять перші (головні) зупинки маршруту
  const locId = pick(plan.locations.slice(0, 3)).id;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const loc = plan && plan.locations ? plan.locations.find((l) => l.id === locId) : null;
    if (!loc) return;
    const res = req('PUT', ENDPOINTS.LOCATION_BY_ID(loc.id), {
      notes: `Changed by VU ${__VU} at ${Date.now()}`,
      budget: Number((Math.random() * 500 + 10).toFixed(2)),
      version: loc.version,
    }, [200, 404, 409], 'write', 'PUT /locations/:id');

    if (res.status === 200 || res.status === 404) {
      conflictRate.add(0);
      lostUpdates.add(0);
      editAttempts.add(attempt);
      return;
    }
    if (res.status === 409) {
      locationConflicts.add(1);
      conflictRate.add(1);
      think(0.1, 0.3);
      plan = getPlan(planId);
      continue;
    }
    return;
  }
  lostUpdates.add(1);
  editAttempts.add(MAX_ATTEMPTS);
}

function editorJourney() {
  const all = listPlans();
  const shared = all.filter((p) => p.title && p.title.startsWith(POOL_PREFIX));
  if (shared.length === 0) return;
  think();

  const planId = pick(shared).id;
  let plan = getPlan(planId);
  think();

  editPlanWithRetry(planId, plan);
  think();

  if (Math.random() < 0.6) {
    plan = getPlan(planId);
    think(); // користувач змінює дані локації у формі
    editLocationWithRetry(planId, plan);
    think();
  }

  // іноді додає нову локацію в чужий план
  if (Math.random() < 0.2 && plan && plan.locations && plan.locations.length < 12) {
    req('POST', ENDPOINTS.LOCATIONS_FOR_PLAN(planId), generateLocationWithDates(40),
      [201], 'write', 'POST /travel-plans/:id/locations');
  }
}

function browserJourney() {
  const all = listPlans();
  if (all.length === 0) return;
  const n = 2 + Math.floor(Math.random() * 2);
  for (let i = 0; i < n; i++) {
    think();
    getPlan(pick(all).id);
  }
}

function creatorJourney() {
  const res = req('POST', ENDPOINTS.TRAVEL_PLANS, generateTravelPlan(), [201], 'write', 'POST /travel-plans');
  const plan = res.status === 201 ? parse(res) : null;
  if (!plan) return;
  think();
  for (let i = 0; i < 2; i++) {
    req('POST', ENDPOINTS.LOCATIONS_FOR_PLAN(plan.id), generateLocationWithDates(30 + i),
      [201], 'write', 'POST /travel-plans/:id/locations');
    think();
  }
  const fresh = getPlan(plan.id);
  think();
  editPlanWithRetry(plan.id, fresh);
  think();
  req('DELETE', ENDPOINTS.TRAVEL_PLAN_BY_ID(plan.id), null, [204], 'write', 'DELETE /travel-plans/:id');
}

export function userJourney() {
  const r = Math.random();
  if (r < 0.60) editorJourney();
  else if (r < 0.85) browserJourney();
  else creatorJourney();
}

/** Пороги, однакові для всіх тестів (щоб бачити, де вони ламаються). */
export const COMMON_THRESHOLDS = {
  'http_req_duration': ['p(95)<500'],
  'http_req_duration{type:read}': ['p(95)<500'],
  'http_req_duration{type:write}': ['p(95)<1000'],
  'http_req_failed': ['rate<0.01'],
  'lost_updates': ['rate<0.05'],
  'dropped_iterations': ['count<1'],
  'plan_conflicts_409': ['count>0'],
  'location_conflicts_409': ['count>0'],
};
