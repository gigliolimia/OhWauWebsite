/* Paw walk: a dog's trail of real paw prints (from Laura's photos) that winds
   down the page behind the content. Prints appear step by step as you scroll,
   like a pup walking ahead of you. Left and right feet alternate, the way a
   dog really walks. */
(function () {
  const PAW_SRC = "images/paw-print-real.png?v=1";
  const STEP = 64; // px between steps along the path
  const SIDE = 20; // px between left and right feet
  const SIZE = 34; // px width of one print

  function build() {
    document.querySelector(".paw-walk")?.remove();
    const layer = document.createElement("div");
    layer.className = "paw-walk";
    layer.setAttribute("aria-hidden", "true");

    const pageH = Math.max(document.documentElement.scrollHeight, window.innerHeight);
    const pageW = document.documentElement.clientWidth;
    const lane = Math.min(pageW * 0.34, 360); // how far the path swings side to side
    const center = pageW * (pageW < 700 ? 0.82 : 0.5);
    const swing = pageW < 700 ? pageW * 0.1 : lane;

    // A gentle winding path: x(y) = center + swing * sin(...)
    const pathX = (y) => center + swing * Math.sin(y / 520) * Math.cos(y / 1900);

    const prints = [];
    let y = 120;
    let foot = 0;
    while (y < pageH - 80) {
      const x = pathX(y);
      const dx = pathX(y + 1) - x; // direction of travel
      const heading = (Math.atan2(1, dx) * 180) / Math.PI - 90; // 0 = straight down
      const left = foot % 2 === 0 ? -1 : 1;
      // Perpendicular offset to the left or right of the path
      const nx = Math.cos((heading * Math.PI) / 180);
      const ny = Math.sin((heading * Math.PI) / 180);
      const px = x + nx * SIDE * left;
      const py = y + ny * SIDE * left;
      // Left and right feet alternate, toes turned out a little
      prints.push({ x: px, y: py, rot: heading + 180 + left * 9 });
      y += STEP;
      foot += 1;
    }

    const els = prints.map((p) => {
      const img = document.createElement("img");
      img.src = PAW_SRC;
      img.alt = "";
      img.className = "paw-walk-print" + (p.hind ? " is-hind" : "");
      img.style.left = `${p.x - SIZE / 2}px`;
      img.style.top = `${p.y}px`;
      img.style.setProperty("--rot", `${p.rot}deg`);
      layer.appendChild(img);
      return { el: img, y: p.y, shown: false };
    });

    document.body.appendChild(layer);
    layer.style.height = `${pageH}px`;

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) {
      els.forEach((p) => p.el.classList.add("is-shown"));
      return;
    }

    let queue = [];
    let walking = false;
    function walk() {
      const next = queue.shift();
      if (!next) {
        walking = false;
        return;
      }
      next.el.classList.add("is-shown");
      window.setTimeout(walk, 70);
    }
    function reveal() {
      const edge = window.scrollY + window.innerHeight * 0.9;
      els.forEach((p) => {
        if (!p.shown && p.y < edge) {
          p.shown = true;
          queue.push(p);
        }
      });
      if (!walking && queue.length) {
        walking = true;
        walk();
      }
    }
    reveal();
    window.addEventListener("scroll", reveal, { passive: true });
  }

  let timer;
  function start() {
    build();
    // Rebuild if the page size changes (images loading, rotating a phone)
    window.addEventListener("resize", () => {
      clearTimeout(timer);
      timer = setTimeout(build, 300);
    });
    window.addEventListener("load", () => setTimeout(build, 50));
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
