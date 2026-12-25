import Decimal from 'decimal.js';
import type { LevelId, Question, TagId, TagWeight } from '../types/numa';
import { getLevelInfo, TAG_CATALOG } from './tagCatalog';

export type Rng = () => number;

function randInt(min: number, max: number, rng: Rng): number {
  return Math.floor(rng() * (max - min + 1)) + min;
}

function pickOne<T>(items: readonly T[], rng: Rng): T {
  return items[Math.floor(rng() * items.length)];
}

/**
 * Format a Decimal to a clean canonical string without trailing decimal zeros
 * (e.g., 6.50 -> "6.5", 10.0 -> "10", 0.75 -> "0.75").
 */
export function formatDecimalExact(val: Decimal): string {
  const fixed = val.toFixed();
  if (!fixed.includes('.')) return fixed;
  return fixed.replace(/\.?0+$/, '');
}

let qSeq = 0;
function makeId(): string {
  qSeq += 1;
  return `q_${Date.now().toString(36)}_${qSeq.toString(36)}`;
}

function buildQuestion(
  expression: string,
  answerDec: Decimal,
  primaryTag: TagId,
  extraTags: string[] = []
): Question {
  const info = TAG_CATALOG[primaryTag];
  const answer = formatDecimalExact(answerDec);
  const hasDecimal = expression.includes('.') || answer.includes('.');
  const tags = Array.from(
    new Set([primaryTag, info.category, info.level, ...extraTags])
  );
  return {
    id: makeId(),
    expression,
    answer,
    level: info.level,
    primaryTag,
    tags,
    hasDecimal,
  };
}

function clamp01(val: number): number {
  if (!Number.isFinite(val)) return 0.5;
  return Math.max(0, Math.min(1, val));
}

function randIntBand(
  min: number,
  max: number,
  t: number,
  rng: Rng,
  windowFraction = 0.48
): number {
  if (max <= min) return min;
  const span = max - min;
  const halfWin = Math.max(0.5, span * windowFraction * 0.5);
  const center = min + span * clamp01(t);
  const lo = Math.max(min, Math.floor(center - halfWin));
  const hi = Math.min(max, Math.ceil(center + halfWin));
  return randInt(lo, hi, rng);
}

function pickBand<T>(
  items: readonly T[],
  t: number,
  rng: Rng,
  windowFraction = 0.45
): T {
  if (items.length <= 1) return items[0];
  const idx = randIntBand(0, items.length - 1, t, rng, windowFraction);
  return items[idx];
}

const ADD_20_CARRY_PAIRS: readonly [number, number][] = (() => {
  const pairs: [number, number][] = [];
  for (let a = 3; a <= 9; a += 1) {
    for (let b = Math.max(2, 11 - a); b <= 9; b += 1) {
      pairs.push([a, b]);
    }
  }
  return pairs.sort(
    (x, y) =>
      x[0] + x[1] + Math.min(x[0], x[1]) * 0.25 -
      (y[0] + y[1] + Math.min(y[0], y[1]) * 0.25)
  );
})();

const SUB_20_BORROW_PAIRS: readonly [number, number][] = (() => {
  const pairs: [number, number][] = [];
  for (let onesA = 1; onesA <= 8; onesA += 1) {
    const a = 10 + onesA;
    for (let b = onesA + 1; b <= 9; b += 1) {
      pairs.push([a, b]);
    }
  }
  return pairs.sort(
    (x, y) => x[1] * 10 + (20 - x[0]) - (y[1] * 10 + (20 - y[0]))
  );
})();

const MUL_DIV_TABLE_PAIRS: readonly [number, number][] = (() => {
  const pairs: [number, number][] = [];
  for (let a = 2; a <= 9; a += 1) {
    for (let b = 2; b <= 9; b += 1) {
      pairs.push([a, b]);
    }
  }
  const score = (a: number, b: number) =>
    (a === 2 || b === 2 || a === 5 || b === 5 ? -8 : 0) +
    a +
    b +
    (a >= 6 && b >= 6 ? 6 : 0);
  return pairs.sort((x, y) => score(x[0], x[1]) - score(y[0], y[1]));
})();

const DEC_DIV_ORDERED_DIVISORS: readonly string[] = [
  '0.5',
  '0.2',
  '2',
  '4',
  '5',
  '0.4',
  '3',
  '6',
  '8',
  '0.6',
  '0.8',
  '0.3',
  '0.9',
  '7',
  '9',
  '1.2',
  '1.5',
  '2.5',
  '0.7',
];

