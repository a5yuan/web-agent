import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';

/**
 * 站点配置：一份 JSON 声明"这个站点怎么登录、有哪些路由、观察预算多少"。
 * 联动的全部内容都在这份文件里 —— 换站点不改代码，只加一个 JSON。
 *
 * 为什么不用模块级缓存：评测一个进程连跑多个任务，配置本身不变，缓存无害；
 * 但 `--site` 支持传路径，不同路径可能是两份配置，缓存键必须用解析后的绝对路径。
 */

const AccountSchema = z.object({
  username: z.string().min(1),
  /** 环境变量名，不是密码本身。密码永不进仓库。 */
  passwordEnv: z.string().min(1),
});

const LocatorSchema = z.object({
  role: z.string().optional(),
  name: z.string().optional(),
  selector: z.string().optional(),
  text: z.string().optional(),
});

export const SiteConfigSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  baseUrl: z.string().url(),
  healthCheck: z.string().url().optional(),
  notes: z.array(z.string()).optional(),
  auth: z
    .object({
      loginPath: z.string(),
      fields: z.object({
        username: LocatorSchema,
        password: LocatorSchema,
      }),
      submit: LocatorSchema,
      successUrlContains: z.string().optional(),
      failureHint: z.string().optional(),
      accounts: z.record(z.string(), AccountSchema),
    })
    .optional(),
  routes: z.record(z.string(), z.string()).optional(),
  observation: z
    .object({
      maxChars: z.number().int().positive().optional(),
      measuredPrunedChars: z.record(z.string(), z.number()).optional(),
      note: z.string().optional(),
    })
    .optional(),
  tasksFile: z.string().optional(),
  knownIssues: z.array(z.record(z.string(), z.unknown())).optional(),
});

export type SiteConfig = z.infer<typeof SiteConfigSchema>;
export type SiteAccount = z.infer<typeof AccountSchema>;

const cache = new Map<string, SiteConfig>();

/**
 * 加载站点配置。`nameOrPath` 可以是：
 *   - 站点名（`knowledge-hub` → `sites/knowledge-hub.json`）
 *   - 相对/绝对路径（含 `/` 或 `.json` 时按路径处理）
 */
export async function loadSite(nameOrPath: string): Promise<SiteConfig> {
  const looksLikePath = nameOrPath.includes('/') || nameOrPath.includes('\\') || nameOrPath.endsWith('.json');
  const file = looksLikePath
    ? path.resolve(nameOrPath)
    : path.resolve(process.cwd(), 'sites', `${nameOrPath}.json`);

  const hit = cache.get(file);
  if (hit) return hit;

  let raw: string;
  try {
    raw = await readFile(file, 'utf8');
  } catch {
    throw new Error(`找不到站点配置: ${file}（站点名 "${nameOrPath}" 会解析到 sites/<name>.json）`);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(`站点配置不是合法 JSON: ${file}: ${err instanceof Error ? err.message : String(err)}`);
  }

  const result = SiteConfigSchema.safeParse(parsed);
  if (!result.success) {
    const lines = result.error.issues.map((i) => `  - ${i.path.join('.') || '(根)'}: ${i.message}`);
    throw new Error(`站点配置校验失败: ${file}\n${lines.join('\n')}`);
  }

  cache.set(file, result.data);
  return result.data;
}

/** 站点自检：healthCheck 不通就立刻失败，不要跑到一半才发现站点没起来。 */
export async function assertSiteUp(site: SiteConfig, timeoutMs = 5_000): Promise<void> {
  if (!site.healthCheck) return;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(site.healthCheck, { signal: ctrl.signal });
    /**
     * 401/403 也算"活着"：认证墙后面的端点返回 401 说明服务在正常鉴权，
     * 恰恰是健康的证据。404/5xx 才是真问题。
     */
    const alive = res.ok || res.status === 401 || res.status === 403;
    if (!alive) {
      throw new Error(`站点不可用: ${site.healthCheck} 返回 ${res.status}`);
    }
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(
      `站点不可用: ${site.healthCheck} (${detail})\n` +
        `  先确认 ${site.baseUrl} 与后端都已启动，再重跑。`,
    );
  } finally {
    clearTimeout(timer);
  }
}

/** 取账号密码：从 passwordEnv 指的环境变量读，读不到就报清楚缺哪个变量。 */
export function accountPassword(site: SiteConfig, accountName = 'admin'): { username: string; password: string } {
  const acc = site.auth?.accounts?.[accountName];
  if (!acc) {
    throw new Error(`站点 ${site.name} 没有配置账号 "${accountName}"（可选：${Object.keys(site.auth?.accounts ?? {}).join(', ') || '无'}）`);
  }
  const password = process.env[acc.passwordEnv];
  if (!password) {
    throw new Error(`环境变量 ${acc.passwordEnv} 未设置（站点 ${site.name} 账号 ${accountName} 的密码）`);
  }
  return { username: acc.username, password };
}

/** 把任务里的相对路径补成完整 URL：`login` → `http://localhost:5173/login`。 */
export function resolveTaskUrl(site: SiteConfig, taskText: string): string {
  const route = site.routes?.[taskText];
  if (route) return new URL(route, site.baseUrl).toString();
  if (taskText.startsWith('/')) return new URL(taskText, site.baseUrl).toString();
  return taskText;
}

export function siteSummary(site: SiteConfig): string {
  return `站点: ${site.name} (${site.baseUrl})`;
}
