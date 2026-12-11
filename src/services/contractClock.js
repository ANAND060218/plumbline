const DAY_MS = 24 * 60 * 60 * 1000;

function toUtcDate(value) {
  const date = value instanceof Date ? new Date(value) : new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Invalid clock date: ${value}.`);
  }
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function dateKey(date) {
  return date.toISOString().slice(0, 10);
}

function isBusinessDay(date, holidays) {
  const day = date.getUTCDay();
  return day !== 0 && day !== 6 && !holidays.has(dateKey(date));
}

function validateEvents(events) {
  if (!Array.isArray(events)) {
    throw new Error('Clock events must be provided as an array.');
  }

  const allowedTypes = new Set(['started', 'paused_for_clarification', 'resumed', 'closed']);
  const sorted = events.map((event) => {
    if (!allowedTypes.has(event?.type)) {
      throw new Error(`Unsupported clock event: ${event?.type ?? 'unknown'}.`);
    }
    return { ...event, date: toUtcDate(event.at) };
  }).sort((left, right) => left.date - right.date);

  if (sorted.length === 0 || sorted[0].type !== 'started') {
    throw new Error('A clock must begin with a started event.');
  }

  let running = false;
  for (const event of sorted) {
    if (event.type === 'started' && !running) {
      running = true;
    } else if (event.type === 'paused_for_clarification' && running) {
      running = false;
    } else if (event.type === 'resumed' && !running) {
      running = true;
    } else if (event.type === 'closed' && running) {
      running = false;
    } else {
      throw new Error(`Invalid clock transition: ${event.type}.`);
    }
  }

  return sorted;
}

function businessDaysBetween(start, end, holidays, excludedDates = new Set()) {
  let count = 0;
  for (let cursor = new Date(start.getTime() + DAY_MS); cursor <= end; cursor = new Date(cursor.getTime() + DAY_MS)) {
    if (isBusinessDay(cursor, holidays) && !excludedDates.has(dateKey(cursor))) {
      count += 1;
    }
  }
  return count;
}

export function addBusinessDays(startDate, businessDays, holidayDates = []) {
  if (!Number.isInteger(businessDays) || businessDays < 0) {
    throw new Error('Business days must be a non-negative integer.');
  }

  const cursor = toUtcDate(startDate);
  const holidays = new Set(holidayDates);
  let remaining = businessDays;
  while (remaining > 0) {
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    if (isBusinessDay(cursor, holidays)) {
      remaining -= 1;
    }
  }
  return dateKey(cursor);
}

export function summarizeContractClock({ events, responseDays, now = new Date(), holidays = [] }) {
  if (!Number.isInteger(responseDays) || responseDays < 1) {
    throw new Error('Response days must be a positive integer.');
  }

  const sortedEvents = validateEvents(events);
  const start = sortedEvents[0].date;
  const today = toUtcDate(now);
  if (today < start) {
    throw new Error('The current time cannot be earlier than the clock start.');
  }

  const holidaySet = new Set(holidays);
  const pausedDates = new Set();
  let pausedAt = null;
  let closedAt = null;

  for (const event of sortedEvents) {
    if (event.type === 'paused_for_clarification') {
      pausedAt = event.date;
    } else if (event.type === 'resumed' && pausedAt) {
      for (let cursor = new Date(pausedAt); cursor < event.date; cursor = new Date(cursor.getTime() + DAY_MS)) {
        pausedDates.add(dateKey(cursor));
      }
      pausedAt = null;
    } else if (event.type === 'closed') {
      closedAt = event.date;
    }
  }

  if (pausedAt) {
    const throughDate = closedAt && closedAt < today ? closedAt : today;
    for (let cursor = new Date(pausedAt); cursor <= throughDate; cursor = new Date(cursor.getTime() + DAY_MS)) {
      pausedDates.add(dateKey(cursor));
    }
  }

  const effectiveEnd = closedAt && closedAt < today ? closedAt : today;
  const elapsedBusinessDays = businessDaysBetween(start, effectiveEnd, holidaySet, pausedDates);
  const pausedBusinessDays = [...pausedDates].filter((date) => isBusinessDay(toUtcDate(date), holidaySet)).length;
  const deadlineDate = addBusinessDays(start, responseDays + pausedBusinessDays, holidays);
  const isClosed = closedAt !== null;

  return {
    deadlineDate,
    elapsedBusinessDays,
    pausedBusinessDays,
    status: isClosed ? 'closed' : pausedAt ? 'paused_for_clarification' : 'running',
    overdue: !isClosed && !pausedAt && dateKey(today) > deadlineDate,
  };
}
