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
    totalContributions:
      calendar.totalContributions ?? days.reduce((s, d) => s + d.contributionCount, 0),
    rangeStart: days[0]?.date ?? null,
    rangeEnd: days[days.length - 1]?.date ?? null,
    longestStreak: longest,
    currentStreak: current
  };
}
