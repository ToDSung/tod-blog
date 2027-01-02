const MAX_NAMES = 5;

export const describeDeletion = (batchNames: string[]) => {
  const count = batchNames.length;
  const listed = batchNames
    .slice(0, MAX_NAMES)
    .map(name => `「${name}」`)
    .join('、');
  const rest = count > MAX_NAMES ? `等 ${count} 個批次` : '';
  const effect =
    count === 0
      ? '沒有編輯中或待確認的批次套用它。'
      : `${listed}${rest}會取消套用這份選單。`;
  return `${effect}刪除後不能復原。`;
};
