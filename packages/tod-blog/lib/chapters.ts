export interface ChapterLabel {
  number: number;
  title: string;
}

export const getChapterTitle = ({ number, title }: ChapterLabel) =>
  `第 ${number} 章：${title}`;

export const getChapterPath = (bookPath: string, number: number) =>
  `${bookPath}/${number}`;
