import { useEffect } from 'react';
import { Kbd } from '../design-system';

const TYPING = 'input, textarea, select, [contenteditable]';
const POPUP = '[role="dialog"], [role="menu"]';
const KEY_COUNT = 9;

export function AnswerKey({ index }: { index: number }) {
  if (index >= KEY_COUNT) return null;
  return (
    <span
      aria-hidden
      data-answer-key={index + 1}
      className="mr-1.5 inline-flex in-[body:has(:is(input,textarea,[contenteditable]):focus)]:opacity-40"
    >
      <Kbd>{index + 1}</Kbd>
    </span>
  );
}

function isOnScreen(button: Element): boolean {
  const { left, top, width, height } = button.getBoundingClientRect();
  return button.contains(
    document.elementFromPoint(left + width / 2, top + height / 2),
  );
}

function pressAnswer(event: KeyboardEvent) {
  if (!/^[1-9]$/.test(event.key)) return;
  if (event.metaKey || event.ctrlKey || event.altKey || event.repeat) return;
  if (event.target instanceof Element && event.target.closest(TYPING)) return;
  if (document.querySelector(POPUP)) return;
  const button = document
    .querySelector(`[data-answer-key="${event.key}"]`)
    ?.closest('button');
  if (button && isOnScreen(button)) button.click();
}

export function useAnswerKeys(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    window.addEventListener('keydown', pressAnswer);
    return () => window.removeEventListener('keydown', pressAnswer);
  }, [enabled]);
}
