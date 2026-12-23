"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ApiError } from "../../../lib/api";
import { Icon, type IconName } from "../../owner/icons";
import css from "./filters.module.css";

const DEBOUNCE_MS = 200;

export interface SearchComboboxProps<T> {
  label: string;
  placeholder: string;
  icon: IconName;
  value: T | null;
  onChange: (value: T | null) => void;
  /** Fetches suggestions for the typed text. Pass a stable function (useCallback). */
  search: (text: string) => Promise<T[]>;
  keyOf: (option: T) => string;
  /** One line shown in the box once chosen. */
  textOf: (option: T) => string;
  render: (option: T) => { title: string; sub: string };
  emptyText: string;
}

/**
 * Smart search box: suggestions appear while typing (from the first letter), picked by mouse, touch or
 * Up / Down + Enter. Text that was typed but not picked never filters anything: leaving the box puts the
 * current choice back, so what the box says is always what the report shows.
 */
export function SearchCombobox<T>({ label, placeholder, icon, value, onChange, search, keyOf, textOf, render, emptyText }: SearchComboboxProps<T>) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null); // null = not editing
  const [result, setResult] = useState<{ text: string; options: T[]; error: string | null } | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const text = draft?.trim() ?? "";
  const open = text.length > 0;
  // Never offer the suggestions of an earlier text.
  const current = open && result?.text === text ? result : null;
  const options = current?.options ?? [];

  useEffect(() => {
    if (!text) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      search(text)
        .then((found) => ({ text, options: found, error: null }))
        .catch((e) => ({ text, options: [], error: e instanceof ApiError ? e.message : "Could not search. Try again." }))
        .then((next) => {
          if (cancelled) return;
          setResult(next);
          setActiveIndex(0);
        });
    }, DEBOUNCE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [text, search]);

  function pick(option: T) {
    onChange(option);
    setDraft(null);
    setResult(null);
  }

  const optionId = (index: number) => `${id}-option-${index}`;

  return (
    <div className={css.field}>
      <label className={css.label} htmlFor={id}>{label}</label>
      <div className={`${css.box} ${value ? css.boxOn : ""}`}>
        <Icon name={icon} size={17} className={css.icon} />
        <input
          ref={inputRef}
          id={id}
          type="text"
          role="combobox"
          className={css.input}
          autoComplete="off"
          spellCheck={false}
          maxLength={80}
          placeholder={placeholder}
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={`${id}-list`}
          aria-activedescendant={options.length > 0 ? optionId(activeIndex) : undefined}
          value={draft ?? (value ? textOf(value) : "")}
          onFocus={(e) => e.target.select?.()}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => setDraft(null)}
          onKeyDown={(e) => {
            if (e.key === "Escape" && draft !== null) {
              e.preventDefault();
              setDraft(null);
            } else if (e.key === "Enter" && open) {
              e.preventDefault();
              if (options[activeIndex]) pick(options[activeIndex]);
            } else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && options.length > 0) {
              e.preventDefault();
              const step = e.key === "ArrowDown" ? 1 : -1;
              setActiveIndex((i) => (i + step + options.length) % options.length);
            }
          }}
        />
        {value && draft === null && (
          <button
            type="button"
            className={css.clear}
            aria-label={`Clear ${label.toLowerCase()} filter`}
            onClick={() => {
              onChange(null);
              inputRef.current?.focus();
            }}
          >
            <Icon name="close" size={15} />
          </button>
        )}
      </div>
      {open && (
        <div className={css.panel}>
          <ul id={`${id}-list`} role="listbox" aria-label={`${label} suggestions`} className={css.list}>
            {options.map((option, i) => {
              const { title, sub } = render(option);
              return (
                <li
                  key={keyOf(option)}
                  id={optionId(i)}
                  role="option"
                  aria-selected={i === activeIndex}
                  className={`${css.option} ${i === activeIndex ? css.optionActive : ""}`}
                  onMouseEnter={() => setActiveIndex(i)}
                  // Before the input loses focus, so the click is not swallowed by the closing list.
                  onMouseDown={(e) => {
                    e.preventDefault();
                    pick(option);
                  }}
                >
                  <strong>{title}</strong>
                  <small>{sub}</small>
                </li>
              );
            })}
          </ul>
          {options.length === 0 && (
            <p className={css.hint} role="status">{!current ? "Searching…" : (current.error ?? emptyText)}</p>
          )}
        </div>
      )}
    </div>
  );
}
