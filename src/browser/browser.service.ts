import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';

/**
 * 单实例浏览器。MVP 刻意串行执行 —— headless Chromium 单实例就要 500MB 起，
 * 并发会先把部署机压死（见 PROJECT-BRIEF 风险表）。
 */
@Injectable()
export class BrowserService implements OnModuleDestroy {
  private readonly logger = new Logger(BrowserService.name);
  private browser?: Browser;
  private context?: BrowserContext;
  private page?: Page;

  async getPage(): Promise<Page> {
    if (this.page && !this.page.isClosed()) return this.page;

    this.browser = await chromium.launch({
      headless: process.env.HEADLESS !== 'false',
      // 本地开发可指向已安装的 Chrome（BROWSER_CHANNEL=chrome），容器里留空用自带 chromium
      channel: process.env.BROWSER_CHANNEL || undefined,
      args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    this.context = await this.browser.newContext({
      viewport: { width: 1280, height: 900 },
      locale: 'en-US',
      timezoneId: 'Asia/Shanghai',
    });
    this.page = await this.context.newPage();
    this.page.setDefaultTimeout(Number(process.env.ACTION_TIMEOUT_MS ?? 15_000));
    this.page.setDefaultNavigationTimeout(Number(process.env.NAV_TIMEOUT_MS ?? 30_000));
    this.logger.log('chromium launched');
    return this.page;
  }

  async reset(): Promise<void> {
    await this.context?.close().catch(() => undefined);
    this.context = undefined;
    this.page = undefined;
  }

  async onModuleDestroy(): Promise<void> {
    await this.browser?.close().catch(() => undefined);
  }
}
