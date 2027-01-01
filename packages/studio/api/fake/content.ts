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
  text: LANDSCAPES[index % LANDSCAPES.length],
});

const SCENES = [
  {
    sky: ['#b9d3e6', '#eef3f1'],
    sun: '#ffffff',
    far: '#6f8fa6',
    near: '#3d5a6c',
  },
  {
    sky: ['#e9c89b', '#f6ead2'],
    sun: '#fff3c9',
    far: '#a88c5a',
    near: '#5e6b45',
  },
  {
    sky: ['#8fa9a3', '#d5dfd8'],
    sun: '#eef4ee',
    far: '#55756b',
    near: '#2f4a43',
  },
  {
    sky: ['#d98a5c', '#f3cf9f'],
    sun: '#ffe9b0',
    far: '#7d6480',
    near: '#46405e',
  },
  {
    sky: ['#22304f', '#5b6d94'],
    sun: '#f4f1d8',
    far: '#39476b',
    near: '#1b2440',
  },
];

export const landscapeBackground = (imageId: string) => {
  const hash = [...imageId].reduce(
    (sum, character) => (sum * 31 + character.charCodeAt(0)) % 9973,
    7
  );
  const { far, near, sky, sun } = SCENES[hash % SCENES.length];
  const left = 15 + (hash % 7) * 10;
  return [
    `radial-gradient(ellipse 90% 34% at ${100 - left}% 102%, ${near} 99%, transparent)`,
    `radial-gradient(ellipse 75% 46% at ${left}% 100%, ${far} 99%, transparent)`,
    `radial-gradient(circle at ${100 - left}% 28%, ${sun} 9%, transparent 9.6%)`,
    `linear-gradient(${sky[0]}, ${sky[1]})`,
  ].join(', ');
};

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
