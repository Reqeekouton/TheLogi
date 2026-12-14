/*
 * 配置相关的纯函数：Key 打码、Key 栏校验、HTTP 错误翻译、服务商预设。
 * 这些规则与原 ui/app.js 保持一致，只是从 DOM 里解耦出来。
 */
import { PRESETS } from './presets.js';

export function maskKey(k) {
  if (!k) return '（空）';
  if (k.length <= 8) return '（' + k.length + ' 位，太短，不显示）';
  return k.slice(0, 3) + '…' + k.slice(-4) + '（共 ' + k.length + ' 位）';
}

/* 模型名的形状。填错栏位时靠它认出来。 */
export const MODEL_PAT = /^(deepseek|gpt|o[1-9]|qwen|glm|moonshot|kimi|claude|gemini|llama|mistral|doubao|ernie|hunyuan|baichuan|yi)[\w.\-]*$/i;

/* 返回拦下的理由；空串表示这一栏看着没问题。 */
export function keyProblem(cfg) {
  const k = cfg.key;
  if (!k) return '还没填 Key。';
  if (/\s/.test(k)) return 'Key 里有空格或换行，多半是复制时带进来的，删掉再试。';
  if (cfg.model && k.toLowerCase() === cfg.model.toLowerCase()) {
    return '这一栏填的是模型名（' + cfg.model + '）。模型填上面「模型」框，这里要填服务商给你的密钥。';
  }
  if (MODEL_PAT.test(k)) {
    return '这一栏看着像模型名（' + k + '），不像密钥。模型填上面「模型」框，这里要填服务商给你的密钥。';
  }
  return '';
}

export function keyWarning(cfg) {
  if (!cfg.key) return '';
  if (cfg.key.length < 20) return '偏短（' + cfg.key.length + ' 位），正常密钥通常更长，确认没复制漏。';
  return '';
}

/* 把服务商的 HTTP 错误翻成一句能照做的话。原始响应只进日志。 */
export function httpHint(status, body, cfg) {
  const b = String(body || '');
  const m = b.match(/\*+([A-Za-z0-9]{2,8})/);
  const tail = m ? m[1] : '';
  const tailNote = tail ? '（服务商收到的 Key 末尾是 ' + tail + '，和你保存的对一下）' : '';
  const model = (cfg && cfg.model) || '';
  if (status === 400) return '请求被拒（400）。多半是模型名不对：' + model + '。';
  if (status === 401) return 'Key 无效或已过期（401）。去服务商后台重新复制一个，粘到「API Key」框。' + tailNote;
  if (status === 402) return '余额不足（402）。去服务商后台充值，或换一个 Key。';
  if (status === 403) return '没有权限（403）。这个 Key 可能没开通该模型，或被 IP 限制。';
  if (status === 404) return '找不到接口（404）。检查「接口地址」是否照服务商文档填对、模型名是否存在。';
  if (status === 413) return '内容太长（413）。这篇分两章再送。';
  if (status === 422) return '参数不被接受（422）。多半是这个模型不支持该参数。';
  if (status === 429) return '请求太频繁或额度用完（429）。等一分钟再试。';
  if (status >= 500) return '服务商那边出故障了（' + status + '）。等几分钟再试，不是你的问题。';
  return '接口返回 ' + status + '，细节在日志里。';
}

export { PRESETS };
