/*
 * 服务商预设。地址与模型以各家官方文档为准（截至 2026-12）：
 *   DeepSeek  base_url (OpenAI) = https://api.deepseek.com，模型名请用 deepseek-flash
 *   其余各家按官方文档给出的 OpenAI 兼容 base_url 填写
 */
export const PRESETS = [
  { id: 'deepseek', name: 'DeepSeek', base: 'https://api.deepseek.com', model: 'deepseek-flash' },
  { id: 'openai', name: 'OpenAI', base: 'https://api.openai.com/v1', model: 'gpt-4.1-mini' },
  { id: 'dashscope', name: '阿里百炼', base: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen3.8-flash' },
  { id: 'moonshot', name: 'Kimi（月之暗面）', base: 'https://api.moonshot.cn/v1', model: 'kimi-k3.1-pro' },
  { id: 'zhipu', name: '智谱', base: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-5.3-flash' },
  { id: 'openrouter', name: 'OpenRouter', base: 'https://openrouter.ai/api/v1', model: '' },
  { id: 'custom', name: '其他 / 自建', base: '', model: '' },
];
