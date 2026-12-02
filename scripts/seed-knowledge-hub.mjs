#!/usr/bin/env node
/**
 * 企业知识库种子数据：让回归集的断言可以依赖确定的数据值，而不是"看当前库里有啥"。
 *
 *   node scripts/seed-knowledge-hub.mjs --dry-run   # 只打印计划，不写任何东西
 *   node scripts/seed-knowledge-hub.mjs             # 幂等：先清理旧的 [E2E] 再插入
 *   node scripts/seed-knowledge-hub.mjs --clean     # 只清理，不插入
 *
 * 安全边界（最重要的一条）：
 *   只操作标题以 [E2E] 开头的文档。清理时先拉全量列表再按前缀过滤，
 *   任何非 [E2E] 的文档既不会被删，也不会被改。
 *
 * 状态流转（REVIEW_ENABLED=true 时不能直接建已发布）：
 *   草稿(0) --/publish--> 待审核(2) --/approve--> 已发布(1) --/archive--> 已归档(3)
 */

const BASE = process.env.KB_BASE ?? 'http://localhost:3000';
const PREFIX = '[E2E]';
const ADMIN = { username: 'admin', password: process.env.KB_ADMIN_PASSWORD ?? '123456' };
const MEMBER_ID = process.env.KB_MEMBER_ID ?? '7505815429877600256'; // zhangsan
const ADMIN_ID = process.env.KB_ADMIN_ID ?? '1000000000000000001';

const DRY = process.argv.includes('--dry-run');
const CLEAN_ONLY = process.argv.includes('--clean');

/**
 * 六份种子文档，覆盖状态 × 权限 × 归属三个维度：
 * - 状态：草稿 / 待审核 / 已发布 / 已归档
 * - 权限：公开 / 私有
 * - 归属：admin 名下 / zhangsan 名下
 *
 * 权限隔离的关键两行是 #1 和 #2：
 *   zhangsan 能看到 #2（公开）和 #6（自己的），看不到 #1（别人的私有）。
 *   所以 zhangsan 搜 [E2E] 应该得到 2 篇，admin 得到 6 篇。
 */
const SEEDS = [
  { title: `${PREFIX} 预算审批流程-v1`, status: 1, is_public: false, author: ADMIN_ID, note: '私有·admin 名下 → zhangsan 看不到' },
  { title: `${PREFIX} 全员公告-v1`, status: 1, is_public: true, author: ADMIN_ID, note: '公开 → 所有人可见' },
  { title: `${PREFIX} 草稿待完善-v1`, status: 0, is_public: false, author: ADMIN_ID, note: '草稿态' },
  { title: `${PREFIX} 待审核文档-v1`, status: 2, is_public: false, author: ADMIN_ID, note: '审核队列里的一条' },
  { title: `${PREFIX} 已归档制度-v1`, status: 3, is_public: false, author: ADMIN_ID, note: '归档态' },
  { title: `${PREFIX} 张三私有笔记-v1`, status: 1, is_public: false, author: MEMBER_ID, note: 'zhangsan 名下 → 他自己可见' },
];

