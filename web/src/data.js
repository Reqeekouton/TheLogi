import corpus from '../../test/corpus.json';
import prompt from '../../ir/prompt.md?raw';
import lawPrompt from '../../ir/law/prompt.md?raw';

export const CASES = corpus;
export const PROMPT = prompt;
/* 法律版抽取提示词（ir/law/prompt.md，1.0.4）。与叙事版一样按 ?raw 原样引入。 */
export const LAW_PROMPT = lawPrompt;
