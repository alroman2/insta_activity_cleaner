const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

function findScrollable(): HTMLElement | Document {
  // Try IG’s main scrolling container first; fall back to document
  const main = document.querySelector<HTMLElement>('main[role="main"]') 
            || document.querySelector<HTMLElement>('[role="main"]');
  return main ?? document;
}

export async function loadMoreOnce(delayMs = 1200): Promise<void> {
  const scroller = findScrollable();
  if (scroller instanceof Document) {
    const el = document.scrollingElement || document.documentElement;
    el.scrollBy({ top: Math.floor(window.innerHeight * 0.9), behavior: "instant" as ScrollBehavior });
  } else {
    scroller.scrollBy({ top: Math.floor(scroller.clientHeight * 0.9), behavior: "instant" as ScrollBehavior });
  }
  await sleep(delayMs);
}