function generateQuestionByTagWithIntensity(
  tag: TagId,
  rng: Rng,
  rawIntensity: number
): Question {
  const t = clamp01(rawIntensity);
  switch (tag) {
    // ────────── L1: 20以内整数加减 ──────────
    case 'add_20_no_carry': {
      if (rng() < 0.72 - t * 0.55) {
        const a = randIntBand(2, 6, t, rng);
        const b = randIntBand(1, 9 - a, t, rng);
        return buildQuestion(`${a} + ${b}`, new Decimal(a).plus(b), tag, ['add', 'no_carry']);
      }
      const onesA = randIntBand(0, 7, t, rng);
      const a = 10 + onesA;
      const b = randIntBand(1, 9 - onesA, t, rng);
      return buildQuestion(`${a} + ${b}`, new Decimal(a).plus(b), tag, ['add', 'no_carry']);
    }

    case 'add_20_carry': {
      const [a, b] = pickBand(ADD_20_CARRY_PAIRS, t, rng);
      return buildQuestion(`${a} + ${b}`, new Decimal(a).plus(b), tag, ['add', 'carry']);
    }

    case 'sub_20_no_borrow': {
      if (rng() < 0.7 - t * 0.55) {
        const a = randIntBand(4, 9, t, rng);
        const b = randIntBand(1, a - 1, t, rng);
        return buildQuestion(`${a} - ${b}`, new Decimal(a).minus(b), tag, ['sub', 'no_borrow']);
      }
      const onesA = randIntBand(2, 9, t, rng);
      const a = 10 + onesA;
      const b = randIntBand(1, onesA, t, rng);
      return buildQuestion(`${a} - ${b}`, new Decimal(a).minus(b), tag, ['sub', 'no_borrow']);
    }

    case 'sub_20_borrow': {
      const [a, b] = pickBand(SUB_20_BORROW_PAIRS, t, rng);
      return buildQuestion(`${a} - ${b}`, new Decimal(a).minus(b), tag, ['sub', 'borrow']);
    }

    // ────────── L2: 100以内整数加减 ──────────
    case 'add_100_no_carry': {
      const tensA = randIntBand(1, 7, t, rng);
      const onesA = randIntBand(1, 8, t, rng);
      const tensB = randIntBand(1, 9 - tensA, t, rng);
      const onesB = randIntBand(1, 9 - onesA, t, rng);
      const a = tensA * 10 + onesA;
      const b = tensB * 10 + onesB;
      return buildQuestion(`${a} + ${b}`, new Decimal(a).plus(b), tag, ['add', '2digit', 'no_carry']);
    }

    case 'add_100_carry': {
      const tensA = randIntBand(1, 7, t, rng);
      const onesA = randIntBand(2, 9, t, rng);
      const maxTensB = Math.max(1, 8 - tensA);
      const tensB = randIntBand(1, maxTensB, t, rng);
      const onesB = randIntBand(10 - onesA, 9, t, rng);
      const a = tensA * 10 + onesA;
      const b = tensB * 10 + onesB;
      return buildQuestion(`${a} + ${b}`, new Decimal(a).plus(b), tag, ['add', '2digit', 'carry']);
    }

    case 'sub_100_no_borrow': {
      const tensA = randIntBand(3, 9, t, rng);
      const onesA = randIntBand(2, 9, t, rng);
      const tensB = randIntBand(1, tensA - 1, t, rng);
      const onesB = randIntBand(1, onesA, t, rng);
      const a = tensA * 10 + onesA;
      const b = tensB * 10 + onesB;
      return buildQuestion(`${a} - ${b}`, new Decimal(a).minus(b), tag, ['sub', '2digit', 'no_borrow']);
    }

    case 'sub_100_borrow': {
      const tensA = randIntBand(3, 9, t, rng);
      const onesA = randIntBand(0, 8, 1 - t, rng);
      const tensB = randIntBand(1, tensA - 1, t, rng);
      const onesB = randIntBand(onesA + 1, 9, t, rng);
      const a = tensA * 10 + onesA;
      const b = tensB * 10 + onesB;
      return buildQuestion(`${a} - ${b}`, new Decimal(a).minus(b), tag, ['sub', '2digit', 'borrow']);
    }

    // ────────── L3: 表内乘除与整十乘除 ──────────
    case 'mul_table': {
      const [a, b] = pickBand(MUL_DIV_TABLE_PAIRS, t, rng);
      return buildQuestion(`${a} × ${b}`, new Decimal(a).mul(b), tag, ['mul']);
    }

    case 'div_table': {
      const [divisor, quotient] = pickBand(MUL_DIV_TABLE_PAIRS, t, rng);
      const dividend = divisor * quotient;
      return buildQuestion(`${dividend} ÷ ${divisor}`, new Decimal(quotient), tag, ['div']);
    }

    case 'mul_tens': {
      if (rng() < 0.85 - t * 0.45) {
        const a = randIntBand(2, 9, t, rng) * 10;
        const b = randIntBand(2, 9, t, rng);
        return buildQuestion(`${a} × ${b}`, new Decimal(a).mul(b), tag, ['mul', 'tens']);
      }
      const a = randIntBand(2, 9, t, rng) * 10;
      const b = randIntBand(2, 9, t, rng) * 10;
      return buildQuestion(`${a} × ${b}`, new Decimal(a).mul(b), tag, ['mul', 'tens']);
    }

    case 'div_tens': {
      if (rng() < 0.78 - t * 0.35) {
        const divisor = randIntBand(2, 9, t, rng);
        const quotient = randIntBand(2, 9, t, rng) * 10;
        const dividend = divisor * quotient;
        return buildQuestion(`${dividend} ÷ ${divisor}`, new Decimal(quotient), tag, ['div', 'tens']);
      }
      const divisor = randIntBand(2, 9, t, rng) * 10;
      const quotient = randIntBand(2, 9, t, rng);
      const dividend = divisor * quotient;
      return buildQuestion(`${dividend} ÷ ${divisor}`, new Decimal(quotient), tag, ['div', 'tens']);
    }

    // ────────── L4: 多位数乘除与三位加减 ──────────
    case 'mul_2x1': {
      const a = randIntBand(12, 98, t, rng);
      const b = pickBand([2, 3, 4, 5, 6, 7, 8, 9], t, rng);
      return buildQuestion(`${a} × ${b}`, new Decimal(a).mul(b), tag, ['mul', 'multi_digit']);
    }

    case 'add_sub_3digit': {
      if (rng() < 0.5) {
        const a = randIntBand(125, 689, t, rng);
        const b = randIntBand(114, 398, t, rng);
        return buildQuestion(`${a} + ${b}`, new Decimal(a).plus(b), tag, ['add', '3digit']);
      }
      const a = randIntBand(320, 985, t, rng);
      const maxB = Math.max(118, a - 45);
      const b = randIntBand(118, maxB, t, rng);
      return buildQuestion(`${a} - ${b}`, new Decimal(a).minus(b), tag, ['sub', '3digit']);
    }

    case 'mul_2x2': {
      if (t < 0.35) {
        const a = randIntBand(12, 34, t / 0.35, rng, 0.7);
        const b = pickBand([11, 12, 15, 20, 25, 13, 14], t / 0.35, rng, 0.65);
        return buildQuestion(`${a} × ${b}`, new Decimal(a).mul(b), tag, ['mul', 'multi_digit']);
      }
      const a = randIntBand(14, 65, t, rng);
      let b = randIntBand(11, 48, t, rng);
      if (t > 0.7 && b % 10 === 0 && b < 48) b += 3;
      return buildQuestion(`${a} × ${b}`, new Decimal(a).mul(b), tag, ['mul', 'multi_digit']);
    }

    case 'div_multi': {
      const divisor = randIntBand(3, 9, t, rng);
      const quotient = randIntBand(12, 85, t, rng);
      const dividend = divisor * quotient;
      return buildQuestion(`${dividend} ÷ ${divisor}`, new Decimal(quotient), tag, ['div', 'multi_digit']);
    }

    // ────────── L5: 小数基本运算 (decimal.js 100% 精确) ──────────
    case 'dec_add_sub_1dp': {
      const aTenths = randIntBand(12, 95, t, rng);
      const bTenths = randIntBand(11, 88, t, rng);
      const a = new Decimal(aTenths).div(10);
      const b = new Decimal(bTenths).div(10);
      if (rng() < 0.5) {
        return buildQuestion(
          `${a.toFixed(1)} + ${b.toFixed(1)}`,
          a.plus(b),
          tag,
          ['add', 'decimal_1dp']
        );
      }
      const hi = a.greaterThanOrEqualTo(b) ? a : b;
      const lo = a.greaterThanOrEqualTo(b) ? b : a;
      const adjustedHi = hi.equals(lo) ? hi.plus(new Decimal('0.7')) : hi;
      return buildQuestion(
        `${adjustedHi.toFixed(1)} - ${lo.toFixed(1)}`,
        adjustedHi.minus(lo),
        tag,
        ['sub', 'decimal_1dp']
      );
    }

    case 'dec_mul_int': {
      const decTenths = randIntBand(11, 85, t, rng);
      const a = new Decimal(decTenths).div(10);
      const safeA = decTenths % 10 === 0 ? a.plus(new Decimal('0.3')) : a;
      const b = pickBand([2, 3, 4, 5, 6, 7, 8, 9], t, rng);
      return buildQuestion(
        `${safeA.toFixed(1)} × ${b}`,
        safeA.mul(b),
        tag,
        ['mul', 'decimal_int']
      );
    }

    case 'dec_mul_dec_1dp': {
      let aTenths = randIntBand(2, 48, t, rng);
      let bTenths = randIntBand(2, 25, t, rng);
      if (aTenths % 10 === 0) aTenths += 3;
      if (bTenths % 10 === 0) bTenths += 4;
      const a = new Decimal(aTenths).div(10);
      const b = new Decimal(bTenths).div(10);
      return buildQuestion(
        `${a.toFixed(1)} × ${b.toFixed(1)}`,
        a.mul(b),
        tag,
        ['mul', 'decimal_1dp']
      );
    }

    case 'dec_div_exact': {
      let qTenths = randIntBand(3, 85, t, rng);
      if (qTenths % 10 === 0) qTenths += 4;
      const quotient = new Decimal(qTenths).div(10);
      const divisor = new Decimal(pickBand(DEC_DIV_ORDERED_DIVISORS, t, rng));
      const dividend = quotient.mul(divisor);
      return buildQuestion(
        `${formatDecimalExact(dividend)} ÷ ${formatDecimalExact(divisor)}`,
        quotient,
        tag,
        ['div', 'decimal_exact']
      );
    }

    // ────────── L6: 整数与小数综合混算 ──────────
    case 'mixed_int_dec_add_sub': {
      const intVal = new Decimal(randIntBand(6, 45, t, rng));
      let decVal: Decimal;
      if (t < 0.35 && rng() < 0.7) {
        const easyFrac = pickOne(['0.25', '0.5', '0.75', '0.2', '0.4', '0.6', '0.8'], rng);
        decVal = new Decimal(randIntBand(0, 4, t / 0.35, rng, 0.75)).plus(easyFrac);
      } else {
        const decHundredths = randIntBand(15, 985, t, rng);
        decVal = new Decimal(decHundredths).div(100);
      }
      const safeDec = decVal.isInteger() ? decVal.plus(new Decimal('0.25')) : decVal;
      if (rng() < 0.5) {
        return buildQuestion(
          `${intVal.toFixed(0)} + ${formatDecimalExact(safeDec)}`,
          intVal.plus(safeDec),
          tag,
          ['add', 'mixed']
        );
      }
      const safeInt = intVal.lessThanOrEqualTo(safeDec)
        ? safeDec.ceil().plus(randInt(3, 15, rng))
        : intVal;
      return buildQuestion(
        `${safeInt.toFixed(0)} - ${formatDecimalExact(safeDec)}`,
        safeInt.minus(safeDec),
        tag,
        ['sub', 'mixed']
      );
    }

    case 'mixed_int_dec_mul_div': {
      const pattern = t < 0.3 ? (rng() < 0.65 ? 0 : 1) : randInt(0, 2, rng);
      if (pattern === 0) {
        const factors = ['0.5', '0.2', '0.25', '2.5', '0.4', '1.5', '0.8', '1.2'];
        const d = new Decimal(pickBand(factors, t, rng));
        const intVal = new Decimal(randIntBand(4, 36, t, rng));
        return buildQuestion(
          `${intVal.toFixed(0)} × ${formatDecimalExact(d)}`,
          intVal.mul(d),
          tag,
          ['mul', 'mixed']
        );
      }
      if (pattern === 1) {
        const divisors = ['0.5', '0.2', '0.25', '0.4', '2.5', '0.8', '1.5'];
        const d = new Decimal(pickBand(divisors, t, rng));
        if (d.equals('1.5')) {
          const mult3 = new Decimal(randIntBand(2, 16, t, rng) * 3);
          return buildQuestion(
            `${mult3.toFixed(0)} ÷ 1.5`,
            mult3.div(d),
            tag,
            ['div', 'mixed']
          );
        }
        const dividend = new Decimal(randIntBand(3, 35, t, rng));
        return buildQuestion(
          `${dividend.toFixed(0)} ÷ ${formatDecimalExact(d)}`,
          dividend.div(d),
          tag,
          ['div', 'mixed']
        );
      }
      const d = new Decimal(
        pickBand(['0.5', '2.5', '1.5', '0.4', '0.8', '1.2'], t, rng)
      );
      const intVal = new Decimal(randIntBand(12, 35, t, rng));
      return buildQuestion(
        `${formatDecimalExact(d)} × ${intVal.toFixed(0)}`,
        d.mul(intVal),
        tag,
        ['mul', 'mixed']
      );
    }

    case 'mixed_two_step': {
      let pattern: number;
      if (t < 0.35) {
        pattern = rng() < 0.75 ? 0 : 1;
      } else if (t < 0.7) {
        pattern = pickOne([0, 1, 2], rng);
      } else {
        pattern = rng() < 0.6 ? 2 : 1;
      }
      if (pattern === 0) {
        const a = new Decimal(
          pickBand(['0.5', '1.5', '2.5', '1.2', '2.4', '3.5'], t, rng)
        );
        const b = new Decimal(randIntBand(2, 8, t, rng));
        const c = new Decimal(randIntBand(11, 89, t, rng)).div(10);
        return buildQuestion(
          `${formatDecimalExact(a)} × ${b.toFixed(0)} + ${formatDecimalExact(c)}`,
          a.mul(b).plus(c),
          tag,
          ['two_step', 'mixed']
        );
      }
      if (pattern === 1) {
        const a = new Decimal(
          pickBand(['0.5', '1.5', '2.5', '1.2', '3.2'], t, rng)
        );
        const b = new Decimal(randIntBand(2, 6, t, rng));
        const prod = a.mul(b);
        const start = prod.ceil().plus(randIntBand(4, 20, t, rng));
        return buildQuestion(
          `${start.toFixed(0)} - ${formatDecimalExact(a)} × ${b.toFixed(0)}`,
          start.minus(prod),
          tag,
          ['two_step', 'mixed']
        );
      }
      const a = new Decimal(randIntBand(12, 68, t, rng)).div(10);
      const b = new Decimal(randIntBand(12, 58, t, rng)).div(10);
      const c = new Decimal(randIntBand(2, 6, t, rng));
      return buildQuestion(
        `(${formatDecimalExact(a)} + ${formatDecimalExact(b)}) × ${c.toFixed(0)}`,
        a.plus(b).mul(c),
        tag,
        ['two_step', 'mixed', 'parentheses']
      );
    }
  }
}

