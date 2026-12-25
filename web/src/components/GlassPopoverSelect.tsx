import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';

export interface PopoverOption {
  value: string;
  label: string;
}

interface BaseProps {
  options: PopoverOption[];
  ariaLabel: string;
  labelPrefix?: string;
  anyLabel?: string;
  columns?: 1 | 2;
  disabled?: boolean;
  className?: string;
  style?: CSSProperties;
}

interface SingleProps extends BaseProps {
  multiple?: false;
  value: string;
  onChange: (value: string) => void;
}

interface MultiProps extends BaseProps {
  multiple: true;
  values: string[];
  onChange: (values: string[]) => void;
}

type Props = SingleProps | MultiProps;

interface MenuPos {
  top?: number;
  bottom?: number;
  left: number;
  width: number;
  maxHeight: number;
  cols: 1 | 2;
  above: boolean;
}

function CheckIcon() {
  return (
    <svg className="glass-popover-check" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

function ChevronIcon() {
  return (
    <svg className="glass-pill-chevron" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polyline points="6 9 12 15 18 9" />
    </svg>
  );
}

export function GlassPopoverSelect(props: Props) {
  const {
    options,
    ariaLabel,
    labelPrefix,
    anyLabel,
    columns = 1,
    disabled = false,
    className = '',
    style
  } = props;

  const btnRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<MenuPos | null>(null);

  const computePos = () => {
    const btn = btnRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const cols: 1 | 2 = columns === 2 && vw >= 336 ? 2 : 1;
    const desiredWidth = cols === 2 ? Math.min(390, vw - 24) : Math.min(280, Math.max(rect.width + 28, 200), vw - 24);
    const width = Math.max(160, desiredWidth);

    let left = rect.left;
    if (left + width > vw - 12) {
      left = rect.right - width;
    }
    left = Math.max(12, Math.min(left, vw - width - 12));

    const spaceBelow = vh - rect.bottom - 14;
    const spaceAbove = rect.top - 14;
    const above = spaceBelow < 210 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(140, Math.min(360, above ? spaceAbove : spaceBelow));

    setPos({
      top: above ? undefined : rect.bottom + 8,
      bottom: above ? vh - rect.top + 8 : undefined,
      left,
      width,
      maxHeight,
      cols,
      above
    });
  };

  useLayoutEffect(() => {
    if (!open) return;
    computePos();
  }, [open, columns, options.length]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (btnRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onResize = () => computePos();
    const onScroll = (e: Event) => {
      const target = e.target as Node | null;
      if (target && menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open]);

  let displayLabel = '';
  let isActive = false;
  if (props.multiple) {
    const selectedOpts = options.filter((o) => props.values.includes(o.value));
    isActive = selectedOpts.length > 0;
    if (selectedOpts.length === 0) {
      displayLabel = labelPrefix || anyLabel || 'Select';
    } else if (selectedOpts.length === 1) {
      displayLabel = selectedOpts[0]!.label;
    } else {
      displayLabel = `${selectedOpts[0]!.label} +${selectedOpts.length - 1}`;
    }
  } else {
    const matched = options.find((o) => o.value === props.value);
    displayLabel = matched ? matched.label : (anyLabel || props.value);
    isActive = Boolean(labelPrefix && matched);
  }

  const handleOptionClick = (optValue: string) => {
    if (props.multiple) {
      const next = props.values.includes(optValue)
        ? props.values.filter((v) => v !== optValue)
        : [...props.values, optValue];
      props.onChange(next);
    } else {
      props.onChange(optValue);
      setOpen(false);
    }
  };

  const handleAnyClick = () => {
    if (props.multiple) {
      props.onChange([]);
    }
  };

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="listbox"
        disabled={disabled}
        className={`glass-pill-trigger ${open ? 'is-open' : ''} ${isActive ? 'is-active' : ''} ${className}`.trim()}
        style={style}
        onClick={() => !disabled && setOpen((prev) => !prev)}
      >
        <span className="glass-pill-text">{displayLabel}</span>
        <ChevronIcon />
      </button>

      {open && pos && typeof document !== 'undefined' && createPortal(
        <div
          ref={menuRef}
          role="listbox"
          aria-label={ariaLabel}
          aria-multiselectable={props.multiple ? 'true' : undefined}
          className={`glass-popover-menu ${pos.above ? 'place-above' : 'place-below'}`}
          style={{
            top: pos.top,
            bottom: pos.bottom,
            left: pos.left,
            width: pos.width,
            maxHeight: pos.maxHeight
          }}
        >
          <div className={`glass-popover-grid cols-${pos.cols}`}>
            {props.multiple && anyLabel && (
              <button
                type="button"
                role="option"
                aria-selected={props.values.length === 0}
                className={`glass-popover-option ${props.values.length === 0 ? 'selected' : ''}`}
                onClick={handleAnyClick}
              >
                <span className="glass-popover-option-label">{anyLabel}</span>
                {props.values.length === 0 && <CheckIcon />}
              </button>
            )}
            {options.map((opt) => {
              const selected = props.multiple ? props.values.includes(opt.value) : props.value === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  className={`glass-popover-option ${selected ? 'selected' : ''}`}
                  onClick={() => handleOptionClick(opt.value)}
                >
                  <span className="glass-popover-option-label">{opt.label}</span>
                  {selected && <CheckIcon />}
                </button>
              );
            })}
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
