import type { Prompt } from '@/api/types';

const LANDSCAPES = [
  '薄霧籠罩的高山湖泊，湖面映出遠方雪峰，清晨冷藍色調，水墨暈染的筆觸',
  '山谷裡的蜿蜒溪流，兩岸是初秋的樺樹林，午後斜光穿過樹梢，柔和的低對比',
  '湖邊岩岸與倒木，遠山被低雲切成兩層，雨後濕潤的深綠，畫面下方留白',
  '日落前的寬闊谷地，草坡一路延伸到湖畔，暖橘色天空與紫灰色山影',
  '夜裡的平原與低矮丘陵，月光把雲邊照亮，深藍色調，地平線壓得很低',
];

export const landscapePrompt = (index: number): Prompt => ({
  id: `prompt-${index + 1}`,
  settings: null,
  text: LANDSCAPES[index % LANDSCAPES.length],
});

const OUTPUT_MESSAGES = [
  'prompt accepted',
  'sampling step 1/5',
  'sampling step 2/5',
  'sampling step 3/5',
  'sampling step 4/5',
  'sampling step 5/5',
  'image saved',
  'health check ok',
];

export const engineOutput = () =>
  Array.from({ length: 200 }, (_, index) => {
    const minute = String(20 + Math.floor(index / 20)).padStart(2, '0');
    const second = String((index * 3) % 60).padStart(2, '0');
    return `14:${minute}:${second}  ${OUTPUT_MESSAGES[index % OUTPUT_MESSAGES.length]}`;
  });