/**
 * Generate a single exact arithmetic question for any of the 23 L1-L6 tags.
 * All decimal computations use decimal.js for 100% exactness.
 * When `intensity` (0..1) is omitted, preserves the exact default random distribution.
 */
export function generateQuestionByTag(
  tag: TagId,
  rng: Rng = Math.random,
  intensity?: number
): Question {
  if (typeof intensity === 'number' && Number.isFinite(intensity)) {
    return generateQuestionByTagWithIntensity(tag, rng, intensity);
  }
  switch (tag) {
    // ────────── L1: 20以内整数加减 ──────────
    case 'add_20_no_carry': {
      // Either single-digit + single-digit <= 9, or 10..18 + 1..8 without carry
      if (rng() < 0.45) {
        const a = randInt(2, 7, rng);
        const b = randInt(1, 9 - a, rng);
        return buildQuestion(`${a} + ${b}`, new Decimal(a).plus(b), tag, ['add', 'no_carry']);
      } else {
        const onesA = randInt(0, 7, rng);
        const a = 10 + onesA;
        const b = randInt(1, 9 - onesA, rng);
        return buildQuestion(`${a} + ${b}`, new Decimal(a).plus(b), tag, ['add', 'no_carry']);
      }
    }

    case 'add_20_carry': {
      // Single-digit + single-digit with sum in 11..18 (classic 凑十法)
      const a = randInt(3, 9, rng);
      const minB = Math.max(2, 11 - a);
      const b = randInt(minB, 9, rng);
      return buildQuestion(`${a} + ${b}`, new Decimal(a).plus(b), tag, ['add', 'carry']);
    }

    case 'sub_20_no_borrow': {
      // Either 4..9 - 1..a-1, or 11..19 - 1..onesA
      if (rng() < 0.4) {
        const a = randInt(4, 9, rng);
        const b = randInt(1, a - 1, rng);
        return buildQuestion(`${a} - ${b}`, new Decimal(a).minus(b), tag, ['sub', 'no_borrow']);
      } else {
        const onesA = randInt(2, 9, rng);
        const a = 10 + onesA;
        const b = randInt(1, onesA, rng);
        return buildQuestion(`${a} - ${b}`, new Decimal(a).minus(b), tag, ['sub', 'no_borrow']);
      }
    }

    case 'sub_20_borrow': {
      // 11..18 - b where ones(a) < b <= 9 (classic 破十法)
      const onesA = randInt(1, 8, rng);
      const a = 10 + onesA;
      const b = randInt(onesA + 1, 9, rng);
      return buildQuestion(`${a} - ${b}`, new Decimal(a).minus(b), tag, ['sub', 'borrow']);
    }

    // ────────── L2: 100以内整数加减 ──────────
    case 'add_100_no_carry': {
      const tensA = randInt(1, 7, rng);
      const onesA = randInt(1, 8, rng);
      const tensB = randInt(1, 9 - tensA, rng);
      const onesB = randInt(1, 9 - onesA, rng);
      const a = tensA * 10 + onesA;
      const b = tensB * 10 + onesB;
      return buildQuestion(`${a} + ${b}`, new Decimal(a).plus(b), tag, ['add', '2digit', 'no_carry']);
    }

    case 'add_100_carry': {
      // Two-digit + two-digit with ones carry and total <= 99
      const tensA = randInt(1, 7, rng);
      const onesA = randInt(2, 9, rng);
      const maxTensB = Math.max(1, 8 - tensA);
      const tensB = randInt(1, maxTensB, rng);
      const onesB = randInt(10 - onesA, 9, rng);
      const a = tensA * 10 + onesA;
      const b = tensB * 10 + onesB;
      return buildQuestion(`${a} + ${b}`, new Decimal(a).plus(b), tag, ['add', '2digit', 'carry']);
    }

    case 'sub_100_no_borrow': {
      const tensA = randInt(3, 9, rng);
      const onesA = randInt(2, 9, rng);
      const tensB = randInt(1, tensA - 1, rng);
      const onesB = randInt(1, onesA, rng);
      const a = tensA * 10 + onesA;
      const b = tensB * 10 + onesB;
      return buildQuestion(`${a} - ${b}`, new Decimal(a).minus(b), tag, ['sub', '2digit', 'no_borrow']);
    }

    case 'sub_100_borrow': {
      // Two-digit - two-digit with borrow (onesA < onesB, tensA > tensB)
      const tensA = randInt(3, 9, rng);
      const onesA = randInt(0, 8, rng);
      const tensB = randInt(1, tensA - 1, rng);
      const onesB = randInt(onesA + 1, 9, rng);
      const a = tensA * 10 + onesA;
      const b = tensB * 10 + onesB;
      return buildQuestion(`${a} - ${b}`, new Decimal(a).minus(b), tag, ['sub', '2digit', 'borrow']);
    }

    // ────────── L3: 表内乘除与整十乘除 ──────────
    case 'mul_table': {
      const a = randInt(2, 9, rng);
      const b = randInt(2, 9, rng);
      return buildQuestion(`${a} × ${b}`, new Decimal(a).mul(b), tag, ['mul']);
    }

    case 'div_table': {
      // Reverse exact multiplication
      const divisor = randInt(2, 9, rng);
      const quotient = randInt(2, 9, rng);
      const dividend = divisor * quotient;
      return buildQuestion(`${dividend} ÷ ${divisor}`, new Decimal(quotient), tag, ['div']);
    }

    case 'mul_tens': {
      if (rng() < 0.65) {
        const a = randInt(2, 9, rng) * 10;
        const b = randInt(2, 9, rng);
        return buildQuestion(`${a} × ${b}`, new Decimal(a).mul(b), tag, ['mul', 'tens']);
      } else {
        const a = randInt(2, 9, rng) * 10;
        const b = randInt(2, 9, rng) * 10;
        return buildQuestion(`${a} × ${b}`, new Decimal(a).mul(b), tag, ['mul', 'tens']);
      }
    }

    case 'div_tens': {
      if (rng() < 0.6) {
        // e.g. 240 ÷ 6 = 40
        const divisor = randInt(2, 9, rng);
        const quotient = randInt(2, 9, rng) * 10;
        const dividend = divisor * quotient;
        return buildQuestion(`${dividend} ÷ ${divisor}`, new Decimal(quotient), tag, ['div', 'tens']);
      } else {
        // e.g. 350 ÷ 70 = 5
        const divisor = randInt(2, 9, rng) * 10;
        const quotient = randInt(2, 9, rng);
        const dividend = divisor * quotient;
        return buildQuestion(`${dividend} ÷ ${divisor}`, new Decimal(quotient), tag, ['div', 'tens']);
      }
    }

    // ────────── L4: 多位数乘除与三位加减 ──────────
    case 'mul_2x1': {
      const a = randInt(12, 98, rng);
      const b = randInt(2, 9, rng);
      return buildQuestion(`${a} × ${b}`, new Decimal(a).mul(b), tag, ['mul', 'multi_digit']);
    }

    case 'add_sub_3digit': {
      if (rng() < 0.5) {
        const a = randInt(125, 689, rng);
        const b = randInt(114, 398, rng);
        return buildQuestion(`${a} + ${b}`, new Decimal(a).plus(b), tag, ['add', '3digit']);
      } else {
        const a = randInt(320, 985, rng);
        const b = randInt(118, a - 45, rng);
        return buildQuestion(`${a} - ${b}`, new Decimal(a).minus(b), tag, ['sub', '3digit']);
      }
    }

    case 'mul_2x2': {
      const a = randInt(12, 65, rng);
      const b = randInt(11, 48, rng);
      return buildQuestion(`${a} × ${b}`, new Decimal(a).mul(b), tag, ['mul', 'multi_digit']);
    }

    case 'div_multi': {
      // Reverse exact division: 3-digit (or large 2-digit) ÷ 1-digit
      const divisor = randInt(3, 9, rng);
      const quotient = randInt(12, 85, rng);
      const dividend = divisor * quotient;
      return buildQuestion(`${dividend} ÷ ${divisor}`, new Decimal(quotient), tag, ['div', 'multi_digit']);
    }

    // ────────── L5: 小数基本运算 (decimal.js 100% 精确) ──────────
    case 'dec_add_sub_1dp': {
      const aTenths = randInt(12, 95, rng);
      const bTenths = randInt(11, 88, rng);
      const a = new Decimal(aTenths).div(10);
      const b = new Decimal(bTenths).div(10);
      if (rng() < 0.5) {
        return buildQuestion(
          `${a.toFixed(1)} + ${b.toFixed(1)}`,
          a.plus(b),
          tag,
          ['add', 'decimal_1dp']
        );
      } else {
        const hi = a.greaterThanOrEqualTo(b) ? a : b;
        const lo = a.greaterThanOrEqualTo(b) ? b : a;
        // Avoid trivial 0 answer
        const adjustedHi = hi.equals(lo) ? hi.plus(new Decimal('0.7')) : hi;
        return buildQuestion(
          `${adjustedHi.toFixed(1)} - ${lo.toFixed(1)}`,
          adjustedHi.minus(lo),
          tag,
          ['sub', 'decimal_1dp']
        );
      }
    }

    case 'dec_mul_int': {
      const decTenths = randInt(11, 85, rng);
      const a = new Decimal(decTenths).div(10);
      // Ensure not an integer (avoid multiples of 10)
      const safeA = decTenths % 10 === 0 ? a.plus(new Decimal('0.3')) : a;
      const b = randInt(2, 9, rng);
      return buildQuestion(
        `${safeA.toFixed(1)} × ${b}`,
        safeA.mul(b),
        tag,
        ['mul', 'decimal_int']
      );
    }

    case 'dec_mul_dec_1dp': {
      let aTenths = randInt(2, 48, rng);
      let bTenths = randInt(2, 25, rng);
      if (aTenths % 10 === 0) aTenths += 3;
      if (bTenths % 10 === 0) bTenths += 4;
      const a = new Decimal(aTenths).div(10);
      const b = new Decimal(bTenths).div(10);
      return buildQuestion(
        `${a.toFixed(1)} × ${b.toFixed(1)}`,
        a.mul(b),
        tag,
        ['mul', 'decimal_1dp']
      );
    }

    case 'dec_div_exact': {
      // 逆向法：先随机生成有限小数商和除数，相乘得被除数，100% 保证除得尽
      let qTenths = randInt(3, 85, rng);
      if (qTenths % 10 === 0) qTenths += 4;
      const quotient = new Decimal(qTenths).div(10);

      let divisor: Decimal;
      if (rng() < 0.65) {
        // 1dp decimal divisor (e.g. 0.2, 0.4, 0.5, 0.6, 0.8, 0.9, 1.2, 1.5, 2.5)
        const niceDivisors = ['0.2', '0.3', '0.4', '0.5', '0.6', '0.7', '0.8', '0.9', '1.2', '1.5', '2.5'];
        divisor = new Decimal(pickOne(niceDivisors, rng));
      } else {
        // Integer divisor 2..9
        divisor = new Decimal(randInt(2, 9, rng));
      }

      const dividend = quotient.mul(divisor);
      const dividendStr = formatDecimalExact(dividend);
      const divisorStr = formatDecimalExact(divisor);
      return buildQuestion(
        `${dividendStr} ÷ ${divisorStr}`,
        quotient,
        tag,
        ['div', 'decimal_exact']
      );
    }

    // ────────── L6: 整数与小数综合混算 ──────────
    case 'mixed_int_dec_add_sub': {
      const intVal = new Decimal(randInt(6, 45, rng));
      const decHundredths = randInt(15, 985, rng);
      const decVal = new Decimal(decHundredths).div(100);
      // Ensure non-integer
      const safeDec = decVal.isInteger() ? decVal.plus(new Decimal('0.25')) : decVal;
      if (rng() < 0.5) {
        return buildQuestion(
          `${intVal.toFixed(0)} + ${formatDecimalExact(safeDec)}`,
          intVal.plus(safeDec),
          tag,
          ['add', 'mixed']
        );
      } else {
        const safeInt = intVal.lessThanOrEqualTo(safeDec)
          ? safeDec.ceil().plus(randInt(3, 15, rng))
          : intVal;
        return buildQuestion(
          `${safeInt.toFixed(0)} - ${formatDecimalExact(safeDec)}`,
          safeInt.minus(safeDec),
          tag,
          ['sub', 'mixed']
        );
      }
    }

    case 'mixed_int_dec_mul_div': {
      const pattern = randInt(0, 2, rng);
      if (pattern === 0) {
        // Integer × friendly decimal (e.g. 25 × 0.4, 16 × 1.5, 12 × 0.25)
        const factors = ['0.2', '0.25', '0.4', '0.5', '0.8', '1.2', '1.5', '2.5'];
        const d = new Decimal(pickOne(factors, rng));
        const intVal = new Decimal(randInt(4, 36, rng));
        return buildQuestion(
          `${intVal.toFixed(0)} × ${formatDecimalExact(d)}`,
          intVal.mul(d),
          tag,
          ['mul', 'mixed']
        );
      } else if (pattern === 1) {
        // Reverse exact: Integer ÷ decimal = finite quotient (e.g. 18 ÷ 0.5 = 36)
        const divisors = ['0.2', '0.25', '0.4', '0.5', '0.8', '1.5', '2.5'];
        const d = new Decimal(pickOne(divisors, rng));
        // Pick quotient such that dividend = quotient * d is an integer
        const baseInt = randInt(3, 35, rng);
        const dividend = new Decimal(baseInt);
        const quotient = dividend.div(d);
        // Verify quotient has <= 2 decimal places (always true for 0.2, 0.25, 0.4, 0.5, 0.8, 2.5; for 1.5 adjust multiple of 3)
        if (d.equals('1.5')) {
          const mult3 = new Decimal(randInt(2, 16, rng) * 3);
          return buildQuestion(
            `${mult3.toFixed(0)} ÷ 1.5`,
            mult3.div(d),
            tag,
            ['div', 'mixed']
          );
        }
        return buildQuestion(
          `${dividend.toFixed(0)} ÷ ${formatDecimalExact(d)}`,
          quotient,
          tag,
          ['div', 'mixed']
        );
      } else {
        // Decimal × 2-digit integer (e.g. 1.5 × 14 = 21)
        const d = new Decimal(pickOne(['0.5', '1.2', '1.5', '2.5', '0.4', '0.8'], rng));
        const intVal = new Decimal(randInt(12, 35, rng));
        return buildQuestion(
          `${formatDecimalExact(d)} × ${intVal.toFixed(0)}`,
          d.mul(intVal),
          tag,
          ['mul', 'mixed']
        );
      }
    }

    case 'mixed_two_step': {
      const pattern = randInt(0, 2, rng);
      if (pattern === 0) {
        // a × b + c (decimal × int + decimal)
        const a = new Decimal(pickOne(['0.5', '1.2', '1.5', '2.4', '2.5', '3.5'], rng));
        const b = new Decimal(randInt(2, 8, rng));
        const c = new Decimal(randInt(11, 89, rng)).div(10);
        const ans = a.mul(b).plus(c);
        return buildQuestion(
          `${formatDecimalExact(a)} × ${b.toFixed(0)} + ${formatDecimalExact(c)}`,
          ans,
          tag,
          ['two_step', 'mixed']
        );
      } else if (pattern === 1) {
        // int - a × b (ensure positive result)
        const a = new Decimal(pickOne(['0.5', '1.2', '1.5', '2.5', '3.2'], rng));
        const b = new Decimal(randInt(2, 6, rng));
        const prod = a.mul(b);
        const start = prod.ceil().plus(randInt(4, 20, rng));
        return buildQuestion(
          `${start.toFixed(0)} - ${formatDecimalExact(a)} × ${b.toFixed(0)}`,
          start.minus(prod),
          tag,
          ['two_step', 'mixed']
        );
      } else {
        // (a + b) × c where a, b are 1dp decimals
        const a = new Decimal(randInt(12, 68, rng)).div(10);
        const b = new Decimal(randInt(12, 58, rng)).div(10);
        const c = new Decimal(randInt(2, 6, rng));
        const ans = a.plus(b).mul(c);
        return buildQuestion(
          `(${formatDecimalExact(a)} + ${formatDecimalExact(b)}) × ${c.toFixed(0)}`,
          ans,
          tag,
          ['two_step', 'mixed', 'parentheses']
        );
      }
    }
  }
}

