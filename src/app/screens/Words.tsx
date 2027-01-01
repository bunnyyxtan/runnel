import { type Ref, useEffect, useMemo, useState } from 'react';
import { Button } from '../../ui/Button.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { Notice } from '../../ui/Notice.tsx';
import form from '../../ui/form.module.css';
import { useAction } from '../use-action.ts';
import styles from './Words.module.css';

const QUESTIONS = 3;
const CHOICES = 4;

export const WordList = ({ words, ref }: { words: string; ref?: Ref<HTMLOListElement> }) => (
  <ol ref={ref} tabIndex={ref ? -1 : undefined} className={styles.words} translate="no">
    {words.split(' ').map((word, i) => <li key={i}><span>{i + 1}</span>{word}</li>)}
  </ol>
);

function pick<T>(items: readonly T[], count: number): T[] {
  const left = [...items];
  return Array.from({ length: count }, () => left.splice(crypto.getRandomValues(new Uint32Array(1))[0]! % left.length, 1)[0]!);
}

/** Three positions, each with words from the same list, so that a wrong order is noticed too. */
function makeQuestions(words: string): { at: number; right: string; choices: string[] }[] {
  const all = words.split(' ');
  const positions = pick(all.map((_, i) => i), QUESTIONS).sort((a, b) => a - b);
  return positions.map((at) => {
    const right = all[at]!;
    const others = [...new Set(all)].filter((word) => word !== right);
    return { at, right, choices: pick([right, ...pick(others, CHOICES - 1)], CHOICES) };
  });
}

/** Shows the words, then asks for three of them. Done only when all three are right. */
export function Words({ words, onDone }: { words: string; onDone: () => Promise<void> }) {
  const [isAsking, setAsking] = useState(false);
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [isChecked, setChecked] = useState(false);
  const questions = useMemo(() => makeQuestions(words), [words]);
  const finish = useAction(onDone);
  // Both steps are on one page, so the second one has to start at the top by itself.
  useEffect(() => {
    scrollTo(0, 0);
    document.querySelector('h1')?.focus({ preventScroll: true });
  }, [isAsking]);

  if (!isAsking) {
    return (
      <div className={form.stack}>
        <p>These 12 words are your account. Write them on paper, in this order, and keep the paper in a safe place.</p>
        <WordList words={words} />
        <Notice tone="warn" title="Only for you">Whoever has these words can take your money. We never ask for them, and nobody can replace them if they are lost.</Notice>
        <Button wide onClick={() => setAsking(true)}>I wrote them down</Button>
      </div>
    );
  }
  const wrong = questions.filter(({ at, right }) => answers[at] !== right);
  return (
    <form className={form.stack} noValidate onSubmit={(event) => { event.preventDefault(); setChecked(true); if (wrong.length === 0) void finish.run(); }}>
      <p>Look at your paper and choose the right words.</p>
      {questions.map(({ at, right, choices }) => {
        const hasError = isChecked && answers[at] !== right;
        return (
          <fieldset key={at} className={styles.question} aria-describedby={hasError ? `error-${at}` : undefined}>
            <legend>Word {at + 1}</legend>
            <div className={styles.choices} translate="no">
              {choices.map((choice) => (
                <label key={choice}>
                  <input type="radio" name={`word-${at}`} value={choice} checked={answers[at] === choice} onChange={() => { setAnswers({ ...answers, [at]: choice }); setChecked(false); }} />
                  {choice}
                </label>
              ))}
            </div>
            {hasError && <p id={`error-${at}`} className={styles.error}><Icon name="warn" size={20} />{answers[at] ? `Word ${at + 1} on your paper should be a different one.` : 'Choose a word.'}</p>}
          </fieldset>
        );
      })}
      <div role="alert">{(finish.error ?? (isChecked && wrong.length > 0)) && <Notice tone="danger">{finish.error ?? 'Not all three words are right yet. Compare your paper with the list.'}</Notice>}</div>
      <Button type="submit" wide busy={finish.busy && 'Saving'}>Check my words</Button>
      <Button kind="secondary" wide onClick={() => { setAsking(false); setChecked(false); }}>Show the words again</Button>
    </form>
  );
}
