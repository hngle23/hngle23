// Deterministic PRNG (Mulberry32) so sample data never changes between renders
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function formatIsoDate(date) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function buildSampleGithubData(username = 'sample-user') {
  const rng = mulberry32(20261222);
  // Fixed 53-week calendar ending Sunday-aligned week containing 2026-12-19
  const endDate = new Date(Date.UTC(2026, 11, 19));
  const totalDays = 53 * 7;
  const startDate = new Date(endDate.getTime() - (totalDays - 1) * 86400000);

  const days = [];
  for (let i = 0; i < totalDays; i++) {
    const dt = new Date(startDate.getTime() + i * 86400000);
    const weekday = dt.getUTCDay();
    const isWeekend = weekday === 0 || weekday === 6;

    // Craft a realistic longest streak around week 33-36 (24 consecutive days)
    // and a clean current streak at the very end (9 consecutive days)
    let count = 0;
    if (i >= 232 && i <= 255) {
      count = Math.floor(rng() * 9) + 3;
    } else if (i >= totalDays - 9) {
      count = Math.floor(rng() * 7) + 2;
    } else if (i === totalDays - 10) {
      count = 0;
    } else {
      const r = rng();
      const activeProb = isWeekend ? 0.42 : 0.68;
      if (r < activeProb) {
        const intensity = rng();
        if (intensity < 0.45) count = Math.floor(rng() * 3) + 1;
        else if (intensity < 0.78) count = Math.floor(rng() * 5) + 4;
        else if (intensity < 0.93) count = Math.floor(rng() * 6) + 9;
        else count = Math.floor(rng() * 8) + 15;
      }
    }

    days.push({
      date: formatIsoDate(dt),
      contributionCount: count,
      weekday
    });
  }

  const weeks = [];
  for (let w = 0; w < 53; w++) {
    weeks.push({ contributionDays: days.slice(w * 7, w * 7 + 7) });
  }

  const totalContributions = days.reduce((s, d) => s + d.contributionCount, 0);

  return {
    isSample: true,
    username,
    stats: {
      commits: 842,
      prs: 64,
      issues: 29,
      stars: 318,
      repos: 24,
      followers: 145
    },
    languages: [
      { name: 'TypeScript', size: 440000, percentage: 44 },
      { name: 'JavaScript', size: 240000, percentage: 24 },
      { name: 'CSS', size: 150000, percentage: 15 },
      { name: 'GLSL', size: 100000, percentage: 10 },
      { name: 'Go', size: 70000, percentage: 7 }
    ],
    calendar: {
      totalContributions,
      weeks
    }
  };
}

export function computeStreakMetrics(calendar) {
  const days = [];
  for (const week of calendar.weeks || []) {
    for (const day of week.contributionDays || []) {
      days.push(day);
    }
  }
  days.sort((a, b) => a.date.localeCompare(b.date));

  let longest = { count: 0, startDate: null, endDate: null, dates: [] };
  let run = { count: 0, startDate: null, endDate: null, dates: [] };

  for (const day of days) {
    if (day.contributionCount > 0) {
      if (run.count === 0) run.startDate = day.date;
      run.count += 1;
      run.endDate = day.date;
      run.dates.push(day.date);
      if (run.count > longest.count) {
        longest = {
          count: run.count,
          startDate: run.startDate,
          endDate: run.endDate,
          dates: [...run.dates]
        };
      }
    } else {
      run = { count: 0, startDate: null, endDate: null, dates: [] };
    }
  }

  // Current streak: start from last day (or yesterday if last day has 0)
  let current = { count: 0, startDate: null, endDate: null };
  let idx = days.length - 1;
  if (idx >= 0 && days[idx].contributionCount === 0) {
    idx -= 1;
  }
  if (idx >= 0 && days[idx].contributionCount > 0) {
    current.endDate = days[idx].date;
    while (idx >= 0 && days[idx].contributionCount > 0) {
      current.count += 1;
      current.startDate = days[idx].date;
      idx -= 1;
    }
  }

  return {
    days,
    totalContributions: calendar.totalContributions ?? days.reduce((s, d) => s + d.contributionCount, 0),
    rangeStart: days[0]?.date ?? null,
    rangeEnd: days[days.length - 1]?.date ?? null,
    longestStreak: longest,
    currentStreak: current
  };
}