/**
 * Normalize tag weights so that all weights are positive and sum cleanly to 1.
 */
export function normalizeWeights(weights: TagWeight[]): TagWeight[] {
  const valid = weights.filter(
    (w) => w.tag in TAG_CATALOG && Number.isFinite(w.weight) && w.weight > 0
  );
  if (valid.length === 0) {
    return [
      { tag: 'add_20_carry', weight: 0.25 },
      { tag: 'sub_20_borrow', weight: 0.25 },
      { tag: 'add_100_carry', weight: 0.25 },
      { tag: 'sub_100_borrow', weight: 0.25 },
    ];
  }

  // Merge duplicates
  const merged = new Map<TagId, Decimal>();
  for (const item of valid) {
    const prev = merged.get(item.tag) ?? new Decimal(0);
    merged.set(item.tag, prev.plus(new Decimal(item.weight)));
  }

  let total = new Decimal(0);
  for (const v of merged.values()) total = total.plus(v);

  const entries = Array.from(merged.entries());
  const normalized: TagWeight[] = [];
  let runningSum = new Decimal(0);

  for (let i = 0; i < entries.length; i += 1) {
    const [tag, raw] = entries[i];
    if (i === entries.length - 1) {
      const rem = new Decimal(1).minus(runningSum);
      normalized.push({ tag, weight: Math.max(0.001, Number(rem.toFixed(4))) });
    } else {
      const part = Number(raw.div(total).toFixed(4));
      runningSum = runningSum.plus(part);
      normalized.push({ tag, weight: part });
    }
  }

  return normalized;
}

