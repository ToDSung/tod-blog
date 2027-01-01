type Expand = (random: () => number) => string;

const MAX_DEPTH = 10;

const WILDCARDS = new Map([
  ['weather', ['初雪', '晨霧', '{細雨|陣雨}']],
  ['light', ['月光', '清晨漫射光', '日落斜光']],
]);

export class PromptSyntaxError extends Error {
  constructor(
    message: string,
    readonly position: number
  ) {
    super(message);
  }
}

/** Checks every option and wildcard, also those that a seed does not pick. */
export const parsePrompt = (text: string, outerDepth = 0): Expand => {
  let at = 0;

  const checkDepth = (depth: number, position: number) => {
    if (depth > MAX_DEPTH) {
      throw new PromptSyntaxError(`巢狀超過 ${MAX_DEPTH} 層`, position);
    }
  };

  const readWildcard = (depth: number): Expand => {
    const start = at;
    checkDepth(depth, start);
    const end = text.indexOf('__', start + 2);
    if (end === -1) throw new PromptSyntaxError('雙底線沒有成對', start);
    const name = text.slice(start + 2, end);
    const lines = WILDCARDS.get(name);
    if (!lines) {
      throw new PromptSyntaxError(`找不到 wildcard 檔案「${name}」`, start);
    }
    at = end + 2;
    const options = lines.map(line => parsePrompt(line, depth));
    return random => options[Math.floor(random() * options.length)](random);
  };

  const readChoice = (depth: number): Expand => {
    const start = at;
    checkDepth(depth, start);
    const options: { expand: Expand; weight: number }[] = [];
    do {
      at += 1;
      const weight = /^\s*(\d+(?:\.\d+)?)::/.exec(text.slice(at));
      if (weight) at += weight[0].length;
      options.push({
        weight: weight ? Number(weight[1]) : 1,
        expand: readSequence(depth, true),
      });
    } while (text[at] === '|');
    if (text[at] !== '}') {
      throw new PromptSyntaxError('左大括號沒有對應的右大括號', start);
    }
    at += 1;
    const total = options.reduce((sum, { weight }) => sum + weight, 0);
    return random => {
      let rest = random() * total;
      const picked = options.find(({ weight }) => (rest -= weight) < 0);
      return (picked ?? options[0]).expand(random);
    };
  };

  const readSequence = (depth: number, inChoice: boolean): Expand => {
    const parts: Expand[] = [];
    while (at < text.length) {
      const character = text[at];
      if (inChoice && (character === '|' || character === '}')) break;
      if (character === '}') {
        throw new PromptSyntaxError('右大括號沒有對應的左大括號', at);
      }
      if (character === '{') parts.push(readChoice(depth + 1));
      else if (text.startsWith('__', at)) parts.push(readWildcard(depth + 1));
      else {
        parts.push(() => character);
        at += 1;
      }
    }
    return random => parts.map(expand => expand(random)).join('');
  };

  return readSequence(outerDepth, false);
};
