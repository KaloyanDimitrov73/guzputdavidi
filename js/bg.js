// Фон: снимки на забележителности, които бавно се приближават/движат (Ken Burns) и плавно преливат една в друга —
// като бавен GIF. Две наслагвани layer-а; следващата снимка се зарежда предварително, преди да се покаже.
// Снимките са в img/bg/ (оптимизирани WebP, ≤ 1920 px). За да махнете/добавите снимка — редактирайте списъка.
const IMAGES = Array.from({ length: 19 }, (_, i) => `img/bg/bg-${String(i + 1).padStart(2, "0")}.webp`);
const SHOW_MS = 9000;          // колко време се вижда една снимка (преливането е 2,6 s, движението — 18 s)

const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const rnd = (a, b) => a + Math.random() * (b - a);
const load = (src) => new Promise((res) => { const im = new Image(); im.decoding = "async"; im.onload = im.onerror = () => res(src); im.src = src; });

export function startBackground() {
  const layers = [...document.querySelectorAll(".bg-layer")];
  if (layers.length < 2) return;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  // Първата снимка е тази, която е в <link rel="preload"> (Прага); останалите — в случаен ред.
  const order = ["img/bg/bg-09.webp", ...shuffle(IMAGES.filter((x) => !x.endsWith("bg-09.webp")))];
  let i = 0, front = 0, timer = null;

  const show = async () => {
    const src = order[i % order.length];
    i++;
    await load(src);
    const el = layers[front], other = layers[1 - front];
    // начална позиция (без анимация) → крайна позиция (бавна анимация чрез CSS transition)
    const z0 = rnd(1.02, 1.08), z1 = rnd(1.14, 1.22);
    const x0 = rnd(-2.5, 2.5), y0 = rnd(-2, 2), x1 = rnd(-3.5, 3.5), y1 = rnd(-2.5, 2.5);
    el.style.transition = "none";
    el.style.backgroundImage = `url("${src}")`;
    el.style.transform = `translate3d(${x0}%, ${y0}%, 0) scale(${z0})`;
    void el.offsetWidth;   // прилага началното състояние
    el.style.transition = "";
    el.classList.add("on");
    if (!reduce) el.style.transform = `translate3d(${x1}%, ${y1}%, 0) scale(${z1})`;
    other.classList.remove("on");
    front = 1 - front;
    load(order[i % order.length]);   // предварително зареждане на следващата
  };

  const loop = () => { clearTimeout(timer); timer = setTimeout(async () => { await show(); loop(); }, SHOW_MS); };
  show().then(loop);
  // Пауза, когато табът не се вижда — пести батерия и трафик.
  document.addEventListener("visibilitychange", () => { if (document.hidden) clearTimeout(timer); else loop(); });
}
