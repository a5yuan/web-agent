import { Injectable } from '@nestjs/common';
import type { Page } from 'playwright';
import type { Assertion, CheckResult } from './eval.types';

/**
 * 断言 verifier：直接检查页面状态或最终回答，不让模型自我评价。
 * 写不出断言的任务才回落到模型自报，并在报告里标注占比。
 */
@Injectable()
export class Verifier {
  async check(page: Page, answer: string, assertions: Assertion[]): Promise<CheckResult[]> {
    const out: CheckResult[] = [];
    for (const assertion of assertions) {
      out.push(await this.run(page, answer, assertion));
    }
    return out;
  }

  private async run(page: Page, answer: string, a: Assertion): Promise<CheckResult> {
    try {
      switch (a.kind) {
        case 'urlMatches': {
          const url = page.url();
          const ok = new RegExp(a.pattern).test(url);
          return { assertion: a, ok, detail: ok ? url : `url=${url} !~ /${a.pattern}/` };
        }
        case 'selectorCount': {
          const count = await page.locator(a.selector).count();
          const ok = (a.min === undefined || count >= a.min) && (a.max === undefined || count <= a.max);
          return { assertion: a, ok, detail: `count(${a.selector})=${count}` };
        }
        case 'selectorTextContains': {
          const text = (await page.locator(a.selector).first().innerText().catch(() => '')).trim();
          const ok = text.includes(a.text);
          return { assertion: a, ok, detail: `text="${text.slice(0, 80)}"` };
        }
        case 'pageTextContains': {
          const body = await page.locator('body').innerText().catch(() => '');
          const ok = body.includes(a.text);
          return { assertion: a, ok, detail: ok ? `found "${a.text}"` : `not found "${a.text}"` };
        }
        case 'inputValue': {
          const value = await page.locator(a.selector).first().inputValue().catch(() => '');
          const ok = value === a.equals;
          return { assertion: a, ok, detail: `value="${value}"` };
        }
        case 'answerContains': {
          const normalized = answer.replace(/\s+/g, ' ');
          /**
           * `text` 是 `all: [text]` 的简写，两种写法都支持。
           *
           * 历史 bug：早期只读 `all` / `any`，而任务集里写的是 `text`。于是
           * missingAll = []、anyList = []、anyOk = true —— 断言恒为通过。
           * 12 条知识库任务里凡是写 text 的都在假通过，报告看不出来。
           * 所以这里补一条：**没给出任何判据的断言直接判失败**，
           * 宁可红一次让人看见，也不要静默通过。
           */
          const all = [...(a.all ?? []), ...(a.text ? [a.text] : [])];
          const anyList = a.any ?? [];
          if (all.length === 0 && anyList.length === 0) {
            return { assertion: a, ok: false, detail: '断言没有判据（需要 text / all / any 之一）' };
          }
          const missingAll = all.filter((s) => !normalized.includes(s));
          const anyOk = anyList.length === 0 || anyList.some((s) => normalized.includes(s));
          const ok = missingAll.length === 0 && anyOk;
          return {
            assertion: a,
            ok,
            detail: ok ? 'answer matched' : `missing: ${missingAll.join(', ') || '(any-of unmatched)'}`,
          };
        }
        case 'answerMatches': {
          const ok = new RegExp(a.pattern, 'i').test(answer);
          return { assertion: a, ok, detail: ok ? 'answer matched' : `answer !~ /${a.pattern}/` };
        }
        default:
          return { assertion: a, ok: false, detail: 'unknown assertion kind' };
      }
    } catch (err) {
      return { assertion: a, ok: false, detail: `assertion error: ${String(err).slice(0, 120)}` };
    }
  }
}
