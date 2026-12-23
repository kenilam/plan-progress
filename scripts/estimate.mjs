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

const quantile = (values, share) => {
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
  const quartiles = quantile(durations, 0.75) - quantile(durations, 0.25);
  return Math.max(
    median(distances) * SIGMAS_PER_MIDDLE_DISTANCE,
    quartiles / SIGMAS_PER_QUARTILE_RANGE,
  );
};

const SIGMAS_FOR_NINE_IN_TEN = 1.645;

const width = ({ deviation, left, finished }) =>
  SIGMAS_FOR_NINE_IN_TEN * deviation * Math.sqrt(left + left ** 2 / finished);

const EIGHT_IN_TEN = 0.8;

const needed = ({ low, high, actual }) =>
  Math.abs(actual - (low + high) / 2) / ((high - low) / 2);

export const stretch = (record) => {
  const plans = record
    .map(({ predictions }) =>
      predictions
        .map(({ computed, actual, low, high }) => ({
          ...(computed ?? { low, high }),
          actual,
        }))
        .filter(({ low, high, actual }) => high > low && actual > 0)
        .map(needed),
    )
    .filter((ratios) => ratios.length > 0)
    .map(median);
  return plans.length < ENOUGH_SESSIONS
    ? 1
    : Math.max(1, quantile(plans, EIGHT_IN_TEN));
};

export const estimate = ({
  done,
  total,
  waiting = 0,
  failed = 0,
  first,
  durations,
  history,
  record = [],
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
  const computed = {
    low: Math.max(
      left * Math.min(...durations),
      left * typical - width({ deviation, left, finished }),
    ),
    high: most * typical + width({ deviation, left: most, finished }),
  };
  const middle = (computed.low + computed.high) / 2;
  const reach = ((computed.high - computed.low) / 2) * stretch(record);
  return {
    low: Math.max(0, middle - reach),
    high: middle + reach,
    typical,
    computed,
  };
};
