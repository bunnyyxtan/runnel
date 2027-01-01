import type { WordsProblem } from '../../core/signer.ts';

export function wordsText(problem: WordsProblem): string {
  if (problem.problem === 'length') return `You entered ${problem.count} of 12 words. Enter all 12, with a space between them.`;
  if (problem.problem === 'unknown') return `Word ${problem.at + 1} is not one of the possible words. Check its spelling.`;
  return 'These 12 words do not belong together. Check each word and their order.';
}