export function canonicalExpressionKey(expr: string): string {
  const trimmed = expr.trim();
  const match = trimmed.match(/^([\d.]+)\s*([+×])\s*([\d.]+)$/);
  if (!match) return trimmed;
  const [, left, op, right] = match;
  const nLeft = Number(left);
  const nRight = Number(right);
  if (!Number.isFinite(nLeft) || !Number.isFinite(nRight)) return trimmed;
  return nLeft <= nRight
    ? `${left} ${op} ${right}`
    : `${right} ${op} ${left}`;
}

function allocateStratifiedCounts(
  weights: TagWeight[],
  count: number,
  rng: Rng
): { tag: TagId; remaining: number }[] {
  if (count <= 0 || weights.length === 0) return [];
  const items = weights.map((w) => {
    const exact = w.weight * count;
    const floor = Math.floor(exact);
    return {
      tag: w.tag,
      remaining: floor,
      frac: exact - floor,
      tie: rng(),
    };
  });

  let assigned = items.reduce((sum, item) => sum + item.remaining, 0);
  const byRemainder = [...items].sort((a, b) => {
    if (Math.abs(b.frac - a.frac) > 1e-6) return b.frac - a.frac;
    return a.tie - b.tie;
  });

  let idx = 0;
  while (assigned < count && byRemainder.length > 0) {
    byRemainder[idx % byRemainder.length].remaining += 1;
    assigned += 1;
    idx += 1;
  }

  return items
    .filter((i) => i.remaining > 0)
    .map(({ tag, remaining }) => ({ tag, remaining }));
}

