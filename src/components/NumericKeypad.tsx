import { memo, useRef, type PointerEvent, type ReactNode } from 'react';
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

interface KeypadButtonProps {
  onActivate: () => void;
  disabled: boolean;
  className: string;
  ariaLabel: string;
  children: ReactNode;
}

function KeypadButton({
  onActivate,
  disabled,
  className,
  ariaLabel,
  children,
}: KeypadButtonProps) {
  const lastPointerAtRef = useRef(0);

  const handlePointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    // Allow non-primary touch pointers so rapid two-thumb typing never drops digits
    lastPointerAtRef.current = performance.now();
    onActivate();
  };

  const handleClick = () => {
    if (disabled) return;
    if (performance.now() - lastPointerAtRef.current < 500) return;
    onActivate();
  };

  return (
    <button
      type="button"
      disabled={disabled}
      data-numa-feedback="custom"
      onPointerDown={handlePointerDown}
      onClick={handleClick}
      className={className}
      aria-label={ariaLabel}
    >
      {children}
    </button>
  );
}

export const NumericKeypad = memo(function NumericKeypad({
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
    'numa-keycap h-14 rounded-2xl text-[#09090B] dark:text-[#FAFAFA] text-2xl font-medium font-num tabular-nums flex items-center justify-center select-none touch-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-80';

  const utilBtnClass =
    'numa-keycap-util h-14 rounded-2xl text-[#3F3F46] dark:text-[#D4D4D8] text-base font-medium flex items-center justify-center select-none touch-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-80';

  return (
    <div
      className="w-full px-3 pt-2 pb-safe bg-[#F8F9FB]/95 dark:bg-[#000000] border-t border-[#E4E4E7] dark:border-white/[0.08] touch-none"
      role="group"
      aria-label="自定义数字键盘"
    >
      <div className="grid grid-cols-4 gap-2 max-w-md mx-auto">
        {/* Row 1 */}
        <KeypadButton
          disabled={disabled}
          onActivate={() => onDigit('7')}
          className={numBtnClass}
          ariaLabel="数字 7"
        >
          7
        </KeypadButton>
        <KeypadButton
          disabled={disabled}
          onActivate={() => onDigit('8')}
          className={numBtnClass}
          ariaLabel="数字 8"
        >
          8
        </KeypadButton>
        <KeypadButton
          disabled={disabled}
          onActivate={() => onDigit('9')}
          className={numBtnClass}
          ariaLabel="数字 9"
        >
          9
        </KeypadButton>
        <KeypadButton
          disabled={disabled}
          onActivate={onBackspace}
          className={utilBtnClass}
          ariaLabel="退格"
        >
          <Delete className="w-5 h-5" />
        </KeypadButton>

        {/* Row 2 */}
        <KeypadButton
          disabled={disabled}
          onActivate={() => onDigit('4')}
          className={numBtnClass}
          ariaLabel="数字 4"
        >
          4
        </KeypadButton>
        <KeypadButton
          disabled={disabled}
          onActivate={() => onDigit('5')}
          className={numBtnClass}
          ariaLabel="数字 5"
        >
          5
        </KeypadButton>
        <KeypadButton
          disabled={disabled}
          onActivate={() => onDigit('6')}
          className={numBtnClass}
          ariaLabel="数字 6"
        >
          6
        </KeypadButton>
        <KeypadButton
          disabled={disabled}
          onActivate={onClear}
          className={utilBtnClass}
          ariaLabel="清空"
        >
          清空
        </KeypadButton>

        {/* Row 3 */}
        <KeypadButton
          disabled={disabled}
          onActivate={() => onDigit('1')}
          className={numBtnClass}
          ariaLabel="数字 1"
        >
          1
        </KeypadButton>
        <KeypadButton
          disabled={disabled}
          onActivate={() => onDigit('2')}
          className={numBtnClass}
          ariaLabel="数字 2"
        >
          2
        </KeypadButton>
        <KeypadButton
          disabled={disabled}
          onActivate={() => onDigit('3')}
          className={numBtnClass}
          ariaLabel="数字 3"
        >
          3
        </KeypadButton>
        <KeypadButton
          disabled={disabled}
          onActivate={onConfirm}
          className={`row-span-2 rounded-2xl font-semibold text-base flex flex-col items-center justify-center gap-1 select-none touch-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-80 ${
            autoJudge && !hasValue
              ? 'numa-keycap-util text-[#52525B] dark:text-[#A1A1AA]'
              : 'numa-btn-primary bg-[#18181B] dark:bg-[#FAFAFA] text-white dark:text-[#09090B]'
          }`}
          ariaLabel={autoJudge && !hasValue ? '跳过本题' : '确认提交'}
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
        </KeypadButton>

        {/* Row 4 */}
        <KeypadButton
          disabled={disabled}
          onActivate={() => onDigit('0')}
          className={`${numBtnClass} col-span-2`}
          ariaLabel="数字 0"
        >
          0
        </KeypadButton>
        <KeypadButton
          disabled={disabled}
          onActivate={onDecimal}
          className={numBtnClass}
          ariaLabel="小数点"
        >
          .
        </KeypadButton>
      </div>
    </div>
  );
});
