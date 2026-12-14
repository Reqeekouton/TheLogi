/*
 * 文件读入：纯文本判定 + GBK 回退解码。
 */

/* 粗判二进制：替换字符或 NUL 太多就不是文本。PDF / Word / 图片都会被拦下。 */
export function isBinary(text) {
  if (!text) return true;
  const n = Math.min(text.length, 4000);
  let bad = 0;
  for (let i = 0; i < n; i += 1) {
    const c = text.charCodeAt(i);
    if (c === 0xFFFD || c === 0) bad += 1;
  }
  return bad / n > 0.02;
}

/* 中文 txt 常见 GBK 编码：先按 UTF-8 读，出现替换字符再用 GBK 重试。 */
export function decode(buf) {
  const utf8 = new TextDecoder('utf-8').decode(buf);
  if (utf8.indexOf('\uFFFD') === -1) return utf8;
  try {
    return new TextDecoder('gbk').decode(buf);
  } catch (e) {
    return utf8;
  }
}

export function readFileAsText(file) {
  return new Promise(function (resolve, reject) {
    const reader = new FileReader();
    reader.onload = function () {
      try {
        resolve(decode(reader.result));
      } catch (e) {
        reject(new Error('读文件失败：' + ((e && e.message) || e)));
      }
    };
    reader.onerror = function () {
      reject(new Error('读文件失败：' + ((reader.error && reader.error.message) || '未知错误')));
    };
    reader.readAsArrayBuffer(file);
  });
}
