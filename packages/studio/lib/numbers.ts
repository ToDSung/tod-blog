export interface NumberRange {
  max?: number;
  min?: number;
  /** A whole step also means that only its multiples are valid. */
  step?: number;
}

/** FR-7.2 of the Studio spec. */
export const NUMBER_SETTINGS = {
  width: { label: '寬', min: 256, max: 2048, step: 16 },
  height: { label: '高', min: 256, max: 2048, step: 16 },
  steps: { label: 'steps', min: 1, max: 100, step: 1 },
  cfg: { label: 'CFG', min: 0, max: 100, step: 0.5 },
  imagesPerPrompt: { label: '每則張數', min: 1, max: 100, step: 1 },
};

/** Null when the text is a number that the range accepts. */
export const describeProblem = (
  label: string,
  text: string,
  { max = Infinity, min = -Infinity, step = 1 }: NumberRange
) => {
  const value = Number(text);
  const whole = Number.isInteger(step);
  const valid =
    text.trim() !== '' &&
    (whole
      ? Number.isSafeInteger(value) && value % step === 0
      : Number.isFinite(value)) &&
    value >= min &&
    value <= max;
  if (valid) return null;

  const kind = whole ? '整數' : '數字';
  const name = /[\w.]$/.test(label) ? `${label} ` : label;
  if (Number.isFinite(max)) {
    return step > 1
      ? `${name}要是 ${min} 到 ${max} 之間，而且是 ${step} 的倍數。`
      : `${name}要是 ${min} 到 ${max} 之間的${kind}。`;
  }
  return Number.isFinite(min)
    ? `${name}要是 ${min} 以上的${kind}。`
    : `${name}要是${kind}。`;
};
