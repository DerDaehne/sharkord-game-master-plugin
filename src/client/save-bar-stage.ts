// happy-dom computes no layout: a test places the save bar's edges and the window's width itself.
type Stage = { windowWidth: number; left: number; right: number };

const isSaveBar = (element: Element) => element.firstElementChild?.classList.contains("max-w-4xl") ?? false;

/** Places every save bar until `restore`; `place` moves it, and nothing is told until a resize is reported. */
export function stageSaveBar(initial: Stage) {
  let stage = initial;
  const { getBoundingClientRect } = HTMLElement.prototype;
  const { ResizeObserver } = globalThis;
  const { innerWidth } = window;
  const onBarResize = new Set<() => void>();
  const place = (next: Stage) => {
    stage = next;
    window.innerWidth = next.windowWidth;
  };
  place(initial);
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    return isSaveBar(this) ? new DOMRect(stage.left, 0, stage.right - stage.left, 60) : getBoundingClientRect.call(this);
  };
  globalThis.ResizeObserver = class {
    report: () => void;
    constructor(callback: ResizeObserverCallback) {
      this.report = () => callback([], this as unknown as ResizeObserver);
    }
    observe(target: Element) {
      if (isSaveBar(target)) onBarResize.add(this.report);
    }
    unobserve() {}
    disconnect() {
      onBarResize.delete(this.report);
    }
  } as unknown as typeof ResizeObserver;
  return {
    place,
    reportWindowResize: () => window.dispatchEvent(new Event("resize")),
    reportBarResize: () => onBarResize.forEach((report) => report()),
    restore() {
      HTMLElement.prototype.getBoundingClientRect = getBoundingClientRect;
      globalThis.ResizeObserver = ResizeObserver;
      window.innerWidth = innerWidth;
    },
  };
}

/** The right inset of the save bar in `scope`, in px; undefined without a bar. */
export function saveBarInsetIn(scope: ParentNode): number | undefined {
  const bar = Array.from(scope.querySelectorAll<HTMLElement>("div")).find(isSaveBar);
  return bar && (parseFloat(bar.style.paddingRight) || 0);
}