function buildAntiClumpTagSequence(
  weights: TagWeight[],
  count: number,
  rng: Rng
): TagId[] {
  const buckets = allocateStratifiedCounts(weights, count, rng);
  const sequence: TagId[] = [];
  let prevTag: TagId | null = null;

  for (let i = 0; i < count; i += 1) {
    const available = buckets.filter((b) => b.remaining > 0);
    if (available.length === 0) break;
    const nonRepeating = available.filter((b) => b.tag !== prevTag);
    const pool = nonRepeating.length > 0 ? nonRepeating : available;
    const slotsLeft = count - i;
    const mustPick = pool.find((b) => b.remaining > Math.floor(slotsLeft / 2));
    let chosen: { tag: TagId; remaining: number };
    if (mustPick) {
      chosen = mustPick;
    } else {
      const totalRemaining = pool.reduce((sum, b) => sum + b.remaining, 0);
      let r = rng() * totalRemaining;
      chosen = pool[pool.length - 1];
      for (const candidate of pool) {
        r -= candidate.remaining;
        if (r <= 0) {
          chosen = candidate;
          break;
        }
      }
    }
    chosen.remaining -= 1;
    prevTag = chosen.tag;
    sequence.push(chosen.tag);
  }

  return sequence;
}

/**
 * Generate a question list strictly following AI-issued TagWeights using
 * Hamilton stratified allocation, anti-clumping interleaving, and sliding-window
 * commutative deduplication.
 */
