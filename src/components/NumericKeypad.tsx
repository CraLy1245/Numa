import { ArrowRight, Check, Delete } from 'lucide-react';

interface NumericKeypadProps {
  onDigit: (digit: string) => void;
  onDecimal: () => void;
  onBackspace: () => void;
  onClear: () => void;
  onConfirm: () => void;
  autoJudge: boolean;
  disabled?: boolean;
  hasValue: boolean;
}

export function NumericKeypad({
  onDigit,
  onDecimal,
  onBackspace,
  onClear,
  onConfirm,
  autoJudge,
  disabled = false,
  hasValue,
}: NumericKeypadProps) {
  const numBtnClass =
    'h-14 rounded-2xl border border-[#EAEAEA] dark:border-[#27272A] bg-white dark:bg-[#111113] text-[#09090B] dark:text-[#FAFAFA] text-2xl font-medium font-num tabular-nums flex items-center justify-center select-none touch-manipulation transition-[transform,background-color,border-color] duration-100 ease-out active:scale-[0.97] active:bg-[#F4F4F5] dark:active:bg-[#1C1C20] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-40';

  const utilBtnClass =
    'h-14 rounded-2xl border border-[#EAEAEA] dark:border-[#27272A] bg-[#F4F4F5] dark:bg-[#18181B] text-[#3F3F46] dark:text-[#D4D4D8] text-base font-medium flex items-center justify-center select-none touch-manipulation transition-[transform,background-color,border-color] duration-100 ease-out active:scale-[0.97] active:bg-[#EAEAEA] dark:active:bg-[#27272A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-40';

  return (
    <div
      className="w-full px-3 pt-2 pb-safe bg-[#FAFAFA] dark:bg-[#000000] border-t border-[#EAEAEA] dark:border-[#27272A]"
      role="group"
      aria-label="自定义数字键盘"
    >
      <div className="grid grid-cols-4 gap-2 max-w-md mx-auto">
        {/* Row 1 */}
        <button
          type="button"
          disabled={disabled}
          onClick={() => onDigit('7')}
          className={numBtnClass}
          aria-label="数字 7"
        >
          7
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() => onDigit('8')}
          className={numBtnClass}
          aria-label="数字 8"
        >
          8
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() => onDigit('9')}
          className={numBtnClass}
          aria-label="数字 9"
        >
          9
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={onBackspace}
          className={utilBtnClass}
          aria-label="退格"
        >
          <Delete className="w-5 h-5" />
        </button>

        {/* Row 2 */}
        <button
          type="button"
          disabled={disabled}
          onClick={() => onDigit('4')}
          className={numBtnClass}
          aria-label="数字 4"
        >
          4
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() => onDigit('5')}
          className={numBtnClass}
          aria-label="数字 5"
        >
          5
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() => onDigit('6')}
          className={numBtnClass}
          aria-label="数字 6"
        >
          6
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={onClear}
          className={utilBtnClass}
          aria-label="清空"
        >
          清空
        </button>

        {/* Row 3 */}
        <button
          type="button"
          disabled={disabled}
          onClick={() => onDigit('1')}
          className={numBtnClass}
          aria-label="数字 1"
        >
          1
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() => onDigit('2')}
          className={numBtnClass}
          aria-label="数字 2"
        >
          2
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() => onDigit('3')}
          className={numBtnClass}
          aria-label="数字 3"
        >
          3
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={onConfirm}
          className={`row-span-2 rounded-2xl font-semibold text-base flex flex-col items-center justify-center gap-1 select-none touch-manipulation transition-[transform,background-color,border-color,color] duration-100 ease-out active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-40 ${
            autoJudge && !hasValue
              ? 'border border-[#EAEAEA] dark:border-[#27272A] bg-[#F4F4F5] dark:bg-[#18181B] text-[#52525B] dark:text-[#A1A1AA]'
              : 'bg-[#18181B] dark:bg-[#FAFAFA] text-white dark:text-[#09090B]'
          }`}
          aria-label={autoJudge && !hasValue ? '跳过本题' : '确认提交'}
        >
          {autoJudge && !hasValue ? (
            <>
              <ArrowRight className="w-5 h-5" />
              <span className="text-xs font-medium whitespace-nowrap">跳过</span>
            </>
          ) : (
            <>
              <Check className="w-5 h-5" />
              <span className="text-xs font-medium whitespace-nowrap">
                {autoJudge ? '提交' : '确认'}
              </span>
            </>
          )}
        </button>

        {/* Row 4 */}
        <button
          type="button"
          disabled={disabled}
          onClick={() => onDigit('0')}
          className={`${numBtnClass} col-span-2`}
          aria-label="数字 0"
        >
          0
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={onDecimal}
          className={numBtnClass}
          aria-label="小数点"
        >
          .
        </button>
      </div>
    </div>
  );
}
