import type { BatchStatus, Engine, EngineState, Stage } from '@/api/types';

export const ENGINE_LABEL: Record<Engine, string> = {
  basalt: 'basalt',
  comfyUi: 'ComfyUI',
};

export const ENGINE_STATE_LABEL: Record<EngineState['state'], string> = {
  stopped: '已停止',
  starting: '啟動中',
  running: '執行中',
  stopping: '停止中',
  failed: '失敗',
};

export const STAGE_LABEL: Record<Stage, string> = {
  first: '第一段',
  second: '第二段',
};

export const STATUS_LABEL: Record<BatchStatus['kind'], string> = {
  draft: '編輯中',
  prompting: '產生提示詞',
  review: '待確認',
  queued: '排隊',
  generating: '生圖',
  paused: '暫停',
  interrupted: '中斷',
  done: '完成',
  cancelled: '取消',
};
