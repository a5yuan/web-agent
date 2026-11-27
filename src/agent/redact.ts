const SENSITIVE_KEY = /pass(word)?|secret|token|api[-_]?key|credential|otp|code/i;

/**
 * trace 是要交付给人看、甚至贴进简历仓库的，密码不能明文落盘。
 * 规则只有两条：`type` 的 value 一律打码；键名命中敏感词的字符串值打码。
 * 打码保留长度信息（模型排查长度问题时有用），但不保留任何字符。
 */
export function redactArgs(action: string, args: unknown): unknown {
  if (!args || typeof args !== 'object') return args;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(args as Record<string, unknown>)) {
    if (action === 'type' && key === 'value' && typeof value === 'string') {
      out[key] = `***(${value.length} chars)`;
    } else if (typeof value === 'string' && SENSITIVE_KEY.test(key)) {
      out[key] = `***(${value.length} chars)`;
    } else {
      out[key] = value;
    }
  }
  return out;
}
