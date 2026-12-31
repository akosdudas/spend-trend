import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { sortAlphabetically } from '../utils/sortAlphabetically';

export function EditableDropdown({ ariaLabel, value, options, placeholder, disabled = false, className = '', onChange, onCommit, onKeyDown }: {
  ariaLabel: string;
  value: string;
  options: string[];
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  onChange: (value: string) => void;
  onCommit?: (value: string) => void;
  onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void;
}) {
  const listId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const skipNextBlurCommit = useRef(false);
  const [open, setOpen] = useState(false);
  const [showAll, setShowAll] = useState(true);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [menuPosition, setMenuPosition] = useState<CSSProperties | null>(null);
  const sortedOptions = sortAlphabetically(options);
  const visibleOptions = showAll
    ? sortedOptions
    : sortedOptions.filter(option => option.toLocaleLowerCase().includes(value.toLocaleLowerCase()));

  const commitValue = (next: string) => {
    onCommit?.(next);
  };

  const choose = (option: string) => {
    onChange(option);
    commitValue(option);
    skipNextBlurCommit.current = true;
    setOpen(false);
    setActiveIndex(-1);
  };

  useEffect(() => {
    if (!open) return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (!(event.target instanceof Node)
        || rootRef.current?.contains(event.target)
        || menuRef.current?.contains(event.target)) return;
      setOpen(false);
      setActiveIndex(-1);
      commitValue(value);
      skipNextBlurCommit.current = true;
    };
    document.addEventListener('pointerdown', closeOnOutsidePointer);
    return () => document.removeEventListener('pointerdown', closeOnOutsidePointer);
  }, [open, value]);

  useLayoutEffect(() => {
    if (!open || !visibleOptions.length) return;
    const updatePosition = () => {
      const rect = rootRef.current?.getBoundingClientRect();
      if (!rect) return;
      const padding = 8;
      const desiredHeight = Math.min(200, visibleOptions.length * 32 + 2);
      const roomBelow = window.innerHeight - rect.bottom - padding;
      const roomAbove = rect.top - padding;
      const opensAbove = roomBelow < desiredHeight && roomAbove > roomBelow;
      const availableHeight = opensAbove ? roomAbove : roomBelow;
      const maxHeight = Math.max(40, Math.min(desiredHeight, availableHeight));
      const width = Math.min(rect.width, window.innerWidth - padding * 2);
      const left = Math.max(padding, Math.min(rect.left, window.innerWidth - width - padding));
      setMenuPosition({
        position: 'fixed',
        top: opensAbove ? Math.max(padding, rect.top - maxHeight - 2) : rect.bottom + 2,
        left,
        width,
        maxHeight,
      });
    };
    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open, visibleOptions.length]);

  return <div className={`editable-dropdown ${className}`} ref={rootRef} onBlur={event => {
    if (event.relatedTarget instanceof Node && rootRef.current?.contains(event.relatedTarget)) return;
    setOpen(false);
    setActiveIndex(-1);
    if (skipNextBlurCommit.current) skipNextBlurCommit.current = false;
    else commitValue(value);
  }}>
    <input
      ref={inputRef}
      role="combobox"
      aria-label={ariaLabel}
      aria-autocomplete="list"
      aria-expanded={open && visibleOptions.length > 0}
      aria-controls={listId}
      aria-activedescendant={activeIndex >= 0 ? `${listId}-option-${activeIndex}` : undefined}
      value={value}
      placeholder={placeholder}
      disabled={disabled}
      onFocus={event => {
        event.currentTarget.select();
        setOpen(true);
        setShowAll(true);
      }}
      onMouseDown={event => {
        event.preventDefault();
        if (document.activeElement !== event.currentTarget) event.currentTarget.focus();
        event.currentTarget.select();
      }}
      onClick={event => event.currentTarget.select()}
      onChange={event => {
        skipNextBlurCommit.current = false;
        onChange(event.target.value);
        setOpen(true);
        setShowAll(false);
        setActiveIndex(-1);
      }}
      onKeyDown={event => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          setOpen(true);
          setActiveIndex(current => !visibleOptions.length ? -1 : event.key === 'ArrowDown'
            ? (current + 1) % visibleOptions.length
            : current < 0 ? visibleOptions.length - 1 : (current - 1 + visibleOptions.length) % visibleOptions.length);
        } else if (event.key === 'Enter' && open && activeIndex >= 0 && visibleOptions[activeIndex]) {
          event.preventDefault();
          choose(visibleOptions[activeIndex]);
        } else if (event.key === 'Escape') {
          setOpen(false);
          setActiveIndex(-1);
        } else {
          if (event.key === 'Enter' && !onKeyDown) {
            event.preventDefault();
            commitValue(value);
            skipNextBlurCommit.current = true;
            setOpen(false);
          } else {
            onKeyDown?.(event);
          }
        }
      }}
    />
    <button
      type="button"
      className="editable-dropdown-toggle"
      aria-label={`Show ${ariaLabel.toLowerCase()} options`}
      aria-controls={listId}
      aria-expanded={open && visibleOptions.length > 0}
      disabled={disabled}
      onMouseDown={event => event.preventDefault()}
      onClick={() => {
        if (open) setOpen(false);
        else {
          inputRef.current?.focus();
          setOpen(true);
        }
        setActiveIndex(-1);
      }}
    ><svg viewBox="0 0 12 8" aria-hidden="true"><path d="m1 1 5 5 5-5" /></svg></button>
    {open && visibleOptions.length > 0 && menuPosition && createPortal(<div className="editable-dropdown-options" style={menuPosition} id={listId} role="listbox" aria-label={ariaLabel} ref={menuRef}>
      {visibleOptions.map((option, index) => <div
        key={option}
        id={`${listId}-option-${index}`}
        role="option"
        aria-selected={option === value}
        className={activeIndex === index ? 'active' : ''}
        onMouseDown={event => event.preventDefault()}
        onMouseEnter={() => setActiveIndex(index)}
        onClick={() => choose(option)}
      >{option}</div>)}
    </div>, document.body)}
  </div>;
}