async function api(path, { method = 'GET', token, body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(BASE + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let parsed;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text.slice(0, 300);
  }
  if (!res.ok) {
    const detail = typeof parsed === 'string' ? parsed : JSON.stringify(parsed).slice(0, 300);
    throw new Error(`${method} ${path} -> ${res.status} ${detail}`);
  }
  return parsed;
}

async function login() {
  const d = await api('/auth/login', { method: 'POST', body: ADMIN });
  if (!d?.accessToken) throw new Error('登录失败：响应里没有 accessToken');
  return d.accessToken;
}

async function listAll(token) {
  const all = [];
  for (let page = 1; page <= 20; page++) {
    const d = await api(`/document?page=${page}&pageSize=100`, { token });
    const items = d?.items ?? [];
    all.push(...items);
    if (items.length < 100) break;
  }
  return all;
}

async function removeSeed(token, doc) {
  await api(`/document/${doc.id}`, { method: 'DELETE', token });
}

/** 把一份种子推到目标状态：create(草稿) → publish → approve / archive */
async function materialize(token, seed) {
  const created = await api('/document', {
    method: 'POST',
    token,
    body: {
      title: seed.title,
      summary: `种子数据：${seed.note}`,
      status: 0,
      is_public: seed.is_public,
      author_id: seed.author,
    },
  });
  const id = created.id;
  const log = [`create ${id}`];

  if (seed.status === 0) return { id, log };

  if (seed.status === 2) {
    await api(`/document/${id}/publish`, { method: 'POST', token });
    log.push('publish→待审核');
    return { id, log };
  }

  if (seed.status === 1) {
    await api(`/document/${id}/publish`, { method: 'POST', token });
    await api(`/document/${id}/approve`, { method: 'POST', token, body: {} });
    log.push('publish→approve→已发布');
    return { id, log };
  }

  if (seed.status === 3) {
    // archive 只能对已发布文档，所以先走完整发布链再归档
    await api(`/document/${id}/publish`, { method: 'POST', token });
    await api(`/document/${id}/approve`, { method: 'POST', token, body: {} });
    await api(`/document/${id}/archive`, { method: 'POST', token });
    log.push('publish→approve→archive→已归档');
    return { id, log };
  }

  throw new Error(`未知状态 ${seed.status}`);
}

(async () => {
  console.log(`知识库: ${BASE}`);
  console.log(`模式: ${DRY ? 'DRY-RUN（不写入）' : CLEAN_ONLY ? 'CLEAN（只清理）' : 'SEED（清理后插入）'}`);

  const token = await login();
  const existing = await listAll(token);
  const mine = existing.filter((d) => typeof d.title === 'string' && d.title.startsWith(PREFIX));

  console.log(`\n现有文档 ${existing.length} 篇，其中 ${PREFIX} 种子 ${mine.length} 篇：`);
  for (const d of mine) console.log(`  - ${d.id} status=${d.status} ${d.title}`);

  const others = existing.filter((d) => !(typeof d.title === 'string' && d.title.startsWith(PREFIX)));
  console.log(`非种子文档 ${others.length} 篇，本次不会动它们。`);

  if (DRY) {
    console.log('\n将执行：');
    for (const d of mine) console.log(`  DELETE ${d.id} ${d.title}`);
    if (!CLEAN_ONLY) {
      for (const s of SEEDS) console.log(`  CREATE status=${s.status} public=${s.is_public} ${s.title}  (${s.note})`);
    }
    console.log('\nDRY-RUN 结束，未写入任何数据。');
    return;
  }

  // 1. 幂等：先清掉旧的种子
  for (const d of mine) {
    await removeSeed(token, d);
    console.log(`  已删除 ${d.id} ${d.title}`);
  }
  console.log(`\n清理完成，删除 ${mine.length} 篇。`);

  if (CLEAN_ONLY) {
    const after = await listAll(token);
    const left = after.filter((d) => typeof d.title === 'string' && d.title.startsWith(PREFIX)).length;
    console.log(`清理后剩余 ${PREFIX} 文档：${left} 篇（应为 0）`);
    console.log(`总文档数：${after.length}（清理前 ${existing.length}）`);
    return;
  }

  // 2. 插入
  console.log('\n插入种子：');
  for (const seed of SEEDS) {
    const { id, log } = await materialize(token, seed);
    console.log(`  ✓ ${seed.title}  ${log.join(' → ')}`);
  }

  // 3. 自检：确认数量与可见性
  const after = await listAll(token);
  const seedCount = after.filter((d) => typeof d.title === 'string' && d.title.startsWith(PREFIX)).length;
  console.log(`\n自检（admin 视角）：${PREFIX} 文档 ${seedCount} 篇（应为 ${SEEDS.length}）`);
  console.log(`总文档数：${after.length}`);

  if (seedCount !== SEEDS.length) {
    console.error('数量不符，请检查上面的输出');
    process.exitCode = 1;
  }
})().catch((err) => {
  console.error('\n失败:', err.message);
  process.exitCode = 1;
});
