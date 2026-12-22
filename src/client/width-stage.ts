/** Makes every observed element report this width, as in a container that wide, and a section bar this height, until `restore` runs. */
export function stageWidth(width: number, barHeight = 0) {
  const { getBoundingClientRect } = HTMLElement.prototype;
  const { ResizeObserver } = globalThis;
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    return this.tagName === "NAV" ? new DOMRect(0, 0, width, barHeight) : getBoundingClientRect.call(this);
  };
  let reports: ((width: number) => void)[] = [];
  globalThis.ResizeObserver = class {
    report: ResizeObserverCallback;
    reports: typeof reports = [];
    constructor(report: ResizeObserverCallback) {
      this.report = report;
    }
    observe(target: Element) {
      const report = (width: number) => this.report([{ target, contentRect: { width } } as unknown as ResizeObserverEntry], this as unknown as ResizeObserver);
      reports.push(report);
      this.reports.push(report);
      report(width);
    }
    unobserve() {}
    disconnect() {
      reports = reports.filter((report) => !this.reports.includes(report));
    }
  } as unknown as typeof ResizeObserver;
  return {
    /** gives everything observed another width */
    resize: (next: number) => {
      width = next;
      reports.forEach((report) => report(next));
    },
    restore: () => {
      HTMLElement.prototype.getBoundingClientRect = getBoundingClientRect;
      globalThis.ResizeObserver = ResizeObserver;
    },
  };
}
