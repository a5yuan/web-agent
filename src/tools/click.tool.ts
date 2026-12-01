import { Injectable } from '@nestjs/common';
import type { Tool, ToolContext, ToolResult } from '../types';
import { resolveTarget, type TargetArgs } from './locator';

@Injectable()
export class ClickTool implements Tool {
  name = 'click';
  description =
    '点击页面上的一个元素。用 selector（CSS）、role+name（无障碍名）或 text 指定目标。元素不存在或不可见时返回失败，不自动猜第二个目标。';
  inputSchema = {
    type: 'object',
    properties: {
      selector: { type: 'string' },
      role: { type: 'string' },
      name: { type: 'string' },
      text: { type: 'string' },
      exact: { type: 'boolean' },
    },
  };

  async execute(args: TargetArgs, ctx: ToolContext): Promise<ToolResult> {
    try {
      const locator = resolveTarget(ctx.page, args);
      await locator.waitFor({ state: 'visible' });
      await locator.scrollIntoViewIfNeeded();
      const box = await locator
        .evaluate((el) => {
          const r = el.getBoundingClientRect();
          return { x: r.x, y: r.y, w: r.width, h: r.height, vw: window.innerWidth, vh: window.innerHeight };
        })
        .catch(() => null);

      /**
       * 命中区校验：实测知识库点「文档管理」时 box.y = -3.5 —— 元素有一部分在视口外，
       * 点击坐标落在视口上方，Playwright 不报错但点了个空，URL 完全没变。
       * 只检查"元素中心是否在视口内"，不追求像素级精确，够拦住这类静默失败。
       */
      if (box && box.w > 0 && box.h > 0) {
        const cx = box.x + box.w / 2;
        const cy = box.y + box.h / 2;
        if (cx < 0 || cy < 0 || cx > box.vw || cy > box.vh) {
          return {
            ok: false,
            summary: `click ${describe(args)} 目标不在视口内`,
            error: `元素中心 (${Math.round(cx)}, ${Math.round(cy)}) 落在视口 (${box.vw}×${box.vh}) 之外，点击会落空；先滚动到它，或改用更靠近视口的定位`,
            failureClass: 'locator',
          };
        }
      }

      const urlBefore = ctx.page.url();
      await locator.click();

      /**
       * 点击后等页面稳定。SPA 的坑：Vue router 的 push 是异步的，click() 返回时 URL 还没变，
       * 紧接着 observe() 就抓到了跳转前的页面 —— 模型据此编答案，断言却在跳转后跑，两边都"对"。
       * 实测：知识库点「文档管理」，obs-08 仍是 /dashboard，任务结束时 page.url() 已是 /documents。
       *
       * 不用 waitForLoadState('domcontentloaded')：SPA 跳转不触发 load 事件，那一行等于空转。
       * 也不用一律 networkidle：有轮询角标的页面（如知识库的待审核数量）永远不 idle。
       */
      const navigated = await ctx.page
        .waitForFunction((prev) => location.href !== prev, urlBefore, { timeout: 1_200 })
        .then(() => true)
        .catch(() => false);

      if (navigated) {
        // 路由变了，等新视图挂载：domcontentloaded + 一小段渲染时间
        await ctx.page.waitForLoadState('domcontentloaded', { timeout: 3_000 }).catch(() => undefined);
        await ctx.page.waitForTimeout(300);
      } else {
        // 没跳转也可能有局部刷新（抽屉 / 弹窗 / 列表重排），给渲染留一点时间
        await ctx.page.waitForTimeout(120);
      }

      return { ok: true, summary: `click ${describe(args)} ok`, data: { url: ctx.page.url(), box } };
    } catch (err) {
      return {
        ok: false,
        summary: `click ${describe(args)} failed`,
        error: message(err),
        failureClass: 'locator',
      };
    }
  }
}

function describe(args: TargetArgs): string {
  return args.selector ?? (args.role ? `${args.role}[${args.name ?? ''}]` : `"${args.text ?? ''}"`);
}

export function message(err: unknown): string {
  return err instanceof Error ? err.message.split('\n')[0] : String(err);
}
