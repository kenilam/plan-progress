import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const data = process.argv[2] ?? process.env.CLAUDE_PLUGIN_DATA;

const read = () => {
  try {
    return readFileSync(join(data, 'accuracy.jsonl'), 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  } catch {
    return [];
  }
};

const middle = (values) => [...values].sort((a, b) => a - b)[values.length >> 1];

const percent = (part, whole) => `${Math.round((part / whole) * 100)}%`;

const plans = read();
const predictions = plans.flatMap((plan) => plan.predictions);

if (predictions.length === 0) {
  console.log('plan-progress: no finished plan has an estimate to score yet');
  process.exit(0);
}

const count = (test) => predictions.filter(test).length;
const inside = count(({ low, high, actual }) => actual >= low && actual <= high);
const faster = count(({ low, actual }) => actual < low);
const slower = count(({ high, actual }) => actual > high);
const timed = predictions.filter(({ actual }) => actual > 0);
const ratios = timed.map(({ low, high, actual }) => (low + high) / 2 / actual);
const widths = timed.map(({ low, high, actual }) => (high - low) / actual);
const sizes =
  timed.length > 0
    ? [
        `the middle of the range was ${middle(ratios).toFixed(2)} times the real time`,
        `the range was ${middle(widths).toFixed(2)} times the real time wide`,
      ]
    : [];

console.log(
  [
    `${predictions.length} estimates from ${plans.length} finished plans`,
    `${percent(inside, predictions.length)} had the real time inside the range`,
    `${percent(faster, predictions.length)} finished sooner than the range`,
    `${percent(slower, predictions.length)} finished later than the range`,
    ...sizes,
  ].join('\n'),
);
