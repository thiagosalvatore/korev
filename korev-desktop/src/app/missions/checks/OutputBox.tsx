import { useEffect, useRef } from 'react';

export function OutputBox({ name, output }: { name: string; output: string }) {
  const box = useRef<HTMLPreElement>(null);
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [output]);
  return (
    <pre
      ref={box}
      tabIndex={0}
      aria-label={`Output of ${name}`}
      className="my-2 max-h-64 overflow-auto rounded-md border border-border-1 bg-inset p-3 font-mono text-xs whitespace-pre-wrap text-fg-1"
    >
      {output}
    </pre>
  );
}
