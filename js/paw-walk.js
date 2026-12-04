/* Paw walk: an invisible pup wanders around the screen behind the content,
   leaving real paw prints (made from Laura's photos) that slowly fade away.
   Left and right feet take turns, and the pup turns, stops to sniff and
   changes direction on its own, so it looks like a dog is walking around. */
(function () {
  // 13 different paw prints taken from Laura's photos
  const PAWS = Array.from({ length: 13 }, (_, i) => `images/paws/paw-${String(i + 1).padStart(2, "0")}.png?v=1`);
  const pickPaw = (not) => {
    let p;
    do p = PAWS[Math.floor(Math.random() * PAWS.length)];
    while (p === not && PAWS.length > 1);
    return p;
  };
  const SIZE = 30; // px width of one print
  const STRIDE = 46; // px between steps
  const SIDE = 11; // px between left and right feet
  const STEP_MS = 420; // time between steps
  const FADE_MS = 6500; // how long a print stays before it fades away

  function start() {
    if (document.querySelector(".paw-walk")) return;
    const layer = document.createElement("div");
    layer.className = "paw-walk";
    layer.setAttribute("aria-hidden", "true");
    document.body.appendChild(layer);

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const W = () => document.documentElement.clientWidth;
    const H = () => window.innerHeight;

    // The pup's position and the direction it faces (radians, 0 = right)
    let x = W() * 0.15;
    let y = H() * 0.75;
    let heading = -0.6;
    let turn = 0; // how much it is turning each step
    let foot = 0;
    let pause = 0; // steps left to stand still (sniffing around)
    let paw = pickPaw(); // the print this pup leaves
    let stepsLeft = 18 + Math.floor(Math.random() * 14); // steps before a new pup takes over

    function step() {
      if (pause > 0) {
        pause -= 1;
        return;
      }
      // Wander: slowly change how much it turns, sometimes stop to sniff
      turn += (Math.random() - 0.5) * 0.18;
      turn = Math.max(-0.22, Math.min(0.22, turn));
      heading += turn;
      if (Math.random() < 0.015) pause = 3 + Math.floor(Math.random() * 4);
      // After a while a different pup (a different paw print) takes over
      stepsLeft -= 1;
      if (stepsLeft <= 0) {
        paw = pickPaw(paw);
        stepsLeft = 18 + Math.floor(Math.random() * 14);
        pause = 2 + Math.floor(Math.random() * 3);
      }

      // Turn back toward the middle near the edges of the screen
      const margin = 60;
      if (x < margin || x > W() - margin || y < margin || y > H() - margin) {
        const toCenter = Math.atan2(H() / 2 - y, W() / 2 - x);
        const diff = Math.atan2(Math.sin(toCenter - heading), Math.cos(toCenter - heading));
        heading += diff * 0.35;
        turn *= 0.5;
      }

      x += Math.cos(heading) * STRIDE;
      y += Math.sin(heading) * STRIDE;

      const side = foot % 2 === 0 ? -1 : 1;
      foot += 1;
      const px = x + Math.cos(heading + Math.PI / 2) * SIDE * side;
      const py = y + Math.sin(heading + Math.PI / 2) * SIDE * side;
      // The paw image points up; turn it to face where the pup is going
      const rot = (heading * 180) / Math.PI + 90 + side * 8;

      const img = document.createElement("img");
      img.src = paw;
      img.alt = "";
      img.className = "paw-walk-print";
      img.style.left = `${px - SIZE / 2}px`;
      img.style.top = `${py - SIZE / 2}px`;
      img.style.setProperty("--rot", `${rot}deg`);
      layer.appendChild(img);
      if (reduce) {
        img.classList.add("is-shown");
        return;
      }
      requestAnimationFrame(() => img.classList.add("is-shown"));
      window.setTimeout(() => img.classList.add("is-fading"), FADE_MS);
      window.setTimeout(() => img.remove(), FADE_MS + 1600);
    }

    if (reduce) {
      // No movement: leave a short, still trail
      for (let i = 0; i < 10; i += 1) step();
      return;
    }

    let timer = window.setInterval(step, STEP_MS);
    document.addEventListener("visibilitychange", () => {
      window.clearInterval(timer);
      if (!document.hidden) timer = window.setInterval(step, STEP_MS);
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