export function generateWeightedSession(
  weights: TagWeight[],
  count: number,
  rng: Rng = Math.random
): Question[] {
  if (count <= 0) return [];
  const normalized = normalizeWeights(weights);
  const tagSequence = buildAntiClumpTagSequence(normalized, count, rng);
  const questions: Question[] = [];
  const recentCanonicalKeys: string[] = [];
  let prevExpr = '';

  for (const tag of tagSequence) {
    let q = generateQuestionByTag(tag, rng);
    let canon = canonicalExpressionKey(q.expression);
    let guard = 0;
    while (
      (q.expression === prevExpr || recentCanonicalKeys.includes(canon)) &&
      guard < 12
    ) {
      q = generateQuestionByTag(tag, rng);
      canon = canonicalExpressionKey(q.expression);
      guard += 1;
    }
    prevExpr = q.expression;
    recentCanonicalKeys.push(canon);
    if (recentCanonicalKeys.length > 6) {
      recentCanonicalKeys.shift();
    }
    questions.push(q);
  }
  return questions;
}

/**
 * Generate a focused session for a specific Level (L1-L6).
 * When weaknessWeights are provided, gently tilts distribution toward weaker tags
 * while guaranteeing all level tags continue appearing.
 */
export function generateLevelSession(
  level: LevelId,
  count: number,
  rng: Rng = Math.random,
  weaknessWeights?: Partial<Record<TagId, number>>
): Question[] {
  const info = getLevelInfo(level);
  if (!weaknessWeights) {
    const equalWeight = 1 / info.tags.length;
    const weights: TagWeight[] = info.tags.map((tag) => ({
      tag,
      weight: equalWeight,
    }));
    return generateWeightedSession(weights, count, rng);
  }

  const maxWeak = info.tags.reduce(
    (max, t) => Math.max(max, weaknessWeights[t] ?? 0),
    0
  );
  const weights: TagWeight[] = info.tags.map((tag) => {
    const raw = weaknessWeights[tag] ?? 0;
    const norm = maxWeak > 0 ? raw / maxWeak : 0;
    return { tag, weight: 0.6 + norm * 1.4 };
  });
  return generateWeightedSession(weights, count, rng);
}

