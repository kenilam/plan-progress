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

const SIGMAS_PER_QUARTILE_RANGE = 1.349;

const quartile = (values, share) => {
  const sorted = [...values].sort((a, b) => a - b);
  const position = (sorted.length - 1) * share;
  const under = Math.floor(position);
  const over = Math.ceil(position);
  return sorted[under] + (sorted[over] - sorted[under]) * (position - under);
};

const SIGMAS_PER_MIDDLE_DISTANCE = 1.4826;

const spread = (durations) => {
  const typical = median(durations);
  const distances = durations.map((duration) => Math.abs(duration - typical));
  const quartiles = quartile(durations, 0.75) - quartile(durations, 0.25);
  return Math.max(
    median(distances) * SIGMAS_PER_MIDDLE_DISTANCE,
    quartiles / SIGMAS_PER_QUARTILE_RANGE,
  );
};

const SIGMAS_FOR_NINE_IN_TEN = 1.645;

const width = ({ deviation, left, finished }) =>
  SIGMAS_FOR_NINE_IN_TEN * deviation * Math.sqrt(left + left ** 2 / finished);

export const estimate = ({
  done,
  total,
  waiting = 0,
  failed = 0,
  first,
  durations,
  history,
}) => {
  const left = total - done - waiting - failed;
  if (left <= 0 || durations.length < ENOUGH_TASKS) {
    return null;
  }
  const finished = durations.length;
  const typical = median(durations);
  const deviation = spread(durations);
  const expected = Math.round((first ?? total) * growth(history));
  const most = Math.max(left, expected - done - waiting - failed);
  return {
    low: Math.max(
      left * Math.min(...durations),
      left * typical - width({ deviation, left, finished }),
    ),
    high: most * typical + width({ deviation, left: most, finished }),
    typical,
  };
};
