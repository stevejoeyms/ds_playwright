'use strict';

const RETRYABLE = Object.freeze({
  BUSY: '浏览器正忙',
  PROBING: '连接测试进行中',
  TIMEOUT: '检查超时',
  PENDING: '已有待确认的授权请求',
  RESET: '浏览器连接已重置',
  NO_SITE: '无法确定当前网站',
  NO_SESSION: '无法识别当前对话',
});

const FINAL = Object.freeze({
  DENIED: '用户拒绝',
  INVALID_ANSWER: '未获得有效授权',
  SITE_CHANGED: '网站已变化',
  NOT_A_SITE: '目标不是网站',
  NO_TOKEN: '调用缺少放行令牌',
  MISMATCH: '调用与授权时不一致',
});

const PROMPT = Object.freeze({
  question: site => `是否允许助手在 ${site} 上操作？`,
  options: Object.freeze(['仅允许本次', '本对话允许', '拒绝']),
  detail: tool => `工具 ${tool}。「本对话允许」覆盖该网站的全部路径、端口和账号，也覆盖在该网站上运行脚本，只在当前对话内有效。`,
});

const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

function noticeText(code) {
  if (typeof code === 'string' && has(RETRYABLE, code)) {
    return `未执行，可以再试一次。原因：${RETRYABLE[code]}。操作未执行，未写入任何数据。模型最多可自动再试一次。`;
  }
  if (typeof code === 'string' && has(FINAL, code)) {
    return `已拒绝，不会重试。原因：${FINAL[code]}。操作未执行，模型不应自动重试。`;
  }
  throw new Error('playwrightme: unknown notice code ' + String(code));
}

function deny(code) {
  return { kind: 'deny', reason: noticeText(code) };
}

function logLine(code, server, tool, site) {
  return `playwrightme: deny code=${code} server=${server} tool=${tool} site=${site == null ? '未知' : site}`;
}

module.exports = { RETRYABLE, FINAL, PROMPT, noticeText, deny, logLine };
