import type { LevelId, TagId } from '../types/numa';

export interface LevelInfo {
  id: LevelId;
  title: string;
  subtitle: string;
  tags: TagId[];
}

export interface TagInfo {
  id: TagId;
  level: LevelId;
  label: string;
  shortLabel: string;
  example: string;
  category: 'integer' | 'decimal' | 'mixed';
}

export const LEVEL_CATALOG: LevelInfo[] = [
  {
    id: 'L1',
    title: '20以内整数加减',
    subtitle: '不进退位、凑十进位与破十退位',
    tags: ['add_20_no_carry', 'add_20_carry', 'sub_20_no_borrow', 'sub_20_borrow'],
  },
  {
    id: 'L2',
    title: '100以内整数加减',
    subtitle: '两位数口算、进位加法与借位减法',
    tags: ['add_100_no_carry', 'add_100_carry', 'sub_100_no_borrow', 'sub_100_borrow'],
  },
  {
    id: 'L3',
    title: '表内乘除与整十乘除',
    subtitle: '九九表条件反射与整十倍速算',
    tags: ['mul_table', 'div_table', 'mul_tens', 'div_tens'],
  },
  {
    id: 'L4',
    title: '多位数乘除与三位加减',
    subtitle: '拆分配合、三位数进退与两位数乘法',
    tags: ['mul_2x1', 'add_sub_3digit', 'mul_2x2', 'div_multi'],
  },
  {
    id: 'L5',
    title: '小数基本运算',
    subtitle: '一位小数加减乘与精准整除小数除法',
    tags: ['dec_add_sub_1dp', 'dec_mul_int', 'dec_mul_dec_1dp', 'dec_div_exact'],
  },
  {
    id: 'L6',
    title: '整数与小数综合混算',
    subtitle: '跨数域混算与两步优先级心算',
    tags: ['mixed_int_dec_add_sub', 'mixed_int_dec_mul_div', 'mixed_two_step'],
  },
];

export const TAG_CATALOG: Record<TagId, TagInfo> = {
  add_20_no_carry: {
    id: 'add_20_no_carry',
    level: 'L1',
    label: '20以内不进位加',
    shortLabel: '20内不进位加',
    example: '12 + 5',
    category: 'integer',
  },
  add_20_carry: {
    id: 'add_20_carry',
    level: 'L1',
    label: '20以内进位加',
    shortLabel: '20内进位加',
    example: '8 + 7',
    category: 'integer',
  },
  sub_20_no_borrow: {
    id: 'sub_20_no_borrow',
    level: 'L1',
    label: '20以内不退位减',
    shortLabel: '20内不退位减',
    example: '17 - 4',
    category: 'integer',
  },
  sub_20_borrow: {
    id: 'sub_20_borrow',
    level: 'L1',
    label: '20以内退位减',
    shortLabel: '20内退位减',
    example: '15 - 8',
    category: 'integer',
  },
  add_100_no_carry: {
    id: 'add_100_no_carry',
    level: 'L2',
    label: '100以内不进位加',
    shortLabel: '100内不进位加',
    example: '34 + 25',
    category: 'integer',
  },
  add_100_carry: {
    id: 'add_100_carry',
    level: 'L2',
    label: '100以内进位加',
    shortLabel: '100内进位加',
    example: '47 + 28',
    category: 'integer',
  },
  sub_100_no_borrow: {
    id: 'sub_100_no_borrow',
    level: 'L2',
    label: '100以内不借位减',
    shortLabel: '100内不借位减',
    example: '68 - 23',
    category: 'integer',
  },
  sub_100_borrow: {
    id: 'sub_100_borrow',
    level: 'L2',
    label: '100以内借位减',
    shortLabel: '100内借位减',
    example: '73 - 28',
    category: 'integer',
  },
  mul_table: {
    id: 'mul_table',
    level: 'L3',
    label: '表内乘法',
    shortLabel: '表内乘法',
    example: '7 × 8',
    category: 'integer',
  },
  div_table: {
    id: 'div_table',
    level: 'L3',
    label: '表内除法',
    shortLabel: '表内除法',
    example: '56 ÷ 7',
    category: 'integer',
  },
  mul_tens: {
    id: 'mul_tens',
    level: 'L3',
    label: '整十乘法',
    shortLabel: '整十乘法',
    example: '40 × 6',
    category: 'integer',
  },
  div_tens: {
    id: 'div_tens',
    level: 'L3',
    label: '整十除法',
    shortLabel: '整十除法',
    example: '240 ÷ 6',
    category: 'integer',
  },
  mul_2x1: {
    id: 'mul_2x1',
    level: 'L4',
    label: '两位数乘一位数',
    shortLabel: '两位数×一位',
    example: '36 × 7',
    category: 'integer',
  },
  add_sub_3digit: {
    id: 'add_sub_3digit',
    level: 'L4',
    label: '三位数加减',
    shortLabel: '三位数加减',
    example: '428 + 195',
    category: 'integer',
  },
  mul_2x2: {
    id: 'mul_2x2',
    level: 'L4',
    label: '两位数乘两位数',
    shortLabel: '两位数×两位',
    example: '24 × 15',
    category: 'integer',
  },
  div_multi: {
    id: 'div_multi',
    level: 'L4',
    label: '多位数精准除法',
    shortLabel: '多位数除法',
    example: '168 ÷ 6',
    category: 'integer',
  },
  dec_add_sub_1dp: {
    id: 'dec_add_sub_1dp',
    level: 'L5',
    label: '一位小数加减',
    shortLabel: '小数加减',
    example: '4.7 + 2.8',
    category: 'decimal',
  },
  dec_mul_int: {
    id: 'dec_mul_int',
    level: 'L5',
    label: '小数乘整数',
    shortLabel: '小数×整数',
    example: '2.4 × 6',
    category: 'decimal',
  },
  dec_mul_dec_1dp: {
    id: 'dec_mul_dec_1dp',
    level: 'L5',
    label: '一位小数乘小数',
    shortLabel: '小数×小数',
    example: '1.4 × 0.5',
    category: 'decimal',
  },
  dec_div_exact: {
    id: 'dec_div_exact',
    level: 'L5',
    label: '小数精准除法',
    shortLabel: '小数除法',
    example: '3.6 ÷ 0.9',
    category: 'decimal',
  },
  mixed_int_dec_add_sub: {
    id: 'mixed_int_dec_add_sub',
    level: 'L6',
    label: '整数与小数加减混算',
    shortLabel: '整小加减混算',
    example: '15 - 3.65',
    category: 'mixed',
  },
  mixed_int_dec_mul_div: {
    id: 'mixed_int_dec_mul_div',
    level: 'L6',
    label: '整数与小数乘除混算',
    shortLabel: '整小乘除混算',
    example: '18 ÷ 0.5',
    category: 'mixed',
  },
  mixed_two_step: {
    id: 'mixed_two_step',
    level: 'L6',
    label: '两步综合混合运算',
    shortLabel: '两步综合混算',
    example: '1.5 × 4 + 3.8',
    category: 'mixed',
  },
};

export const ALL_TAG_IDS: TagId[] = Object.keys(TAG_CATALOG) as TagId[];

export function getLevelInfo(level: LevelId): LevelInfo {
  return LEVEL_CATALOG.find((l) => l.id === level) ?? LEVEL_CATALOG[0];
}
