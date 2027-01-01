import { Button } from '../../ui/Button.tsx';
import { useDemo } from '../demo-context.ts';

const TEXT = { password: 'Use the demo password', wallet: 'Use a demo wallet' } as const;

/** In the demo only: fills in what a visitor cannot know. */
export function DemoFill({ what, onFill }: { what: keyof typeof TEXT; onFill: (value: string) => void }) {
  const demo = useDemo();
  return demo && <Button kind="inline" onClick={() => onFill(demo[what])}>{TEXT[what]}</Button>;
}
