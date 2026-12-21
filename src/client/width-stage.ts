/** Makes every observed element report this width, as in a container that wide, and a section bar this height, until the returned function runs. */
export function stageWidth(width: number, barHeight = 0) {
  const { getBoundingClientRect } = HTMLElement.prototype;
  const { ResizeObserver } = globalThis;
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    return this.tagName === "NAV" ? new DOMRect(0, 0, width, barHeight) : getBoundingClientRect.call(this);
  };
  globalThis.ResizeObserver = class {
    report: ResizeObserverCallback;
    constructor(report: ResizeObserverCallback) {
      this.report = report;
    }
    observe(target: Element) {
      this.report([{ target, contentRect: { width } } as unknown as ResizeObserverEntry], this as unknown as ResizeObserver);
    }
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  return () => {
    HTMLElement.prototype.getBoundingClientRect = getBoundingClientRect;
    globalThis.ResizeObserver = ResizeObserver;
  };
}
