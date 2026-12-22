const ENOUGH_TASKS = 3;
const ENOUGH_SESSIONS = 3;

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
};

export const growth = (history) => {
  const ratios = Object.values(history)
    .filter(({ first, final }) => first > 0 && final >= first)
    .map(({ first, final }) => final / first);
  return ratios.length < ENOUGH_SESSIONS ? 1 : median(ratios);
};

const spread = (durations, mean) => {
  const squares = durations.map((duration) => (duration - mean) ** 2);
  const sum = squares.reduce((total, square) => total + square, 0);
  return Math.sqrt(sum / (durations.length - 1));
};

const width = ({ deviation, left, finished }) =>
  deviation * Math.sqrt(left + left ** 2 / finished);

export const estimate = ({
  done,
  total,
  waiting = 0,
  first,
  durations,
  history,
}) => {
  const left = total - done - waiting;
  if (left <= 0 || durations.length < ENOUGH_TASKS) {
    return null;
  }
  const finished = durations.length;
  const mean = durations.reduce((sum, duration) => sum + duration, 0) / finished;
  const deviation = spread(durations, mean);
  const expected = Math.round((first ?? total) * growth(history));
  const most = Math.max(left, expected - done - waiting);
  return {
    low: Math.max(0, left * mean - width({ deviation, left, finished })),
    high: most * mean + width({ deviation, left: most, finished }),
  };
};