/**
 * Generate the 20-question stepped Placement Test spanning L1 -> L6.
 * Distribution: 4xL1, 4xL2, 4xL3, 3xL4, 3xL5, 2xL6 = 20 questions.
 */
export function generatePlacementTest(rng: Rng = Math.random): Question[] {
  const blueprint: TagId[] = [
    // L1 (4)
    'add_20_no_carry',
    'add_20_carry',
    'sub_20_no_borrow',
    'sub_20_borrow',
    // L2 (4)
    'add_100_no_carry',
    'add_100_carry',
    'sub_100_no_borrow',
    'sub_100_borrow',
    // L3 (4)
    'mul_table',
    'div_table',
    'mul_tens',
    'div_tens',
    // L4 (3)
    'mul_2x1',
    'add_sub_3digit',
    'mul_2x2',
    // L5 (3)
    'dec_add_sub_1dp',
    'dec_mul_int',
    'dec_div_exact',
    // L6 (2)
    'mixed_int_dec_add_sub',
    'mixed_two_step',
  ];

  return blueprint.map((tag) => generateQuestionByTag(tag, rng));
}

/**
 * Exact numeric comparison powered by decimal.js.
 * For auto-judge mode, rejects incomplete decimal tails like "6." or empty strings.
 */
export function isAnswerExactMatch(
  userInput: string,
  correctAnswer: string,
  mode: 'auto' | 'manual' = 'manual'
): boolean {
  const trimmed = userInput.trim();
  if (!trimmed || trimmed === '.' || trimmed === '-') return false;
  if (mode === 'auto' && trimmed.endsWith('.')) return false;
  // Validate clean numeric syntax
  if (!/^-?\d*(\.\d+)?$/.test(trimmed)) return false;

  try {
    const u = new Decimal(trimmed);
    const c = new Decimal(correctAnswer);
    return u.equals(c);
  } catch {
    return false;
  }
}
